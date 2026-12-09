/**
 * Аудитория темы: двусмысленные выражения, возраст (дети/взрослые), пол и этничность.
 * Порт оригинала _shared/audienceIntent.ts + _shared/photoAudience.ts + _shared/photoGender.ts, имена экспортов сохранены.
 * Правило этничности сделано строже (аудит 02, п.3 / 7.3): цвет («black hair color», «white hair») и страна-стиль
 * («korean nails», «japanese nail art») больше не считаются аудиторией — нужно явное указание на людей.
 */

// ── audienceIntent.ts:8-30 ──
const COLOURS = "blue|pink|yellow|green|purple|red|orange|peach|lilac|lavender|mint|teal|aqua|turquoise|gray|grey|white|brown|beige";

const AMBIGUOUS: Array<[RegExp, string]> = [
  [new RegExp(`\\bbaby[\\s-]+(?:${COLOURS})\\b`, "gi"), "pastel colour"],
  [/\bbaby'?s[\s-]+breath\b/gi, "gypsophila flower"],
  [/\bbaby[\s-]?doll\b/gi, "flared mini dress"],
  [/\bbaby[\s-]?lights\b/gi, "fine highlights"],
  [/\bbaby[\s-]+(?:hairs?|lights|bangs|braids?|curls)\b/gi, "fine hair detail"],
  [/\bbaby[\s-]+(?:french|boomer|nails?|tips?)\b/gi, "micro nail style"],
  [/\bbaby[\s-]+(?:face|skin|glow|lips|blush)\b/gi, "fresh dewy look"],
  [/\bbaby[\s-]+(?:tattoos?|tats?)\b/gi, "tiny tattoo"],
  [/\bbaby[\s-]+(?:tee|tees|t-shirts?)\b/gi, "cropped fitted tee"],
  [/\bmom[\s-]+(?:jeans|shorts|fit)\b/gi, "high-waist relaxed denim"],
  [/\b(?:boyfriend|girlfriend)[\s-]+(?:jeans|shirts?|blazers?|fit|cardigans?)\b/gi, "relaxed fit garment"],
  [/\bdad[\s-]+(?:sneakers|shoes|hats?|caps?|shorts|jeans|core|style)\b/gi, "chunky casual style"],
  [/\bgrand(?:pa|ma)[\s-]+(?:sweaters?|cardigans?|core|style|outfits?|looks?)\b/gi, "vintage knit style"],
  [/\b(?:boy|boyish)[\s-]+(?:cut|pixie|bob|brows?|style|look|blazer)\b/gi, "short tomboy style"],
  [/\bschool[\s-]?girl\b/gi, "preppy"],
  [/\b(?:princess|mermaid)[\s-]+(?:dress|dresses|gowns?|hair|waves|braid|silhouette|nails|makeup|style|cut)\b/gi, "romantic fantasy style"],
  // Испанские поисковые формы
  [/\bazul[\s-]+beb[eé]\b/gi, "azul cielo"],
  [/\brosa[\s-]+beb[eé]\b/gi, "rosa pastel"],
];

/** Убирает двусмысленные выражения, оставляя только реальные указания аудитории. */
export function normalizeAmbiguous(text: string): string {
  let out = String(text || "");
  for (const [re, rep] of AMBIGUOUS) out = out.replace(re, rep);
  return out;
}

/** Есть ли в теме двусмысленное выражение (для аудита очереди). */
export function hasAmbiguousPhrase(text: string): boolean {
  return AMBIGUOUS.some(([re]) => {
    re.lastIndex = 0;
    return re.test(String(text || ""));
  });
}

// оригинал: audienceIntent.ts:44 (слабое место 7.14 про «girls» оставлено как есть — решение владельца)
const CHILD_WORDS = /\b(baby|babies|infant|infants|newborn|toddler|toddlers|kid|kids|child|children|childrens|children's|boy|boys|girl|girls|teen|teens|nursery|bebé|bebe|niña|niño|niños|infantil)\b/i;

/** Явно ли тема про детей (после снятия двусмысленностей). */
export function isChildIntent(keyword: string, niche?: string | null): boolean {
  return CHILD_WORDS.test(normalizeAmbiguous(`${keyword || ""} ${niche || ""}`));
}

/**
 * Детская подниша (2026-12-07): в нише-скоупе стоит «kids-…» (kids-nails, маркер kids-only из profileScope).
 * Тогда тема детская даже без детского слова в ключе («school nails»), и взрослые в кадре — отказ.
 */
const KIDS_SCOPE = /\bkids-[a-z]+\b/i;
export function isKidsScope(niche?: string | null): boolean {
  return KIDS_SCOPE.test(String(niche || ""));
}

/**
 * Тема для подростков 9–13 (тест 07.12: «middle school nails» — 74 кадра оценены как adult, статья ушла в «Мало фото»).
 * Руки 11–13 лет на фото не отличить от взрослых, поэтому «взрослые руки» здесь не жёсткий отказ.
 */
const TWEEN_WORDS = /\b(tweens?|middle school|junior high|preteens?|pre-teens?|9-10|10-12|11-12|12-13|9 10|10 12|grade [5-8]|[5-8]th grade)\b/i;
export function isTweenTopic(keyword: string): boolean {
  return TWEEN_WORDS.test(String(keyword || ""));
}

/** «school» в детском ключе — аудитория (для школы), а не мотив: школьные предметы в кадре не требуются. */
const KIDS_AGE_WORDS_RULE =
  "Age and audience words in the keyword (toddler, kids, girls, boys, 9-10, tween, middle school, school, back to school) say WHO the topic is for, not a motif: never require a school, pencil, apple or classroom element in the photo.";

/** Пол ребёнка в детской теме (2026-12-07): «boys haircuts» — только мальчики, «girls hairstyles» — только девочки. */
const KID_BOY = /\b(boy|boys|boy's|boys'|son|sons|toddler boys?|little boys?)\b/i;
const KID_GIRL = /\b(girl|girls|girl's|girls'|daughter|daughters|little girls?)\b/i;
function kidSexLine(keyword: string): string {
  const k = normalizeAmbiguous(keyword);
  const boy = KID_BOY.test(k), girl = KID_GIRL.test(k);
  if (boy && !girl) return " The child must be a BOY: reject photos of girls.";
  if (girl && !boy) return " The child must be a GIRL: reject photos of boys.";
  return "";
}

/** Возрастное правило для промтов оценки и модерации. */
export function ageRule(keyword: string, niche?: string | null): string {
  if (isKidsScope(niche)) {
    const nails = /nail/i.test(String(niche || ""));
    const sex = kidSexLine(keyword);
    // Лицо ребёнка крупным планом — отказ только в ногтях: в причёсках и одежде лицо в кадре неизбежно.
    const face = nails ? " Reject close-up portraits where a child's face is the main subject." : "";
    if (isTweenTopic(keyword)) {
      const what = nails ? "Keep short, school-appropriate nails on a young hand. Reject long extensions (stiletto, coffin, long almond), adult" : "The main subject is a tween (about 9 to 13); a young teen who could be 13 is FINE. Reject adults, adult";
      const motif = nails ? " Kid-themed nail art (ABC, apples, pencils, cartoons) says nothing about age: judge the hand and nail length only." : "";
      return `AGE (hard): this topic is for TWEENS (about 9 to 13). ${what} glamour styling and anything suggestive.${motif}${face}${sex} ${KIDS_AGE_WORDS_RULE}`;
    }
    const body = nails ? "small hands, short child-size nail beds and fingers" : "a child's face, height and proportions";
    // Тест 07.12 «School Nails»: взрослые руки с «детскими» рисунками (ABC, яблоко, тетрадь) оценка помечала child.
    const motifTrap = nails
      ? " Judge age ONLY by the hand itself: hand and finger size relative to the nails, knuckles, skin, rings and bracelets. Kid-themed art (ABC, apples, crayons, pencils, notebook paper, cartoons, smiley faces) on the nails says NOTHING about age: most such photos are adult hands. Long, almond, oval or shaped extensions, a polished salon manicure on long nail beds, rings, adult jewelry or a bottle held by an adult hand mean ADULT. If unsure, mark adult."
      : "";
    return `AGE (hard): this topic is for CHILDREN (toddler to tween). The main subject must clearly be a child: ${body}. Reject any photo whose main subject is an adult or an older teen, adult glamour styling, or anything suggestive.${motifTrap}${face}${sex} ${KIDS_AGE_WORDS_RULE}`;
  }
  // Тату (2026-12-09): тема всегда взрослая, даже со словами «mother daughter», «baby name», «kids names» в ключе.
  if (isTattooScope(niche)) return "AGE: tattoos are for ADULTS. Reject any photo where the tattooed person is a baby, child or teen.";
  return isChildIntent(keyword, niche) ? "" : "AGE: this topic is for ADULTS. Reject any photo showing a baby, toddler, child or teen, or children's garments.";
}

/** Ниша тату (2026-12-09): пол по умолчанию любой, возраст всегда взрослый. */
export function isTattooScope(niche?: string | null): boolean {
  return /\btattoo\b/i.test(String(niche || ""));
}

// ── photoGender.ts ──
export type GenderAllow = "female" | "male" | "any";

// 2026-12-02: бороды и усы — всегда мужская тема; «beard» был только в единственном числе.
const MALE_WORDS = /\b(men|mens|men's|man|male|males|boy|boys|guy|guys|gentleman|gentlemen|barber|barbers|barbershop|beard|beards|bearded|mustache|mustaches|moustache|moustaches|goatee|goatees|stubble|sideburns|husband|groom|groomsmen|dad|father|papa|father's)\b/i;
// Мужские стрижки без слова men («low taper fade», «buzz cut», «pompadour») — мужская тема только рядом с волосами:
// «taper candles» в декоре остаётся без пола.
// «tapered», «undercut» и «buzz cut» сюда не входят: «tapered pixie», «undercut bob», «Buzz Cut 2027» пишутся и на женских
// сайтах; «tuxedo» — тоже («tuxedo blazer outfits»). Мужской buzz cut — через подниша mens-hair или слово men в ключе.
const MALE_HAIR_WORDS = /\b(fade|fades|taper|crew ?cut|quiff|pompadour|high and tight|caesar cut|edgar cut|french crop)\b/i;
const HAIR_CONTEXT = /\b(hair|haircut|haircuts|hairstyle|hairstyles|cut|cuts)\b/i;
const FEMALE_WORDS = /\b(women|womens|women's|woman|female|females|girl|girls|lady|ladies|bride|bridal|mom|mother|mum|wife|feminine)\b/i;
const UNISEX_WORDS = /\b(unisex|couple|couples|family|kids|children|baby|toddler|his and hers|matching)\b/i;

function audienceText(keyword: string, niche?: string | null): string {
  return normalizeAmbiguous(`${keyword || ""} ${niche || ""}`);
}

/**
 * Ниша для правил аудитории: код ниши + код подниши. Подниша мужская (mens-hair, mens-outfits) → в тексте есть «mens»,
 * и тема считается мужской даже без слова men в ключе. Для подниши null — ровно код ниши, как раньше.
 */
export function nicheScope(niche?: string | null, subniche?: string | null): string {
  return [niche, subniche].filter(Boolean).join(" ");
}

export interface GenderRule {
  allow: GenderAllow;
  /** Правило текстом — подставляется в промты оценки фото. */
  rule: string;
  /** Короткая причина отказа для лога. */
  rejectReason: string;
}

/** Правило пола по ключу статьи. По умолчанию — только женщины (оригинал: photoGender.ts:30-62). */
export function genderRule(keyword: string, niche?: string | null): GenderRule {
  const text = audienceText(keyword, niche);
  const male = MALE_WORDS.test(text) || (MALE_HAIR_WORDS.test(text) && HAIR_CONTEXT.test(text));
  const female = FEMALE_WORDS.test(text);
  const unisex = UNISEX_WORDS.test(text);

  if (unisex || (male && female)) {
    return { allow: "any", rule: "People of any gender are allowed in the frame.", rejectReason: "" };
  }
  // Тату для мужчин / для женщин (2026-12-09): на крупном плане руки, спины или щиколотки пол часто не виден — такой
  // кадр подходит; снимается только кадр, где человек с татуировкой явно другого пола. Пары — только если ключ про пары.
  if (isTattooScope(niche) && male !== female) {
    return male
      ? {
          allow: "male",
          rule:
            "GENDER: this tattoo topic is for MEN. Keep photos where the tattooed person reads as a man, and close crops of a body part (arm, hand, chest, back, leg) where gender cannot be told." +
            " Reject the photo when the tattooed person is clearly a woman or a girl: a female face, a bra, bikini or dress on the tattooed person, long manicured nails on the tattooed hand, a clearly female build." +
            " Reject couple shots and photos where a woman is the main subject next to the man.",
          rejectReason: "женщина с татуировкой, тема про мужчин",
        }
      : {
          allow: "female",
          rule:
            "GENDER: this tattoo topic is for WOMEN. Keep photos where the tattooed person reads as a woman, and close crops of a body part (wrist, arm, ankle, ribs, back) where gender cannot be told." +
            " Reject the photo when the tattooed person is clearly a man or a boy: a beard or stubble, a bare male chest, dense body hair on the tattooed area, a clearly male face or build." +
            " Reject couple shots and photos where a man is the main subject. A tattoo artist's gloved hand in the frame means the tattoo is in progress: reject it for that reason.",
          rejectReason: "мужчина с татуировкой, тема про женщин",
        };
  }
  if (male && !female) {
    return {
      allow: "male",
      rule: "GENDER: this topic is about MEN. Reject any photo where the subject is a woman or a girl, and reject photos where a woman is clearly visible next to the man.",
      rejectReason: "женщина в кадре, тема про мужчин",
    };
  }
  // Тату (2026-12-09): по крупному плану руки или спины пол часто не определить, а ключи без слова пола
  // («butterfly tattoo ideas») читают все — правило «только женщины» включается только словом women/female в ключе.
  if (!female && isTattooScope(niche)) {
    return { allow: "any", rule: "People of any gender are allowed in the frame.", rejectReason: "" };
  }
  return {
    allow: "female",
    rule:
      "GENDER: this topic is about WOMEN (no male word appears in the keyword)." +
      " Reject the photo if ANY man or boy is clearly visible — as the subject, as a partner in a couple," +
      " in the background, or in a side panel. Male hands, a male face, a male haircut or a male body" +
      " visible in the frame all mean verdict \"reject\". Children's photos are also rejected unless the" +
      " keyword asks for them.",
    rejectReason: "мужчина в кадре, тема про женщин",
  };
}

/** Правило одной строкой для чек-листов и контракта темы. */
export function genderReviewRule(keyword: string, niche?: string | null): string[] {
  const g = genderRule(keyword, niche);
  return g.allow === "any" ? [] : [g.rule];
}

// ── photoAudience.ts ──
export interface AudienceRule {
  /** ключ группы: black / latina / asian / south_asian / middle_eastern / white */
  code: string;
  /** человекочитаемое название для промта */
  label: string;
  /** слова из ключа, которые нельзя трактовать как цвет/мотив */
  tokens: string[];
  /** правило текстом для промтов оценки фото */
  rule: string;
  /** короткая причина отказа */
  rejectReason: string;
}

interface Def {
  code: string;
  label: string;
  re: RegExp;
  tokens: string[];
  /** как выглядит несоответствие — для явного примера в промте */
  reject: string;
}

// оригинал: photoAudience.ts:31-74
const DEFS: Def[] = [
  {
    code: "black",
    label: "Black / African American (dark brown skin tone, Afro-textured or protective styled hair)",
    re: /\b(black|african[\s-]?american|african|afro|melanin|dark[\s-]?skin(ned)?|brown[\s-]?skin(ned)?|ebony)\b/i,
    tokens: ["black", "african", "americans", "american", "afro", "melanin", "ebony", "dark", "skin", "skinned", "brown"],
    reject: "light-skinned, white / Caucasian, East Asian or Latina models",
  },
  {
    code: "latina",
    label: "Latina / Hispanic",
    re: /\b(latina|latinas|latino|hispanic|chicana|mexican)\b/i,
    tokens: ["latina", "latinas", "latino", "hispanic", "chicana", "mexican"],
    reject: "white / Caucasian, Black or East Asian models",
  },
  {
    code: "asian",
    label: "East Asian (Chinese / Korean / Japanese features)",
    re: /\b(asian|asians|korean|japanese|chinese|k[\s-]?beauty)\b/i,
    tokens: ["asian", "asians", "korean", "japanese", "chinese", "beauty"],
    reject: "white / Caucasian, Black or South Asian models",
  },
  {
    code: "south_asian",
    label: "South Asian (Indian / Pakistani / Desi)",
    re: /\b(indian|indians|desi|pakistani|south[\s-]?asian|bollywood)\b/i,
    tokens: ["indian", "indians", "desi", "pakistani", "south", "asian", "bollywood"],
    reject: "white / Caucasian, Black or East Asian models",
  },
  {
    code: "middle_eastern",
    label: "Middle Eastern / Arab",
    re: /\b(arab|arabic|middle[\s-]?eastern|hijabi|khaleeji|turkish|persian)\b/i,
    tokens: ["arab", "arabic", "middle", "eastern", "hijabi", "khaleeji", "turkish", "persian"],
    reject: "models who clearly do not read as Middle Eastern",
  },
  {
    code: "white",
    label: "White / Caucasian",
    re: /\b(white|caucasian|scandinavian|nordic|pale[\s-]?skin(ned)?|fair[\s-]?skin(ned)?)\b/i,
    tokens: ["white", "caucasian", "scandinavian", "nordic", "pale", "fair", "skin", "skinned"],
    reject: "Black, Latina or Asian models",
  },
];

/**
 * Аудит 02, п.3: слова о человеке — только люди. В оригинале сюда входили nails, hair, outfits, style, fashion,
 * beauty, hairstyles, из-за чего «black hair color ideas» и «korean nails» получали правило этничности.
 */
const PERSON_WORDS =
  /\b(women|woman|womens|women's|girl|girls|lady|ladies|men|man|mens|men's|boy|boys|guy|guys|people|person|models?|bride|brides|bridal|moms?|mothers?|teens?|queens?|skin|skinned|complexion)\b/i;

/** Слова, которые сами по себе называют людей/этничность (не цвет и не стиль) — им контекст человека не нужен. */
const SELF_EVIDENT = /^(african[\s-]?american|melanin|ebony|latina|latinas|latino|hispanic|chicana|desi|hijabi|khaleeji|caucasian|(?:dark|brown|pale|fair)[\s-]?skin(?:ned)?)$/i;

/** Слова, которые бывают и цветом: аудиторией становятся только стоя непосредственно перед словом о людях. */
const COLOUR_ONLY = new Set(["black", "white"]);

/**
 * Правило аудитории по ключу статьи. null — тема не называет аудиторию.
 * Аудит 02, п.3: страна/национальность (korean, japanese, mexican, indian, turkish…) и «asian/afro/nordic» требуют
 * слова о людях в теме; «black»/«white» — ещё и непосредственного соседства (без hair/beauty/hairstyles, это цвет).
 */
export function audienceRule(keyword: string, niche?: string | null): AudienceRule | null {
  const text = normalizeAmbiguous(String(keyword || ""));
  if (!text.trim()) return null;
  void niche;

  for (const def of DEFS) {
    const m = text.match(def.re);
    if (!m) continue;
    const word = m[0].toLowerCase();
    if (!SELF_EVIDENT.test(word)) {
      // «korean nails», «black hair color» — без слова о человеке это стиль или цвет
      if (!PERSON_WORDS.test(text)) continue;
      if (COLOUR_ONLY.has(word)) {
        // «black dress for women» — цвет вещи: слово должно стоять непосредственно перед словом о людях
        const nearPerson = new RegExp(
          `\\b${word}\\s+(?:\\w+\\s+){0,1}(women|woman|womens|women's|girl|girls|lady|ladies|men|man|mens|men's|models?|people|person|teens?|queens?|brides?|moms?|mothers?|skin|complexion)\\b`,
          "i",
        );
        if (!nearPerson.test(text)) continue;
      }
    }
    return {
      code: def.code,
      label: def.label,
      tokens: def.tokens,
      rule:
        `AUDIENCE (hard): the article is written for ${def.label}. The person in the photo MUST visibly read as ${def.label}. ` +
        `Reject the photo if the model is ${def.reject}, or if no person is visible at all when the topic is about how a look sits on a person. ` +
        `This is not about clothing colour — judge skin tone, facial features and hair texture of the person in the frame. ` +
        `If you cannot tell (face cropped out, heavy filter, black-and-white photo) → reject, do not guess.`,
      rejectReason: `модель не соответствует аудитории темы (${def.code})`,
    };
  }
  return null;
}

/** Слова аудитории, которые нельзя требовать как «цвет/мотив в кадре». */
export function audienceTokens(keyword: string, niche?: string | null): Set<string> {
  const rule = audienceRule(keyword, niche);
  return new Set(rule ? rule.tokens : []);
}

/** Сводка аудитории для facts.audience: что сохраняем в статье для соседних этапов. */
export type AudienceFacts = {
  gender: GenderAllow;
  genderRule: string;
  childTopic: boolean;
  ageRule: string;
  audience: { code: string; label: string; tokens: string[]; rule: string } | null;
};

export function audienceFacts(keyword: string, niche?: string | null): AudienceFacts {
  const g = genderRule(keyword, niche);
  const a = audienceRule(keyword, niche);
  return {
    gender: g.allow,
    genderRule: g.allow === "any" ? "" : g.rule,
    childTopic: isChildIntent(keyword, niche),
    ageRule: ageRule(keyword, niche),
    audience: a ? { code: a.code, label: a.label, tokens: a.tokens, rule: a.rule } : null,
  };
}
