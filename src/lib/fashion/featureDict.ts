/**
 * Fashion генератор: словарь признаков фото для тем «по разбору фото» (FashionFeatureTopic).
 * Файл собран скриптом keyword-data/features/gen_ts.py из словаря features.py — руками не править:
 * тем же словарём считаются темы и их объёмы (match.py), иначе подбор фото разойдётся с подсчётом.
 * Признак: id, поля разбора фото (ArtPhoto.facts) и выражение по английскому тексту поля.
 */
export type FeatureDef = { id: string; fields: string[]; en: string };
export const FEATURE_DICT: Record<"hair" | "nails" | "outfits", FeatureDef[]> = {
 "hair": [
  {
   "id": "blond",
   "fields": [
    "colour"
   ],
   "en": "blond"
  },
  {
   "id": "caramel",
   "fields": [
    "colour"
   ],
   "en": "caramel"
  },
  {
   "id": "honey",
   "fields": [
    "colour"
   ],
   "en": "honey"
  },
  {
   "id": "platinum",
   "fields": [
    "colour"
   ],
   "en": "platinum|icy blond"
  },
  {
   "id": "ash",
   "fields": [
    "colour"
   ],
   "en": "\\bash\\b|\\bashy\\b"
  },
  {
   "id": "strawberry",
   "fields": [
    "colour"
   ],
   "en": "strawberry"
  },
  {
   "id": "chocolate",
   "fields": [
    "colour"
   ],
   "en": "chocolate"
  },
  {
   "id": "copper",
   "fields": [
    "colour"
   ],
   "en": "copper"
  },
  {
   "id": "red",
   "fields": [
    "colour"
   ],
   "en": "\\bred\\b|ginger|auburn"
  },
  {
   "id": "brown",
   "fields": [
    "colour"
   ],
   "en": "brown|brunette|chestnut"
  },
  {
   "id": "black",
   "fields": [
    "colour"
   ],
   "en": "\\bblack\\b|jet black"
  },
  {
   "id": "grey",
   "fields": [
    "colour"
   ],
   "en": "gr[ae]y|silver"
  },
  {
   "id": "pink",
   "fields": [
    "colour"
   ],
   "en": "pink|rose gold"
  },
  {
   "id": "burgundy",
   "fields": [
    "colour"
   ],
   "en": "burgundy|wine|cherry|mahogany"
  },
  {
   "id": "purple",
   "fields": [
    "colour"
   ],
   "en": "purple|violet|lavender|lilac"
  },
  {
   "id": "blue",
   "fields": [
    "colour"
   ],
   "en": "\\bblue\\b"
  },
  {
   "id": "beige",
   "fields": [
    "colour"
   ],
   "en": "beige|sandy|champagne"
  },
  {
   "id": "golden",
   "fields": [
    "colour"
   ],
   "en": "golden|gold\\b"
  },
  {
   "id": "mocha",
   "fields": [
    "colour"
   ],
   "en": "mocha|coffee|espresso"
  },
  {
   "id": "highlights",
   "fields": [
    "colour"
   ],
   "en": "highlight|babylight|streak"
  },
  {
   "id": "balayage",
   "fields": [
    "colour"
   ],
   "en": "balayage"
  },
  {
   "id": "ombre",
   "fields": [
    "colour"
   ],
   "en": "ombr"
  },
  {
   "id": "roots",
   "fields": [
    "colour"
   ],
   "en": "dark(er)? roots|shadow root|root smudge"
  },
  {
   "id": "bob",
   "fields": [
    "cut"
   ],
   "en": "\\bbob\\b|\\blob\\b"
  },
  {
   "id": "pixie",
   "fields": [
    "cut"
   ],
   "en": "pixie"
  },
  {
   "id": "shag",
   "fields": [
    "cut"
   ],
   "en": "shag|wolf cut"
  },
  {
   "id": "layers",
   "fields": [
    "cut"
   ],
   "en": "layer"
  },
  {
   "id": "mullet",
   "fields": [
    "cut"
   ],
   "en": "mullet"
  },
  {
   "id": "bangs",
   "fields": [
    "bangs"
   ],
   "en": "^(?!no bangs).*(bangs|fringe)"
  },
  {
   "id": "curtain",
   "fields": [
    "bangs"
   ],
   "en": "curtain"
  },
  {
   "id": "short",
   "fields": [
    "length",
    "cut"
   ],
   "en": "\\bear\\b|chin|nape|\\bshort\\b|pixie"
  },
  {
   "id": "medium",
   "fields": [
    "length"
   ],
   "en": "collarbone|shoulder"
  },
  {
   "id": "long",
   "fields": [
    "length"
   ],
   "en": "mid-back|waist|\\blong\\b"
  },
  {
   "id": "curly",
   "fields": [
    "texture",
    "styling"
   ],
   "en": "curl|coily"
  },
  {
   "id": "wavy",
   "fields": [
    "texture",
    "styling"
   ],
   "en": "wav"
  },
  {
   "id": "straight",
   "fields": [
    "texture",
    "styling"
   ],
   "en": "straight|sleek"
  },
  {
   "id": "fine",
   "fields": [
    "texture"
   ],
   "en": "\\bfine\\b"
  },
  {
   "id": "bun",
   "fields": [
    "styling",
    "cut"
   ],
   "en": "\\bbun\\b|chignon"
  },
  {
   "id": "ponytail",
   "fields": [
    "styling",
    "cut"
   ],
   "en": "ponytail"
  },
  {
   "id": "braid",
   "fields": [
    "styling",
    "cut"
   ],
   "en": "braid|plait|cornrow"
  },
  {
   "id": "updo",
   "fields": [
    "styling",
    "cut"
   ],
   "en": "updo|up-do"
  },
  {
   "id": "halfup",
   "fields": [
    "styling",
    "cut"
   ],
   "en": "half up|half-up|half updo"
  }
 ],
 "nails": [
  {
   "id": "almond",
   "fields": [
    "shape_length"
   ],
   "en": "almond"
  },
  {
   "id": "square",
   "fields": [
    "shape_length"
   ],
   "en": "square|squoval"
  },
  {
   "id": "oval",
   "fields": [
    "shape_length"
   ],
   "en": "\\boval|round"
  },
  {
   "id": "stiletto",
   "fields": [
    "shape_length"
   ],
   "en": "stiletto|pointed"
  },
  {
   "id": "coffin",
   "fields": [
    "shape_length"
   ],
   "en": "coffin|ballerina"
  },
  {
   "id": "short",
   "fields": [
    "shape_length"
   ],
   "en": "\\bshort"
  },
  {
   "id": "long",
   "fields": [
    "shape_length"
   ],
   "en": "\\blong"
  },
  {
   "id": "matte",
   "fields": [
    "finish"
   ],
   "en": "matte"
  },
  {
   "id": "chrome",
   "fields": [
    "finish",
    "colors"
   ],
   "en": "chrome|metallic|mirror"
  },
  {
   "id": "glitter",
   "fields": [
    "finish",
    "colors",
    "decor"
   ],
   "en": "glitter|sparkl"
  },
  {
   "id": "cateye",
   "fields": [
    "finish"
   ],
   "en": "cat-eye|cat eye|magnetic"
  },
  {
   "id": "pearl",
   "fields": [
    "finish",
    "decor"
   ],
   "en": "pearl"
  },
  {
   "id": "french",
   "fields": [
    "decor",
    "colors",
    "standout"
   ],
   "en": "french|tips\\b"
  },
  {
   "id": "ombre",
   "fields": [
    "decor",
    "colors",
    "standout"
   ],
   "en": "ombr|gradient"
  },
  {
   "id": "milky",
   "fields": [
    "colors",
    "finish"
   ],
   "en": "milk"
  },
  {
   "id": "nude",
   "fields": [
    "colors"
   ],
   "en": "nude|sheer|natural"
  },
  {
   "id": "white",
   "fields": [
    "colors"
   ],
   "en": "white"
  },
  {
   "id": "black",
   "fields": [
    "colors"
   ],
   "en": "black"
  },
  {
   "id": "red",
   "fields": [
    "colors"
   ],
   "en": "\\bred\\b|crimson|cherry"
  },
  {
   "id": "pink",
   "fields": [
    "colors"
   ],
   "en": "pink"
  },
  {
   "id": "blue",
   "fields": [
    "colors"
   ],
   "en": "blue|navy"
  },
  {
   "id": "green",
   "fields": [
    "colors"
   ],
   "en": "green|olive|sage|emerald"
  },
  {
   "id": "yellow",
   "fields": [
    "colors"
   ],
   "en": "yellow"
  },
  {
   "id": "purple",
   "fields": [
    "colors"
   ],
   "en": "purple|lavender|lilac|violet"
  },
  {
   "id": "beige",
   "fields": [
    "colors"
   ],
   "en": "beige|tan\\b"
  },
  {
   "id": "brown",
   "fields": [
    "colors"
   ],
   "en": "brown|chocolate|mocha"
  },
  {
   "id": "orange",
   "fields": [
    "colors"
   ],
   "en": "orange|coral|peach"
  },
  {
   "id": "gold",
   "fields": [
    "colors"
   ],
   "en": "gold"
  },
  {
   "id": "silver",
   "fields": [
    "colors"
   ],
   "en": "silver"
  },
  {
   "id": "burgundy",
   "fields": [
    "colors"
   ],
   "en": "burgundy|wine|maroon"
  },
  {
   "id": "grey",
   "fields": [
    "colors"
   ],
   "en": "gr[ae]y"
  },
  {
   "id": "pastel",
   "fields": [
    "colors"
   ],
   "en": "pastel"
  },
  {
   "id": "neon",
   "fields": [
    "colors"
   ],
   "en": "neon"
  },
  {
   "id": "flowers",
   "fields": [
    "decor",
    "standout"
   ],
   "en": "flower|floral|daisy|daisies"
  },
  {
   "id": "hearts",
   "fields": [
    "decor",
    "standout"
   ],
   "en": "heart"
  },
  {
   "id": "marble",
   "fields": [
    "decor",
    "standout"
   ],
   "en": "marble"
  },
  {
   "id": "stones",
   "fields": [
    "decor",
    "standout"
   ],
   "en": "rhinestone|gem|crystal|stone"
  },
  {
   "id": "dots",
   "fields": [
    "decor",
    "standout"
   ],
   "en": "dot"
  },
  {
   "id": "animal",
   "fields": [
    "decor",
    "standout"
   ],
   "en": "leopard|cheetah|animal|zebra|tortoise"
  },
  {
   "id": "lines",
   "fields": [
    "decor",
    "standout"
   ],
   "en": "line|stripe|swirl|abstract"
  },
  {
   "id": "stars",
   "fields": [
    "decor",
    "standout"
   ],
   "en": "star"
  },
  {
   "id": "butterfly",
   "fields": [
    "decor",
    "standout"
   ],
   "en": "butterfl"
  }
 ],
 "outfits": [
  {
   "id": "jeans",
   "fields": [
    "hero_piece",
    "layers",
    "silhouette"
   ],
   "en": "jeans|denim pants"
  },
  {
   "id": "widejeans",
   "fields": [
    "hero_piece",
    "layers",
    "silhouette"
   ],
   "en": "wide[- ]leg jeans|baggy jeans"
  },
  {
   "id": "skirt",
   "fields": [
    "hero_piece",
    "layers",
    "silhouette"
   ],
   "en": "skirt"
  },
  {
   "id": "midi",
   "fields": [
    "hero_piece",
    "layers",
    "silhouette"
   ],
   "en": "midi"
  },
  {
   "id": "maxi",
   "fields": [
    "hero_piece",
    "layers",
    "silhouette"
   ],
   "en": "maxi"
  },
  {
   "id": "mini",
   "fields": [
    "hero_piece",
    "layers",
    "silhouette"
   ],
   "en": "mini"
  },
  {
   "id": "dress",
   "fields": [
    "hero_piece",
    "layers",
    "silhouette"
   ],
   "en": "dress"
  },
  {
   "id": "blazer",
   "fields": [
    "hero_piece",
    "layers",
    "silhouette"
   ],
   "en": "blazer"
  },
  {
   "id": "trench",
   "fields": [
    "hero_piece",
    "layers",
    "silhouette"
   ],
   "en": "trench"
  },
  {
   "id": "coat",
   "fields": [
    "hero_piece",
    "layers",
    "silhouette"
   ],
   "en": "\\bcoat\\b"
  },
  {
   "id": "leatherjacket",
   "fields": [
    "hero_piece",
    "layers",
    "silhouette"
   ],
   "en": "leather (moto |biker )?jacket"
  },
  {
   "id": "denimjacket",
   "fields": [
    "hero_piece",
    "layers",
    "silhouette"
   ],
   "en": "denim jacket"
  },
  {
   "id": "jacket",
   "fields": [
    "hero_piece",
    "layers",
    "silhouette"
   ],
   "en": "jacket"
  },
  {
   "id": "trousers",
   "fields": [
    "hero_piece",
    "layers",
    "silhouette"
   ],
   "en": "trousers|pants"
  },
  {
   "id": "leggings",
   "fields": [
    "hero_piece",
    "layers",
    "silhouette"
   ],
   "en": "legging"
  },
  {
   "id": "shirt",
   "fields": [
    "hero_piece",
    "layers",
    "silhouette"
   ],
   "en": "shirt(?!\\s*dress)"
  },
  {
   "id": "tshirt",
   "fields": [
    "hero_piece",
    "layers",
    "silhouette"
   ],
   "en": "t-shirt|tee\\b"
  },
  {
   "id": "sweater",
   "fields": [
    "hero_piece",
    "layers",
    "silhouette"
   ],
   "en": "sweater|jumper|knit"
  },
  {
   "id": "hoodie",
   "fields": [
    "hero_piece",
    "layers",
    "silhouette"
   ],
   "en": "hoodie|sweatshirt"
  },
  {
   "id": "shorts",
   "fields": [
    "hero_piece",
    "layers",
    "silhouette"
   ],
   "en": "shorts"
  },
  {
   "id": "jumpsuit",
   "fields": [
    "hero_piece",
    "layers",
    "silhouette"
   ],
   "en": "jumpsuit|overalls|romper"
  },
  {
   "id": "vest",
   "fields": [
    "hero_piece",
    "layers",
    "silhouette"
   ],
   "en": "\\bvest\\b|waistcoat"
  },
  {
   "id": "cardigan",
   "fields": [
    "hero_piece",
    "layers",
    "silhouette"
   ],
   "en": "cardigan"
  },
  {
   "id": "corset",
   "fields": [
    "hero_piece",
    "layers",
    "silhouette"
   ],
   "en": "corset"
  },
  {
   "id": "sneakers",
   "fields": [
    "shoes",
    "hero_piece"
   ],
   "en": "sneaker|trainer"
  },
  {
   "id": "boots",
   "fields": [
    "shoes",
    "hero_piece"
   ],
   "en": "boots"
  },
  {
   "id": "cowboyboots",
   "fields": [
    "shoes",
    "hero_piece"
   ],
   "en": "cowboy"
  },
  {
   "id": "heels",
   "fields": [
    "shoes",
    "hero_piece"
   ],
   "en": "heel|pumps"
  },
  {
   "id": "loafers",
   "fields": [
    "shoes",
    "hero_piece"
   ],
   "en": "loafer"
  },
  {
   "id": "sandals",
   "fields": [
    "shoes",
    "hero_piece"
   ],
   "en": "sandal"
  },
  {
   "id": "ballet",
   "fields": [
    "shoes",
    "hero_piece"
   ],
   "en": "ballet"
  },
  {
   "id": "white",
   "fields": [
    "palette"
   ],
   "en": "white|cream|off-white"
  },
  {
   "id": "black",
   "fields": [
    "palette"
   ],
   "en": "black"
  },
  {
   "id": "brown",
   "fields": [
    "palette"
   ],
   "en": "brown|tan\\b|camel"
  },
  {
   "id": "beige",
   "fields": [
    "palette"
   ],
   "en": "beige|nude|cream"
  },
  {
   "id": "red",
   "fields": [
    "palette"
   ],
   "en": "\\bred\\b"
  },
  {
   "id": "pink",
   "fields": [
    "palette"
   ],
   "en": "pink"
  },
  {
   "id": "blue",
   "fields": [
    "palette"
   ],
   "en": "blue|navy"
  },
  {
   "id": "green",
   "fields": [
    "palette"
   ],
   "en": "green|olive|khaki"
  },
  {
   "id": "grey",
   "fields": [
    "palette"
   ],
   "en": "gr[ae]y"
  },
  {
   "id": "burgundy",
   "fields": [
    "palette"
   ],
   "en": "burgundy|wine|maroon"
  },
  {
   "id": "leopard",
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
   "fields": [
    "fabrics",
    "hero_piece",
    "layers"
   ],
   "en": "leather"
  },
  {
   "id": "denim",
   "fields": [
    "fabrics",
    "hero_piece",
    "layers"
   ],
   "en": "denim"
  },
  {
   "id": "linen",
   "fields": [
    "fabrics",
    "hero_piece",
    "layers"
   ],
   "en": "linen"
  },
  {
   "id": "satin",
   "fields": [
    "fabrics",
    "hero_piece",
    "layers"
   ],
   "en": "satin|silk"
  },
  {
   "id": "knit",
   "fields": [
    "fabrics",
    "hero_piece",
    "layers"
   ],
   "en": "knit"
  },
  {
   "id": "office",
   "fields": [
    "occasion"
   ],
   "en": "work|office|business"
  },
  {
   "id": "evening",
   "fields": [
    "occasion"
   ],
   "en": "evening|party|night out|cocktail|formal"
  },
  {
   "id": "casual",
   "fields": [
    "occasion"
   ],
   "en": "casual|everyday|street"
  },
  {
   "id": "sporty",
   "fields": [
    "occasion"
   ],
   "en": "sport|athleisure|gym"
  }
 ]
};
