/**
 * Fashion генератор: темы «по разбору фото» (FashionFeatureTopic). Тема = запрос страны, разобранный на признаки («каре + чубчик»);
 * фото под неё берутся не по ключу, под которым их когда-то публиковали, а по разбору самого фото (ArtPhoto.facts).
 * Ядро такой темы в статьях, прогонах и настройке темы — «f:» + признаки через «+» в алфавитном порядке («f:bangs+bob»).
 * Правила фото те же, что у банка: статья опубликована, обычная (не мешап), женский сценарий, фото не исключено, есть адрес
 * в WordPress, ширина от 700 px, разбор на английском. Словарь признаков — featureDict.ts (собирается из features.py).
 */
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { BIG_WIDTH, PHOTOS_PER_ARTICLE } from "./bank";
import { FEATURE_BIND, FEATURE_DICT, FEATURE_EXCLUDE, type FeatureDef } from "./featureDict";
import { SCENARIO_NICHE, verticalOf, type Vertical } from "./vertical";

export const FEATURE_PREFIX = "f:";
export const isFeatureCore = (core: string): boolean => core.startsWith(FEATURE_PREFIX);
export const featureCore = (features: string): string => FEATURE_PREFIX + features;
export const featuresOf = (core: string): string[] => (isFeatureCore(core) ? core.slice(FEATURE_PREFIX.length).split("+").filter(Boolean) : []);

type Niche = keyof typeof FEATURE_DICT;
export const nicheOf = (vertical: string): Niche => (vertical === "nails" ? "nails" : vertical === "outfits" ? "outfits" : "hair");

type Def = FeatureDef & { rx: RegExp; onlyRx: RegExp | null; noRx: RegExp | null };
const compiled = new Map<Niche, Def[]>();
function defs(niche: Niche) {
  let d = compiled.get(niche);
  if (!d) { d = FEATURE_DICT[niche].map((f) => ({ ...f, rx: new RegExp(f.en, "i"), onlyRx: f.only ? new RegExp(f.only, "i") : null, noRx: f.no ? new RegExp(f.no, "i") : null })); compiled.set(niche, d); }
  return d;
}
const excludeRx = new Map<string, RegExp>(Object.entries(FEATURE_EXCLUDE).map(([n, rx]) => [n, new RegExp(rx, "i")]));
/** Части поля для «главного цвета»: запятая, точка с запятой, косая черта и связки with / and / to. Первая часть — главная. */
const MAIN_SPLIT = /[,;/]|\s+(?:with|and|to)\s+/;
const BIND_SEP = "~";
/** Известны ли словарю все признаки темы (словарь могли поменять после подсчёта тем). */
export const unknownFeatures = (vertical: string, ids: string[]): string[] => ids.filter((id) => !defs(nicheOf(vertical)).some((f) => f.id === id));

const CYR = /[а-яёіїєґ]/i;
function factsOf(v: unknown): Record<string, unknown> | null {
  let x = v;
  if (typeof x === "string") { if (CYR.test(x)) return null; try { x = JSON.parse(x); } catch { return null; } }
  if (!x || typeof x !== "object" || Array.isArray(x)) return null;
  return CYR.test(JSON.stringify(x)) ? null : (x as Record<string, unknown>);
}
const text = (v: unknown) => (typeof v === "string" ? v : Array.isArray(v) ? v.map(String).join(", ") : v == null ? "" : String(v));

/**
 * Группы признаков, по которым фото одной статьи должны различаться (длина, фактура, укладка, стрижка; форма, длина, дизайн; низ, верх,
 * обувь). Разбор трёх пробных статей 26.12.2026: 15 почти одинаковых фото («тёмная основа и карамельные пряди») дали 15 похожих абзацев.
 */
const VARIETY: Record<Niche, string[][]> = {
  hair: [["short", "medium", "long"], ["curly", "wavy", "straight"], ["bun", "ponytail", "braid", "updo", "halfup"], ["bob", "pixie", "shag", "layers", "mullet"]],
  nails: [["almond", "square", "oval", "stiletto", "coffin"], ["short", "long"], ["french", "ombre", "flowers", "hearts", "marble", "stones", "dots", "animal", "lines", "stars", "butterfly", "glitter", "chrome", "matte", "cateye", "pearl"]],
  outfits: [["jeans", "widejeans", "skirt", "dress", "trousers", "shorts", "leggings", "jumpsuit"], ["blazer", "trench", "coat", "leatherjacket", "denimjacket", "jacket", "cardigan", "vest", "sweater", "hoodie", "shirt", "tshirt"], ["sneakers", "boots", "cowboyboots", "heels", "loafers", "sandals", "ballet"]],
};
/** «Вид» фото для разнообразия подборки: по одному признаку из каждой группы, без признаков самой темы. Пусто — разбор ничего не дал. */
export function varietyKey(vertical: string, facts: Record<string, unknown>, core: string): string {
  const niche = nicheOf(vertical); const own = featuresOf(core); const has = photoFeatures(niche, facts) ?? [];
  const key = VARIETY[niche].map((g) => g.find((id) => has.includes(id) && !own.includes(id)) ?? "").join("|");
  return key.split("|").some(Boolean) ? key : "";
}

/**
 * Признаки фото по его разбору: id признаков и связки «уточнение~вещь» (одежда). null — фото в нише не берётся (педикюр).
 * Поле с несколькими значениями проверяется по частям («no bangs» не должно стать чёлкой). Та же логика — в
 * keyword-data/features/photofeat.py (подсчёт тем): менять только вместе.
 *
 * 26.12.2026, пробный прогон: признак считался по любому упоминанию, и в «нюдовий манікюр» шли фото «нюдовая основа, бордовые
 * кончики», в «червоний» — одна красная точка среди семи цветов, в «короткі нігті» — педикюр, в «білі джинси» — джинсы и белая
 * футболка. Теперь цвет ногтей — главный (первый названный) и не пёстрый, нюд — только нейтральные цвета без рисунка, фото ног
 * вне маникюра, а цвет, ткань, длина и посадка одежды должны стоять в разборе рядом с вещью.
 */
export function photoFeatures(niche: Niche, facts: Record<string, unknown>): string[] | null {
  const whole = Object.values(facts).map(text).join(" | ").toLowerCase();
  if (excludeRx.get(niche)?.test(whole)) return null;
  const out: string[] = [];
  for (const f of defs(niche)) {
    if (f.noRx?.test(whole)) continue;
    for (const fld of f.fields) {
      const v = text(facts[fld]).toLowerCase();
      if (!v) continue;
      if (f.main || f.onlyRx || f.maxparts) {
        const parts = v.split(MAIN_SPLIT).map((p) => p.trim()).filter(Boolean);
        if (!parts.length || (f.maxparts && parts.length > f.maxparts)) continue;
        if (f.main ? !f.rx.test(parts[0]) : !parts.some((p) => f.rx.test(p))) continue;
        if (f.onlyRx && !parts.every((p) => f.onlyRx!.test(p))) continue;
        out.push(f.id); break;
      }
      if (v.split(/[,;]/).some((part) => f.rx.test(part.trim()))) { out.push(f.id); break; }
    }
  }
  const b = FEATURE_BIND[niche];
  if (b) {
    const mods = defs(niche).filter((f) => b.mods.includes(f.kind)), items = defs(niche).filter((f) => b.items.includes(f.kind));
    const seen = new Set<string>();
    for (const fld of b.fields) for (const part of text(facts[fld]).toLowerCase().split(/[,;]/)) {
      const im = items.filter((f) => f.rx.test(part));
      if (im.length) for (const m of mods) if (m.rx.test(part)) for (const i of im) seen.add(m.id + BIND_SEP + i.id);
    }
    out.push(...[...seen].sort());
  }
  return out;
}

/** Требования темы к фото: группы признаков, из каждой у фото должен быть хотя бы один. Уточнение одежды требуется рядом с вещью. */
export function needOf(vertical: string, core: string): string[][] {
  const niche = nicheOf(vertical); const ids = featuresOf(core); const b = FEATURE_BIND[niche];
  const kind = new Map(defs(niche).map((f) => [f.id, f.kind]));
  const mods = b ? ids.filter((i) => b.mods.includes(kind.get(i) ?? "")) : [], items = b ? ids.filter((i) => b.items.includes(kind.get(i) ?? "")) : [];
  if (!mods.length || !items.length) return ids.map((i) => [i]);
  return [...ids.filter((i) => !mods.includes(i)).map((i) => [i]), ...mods.map((m) => items.map((i) => m + BIND_SEP + i))];
}

export type NichePhoto = { id: string; articleId: string; sha256: string; wpUrl: string; caption: string; sourceDomain: string; sourcePageUrl: string; facts: Record<string, unknown>; description: string | null; aiScore: number | null; features: string[] };

/**
 * Все фото ниши у команды, годные для тем по разбору: одна запись на файл (sha256) — размещение с самым полным английским разбором.
 * Фото из статей, снятых правилом тематик (свадьба, детское, мужское, тату), не берутся.
 */
export async function nichePhotos(teamId: string, vertical: string): Promise<Map<string, NichePhoto>> {
  const niche = nicheOf(vertical);
  const numbers = Object.entries(SCENARIO_NICHE).filter(([, n]) => n === niche).map(([k]) => Number(k));
  const arts = await prisma.$queryRaw<Array<{ id: string; keyword: string; number: number }>>(Prisma.sql`
    SELECT a.id, a.keyword, r.number
    FROM Article a
    JOIN ArtRecipe r ON r.id = a.recipeId
    LEFT JOIN CopyArticle c ON c.articleId = a.id
    WHERE a.teamId = ${teamId} AND a.publishedAt IS NOT NULL AND a.wpUrl IS NOT NULL AND r.number IN (${Prisma.join(numbers)})
      AND c.articleId IS NULL AND r.forCopy = 0`);
  const ids = arts.filter((a) => verticalOf(a.number, a.keyword).vertical).map((a) => a.id);
  type Row = Omit<NichePhoto, "facts" | "features"> & { facts: unknown };
  const out = new Map<string, NichePhoto & { n: number }>();
  for (let i = 0; i < ids.length; i += 1000) {
    const rows = await prisma.$queryRaw<Row[]>(Prisma.sql`
      SELECT id, articleId, sha256, wpUrl, caption, sourceDomain, sourcePageUrl, facts, description, aiScore FROM ArtPhoto
      WHERE articleId IN (${Prisma.join(ids.slice(i, i + 1000))}) AND excluded = 0 AND wpUrl IS NOT NULL AND wpUrl <> '' AND sha256 IS NOT NULL
        AND width >= ${BIG_WIDTH} AND facts IS NOT NULL
      ORDER BY id`);
    for (const r of rows) {
      const facts = factsOf(r.facts);
      if (!facts) continue;
      const n = Object.values(facts).filter((v) => text(v).trim()).length * 40 + String(r.description ?? "").trim().length;
      const prev = out.get(r.sha256);
      if (prev && prev.n >= n) continue;
      const features = photoFeatures(niche, facts);
      if (!features) continue;
      out.set(r.sha256, { ...r, facts, features, n });
    }
  }
  return out;
}

/** Фото ниши, у которых есть все признаки темы. */
export async function featurePhotos(teamId: string, vertical: string, core: string): Promise<NichePhoto[]> {
  const need = featuresOf(core);
  const bad = unknownFeatures(vertical, need);
  if (!need.length || bad.length) throw new Error(`Тема по разбору фото «${core}»: признаков ${bad.join(", ") || "нет"} нет в словаре — пересчитайте темы.`);
  const groups = needOf(vertical, core);
  return [...(await nichePhotos(teamId, vertical)).values()].filter((p) => groups.every((g) => g.some((id) => p.features.includes(id))));
}

/* ---------- Сколько свободных фото у тем (форма прогона и проверка перед запуском) ---------- */

// Признаки фото ниши меняются редко (новые публикации), а считаются 1–3 секунды: держим 10 минут. Занятые фото читаются каждый раз.
const INDEX_TTL = 10 * 60_000;
const indexCache = new Map<string, { at: number; byFeature: Map<string, Set<string>> }>();
async function featureIndex(teamId: string, vertical: string): Promise<Map<string, Set<string>>> {
  const key = `${teamId}|${nicheOf(vertical)}`;
  const hit = indexCache.get(key);
  if (hit && Date.now() - hit.at < INDEX_TTL) return hit.byFeature;
  const byFeature = new Map<string, Set<string>>();
  for (const p of (await nichePhotos(teamId, vertical)).values()) for (const f of p.features) (byFeature.get(f) ?? byFeature.set(f, new Set()).get(f)!).add(p.sha256);
  indexCache.set(key, { at: Date.now(), byFeature });
  return byFeature;
}

/** Свободные фото по темам (ядра «f:…») на языке: файлы со всеми признаками темы минус занятые статьями этого языка. */
export async function featureFree(teamId: string, lang: string, vertical: string, cores: string[]): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  if (!cores.length) return out;
  const [index, used] = await Promise.all([featureIndex(teamId, vertical), prisma.fashionPhotoUse.findMany({ where: { teamId, lang }, select: { sha256: true } })]);
  const busy = new Set(used.map((u) => u.sha256));
  for (const core of cores) {
    const sets = needOf(vertical, core).map((g) => { if (g.length === 1) return index.get(g[0]) ?? new Set<string>(); const u = new Set<string>(); for (const f of g) for (const s of index.get(f) ?? []) u.add(s); return u; }).sort((a, b) => a.size - b.size);
    let n = 0;
    if (sets.length) for (const sha of sets[0]) if (!busy.has(sha) && sets.every((s) => s.has(sha))) n++;
    out.set(core, n);
  }
  return out;
}

export type FeatureTopicRow = { core: string; features: string; key: string; volume: number; articles: number; generic: boolean; alts: Array<[string, number]> };

/** Темы по разбору фото для тематики и языка (все или только названные ядра), самые частотные первыми. */
export async function featureTopicRows(teamId: string, lang: string, vertical: Vertical | string, cores?: string[]): Promise<FeatureTopicRow[]> {
  const rows = await prisma.fashionFeatureTopic.findMany({
    where: { teamId, lang, vertical, articles: { gt: 0 }, ...(cores ? { features: { in: cores.map((c) => c.slice(FEATURE_PREFIX.length)) } } : {}) },
    orderBy: [{ volume: "desc" }, { key: "asc" }],
  });
  return rows.map((r) => ({
    core: featureCore(r.features), features: r.features, key: r.key, volume: r.volume, articles: r.articles, generic: r.generic,
    alts: (Array.isArray(r.alts) ? (r.alts as unknown as Array<[string, number]>) : []).filter((x) => Array.isArray(x) && x[0]),
  }));
}

/** Сколько статей темы ещё можно написать: отведённое по частоте минус написанное, но не больше, чем хватает свободных фото. */
export const featureLeft = (articles: number, written: number, free: number) => Math.max(0, Math.min(articles - written, Math.floor(free / PHOTOS_PER_ARTICLE)));
