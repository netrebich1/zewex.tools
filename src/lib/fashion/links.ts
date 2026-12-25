/**
 * Fashion генератор: внутренняя перелинковка статей одного сайта (25.12.2026).
 * Цели ссылок — только опубликованные статьи генератора на этом же сайте (адрес записи известен порталу, тема, ключ и рубрика
 * хранятся в FashionArticle). Служебные страницы, заготовки дизайна и чужие записи целями не бывают.
 * В статье 2–4 ссылки (по умолчанию 3): близкие по теме статьи идут первыми (та же тема → та же тематика → соседняя тематика
 * волос → остальные), при равной близости — те, на кого ссылаются реже. Анкор — естественная фраза с ключом статьи-цели внутри
 * короткого связующего предложения в конце абзаца секции; предложение пишет модель автора, код проверяет: один анкор, 2–6 слов,
 * в нём есть слово ключа цели, анкор для этой цели раньше не использовался (FashionLink), без «тут» и «за посиланням».
 * Первый проход — при выгрузке статьи; второй — когда очередь выгрузки сайта опустела (relinkSite): статьи, опубликованные раньше
 * своих «соседей», получают ссылки и их записи на сайте обновляются. Ссылка на статью, которой больше нет на сайте, убирается.
 */
import { Prisma, type FashionArticle } from "@prisma/client";
import { prisma } from "@/lib/db";
import { callJson, spentOf, type AiCtx } from "./ai";
import { LP, type Art } from "./engine/core";
import { tok } from "./seo";
import type { InLink } from "./html";

export const LINKS_MIN = 2, LINKS_AIM = 3, LINKS_MAX = 4;
/** FASHION_LINKS=off — рубильник без правки кода. */
export const LINKS_ON = process.env.FASHION_LINKS !== "off";
const HAIR = new Set(["hairstyles", "haircuts", "hair-color"]);
const BAD_ANCHOR = /^(тут|там|сюди|за посиланням|посилання|читайте|дивіться|стаття|статті|матеріал|добірка|докладніше|детальніше)$/i;
const BAD_TEXT = /!|лікує|зміцню|стрункіш|молодит|найкращ|ідеальн|(?<![а-яіїєґ'’ʼ-])(я|мені|мене|раджу|ми|нас|наш\S*)(?![а-яіїєґ'’ʼ-])/i;
const FUNC = new Set(["із", "з", "зі", "та", "і", "й", "на", "для", "у", "в", "без", "до", "від", "по", "про", "як", "що", "чи", "за"]);

type DataLinks = { links?: InLink[]; art?: Art };
const dataOf = (a: Pick<FashionArticle, "data">): DataLinks => (a.data && typeof a.data === "object" && !Array.isArray(a.data) ? (a.data as unknown as DataLinks) : {});
export const linksOf = (a: Pick<FashionArticle, "data">): InLink[] => (Array.isArray(dataOf(a).links) ? (dataOf(a).links as InLink[]) : []).filter((l) => l && typeof l.url === "string" && typeof l.anchor === "string");

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return (h >>> 0) / 4294967296;
}
const stem = (w: string) => w.slice(0, Math.max(3, Math.min(w.length - 2, 5)));
const content = (s: string) => tok(s).filter((w) => w.length > 2 && !FUNC.has(w));
/** В анкоре есть хотя бы одно содержательное слово ключа цели (с учётом падежа). */
const anchorHasKey = (anchor: string, key: string) => { const a = content(anchor).map(stem); return content(key).some((w) => a.includes(stem(w))); };

type Target = { id: string; vertical: string; core: string; ukKey: string; title: string; wpUrl: string };

/**
 * Подбирает и дописывает ссылки статьи до LINKS_AIM. Возвращает обновлённую строку статьи и признак «список ссылок изменился».
 * Сбой модели не мешает выгрузке: статья остаётся с теми ссылками, что были.
 */
export async function ensureLinks(a0: FashionArticle, log: (m: string) => void = () => {}): Promise<{ a: FashionArticle; changed: boolean }> {
  if (!LINKS_ON || !a0.siteId) return { a: a0, changed: false };
  const secs: Array<{ h2?: string; p?: string }> = dataOf(a0).art?.w1?.sections ?? [];
  if (secs.length < 6) return { a: a0, changed: false };
  const targets: Target[] = (await prisma.fashionArticle.findMany({
    where: { siteId: a0.siteId, id: { not: a0.id }, status: "done", wpUrl: { not: null }, wpStatus: "publish" },
    select: { id: true, vertical: true, core: true, ukKey: true, title: true, wpUrl: true },
  })).filter((t): t is Target => !!t.wpUrl);
  const alive = new Map(targets.map((t) => [t.id, t]));
  const have = linksOf(a0);
  // ссылки на статьи, которых на сайте больше нет, убираем; адрес живой цели обновляем (мог смениться при повторной выгрузке)
  const kept0 = have.filter((l) => alive.has(l.toId)).map((l) => ({ ...l, url: alive.get(l.toId)!.wpUrl }));
  const closeOf = (t: { vertical: string; core: string }) => (t.vertical === a0.vertical ? (t.core === a0.core ? 3 : 2.4) : HAIR.has(t.vertical) && HAIR.has(a0.vertical) ? 1.6 : 0.6);
  // Ссылки на далёкие темы (ногти ↔ одежда), поставленные, пока близких статей на сайте не было, снимаются, как только близких
  // набралось на норму: второй проход заменит их близкими.
  const nearAll = targets.filter((t) => closeOf(t) >= 1.6);
  const kept = nearAll.length >= LINKS_MIN ? kept0.filter((l) => closeOf(alive.get(l.toId)!) >= 1.6) : kept0;
  let changed = kept.length !== have.length || kept.some((l, i) => l.url !== have[i]?.url);
  // Дописываем, только если ссылок меньше минимума: статья с двумя ссылками не дёргает модель при каждой выгрузке и каждом втором проходе.
  const inbound = new Map((await prisma.fashionLink.groupBy({ by: ["toId"], where: { siteId: a0.siteId }, _count: { _all: true } })).map((r) => [r.toId, r._count._all]));
  // «Сироты»: близкие по теме статьи, на которые на сайте ещё никто не ссылается (обычно последние в пачке). Ради них статья с двумя
  // ссылками получает третью — иначе поздние статьи пачки остались бы без входящих ссылок.
  const orphans = kept.length >= LINKS_MIN && kept.length < LINKS_AIM ? nearAll.filter((t) => !inbound.get(t.id) && !kept.some((l) => l.toId === t.id)) : [];
  const need = kept.length >= LINKS_MIN ? (orphans.length ? 1 : 0) : Math.min(LINKS_AIM - kept.length, LINKS_MAX - kept.length);
  const save = async (links: InLink[], cost: number, note: string): Promise<FashionArticle> => {
    const steps = Array.isArray(a0.steps) ? (a0.steps as Prisma.JsonArray) : [];
    const fresh = await prisma.fashionArticle.findUniqueOrThrow({ where: { id: a0.id }, select: { data: true } });
    const data = { ...(fresh.data && typeof fresh.data === "object" && !Array.isArray(fresh.data) ? fresh.data : {}), links } as unknown as Prisma.InputJsonValue;
    return prisma.fashionArticle.update({
      where: { id: a0.id },
      data: { data, linkedAt: new Date(), costUsd: { increment: cost }, ...(cost > 0 || note ? { steps: [...steps, { step: "links", label: "Перелинковка", note, model: cost > 0 ? LP : "", cost, sec: 0 }] as Prisma.InputJsonValue } : {}) },
    });
  };
  const free = orphans.length ? orphans : targets.filter((t) => !kept.some((l) => l.toId === t.id));
  if (need <= 0 || !free.length) {
    if (!changed) return { a: a0, changed: false };
    await prisma.fashionLink.deleteMany({ where: { fromId: a0.id, toId: { notIn: kept.map((l) => l.toId) } } });
    return { a: await save(kept, 0, `убраны ссылки на статьи, которых нет на сайте; осталось ${kept.length}`), changed: true };
  }
  const close = closeOf;
  const ranked = free.map((t) => ({ t, s: close(t) - Math.min(inbound.get(t.id) ?? 0, 6) * 0.25 + hash(`${a0.id}|${t.id}`) * 0.5 })).sort((x, y) => y.s - x.s);
  // близких по теме берём до нормы; далёкие (другая тематика: ногти ↔ одежда) — только если близких на сайте нет совсем, а статей уже
  // достаточно (от 8): пока сайт наполняется, статья лучше подождёт близких соседей (их добавит второй проход)
  const near = ranked.filter((x) => close(x.t) >= 1.6).slice(0, need).map((x) => x.t);
  const waiting = await prisma.fashionArticle.count({ where: { siteId: a0.siteId, id: { not: a0.id }, status: { in: ["pending", "processing"] }, vertical: { in: HAIR.has(a0.vertical) ? [...HAIR] : [a0.vertical] } } });
  const far = near.length || kept.length || targets.length < 8 || waiting > 0 ? [] : ranked.filter((x) => close(x.t) < 1.6).slice(0, LINKS_MIN).map((x) => x.t);
  const pick = [...near, ...far];
  if (!pick.length) {
    if (!changed) return { a: a0, changed: false };
    await prisma.fashionLink.deleteMany({ where: { fromId: a0.id, toId: { notIn: kept.map((l) => l.toId) } } });
    return { a: await save(kept, 0, `ссылки пересмотрены, осталось ${kept.length}`), changed: true };
  }
  const usedAnchors = new Map<string, string[]>();
  for (const r of await prisma.fashionLink.findMany({ where: { toId: { in: pick.map((t) => t.id) } }, select: { toId: true, anchor: true } })) usedAnchors.set(r.toId, [...(usedAnchors.get(r.toId) ?? []), r.anchor.toLowerCase()]);
  const busy = new Set(kept.map((l) => l.i));
  const sys = `Ти – редакторка українського жіночого видання. У готову статтю-добірку треба додати кілька внутрішніх посилань на інші статті цього ж сайту. Для кожної статті-цілі обери ОДНУ секцію нашої статті, з якою ціль пов'язана найближче за змістом, і напиши одне коротке речення-місток (10-20 слів), яке стане останнім реченням абзацу цієї секції.
Правила:
- речення природно продовжує думку секції й називає, що читачка знайде в іншій статті, – без обіцянок і оцінок, без окличних знаків, без першої особи («я», «ми», «наш»), без слів «читайте», «дивіться», «за посиланням», «тут», «у статті»;
- анкор познач подвійними квадратними дужками рівно один раз: [[...]]. Анкор – природна фраза на 2-5 слів, у якій є назва теми статті-цілі у відмінку, якого вимагає речення («до [[низького пучка на середнє волосся]]», «з [[мигдалеподібними нігтями]]»). Не роби анкором одне слово, дієслово чи ціле речення;
- в анкорі немає цифр і року;
- для кожної цілі подано анкори, які вже використано в інших статтях, – свій анкор зроби іншим;
- різні цілі – у різні секції; не бери секції, позначені «зайнято»;
- про статтю-ціль кажи тільки те, що видно з її назви та ключа: нічого не вигадуй.
Тільки JSON: {"links":[{"to":1,"sec":3,"sentence":"… [[анкор]] …"}]}`;
  const user = `НАША СТАТТЯ: ${a0.title} (тема: ${a0.ukKey})\nСЕКЦІЇ:\n${secs.map((s, i) => `${i + 1}${busy.has(i) || i < 1 ? " (зайнято)" : ""}. ${s.h2 ?? ""} – ${String(s.p ?? "").split(/\s+/).slice(0, 22).join(" ")}…`).join("\n")}\n\nСТАТТІ-ЦІЛІ:\n${pick.map((t, i) => `${i + 1}. тема: «${t.ukKey}»; назва: ${t.title}${usedAnchors.get(t.id)?.length ? `; уже використані анкори: ${usedAnchors.get(t.id)!.map((x) => `«${x}»`).join(", ")}` : ""}`).join("\n")}`;
  const ctx: AiCtx = { userId: a0.createdById, teamId: a0.teamId, refId: a0.id };
  let cost = 0;
  const added: InLink[] = [];
  try {
    const r = await callJson(ctx, LP, sys, user, 700, 0.5);
    cost = r.cost;
    for (const x of ((r.json as { links?: unknown[] })?.links ?? []) as Array<{ to?: unknown; sec?: unknown; sentence?: unknown }>) {
      const t = pick[Number(x.to) - 1];
      const i = Number(x.sec) - 1;
      const sent = String(x.sentence ?? "").replace(/—/g, "–").replace(/\s+/g, " ").trim();
      const m = /^(.*?)\[\[([^\[\]]+)\]\](.*)$/.exec(sent);
      if (!t || !m || !Number.isInteger(i) || i < 1 || i >= secs.length || busy.has(i) || added.some((l) => l.toId === t.id)) continue;
      const anchor = m[2].trim();
      const words = anchor.split(/\s+/).length;
      const plain = `${m[1]}${anchor}${m[3]}`;
      if (/\[\[|\]\]/.test(m[1] + m[3]) || /\d/.test(anchor) || words < 2 || words > 6 || anchor.length > 70 || BAD_ANCHOR.test(anchor) || !anchorHasKey(anchor, t.ukKey)) continue;
      if (plain.length < 40 || plain.length > 240 || BAD_TEXT.test(plain) || (usedAnchors.get(t.id) ?? []).includes(anchor.toLowerCase())) continue;
      const after = /[.…]$/.test(m[3].trim()) ? m[3] : `${m[3].replace(/\s+$/, "")}.`;
      added.push({ i, before: m[1], anchor, after, url: t.wpUrl, toId: t.id });
      busy.add(i);
    }
  } catch (e) {
    cost += spentOf(e);
    log(`перелинковка: модель не ответила — ${e instanceof Error ? e.message.slice(0, 160) : String(e)}`);
  }
  if (!added.length && !changed && cost === 0) return { a: a0, changed: false };
  const links = [...kept, ...added];
  if (added.length) await prisma.fashionLink.createMany({ data: added.map((l) => ({ siteId: a0.siteId!, fromId: a0.id, toId: l.toId, anchor: l.anchor.slice(0, 190) })), skipDuplicates: true });
  if (kept.length !== have.length) await prisma.fashionLink.deleteMany({ where: { fromId: a0.id, toId: { notIn: links.map((l) => l.toId) } } });
  changed = changed || added.length > 0;
  log(`перелинковка: добавлено ссылок ${added.length} из ${pick.length} подобранных целей, всего в статье ${links.length}`);
  return { a: await save(links, cost, `добавлено ссылок ${added.length} (целей подобрано ${pick.length}), всего в статье ${links.length}`), changed };
}
