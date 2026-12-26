/**
 * Авто-определение ниши страницы (порт legacy src/lib/nicheDetect.ts, переработан 26.12).
 *
 * Главный источник — тема страницы, которую модель уже определила на шаге «Ключи и доски» (topic: nails / hair /
 * haircuts / outfit / food / home). Словарь слов-маркеров работает только там, где темы нет или она «другое».
 * До 26.12 ниша считалась одним словарём по ключу, <title> и адресу — и ошибалась:
 *   - povixi.com: в <title> подпись сайта «Trendy Haircuts and Hairstyles» → 401 статья про ногти и одежду ушла в «волосы»;
 *   - velvetrecipe.com: слово «recipe» в домене → статьи про мелирование ушли в «еду»;
 *   - совпадения внутри слов («bun» в «bunny», «pie» в «piece»).
 */

export type NicheId = "decor" | "nails" | "hair" | "outfit" | "cooking";

/** Словари маркеров. Все слова в нижнем регистре, латиница + кириллица. */
const WORDS: Record<NicheId, string[]> = {
  nails: [
    "nail", "nails", "manicure", "pedicure", "gel polish", "gel nails", "acrylic",
    "almond nails", "coffin nails", "stiletto nails", "square nails", "french tip",
    "french manicure", "chrome nails", "ombre nails", "nail art", "nail design",
    "nail ideas", "nail colors", "nail inspo", "press on", "dip powder", "cuticle",
    "matte nails", "glitter nails", "aura nails", "polish", "shellac",
    "ногт", "маникюр", "педикюр", "гель-лак", "нігт", "манікюр",
  ],
  hair: [
    "hair", "hairstyle", "hairstyles", "haircut", "haircuts", "bob", "bobs", "lob", "pixie",
    "bangs", "fringe", "balayage", "highlights", "lowlights", "ombre hair", "braid", "braids",
    "curls", "curly hair", "updo", "ponytail", "bun", "blonde", "blondes", "brunette", "brownette",
    "hair color", "hair colour", "hair ideas", "wolf cut", "shag", "layered hair",
    "extensions", "wig", "blowout", "waves",
    "волос", "причёск", "прическ", "стрижк", "окрашивани", "коса", "косы", "зачіск", "волосс",
  ],
  outfit: [
    "outfit", "outfits", "ootd", "fashion", "style guide", "capsule wardrobe", "wardrobe",
    "dress", "dresses", "jeans", "denim", "skirt", "skirts", "blouse", "sweater", "cardigan",
    "coat", "jacket", "blazer", "trousers", "pants", "shorts", "shoes", "boots", "sneakers",
    "heels", "handbag", "handbags", "bag", "bags", "hat", "hats", "scarf", "scarfs", "scarves",
    "swimsuit", "swimsuits", "accessories", "streetwear", "look", "lookbook",
    "casual", "workwear", "party outfit", "wedding guest", "trend", "trends",
    "одежд", "образ", "лук", "наряд", "платье", "джинс", "юбк", "гардероб", "мода", "стиль одежды",
    "одяг", "сукн",
  ],
  cooking: [
    "recipe", "recipes", "food", "meal", "meals", "dinner", "lunch", "breakfast",
    "brunch", "dessert", "desserts", "cake", "cakes", "cookies", "cupcake", "pie",
    "bread", "pasta", "soup", "salad", "smoothie", "drink", "drinks", "cocktail",
    "snack", "snacks", "appetizer", "casserole", "crockpot", "slow cooker", "air fryer",
    "keto", "vegan", "vegetarian", "gluten free", "low carb", "high protein", "meal prep",
    "baking", "bake", "roast", "grill", "sauce", "chicken", "beef", "pork", "shrimp",
    "рецепт", "блюд", "выпечк", "десерт", "торт", "салат", "суп", "завтрак", "ужин",
    "закуск", "напит", "готов", "страв", "їж", "вечер",
  ],
  decor: [
    "decor", "decoration", "decorations", "interior", "home", "house", "room",
    "living room", "bedroom", "kitchen decor", "bathroom", "nursery", "apartment",
    "farmhouse", "boho", "minimalist home", "cozy", "aesthetic room", "wall art",
    "gallery wall", "shelf", "shelves", "furniture", "sofa", "rug", "curtains",
    "lighting", "lamp", "candles", "table setting", "tablescape", "centerpiece",
    "porch", "patio", "garden", "backyard", "front door", "wreath", "mantel",
    "christmas decor", "halloween decor", "diy", "organization", "storage",
    "декор", "интерьер", "інтер", "комнат", "кімнат", "спальн", "кухн", "гостин",
    "дом", "квартир", "сад", "двор", "мебел", "меблі", "уют",
  ],
};

/** Слова с высоким весом — однозначно определяют нишу. */
const STRONG: Partial<Record<NicheId, string[]>> = {
  nails: ["nail", "nails", "manicure", "ногт", "маникюр"],
  hair: ["hairstyle", "hairstyles", "haircut", "haircuts", "hair color", "волос", "причёск", "прическ", "стрижк"],
  outfit: ["outfit", "outfits", "ootd", "одежд", "образ"],
  cooking: ["recipe", "recipes", "рецепт"],
  decor: ["decor", "interior", "декор", "интерьер"],
};

const NICHES: NicheId[] = ["nails", "hair", "outfit", "cooking", "decor"];

/** Тема страницы (PAGE_TOPICS) → ниша. Темы без своей ниши (makeup, skincare, other) решает словарь. */
const TOPIC_NICHE: Record<string, NicheId> = { nails: "nails", hair: "hair", haircuts: "hair", outfit: "outfit", food: "cooking", home: "decor" };

export const nicheOfTopic = (topic: string | null | undefined): NicheId | null => TOPIC_NICHE[String(topic || "").trim().toLowerCase()] ?? null;

const normalize = (s: string) =>
  String(s || "")
    .toLowerCase()
    .replace(/[_\-/]+/g, " ")
    .replace(/[^\p{L}\p{N}\s]+/gu, " ")
    .replace(/\s{2,}/g, " ")
    .trim();

/** Латинский маркер ищем целым словом («bun» не должен находиться в «bunny»); кириллические — это основы слов. */
const hasWord = (hay: string, w: string) => (/[а-яёіїєґ]/i.test(w) ? hay.includes(w) : ` ${hay} `.includes(` ${w} `));

/** Адрес страницы без домена: в домене бывают слова ниши («velvetrecipe.com»), к статье они не относятся. */
export function urlPath(url: string | null | undefined): string {
  const u = String(url || "");
  try {
    return decodeURIComponent(new URL(u).pathname);
  } catch {
    return u.replace(/^[a-z]+:\/\/[^/]+/i, "");
  }
}

export interface NicheGuess {
  niche: NicheId;
  score: number;
  /** true — совпадений не нашлось, вернули fallback. */
  fallback: boolean;
  matches: string[];
}

/**
 * Определяет нишу по произвольному тексту (ключ + заголовок + h1 + путь адреса).
 * `fallback` — ниша по умолчанию, если ничего не совпало.
 */
export function detectNiche(text: string, fallback: NicheId = "decor"): NicheGuess {
  const hay = normalize(text);
  if (!hay) return { niche: fallback, score: 0, fallback: true, matches: [] };

  let best: NicheGuess = { niche: fallback, score: 0, fallback: true, matches: [] };
  for (const niche of NICHES) {
    const matches: string[] = [];
    let score = 0;
    for (const w of WORDS[niche]) {
      if (!hasWord(hay, w)) continue;
      const strong = (STRONG[niche] || []).includes(w);
      score += strong ? 6 : w.includes(" ") ? 3 : 2;
      matches.push(w);
    }
    if (score > best.score) best = { niche, score, fallback: false, matches };
  }
  return best;
}

/**
 * Ниша статьи для прогона пинов: сначала тема от модели, затем словарь по ключу, заголовку статьи и пути адреса.
 * Заголовок сюда должен приходить уже без подписи сайта (cleanPageTitle в stages/meta.ts).
 */
export function nicheForPage(
  page: { topic?: string | null; keyword?: string | null; title?: string | null; h1?: string | null; url?: string | null },
  fallback: NicheId = "decor",
): NicheId {
  const byTopic = nicheOfTopic(page.topic);
  if (byTopic) return byTopic;
  return detectNiche([page.keyword, page.h1, page.title, urlPath(page.url)].filter(Boolean).join(" "), fallback).niche;
}

/** Определение ниши для страницы прогона: ручное значение важнее авто. */
export function detectPageNiche(
  page: { niche?: string | null; keyword?: string | null; page_title?: string | null; h1?: string | null; url?: string | null; topic?: string | null },
  fallback: NicheId = "decor",
): { niche: NicheId; auto: boolean } {
  const manual = String(page.niche || "").trim().toLowerCase();
  if (manual && (NICHES as string[]).includes(manual)) return { niche: manual as NicheId, auto: false };
  return { niche: nicheForPage({ topic: page.topic, keyword: page.keyword, title: page.page_title, h1: page.h1, url: page.url }, fallback), auto: true };
}
