/**
 * Fashion генератор: к какой тематике относится опубликованная статья сервиса «Статьи».
 * Правило — из разведки 24.12.2026 (google-articles-materials/tool/RECON.md):
 *   1) берём только женские сценарии с реальными фото и их мешап (номера ниже);
 *   2) по словам ключа снимаем свадьбу, детское, мужское и тату, написанные под женскими сценариями;
 *   3) ногти → nails, одежда → outfits, волосы делятся по словам ключа на стрижки / окрашивание / причёски.
 * Списки слов ниже правятся руками: слово — отдельное слово ключа, фраза из нескольких слов — слова подряд.
 * Регулярных выражений здесь нет нарочно (ловушка с «\b» на Windows) — только сравнение слов.
 */

export const VERTICALS = ["outfits", "hairstyles", "haircuts", "hair-color", "nails"] as const;
export type Vertical = (typeof VERTICALS)[number];

export const VERTICAL_LABEL: Record<Vertical, string> = {
  outfits: "Одежда",
  hairstyles: "Причёски",
  haircuts: "Стрижки",
  "hair-color": "Окрашивание",
  nails: "Ногти",
};
export const isVertical = (v: string | undefined | null): v is Vertical => !!v && (VERTICALS as readonly string[]).includes(v);

/** Номер сценария статьи (ArtRecipe.number) → ниша. 2/5/7 — обычные статьи, 10/11/12 — мешап (Article Copy). */
export const SCENARIO_NICHE: Record<number, "nails" | "hair" | "outfits"> = {
  2: "nails",
  10: "nails",
  5: "hair",
  11: "hair",
  7: "outfits",
  12: "outfits",
};
export const SCENARIO_NUMBERS = Object.keys(SCENARIO_NICHE).map(Number);

/** Фразы, которые выглядят как детское или мужское, но остаются женскими: убираются из ключа до проверки. */
const KEEP_PHRASES = ["boyfriend jeans", "boyfriend bob", "boyfriend", "baby blue", "baby pink", "baby shower", "baby bangs", "baby hair", "babydoll", "baby doll", "baby tee"];

/** Исключения по словам ключа: причина → слова. Порядок проверки — как в списке. */
export const EXCLUDE_WORDS: Record<string, string[]> = {
  wedding: ["wedding", "weddings", "bride", "brides", "bridal", "bridesmaid", "bridesmaids", "engagement", "mother of the bride"],
  kids: ["kids", "kid", "toddler", "toddlers", "baby", "babies", "little girl", "little girls", "children", "child", "tween", "tweens"],
  men: ["men", "mens", "man", "male", "guys", "guy", "boys", "boy", "beard", "groom"],
  tattoo: ["tattoo", "tattoos", "piercing", "piercings"],
};
export const EXCLUDE_LABEL: Record<string, string> = { wedding: "свадьба", kids: "детское", men: "мужское", tattoo: "тату", scenario: "другой сценарий" };

/** Стрижки: форма и длина. Если в ключе есть и стрижка, и цвет («Blonde Bob») — это стрижка. */
export const HAIRCUT_WORDS = [
  "haircut", "haircuts", "cut", "cuts", "bob", "bobs", "lob", "pixie", "shag", "shaggy", "mullet", "layers", "layered", "layer",
  "bangs", "fringe", "bixie", "undercut", "buzz", "crop",
  "short hair", "short hairstyles", "medium length", "mid length", "shoulder length", "medium hair",
];

/** Окрашивание: техника и слово «цвет». */
export const COLOR_WORDS = [
  "hair color", "hair colors", "hair colour", "color", "colors", "colour", "balayage", "highlights", "lowlights", "ombre", "dye", "dyed",
  "babylights", "money piece", "peekaboo",
];
/** Окрашивание: названия цвета (работают, когда в ключе нет слова про стрижку). «black hair» сюда не входит: это чаще тип волос. */
export const COLOR_NAMES = [
  "blonde", "brunette", "copper", "auburn", "ginger", "gray", "grey", "caramel", "honey", "mocha", "ash", "platinum", "burgundy", "chestnut",
  "red hair", "pink hair", "brown hair", "purple hair", "blue hair", "green hair", "silver hair", "chocolate hair", "chocolate brown",
];

const tokens = (keyword: string) => keyword.toLowerCase().match(/[a-z0-9]+/g) ?? [];
/** Есть ли в строке слов (вида « a b c ») слово или фраза из списка. */
const hasAny = (padded: string, list: string[]) => list.some((w) => padded.includes(` ${w} `));

export type VerticalResult = { vertical: Vertical } | { vertical: null; reason: string };

/** Тематика статьи по номеру сценария и ключу; null с причиной — статья в банк не идёт. */
export function verticalOf(recipeNumber: number | null | undefined, keyword: string): VerticalResult {
  const niche = recipeNumber == null ? undefined : SCENARIO_NICHE[recipeNumber];
  if (!niche) return { vertical: null, reason: "scenario" };
  let padded = ` ${tokens(keyword).join(" ")} `;
  let cleaned = padded;
  for (const p of KEEP_PHRASES) cleaned = cleaned.split(` ${p} `).join(" ");
  for (const [reason, words] of Object.entries(EXCLUDE_WORDS)) if (hasAny(cleaned, words)) return { vertical: null, reason };
  if (niche === "nails") return { vertical: "nails" };
  if (niche === "outfits") return { vertical: "outfits" };
  padded = ` ${tokens(keyword).join(" ")} `;
  if (hasAny(padded, HAIRCUT_WORDS)) return { vertical: "haircuts" };
  if (hasAny(padded, COLOR_WORDS) || hasAny(padded, COLOR_NAMES)) return { vertical: "hair-color" };
  return { vertical: "hairstyles" };
}
