/**
 * Fashion генератор: словарь признаков фото для тем «по разбору фото» (FashionFeatureTopic).
 * Файл собран скриптом keyword-data/features/gen_ts.py из словаря features.py — руками не править:
 * тем же словарём считаются темы и их объёмы (match.py), иначе подбор фото разойдётся с подсчётом.
 * Признак: id, вид, поля разбора фото (ArtPhoto.facts) и выражение по английскому тексту поля. main — искать только в главной
 * (первой) части поля; only — все части поля должны подходить; no — выражение по всему разбору, при котором признака нет;
 * maxparts — не больше стольких частей в поле.
 */
export type FeatureDef = { id: string; kind: string; fields: string[]; en: string; main?: boolean; only?: string; no?: string; maxparts?: number };
/** Фото, которые ниша не берёт вовсе (выражение по всему разбору): педикюр — не маникюр. */
export const FEATURE_EXCLUDE: Record<string, string> = {"nails": "\\btoe|pedicur|\\bfoot\\b|\\bfeet\\b"};
/** Одежда: уточнение (цвет, ткань, длина, принт, посадка) должно стоять в одной части разбора с вещью. */
export const FEATURE_BIND: Record<string, { mods: string[]; items: string[]; fields: string[] }> = {"outfits": {"mods": ["colour", "fabric", "len", "print", "fit"], "items": ["item", "shoes"], "fields": ["hero_piece", "layers", "silhouette", "shoes"]}};
export const FEATURE_DICT: Record<"hair" | "nails" | "outfits", FeatureDef[]> = {
 "hair": [
  {
   "id": "blond",
   "kind": "colour",
   "fields": [
    "colour"
   ],
   "en": "blond"
  },
  {
   "id": "caramel",
   "kind": "colour",
   "fields": [
    "colour"
   ],
   "en": "caramel"
  },
  {
   "id": "honey",
   "kind": "colour",
   "fields": [
    "colour"
   ],
   "en": "honey"
  },
  {
   "id": "platinum",
   "kind": "colour",
   "fields": [
    "colour"
   ],
   "en": "platinum|icy blond",
   "main": true
  },
  {
   "id": "ash",
   "kind": "colour",
   "fields": [
    "colour"
   ],
   "en": "\\bash\\b|\\bashy\\b"
  },
  {
   "id": "strawberry",
   "kind": "colour",
   "fields": [
    "colour"
   ],
   "en": "strawberry"
  },
  {
   "id": "chocolate",
   "kind": "colour",
   "fields": [
    "colour"
   ],
   "en": "chocolate"
  },
  {
   "id": "copper",
   "kind": "colour",
   "fields": [
    "colour"
   ],
   "en": "copper"
  },
  {
   "id": "red",
   "kind": "colour",
   "fields": [
    "colour"
   ],
   "en": "\\bred\\b|ginger|auburn"
  },
  {
   "id": "brown",
   "kind": "colour",
   "fields": [
    "colour"
   ],
   "en": "brown|brunette|chestnut"
  },
  {
   "id": "lightbrown",
   "kind": "colour",
   "fields": [
    "colour"
   ],
   "en": "light brown|light ash brown|dark blond|dirty blond|mousy|bronde|sandy blond|medium blond",
   "main": true
  },
  {
   "id": "black",
   "kind": "colour",
   "fields": [
    "colour"
   ],
   "en": "\\bblack\\b|jet black"
  },
  {
   "id": "grey",
   "kind": "colour",
   "fields": [
    "colour"
   ],
   "en": "gr[ae]y|silver"
  },
  {
   "id": "pink",
   "kind": "colour",
   "fields": [
    "colour"
   ],
   "en": "pink|rose gold"
  },
  {
   "id": "burgundy",
   "kind": "colour",
   "fields": [
    "colour"
   ],
   "en": "burgundy|wine|cherry|mahogany"
  },
  {
   "id": "purple",
   "kind": "colour",
   "fields": [
    "colour"
   ],
   "en": "purple|violet|lavender|lilac"
  },
  {
   "id": "blue",
   "kind": "colour",
   "fields": [
    "colour"
   ],
   "en": "\\bblue\\b"
  },
  {
   "id": "beige",
   "kind": "colour",
   "fields": [
    "colour"
   ],
   "en": "beige|sandy|champagne"
  },
  {
   "id": "golden",
   "kind": "colour",
   "fields": [
    "colour"
   ],
   "en": "golden|gold\\b"
  },
  {
   "id": "mocha",
   "kind": "colour",
   "fields": [
    "colour"
   ],
   "en": "mocha|coffee|espresso"
  },
  {
   "id": "highlights",
   "kind": "tech",
   "fields": [
    "colour"
   ],
   "en": "highlight|babylight|streak"
  },
  {
   "id": "balayage",
   "kind": "tech",
   "fields": [
    "colour"
   ],
   "en": "balayage"
  },
  {
   "id": "ombre",
   "kind": "tech",
   "fields": [
    "colour"
   ],
   "en": "ombr"
  },
  {
   "id": "roots",
   "kind": "tech",
   "fields": [
    "colour"
   ],
   "en": "dark(er)? roots|shadow root|root smudge"
  },
  {
   "id": "bob",
   "kind": "cut",
   "fields": [
    "cut"
   ],
   "en": "\\bbob\\b|\\blob\\b"
  },
  {
   "id": "pixie",
   "kind": "cut",
   "fields": [
    "cut"
   ],
   "en": "pixie"
  },
  {
   "id": "shag",
   "kind": "cut",
   "fields": [
    "cut"
   ],
   "en": "shag|wolf cut"
  },
  {
   "id": "layers",
   "kind": "cut",
   "fields": [
    "cut"
   ],
   "en": "layer"
  },
  {
   "id": "mullet",
   "kind": "cut",
   "fields": [
    "cut"
   ],
   "en": "mullet"
  },
  {
   "id": "bangs",
   "kind": "cut",
   "fields": [
    "bangs"
   ],
   "en": "^(?!no bangs).*(bangs|fringe)"
  },
  {
   "id": "curtain",
   "kind": "cut",
   "fields": [
    "bangs"
   ],
   "en": "curtain"
  },
  {
   "id": "short",
   "kind": "len",
   "fields": [
    "length",
    "cut"
   ],
   "en": "\\bear\\b|chin|nape|\\bshort\\b|pixie"
  },
  {
   "id": "medium",
   "kind": "len",
   "fields": [
    "length"
   ],
   "en": "collarbone|shoulder"
  },
  {
   "id": "long",
   "kind": "len",
   "fields": [
    "length"
   ],
   "en": "mid-back|waist|\\blong\\b"
  },
  {
   "id": "curly",
   "kind": "style",
   "fields": [
    "texture",
    "styling"
   ],
   "en": "curl|coily"
  },
  {
   "id": "wavy",
   "kind": "style",
   "fields": [
    "texture",
    "styling"
   ],
   "en": "wav"
  },
  {
   "id": "straight",
   "kind": "style",
   "fields": [
    "texture",
    "styling"
   ],
   "en": "straight|sleek"
  },
  {
   "id": "fine",
   "kind": "style",
   "fields": [
    "texture"
   ],
   "en": "\\bfine\\b"
  },
  {
   "id": "bun",
   "kind": "style",
   "fields": [
    "styling",
    "cut"
   ],
   "en": "\\bbun\\b|chignon"
  },
  {
   "id": "ponytail",
   "kind": "style",
   "fields": [
    "styling",
    "cut"
   ],
   "en": "ponytail"
  },
  {
   "id": "braid",
   "kind": "style",
   "fields": [
    "styling",
    "cut"
   ],
   "en": "braid|plait|cornrow"
  },
  {
   "id": "updo",
   "kind": "style",
   "fields": [
    "styling",
    "cut"
   ],
   "en": "updo|up-do"
  },
  {
   "id": "halfup",
   "kind": "style",
   "fields": [
    "styling",
    "cut"
   ],
   "en": "half up|half-up|half updo"
  },
  {
   "id": "lob",
   "kind": "cut",
   "fields": [
    "cut"
   ],
   "en": "\\blob\\b|long bob"
  },
  {
   "id": "dreads",
   "kind": "style",
   "fields": [
    "styling",
    "cut",
    "texture"
   ],
   "en": "dread|locs\\b"
  },
  {
   "id": "anystyle",
   "kind": "any",
   "fields": [
    "styling"
   ],
   "en": "\\w"
  },
  {
   "id": "anycut",
   "kind": "any",
   "fields": [
    "cut"
   ],
   "en": "\\w"
  },
  {
   "id": "anycolour",
   "kind": "any",
   "fields": [
    "colour"
   ],
   "en": "\\w"
  },
  {
   "id": "afrobraids",
   "kind": "style",
   "fields": [
    "styling",
    "cut"
   ],
   "en": "box braid|cornrow|knotless|fulani|micro braid|goddess braid|feed-in"
  },
  {
   "id": "evening",
   "kind": "style",
   "fields": [
    "styling",
    "standout"
   ],
   "en": "chignon|formal|elegant|evening|red carpet|glam"
  },
  {
   "id": "dark",
   "kind": "colour",
   "fields": [
    "colour"
   ],
   "en": "dark brown|brunette|\\bblack\\b|espresso|dark chocolate"
  },
  {
   "id": "auburn",
   "kind": "colour",
   "fields": [
    "colour"
   ],
   "en": "auburn|dark red|deep red|dark copper"
  }
 ],
 "nails": [
  {
   "id": "almond",
   "kind": "shape",
   "fields": [
    "shape_length"
   ],
   "en": "almond"
  },
  {
   "id": "square",
   "kind": "shape",
   "fields": [
    "shape_length"
   ],
   "en": "square|squoval"
  },
  {
   "id": "oval",
   "kind": "shape",
   "fields": [
    "shape_length"
   ],
   "en": "\\boval|round"
  },
  {
   "id": "stiletto",
   "kind": "shape",
   "fields": [
    "shape_length"
   ],
   "en": "stiletto|pointed"
  },
  {
   "id": "coffin",
   "kind": "shape",
   "fields": [
    "shape_length"
   ],
   "en": "coffin|ballerina"
  },
  {
   "id": "short",
   "kind": "len",
   "fields": [
    "shape_length"
   ],
   "en": "\\bshort"
  },
  {
   "id": "long",
   "kind": "len",
   "fields": [
    "shape_length"
   ],
   "en": "\\blong"
  },
  {
   "id": "matte",
   "kind": "finish",
   "fields": [
    "finish"
   ],
   "en": "matte"
  },
  {
   "id": "chrome",
   "kind": "finish",
   "fields": [
    "finish",
    "colors"
   ],
   "en": "chrome|metallic|mirror"
  },
  {
   "id": "glitter",
   "kind": "finish",
   "fields": [
    "finish",
    "colors",
    "decor"
   ],
   "en": "glitter|sparkl"
  },
  {
   "id": "cateye",
   "kind": "finish",
   "fields": [
    "finish"
   ],
   "en": "cat-eye|cat eye|magnetic"
  },
  {
   "id": "pearl",
   "kind": "finish",
   "fields": [
    "finish",
    "decor"
   ],
   "en": "pearl"
  },
  {
   "id": "french",
   "kind": "design",
   "fields": [
    "decor",
    "standout"
   ],
   "en": "french"
  },
  {
   "id": "ombre",
   "kind": "design",
   "fields": [
    "decor",
    "colors",
    "standout"
   ],
   "en": "ombr|gradient"
  },
  {
   "id": "milky",
   "kind": "design",
   "fields": [
    "colors",
    "finish"
   ],
   "en": "milk",
   "main": true,
   "maxparts": 3
  },
  {
   "id": "nude",
   "kind": "colour",
   "fields": [
    "colors"
   ],
   "en": "nude|sheer|natural|beige",
   "main": true,
   "only": "nude|sheer|natural|beige|pink|blush|peach|milk|white|cream|clear|ivory|neutral|taupe|rose",
   "no": "french|\\btips?\\b|3d|character|cartoon|tortoise|animal|leopard|checker",
   "maxparts": 3
  },
  {
   "id": "white",
   "kind": "colour",
   "fields": [
    "colors"
   ],
   "en": "white",
   "main": true,
   "maxparts": 3
  },
  {
   "id": "black",
   "kind": "colour",
   "fields": [
    "colors"
   ],
   "en": "black",
   "main": true,
   "maxparts": 3
  },
  {
   "id": "red",
   "kind": "colour",
   "fields": [
    "colors"
   ],
   "en": "\\bred\\b|crimson|cherry",
   "main": true,
   "maxparts": 3
  },
  {
   "id": "pink",
   "kind": "colour",
   "fields": [
    "colors"
   ],
   "en": "pink",
   "main": true,
   "maxparts": 3
  },
  {
   "id": "blue",
   "kind": "colour",
   "fields": [
    "colors"
   ],
   "en": "blue|navy",
   "main": true,
   "maxparts": 3
  },
  {
   "id": "green",
   "kind": "colour",
   "fields": [
    "colors"
   ],
   "en": "green|olive|sage|emerald",
   "main": true,
   "maxparts": 3
  },
  {
   "id": "yellow",
   "kind": "colour",
   "fields": [
    "colors"
   ],
   "en": "yellow",
   "main": true,
   "maxparts": 3
  },
  {
   "id": "purple",
   "kind": "colour",
   "fields": [
    "colors"
   ],
   "en": "purple|lavender|lilac|violet",
   "main": true,
   "maxparts": 3
  },
  {
   "id": "beige",
   "kind": "colour",
   "fields": [
    "colors"
   ],
   "en": "beige|tan\\b",
   "main": true,
   "maxparts": 3
  },
  {
   "id": "brown",
   "kind": "colour",
   "fields": [
    "colors"
   ],
   "en": "brown|chocolate|mocha",
   "main": true,
   "maxparts": 3
  },
  {
   "id": "orange",
   "kind": "colour",
   "fields": [
    "colors"
   ],
   "en": "orange|coral|peach",
   "main": true,
   "maxparts": 3
  },
  {
   "id": "gold",
   "kind": "colour",
   "fields": [
    "colors"
   ],
   "en": "gold",
   "main": true,
   "maxparts": 3
  },
  {
   "id": "silver",
   "kind": "colour",
   "fields": [
    "colors"
   ],
   "en": "silver",
   "main": true,
   "maxparts": 3
  },
  {
   "id": "burgundy",
   "kind": "colour",
   "fields": [
    "colors"
   ],
   "en": "burgundy|wine|maroon",
   "main": true,
   "maxparts": 3
  },
  {
   "id": "grey",
   "kind": "colour",
   "fields": [
    "colors"
   ],
   "en": "gr[ae]y",
   "main": true,
   "maxparts": 3
  },
  {
   "id": "pastel",
   "kind": "colour",
   "fields": [
    "colors"
   ],
   "en": "pastel",
   "main": true,
   "maxparts": 3
  },
  {
   "id": "neon",
   "kind": "colour",
   "fields": [
    "colors"
   ],
   "en": "neon",
   "main": true,
   "maxparts": 3
  },
  {
   "id": "flowers",
   "kind": "design",
   "fields": [
    "decor",
    "standout"
   ],
   "en": "flower|floral|daisy|daisies"
  },
  {
   "id": "hearts",
   "kind": "design",
   "fields": [
    "decor",
    "standout"
   ],
   "en": "heart"
  },
  {
   "id": "marble",
   "kind": "design",
   "fields": [
    "decor",
    "standout"
   ],
   "en": "marble"
  },
  {
   "id": "stones",
   "kind": "design",
   "fields": [
    "decor",
    "standout"
   ],
   "en": "rhinestone|gem|crystal|stone"
  },
  {
   "id": "dots",
   "kind": "design",
   "fields": [
    "decor",
    "standout"
   ],
   "en": "dot"
  },
  {
   "id": "animal",
   "kind": "design",
   "fields": [
    "decor",
    "standout"
   ],
   "en": "leopard|cheetah|animal|zebra|tortoise"
  },
  {
   "id": "lines",
   "kind": "design",
   "fields": [
    "decor",
    "standout"
   ],
   "en": "line|stripe|swirl|abstract"
  },
  {
   "id": "stars",
   "kind": "design",
   "fields": [
    "decor",
    "standout"
   ],
   "en": "star"
  },
  {
   "id": "butterfly",
   "kind": "design",
   "fields": [
    "decor",
    "standout"
   ],
   "en": "butterfl"
  },
  {
   "id": "3d",
   "kind": "design",
   "fields": [
    "decor",
    "standout"
   ],
   "en": "3d"
  },
  {
   "id": "foil",
   "kind": "design",
   "fields": [
    "decor",
    "finish"
   ],
   "en": "foil"
  },
  {
   "id": "aura",
   "kind": "design",
   "fields": [
    "decor",
    "standout"
   ],
   "en": "aura"
  },
  {
   "id": "checker",
   "kind": "design",
   "fields": [
    "decor"
   ],
   "en": "checker"
  },
  {
   "id": "anynails",
   "kind": "any",
   "fields": [
    "shape_length",
    "colors",
    "finish"
   ],
   "en": "\\w"
  },
  {
   "id": "solid",
   "kind": "design",
   "fields": [
    "decor",
    "standout"
   ],
   "en": "\\bsolid\\b|plain|single[- ]colou?r|monochrome|no decor"
  },
  {
   "id": "clear",
   "kind": "finish",
   "fields": [
    "finish",
    "colors"
   ],
   "en": "\\bclear\\b|transparent|glass"
  },
  {
   "id": "turquoise",
   "kind": "colour",
   "fields": [
    "colors"
   ],
   "en": "turquoise|teal|aqua",
   "main": true,
   "maxparts": 3
  },
  {
   "id": "nailart",
   "kind": "design",
   "fields": [
    "decor",
    "standout"
   ],
   "en": "hand[- ]painted|illustration|drawn|drawing"
  }
 ],
 "outfits": [
  {
   "id": "jeans",
   "kind": "item",
   "fields": [
    "hero_piece",
    "layers",
    "silhouette"
   ],
   "en": "jeans|denim pants"
  },
  {
   "id": "widejeans",
   "kind": "item",
   "fields": [
    "hero_piece",
    "layers",
    "silhouette"
   ],
   "en": "(wide|baggy|palazzo|loose|relaxed)[\\w\\- ]* jeans"
  },
  {
   "id": "wide",
   "kind": "fit",
   "fields": [
    "hero_piece",
    "layers",
    "silhouette"
   ],
   "en": "wide|baggy|palazzo|flare"
  },
  {
   "id": "skirt",
   "kind": "item",
   "fields": [
    "hero_piece",
    "layers",
    "silhouette"
   ],
   "en": "skirt"
  },
  {
   "id": "midi",
   "kind": "len",
   "fields": [
    "hero_piece",
    "layers",
    "silhouette"
   ],
   "en": "midi"
  },
  {
   "id": "maxi",
   "kind": "len",
   "fields": [
    "hero_piece",
    "layers",
    "silhouette"
   ],
   "en": "maxi"
  },
  {
   "id": "mini",
   "kind": "len",
   "fields": [
    "hero_piece",
    "layers",
    "silhouette"
   ],
   "en": "mini"
  },
  {
   "id": "dress",
   "kind": "item",
   "fields": [
    "hero_piece",
    "layers",
    "silhouette"
   ],
   "en": "dress"
  },
  {
   "id": "blazer",
   "kind": "item",
   "fields": [
    "hero_piece",
    "layers",
    "silhouette"
   ],
   "en": "blazer"
  },
  {
   "id": "trench",
   "kind": "item",
   "fields": [
    "hero_piece",
    "layers",
    "silhouette"
   ],
   "en": "trench"
  },
  {
   "id": "coat",
   "kind": "item",
   "fields": [
    "hero_piece",
    "layers",
    "silhouette"
   ],
   "en": "\\bcoat\\b"
  },
  {
   "id": "leatherjacket",
   "kind": "item",
   "fields": [
    "hero_piece",
    "layers",
    "silhouette"
   ],
   "en": "leather[\\w\\- ]* jacket"
  },
  {
   "id": "denimjacket",
   "kind": "item",
   "fields": [
    "hero_piece",
    "layers",
    "silhouette"
   ],
   "en": "denim[\\w\\- ]* jacket|jean jacket"
  },
  {
   "id": "jacket",
   "kind": "item",
   "fields": [
    "hero_piece",
    "layers",
    "silhouette"
   ],
   "en": "jacket"
  },
  {
   "id": "trousers",
   "kind": "item",
   "fields": [
    "hero_piece",
    "layers",
    "silhouette"
   ],
   "en": "trousers|pants"
  },
  {
   "id": "leggings",
   "kind": "item",
   "fields": [
    "hero_piece",
    "layers",
    "silhouette"
   ],
   "en": "legging"
  },
  {
   "id": "shirt",
   "kind": "item",
   "fields": [
    "hero_piece",
    "layers",
    "silhouette"
   ],
   "en": "shirt(?!\\s*dress)"
  },
  {
   "id": "tshirt",
   "kind": "item",
   "fields": [
    "hero_piece",
    "layers",
    "silhouette"
   ],
   "en": "t-shirt|tee\\b"
  },
  {
   "id": "sweater",
   "kind": "item",
   "fields": [
    "hero_piece",
    "layers",
    "silhouette"
   ],
   "en": "sweater|jumper|knit"
  },
  {
   "id": "hoodie",
   "kind": "item",
   "fields": [
    "hero_piece",
    "layers",
    "silhouette"
   ],
   "en": "hoodie|sweatshirt"
  },
  {
   "id": "shorts",
   "kind": "item",
   "fields": [
    "hero_piece",
    "layers",
    "silhouette"
   ],
   "en": "shorts"
  },
  {
   "id": "jumpsuit",
   "kind": "item",
   "fields": [
    "hero_piece",
    "layers",
    "silhouette"
   ],
   "en": "jumpsuit|overalls|romper"
  },
  {
   "id": "vest",
   "kind": "item",
   "fields": [
    "hero_piece",
    "layers",
    "silhouette"
   ],
   "en": "\\bvest\\b|waistcoat"
  },
  {
   "id": "cardigan",
   "kind": "item",
   "fields": [
    "hero_piece",
    "layers",
    "silhouette"
   ],
   "en": "cardigan"
  },
  {
   "id": "corset",
   "kind": "item",
   "fields": [
    "hero_piece",
    "layers",
    "silhouette"
   ],
   "en": "corset"
  },
  {
   "id": "sneakers",
   "kind": "shoes",
   "fields": [
    "shoes",
    "hero_piece"
   ],
   "en": "sneaker|trainer"
  },
  {
   "id": "boots",
   "kind": "shoes",
   "fields": [
    "shoes",
    "hero_piece"
   ],
   "en": "boots"
  },
  {
   "id": "cowboyboots",
   "kind": "shoes",
   "fields": [
    "shoes",
    "hero_piece"
   ],
   "en": "cowboy"
  },
  {
   "id": "heels",
   "kind": "shoes",
   "fields": [
    "shoes",
    "hero_piece"
   ],
   "en": "heel|pumps"
  },
  {
   "id": "loafers",
   "kind": "shoes",
   "fields": [
    "shoes",
    "hero_piece"
   ],
   "en": "loafer"
  },
  {
   "id": "sandals",
   "kind": "shoes",
   "fields": [
    "shoes",
    "hero_piece"
   ],
   "en": "sandal"
  },
  {
   "id": "ballet",
   "kind": "shoes",
   "fields": [
    "shoes",
    "hero_piece"
   ],
   "en": "ballet"
  },
  {
   "id": "white",
   "kind": "colour",
   "fields": [
    "palette"
   ],
   "en": "white|cream|off-white"
  },
  {
   "id": "black",
   "kind": "colour",
   "fields": [
    "palette"
   ],
   "en": "black"
  },
  {
   "id": "brown",
   "kind": "colour",
   "fields": [
    "palette"
   ],
   "en": "brown|tan\\b|camel"
  },
  {
   "id": "beige",
   "kind": "colour",
   "fields": [
    "palette"
   ],
   "en": "beige|nude|cream"
  },
  {
   "id": "red",
   "kind": "colour",
   "fields": [
    "palette"
   ],
   "en": "\\bred\\b"
  },
  {
   "id": "pink",
   "kind": "colour",
   "fields": [
    "palette"
   ],
   "en": "pink"
  },
  {
   "id": "blue",
   "kind": "colour",
   "fields": [
    "palette"
   ],
   "en": "blue|navy"
  },
  {
   "id": "green",
   "kind": "colour",
   "fields": [
    "palette"
   ],
   "en": "green|olive|khaki"
  },
  {
   "id": "grey",
   "kind": "colour",
   "fields": [
    "palette"
   ],
   "en": "gr[ae]y"
  },
  {
   "id": "burgundy",
   "kind": "colour",
   "fields": [
    "palette"
   ],
   "en": "burgundy|wine|maroon"
  },
  {
   "id": "leopard",
   "kind": "print",
   "fields": [
    "palette",
    "hero_piece",
    "layers",
    "silhouette"
   ],
   "en": "leopard|animal print"
  },
  {
   "id": "floral",
   "kind": "print",
   "fields": [
    "palette",
    "hero_piece",
    "layers",
    "silhouette"
   ],
   "en": "floral"
  },
  {
   "id": "polka",
   "kind": "print",
   "fields": [
    "palette",
    "hero_piece",
    "layers",
    "silhouette"
   ],
   "en": "polka"
  },
  {
   "id": "striped",
   "kind": "print",
   "fields": [
    "palette",
    "hero_piece",
    "layers",
    "silhouette"
   ],
   "en": "strip"
  },
  {
   "id": "plaid",
   "kind": "print",
   "fields": [
    "palette",
    "hero_piece",
    "layers",
    "silhouette"
   ],
   "en": "plaid|check|tartan"
  },
  {
   "id": "leather",
   "kind": "fabric",
   "fields": [
    "fabrics",
    "hero_piece",
    "layers"
   ],
   "en": "leather"
  },
  {
   "id": "denim",
   "kind": "fabric",
   "fields": [
    "fabrics",
    "hero_piece",
    "layers"
   ],
   "en": "denim"
  },
  {
   "id": "linen",
   "kind": "fabric",
   "fields": [
    "fabrics",
    "hero_piece",
    "layers"
   ],
   "en": "linen"
  },
  {
   "id": "satin",
   "kind": "fabric",
   "fields": [
    "fabrics",
    "hero_piece",
    "layers"
   ],
   "en": "satin|silk"
  },
  {
   "id": "knit",
   "kind": "fabric",
   "fields": [
    "fabrics",
    "hero_piece",
    "layers"
   ],
   "en": "knit"
  },
  {
   "id": "office",
   "kind": "occasion",
   "fields": [
    "occasion"
   ],
   "en": "work|office|business"
  },
  {
   "id": "evening",
   "kind": "occasion",
   "fields": [
    "occasion"
   ],
   "en": "evening|party|night out|cocktail|formal"
  },
  {
   "id": "casual",
   "kind": "occasion",
   "fields": [
    "occasion"
   ],
   "en": "casual|everyday|street"
  },
  {
   "id": "sporty",
   "kind": "occasion",
   "fields": [
    "occasion"
   ],
   "en": "sport|athleisure|gym"
  },
  {
   "id": "bomber",
   "kind": "item",
   "fields": [
    "hero_piece",
    "layers",
    "silhouette"
   ],
   "en": "bomber"
  },
  {
   "id": "blouse",
   "kind": "item",
   "fields": [
    "hero_piece",
    "layers",
    "silhouette"
   ],
   "en": "blouse"
  },
  {
   "id": "turtleneck",
   "kind": "item",
   "fields": [
    "hero_piece",
    "layers",
    "silhouette"
   ],
   "en": "turtleneck|roll[- ]neck|mock[- ]neck"
  },
  {
   "id": "croptop",
   "kind": "item",
   "fields": [
    "hero_piece",
    "layers",
    "silhouette"
   ],
   "en": "crop(ped)? (top|tee|tank)"
  },
  {
   "id": "bandeau",
   "kind": "item",
   "fields": [
    "hero_piece",
    "layers",
    "silhouette"
   ],
   "en": "bandeau|tube top"
  },
  {
   "id": "tank",
   "kind": "item",
   "fields": [
    "hero_piece",
    "layers",
    "silhouette"
   ],
   "en": "tank top|camisole|\\bcami\\b"
  },
  {
   "id": "top",
   "kind": "item",
   "fields": [
    "hero_piece",
    "layers",
    "silhouette"
   ],
   "en": "\\btop\\b"
  },
  {
   "id": "bodysuit",
   "kind": "item",
   "fields": [
    "hero_piece",
    "layers",
    "silhouette"
   ],
   "en": "bodysuit"
  },
  {
   "id": "puffer",
   "kind": "item",
   "fields": [
    "hero_piece",
    "layers",
    "silhouette"
   ],
   "en": "puffer|down jacket|quilted jacket"
  },
  {
   "id": "furcoat",
   "kind": "item",
   "fields": [
    "hero_piece",
    "layers",
    "silhouette"
   ],
   "en": "fur[\\w\\- ]* coat|faux[- ]fur|shearling|teddy coat"
  },
  {
   "id": "joggers",
   "kind": "item",
   "fields": [
    "hero_piece",
    "layers",
    "silhouette"
   ],
   "en": "jogger|sweatpants|track pants"
  },
  {
   "id": "suit",
   "kind": "item",
   "fields": [
    "hero_piece",
    "layers",
    "silhouette"
   ],
   "en": "\\bsuit\\b|pantsuit|co-ord|matching set"
  },
  {
   "id": "culottes",
   "kind": "item",
   "fields": [
    "hero_piece",
    "layers",
    "silhouette"
   ],
   "en": "culotte"
  },
  {
   "id": "shirtdress",
   "kind": "item",
   "fields": [
    "hero_piece",
    "layers",
    "silhouette"
   ],
   "en": "shirt\\s*dress"
  },
  {
   "id": "slipdress",
   "kind": "item",
   "fields": [
    "hero_piece",
    "layers",
    "silhouette"
   ],
   "en": "slip dress"
  },
  {
   "id": "sundress",
   "kind": "item",
   "fields": [
    "hero_piece",
    "layers",
    "silhouette"
   ],
   "en": "sundress"
  },
  {
   "id": "swim",
   "kind": "item",
   "fields": [
    "hero_piece",
    "layers",
    "silhouette"
   ],
   "en": "swimsuit|bikini|swimwear"
  },
  {
   "id": "capri",
   "kind": "item",
   "fields": [
    "hero_piece",
    "layers",
    "silhouette"
   ],
   "en": "capri|bermuda"
  },
  {
   "id": "poncho",
   "kind": "item",
   "fields": [
    "hero_piece",
    "layers",
    "silhouette"
   ],
   "en": "poncho"
  },
  {
   "id": "longsleeve",
   "kind": "item",
   "fields": [
    "hero_piece",
    "layers",
    "silhouette"
   ],
   "en": "long[- ]sleeve"
  },
  {
   "id": "cargo",
   "kind": "fit",
   "fields": [
    "hero_piece",
    "layers",
    "silhouette"
   ],
   "en": "cargo"
  },
  {
   "id": "baggy",
   "kind": "fit",
   "fields": [
    "hero_piece",
    "layers",
    "silhouette"
   ],
   "en": "baggy"
  },
  {
   "id": "flare",
   "kind": "fit",
   "fields": [
    "hero_piece",
    "layers",
    "silhouette"
   ],
   "en": "flare|bootcut|boot-cut|bell[- ]bottom"
  },
  {
   "id": "straight",
   "kind": "fit",
   "fields": [
    "hero_piece",
    "layers",
    "silhouette"
   ],
   "en": "straight"
  },
  {
   "id": "skinny",
   "kind": "fit",
   "fields": [
    "hero_piece",
    "layers",
    "silhouette"
   ],
   "en": "skinny"
  },
  {
   "id": "palazzo",
   "kind": "fit",
   "fields": [
    "hero_piece",
    "layers",
    "silhouette"
   ],
   "en": "palazzo"
  },
  {
   "id": "pleated",
   "kind": "fit",
   "fields": [
    "hero_piece",
    "layers",
    "silhouette"
   ],
   "en": "pleat"
  },
  {
   "id": "pencil",
   "kind": "fit",
   "fields": [
    "hero_piece",
    "layers",
    "silhouette"
   ],
   "en": "pencil"
  },
  {
   "id": "lace",
   "kind": "fabric",
   "fields": [
    "fabrics",
    "hero_piece",
    "layers"
   ],
   "en": "\\blace\\b"
  },
  {
   "id": "velvet",
   "kind": "fabric",
   "fields": [
    "fabrics",
    "hero_piece",
    "layers"
   ],
   "en": "velvet"
  },
  {
   "id": "tweed",
   "kind": "fabric",
   "fields": [
    "fabrics",
    "hero_piece",
    "layers"
   ],
   "en": "tweed"
  },
  {
   "id": "sequin",
   "kind": "fabric",
   "fields": [
    "fabrics",
    "hero_piece",
    "layers"
   ],
   "en": "sequin"
  },
  {
   "id": "mules",
   "kind": "shoes",
   "fields": [
    "shoes",
    "hero_piece"
   ],
   "en": "\\bmules?\\b"
  },
  {
   "id": "clogs",
   "kind": "shoes",
   "fields": [
    "shoes",
    "hero_piece"
   ],
   "en": "\\bclogs?\\b"
  },
  {
   "id": "slides",
   "kind": "shoes",
   "fields": [
    "shoes",
    "hero_piece"
   ],
   "en": "\\bslides?\\b|flip[- ]flop"
  },
  {
   "id": "maryjane",
   "kind": "shoes",
   "fields": [
    "shoes",
    "hero_piece"
   ],
   "en": "mary[- ]jane"
  },
  {
   "id": "kneeboots",
   "kind": "shoes",
   "fields": [
    "shoes",
    "hero_piece"
   ],
   "en": "knee[- ]high|over[- ]the[- ]knee|thigh[- ]high"
  },
  {
   "id": "platform",
   "kind": "fit",
   "fields": [
    "shoes",
    "hero_piece"
   ],
   "en": "platform"
  },
  {
   "id": "scarf",
   "kind": "item",
   "fields": [
    "accessories",
    "layers"
   ],
   "en": "scarf"
  },
  {
   "id": "beret",
   "kind": "item",
   "fields": [
    "accessories"
   ],
   "en": "beret"
  },
  {
   "id": "cap",
   "kind": "item",
   "fields": [
    "accessories"
   ],
   "en": "baseball cap|\\bcap\\b"
  },
  {
   "id": "beanie",
   "kind": "item",
   "fields": [
    "accessories"
   ],
   "en": "beanie"
  },
  {
   "id": "buckethat",
   "kind": "item",
   "fields": [
    "accessories"
   ],
   "en": "bucket hat"
  },
  {
   "id": "tights",
   "kind": "item",
   "fields": [
    "accessories",
    "layers",
    "hero_piece",
    "shoes"
   ],
   "en": "tights|pantyhose|stockings"
  },
  {
   "id": "yellow",
   "kind": "colour",
   "fields": [
    "palette"
   ],
   "en": "yellow|mustard"
  },
  {
   "id": "purple",
   "kind": "colour",
   "fields": [
    "palette"
   ],
   "en": "purple|lilac|lavender|violet"
  },
  {
   "id": "suede",
   "kind": "fabric",
   "fields": [
    "fabrics",
    "hero_piece",
    "layers"
   ],
   "en": "suede"
  },
  {
   "id": "corduroy",
   "kind": "fabric",
   "fields": [
    "fabrics",
    "hero_piece",
    "layers"
   ],
   "en": "corduroy"
  },
  {
   "id": "chiffon",
   "kind": "fabric",
   "fields": [
    "fabrics",
    "hero_piece",
    "layers"
   ],
   "en": "chiffon"
  },
  {
   "id": "wool",
   "kind": "fabric",
   "fields": [
    "fabrics",
    "hero_piece",
    "layers"
   ],
   "en": "\\bwool"
  },
  {
   "id": "ruffle",
   "kind": "fit",
   "fields": [
    "hero_piece",
    "layers",
    "silhouette"
   ],
   "en": "ruffle|frill"
  },
  {
   "id": "oversized",
   "kind": "fit",
   "fields": [
    "hero_piece",
    "layers",
    "silhouette"
   ],
   "en": "oversized|oversize"
  },
  {
   "id": "offshoulder",
   "kind": "fit",
   "fields": [
    "hero_piece",
    "layers",
    "silhouette"
   ],
   "en": "off[- ](the[- ])?shoulder"
  },
  {
   "id": "backless",
   "kind": "fit",
   "fields": [
    "hero_piece",
    "layers",
    "silhouette"
   ],
   "en": "backless|open[- ]back"
  },
  {
   "id": "slit",
   "kind": "fit",
   "fields": [
    "hero_piece",
    "layers",
    "silhouette"
   ],
   "en": "\\bslit\\b"
  },
  {
   "id": "ripped",
   "kind": "fit",
   "fields": [
    "hero_piece",
    "layers",
    "silhouette"
   ],
   "en": "ripped|distressed"
  },
  {
   "id": "graphic",
   "kind": "print",
   "fields": [
    "hero_piece",
    "layers",
    "silhouette"
   ],
   "en": "graphic|printed|band tee|logo"
  },
  {
   "id": "cape",
   "kind": "item",
   "fields": [
    "hero_piece",
    "layers",
    "silhouette"
   ],
   "en": "\\bcape\\b"
  },
  {
   "id": "cowboyhat",
   "kind": "item",
   "fields": [
    "accessories"
   ],
   "en": "cowboy hat|western hat"
  },
  {
   "id": "goth",
   "kind": "occasion",
   "fields": [
    "occasion",
    "standout",
    "silhouette"
   ],
   "en": "goth"
  },
  {
   "id": "streetstyle",
   "kind": "occasion",
   "fields": [
    "occasion",
    "standout",
    "silhouette"
   ],
   "en": "street ?style|streetwear"
  },
  {
   "id": "cocktail",
   "kind": "occasion",
   "fields": [
    "occasion",
    "hero_piece"
   ],
   "en": "cocktail"
  }
 ]
};
