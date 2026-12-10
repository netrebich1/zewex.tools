/**
 * Профиль ниши — единый источник «деталей» для фото-цепочки и текстовых этапов.
 * Порт оригинала _shared/nicheProfile.ts: встроенные профили (DEFAULT_NICHE_PROFILES) + таблица ArtNicheProfile,
 * которая перекрывает код только непустыми полями (оригинал: mergeProfile, nicheProfile.ts:764-783).
 * Имена экспортов и типов сохранены — их импортируют этапы rank/rate/select и текстовая цепочка.
 */
import { prisma } from "@/lib/db";
import { PHOTO_FACT_DESCRIPTIONS, factFieldGuide, sanitizeFacts } from "./factSanitize";

export interface NicheAttribute {
  /** ключ поля в keyword_attributes */
  key: string;
  /** подпись для промта извлечения */
  label: string;
  /** закрытый список значений (пусто = свободное значение) */
  values?: string[];
  /** значение по умолчанию, если не найдено */
  fallback?: string;
}

export interface DiversityAxis {
  key: string;
  weight: number;
  /** значение → слова-маркеры */
  values: Record<string, string[]>;
}

export interface ExclusiveGroup {
  /** когда правило применимо (regexp по теме+нише), пусто = всегда */
  scope?: string | null;
  /** взаимоисключающие наборы слов */
  variants: string[][];
}

export interface AttributeDict {
  label: string;
  values: Record<string, string[]>;
}

export interface NicheProfile {
  niche_code: string;
  label: string;
  /**
   * Пол аудитории подниши (2026-12-02, мужские подниши mens-hair / mens-outfits). Пусто — как раньше: пол из ключа,
   * по умолчанию женщины. "male" — тема мужская, даже если в ключе нет слова men («fade haircut», «mustache styles»).
   */
  gender?: "male";
  /**
   * Возраст аудитории подниши (2026-12-07, kids-nails). "kids" — тема детская даже без слова kids в ключе
   * («school nails», «middle school nails»): в кадре только детские руки, взрослые кадры — отказ.
   */
  audience?: "kids";
  attributes: NicheAttribute[];
  /** словари признаков для чек-листа релевантности */
  required_visuals: AttributeDict[];
  exclusive_terms: ExclusiveGroup[];
  diversity_axes: DiversityAxis[];
  search_templates: {
    /** шаблоны основного запроса; {keyword} — ключ статьи */
    primary?: string[];
    /** шаблоны для доборов */
    topup?: string[];
    /** слова, которые запрещено добавлять в запросы */
    negative?: string[];
  };
  constraint_specs: Record<string, unknown>;
  concept_fields: string[];
  fact_block: {
    fields: string[];
    note?: string;
    /** как называть предмет статьи в промтах ("the hair", "the outfit") */
    subject_label?: string;
    /** поля фактов для оценки фото: имя → что описывать */
    photo_facts?: Record<string, string>;
  };
}

// оригинал: nicheProfile.ts:78-104
const COLOR_VOCAB: Record<string, string[]> = {
  red: ["red", "cherry", "scarlet"],
  burgundy: ["burgundy", "wine", "maroon", "oxblood", "merlot", "deep red"],
  pink: ["pink", "fuchsia", "magenta", "rose"],
  nude: ["nude", "beige", "milky", "sheer", "taupe"],
  silver: ["silver", "chrome", "steel", "pearlescent", "pearl"],
  blue: ["blue", "navy", "cobalt", "denim", "teal"],
  black: ["black", "onyx"],
  white: ["white", "ivory"],
  green: ["green", "emerald", "sage", "olive", "mint"],
  purple: ["purple", "lilac", "lavender", "violet", "plum"],
  gold: ["gold", "bronze", "copper", "champagne"],
  brown: ["brown", "chocolate", "mocha", "espresso", "caramel"],
  grey: ["grey", "gray", "graphite", "charcoal"],
  orange: ["orange", "peach", "coral", "terracotta"],
  yellow: ["yellow", "butter", "mustard"],
};

const COLOUR_DICT: AttributeDict = {
  label: "colour",
  values: {
    red: ["red"], pink: ["pink"], blue: ["blue"], navy: ["navy"], green: ["green"],
    black: ["black"], white: ["white"], nude: ["nude"], beige: ["beige"], brown: ["brown"],
    yellow: ["yellow"], orange: ["orange"], purple: ["purple", "lilac", "lavender"],
    grey: ["grey", "gray"], gold: ["gold"], silver: ["silver"], burgundy: ["burgundy", "wine"],
  },
};

// ── НОГТИ (nicheProfile.ts:107-190) ──
const NAILS: NicheProfile = {
  niche_code: "nails",
  label: "Дизайн ногтей",
  attributes: [
    { key: "outfit_mode", label: "article intent mode", values: ["piece", "look"] },
    { key: "keyword_surface", label: "fingernails or toenails", values: ["fingernails", "toenails"], fallback: "fingernails" },
    { key: "keyword_nail_shape", label: "nail shape", values: ["almond", "coffin", "square", "oval", "stiletto", "ballerina", "round", "squoval", "pipe", "flare", "lipstick", "none"] },
    { key: "keyword_nail_length", label: "nail length", values: ["short", "medium", "long", "extra-long", "micro", "none"] },
    { key: "keyword_nail_color", label: "main colour" },
    { key: "keyword_nail_art", label: "design / art motif" },
    { key: "keyword_nail_technique", label: "technique", values: ["gel", "acrylic", "dip powder", "polygel", "gel-x", "press-on", "regular polish", "none"] },
    { key: "keyword_finish", label: "finish", values: ["matte", "glossy", "glitter", "chrome", "cat eye", "velvet", "holographic", "milky", "none"] },
    { key: "keyword_aesthetic", label: "aesthetic" },
    { key: "keyword_occasion", label: "occasion" },
    { key: "keyword_season", label: "season", values: ["summer", "fall", "winter", "spring", "none"] },
    { key: "keyword_age", label: "age group", values: ["teen", "20s", "30s", "40s", "50s", "60s", "mature", "none"] },
    { key: "keyword_skin_tone", label: "skin tone", values: ["dark", "brown", "light", "fair", "olive", "tan", "none"] },
    { key: "keyword_setting", label: "setting" },
  ],
  required_visuals: [
    { label: "length", values: { short: ["short", "shorter", "stubby"], medium: ["medium", "mid"], long: ["long", "extra", "xl"] } },
    { label: "shape", values: { almond: ["almond"], square: ["square"], squoval: ["squoval"], oval: ["oval"], round: ["round"], coffin: ["coffin", "ballerina"], stiletto: ["stiletto"] } },
    { label: "finish", values: { matte: ["matte"], glossy: ["glossy", "gloss"], chrome: ["chrome", "mirror"], glitter: ["glitter", "sparkle"], "cat-eye": ["cat"], jelly: ["jelly", "sheer"] } },
    COLOUR_DICT,
  ],
  exclusive_terms: [
    {
      scope: "nail|manicure|pedicure",
      variants: [
        ["toenail", "toenails", "toe", "toes", "pedicure", "pedi", "feet", "foot"],
        ["fingernail", "fingernails", "manicure", "hand", "hands", "finger", "fingers"],
      ],
    },
  ],
  diversity_axes: [
    { key: "color", weight: 3, values: COLOR_VOCAB },
    { key: "design", weight: 2.2, values: {
      french: ["french", "tip"],
      ombre: ["ombre", "gradient", "baby boomer"],
      art: ["nail art", "snowflake", "floral", "flower", "star", "heart", "marble", "dots", "polka", "stripe", "checker", "animal", "leopard", "abstract", "swirl", "aura"],
      solid: ["solid", "single colour", "single color", "one colour", "one color", "plain"],
    } },
    { key: "shape", weight: 1.8, values: { almond: ["almond"], square: ["square", "squoval"], coffin: ["coffin", "ballerina"], stiletto: ["stiletto", "sharp point", "pointed"], oval: ["oval", "round"] } },
    { key: "finish", weight: 1.2, values: {
      glossy: ["glossy", "high gloss", "shiny", "high-shine"], matte: ["matte", "velvet"],
      chrome: ["chrome", "metallic", "mirror", "foil"], glitter: ["glitter", "sparkle", "shimmer", "sequin"],
      jelly: ["jelly", "sheer", "translucent"],
    } },
    { key: "length", weight: 1, values: { short: ["short"], medium: ["medium length", "mid-length", "medium"], long: ["long", "extra long", "extra-long"] } },
  ],
  search_templates: { primary: ["{keyword}"], topup: ["{keyword} ideas", "{keyword} inspiration", "{keyword} close up"] },
  constraint_specs: { source: "nailSpecs" },
  concept_fields: ["design", "style_description", "mood", "occasion", "color_palette", "hero_piece"],
  fact_block: {
    fields: ["shape", "length", "colour", "finish", "technique", "design"],
    note: "форма и длина ногтей обязательны в тексте секции",
    subject_label: "the nails / the design",
    photo_facts: PHOTO_FACT_DESCRIPTIONS.nails,
  },
};

// ── ВОЛОСЫ (nicheProfile.ts:193-304) ──
const HAIR: NicheProfile = {
  niche_code: "hair",
  label: "Волосы",
  attributes: [
    { key: "keyword_hair_cut", label: "haircut family (pixie, bob, lob, shag, layers, long cut…)" },
    { key: "keyword_hair_length", label: "hair length", values: ["very short", "short", "chin length", "shoulder length", "medium", "long", "extra-long", "none"] },
    { key: "keyword_hair_texture", label: "texture / curl pattern", values: ["straight", "wavy", "curly", "coily", "fine", "thick", "none"] },
    { key: "keyword_hair_color", label: "hair colour" },
    { key: "keyword_hair_color_technique", label: "colouring technique", values: ["balayage", "highlights", "ombre", "babylights", "money piece", "root shadow", "single process", "foilyage", "none"] },
    { key: "keyword_hair_styling", label: "styling (blowout, braids, updo, ponytail, curtain bangs…)" },
    { key: "keyword_face_shape", label: "face shape", values: ["round", "oval", "square", "heart", "long", "none"] },
    { key: "keyword_aesthetic", label: "aesthetic" },
    { key: "keyword_occasion", label: "occasion" },
    { key: "keyword_season", label: "season", values: ["summer", "fall", "winter", "spring", "none"] },
    { key: "keyword_age", label: "age group", values: ["teen", "20s", "30s", "40s", "50s", "60s", "mature", "none"] },
    { key: "keyword_setting", label: "setting" },
  ],
  required_visuals: [
    { label: "length", values: {
      "very short": ["pixie", "buzz", "crop", "cropped", "very short"],
      short: ["short", "bob", "bixie"],
      medium: ["lob", "shoulder", "medium", "mid-length", "midlength", "collarbone"],
      long: ["long", "waist", "extra long"],
    } },
    { label: "texture", values: { straight: ["straight", "sleek", "blunt"], wavy: ["wavy", "waves", "beachy"], curly: ["curly", "curls", "ringlet", "perm"], coily: ["coily", "afro", "kinky", "4c"] } },
    { label: "bangs", values: { curtain: ["curtain"], blunt: ["blunt bangs", "blunt fringe"], side: ["side swept", "side-swept"], wispy: ["wispy"], none: ["no bangs", "without bangs"] } },
    { label: "technique", values: { balayage: ["balayage"], highlights: ["highlights", "babylights", "foilyage"], ombre: ["ombre"], "money piece": ["money piece"], solid: ["single process", "all over"] } },
    COLOUR_DICT,
  ],
  exclusive_terms: [
    { scope: "hair|haircut|hairstyle|bob|pixie|braid|curls|bangs|balayage|blonde|brunette", variants: [["short", "bob", "pixie", "lob", "crop", "bixie"], ["long", "waist-length", "midlength", "mid-length", "shoulder"]] },
    { scope: "hair|haircut|hairstyle", variants: [["nail", "nails", "manicure", "pedicure"], ["hair", "haircut", "hairstyle", "bangs", "braid"]] },
  ],
  diversity_axes: [
    { key: "color", weight: 2.6, values: {
      ...COLOR_VOCAB,
      blonde: ["blonde", "blond", "platinum", "honey", "vanilla", "butter blonde"],
      brunette: ["brunette", "chestnut", "chocolate brown", "espresso"],
      auburn: ["auburn", "copper", "ginger", "red hair"],
      balayage: ["balayage", "highlights", "babylights"],
    } },
    { key: "length", weight: 2.4, values: { "very short": ["pixie", "buzz", "cropped"], short: ["short", "bob", "bixie"], medium: ["lob", "shoulder", "medium", "collarbone"], long: ["long", "waist"] } },
    { key: "texture", weight: 2.2, values: { straight: ["straight", "sleek", "blunt"], wavy: ["wavy", "waves", "beachy"], curly: ["curly", "curls", "ringlets"], coily: ["coily", "afro", "kinky"] } },
    { key: "styling", weight: 1.6, values: { updo: ["updo", "bun", "chignon", "topknot"], braid: ["braid", "braids", "plait", "cornrow"], ponytail: ["ponytail", "pony"], down: ["blowout", "loose", "worn down", "half up"] } },
    { key: "bangs", weight: 1.2, values: { curtain: ["curtain bangs"], blunt: ["blunt bangs", "blunt fringe"], side: ["side swept bangs"], wispy: ["wispy bangs"], none: ["no bangs"] } },
  ],
  search_templates: { primary: ["{keyword}"], topup: ["{keyword} hair", "{keyword} hairstyle", "{keyword} back view"], negative: ["wig for sale", "hair extension bundles"] },
  constraint_specs: { source: "cutSpecs" },
  concept_fields: ["cut", "length", "texture", "colour", "styling", "who_it_suits", "mood", "occasion"],
  fact_block: {
    fields: ["cut", "length", "texture", "colour", "technique", "styling"],
    note: "стрижка и длина обязательны в тексте секции",
    subject_label: "the hair — cut, colour and styling",
    photo_facts: PHOTO_FACT_DESCRIPTIONS.hair,
  },
};

// ── ОДЕЖДА (nicheProfile.ts:308-389) ──
const OUTFITS: NicheProfile = {
  niche_code: "outfits",
  label: "Одежда",
  attributes: [
    { key: "keyword_outfit_type", label: "outfit type (dress, jeans look, suit, co-ord…)" },
    { key: "keyword_hero_piece", label: "hero garment" },
    { key: "keyword_silhouette", label: "silhouette", values: ["oversized", "fitted", "a-line", "straight", "wide leg", "bodycon", "relaxed", "none"] },
    { key: "keyword_palette", label: "colour palette" },
    { key: "keyword_style", label: "style / aesthetic" },
    { key: "keyword_occasion", label: "occasion" },
    { key: "keyword_season", label: "season", values: ["summer", "fall", "winter", "spring", "none"] },
    { key: "keyword_age", label: "age group", values: ["teen", "20s", "30s", "40s", "50s", "60s", "mature", "none"] },
    { key: "keyword_body_type", label: "body type" },
    { key: "keyword_setting", label: "setting" },
  ],
  required_visuals: [
    { label: "garment", values: {
      dress: ["dress", "gown"], skirt: ["skirt"], jeans: ["jeans", "denim"], trousers: ["trousers", "pants", "slacks"],
      shorts: ["shorts"], suit: ["suit", "blazer set"], jumpsuit: ["jumpsuit", "romper"], coat: ["coat", "trench"],
    } },
    { label: "silhouette", values: { oversized: ["oversized", "baggy", "slouchy"], fitted: ["fitted", "bodycon", "tailored"], "wide leg": ["wide leg", "wide-leg", "flare"], straight: ["straight", "relaxed"] } },
    COLOUR_DICT,
  ],
  exclusive_terms: [
    { scope: "outfit|dress|skirt|jeans|denim|shorts|suit|jumpsuit|wear|style|look", variants: [["dress"], ["skirt"], ["jeans", "denim"], ["shorts"], ["suit"], ["jumpsuit"]] },
    { scope: "outfit|look|wear", variants: [["summer", "beach"], ["winter", "snow", "puffer"]] },
  ],
  diversity_axes: [
    { key: "color", weight: 2.8, values: COLOR_VOCAB },
    { key: "garment", weight: 2.4, values: {
      dress: ["dress", "gown"], skirt: ["skirt"], jeans: ["jeans", "denim"], trousers: ["trousers", "pants"],
      shorts: ["shorts"], suit: ["suit", "blazer"], jumpsuit: ["jumpsuit", "romper"], knit: ["sweater", "knit", "cardigan"],
    } },
    { key: "layer", weight: 1.8, values: { coat: ["coat", "trench", "puffer", "parka"], blazer: ["blazer", "jacket"], none: ["no jacket", "single layer"], vest: ["vest", "waistcoat"] } },
    { key: "silhouette", weight: 1.6, values: { oversized: ["oversized", "baggy"], fitted: ["fitted", "bodycon", "tailored"], wide: ["wide leg", "flare", "a-line"], straight: ["straight", "relaxed"] } },
    { key: "shoes", weight: 1, values: { sneakers: ["sneakers", "trainers"], boots: ["boots", "booties"], heels: ["heels", "pumps", "stilettos"], flats: ["flats", "loafers", "ballet"], sandals: ["sandals", "slides"] } },
  ],
  search_templates: { primary: ["{keyword}"], topup: ["{keyword} outfit", "{keyword} street style", "{keyword} outfit ideas"], negative: ["product listing", "shop now"] },
  constraint_specs: {},
  concept_fields: ["outfit_mode", "outfit_name", "hero_piece", "layers", "palette", "shoes", "accessories", "occasion", "audience", "season", "style", "silhouette", "body_context", "mood"],
  fact_block: {
    fields: ["hero_piece", "layers", "palette", "shoes", "silhouette"],
    note: "ключевая вещь и обувь обязательны в тексте секции",
    subject_label: "the outfit — garments, layers and shoes",
    photo_facts: PHOTO_FACT_DESCRIPTIONS.outfits,
  },
};

// ── ИНТЕРЬЕР (nicheProfile.ts:392-508) ──
const INTERIOR: NicheProfile = {
  niche_code: "interior",
  label: "Дизайн интерьеров",
  attributes: [
    { key: "decor_mode", label: "article intent mode", values: ["element", "room", "style"] },
    { key: "keyword_room", label: "room or outdoor zone", values: ["kitchen", "bathroom", "bedroom", "living room", "nursery", "home office", "hallway", "balcony", "dining room", "laundry", "closet", "studio apartment", "patio", "porch", "backyard", "garden", "front yard", "deck", "poolside", "none"] },
    { key: "keyword_hero_element", label: "hero element or project (gallery wall, rug, fire pit)" },
    { key: "keyword_setting_type", label: "indoor or outdoor", values: ["indoor", "outdoor", "none"] },
    { key: "keyword_occasion", label: "occasion / holiday" },
    { key: "keyword_zone", label: "zone / focal area" },
    { key: "keyword_style", label: "interior style" },
    { key: "keyword_palette", label: "colour palette" },
    { key: "keyword_materials", label: "key materials" },
    { key: "keyword_size", label: "space size", values: ["small", "compact", "medium", "large", "open plan", "none"] },
    { key: "keyword_budget", label: "budget level", values: ["budget", "mid", "luxury", "none"] },
    { key: "keyword_season", label: "season", values: ["summer", "fall", "winter", "spring", "none"] },
    { key: "keyword_setting", label: "setting" },
  ],
  required_visuals: [
    { label: "space", values: {
      kitchen: ["kitchen"], bathroom: ["bathroom", "bath"], bedroom: ["bedroom"], living: ["living room", "lounge"],
      nursery: ["nursery", "kids room"], office: ["home office", "study"], hallway: ["hallway", "entryway", "mudroom"],
      dining: ["dining room", "breakfast nook"], laundry: ["laundry room", "utility room"], closet: ["closet", "dressing room"],
      balcony: ["balcony", "terrace"], patio: ["patio"], porch: ["porch", "veranda"],
      backyard: ["backyard", "back garden", "yard"], garden: ["garden", "flower bed"], deck: ["deck", "decking"],
      "front yard": ["front yard", "curb appeal", "driveway"], poolside: ["poolside", "pool area"],
    } },
    { label: "style", values: {
      modern: ["modern", "contemporary"], boho: ["boho", "bohemian"], farmhouse: ["farmhouse", "rustic", "cottage"],
      scandi: ["scandinavian", "scandi", "nordic"], minimal: ["minimalist", "minimal"], japandi: ["japandi"],
      "mid-century": ["mid century", "mid-century"], coastal: ["coastal", "nautical"], industrial: ["industrial"],
      traditional: ["traditional", "classic"], mediterranean: ["mediterranean", "tuscan"], "art deco": ["art deco"],
    } },
    COLOUR_DICT,
  ],
  exclusive_terms: [
    {
      scope: "interior|room|kitchen|bathroom|bedroom|living|nursery|office|hallway|laundry|closet|decor",
      variants: [
        ["kitchen"], ["bathroom", "bath"], ["bedroom"], ["living room", "lounge"], ["nursery", "kids room"],
        ["home office", "study"], ["hallway", "entryway", "mudroom"], ["dining room"], ["laundry room", "utility room"],
        ["closet", "dressing room"],
      ],
    },
    {
      scope: "interior|decor|outdoor|patio|porch|backyard|yard|garden|balcony|deck|room|curb appeal",
      variants: [
        ["patio", "porch", "backyard", "yard", "garden", "balcony", "deck", "terrace", "outdoor", "curb appeal", "poolside"],
        ["living room", "bedroom", "kitchen", "bathroom", "hallway", "nursery", "home office", "indoor", "interior room"],
      ],
    },
  ],
  diversity_axes: [
    { key: "palette", weight: 2.6, values: COLOR_VOCAB },
    { key: "zone", weight: 2.2, values: {
      storage: ["shelves", "storage", "cabinet", "wardrobe"],
      seating: ["sofa", "seating", "armchair", "bench", "outdoor sofa", "bistro set"],
      bed: ["bed", "headboard", "bedding"],
      worktop: ["counter", "worktop", "island", "backsplash"],
      lighting: ["lighting", "lamp", "pendant", "sconce", "string lights", "lantern"],
      wall: ["wall", "gallery wall", "paneling", "wallpaper", "fence", "privacy screen"],
      greenery: ["plants", "planters", "raised beds", "garden beds", "hanging baskets"],
      dining: ["dining table", "table setting", "tablescape", "outdoor dining"],
      fire: ["fire pit", "fireplace", "mantel", "chiminea"],
    } },
    { key: "style", weight: 2, values: {
      modern: ["modern", "contemporary"], boho: ["boho", "bohemian"], farmhouse: ["farmhouse", "rustic"],
      scandi: ["scandinavian", "scandi"], minimal: ["minimalist"], japandi: ["japandi"],
      "mid-century": ["mid century"], coastal: ["coastal"], industrial: ["industrial"],
    } },
    { key: "material", weight: 1.6, values: {
      wood: ["wood", "oak", "walnut", "timber"], stone: ["stone", "marble", "granite", "terrazzo"],
      metal: ["brass", "metal", "steel", "chrome"], textile: ["linen", "velvet", "rattan", "boucle"],
      tile: ["tile", "zellige", "subway"],
    } },
    { key: "angle", weight: 1.2, values: { wide: ["wide shot", "full room", "overall view"], detail: ["close up", "detail", "vignette"], corner: ["corner", "nook"] } },
    { key: "light", weight: 1, values: { day: ["daylight", "morning light", "bright"], evening: ["evening", "dusk", "lit up", "night", "lamplight"] } },
  ],
  search_templates: {
    primary: ["{keyword}"],
    topup: ["{keyword} real home", "{keyword} decor ideas", "{keyword} photo", "{keyword} inspiration"],
    negative: ["3d render", "3d rendering", "cgi", "ai generated", "floor plan", "for sale listing", "real estate listing", "watermark", "collage", "mood board", "clipart", "product cutout"],
  },
  constraint_specs: {},
  concept_fields: [
    "decor_mode", "design_name", "hero_element", "room", "zone", "setting", "style", "palette", "materials",
    "key_elements", "layout_detail", "lighting_detail", "shopping_cue", "real_experience",
    "difficulty", "renter_friendly", "best_for", "mood", "budget", "season",
  ],
  fact_block: {
    fields: ["room", "hero_element", "zone", "style", "palette", "materials", "layout_detail", "lighting_detail"],
    note: "комната или уличная зона, главный предмет и стиль обязательны в тексте секции; размеры — только из брифа",
    subject_label: "the space and its decor",
    photo_facts: PHOTO_FACT_DESCRIPTIONS.interior,
  },
};

// ── ДЕКОР (подниша интерьера, nicheProfile.ts:511-523) ──
const DECOR: NicheProfile = {
  ...INTERIOR,
  niche_code: "decor",
  label: "Декор и предметы",
  search_templates: { ...INTERIOR.search_templates, topup: ["{keyword} real home", "{keyword} styling ideas", "{keyword} photo", "{keyword} inspiration"] },
  fact_block: { ...INTERIOR.fact_block, subject_label: "the decor element and the space around it" },
};

// ── УЛИЦА И ДВОР (подниша интерьера, nicheProfile.ts:526-544) ──
const OUTDOOR: NicheProfile = {
  ...INTERIOR,
  niche_code: "outdoor",
  label: "Улица и двор",
  search_templates: {
    primary: ["{keyword}"],
    topup: ["{keyword} real backyard", "{keyword} patio photo", "{keyword} outdoor decor ideas", "{keyword} inspiration"],
    negative: [...(INTERIOR.search_templates.negative || []), "landscape architecture drawing", "site plan", "catalog"],
  },
  fact_block: {
    ...INTERIOR.fact_block,
    note: "уличная зона, главный предмет и материалы обязательны; погодостойкость и уход — только из брифа",
    subject_label: "the outdoor space and its decor",
  },
};

// ── ТАТУ (nicheProfile.ts:547-642) ──
const TATTOO: NicheProfile = {
  niche_code: "tattoo",
  label: "Татуировки",
  attributes: [
    { key: "keyword_placement", label: "body placement", values: ["forearm", "upper arm", "sleeve", "shoulder", "back", "spine", "chest", "ribs", "thigh", "calf", "ankle", "wrist", "hand", "finger", "neck", "collarbone", "none"] },
    { key: "keyword_tattoo_style", label: "tattoo style", values: ["fine line", "blackwork", "realism", "watercolour", "geometric", "tribal", "minimalist", "traditional", "neo-traditional", "illustrative", "lettering", "dotwork", "none"] },
    { key: "keyword_tattoo_size", label: "size", values: ["micro", "small", "medium", "large", "full sleeve", "none"] },
    { key: "keyword_tattoo_subject", label: "subject / motif" },
    { key: "keyword_color_mode", label: "colour mode", values: ["black and grey", "colour", "single needle black", "none"] },
    { key: "keyword_aesthetic", label: "aesthetic" },
    { key: "keyword_age", label: "age group", values: ["teen", "20s", "30s", "40s", "50s", "mature", "none"] },
    { key: "keyword_setting", label: "setting" },
  ],
  // 2026-12-09: словари сверяются со словами ключа по одному слову, поэтому только однословные значения и крупные
  // группы мест («leg tattoos» раньше давало «placement is calf»); шея раньше спины — «back of neck».
  required_visuals: [
    { label: "placement", values: {
      neck: ["neck", "nape", "ear", "throat"], arm: ["arm", "arms", "forearm", "bicep", "sleeve", "elbow"],
      hand: ["hand", "hands", "finger", "fingers", "wrist", "knuckle"], shoulder: ["shoulder", "collarbone", "clavicle"],
      back: ["back", "spine"], chest: ["chest", "sternum"], "ribs or hip": ["ribs", "rib", "side", "hip", "stomach", "waist"],
      leg: ["leg", "legs", "thigh", "calf", "shin", "knee"], "ankle or foot": ["ankle", "foot", "feet"],
    } },
    { label: "style", values: {
      blackwork: ["blackwork"], realism: ["realism", "realistic", "portrait"], watercolour: ["watercolour", "watercolor"],
      geometric: ["geometric"], minimalist: ["minimalist", "minimal"], traditional: ["traditional", "americana", "oldschool"],
      lettering: ["lettering", "script", "quote", "quotes", "word", "words", "name", "names"], dotwork: ["dotwork", "stippling"],
      tribal: ["tribal", "polynesian", "maori"], japanese: ["japanese", "irezumi"], ornamental: ["ornamental", "mandala"],
    } },
    { label: "size", values: { small: ["small", "tiny", "micro", "mini", "little"], large: ["large", "big", "full", "sleeve"] } },
  ],
  exclusive_terms: [
    { scope: "tattoo|ink|tatt", variants: [["sketch", "drawing", "stencil", "paper"], ["tattoo", "tattoos", "tattooed", "inked", "skin", "healed"]] },
  ],
  diversity_axes: [
    { key: "placement", weight: 2.8, values: {
      forearm: ["forearm"], arm: ["upper arm", "bicep", "sleeve"], shoulder: ["shoulder"],
      back: ["back", "spine"], chest: ["chest", "sternum"], ribs: ["ribs"], leg: ["thigh", "calf", "ankle"],
      hand: ["hand", "wrist", "finger"], neck: ["neck", "collarbone"],
    } },
    { key: "style", weight: 2.4, values: {
      "fine line": ["fine line", "single needle"], blackwork: ["blackwork"], realism: ["realism", "realistic"],
      watercolour: ["watercolour", "watercolor"], geometric: ["geometric"], traditional: ["traditional"],
      lettering: ["lettering", "script"], dotwork: ["dotwork"],
    } },
    { key: "size", weight: 1.8, values: { micro: ["micro", "tiny"], small: ["small"], medium: ["medium"], large: ["large", "full sleeve", "big"] } },
    { key: "subject", weight: 2, values: {
      floral: ["flower", "floral", "rose", "peony", "botanical"],
      animal: ["snake", "butterfly", "bird", "wolf", "lion", "moth"],
      celestial: ["moon", "star", "sun", "celestial"],
      abstract: ["abstract", "line art", "shapes"],
      symbol: ["symbol", "rune", "cross", "heart"],
    } },
    { key: "color", weight: 1.4, values: { black: ["black and grey", "black and gray", "black ink"], colour: ["colour", "color", "vibrant"] } },
  ],
  search_templates: { primary: ["{keyword}"], topup: ["{keyword} healed", "{keyword} on skin", "{keyword} real photo"], negative: ["stencil", "flash sheet", "drawing", "sketch", "temporary tattoo", "sticker", "henna", "AI generated"] },
  constraint_specs: {},
  concept_fields: ["subject", "style", "placement", "size", "colour_mode", "who_it_suits", "meaning"],
  fact_block: {
    fields: ["subject", "style", "placement", "size", "colour_mode"],
    note: "что изображено, стиль и место на теле обязательны в тексте секции",
    subject_label: "the tattoo itself",
    photo_facts: PHOTO_FACT_DESCRIPTIONS.tattoo,
  },
};

// ── МАКИЯЖ (nicheProfile.ts:645-730) ──
const MAKEUP: NicheProfile = {
  niche_code: "makeup",
  label: "Макияж",
  attributes: [
    { key: "keyword_makeup_type", label: "makeup type (eye look, full face, lip look…)" },
    { key: "keyword_eye_technique", label: "eye technique", values: ["smokey", "cut crease", "graphic liner", "winged liner", "halo", "siren eyes", "no liner", "none"] },
    { key: "keyword_palette", label: "colour palette" },
    { key: "keyword_finish", label: "finish", values: ["matte", "glowy", "dewy", "satin", "glitter", "none"] },
    { key: "keyword_intensity", label: "intensity", values: ["natural", "soft", "bold", "dramatic", "none"] },
    { key: "keyword_occasion", label: "occasion" },
    { key: "keyword_skin_tone", label: "skin tone", values: ["dark", "brown", "light", "fair", "olive", "tan", "none"] },
    { key: "keyword_eye_shape", label: "eye shape", values: ["hooded", "almond", "round", "monolid", "downturned", "none"] },
    { key: "keyword_age", label: "age group", values: ["teen", "20s", "30s", "40s", "50s", "60s", "mature", "none"] },
    { key: "keyword_season", label: "season", values: ["summer", "fall", "winter", "spring", "none"] },
  ],
  required_visuals: [
    { label: "focus", values: { eyes: ["eye look", "eyeshadow", "liner", "lashes"], lips: ["lip", "lipstick", "lip liner"], "full face": ["full face", "full glam", "base", "foundation"], blush: ["blush", "cheeks", "contour"] } },
    { label: "technique", values: { smokey: ["smokey", "smoky"], "cut crease": ["cut crease"], graphic: ["graphic liner", "graphic"], winged: ["winged", "wing liner", "cat eye"], halo: ["halo"] } },
    { label: "finish", values: { matte: ["matte"], glowy: ["glowy", "dewy", "glass skin"], glitter: ["glitter", "shimmer", "metallic"] } },
    COLOUR_DICT,
  ],
  exclusive_terms: [
    { scope: "makeup|make-up|eyeshadow|lipstick|liner|glam", variants: [["natural", "no makeup", "soft", "minimal"], ["bold", "dramatic", "full glam", "graphic"]] },
    { scope: "makeup|eyeshadow|liner", variants: [["nail", "nails", "manicure"], ["makeup", "eyeshadow", "lipstick", "liner", "glam"]] },
  ],
  diversity_axes: [
    { key: "color", weight: 2.8, values: COLOR_VOCAB },
    { key: "focus", weight: 2.4, values: { eyes: ["eye look", "eyeshadow", "liner", "lashes"], lips: ["lip", "lipstick"], "full face": ["full face", "full glam", "base"], cheeks: ["blush", "cheeks", "contour"] } },
    { key: "technique", weight: 2, values: { smokey: ["smokey", "smoky"], "cut crease": ["cut crease"], graphic: ["graphic liner"], winged: ["winged", "cat eye"], halo: ["halo"], soft: ["soft wash", "diffused", "blurred"] } },
    { key: "finish", weight: 1.6, values: { matte: ["matte"], glowy: ["glowy", "dewy", "glass"], glitter: ["glitter", "shimmer", "metallic"] } },
    { key: "intensity", weight: 1.2, values: { natural: ["natural", "everyday", "no makeup"], bold: ["bold", "dramatic", "full glam"] } },
  ],
  search_templates: { primary: ["{keyword}"], topup: ["{keyword} makeup", "{keyword} makeup look", "{keyword} close up"], negative: ["product swatch on paper", "palette only"] },
  constraint_specs: {},
  concept_fields: ["look_name", "focus", "technique", "palette", "finish", "intensity", "occasion", "who_it_suits"],
  fact_block: {
    fields: ["focus", "technique", "palette", "finish", "intensity"],
    note: "техника и палитра обязательны в тексте секции",
    subject_label: "the makeup look",
    photo_facts: PHOTO_FACT_DESCRIPTIONS.makeup,
  },
};

// ── ДЕТСКИЕ НОГТИ (подниша kids-nails, 2026-12-07): niche_code "nails", словари под детские руки ──
const KIDS_NAILS: NicheProfile = {
  ...NAILS,
  label: "Детские ногти",
  audience: "kids",
  attributes: [
    ...NAILS.attributes
      .filter((a) => a.key !== "keyword_age" && a.key !== "keyword_skin_tone")
      .map((a) =>
        a.key === "keyword_nail_shape" ? { ...a, values: ["round", "oval", "square", "squoval", "almond", "none"] }
        : a.key === "keyword_nail_length" ? { ...a, values: ["short", "micro", "medium", "none"] }
        : a.key === "keyword_nail_technique" ? { ...a, values: ["regular polish", "peel-off polish", "nail stickers", "press-on", "gel", "acrylic", "none"] }
        : a),
    { key: "keyword_age", label: "age group", values: ["toddler", "kids", "tween", "none"] },
  ],
  search_templates: {
    primary: ["{keyword}"],
    topup: ["{keyword} little hands", "{keyword} easy design", "{keyword} close up"],
    negative: ["stiletto", "long coffin acrylic", "salon price list"],
  },
  fact_block: { ...NAILS.fact_block, note: "форма и длина ногтей и чем сделан дизайн (лак, наклейки, press-on) обязательны в тексте секции", photo_facts: PHOTO_FACT_DESCRIPTIONS["kids-nails"] },
};

const KIDS_AGE_ATTR: NicheAttribute = { key: "keyword_age", label: "age group", values: ["baby", "toddler", "kids", "tween", "none"] };
const KIDS_SEX_ATTR: NicheAttribute = { key: "keyword_kid_gender", label: "boy or girl", values: ["boy", "girl", "none"] };

// ── ДЕТСКИЕ ПРИЧЁСКИ (подниша kids-hair, 2026-12-07): niche_code "hair", без окрашивания, с плетением и аксессуарами ──
const KIDS_HAIR: NicheProfile = {
  ...HAIR,
  label: "Детские причёски",
  audience: "kids",
  attributes: [
    ...HAIR.attributes.filter((a) => !["keyword_age", "keyword_hair_color_technique", "keyword_face_shape"].includes(a.key)),
    KIDS_AGE_ATTR,
    KIDS_SEX_ATTR,
  ],
  required_visuals: HAIR.required_visuals.filter((v) => v.label !== "technique"),
  diversity_axes: [
    { key: "styling", weight: 2.6, values: {
      braid: ["braid", "braids", "plait", "french braid", "dutch braid", "cornrow", "box braids"], ponytail: ["ponytail", "pony", "pigtails", "bubble"],
      bun: ["bun", "space buns", "topknot", "updo"], half: ["half up", "half-up"], down: ["worn down", "loose"], cut: ["haircut", "fade", "crew cut", "bowl", "bob"],
    } },
    { key: "texture", weight: 2.2, values: { straight: ["straight", "sleek"], wavy: ["wavy", "waves"], curly: ["curly", "curls", "ringlets"], coily: ["coily", "afro", "kinky", "puffs"] } },
    { key: "length", weight: 2, values: { short: ["short", "bob", "crop", "buzz"], medium: ["medium", "shoulder"], long: ["long"] } },
    { key: "accessory", weight: 1.4, values: { bow: ["bow", "bows"], clip: ["clip", "clips", "barrette"], band: ["headband", "scrunchie", "elastic"], none: ["no accessories"] } },
  ],
  search_templates: {
    primary: ["{keyword}"],
    topup: ["{keyword} for kids", "{keyword} kids hairstyle", "{keyword} back view"],
    negative: ["wig for sale", "hair extension bundles", "bridal", "salon price list"],
  },
  concept_fields: ["cut", "length", "texture", "styling", "accessories", "who_it_suits", "how_long_it_takes", "occasion"],
  fact_block: {
    fields: ["cut", "length", "texture", "styling", "accessories"],
    note: "как уложены волосы (косы, хвосты, пучки, стрижка) и длина обязательны в тексте секции",
    subject_label: "the child's hairstyle — cut, length and styling",
    photo_facts: PHOTO_FACT_DESCRIPTIONS["kids-hair"],
  },
};

// ── ДЕТСКАЯ ОДЕЖДА (подниша kids-outfits, 2026-12-07): niche_code "outfits", контракт образа тот же, аудитория — дети ──
const KIDS_OUTFITS: NicheProfile = {
  ...OUTFITS,
  label: "Детская одежда",
  audience: "kids",
  attributes: [
    ...OUTFITS.attributes.filter((a) => !["keyword_age", "keyword_body_type"].includes(a.key)),
    KIDS_AGE_ATTR,
    KIDS_SEX_ATTR,
  ],
  search_templates: {
    primary: ["{keyword}"],
    topup: ["{keyword} for kids", "{keyword} kids outfit", "{keyword} children"],
    negative: ["product listing", "shop now", "flat lay", "adult"],
  },
  fact_block: { ...OUTFITS.fact_block, photo_facts: PHOTO_FACT_DESCRIPTIONS["kids-outfits"] },
};

// ── МУЖСКИЕ ВОЛОСЫ И БОРОДА (подниша mens-hair, 2026-12-02) ──
// niche_code остаётся "hair": вся логика ниши волос (замки семейства стрижки, факты, мета) работает как у женской.
const MENS_FADE_DICT: AttributeDict = {
  label: "fade",
  values: {
    "low fade": ["low fade", "low taper"], "mid fade": ["mid fade", "mid taper"], "high fade": ["high fade", "high and tight", "high taper"],
    "skin fade": ["skin fade", "bald fade", "zero fade"], "drop fade": ["drop fade"], "burst fade": ["burst fade"], taper: ["taper", "tapered"],
  },
};
const MENS_CUT_DICT: AttributeDict = {
  label: "cut",
  values: {
    buzz: ["buzz cut", "buzzcut", "induction"], crew: ["crew cut", "ivy league"], crop: ["french crop", "textured crop", "crop top", "caesar"],
    quiff: ["quiff"], pompadour: ["pompadour"], "slick back": ["slick back", "slicked back"], "side part": ["side part", "comb over", "hard part"],
    curtains: ["curtain", "middle part", "e-boy"], mullet: ["mullet"], undercut: ["undercut"], long: ["long hair", "shoulder length", "man bun", "flow"],
  },
};
const MENS_BEARD_DICT: AttributeDict = {
  label: "beard",
  values: {
    stubble: ["stubble", "5 o'clock", "designer stubble"], short: ["short beard", "short boxed", "boxed beard"], full: ["full beard", "corporate beard"],
    long: ["long beard", "garibaldi", "bandholz", "viking"], goatee: ["goatee", "van dyke", "balbo", "anchor beard", "circle beard"],
    mustache: ["mustache", "moustache", "handlebar", "chevron", "horseshoe", "pencil mustache", "walrus"], "chin strap": ["chin strap", "chinstrap"],
  },
};
const MENS_HAIR: NicheProfile = {
  niche_code: "hair",
  label: "Мужские волосы и борода",
  gender: "male",
  attributes: [
    { key: "keyword_hair_cut", label: "haircut family (fade, taper, crew cut, buzz cut, French crop, quiff, pompadour, slick back, mullet, long hair…)" },
    { key: "keyword_fade", label: "fade / taper type", values: ["low fade", "mid fade", "high fade", "skin fade", "drop fade", "burst fade", "taper", "none"] },
    { key: "keyword_hair_length", label: "length on top", values: ["buzzed", "short", "medium", "long", "none"] },
    { key: "keyword_hair_texture", label: "texture / curl pattern", values: ["straight", "wavy", "curly", "coily", "thick", "thin", "none"] },
    { key: "keyword_beard", label: "facial hair style (stubble, short boxed beard, full beard, long beard, goatee, mustache…)" },
    { key: "keyword_hair_color", label: "hair or beard colour (gray, salt and pepper, platinum, highlights…)" },
    { key: "keyword_hair_styling", label: "styling (textured, slicked back, quiff, waves, twists, man bun…)" },
    { key: "keyword_face_shape", label: "face shape", values: ["round", "oval", "square", "oblong", "diamond", "none"] },
    { key: "keyword_aesthetic", label: "aesthetic (old money, korean, edgy…)" },
    { key: "keyword_occasion", label: "occasion" },
    { key: "keyword_age", label: "age group", values: ["teen", "20s", "30s", "40s", "50s", "60s", "older", "none"] },
  ],
  required_visuals: [
    MENS_FADE_DICT,
    MENS_CUT_DICT,
    MENS_BEARD_DICT,
    { label: "texture", values: { wavy: ["wavy", "waves", "360 waves"], coily: ["coily", "afro", "4c"], curly: ["curly", "curls", "perm"], straight: ["straight", "sleek"] } },
    { label: "colour", values: { grey: ["gray", "grey", "salt and pepper", "silver"], platinum: ["platinum", "bleached", "blonde", "blond"], black: ["black"], brown: ["brown"], highlights: ["highlights", "frosted tips"] } },
  ],
  exclusive_terms: [
    { scope: "hair|haircut|hairstyle|fade|taper|cut", variants: [["buzz", "buzz cut", "crew cut", "skin fade"], ["long hair", "shoulder length", "man bun", "flow"]] },
    { scope: "beard|mustache|moustache|goatee", variants: [["stubble"], ["long beard", "garibaldi", "viking"]] },
    { scope: "beard|mustache|moustache|goatee", variants: [["clean shaven"], ["beard", "mustache", "moustache", "goatee"]] },
  ],
  diversity_axes: [
    { key: "fade", weight: 2.6, values: MENS_FADE_DICT.values },
    { key: "cut", weight: 2.4, values: MENS_CUT_DICT.values },
    { key: "texture", weight: 2.2, values: { wavy: ["wavy", "waves"], coily: ["coily", "afro", "twists"], curly: ["curly", "curls"], straight: ["straight", "sleek"] } },
    { key: "beard", weight: 1.8, values: { ...MENS_BEARD_DICT.values, none: ["clean shaven", "no beard"] } },
    { key: "color", weight: 1.2, values: { grey: ["gray", "grey", "salt and pepper"], blonde: ["blonde", "platinum", "bleached"], dark: ["black", "dark brown"], brown: ["brown", "chestnut"] } },
  ],
  search_templates: { primary: ["{keyword}"], topup: ["{keyword} men", "{keyword} barber", "{keyword} side view"], negative: ["wig for sale", "hair system", "toupee", "clipper product"] },
  constraint_specs: { source: "cutSpecs" },
  concept_fields: ["cut", "sides", "top", "texture", "beard", "colour", "who_it_suits", "upkeep", "occasion"],
  fact_block: {
    fields: ["cut", "sides", "top", "texture", "beard"],
    note: "форма стрижки, бока (фейд/тейпер) и длина сверху обязательны в тексте секции",
    subject_label: "the haircut and facial hair — cut, sides, top and beard",
    photo_facts: PHOTO_FACT_DESCRIPTIONS["mens-hair"],
  },
};

// ── МУЖСКАЯ ОДЕЖДА (подниша mens-outfits, 2026-12-02): niche_code "outfits", контракт образа тот же, словари мужские ──
const MENS_OUTFITS: NicheProfile = {
  ...OUTFITS,
  label: "Мужская одежда",
  gender: "male",
  attributes: [
    { key: "keyword_outfit_type", label: "outfit type (suit, jeans look, chinos look, streetwear, layered fit…)" },
    { key: "keyword_hero_piece", label: "hero garment" },
    { key: "keyword_silhouette", label: "silhouette", values: ["slim", "straight", "relaxed", "oversized", "tapered", "wide leg", "none"] },
    { key: "keyword_palette", label: "colour palette" },
    { key: "keyword_style", label: "style / aesthetic (old money, streetwear, smart casual, workwear, minimalist…)" },
    { key: "keyword_occasion", label: "occasion" },
    { key: "keyword_season", label: "season", values: ["summer", "fall", "winter", "spring", "none"] },
    { key: "keyword_age", label: "age group", values: ["teen", "20s", "30s", "40s", "50s", "60s", "older", "none"] },
    { key: "keyword_body_type", label: "body type (big and tall, short, skinny…)" },
    { key: "keyword_setting", label: "setting" },
  ],
  required_visuals: [
    { label: "garment", values: {
      jeans: ["jeans", "denim"], chinos: ["chinos", "chino"], trousers: ["trousers", "pants", "slacks"], shorts: ["shorts"],
      suit: ["suit", "tuxedo", "blazer"], shirt: ["shirt", "oxford", "linen shirt", "overshirt"], polo: ["polo"], knit: ["sweater", "knit", "cardigan", "quarter zip"],
      hoodie: ["hoodie", "sweatshirt"], coat: ["coat", "overcoat", "trench", "peacoat"], jacket: ["jacket", "bomber", "leather jacket", "denim jacket"],
    } },
    { label: "silhouette", values: { oversized: ["oversized", "baggy"], slim: ["slim", "fitted", "tailored"], relaxed: ["relaxed", "straight"], wide: ["wide leg", "pleated"] } },
    COLOUR_DICT,
  ],
  exclusive_terms: [
    { scope: "outfit|suit|jeans|denim|shorts|wear|style|look|fit", variants: [["suit", "tuxedo"], ["jeans", "denim"], ["shorts"]] },
    { scope: "outfit|look|wear|fit", variants: [["summer", "beach"], ["winter", "snow", "puffer"]] },
  ],
  diversity_axes: [
    { key: "color", weight: 2.6, values: COLOR_VOCAB },
    { key: "garment", weight: 2.4, values: {
      jeans: ["jeans", "denim"], chinos: ["chinos"], trousers: ["trousers", "pants", "slacks"], shorts: ["shorts"], suit: ["suit", "blazer", "tuxedo"],
      shirt: ["shirt", "oxford", "overshirt"], polo: ["polo"], knit: ["sweater", "knit", "cardigan", "quarter zip"], hoodie: ["hoodie", "sweatshirt"],
    } },
    { key: "layer", weight: 1.8, values: { coat: ["coat", "overcoat", "trench", "puffer", "parka"], jacket: ["jacket", "bomber", "blazer", "overshirt"], none: ["no jacket", "single layer"], vest: ["vest", "gilet", "waistcoat"] } },
    { key: "silhouette", weight: 1.6, values: { oversized: ["oversized", "baggy"], slim: ["slim", "fitted", "tailored"], wide: ["wide leg", "pleated"], straight: ["straight", "relaxed"] } },
    { key: "shoes", weight: 1.2, values: { sneakers: ["sneakers", "trainers"], boots: ["boots", "chelsea", "work boots"], loafers: ["loafers", "penny"], dress: ["derby", "oxford shoes", "brogues", "dress shoes"], sandals: ["sandals", "slides"] } },
  ],
  search_templates: { primary: ["{keyword}"], topup: ["{keyword} men", "{keyword} menswear street style", "{keyword} outfit men"], negative: ["product listing", "shop now", "flat lay"] },
  fact_block: { ...OUTFITS.fact_block, photo_facts: PHOTO_FACT_DESCRIPTIONS["mens-outfits"] },
};

// оригинал: nicheProfile.ts:732-760
export const DEFAULT_NICHE_PROFILES: Record<string, NicheProfile> = {
  "mens-hair": MENS_HAIR,
  "mens-outfits": MENS_OUTFITS,
  "kids-nails": KIDS_NAILS,
  "kids-hair": KIDS_HAIR,
  "kids-outfits": KIDS_OUTFITS,
  nails: NAILS,
  manicure: { ...NAILS, niche_code: "manicure", label: "Маникюр" },
  pedicure: { ...NAILS, niche_code: "pedicure", label: "Педикюр" },
  hair: HAIR,
  outfits: OUTFITS,
  interior: INTERIOR,
  decor: DECOR,
  outdoor: OUTDOOR,
  tattoo: TATTOO,
  makeup: MAKEUP,
  blog: {
    niche_code: "blog",
    label: "Блоговая статья",
    attributes: [
      { key: "keyword_topic", label: "main topic" },
      { key: "keyword_aesthetic", label: "aesthetic / mood" },
      { key: "keyword_season", label: "season", values: ["summer", "fall", "winter", "spring", "none"] },
      { key: "keyword_setting", label: "setting" },
    ],
    required_visuals: [COLOUR_DICT],
    exclusive_terms: [],
    diversity_axes: [{ key: "color", weight: 2, values: COLOR_VOCAB }],
    search_templates: { primary: ["{keyword}"], topup: ["{keyword} ideas", "{keyword} photo"] },
    constraint_specs: {},
    concept_fields: ["title", "angle", "mood", "key_points"],
    fact_block: { fields: [], subject_label: "the subject of the topic" },
  },
};

/** Поле из таблицы перекрывает код, только если оно непустое (оригинал: mergeProfile). */
function mergeProfile(base: NicheProfile, row: { label?: string | null; profile?: unknown } | null): NicheProfile {
  if (!row) return base;
  const p = (row.profile && typeof row.profile === "object" ? row.profile : {}) as Record<string, unknown>;
  const pick = <K extends keyof NicheProfile>(key: K, val: unknown): NicheProfile[K] => {
    if (val == null) return base[key];
    if (Array.isArray(val)) return (val.length ? val : base[key]) as NicheProfile[K];
    if (typeof val === "object") return (Object.keys(val as object).length ? val : base[key]) as NicheProfile[K];
    return val as NicheProfile[K];
  };
  return {
    niche_code: base.niche_code,
    ...(base.gender ? { gender: base.gender } : {}),
    ...(base.audience ? { audience: base.audience } : {}),
    label: row.label || base.label,
    attributes: pick("attributes", p.attributes),
    required_visuals: pick("required_visuals", p.required_visuals),
    exclusive_terms: pick("exclusive_terms", p.exclusive_terms),
    diversity_axes: pick("diversity_axes", p.diversity_axes),
    search_templates: pick("search_templates", p.search_templates),
    constraint_specs: pick("constraint_specs", p.constraint_specs),
    concept_fields: pick("concept_fields", p.concept_fields),
    fact_block: pick("fact_block", p.fact_block),
  };
}

/** Дефолтный профиль по коду ниши/подниши (без обращения к базе): подниша → ниша → nails. */
export function defaultProfile(niche?: string | null, subniche?: string | null): NicheProfile {
  const sub = subniche ? DEFAULT_NICHE_PROFILES[String(subniche)] : undefined;
  if (sub) return sub;
  const n = niche ? DEFAULT_NICHE_PROFILES[String(niche)] : undefined;
  return n || DEFAULT_NICHE_PROFILES.nails;
}

/** Кеш профилей с TTL — в долгоживущем воркере правки таблицы подхватываются без перезапуска (аудит 02, п.7.16). */
const PROFILE_TTL_MS = 60_000;
const cache = new Map<string, { at: number; profile: NicheProfile }>();

/**
 * Профиль ниши: подниша перекрывает нишу, таблица ArtNicheProfile перекрывает код (по непустым полям).
 * Никогда не бросает — при ошибке базы возвращает встроенный профиль.
 */
export async function getNicheProfile(nicheCode?: string | null, subnicheCode?: string | null): Promise<NicheProfile> {
  const codes = [subnicheCode, nicheCode].filter(Boolean).map(String);
  const cacheKey = codes.join(">") || "default";
  const hit = cache.get(cacheKey);
  if (hit && Date.now() - hit.at < PROFILE_TTL_MS) return hit.profile;

  const base = defaultProfile(nicheCode, subnicheCode);
  let profile = base;
  try {
    if (codes.length) {
      const rows = await prisma.artNicheProfile.findMany({ where: { nicheCode: { in: codes }, isActive: true } });
      // Подниша со своим профилем в коде (mens-hair, mens-outfits) не берёт строку родительской ниши из таблицы:
      // иначе женский профиль «hair» из базы лёг бы поверх мужского.
      const ownSub = subnicheCode && DEFAULT_NICHE_PROFILES[String(subnicheCode)] ? String(subnicheCode) : null;
      const row = ownSub ? rows.find((r) => r.nicheCode === ownSub) : codes.map((c) => rows.find((r) => r.nicheCode === c)).find(Boolean);
      if (row) profile = mergeProfile(base, { label: row.label, profile: row.profile });
    }
  } catch (e) {
    console.warn("[nicheProfile] fallback to defaults:", (e as Error).message);
  }
  cache.set(cacheKey, { at: Date.now(), profile });
  return profile;
}

/** Имя оригинала — для кода, который переносится дословно. */
export const loadNicheProfile = getNicheProfile;

/** Список полей признаков профиля — используется при чтении keyword_attributes. */
export function attributeKeys(profile: NicheProfile): string[] {
  return profile.attributes.map((a) => a.key);
}

/** Короткая сводка признаков темы для промтов ("shape: almond; length: short"). */
export function describeAttributes(profile: NicheProfile, attrs: Record<string, unknown> | null | undefined): string {
  if (!attrs) return "";
  const out: string[] = [];
  for (const a of profile.attributes) {
    const v = attrs[a.key];
    if (!v || v === "none") continue;
    out.push(`${a.label.split(" (")[0]}: ${String(v)}`);
  }
  return out.join("; ");
}

/**
 * Поля фактов для оценки фото — список-инструкция («- craft: что описать»), без примеров «(e.g. …)».
 * Аудит text-v3: раньше описания стояли прямо внутри образца JSON (`"facts":{"craft": visible execution quality…}`),
 * и модель копировала их как значения. Теперь образец JSON — только пустой скелет (photoFactSkeleton),
 * а описания идут отдельным списком с запретом копировать (photoFactRules).
 */
export function photoFactFields(profile: NicheProfile): string {
  return factFieldGuide(profile.fact_block?.photo_facts);
}

/** Правило заполнения фактов для промтов оценки/описания фото: список полей + запрет копировать инструкцию. */
export function photoFactRules(profile: NicheProfile): string {
  return (
    `FACT FIELDS — for each field write the VALUE you actually SEE in THIS photo, 1-8 plain words (a shade, a shape, a placement), different photos get different values.\n` +
    `The text after each field name is an instruction for you, never a value: do not copy it, its examples or its option lists.\n` +
    `Not visible or not applicable → "" (never "none", "n/a", "any" or "visible").\n` +
    photoFactFields(profile)
  );
}

/** Пустой объект фактов для примера JSON в промте. */
export function photoFactSkeleton(profile: NicheProfile): string {
  const keys = Object.keys(profile.fact_block?.photo_facts || {});
  const list = keys.length ? keys : ["description_facts"];
  return list.map((k) => `"${k}":""`).join(",");
}

/** Факты фото без заглушек и копий описаний полей профиля (перед записью и перед использованием). */
export function sanitizePhotoFacts(raw: unknown, profile?: NicheProfile | null, keys?: string[]): Record<string, string> | null {
  return sanitizeFacts(raw, profile?.fact_block?.photo_facts ?? null, keys);
}

/** Как называть предмет статьи в промтах. */
export function subjectLabel(profile: NicheProfile): string {
  return profile.fact_block?.subject_label || "the subject of the topic";
}

// ── Тип темы внутри ниши волос: стрижка / цвет / причёска (nicheProfile.ts:877-1033); "beard" — только мужская подниша ──
export type HairTopicKind = "cut" | "colour" | "style" | "beard";

const HAIR_CUT_WORDS = [
  "haircut", "hair cut", "cut", "cuts", "bob", "lob", "pixie", "bixie", "shag", "shaggy",
  "layers", "layered", "fringe", "bangs", "crop", "cropped", "buzz", "mullet", "wolf cut",
  "butterfly cut", "blunt", "undercut", "taper", "trim", "face framing", "curtain bangs",
  "hairstyles for", "short hair", "long hair", "medium hair", "shoulder length",
];
const HAIR_COLOUR_WORDS = [
  "color", "colour", "colors", "colours", "balayage", "highlights", "babylights", "lowlights",
  "ombre", "money piece", "root shadow", "foilyage", "blonde", "blond", "brunette", "brown hair",
  "black hair", "red hair", "auburn", "copper", "ginger", "platinum", "ash", "caramel", "honey",
  "bronde", "dye", "dyed", "toner", "hair dye", "tint", "melt", "dimensional",
];
const HAIR_STYLE_WORDS = [
  "hairstyle", "hairstyles", "updo", "up do", "bun", "chignon", "topknot", "ponytail", "pony",
  "braid", "braids", "braided", "plait", "cornrow", "twist", "twists", "knotless", "space buns",
  "half up", "blowout", "curls", "curled", "waves", "wavy style", "sleek", "slicked",
  "wedding hair", "bridal", "prom hair", "updos", "protective style", "locs", "wash and go",
];

function scoreWords(text: string, words: string[]): number {
  let score = 0;
  for (const w of words) if (text.includes(w)) score += w.includes(" ") ? 2 : 1;
  return score;
}

/** Тип темы волос по ключу/теме. По умолчанию — стрижка. */
export function hairTopicKind(topicText?: string | null): HairTopicKind {
  const t = String(topicText || "").toLowerCase();
  if (!t.trim()) return "cut";
  const scores: [HairTopicKind, number][] = [
    ["cut", scoreWords(t, HAIR_CUT_WORDS)],
    ["colour", scoreWords(t, HAIR_COLOUR_WORDS)],
    ["style", scoreWords(t, HAIR_STYLE_WORDS)],
  ];
  scores.sort((a, b) => b[1] - a[1]);
  return scores[0][1] > 0 ? scores[0][0] : "cut";
}

const HAIR_STYLING_DICT: AttributeDict = {
  label: "styling",
  values: {
    updo: ["updo", "bun", "chignon", "topknot"],
    braid: ["braid", "braids", "plait", "cornrow", "twist"],
    ponytail: ["ponytail", "pony"],
    down: ["blowout", "loose", "worn down", "half up", "curls", "waves"],
    sleek: ["sleek", "slicked", "wet look"],
  },
};

const HAIR_TECHNIQUE_AXIS: DiversityAxis = {
  key: "technique",
  weight: 3,
  values: {
    balayage: ["balayage", "foilyage"],
    highlights: ["highlights", "babylights", "lowlights"],
    ombre: ["ombre", "melt", "gradient"],
    "money piece": ["money piece", "face frame"],
    solid: ["single process", "all over", "solid"],
  },
};

const HAIR_KIND_LABEL: Record<HairTopicKind, string> = {
  cut: "haircut (shape, length, layers, bangs)",
  colour: "hair colour (base shade, colouring technique, tone)",
  style: "hairstyle / styling (how the hair is worn and how it holds)",
  beard: "beard / facial hair style (shape, length, cheek and neck lines, mustache)",
};

// ── Мужская подниша (mens-hair): свои слова типа темы и свой разбор ──
const MENS_CUT_WORDS = [
  "haircut", "haircuts", "hair cut", "cut", "cuts", "fade", "taper", "buzz", "crew cut", "french crop", "textured crop", "crop",
  "undercut", "mullet", "edgar", "caesar", "ivy league", "high and tight", "short hair", "medium length", "long hair",
];
const MENS_BEARD_WORDS = ["beard", "beards", "mustache", "moustache", "goatee", "stubble", "facial hair", "sideburns", "van dyke", "handlebar", "chin strap"];
const MENS_COLOUR_WORDS = ["color", "colour", "dyed", "dye", "gray", "grey", "salt and pepper", "platinum", "bleached", "blonde", "highlights", "frosted", "silver"];
const MENS_STYLE_WORDS = [
  "hairstyle", "hairstyles", "slick back", "slicked", "quiff", "pompadour", "comb over", "side part", "man bun", "braids", "twists",
  "locs", "dreads", "waves", "360 waves", "curls", "perm", "middle part", "curtains", "flow",
];

/** Тип темы мужской подниши: слова бороды весят вдвое («beard fade» — тема бороды); по умолчанию — стрижка. */
export function mensHairTopicKind(topicText?: string | null): HairTopicKind {
  const t = String(topicText || "").toLowerCase();
  if (!t.trim()) return "cut";
  const scores: [HairTopicKind, number][] = [
    ["cut", scoreWords(t, MENS_CUT_WORDS)],
    ["beard", scoreWords(t, MENS_BEARD_WORDS) * 2],
    ["colour", scoreWords(t, MENS_COLOUR_WORDS)],
    ["style", scoreWords(t, MENS_STYLE_WORDS)],
  ];
  scores.sort((a, b) => b[1] - a[1]);
  return scores[0][1] > 0 ? scores[0][0] : "cut";
}

const MENS_KIND_LABEL: Record<HairTopicKind, string> = {
  cut: "men's haircut (fade or taper on the sides, length and texture on top, neckline)",
  beard: "beard / facial hair style (shape, length, cheek and neck lines, mustache)",
  colour: "men's hair or beard colour (gray blending, bleach, highlights, tone on a short cut)",
  style: "men's hairstyle / styling (how the top is worn, finish, how it holds)",
};

/** Человеко-читаемый тип темы для промтов ({topic_kind}); для не-волос — пусто. */
export function topicKindLabel(profile: NicheProfile, topicText?: string | null): string {
  if (profile.niche_code !== "hair") return "";
  if (profile.gender === "male") return MENS_KIND_LABEL[mensHairTopicKind(topicText)];
  return HAIR_KIND_LABEL[hairTopicKind(topicText)];
}

/** Мужская подниша волос: профиль под тип темы (стрижка / борода / цвет / укладка). */
function specializeMensHair(profile: NicheProfile, topicText?: string | null): NicheProfile {
  const kind = mensHairTopicKind(topicText);
  const byLabel = (label: string) => profile.required_visuals.find((v) => v.label === label);
  const keep = (...items: (AttributeDict | undefined)[]) => items.filter(Boolean) as AttributeDict[];
  const [fade, cut, beard, texture, colour] = ["fade", "cut", "beard", "texture", "colour"].map(byLabel);
  const facts = (fields: string[], note: string, subject_label: string) => ({ ...profile.fact_block, fields, note, subject_label });
  if (kind === "beard") {
    return {
      ...profile,
      required_visuals: keep(beard, colour),
      diversity_axes: weighAxes(profile.diversity_axes, { beard: 3.4, fade: 1.2, cut: 1, texture: 1.2, color: 1.4 }),
      search_templates: { ...profile.search_templates, topup: ["{keyword} men", "{keyword} beard style", "{keyword} side profile"] },
      concept_fields: ["beard", "length", "lines", "mustache", "colour", "who_it_suits", "upkeep", "occasion"],
      fact_block: facts(["beard", "sides", "colour", "cut"], "форма и длина бороды, линии щёк и шеи обязательны в тексте секции", "the beard and mustache — shape, length and lines"),
    };
  }
  if (kind === "colour") {
    return {
      ...profile,
      required_visuals: keep(colour, cut),
      diversity_axes: weighAxes(profile.diversity_axes, { color: 3.4, cut: 1.8, fade: 1.4, texture: 1.4, beard: 1 }),
      search_templates: { ...profile.search_templates, topup: ["{keyword} men", "{keyword} men hair color", "{keyword} barber"] },
      concept_fields: ["colour", "technique", "cut", "sides", "who_it_suits", "upkeep", "mood"],
      fact_block: facts(["colour", "cut", "sides", "top"], "цвет, техника и то, как цвет лежит на стрижке, обязательны в тексте секции", "the hair colour — shade, technique and how it sits on the cut"),
    };
  }
  if (kind === "style") {
    return {
      ...profile,
      required_visuals: keep(cut, texture),
      diversity_axes: weighAxes(profile.diversity_axes, { cut: 2.8, texture: 2.6, fade: 1.8, beard: 1, color: 1 }),
      search_templates: { ...profile.search_templates, topup: ["{keyword} men", "{keyword} hairstyle men", "{keyword} side view"] },
      concept_fields: ["styling", "top", "texture", "sides", "finish", "who_it_suits", "hold", "occasion"],
      fact_block: facts(["styling", "top", "texture", "sides"], "как уложен верх и как держится укладка обязательны в тексте секции", "the hairstyle — how the top is styled and how it holds"),
    };
  }
  return {
    ...profile,
    required_visuals: keep(fade, cut, texture),
    diversity_axes: weighAxes(profile.diversity_axes, { fade: 3, cut: 2.6, texture: 2.2, beard: 1, color: 1 }),
    concept_fields: ["cut", "sides", "top", "texture", "lines", "who_it_suits", "upkeep", "mood"],
    fact_block: facts(["cut", "sides", "top", "texture"], "форма стрижки, бока (фейд/тейпер) и длина сверху обязательны в тексте секции", "the haircut — cut, fade on the sides and length on top"),
  };
}

function weighAxes(axes: DiversityAxis[], weights: Record<string, number>): DiversityAxis[] {
  return axes.map((a) => (weights[a.key] != null ? { ...a, weight: weights[a.key] } : a));
}

/** Уточняет профиль под конкретную тему. Работает для волос (стрижка / цвет / причёска); остальные ниши — без изменений. */
export function specializeProfile(profile: NicheProfile, topicText?: string | null): NicheProfile {
  if (profile.niche_code !== "hair") return profile;
  if (profile.gender === "male") return specializeMensHair(profile, topicText);
  const kind = hairTopicKind(topicText);
  const byLabel = (label: string) => profile.required_visuals.find((v) => v.label === label);
  const colour = byLabel("colour") || COLOUR_DICT;
  const length = byLabel("length");
  const texture = byLabel("texture");
  const bangs = byLabel("bangs");
  const technique = byLabel("technique");
  const keep = (...items: (AttributeDict | undefined)[]) => items.filter(Boolean) as AttributeDict[];

  if (kind === "colour") {
    return {
      ...profile,
      required_visuals: keep(colour, technique, length),
      diversity_axes: weighAxes([...profile.diversity_axes, HAIR_TECHNIQUE_AXIS], { color: 3.4, length: 1.6, texture: 1.6, styling: 1.2, bangs: 0.8 }),
      search_templates: { ...profile.search_templates, topup: ["{keyword} hair color", "{keyword} hair", "{keyword} balayage"] },
      concept_fields: ["colour", "technique", "tone", "length", "texture", "who_it_suits", "upkeep", "mood"],
      fact_block: {
        ...profile.fact_block,
        fields: ["colour", "technique", "tone", "length", "texture"],
        note: "базовый цвет, техника окрашивания и глубина тона обязательны в тексте секции",
        subject_label: "the hair colour — base shade, technique and tone",
      },
    };
  }
  if (kind === "style") {
    return {
      ...profile,
      required_visuals: keep(HAIR_STYLING_DICT, length, texture, colour),
      diversity_axes: weighAxes(profile.diversity_axes, { styling: 3.2, texture: 2.2, length: 1.6, color: 1.4, bangs: 1 }),
      search_templates: { ...profile.search_templates, topup: ["{keyword} hairstyle", "{keyword} hair", "{keyword} back view"] },
      concept_fields: ["styling", "length", "texture", "finish", "who_it_suits", "occasion", "hold", "mood"],
      fact_block: {
        ...profile.fact_block,
        fields: ["styling", "length", "texture", "colour", "hold"],
        note: "тип укладки и то, как она держится, обязательны в тексте секции",
        subject_label: "the hairstyle — how the hair is worn",
      },
    };
  }
  return {
    ...profile,
    required_visuals: keep(length, texture, bangs, colour),
    diversity_axes: weighAxes(profile.diversity_axes, { length: 3.2, texture: 2.6, bangs: 2, styling: 1.4, color: 1.4 }),
    search_templates: { ...profile.search_templates, topup: ["{keyword} haircut", "{keyword} hair", "{keyword} back view"] },
    concept_fields: ["cut", "length", "layers", "bangs", "texture", "who_it_suits", "upkeep", "mood"],
    fact_block: {
      ...profile.fact_block,
      fields: ["cut", "length", "layers", "bangs", "texture"],
      note: "форма стрижки, длина и чёлка обязательны в тексте секции",
      subject_label: "the haircut — shape, length, layers and bangs",
    },
  };
}
