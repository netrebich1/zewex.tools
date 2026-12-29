/**
 * Fashion генератор: подбор 20 фото под статью из базы сервиса «Статьи» (вместо тестового nPick). Статьи только читаются.
 * Берём фото темы и команды по «строгому» правилу банка (bank.ts): статья опубликована (publishedAt и wpUrl), фото не исключено,
 * есть адрес в WordPress, а сам файл стоял хотя бы в одной обычной (не мешап) опубликованной статье женских сценариев.
 * Дополнительно: ширина от 700 px, один файл (sha256) один раз, файл ещё не занят этим генератором у команды (FashionPhotoUse)
 * и не отклонён для этой темы раньше (FashionPhotoSkip).
 * Карточка фото — два способа (параметр cards):
 *  - "vision" (по умолчанию): кандидатов показываем модели зрения (карточка ниши с полями on_topic / problem, как в nPick),
 *    в статью идут первые 20 подтверждённых.
 *  - "db" (режимы подготовки «db…», выключены): карточка собирается кодом из ArtPhoto.facts и description, модель не вызывается.
 *    Проверки только кодом: ширина, один файл один раз, адрес открывается; фото без facts и без описания пропускается.
 *    Замер 24.12.2026: разбор в базе беднее карточки зрения, оценки судей у текста ниже на 1–2,6 балла — поэтому не по умолчанию.
 * Тема по разбору фото (ядро «f:…», features.ts): кандидаты — не фото статей одного ключа, а все фото ниши, у которых в разборе
 * есть все признаки темы; дальше те же проверки (занятость по языку, отклонённые, модель зрения по теме).
 * Картинки не скачиваются: проверяется (и для зрения передаётся) адрес фото на сайте (wpUrl).
 * Исключение — повтор кадра (параметр dedupe, статьи состава q3): фото, прошедшее зрение, скачивается и сравнивается по содержимому
 * (photo-dup.ts) с уже взятыми в эту статью и с фото других статей команды по той же теме. Тот же снимок в другом файле
 * (другая обрезка, другая статья-донор) в статью не идёт и отклоняется для темы. Сбой скачивания подбор не останавливает.
 */
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { splitKeyword } from "@/lib/copy/keys";
import { BIG_WIDTH, PHOTOS_PER_ARTICLE } from "./bank";
import { featurePhotos, isFeatureCore, varietyKey } from "./features";
import { SCENARIO_NUMBERS, verticalOf, type Vertical } from "./vertical";
import type { NCfg, NTopic } from "./engine/cfg";
import { L6, type CallJson, type Ph20 } from "./engine/core";
import { SAME_SHOT, shotScore, shotSigOfUrl, type ShotSig } from "./photo-dup";
import { JUDGE_ON, judgePrompt, judgeVerdict } from "./photoJudge";

/** Сколько кандидатов показываем модели зрения в первой порции и всего на статью. */
// Запас первой порции: по замеру 24.12.2026 зрение отклонило 2 фото из 224 показанных, поэтому +2 (было +8: восемь карточек на статью писались зря).
const FIRST_EXTRA = 2;
const MAX_CHECKED = 70;
// С контролёром фото (photoJudge.ts) до карточки доходит 40–70 % показанных: показываем больше и порциями крупнее.
const MAX_CHECKED_JUDGE = 140;
const VISION_CONCURRENCY = 6;
/**
 * Окрашивание волос: фото с собранными волосами (пучок, хвост, высокая укладка) темам окрашивания не показываем — цвет и переходы
 * на них не оценить (28.12.2026: в «Мелірування на русяве волосся» прошли пучки со спины). Проверка по разбору базы
 * (ArtPhoto.facts.styling), без модели; распущенные волосы и «мальвинка» остаются.
 */
const STYLING_NOT: Record<string, RegExp> = { "hair-color": /\b(updo|up-do|bun|chignon|top ?knot|ponytail|pony tail|french twist|pinned up|pulled back|swept up)\b/i };

export type Candidate = { id: string; sha: string; url: string; articleId: string; sourceDomain: string; creditName: string; creditUrl: string; aiScore: number; sig: string; own: boolean; facts: Record<string, unknown>; description: string };

/* ---------- Карточка фото из базы (без модели) ---------- */

const EMPTY_VALUE = /^(n\/?a|none|unknown|not (visible|shown|applicable|specified)|null|-+)$/i;
function val(v: unknown): string {
  const s = (Array.isArray(v) ? v.map(String).join(", ") : typeof v === "string" || typeof v === "number" ? String(v) : "").replace(/\s+/g, " ").trim();
  return EMPTY_VALUE.test(s) ? "" : s;
}
const parts = (list: Array<[string, unknown]>) => list.map(([name, v]) => [name, val(v)] as const).filter(([, v]) => v).map(([name, v]) => (name ? `${name}: ${v}` : v)).join("; ");

/** Чего в разборе базы нет: автор видит это в карточке и не выдумывает (поле not_visible, как в карточке зрения). */
const NOT_IN_DB: Record<string, string[]> = {
  nails: ["application technique or product type (gel, acrylic, press-on)", "exact tip width and the smile line shape unless stated above", "cuticle line, side walls, thickness at the free edge", "rings, sleeves, what the hand holds, skin tone", "the side profile of the nails"],
  hairstyles: ["how the style is fastened (pins, elastic, clip, ribbon) unless stated above", "how the ends are tucked, flyaways, exact height on the head unless stated above", "hair thickness unless stated above", "clothes, earrings, accessories", "products and tools used"],
  haircuts: ["where the layers start and how thick the ends are unless stated above", "the line at the nape and how the ends lie on the neck", "hair thickness unless stated above", "face shape, clothes, accessories", "products and tools used"],
  "hair-color": ["root colour and where the lightening starts unless stated above", "how wide the lighter pieces are and where exactly they sit unless stated above", "natural colour, number of sessions, products", "lighting of the shot (the tone may look warmer or cooler in life)", "how the ends look (dry or glossy) unless stated above"],
};

/**
 * Карточка ниши из разбора базы: ArtPhoto.facts (ногти: shape_length, colors, decor, finish, standout, craft, framing; волосы: cut, length,
 * bangs, colour, parting, styling, texture, standout, framing) + description. Оценочные поля базы (difficulty, occasion) не берём:
 * это не то, что видно. Пустая карточка (нет ни facts, ни описания) — null.
 */
export function dbCard(vertical: string, facts: Record<string, unknown>, description: string): Record<string, unknown> | null {
  const f = facts ?? {};
  const details = [val(f.standout), val(f.craft)].filter(Boolean);
  let card: Record<string, unknown>;
  if (vertical === "nails") card = { shape_length: val(f.shape_length), colours: val(f.colors), design: val(f.decor), finish: val(f.finish), details, shot: val(f.framing) };
  else if (vertical === "hairstyles") card = { style: val(f.styling), hair: parts([["length", f.length], ["texture", f.texture], ["colour", f.colour], ["cut", f.cut]]), front: parts([["parting", f.parting], ["fringe", f.bangs]]), details, view: val(f.framing) };
  else if (vertical === "haircuts") card = { cut: parts([["", f.cut], ["length", f.length]]), fringe: val(f.bangs), hair: parts([["texture", f.texture], ["colour", f.colour]]), styling: parts([["", f.styling], ["parting", f.parting]]), details, view: val(f.framing) };
  else card = { colour: val(f.colour), hair: parts([["length", f.length], ["cut", f.cut], ["texture", f.texture], ["fringe", f.bangs]]), styling: parts([["", f.styling], ["parting", f.parting]]), details, view: val(f.framing) };
  const desc = String(description ?? "").replace(/\s+/g, " ").trim();
  if (desc) card.description = desc;
  const filled = Object.values(card).filter((v) => (Array.isArray(v) ? v.length : v)).length;
  if (!filled) return null;
  card.not_visible = NOT_IN_DB[vertical] ?? [];
  return card;
}
/** ArtPhoto.facts как объект: сырой запрос к MariaDB отдаёт JSON-колонку строкой (Prisma-запрос — объектом). */
export function factsObj(v: unknown): Record<string, unknown> {
  let x = v;
  if (typeof x === "string") { try { x = JSON.parse(x); } catch { return {}; } }
  return x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : {};
}
/** Насколько полон разбор фото в базе: среди размещений одного файла берём самое полное. */
export const richness = (facts: unknown, description: unknown) => String(description ?? "").trim().length + Object.values(factsObj(facts)).filter((v) => val(v)).length * 40;

const stripTags = (s: string) => s.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();

/** «Джерело» под фото — как на сайтах: из подписи фото (ссылка и название источника), иначе домен источника. */
export function creditOf(caption: string, sourceDomain: string, sourcePageUrl: string): { name: string; url: string } {
  const a = /<a\s[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/i.exec(caption ?? "");
  if (a && /^https?:\/\//i.test(a[1]) && stripTags(a[2])) return { name: stripTags(a[2]).slice(0, 120), url: a[1].slice(0, 1000) };
  const plain = stripTags(caption ?? "").replace(/^(photo credit|image credit|courtesy of|source|credit|via|photo by|photo)\s*:?\s*/i, "").trim();
  const name = (plain && plain.length <= 80 ? plain : "") || sourceDomain || "";
  return { name, url: /^https?:\/\//i.test(sourcePageUrl ?? "") ? sourcePageUrl.slice(0, 1000) : "" };
}

/** Детерминированная «случайность» для порядка кандидатов (номер статьи меняет порядок). */
function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return (h >>> 0) / 4294967296;
}

/** Все свободные фото темы у команды, уже в порядке показа модели зрения: сначала разные статьи, разные признаки и разные источники. */
export async function topicCandidates(p: { teamId: string; vertical: Vertical; core: string; cfg: NCfg; seq: number; lang?: string }): Promise<{ list: Candidate[]; articles: number; total: number }> {
  type Row = { id: string; articleId: string; sha256: string; wpUrl: string; caption: string; sourceDomain: string; sourcePageUrl: string; facts: unknown; description: string | null; aiScore: number | null };
  const bySha = new Map<string, Row & { own: boolean }>();
  // Самый полный разбор файла среди всех его размещений в статьях темы (размещение для адреса и подписи выбирается отдельно).
  const richest = new Map<string, { facts: unknown; description: string | null; n: number }>();
  const strict = new Set<string>();
  let mine = new Map<string, boolean>();
  let total = 0;
  if (isFeatureCore(p.core)) {
    // Тема по разбору фото: файлы ниши, у которых в разборе есть все признаки темы (features.ts). Все они стояли в обычных статьях.
    const rows = await featurePhotos(p.teamId, p.vertical, p.core);
    for (const r of rows) {
      bySha.set(r.sha256, { ...r, own: true });
      richest.set(r.sha256, { facts: r.facts, description: r.description, n: 1 });
      mine.set(r.articleId, false);
    }
    total = bySha.size;
  } else {
    const arts = await prisma.$queryRaw<Array<{ id: string; keyword: string; number: number | null; mashup: bigint | number }>>(Prisma.sql`
      SELECT a.id, a.keyword, r.number, (c.articleId IS NOT NULL OR r.forCopy = 1) AS mashup
      FROM Article a
      JOIN ArtRecipe r ON r.id = a.recipeId
      LEFT JOIN CopyArticle c ON c.articleId = a.id
      WHERE a.teamId = ${p.teamId} AND a.publishedAt IS NOT NULL AND a.wpUrl IS NOT NULL AND r.number IN (${Prisma.join(SCENARIO_NUMBERS)})`);
    mine = new Map<string, boolean>();
    for (const a of arts) {
      if (verticalOf(a.number, a.keyword).vertical !== p.vertical) continue;
      if (splitKeyword(a.keyword).core !== p.core) continue;
      mine.set(a.id, Number(a.mashup) === 1);
    }

    const ids = [...mine.keys()];
    for (let i = 0; i < ids.length; i += 1000) {
      const rows = await prisma.$queryRaw<Row[]>(Prisma.sql`
        SELECT id, articleId, sha256, wpUrl, caption, sourceDomain, sourcePageUrl, facts, description, aiScore FROM ArtPhoto
        WHERE articleId IN (${Prisma.join(ids.slice(i, i + 1000))}) AND excluded = 0 AND wpUrl IS NOT NULL AND wpUrl <> '' AND sha256 IS NOT NULL AND width >= ${BIG_WIDTH}
        ORDER BY id`);
      for (const r of rows) {
        const own = mine.get(r.articleId) === false; // стояло в обычной статье этой же темы — проверку прошло
        const prev = bySha.get(r.sha256);
        const n = richness(r.facts, r.description);
        if (n > (richest.get(r.sha256)?.n ?? -1)) richest.set(r.sha256, { facts: r.facts, description: r.description, n });
        if (!prev || (own && !prev.own) || (own === prev.own && (r.aiScore ?? 0) > (prev.aiScore ?? 0))) bySha.set(r.sha256, { ...r, own });
      }
    }
    total = bySha.size;
    // Строгое правило для фото, которые в этой теме стоят только в мешапе: файл должен стоять в любой обычной опубликованной статье.
    const toCheck = [...bySha.values()].filter((r) => !r.own).map((r) => r.sha256);
    for (let i = 0; i < toCheck.length; i += 500) {
      const rows = await prisma.$queryRaw<Array<{ s: string }>>(Prisma.sql`
        SELECT DISTINCT p.sha256 s FROM ArtPhoto p
        JOIN Article a ON a.id = p.articleId
        JOIN ArtRecipe r ON r.id = a.recipeId
        LEFT JOIN CopyArticle c ON c.articleId = a.id
        WHERE p.sha256 IN (${Prisma.join(toCheck.slice(i, i + 500))}) AND p.excluded = 0 AND p.wpUrl IS NOT NULL AND p.wpUrl <> ''
          AND a.publishedAt IS NOT NULL AND a.wpUrl IS NOT NULL AND r.number IN (${Prisma.join(SCENARIO_NUMBERS)}) AND c.articleId IS NULL AND r.forCopy = 0`);
      for (const r of rows) strict.add(r.s);
    }
  }
  const shas = [...bySha.keys()];
  const busy = new Set<string>();
  for (let i = 0; i < shas.length; i += 1000) {
    const part = shas.slice(i, i + 1000);
    const [used, skipped] = await Promise.all([
      prisma.fashionPhotoUse.findMany({ where: { teamId: p.teamId, lang: p.lang ?? "uk", sha256: { in: part } }, select: { sha256: true } }),
      prisma.fashionPhotoSkip.findMany({ where: { teamId: p.teamId, vertical: p.vertical, core: p.core, sha256: { in: part } }, select: { sha256: true } }),
    ]);
    for (const r of [...used, ...skipped]) busy.add(r.sha256);
  }
  const framingNot = p.cfg.framing_not ? new RegExp(p.cfg.framing_not, "i") : null;
  const stylingNot = STYLING_NOT[p.vertical] ?? null;
  const pool: Candidate[] = [];
  for (const r of bySha.values()) {
    if (busy.has(r.sha256) || (!r.own && !strict.has(r.sha256))) continue;
    const best = richest.get(r.sha256);
    const f = factsObj(best?.facts);
    if (framingNot && framingNot.test(String(f.framing ?? ""))) continue;
    if (stylingNot && stylingNot.test(String(f.styling ?? ""))) continue;
    const sig = p.cfg.sig_keys.map((k) => String(f[k] ?? "").toLowerCase().split(/[ ,]/).slice(0, 2).join(" ")).join("|");
    const credit = creditOf(r.caption, r.sourceDomain, r.sourcePageUrl);
    pool.push({ id: r.id, sha: r.sha256, url: r.wpUrl, articleId: r.articleId, sourceDomain: r.sourceDomain, creditName: credit.name, creditUrl: credit.url, aiScore: r.aiScore ?? 0, sig: sig.replace(/\|/g, "").trim() ? sig : "", own: r.own, facts: f, description: String(best?.description ?? "") });
  }
  // Порядок: оценка проверки от 9 — вперёд, внутри — перемешано (у каждой статьи темы свой порядок).
  pool.sort((a, b) => Number(b.aiScore >= 9) - Number(a.aiScore >= 9) || hash(`${a.sha}|${p.seq}`) - hash(`${b.sha}|${p.seq}`));
  const out: Candidate[] = [];
  const taken = new Set<string>(), seenArt = new Set<string>(), seenSig = new Set<string>(), seenDom = new Set<string>();
  // Разные «виды» фото (длина, фактура, форма, вещь — features.ts): одного вида в начале очереди не больше двух, потом не больше четырёх.
  const vary = new Map<string, string>(); for (const c of pool) vary.set(c.sha, varietyKey(p.vertical, c.facts, p.core));
  const varyN = new Map<string, number>();
  for (const pass of [{ art: true, sig: true, dom: true, cap: 2 }, { art: true, sig: true, dom: false, cap: 2 }, { art: true, sig: false, dom: false, cap: 4 }, { art: false, sig: false, dom: false, cap: Infinity }]) {
    for (const c of pool) {
      if (taken.has(c.sha)) continue;
      const vk = vary.get(c.sha) ?? "";
      if (vk && (varyN.get(vk) ?? 0) >= pass.cap) continue;
      if (pass.art && seenArt.has(c.articleId)) continue;
      if (pass.sig && c.sig && seenSig.has(c.sig)) continue;
      if (pass.dom && c.sourceDomain && seenDom.has(c.sourceDomain)) continue;
      if (vk) varyN.set(vk, (varyN.get(vk) ?? 0) + 1);
      taken.add(c.sha); seenArt.add(c.articleId); if (c.sig) seenSig.add(c.sig); if (c.sourceDomain) seenDom.add(c.sourceDomain);
      out.push(c);
    }
  }
  return { list: out, articles: mine.size, total };
}

/** Открывается ли фото по адресу: 4xx/5xx — пропускаем; 404 и 410 — пропускаем насовсем. */
async function urlState(url: string): Promise<"ok" | "gone" | "bad"> {
  try {
    const res = await fetch(url, { method: "HEAD", redirect: "follow", signal: AbortSignal.timeout(12_000), headers: { "User-Agent": "Mozilla/5.0" } });
    if (res.status === 404 || res.status === 410) return "gone";
    if (res.status === 405 || res.status === 501) return "ok";
    return res.status >= 400 ? "bad" : "ok";
  } catch {
    return "bad";
  }
}

async function mapLimit<T>(items: T[], limit: number, fn: (x: T) => Promise<void>): Promise<void> {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (i < items.length) await fn(items[i++]);
  }));
}

// Подбор фото — по одному на команду за раз: две статьи одной темы не должны взять одни и те же фото.
const chains = new Map<string, Promise<unknown>>();
function exclusive<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const run = (chains.get(key) ?? Promise.resolve()).then(fn, fn);
  chains.set(key, run.catch(() => undefined));
  return run;
}

export type PickResult = { photos: Ph20[]; checked: number; rejected: number; pool: number; noData: number; dupes: number; /** отклонил контролёр фото */ judged: number; /** взято из запаса «частично по теме» */ softUsed?: number };

/** Сколько фото прошлых статей темы сравниваем с новыми кандидатами. */
const USED_COMPARE = 60;
const tick = () => new Promise<void>((r) => setImmediate(r));

/** Адрес фото, с которым кандидат — один и тот же снимок (photo-dup.ts); пусто, если повтора нет или сравнить не удалось. */
async function twinOf(sig: ShotSig | null | undefined, picked: Array<{ url: string; sig: ShotSig | null | undefined }>, taken: Array<{ url: string; sig: ShotSig }>): Promise<string> {
  if (!sig) return "";
  try {
    for (const o of [...picked, ...taken]) {
      if (!o.sig) continue;
      if (shotScore(sig, o.sig) >= SAME_SHOT) return o.url;
      await tick();
    }
  } catch {
    return "";
  }
  return "";
}
export type CardSource = "db" | "vision";
/** Короткая подборка вместо ошибки «мало фото» (30.12.2026): статья выходит на 5–9 идей, если по теме набралось хотя бы 5 годных фото. */
const SHORT_OK = process.env.FASHION_SHORT_OK === "on";

/**
 * Подбирает 20 фото и закрепляет их за статьёй (`commit` выполняется под той же блокировкой, что и подбор).
 * Ошибка «мало фото» — если подтверждённых меньше 20.
 */
export async function pickPhotos(p: { teamId: string; vertical: Vertical; core: string; cfg: NCfg; t: NTopic; seq: number; lang?: string; call: CallJson; cards: CardSource; count?: number; dedupe?: boolean; commit: (photos: Ph20[]) => Promise<void> }): Promise<PickResult> {
  let N = Math.max(5, Math.min(40, Math.round(p.count ?? PHOTOS_PER_ARTICLE)));
  return exclusive(p.teamId, async () => {
    const { list, articles, total } = await topicCandidates(p);
    // Слово владельца 30.12.2026 (выключатель FASHION_SHORT_OK=on): когда фото по теме мало, статья не падает, а выходит короткой
    // подборкой на 5–9 идей — сколько фото есть. Меньше 6 кандидатов — по-прежнему ошибка.
    if (SHORT_OK && list.length < N && list.length >= 6) N = Math.max(5, list.length - 1);
    if (list.length < N) throw new Error(`Мало свободных фото по теме: ${list.length} из нужных ${N} (статей-доноров ${articles}, фото от ${BIG_WIDTH} px всего ${total}; остальные уже заняты, отклонены или не прошли строгую проверку).`);
    if (p.cards === "db") {
      // Карточки из базы: модель не вызывается. Идём по кандидатам в их порядке, пока не наберём 20 с разбором и открывающимся адресом.
      const picked: Array<Candidate & { card: Record<string, unknown> }> = [];
      const gone: Array<{ sha256: string; reason: string }> = [];
      let seen = 0, noData = 0, badUrl = 0;
      while (picked.length < N && seen < list.length) {
        const batch = list.slice(seen, seen + (N - picked.length) + 4);
        seen += batch.length;
        const ok = new Map<string, Record<string, unknown>>();
        await mapLimit(batch, VISION_CONCURRENCY, async (c) => {
          const card = dbCard(p.vertical, c.facts, c.description);
          if (!card) { noData++; return; }
          const st = await urlState(c.url);
          if (st === "ok") ok.set(c.sha, card);
          else { badUrl++; if (st === "gone") gone.push({ sha256: c.sha, reason: "фото не открывается на сайте (404)" }); }
        });
        for (const c of batch) { const card = ok.get(c.sha); if (card && picked.length < N) picked.push({ ...c, card }); }
      }
      if (gone.length) await prisma.fashionPhotoSkip.createMany({ data: gone.map((s) => ({ teamId: p.teamId, vertical: p.vertical, core: p.core, ...s })), skipDuplicates: true });
      if (picked.length < N) throw new Error(`Набралось ${picked.length} фото из ${seen} просмотренных, нужно ${N} (без разбора в базе: ${noData}, адрес не открылся: ${badUrl}).`);
      const photos: Ph20[] = picked.map((g, i) => ({ k: i + 1, id: g.id, sha: g.sha, url: g.url, sourceDomain: g.sourceDomain, creditName: g.creditName, creditUrl: g.creditUrl, card: g.card, visionCost: 0 }));
      await p.commit(photos);
      return { photos, checked: seen, rejected: badUrl, pool: list.length, noData, dupes: 0, judged: 0 };
    }
    const good: Array<Candidate & { card: Record<string, unknown>; visionCost: number }> = [];
    const skips: Array<{ sha256: string; reason: string }> = [];
    let checked = 0, rejected = 0, visionErrors = 0, lastError = "";
    // Повтор кадра: отпечатки фото, прошедших зрение, и фото, уже стоящих в других статьях команды по этой теме.
    const sigs = new Map<string, ShotSig | null>();
    const taken: Array<{ url: string; sig: ShotSig }> = [];
    let dupes = 0, judged = 0, softUsed = 0;
    // Запас контролёра: фото «частично по теме» (см. photoJudge.ts) — в дело идут, только если остальных не хватило.
    const reserve: Array<{ c: (typeof list)[number]; reason: string }> = [];
    let fromReserve = false;
    const limit = Math.min(list.length, JUDGE_ON ? MAX_CHECKED_JUDGE : MAX_CHECKED);
    if (p.dedupe) {
      try {
        const prev = await prisma.fashionArticle.findMany({ where: { teamId: p.teamId, vertical: p.vertical, core: p.core, lang: p.lang ?? "uk" }, select: { data: true }, orderBy: { createdAt: "desc" }, take: 6 });
        const urls = [...new Set(prev.flatMap((r) => ((r.data as { photos?: Array<{ url?: string }> } | null)?.photos ?? []).map((x) => String(x?.url ?? "")).filter(Boolean)))].slice(0, USED_COMPARE);
        await mapLimit(urls, VISION_CONCURRENCY, async (url) => {
          const sig = await shotSigOfUrl(url);
          if (sig) taken.push({ url, sig });
        });
      } catch {
        taken.length = 0;
      }
    }
    while (good.length < N && (checked < limit || reserve.length)) {
      const need = N - good.length;
      fromReserve = checked >= limit;
      const batch = fromReserve ? reserve.splice(0, need + 2).map((x) => x.c) : list.slice(checked, Math.min(limit, checked + (JUDGE_ON ? need * 2 + 4 : checked === 0 ? N + FIRST_EXTRA : need + 4)));
      if (!fromReserve) checked += batch.length;
      const cards = new Map<string, { card: Record<string, unknown>; cost: number }>();
      await mapLimit(batch, VISION_CONCURRENCY, async (c) => {
        const st = await urlState(c.url);
        if (st !== "ok") {
          if (st === "gone") skips.push({ sha256: c.sha, reason: "фото не открывается на сайте (404)" });
          return;
        }
        try {
          if (JUDGE_ON && !fromReserve) {
            // Контролёр: отдельный строгий вопрос «по теме ли фото» до карточки; отклонённое на карточку не тратится.
            const jr = await p.call(L6, "", [{ type: "text", text: judgePrompt(p.vertical, p.t.en) }, { type: "image_url", image_url: { url: c.url, detail: "high" } }], 200, 0.1, false, "vision");
            const v = judgeVerdict(p.vertical, jr.json);
            if (v.soft) { reserve.push({ c, reason: v.reason }); return; }
            if (!v.ok) { judged++; skips.push({ sha256: c.sha, reason: v.reason }); return; }
          }
          const r = await p.call(L6, "", [{ type: "text", text: p.cfg.card_prompt(p.t) }, { type: "image_url", image_url: { url: c.url, detail: "high" } }], 900, 0.2, false, "vision");
          cards.set(c.sha, { card: r.json as Record<string, unknown>, cost: r.cost });
          const j = r.json as Record<string, unknown>;
          if (p.dedupe && j.on_topic !== false && !String(j.problem ?? "").trim() && !sigs.has(c.sha)) sigs.set(c.sha, await shotSigOfUrl(c.url));
        } catch (e) {
          if ((e as { fatal?: boolean; stop?: boolean }).fatal || (e as { stop?: boolean }).stop) throw e;
          visionErrors++;
          lastError = e instanceof Error ? e.message : String(e);
        }
      });
      for (const c of batch) {
        const v = cards.get(c.sha);
        if (!v) continue;
        const problem = String(v.card.problem ?? "").trim();
        if (v.card.on_topic === false || problem) {
          rejected++;
          skips.push({ sha256: c.sha, reason: (problem || "не по теме").slice(0, 300) });
          continue;
        }
        if (good.length < N) {
          const twin = p.dedupe ? await twinOf(sigs.get(c.sha), good.map((g) => ({ url: g.url, sig: sigs.get(g.sha) })), taken) : "";
          if (twin) {
            dupes++;
            skips.push({ sha256: c.sha, reason: `повтор кадра: тот же снимок, что и ${twin}`.slice(0, 300) });
            continue;
          }
          const card = { ...v.card };
          delete card.on_topic;
          delete card.problem;
          good.push({ ...c, card, visionCost: v.cost });
          if (fromReserve) softUsed++;
        }
      }
    }
    // Неиспользованный запас этой теме больше не показываем (иначе контролёр платит за те же фото при каждой статье темы).
    if (good.length >= N) for (const x of reserve) { judged++; skips.push({ sha256: x.c.sha, reason: x.reason }); }
    if (skips.length) await prisma.fashionPhotoSkip.createMany({ data: skips.map((s) => ({ teamId: p.teamId, vertical: p.vertical, core: p.core, ...s })), skipDuplicates: true });
    if (good.length < N && !(SHORT_OK && good.length >= 5)) throw new Error(`Модель зрения подтвердила ${good.length} фото из ${checked} показанных, нужно ${N} (не по теме или с помехой: ${rejected}${judged ? `, отклонил контролёр: ${judged}` : ""}${dupes ? `, повторов кадра: ${dupes}` : ""}${visionErrors ? `, ошибок зрения: ${visionErrors} — ${lastError.slice(0, 160)}` : ""}).`);
    const photos: Ph20[] = good.map((g, i) => ({ k: i + 1, id: g.id, sha: g.sha, url: g.url, sourceDomain: g.sourceDomain, creditName: g.creditName, creditUrl: g.creditUrl, card: g.card, visionCost: g.visionCost }));
    await p.commit(photos);
    return { photos, checked, rejected, pool: list.length, noData: 0, dupes, judged, softUsed };
  });
}
