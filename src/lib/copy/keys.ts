/**
 * Article Copy: разбор ключа статьи на ядро и формулировку.
 * «Classy Almond Nails 2027» → ядро «almond nails», формулировка «classy». Формулировки одного ядра владелец делал
 * специально разными для разных сайтов, поэтому похожие ключи считаются одной темой.
 */
export const PROJECT_SLUG = "copy";
/** teamId строк CopyCore при общем банке: ядра всех команд склеены в одну карту. */
export const SHARED_TEAM = "shared";
export const COPY = "/pinterest/copy";

/** Стандартный набор формулировок («» — ключ без приставки). */
export const FORMULATIONS = ["", "classy", "trendy", "simple", "aesthetic", "cute", "elegant", "chic"] as const;
/** Слова-приставки, которые не меняют тему (стоят первым словом ключа). */
const LEAD = new Set(["classy", "trendy", "simple", "aesthetic", "cute", "elegant", "chic", "easy", "best", "stunning", "charming", "dreamy", "gorgeous", "pretty", "beautiful", "stylish", "lovely"]);
/** Хвосты, которые не меняют тему. */
const TAIL = new Set(["ideas", "idea", "inspo", "inspiration"]);
const YEAR = /^20\d\d$/;

/** Запасные приставки, когда стандартные заняты (не меняют смысл темы; easy и best сюда не входят). */
export const EXTRA_FORMULATIONS = ["stylish", "pretty", "gorgeous", "stunning", "beautiful", "lovely", "dreamy", "charming"] as const;

/** Свободная формулировка ядра: случайная из стандартных, когда они кончились — из запасных; null — заняты все. */
export function pickModifier(used: Iterable<string>): string | null {
  const u = new Set(used);
  for (const pool of [FORMULATIONS, EXTRA_FORMULATIONS]) {
    const free = pool.filter((m) => !u.has(m));
    if (free.length) return free[Math.floor(Math.random() * free.length)];
  }
  return null;
}

/** Слова ядра, по которым считается разнообразие партии: без «головных» слов ниши и служебных. */
const HEAD_WORDS = new Set(["nails", "nail", "outfits", "outfit", "hair", "hairstyles", "hairstyle", "haircuts", "haircut", "ideas", "idea", "style", "styles", "look", "looks", "for", "with", "and", "the", "a", "of", "to", "in", "women", "woman", "girls", "ladies", "decor", "decorations", "decoration", "design", "designs", "home", "room"]);
export const clusterWords = (core: string) => core.split(" ").filter((w) => w.length > 2 && !HEAD_WORDS.has(w));
/** Кластер темы для сводки партии: первое содержательное слово ядра («almond nails» → almond). */
export const clusterOf = (core: string) => clusterWords(core)[0] ?? core;

/** Слова, которые не меняют тему, где бы они ни стояли (приставки, хвосты, служебные). */
const SIG_SKIP = new Set([...LEAD, ...TAIL, ...EXTRA_FORMULATIONS, "for", "and", "the", "with", "to", "of", "a", "in", "on", "women", "woman"]);
/** Синонимы головного слова: «short haircuts» = «short hairstyles» = «short hair». */
const SIG_SYN: Record<string, string> = { haircut: "hair", hairstyle: "hair", hairdo: "hair", look: "outfit" };
const singular = (w: string) => { const s = w.replace(/ies$/, "y").replace(/([^s])s$/, "$1"); return SIG_SYN[s] ?? s; };
/**
 * Подпись темы для проверки дублей: слова ключа без приставок/хвостов/года/служебных, в единственном числе, без порядка.
 * «Cute Cute Almond Nails 2027» = «almond nails»; «bathroom colors» = «bathroom color»; «apartment balcony» = «balcony ideas apartment»;
 * «nails and toes» = «toe nails». Партии сверяют темы по ней (23.11: точное сравнение ядер пропускало такие дубли).
 */
export const topicSig = (keyword: string) =>
  [...new Set((keyword.toLowerCase().match(/[a-z0-9]+/g) ?? []).filter((w) => !YEAR.test(w) && !SIG_SKIP.has(w)).map(singular))].sort().join(" ");

/** Ключ с другой приставкой: «Classy Almond Nail Ideas 2027» + chic → «Chic Almond Nail Ideas 2027». */
export function swapModifier(keyword: string, modifier: string): string {
  const words = keyword.trim().split(/\s+/);
  if (words.length > 1 && LEAD.has(words[0].toLowerCase().replace(/[^a-z]/g, ""))) words.shift();
  if (modifier) words.unshift(modifier[0].toUpperCase() + modifier.slice(1));
  return words.join(" ");
}

/** Классы частотности ядра (Ads Manager, США): ВЧ ≥ 30 000, СЧ 10–30 000, НЧ 3 000–10 000, мелкие < 3 000. */
export const VOL_CLASSES = ["hi", "mid", "low"] as const;
export type VolClass = (typeof VOL_CLASSES)[number];
export const VOL_LABEL: Record<string, string> = { hi: "ВЧ", mid: "СЧ", low: "НЧ", small: "мелкие", none: "нет данных", any: "любые" };
export const volClassOf = (v: number | null | undefined): string | null => (v == null ? null : v >= 30000 ? "hi" : v >= 10000 ? "mid" : v >= 3000 ? "low" : "small");
export const fmtVolume = (v: number | null | undefined) => (v == null ? "—" : v >= 1000 ? `${Math.round(v / 1000)}k` : String(v));

/** Сезонные темы — не для вечнозелёных партий «на 2027». */
const SEASONAL = /\b(christmas|xmas|holiday|halloween|thanksgiving|easter|valentine|valentines|new year|nye|winter|summer|spring|fall|autumn|july 4th|4th of july|fourth of july|st patrick|back to school|prom|graduation|festival|coachella|snow)\b/i;
export const isSeasonal = (core: string) => SEASONAL.test(core);

/**
 * Темы, которые не пишем (владелец 14.12.2026): обрывки ключей, инфо-запросы, знаменитости, причёски в нише образов,
 * сезонное мимо фильтра, неудачные формулировки. Не попадают ни в партии, ни в замены несобравшихся тем.
 */
const SKIP_CORES = new Set([
  "bunk bed", "bob the builder", "length hair", "lengths bob", "dye hair", "hand nails", "looks nail", "up dress",
  "under outfits", "styling dress", "photo outfit", "monday outfit", "dresses simple", "nails easy", "transition nail", "bride nail",
  "mujer outfits", "dresses hairstyles", "outfit hair", "wig hair", "brush hair", "back haircuts", "length locs", "length braids",
  "down locs", "korea nail", "queen dress", "house outfit", "dress as your type", "necklines dress", "dresses to wear", "diy dress",
  "hair growth tips", "hair care routine", "curly hair products", "curly hair routine", "hair color chart", "hair types chart", "haircuts tutorial", "how to style curtain bangs",
  "color analysis", "types of dresses", "jewelry trends", "hair pictures", "hailey bieber nails", "jennifer aniston hair", "kendall jenner outfits", "zara larsson outfits",
  "karol g outfits", "euphoria outfits", "celebrities dresses", "dress like a celebrity", "red carpet dresses", "red carpet outfits", "movies dresses", "iconic dresses",
  "quick weave", "quick weave styles", "side part", "money piece", "beach waves", "hollywood waves", "hime cut", "top knot",
  "wash and go", "90s blowout", "new years nails", "new years eve outfit", "festive outfit", "festive nails", "sweater nails", "skull nails",
  "web nails", "web nail designs", "negros outfits", "lesbian haircuts", "white girl hairstyles", "braided hairstyles white girl", "curly hair costumes", "curly hair outfits",
  "strapless dresses hairstyles",
]);
export const isSkipped = (core: string) => SKIP_CORES.has(core.trim().toLowerCase());

export type KeyParts = { core: string; modifier: string };

export function splitKeyword(keyword: string): KeyParts {
  let t = (keyword.toLowerCase().match(/[a-z0-9]+/g) ?? []).filter((w) => !YEAR.test(w));
  let modifier = "";
  if (t.length > 1 && LEAD.has(t[0])) {
    modifier = t[0];
    t = t.slice(1);
  }
  while (t.length > 1 && TAIL.has(t[t.length - 1])) t = t.slice(0, -1);
  return { core: t.join(" ").slice(0, 191), modifier };
}

export const groupOf = (niche: string | null | undefined) => (niche === "interior" || niche === "decor" || niche === "outdoor" ? "interior" : "women");
export const GROUP_LABEL: Record<string, string> = { women: "Женские", interior: "Интерьер" };
export const NICHE_LABEL: Record<string, string> = { outfits: "Образы", hair: "Волосы", nails: "Ногти", interior: "Интерьер", makeup: "Макияж", tattoo: "Тату", other: "Без ниши" };
export const nicheLabel = (n: string) => NICHE_LABEL[n] ?? n;
export const modifierLabel = (m: string) => m || "без приставки";

/** Сколько статей выходит из банка ядра: статьи по N фото, из каждой старой статьи в новую — не больше доли maxOverlapPct. */
export function capacityByPhotos(p: { published: number; reserve: number; articles: number; perArticle: number; maxOverlapPct: number }): number {
  const n = Math.max(1, p.perArticle);
  const fromOne = Math.floor((n * p.maxOverlapPct) / 100);
  const total = Math.floor((p.published + p.reserve) / n);
  const perNew = fromOne * p.articles;
  if (perNew >= n) return total;
  return Math.min(total, Math.floor(p.reserve / (n - perNew)));
}
