/**
 * Fashion генератор, состав статьи «q3» (27.12.2026): переходник между движком состава (engine.ts — перенос стенда качества
 * без изменения заданий моделям) и очередью статей (article.ts). Шаги состава:
 *   фото → поисковые фразы → справка темы → план → проверка плана по фото → названия, подписи и alt → текст →
 *   выбор вступления → метатеги → вычитка → перепроверка правок → вёрстка.
 * Что делает переходник:
 *  - даёт движку окружение статьи: фото с карточками, поисковые фразы, факты банка, вызов модели (расход идёт через счётчик
 *    статьи и её потолок), «файлы» статьи (data.q3.files) и темы (таблица FashionQ3File);
 *  - справка темы пишется один раз на тему у команды (Sonnet с рассуждениями, проверка Terra) — её расход относится к теме;
 *  - учёт занятых углов, знаний, видов заголовка и вступления — общий на тему (track "net"): статьи одной темы на разных
 *    сайтах команды берут разные углы и знания. Статьи одной темы идут строго по очереди, поэтому запись меняет одна статья;
 *  - факты: кандидаты из банка фактов ниши — не занятые другими статьями команды, со словом ключа, без старого года и без
 *    истёкшей цены; подходит ли факт к фото и теме, решает шаг проверки плана, в тексте остаётся не больше двух;
 *  - внутренние ссылки: кандидаты — статьи того же сайта и языка из той же группы тематик (ногти / волосы / одежда).
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
import { Prisma, type FashionArticle } from "@prisma/client";
import { prisma } from "@/lib/db";
import { LP, cardText, type CallJson, type Keys, type KeysRaw, type Ph20 } from "../engine/core";
import { factsOf } from "../bankFiles";
import { buildSlug } from "../meta";
import { readUrls } from "../site";
import type { TopicConfig } from "../topic";
import { cap, check, edit, hasStem, hash, makeBrief, meta, ownStems, pick, plan, runQ3, stemsOf, vet, write, type Job, type LinkCand, type Q3Env, type Q3Fact, type Q3Load, type Q3Photo } from "./engine";
import { q3CoverKs } from "./html";
import { leadNote, shapeLead } from "./lead";
import { q3ArtOf, q3File, type Q3Cfg, type Q3Data, type Q3OwnStep } from "./data";

/** Справка темы: сильная модель с рассуждениями; проверка — Terra (выбирает движок). Замер стенда: 48 знаний $0,087, 28 знаний $0,065. */
const BRIEF_MODEL = "anthropic/claude-sonnet-5.6@low";
const TERRA = "openai/gpt-6.1-terra";
/** Оценка для окна запуска и потолка прогона, $: статья без справки (замер стенда 27.12.2026: $0,0497 + фото и фразы) и справка темы. */
export const Q3_ESTIMATE = { article: 0.06, briefSmall: 0.07, briefFull: 0.095 };

export type Q3ArticleData = { recipe?: string; q3cfg?: Q3Cfg; q3?: Q3Data; photos?: Ph20[]; keys?: Keys; slugYear?: boolean };
export type Q3Ctx = { a: FashionArticle; data: Q3ArticleData; topic: TopicConfig; call: CallJson; cfgRowId: string };
export type Q3Out = { data?: { keys?: Keys; q3?: Q3Data }; note: string; model: string; extra?: Prisma.FashionArticleUpdateInput; topicCost?: number };

const arr = (x: any): any[] => (Array.isArray(x) ? x : []);
const isTopicFile = (name: string) => name.startsWith("brief-") || name.startsWith("usage-");
const siteOf = (c: Q3Ctx): string => (["A", "B", "C"].includes(String(c.data.q3cfg?.site)) ? String(c.data.q3cfg?.site) : "C");
const keyOf = (c: Q3Ctx): string => String(c.topic.key || c.a.ukKey);
const noteOf = (notes: string[]): string => notes.join(" · ").slice(0, 1200);

function loadOf(c: Q3Ctx, facts: Q3Fact[]): Q3Load {
  const by = c.data.keys?.by ?? {};
  const photos: Q3Photo[] = (c.data.photos ?? []).map((p) => ({
    k: Number(p.k), url: String(p.url), credit: String(p.creditName || p.sourceDomain || ""), card: p.card ?? {}, caption: "", alt: "", name: "",
    by: arr(by[String(p.k)]).map(String),
  }));
  const v = c.a.vertical;
  const pro = v === "nails" ? "майстриня манікюру" : v === "hair-color" ? "колористка" : v === "outfits" ? "стилістка" : "перукарка";
  return { art: c.a.id, T: { brief: c.cfgRowId }, a: { steps: [] }, photos, facts, vertical: v, pro, prep: 0, ctx: null, key: keyOf(c), en: String(c.topic.en ?? ""), phrases: arr(c.data.keys?.clean).map(String) };
}

type EnvRun<T> = { out: T; q3: Q3Data; notes: string[]; spent: number };

/**
 * Выполняет шаг движка в окружении статьи. «Файлы» статьи берутся из её данных, «файлы» темы — из FashionQ3File; после
 * удачного шага изменённые файлы темы сохраняются, файлы статьи возвращаются вызывающему (он пишет их в строку статьи).
 * Отказ ключа и потолок расхода движок мог бы «проглотить» своими повторами — такая ошибка запоминается и отдаётся очереди.
 */
async function inEnv<T>(c: Q3Ctx, facts: Q3Fact[], fn: (job: Job, env: Q3Env) => Promise<T>): Promise<EnvRun<T>> {
  const files = new Map<string, any>(Object.entries(c.data.q3?.files ?? {}));
  const topicRows = await prisma.fashionQ3File.findMany({ where: { teamId: c.a.teamId, name: { in: [q3File.brief(c.cfgRowId), q3File.usage(c.cfgRowId)] } }, select: { name: true, data: true } });
  for (const r of topicRows) files.set(r.name, r.data);
  const dirty = new Set<string>();
  const notes: string[] = [];
  let spent = 0;
  let hard: unknown = null;
  const call: Q3Env["call"] = async (modelSpec, system, user, maxTokens, temperature) => {
    const [model, eff] = String(modelSpec).split("@");
    try {
      const r = await c.call(model, system, user, maxTokens, temperature, eff && eff !== "none" ? eff : undefined, "text_main");
      spent += r.cost;
      return { json: r.json, cost: r.cost, sec: r.sec };
    } catch (e) {
      const x = e as { spent?: number; fatal?: boolean; stop?: boolean };
      spent += Number(x?.spent ?? 0);
      if (!hard && (x?.fatal || x?.stop)) hard = e;
      throw e;
    }
  };
  const env: Q3Env = { L: loadOf(c, facts), files, dirty, call, say: (s) => { notes.push(String(s)); }, year: !!c.data.q3cfg?.year };
  const job: Job = { art: c.a.id, v: "q", tpl: "auto", site: siteOf(c), track: "net", brief: `brief-${c.cfgRowId}` };
  const saveTopic = async () => {
    for (const name of dirty) {
      if (!isTopicFile(name) || !files.has(name)) continue;
      const data = files.get(name) as Prisma.InputJsonValue;
      await prisma.fashionQ3File.upsert({ where: { teamId_name: { teamId: c.a.teamId, name } }, update: { data }, create: { teamId: c.a.teamId, name, data } });
    }
  };
  let out: T;
  try {
    out = await runQ3(env, () => fn(job, env));
  } catch (e) {
    // Оплаченная справка темы не теряется, даже если шаг оборвал отказ ключа: при повторе она уже есть.
    if (hard && dirty.has(q3File.brief(c.cfgRowId))) await saveTopic().catch(() => undefined);
    throw hard ?? e;
  }
  await saveTopic();
  if (hard) throw hard;
  const own: Record<string, any> = {};
  for (const [name, v] of files) if (!isTopicFile(name)) own[name] = v;
  return { out, q3: { ...(c.data.q3 ?? {}), files: own }, notes, spent };
}

/* ---------- Поисковые фразы темы ---------- */

/**
 * Из подсказок Google по ключу темы отбирает фразы, на которые отвечает статья-подборка, и раскладывает их по фото.
 * Задание — правила 1–4 боевого шага ключей (engine/core.ts: stepKeys) слово в слово, без заголовков секций: в составе «q3»
 * заголовки пишет план, а названия фото — отдельный шаг.
 */
export async function q3KeysStep(c: Q3Ctx, raw: KeysRaw): Promise<Q3Out> {
  const ps = c.data.photos ?? [];
  if (!ps.length) throw new Error("поисковые фразы: у статьи нет фото");
  const key = keyOf(c);
  const sys = `You are an SEO editor for a Ukrainian women's magazine. The article is a photo roundup (${ps.length} photos, one section each) for the main query «${key}» (${c.topic.en}). You get raw Google autocomplete suggestions (Ukrainian) and the photo cards. Tasks:
1) main: the main query in its natural readable Ukrainian form (lowercase, no year).
2) clean: up to 30 suggestions that are informational/visual intents an ideas-roundup can satisfy (shapes, lengths, colours, hair types, occasions, age, «ідеї», «фото», «як зробити», «кому підходить»). Drop: brands, shops, prices, cities, «купити», video/courses, other languages, typos (fix obvious spelling), near-duplicates, anything about men/kids unless the cards show them, seasons, holidays.
3) general: 4 natural Ukrainian NOUN PHRASES (readable word order, nominative, e.g. «французький манікюр», «короткий боб із чубчиком») that are other common names of the whole topic – for the intro. No «фото», «це», «як», «ідеї», «варіанти», «види».
4) by: for EACH card id, 0-2 items from clean that are literally TRUE for what the card shows (e.g. «френч на короткі нігті» only if nails are short). If nothing is true – empty list. Do not force. Try to use different items across cards; an item may repeat on at most 3 cards.
JSON only: {"main":"","clean":[""],"general":[""],"by":{"1":[""]}}`;
  const user = `SUGGESTIONS:\n${raw.tails.slice(0, 140).map((x) => x.q).join("\n")}\n\nCARDS (id: card):\n${ps.map((p) => `K${p.k}: ${cardText(p).replace(/\s*\n\s*/g, "; ")}`).join("\n")}`;
  const r = await c.call(LP, sys, user, 4000, 0.2);
  const j = r.json;
  if (!j || typeof j !== "object") throw new Error("поисковые фразы: модель не вернула JSON");
  const norm = (x: unknown) => String(x ?? "").replace(/\s+/g, " ").trim().toLowerCase();
  const clean = [...new Set(arr(j.clean).map(norm).filter((x) => x && !/20\d\d/.test(x)))].slice(0, 30);
  const known = new Set(ps.map((p) => String(p.k)));
  const by: Record<string, string[]> = {};
  for (const [k, v] of Object.entries(j.by ?? {})) {
    const id = String(k).replace(/\D/g, "");
    if (!known.has(id)) continue;
    by[id] = [...new Set(arr(v).map(norm).filter(Boolean))].slice(0, 2);
  }
  const keys: Keys = { main: norm(j.main) || key, general: arr(j.general).map((x) => String(x ?? "").trim()).filter(Boolean).slice(0, 4), by, clean, cost: r.cost };
  const withPhrase = Object.values(by).filter((x) => x.length).length;
  return { data: { keys }, note: `подсказок Google ${raw.tails.length}, отобрано фраз ${clean.length}, фото с фразой ${withPhrase} из ${ps.length}`, model: LP };
}

/* ---------- Справка темы ---------- */

/** Справка темы: углы, знания, словарь. Пишется один раз на тему у команды; малая (28 знаний) — для темы на одну-две статьи. */
async function briefStep(c: Q3Ctx): Promise<Q3Out> {
  const stem = `brief-${c.cfgRowId}`;
  const name = q3File.brief(c.cfgRowId);
  const small = !!c.data.q3cfg?.small;
  const r = await inEnv(c, [], async (_job, env) => {
    const had = env.files.has(name);
    if (!had) await makeBrief({ art: c.a.id, stem, model: BRIEF_MODEL, levels: true, nIdeas: small ? 28 : 48 });
    // Проверка справки сорвалась (сбой модели): без неё неверные утверждения ушли бы в статьи — проверяем ещё раз.
    // Повторный сбой справку не отменяет (она оплачена и сохранена): проверку повторит следующая статья темы.
    if (String(env.files.get(name)?.verifyModel ?? "").includes("сбой")) {
      await makeBrief({ art: c.a.id, stem, model: BRIEF_MODEL, levels: true, reverify: stem, force: true }).catch((e) => { env.say(`проверка справки снова сорвалась: ${String((e as Error)?.message ?? e).slice(0, 120)}`); });
    }
    const B = env.files.get(name);
    const angles = arr(B?.angles).length;
    const ideas = arr(B?.ideas).filter((i: any) => i && typeof i.id === "string" && typeof i.claim === "string").length;
    if (angles < 2 || ideas < 12) {
      env.files.delete(name);
      env.dirty.delete(name);
      throw new Error(`справка темы: углов ${angles}, знаний ${ideas} — мало, повторю`);
    }
    return { had, angles, ideas, doubt: arr(B?.doubt).length };
  });
  // Расход справки — разовый расход темы: как у «знаний темы», у статьи прогона он записывается на прогон (billedUsd растёт вместе с costUsd).
  if (r.spent > 0) await prisma.$executeRaw`UPDATE FashionTopicConfig SET costUsd = costUsd + ${r.spent}, billedUsd = IF(${c.a.runId ? 1 : 0} = 1 AND billedUsd IS NOT NULL, billedUsd + ${r.spent}, billedUsd), updatedAt = NOW(3) WHERE id = ${c.cfgRowId}`;
  const what = `углов ${r.out.angles}, знаний ${r.out.ideas}, под сомнением ${r.out.doubt}`;
  return {
    data: { q3: r.q3 },
    note: r.out.had && !r.spent ? `справка темы уже есть: ${what}` : `справка темы написана (${small ? "малая" : "полная"}): ${what}; $${r.spent.toFixed(4)} — разовый расход темы${c.a.runId ? ", записан на прогон" : ""}`,
    model: BRIEF_MODEL.split("@")[0],
    topicCost: r.spent,
  };
}

/* ---------- Факты банка ---------- */

/**
 * Кандидаты в факты статьи (до четырёх): из банка фактов ниши, не занятые другими статьями команды в этой тематике, со словом
 * ключа в тексте, без года раньше 2027 и без истёкшей цены. Каждому факту назначается фото, чья карточка ближе всего по словам.
 */
async function factCandidates(c: Q3Ctx): Promise<{ facts: Q3Fact[]; bank: Record<string, string> }> {
  const photos = c.data.photos ?? [];
  const own = ownStems(keyOf(c));
  if (!own.length || !photos.length) return { facts: [], bank: {} };
  const rows = await prisma.fashionArticle.findMany({ where: { teamId: c.a.teamId, vertical: c.a.vertical, id: { not: c.a.id }, usedBank: { not: Prisma.DbNull } }, select: { usedBank: true } });
  const ban = new Set<string>();
  for (const r of rows) for (const id of ((r.usedBank ?? {}) as { facts?: string[] }).facts ?? []) ban.add(String(id));
  const today = new Date().toISOString().slice(0, 10);
  const pool = (factsOf(c.a.vertical) as any[]).filter((f) => {
    if (!f || !f.id || typeof f.claim_uk !== "string" || !f.claim_uk.trim() || ban.has(String(f.id))) return false;
    if (f.type === "price" && f.expires && String(f.expires) < today) return false;
    if ((f.claim_uk.match(/20\d\d/g) ?? []).map(Number).some((y: number) => y < 2027)) return false;
    const ss = stemsOf(f.claim_uk);
    return own.some((o) => hasStem(o, ss));
  }).sort((x, y) => hash(`${c.a.id}|${x.id}`) - hash(`${c.a.id}|${y.id}`));
  // Сначала по одному факту каждого вида (цена, уход, эксперт…), затем остальные — до четырёх.
  const picked: any[] = [];
  const types = new Set<string>();
  for (const f of pool) { if (picked.length >= 4) break; if (!types.has(String(f.type))) { types.add(String(f.type)); picked.push(f); } }
  for (const f of pool) { if (picked.length >= 4) break; if (!picked.includes(f)) picked.push(f); }
  const cards = photos.map((p) => ({ k: Number(p.k), ss: stemsOf(cardText(p)) }));
  const taken = new Set<number>();
  const facts: Q3Fact[] = [];
  const bank: Record<string, string> = {};
  picked.forEach((f, i) => {
    const fs = stemsOf(String(f.claim_uk));
    const free = cards.filter((x) => !taken.has(x.k));
    if (!free.length) return;
    const scored = free.map((x) => ({ k: x.k, n: fs.filter((s) => hasStem(s, x.ss)).length })).sort((x, y) => y.n - x.n);
    // Ни одна карточка не совпала по словам — факты расходятся по статье равномерно.
    const k = scored[0].n > 0 ? scored[0].k : free[Math.min(free.length - 1, Math.floor(((i + 1) * free.length) / (picked.length + 1)))].k;
    taken.add(k);
    const id = `f${k}`;
    facts.push({ id, k, type: String(f.type ?? ""), who: String(f.source_name ?? "").split(/\s[—–-]\s|\s\(/)[0].trim() || String(f.who ?? ""), claim: String(f.claim_uk).trim(), url: String(f.source_url ?? "") });
    bank[id] = String(f.id);
  });
  return { facts, bank };
}

/* ---------- Соседние статьи сайта для внутренних ссылок ---------- */

const HAIR = ["hairstyles", "haircuts", "hair-color"];
const groupOf = (vertical: string): string[] => (HAIR.includes(vertical) ? HAIR : [vertical]);

/**
 * Кандидаты в цели ссылок (до десяти): статьи состава «q3» того же сайта и языка из той же группы тематик. Статья, которая
 * выходит сразу, ссылается только на выходящие сразу; отложенная — на них и на отложенные с датой не позже своей. Ссылкой
 * разметка становится при вёрстке и только когда цель опубликована (upload.ts: q3LinkUrls), до тех пор это обычный текст.
 */
async function linkCandidates(c: Q3Ctx): Promise<{ cands: LinkCand[]; map: Record<string, string> }> {
  const a = c.a;
  if (!a.siteId) return { cands: [], map: {} };
  const when = a.wpDate ? Prisma.sql`(wpDate IS NULL OR wpDate <= ${a.wpDate})` : Prisma.sql`wpDate IS NULL`;
  const rows = await prisma.$queryRaw<Array<{ id: string; vertical: string; ukKey: string; wpUrl: string | null }>>`
    SELECT id, vertical, ukKey, wpUrl FROM FashionArticle
    WHERE siteId = ${a.siteId} AND lang = ${a.lang} AND id <> ${a.id} AND status IN ('pending', 'processing', 'done')
      AND (pubState IS NULL OR pubState <> 'removed') AND vertical IN (${Prisma.join(groupOf(a.vertical))})
      AND JSON_UNQUOTE(JSON_EXTRACT(data, '$.recipe')) = 'q3' AND ${when}`;
  const own = stemsOf(keyOf(c));
  const scored = rows.filter((r) => String(r.ukKey ?? "").trim()).map((r) => {
    const ss = stemsOf(r.ukKey);
    return { r, s: own.filter((o) => hasStem(o, ss)).length + (r.vertical === a.vertical ? 0.5 : 0), h: hash(`${a.id}|${r.id}`) };
  }).sort((x, y) => y.s - x.s || x.h - y.h).slice(0, 10);
  const cands: LinkCand[] = [];
  const map: Record<string, string> = {};
  scored.forEach((x, i) => {
    const topic = x.r.ukKey.trim();
    cands.push({ n: i + 1, url: String(x.r.wpUrl ?? ""), topic: topic.charAt(0).toUpperCase() + topic.slice(1) });
    map[String(i + 1)] = x.r.id;
  });
  return { cands, map };
}

/* ---------- Шаги ---------- */

/** Три фото обложки-коллажа: из фото, которым хватает размера для плитки 400×675 (иначе плитка растягивается и мылится). */
async function coverOf(c: Q3Ctx, q3: Q3Data): Promise<number[]> {
  const A = q3ArtOf(c.a.id, { q3 });
  if (!A) return [];
  const photos = c.data.photos ?? [];
  const sizes = await prisma.artPhoto.findMany({ where: { id: { in: photos.map((p) => p.id).filter(Boolean) } }, select: { id: true, width: true, height: true } }).catch(() => []);
  const big = new Set(sizes.filter((s) => (s.width ?? 0) >= 400 && (s.height ?? 0) >= 675).map((s) => s.id));
  const good = new Set(photos.filter((p) => big.has(p.id)).map((p) => Number(p.k)));
  return q3CoverKs(A, good);
}

/** Один шаг состава «q3» (кроме «фото» и «вёрстки» — они общие с очередью статей; «поисковые фразы» — q3KeysStep). */
export async function runQ3Step(step: Exclude<Q3OwnStep, "q3keys">, c: Q3Ctx): Promise<Q3Out> {
  const id = c.a.id;
  switch (step) {
    case "brief":
      return briefStep(c);
    case "q3plan": {
      const r = await inEnv(c, [], (job, env) => plan(job, env.say));
      const P = r.q3.files?.[q3File.plan(id)];
      if (!String(P?.h1 ?? "").trim()) throw new Error("план: нет заголовка статьи");
      return { data: { q3: r.q3 }, note: noteOf(r.notes), model: TERRA, extra: { title: String(P.h1).slice(0, 300) } };
    }
    case "q3check": {
      const f = await factCandidates(c);
      const r = await inEnv(c, f.facts, (job, env) => check(job, env.say));
      return { data: { q3: { ...r.q3, factBank: f.bank } }, note: `${noteOf(r.notes)} · кандидатов в факты ${f.facts.length}`, model: TERRA };
    }
    case "q3cap": {
      const r = await inEnv(c, [], (job, env) => cap(job, env.say));
      const n = arr(r.q3.files?.[q3File.cap(id)]?.photos).length;
      if (n < (c.data.photos ?? []).length) throw new Error(`названия и подписи: получено ${n} фото из ${(c.data.photos ?? []).length}`);
      return { data: { q3: r.q3 }, note: noteOf(r.notes), model: LP };
    }
    case "q3write": {
      const links = await linkCandidates(c);
      const r = await inEnv(c, [], (job, env) => write({ ...job, links: links.cands }, env.say));
      const A = r.q3.files?.[q3File.art(id)];
      const P = r.q3.files?.[q3File.plan(id)];
      const blocks = arr(A?.blocks);
      const paras = blocks.filter((b) => b?.t === "p");
      const empty = paras.filter((b) => !String(b.text ?? "").trim()).length;
      if (!blocks.length || !String(paras.find((b) => b.role === "intro")?.text ?? "").trim()) throw new Error("текст: нет вступления, повторю");
      if (empty >= 3 || empty > paras.length * 0.15) throw new Error(`текст: пустых абзацев ${empty} из ${paras.length}, повторю`);
      // Факты, которые остались в тексте, заняты: другие статьи команды в этой тематике их не возьмут. Блок факта не несёт
      // номера, поэтому факт узнаётся по источнику (адрес или имя).
      const cut = new Set(arr(A.factsCut).map((s) => String(s).split(":")[0].trim()));
      const shown = blocks.filter((b) => b?.t === "fact");
      const inText = (f: any) => shown.some((b) => (f.url && b.url === f.url) || (f.who && b.who === f.who));
      const used = arr(P?.facts).filter((f) => f?.id && !cut.has(String(f.id)) && inText(f)).map((f) => r.q3.factBank?.[String(f.id)]).filter(Boolean) as string[];
      return { data: { q3: { ...r.q3, linkMap: links.map } }, note: `${noteOf(r.notes)} · соседних статей для ссылок ${links.cands.length}`, model: TERRA, extra: { usedBank: { ex: [], facts: used } as Prisma.InputJsonValue } };
    }
    case "q3pick": {
      const r = await inEnv(c, [], (job, env) => pick(job, env.say));
      return { data: { q3: r.q3 }, note: noteOf(r.notes), model: LP };
    }
    case "q3meta": {
      const r = await inEnv(c, [], (job, env) => meta(job, env.say));
      const m = r.q3.files?.[q3File.art(id)]?.meta;
      if (!String(m?.seoTitle ?? "").trim() || !String(m?.seoDesc ?? "").trim()) throw new Error("метатеги: пустой заголовок или описание, повторю");
      if (c.a.wpSlug) return { data: { q3: r.q3 }, note: noteOf(r.notes), model: LP };
      // Адрес статьи: ключ темы (у темы-вещи — со спросом «з чим носити»), год — только у сильных тем. Занятые адреса: записи
      // сайта (список читается с сайта) и статьи генератора для этого сайта — как у прежнего состава.
      const [others, fsite] = c.a.siteId
        ? await Promise.all([
            prisma.fashionArticle.findMany({ where: { siteId: c.a.siteId, id: { not: c.a.id }, wpSlug: { not: null } }, select: { wpSlug: true } }),
            prisma.fashionSite.findUnique({ where: { siteId: c.a.siteId }, select: { urls: true } }),
          ])
        : [[], null];
      const taken = new Set<string>([...others.map((x) => String(x.wpSlug)), ...readUrls(fsite?.urls).map((u) => u.slug)].filter(Boolean));
      const slug = buildSlug(keyOf(c), m?.thing ? ["з чим носити"] : [], !!(c.data.slugYear ?? c.data.q3cfg?.year), taken);
      return { data: { q3: r.q3 }, note: `${noteOf(r.notes)} · адрес: ${slug}`, model: LP, extra: { wpSlug: slug } };
    }
    case "q3edit": {
      const r = await inEnv(c, [], (job, env) => edit({ ...job, tag: "" }, env.say));
      return { data: { q3: r.q3 }, note: noteOf(r.notes), model: LP };
    }
    case "q3vet": {
      const r = await inEnv(c, [], (job, env) => vet({ ...job, tag: "" }, env.say));
      // Последний шаг над текстом: здесь же выбирается вид верха статьи (вступление одним или двумя абзацами, вид и место
      // блока «главное») — без вызова модели, lead.ts. Выключается настройкой статьи q3cfg.lead = false.
      const A = r.q3.files?.[q3File.art(id)];
      const lead = A && c.data.q3cfg?.lead !== false ? shapeLead(A, id, siteOf(c)) : null;
      const cover = await coverOf(c, r.q3);
      return { data: { q3: { ...r.q3, cover } }, note: [noteOf(r.notes), lead ? leadNote(lead) : ""].filter(Boolean).join(" · ").slice(0, 1400), model: LP };
    }
  }
}
