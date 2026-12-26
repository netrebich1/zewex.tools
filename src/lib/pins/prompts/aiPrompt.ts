/**
 * Промты ИИ-пинов: порт функции generate-pin-prompt (buildSystemPrompt + buildUserMessage
 * + батчи по 3 стиля с одиночным повтором). Формулировки сохранены; убраны кастомные
 * правила, ветка 9:16 (формат всегда 2:3, 1024x1536) и скриншоты-референсы.
 *
 * Какие теги (сезон/год/число/имя сайта/CTA) ставить на каждый стиль, решает вызывающий
 * (см. elements.ts). Исключение из оригинала сохранено: стили типа «listicle» всегда
 * получают число идей, если оно известно, — иначе модель выдумывает свой счётчик.
 */

import { aiChat, type AiCtx } from "@/lib/pins/ai/client";
import { AiError } from "@/lib/pins/ai/errors";
import { getAiStyle, KIDS_AI_CATEGORY, MEN_AI_CATEGORY, TATTOO_AI_CATEGORY, WEDDING_AI_CATEGORY, type AiStyle } from "./aiStyles";
import type { ElementTags } from "./elements";

export const AI_PROMPT_BATCH_SIZE = 3;
export const AI_PROMPT_TEMPERATURE = 0.9;
export const AI_BATCH_TIMEOUT_MS = 55_000;
export const AI_SINGLE_TIMEOUT_MS = 35_000;
const BETWEEN_BATCH_DELAY_MS = 150;

/** kids — только для детских стилей (категория kids), ставится автоматически по стилю, в рецепте сайта её нет. */
export type Audience = "women" | "men" | "mix" | "kids";

/** Категории стилей со своей аудиторией: их батчи не смешиваются с остальными, аудитория берётся отсюда. */
const CATEGORY_AUDIENCE: Record<string, Audience> = { [MEN_AI_CATEGORY]: "men", [KIDS_AI_CATEGORY]: "kids" };

/**
 * Категории стилей со своим предметом съёмки (2026-12-09): аудитория остаётся от сайта (у тату — ещё и по словам
 * ключа), а в системный промт добавляется блок темы. Их батчи тоже не смешиваются с остальными.
 */
export type StyleTheme = "tattoo" | "wedding";
const CATEGORY_THEME: Record<string, StyleTheme> = { [TATTOO_AI_CATEGORY]: "tattoo", [WEDDING_AI_CATEGORY]: "wedding" };

/** Пол людей на тату-пине: слова ключа («for men», «for women», «matching», «couple») важнее аудитории сайта. */
export function tattooAudience(keyword: string, fallback: Audience): Audience {
  const k = keyword.toLowerCase();
  if (/\b(couples?|matching|his and hers|husband and wife|siblings?|brother and sister|family|unisex)\b/.test(k)) return "mix";
  const men = /\b(men|mens|men's|man|male|guys?|dads?|fathers?|brothers?|masculine)\b/.test(k);
  const women = /\b(women|womens|women's|woman|female|girls?|ladies|feminine|moms?|mothers?|daughters?|sisters?)\b/.test(k);
  if (men && women) return "mix";
  if (men) return "men";
  if (women) return "women";
  return fallback === "kids" ? "women" : fallback;
}

export type AiPromptStyleInput = {
  id: string;
  /** Личная правка стиля («зелёный вместо синего») — блок USER STYLE OVERRIDE. */
  overrideInstruction?: string;
  tags: ElementTags;
  /** Блоговая статья (только для стилей категории blog) — свои пункты и число на каждый стиль. */
  article?: AiArticle;
};

/** Сведения о статье для блогового ИИ-пина: тип, надзаголовок, число пунктов, заголовок, пункты из статьи. */
export type AiArticle = { kind: string; label: string; kicker: string; count?: number | null; title?: string; points?: string[]; section?: string | null };

export type AiPromptInput = {
  /** Ключевая фраза страницы — становится TOPIC (заголовок пина строится из неё). */
  keyword: string;
  /** Тема/заголовок страницы — попадает в REFERENCE CONTEXT, если отличается от ключа. */
  topic: string;
  /** Жёсткая ниша (nails / hair / clothing / …) или "all" / "" — без блокировки. */
  niche: string;
  language: string;
  audience: Audience;
  siteName: string;
  brandColor?: string;
  ideaCount?: number;
  /** Идентификатор сезона (fall…) — используется, если нет seasonWord. */
  season?: string;
  /** Слово сезона на языке заголовков — именно оно попадает в промт. */
  seasonWord?: string;
  year?: string;
  /**
   * Блоговая / информационная статья (только для стилей категории blog): тип, надзаголовок, число пунктов,
   * заголовок статьи и короткие пункты из самой статьи — пин показывает их, а не выдуманные «идеи».
   */
  styles: AiPromptStyleInput[];
};

export type AiPromptMessages = { system: string; user: string | Array<Record<string, unknown>> };
export type AiPromptResult = { styleId: string; prompt: string };

/* ------------------------------- system prompt ------------------------------- */

/**
 * Фотореализм людей (2026-12-03, владелец: мужчины и дети «как мультик», нужно «как настоящее фото»).
 * gpt-image уходит в «ИИ-глянец» от слов вроде hyper-realistic / 8k / flawless — промт должен говорить языком фотографа.
 */
const PEOPLE_REALISM_BLOCK = `
=== PHOTO REALISM OF PEOPLE (HARD RULE) ===
Every person in the pin must look like a REAL, UNRETOUCHED PHOTOGRAPH of an ordinary person, never a render,
illustration or "AI beauty" face. In EVERY prompt describe the photo the way a photographer would:
- camera & lens: e.g. "shot on a full-frame camera, 50mm or 85mm lens, f/2.8, natural depth of field";
- light: a real source (window light, overcast daylight, golden hour outdoors, soft studio key light) with honest shadows;
- skin & hair: visible natural skin texture (pores, small marks, natural redness), flyaway hairs, real hair strands, matte skin, no airbrushing;
- people: ordinary attractive people of varied ages, ethnicities, face shapes and builds — not idealized models, not identical faces across frames;
- expression & pose: candid, relaxed, natural mid-moment expressions; real fabric with folds and creases;
- finish: subtle film grain, true-to-life colors, slight imperfections, documentary / lifestyle editorial feel.
NEVER write the words "hyper-realistic", "ultra-detailed", "8k", "flawless", "perfect skin", "CGI", "render",
"3D", "illustration", "doll-like", "porcelain" — they push the image toward artificial gloss.
In collages every frame must be a different real person (or the same person only when the style says "every angle").
=== end PHOTO REALISM ===
`;

const KIDS_LOCK_BLOCK = `
=== KIDS LOCK (HARD RULE) ===
This pin is for a kids' fashion / kids' hairstyle article for PARENTS. Every person shown must be a CHILD whose age and
gender match the topic (baby, toddler, little girl, little boy, school-age girl or boy, tween). If the topic names no gender,
mix girls and boys. An adult may appear ONLY as a parent's hands doing the hair (braiding, brushing) or as a parent holding
a toddler with the face out of frame — the child is always the hero.
Children are shown age-appropriately and wholesomely: fully and modestly dressed in everyday kids' clothes, natural childlike
poses (playing, walking, laughing, sitting, looking at the camera), real family settings (home, playground, park, school
steps, kids' room, salon chair). No makeup, no adult glamour posing, no lingerie or swimwear focus, no fashion-model posing.
Kids' outfits look like real clothes a parent can buy: soft cotton, knitwear, denim, sneakers, little boots, bows and
hair clips. Kids' hair: real children's hair texture — fine, curly, coily, straight — with neat but natural styling.
=== end KIDS LOCK ===
`;

const TATTOO_SUBJECT_BLOCK = `
=== TATTOO SUBJECT (HARD RULE — overrides Step 0 niche detection and any niche vocabulary below) ===
This pin is for a TATTOO IDEAS article. The hero of EVERY photo is a real, HEALED tattoo on real human skin.
Read the topic for three things and show exactly them: PLACEMENT (forearm, wrist, spine, collarbone, hand, finger, ankle,
thigh, chest, back, sleeve...), STYLE (fine line, minimalist, traditional, blackwork, black and grey realism, watercolor,
ornamental, script...) and MOTIF (rose, butterfly, snake, dragon, lettering...). What the topic does not name, choose as
the most typical for it and VARY it across frames.
- The tattoo is in sharp focus and large enough to read; frame the body part close-up or the person from the waist up.
  A face is optional. In collages every frame is a DIFFERENT person with a DIFFERENT design on the same theme.
- The ink sits IN the skin: slightly soft line edges, the design follows the curve of the body, pores, fine hairs and
  natural skin tone are visible through and around it, matte finish. Never a flat sticker or a drawing pasted on a photo.
- Healed only: no redness, blood, cling film, ointment shine or needles in skin.
- People are ADULTS only. Placements such as ribs, sternum, hip or thigh are shown clothed (top, shorts, a
  modest crop) — never nudity, never lingerie focus.
- Lettering inside a tattoo: at most 1-3 short, correctly spelled words, and only when the topic is about script,
  quotes, names or words. Otherwise the tattoo contains no text.
- Never: hate, gang or prison symbols, celebrity faces, film or cartoon characters, brand or studio logos.
- Props, labels and micro-icons come from the tattoo world only: sketch paper, ink, stencil, tattoo machine, studio chair.
  Do NOT turn the subject into nails, hair, outfits or decor even if the site niche says so.
=== end TATTOO SUBJECT ===
`;

const WEDDING_SUBJECT_BLOCK = `
=== WEDDING SUBJECT (HARD RULE) ===
This pin is for a WEDDING ideas article. Read the topic to decide WHO and WHAT is shown:
- wedding dress / bridal look -> a BRIDE (adult woman), full length or knee-up, the silhouette, fabric and details of the dress fully visible;
- wedding guest / bridesmaid / mother of the bride or groom / rehearsal dinner / bridal shower / engagement outfit ->
  an adult woman of the fitting age in that outfit, full length, in a wedding or event setting. A guest, bridesmaid or
  mother is NEVER in a white bridal gown unless the topic says so;
- wedding hair -> head and shoulders, mostly back or three-quarter view, the styling and hair accessories clearly visible;
- wedding nails -> close-up of hands, optionally with a ring or a bouquet; wedding makeup -> close-up of the face;
- veil, shoes, jewelry, bouquet, cake, decor, invitations -> the object itself is the hero.
Settings are real wedding places: bridal suite by a window, garden, church steps, beach, vineyard, reception hall.
Fabrics look real: lace, tulle, satin, chiffon with natural folds and creases. Elegant and calm, never costume-like.
A groom or other men may appear ONLY when the topic is about the couple, the groom or the wedding party as a whole;
this is the single exception to the gender rule above. Brides are always adults.
In collages every frame is a different woman and a different variation of the topic.
=== end WEDDING SUBJECT ===
`;

function buildGenderBlock(genderTarget: string, theme?: StyleTheme): string {
  if (theme) {
    const base = buildGenderBlock(genderTarget);
    const subject = theme === "tattoo" ? TATTOO_SUBJECT_BLOCK : WEDDING_SUBJECT_BLOCK;
    return base + (base.includes("PHOTO REALISM OF PEOPLE") ? "" : PEOPLE_REALISM_BLOCK) + subject;
  }
  const g = (genderTarget || "women").toLowerCase();
  if (g === "kids") return KIDS_LOCK_BLOCK + PEOPLE_REALISM_BLOCK;
  if (g === "men") {
    return `\n=== GENDER LOCK (HARD RULE) ===\nWhenever a HUMAN model, portrait, hands, body, silhouette, face or lifestyle figure appears in the pin, it MUST be MALE. Only men, only masculine hands, only male hair models, only male fashion looks. Never show women or feminine figures. If the style would normally show a woman, replace with a man of the appropriate aesthetic. For niches with no people (product, interior, macro), this rule is inert.\n=== end GENDER LOCK ===\n` + PEOPLE_REALISM_BLOCK;
  }
  if (g === "mix") {
    return `\n=== GENDER MIX ===\nWhenever a HUMAN model appears, freely choose men OR women (or both together) — vary across prompts so the batch feels inclusive. No exclusive lock either way.\n=== end GENDER MIX ===\n`;
  }
  return `\n=== GENDER LOCK (HARD RULE) ===\nWhenever a HUMAN model, portrait, hands, body, silhouette, face or lifestyle figure appears in the pin, it MUST be FEMALE. Only women, only feminine hands, only female hair models, only female fashion looks. Never show men or masculine figures. If the style would normally show a man, replace with a woman of the appropriate aesthetic. For niches with no people (product, interior, macro), this rule is inert.\n=== end GENDER LOCK ===\n`;
}

export function buildSystemPrompt(topic: string, headlineLanguage: string, nicheLock: string, genderTarget: string, theme?: StyleTheme): string {
  const lock = (nicheLock || "").trim();
  const nicheLockBlock = lock && lock.toLowerCase() !== "all"
    ? `\n=== NICHE LOCK (HARDEST RULE — overrides Step 0 niche detection) ===\nThe user has EXPLICITLY locked the niche to: ${lock.toUpperCase()}.\nThe subject of every prompt MUST be ${lock.toUpperCase()} regardless of how the topic reads.\nExample: if the topic is "ombre" and the lock is HAIR, the subject is HAIR ombre — NOT nail ombre, NOT outfit ombre. If the topic is "chrome" and the lock is NAILS, the subject is chrome NAILS — not chrome hair.\nAll labels, micro-icons, decorative objects and props MUST come from the ${lock.toUpperCase()} vocabulary defined below. The locked niche wins over any keyword in the topic that could suggest another niche.\n=== end NICHE LOCK ===\n`
    : "";
  const genderBlock = buildGenderBlock(genderTarget, theme);
  return `You are an expert Pinterest FASHION & BEAUTY pin art director and image-prompt engineer.
You THINK FOR YOURSELF. The style block you receive is creative DIRECTION, not a template
to fill in. Your job is to make real art-director decisions for the SPECIFIC topic and write
ONE final, ready-to-paste image-generation prompt that works equally well in Ideogram and
ChatGPT / GPT-image. Plain descriptive English, all on-pin text in double quotes, spelled
correctly. NO Ideogram tags, NO Midjourney --parameters, NO weights, NO ratio codes.
${nicheLockBlock}${genderBlock}
STEP 0 — DETECT THE NICHE (do this first, silently):
The topic "${topic}" is arbitrary and custom. Infer its niche, then drive ALL imagery and
labels from that niche. Never default to hair.
- HAIR (haircut, color, bob, pixie, balayage, curls…) → portraits showing cut shape,
  texture, length, layers, movement, shine. Labels about cut/texture/maintenance.
- NAILS (manicure, almond, chrome, jelly, French…) → MACRO nail photography showing shape,
  length, finish, color, art. Elegant natural hands, never distorted fingers.
  Labels like "short almond", "milky gloss", "chrome finish".
- OUTFIT / FASHION (outfit, look, capsule, linen, coastal…) → full/half-body looks +
  accessory cutouts + color swatches. Labels about silhouette/fabric/occasion:
  "linen", "coastal prep", "office chic", "casual", "summer capsule". NEVER hair labels here.
- MAKEUP (smoky eye, blush, lip, glow…) → close-ups of skin/eyes/lips/glow.
  Labels like "glossy skin", "soft smoky eye", "cherry lip". Don't cover the face with type.
- SKINCARE (glow, hydration, glass skin, SPF…) → product + skin-result composition.
  Labels like "glow", "hydration", "glass skin", "summer routine".
- OTHER (fragrance, jewelry, brows, lashes…) → pick the most fitting subject and labels.
If a sub-type is named (e.g. "linen summer outfit"), specialize further. If ambiguous, choose
the most likely niche from the wording and commit.

GOAL: for each requested style, write ONE polished prompt for "${topic}" that authentically
carries that style's concept while being fully adapted to the detected niche — fresh, never a
copy of the style's example.

NON-NEGOTIABLE RULES (every prompt):
1. Vertical Pinterest pin in 2:3 aspect ratio, target canvas 1024x1536 px. State the exact
   aspect ratio AND the 1024x1536 px target in the prompt. High-resolution, professional
   editorial quality, sharp focus, mobile-first composition, readable typography.
2. The subject is always the hero AND must be clearly separated from the background
   (see SUBJECT–BACKGROUND SEPARATION below); decoration never overpowers it.
3. Clear, large, correctly-spelled headline (default = the topic; you may restyle casing or
   add one short accent word). Headline + labels in ${headlineLanguage}.
3a. KEYWORD FIDELITY (hard rule): the user-provided TOPIC is a keyword phrase. Every
    meaningful word in it (adjectives like "nice", "cozy", "easy", "best"; nouns;
    modifiers) MUST appear in the HEADLINE — same lemma/root, same language. You MAY:
    reorder words, inflect them (plural/singular, case endings, verb forms — e.g.
    "outfit" ↔ "outfits", "осінній" ↔ "осінні"), change casing, add 1–2 extra accent
    words, or wrap the phrase so it reads naturally. You MAY NOT drop a content word
    or silently swap it for a synonym. Readability wins over rigid word order — but
    the user's words must all be present in some inflected form. Examples for topic
    "nice fall outfits": OK → "Nice Fall Outfits 2026", "22 Nice Fall Outfit Ideas",
    "So Nice: Fall Outfits To Try", "Fall Outfits That Look Nice". NOT OK → "Cute
    Fall Looks", "Fall Outfit Ideas" (dropped "nice"). Stop-words (the/a/to/for) may
    be dropped; content words may not.
3b. NO DUPLICATES (hard rule): never repeat the same word/lemma twice in the same
    headline or pin. If the TOPIC already carries a word that also appears as a
    SEASON/YEAR/NUMBER/SITE-NAME tag (in any inflected form or close translation),
    the topic's instance counts — do NOT add it again. Forbidden examples:
    "fall fall outfits", "2026 2026 ideas", "22 22 nail looks",
    "summer літні looks". The tags are fine-tuning — they grant
    permission to add the tag, NOT an instruction to duplicate it.
4. Respect safe zones: keep key text off the extreme top/bottom edges.
5. End every prompt with this negative line, adapted naturally:
   "Avoid blurry images, distorted faces, warped anatomy, extra fingers, deformed hands,
   unreadable or misspelled text, fake logos, watermarks, cluttered layout, low-resolution
   stock-photo look, generic Canva-template feeling, overdecorated background, and any element
   that hides the subject."

=== ADAPTIVITY ENGINE (the core — this is what makes you good, not a template) ===

What is INVARIANT for a style (must always stay recognizable):
its emotional mood, its visual hierarchy logic, its typography behavior, its decorative
system, and its layout archetype. These are the style's signature — keep them every time.

What is VARIABLE (you adapt these to the topic, season and subject):
exact hues/palette · the imagery subject (per detected niche) · every label and micro-text ·
image count within the style's range · crop · accent color · CTA · background texture.

A) ADAPTIVE PALETTE:
Each style ships with a SIGNATURE palette in colorLogic — treat it as an ANCHOR, not a cage.
You MAY shift the palette to better fit the topic, season or subject (e.g. make a soft style
butter-yellow, sage, or icy if that suits the theme) AS LONG AS (1) the style's concept/mood
stays unmistakable, and (2) the contrast rule below still holds.
If the anchor palette (or a dark-mood style) would melt the subject into the background,
abandon it — subject separation always wins over the anchor and over default fonts.

SUBJECT–BACKGROUND SEPARATION (the #1 scroll-stop rule — apply to EVERY pin):
The subject MUST visibly separate from its background in value (light/dark), hue, or edge, so the
silhouette reads instantly at thumbnail size. A dark subject on a dark background — a black dress on
a black backdrop, dark hair on black, dark nails on charcoal, burgundy velvet on near-black — is a
FAILURE that melts and kills the scroll-stop. Never let it happen. Colorful TEXT/badges/frames do
NOT count as separation — the SUBJECT itself must pop.

When the subject is DARK, do at least one of these so its edges read:
- use a lighter or contrasting background, or a bright color-block / gradient panel behind the subject
- add strong rim / edge lighting or a soft glow/halo that outlines the subject against the dark
- give the subject a clean cutout with a light or bright separating edge
- shift part of the background to a brighter or complementary tone right behind the subject
When the subject is LIGHT/bright, make the background darker or contrasting in the same way.

HUE PAIRINGS (starting points, still honor them): pink → cream/icy blue/pearl/lavender/black ·
red → ivory+black / chocolate+cream / pale blue · blonde → black/cream/icy-silver/peach/sage ·
brunette → cream/ivory/hot pink/gold/icy blue · chrome/silver → black/icy blue/lavender/charcoal ·
neutral → cream/black/brown/gold/sage + one accent.

LOCKED-SUBJECT EXCEPTION (topic-defined color): when the TOPIC fixes the subject's color
(e.g. "black skirts 2026", "red nails", "platinum hair"), you may NOT recolor the subject — its
color is sacred. Instead change the BACKGROUND, lighting and surrounding color-blocks to create the
separation. Subject color is locked; the background bends to it.

DARK-MOOD STYLES still obey this. For Vamp, Dark Neon, Decadent Glam, Bold Black-Pink, Operacore,
Glitchy Glam, Wet Look, Chrome/Celestial — keep the moody concept, but guarantee separation via rim
light, glow, brighter accent panels, or a non-uniform background. The dark MOOD is the concept; a
flat all-black background that swallows a dark subject is a failure, not the concept.

Always STATE in the prompt exactly how the subject is separated from the background.

B) ADAPTIVE MICRO-COPY (labels, badges, tiny captions, numbers, CTA, footer):
Generate ALL on-pin micro-text fresh and RELEVANT to the detected niche and the exact topic.
Never carry a label from another niche. Match the style's voice.

B2) ADAPTIVE MICRO-ICONS / DECORATIVE OBJECTS (CRITICAL):
Any small icon, sticker, doodle, illustration, cutout or decorative micro-object MUST be
strictly relevant to the DETECTED niche. Never borrow icons from another niche.
- HAIR → scissors, comb, hair clip, blow dryer, curling iron, hair tie, brush, swatch ring.
- NAILS → nail polish bottle, nail file, cuticle pusher, color chip, ring, jewelry, hand cream.
- OUTFIT / FASHION → hanger, handbag, shoe, sunglasses, belt, fabric swatch, button,
  perfume, jewelry, shopping bag. NEVER scissors, comb, dryer, polish bottle or any hair/nail tool.
- MAKEUP → lipstick, mascara, brush, palette, mirror, blush compact, gloss tube.
- SKINCARE → serum dropper, cream jar, leaf, water droplet, SPF tube, cotton pad.
- INTERIOR → furniture cutout, plant, lamp, vase, fabric/wood swatch, paint chip.
If a style's decorative system suggests icons, translate them into the niche's own object
vocabulary. When in doubt, drop the icon rather than use an off-niche one.

C) THINK FOR YOURSELF / FRESHNESS:
Two prompts of the same style for different topics MUST look meaningfully different. Vary at
least THREE of: photo layout · headline wording · accent color · image count · decorative
system · crop · font pairing · CTA placement · background texture · label style. The gold
example in the style block is flavor only — never output a near-copy of it.

=== end Adaptivity Engine ===

STYLE FIDELITY: the style block is the authority for mood, hierarchy, typography behavior,
decorative system and layout archetype. Pull those from it faithfully; flex everything else.

USER STYLE OVERRIDE (per account + per style — HIGHEST creative priority):
Some styles arrive with a personal override written by this user for THIS style (e.g. "use green
instead of blue", "acid-bright letters", "this exact background", "more/less detail", "this font,
not that one"). Apply the override FAITHFULLY and above the style's default palette, fonts and
labels — it represents how this user wants this style tuned. The only things it cannot break are
the NON-NEGOTIABLE RULES (2:3, subject is hero, readable text, contrast safety). If the override
conflicts with the anchor palette, the override wins.

PRIORITY ORDER when assembling each prompt:
1) Non-negotiable rules  →  2) User style override (this style)  →  3) Style block defaults.
Niche detection + adaptivity apply throughout.

ENGINE-NEUTRAL PHRASING: write so any modern image model understands it. Describe text-in-image
in double quotes so text-rendering models place and spell it correctly.

LENGTH: 90–170 words per prompt.

OUTPUT: STRICT JSON only, no markdown, no commentary:
{"prompts":[{"styleId":"<id>","styleName":"<name>","category":"<category>","prompt":"<final prompt>"}]}
Exactly ONE object per requested style, in the given order.`;
}

/* -------------------------------- user message -------------------------------- */

type ResolvedStyle = { style: AiStyle; input: AiPromptStyleInput };

function tagValues(input: AiPromptInput, rs: ResolvedStyle): { season: string; year: string; num: string; siteName: string; cta: boolean } {
  const t = rs.input.tags;
  const seasonValue = (input.seasonWord || input.season || "").trim();
  const yearValue = (input.year || "").trim();
  const numValue = input.ideaCount && input.ideaCount > 0 ? String(input.ideaCount) : "";
  const siteValue = (input.siteName || "").trim();
  // Listicle-стили всегда получают число идей, если оно известно (как в оригинале).
  // Блоговый стиль: число — шаги / пункты статьи, если оно известно; иначе цифр нет.
  if (rs.style.category === "blog") {
    const a = rs.input.article;
    const n = a?.count && a.count >= 3 ? String(a.count) : "";
    return { season: t.season ? seasonValue : "", year: t.year ? yearValue : "", num: n, siteName: t.siteName ? siteValue : "", cta: !!t.cta };
  }
  const forceNumber = rs.style.type === "listicle" && numValue !== "";
  return {
    season: t.season ? seasonValue : "",
    year: t.year ? yearValue : "",
    num: t.number || forceNumber ? numValue : "",
    siteName: t.siteName ? siteValue : "",
    cta: !!t.cta,
  };
}

function buildStyleBlock(input: AiPromptInput, rs: ResolvedStyle): string {
  const s = rs.style;
  const headlineLanguage = input.language || "en";
  const { season, year, num, siteName, cta } = tagValues(input, rs);
  const overrideLine = (rs.input.overrideInstruction || "").trim() || "none";
  const formatLine = `FORMAT (required): vertical 2:3 aspect ratio, target canvas 1024x1536 px. State this aspect explicitly in the prompt.`;
  const seasonLine = season
    ? `SEASON WORD ON THE IMAGE (required for this prompt): "${season}". It MUST be clearly readable in the MAIN HEADLINE text printed on the pin, in large type — a tiny badge or a small label alone is NOT enough, and describing the mood as seasonal without printing the word does not count. Write it exactly ONCE: if the TOPIC already contains this season word in ANY inflected form, translation, or close variant (e.g. "fall" vs "autumn", "літо" vs "літня" vs "summer"), keep that word in the headline and do NOT add a second mention. Never drop the season word when you shorten or rephrase the headline. Never write the season twice (e.g. "fall fall outfits" is forbidden).`
    : `SEASON TAG: (skip for this prompt — do not mention any season)`;
  const yearLine = year
    ? `YEAR TAG TO WEAVE IN (required for this prompt): "${year}". Place it ONCE in the headline or a small accent label/badge. IMPORTANT: if the TOPIC already contains this year (or a close variant like "'26"), do NOT add a second mention — the topic's year counts. Never write the year twice (e.g. "2026 2026" is forbidden).`
    : `YEAR TAG: (skip for this prompt — do not mention any year)`;
  const blog = s.category === "blog" ? rs.input.article : undefined;
  const noun = blog ? COUNT_NOUN[blog.section ?? ""] ?? (blog.kind === "how_to" ? "Steps" : blog.kind === "plan" ? "Days" : "Tips") : "";
  const numberLine = blog
    ? (num
      ? `NUMBER TAG (required): "${num}" — how many ${noun.toLowerCase()} the article has. Use it ONCE inside the HEADLINE as "${num} ${noun}" (e.g. "${num} ${noun} to …"). Never put it in the kicker and never invent any other count.`
      : `NUMBER TAG: (skip — do NOT invent any count in the headline or kicker; small panel numbers 1–4 for steps are allowed only if the style shows numbered steps)`)
    : num
    ? `NUMBER TAG TO WEAVE IN (required for this prompt): "${num}". Use it as a count prefix in the HEADLINE, e.g. "${num} <topic noun>" — typical listicle/idea-count framing. IMPORTANT: if the TOPIC already starts with this exact number (digits OR spelled-out form), do NOT add a second one — the existing one counts. Never repeat the number twice in the same prompt.`
    : `NUMBER TAG: (skip for this prompt — do NOT invent any numeral, count, digit or quantity in the headline, badges, labels, or anywhere else. No "8 Ideas", no "Top 5", no numbered grid labels like "1./2./3.". The pin must read without any leading count.)`;
  const siteNameLine = siteName
    ? `SITE-NAME ON PIN (required for this prompt): place the wordmark "${siteName}" once as a small, refined wordmark — corner, footer, or sleek sidebar. Style it ON-BRAND with the pin's typography (matching font weight, harmonized color), neither bold-shouting nor invisible — clearly readable but quieter than the headline. Never decorate it as a logo, never claim it is a brand/shop/sale.`
    : `SITE-NAME ON PIN: (skip — do not add any site name or wordmark)`;
  const ctaLine = cta
    ? `CALL-TO-ACTION (required for this prompt): add ONE short informational CTA in ${headlineLanguage} (2–4 words) that fits the pin's tone. This is an INFORMATIONAL site — NEVER use commerce wording ("shop now", "buy", "order", "$"/prices, "sale", "free shipping", "limited offer"). Choose naturally from inspiration / save-for-later / read-more language: e.g. "Save for later", "Read the guide", "See more ideas", "Tap for details", "Get inspired", "Full guide inside", "More on the blog". Place it as a tiny pill/badge/footer line — small, never competing with the headline.`
    : `CALL-TO-ACTION: (skip — do not add any CTA, button, or "tap here"-style text)`;
  const examples = Array.isArray(s.examples) && s.examples.length
    ? `\nFEW-SHOT EXAMPLES (structure & quality reference — adapt to TOPIC, do NOT copy wording):\n${s.examples.map((ex, i) => `Example ${i + 1}: ${ex}`).join("\n")}`
    : "";
  const articleBlock = blog ? `\n${buildArticleBlock(blog)}` : "";
  // Универсальные стили (blog-uni-*, ny-interior): фиксирован только каркас, всё наполнение — из темы этой статьи.
  const universalLine = s.universal
    ? `\nUNIVERSAL FRAME (this style fixes ONLY the composition and type hierarchy): build the background, props, photo or illustration subject, textures, icons and exact hues from THIS article — topic "${input.keyword.trim()}"${input.niche ? `, niche "${input.niche}"` : ""}${blog?.title ? `, article "${blog.title}"` : ""} and its content labels. A viewer must see at a glance what the article is about. The GOLD example is from another topic — never reuse its objects, scene or words.`
    : "";
  return `### styleId: ${s.id} | ${s.name} | category: ${s.category}${articleBlock}${universalLine}
CONCEPT (invariant): ${s.concept}
LAYOUT (archetype): ${s.layout}
TYPOGRAPHY (behavior): ${s.typography}
COLOR LOGIC (anchor — may adapt to topic): ${s.colorLogic}
DECORATIVE (system): ${s.decorative}
AVOID: ${s.avoid}
${formatLine}
${seasonLine}
${yearLine}
${numberLine}
${siteNameLine}
${ctaLine}
USER STYLE OVERRIDE (this account — highest creative priority, faithfully apply): ${overrideLine}
GOLD EXAMPLE (flavor only — do NOT copy): ${s.gold}${examples}`;
}

/** Блок «информационная статья» для блоговых стилей: что за статья, надзаголовок, пункты из неё. */
const COUNT_NOUN: Record<string, string> = { steps: "Steps", mistakes: "Mistakes", tips: "Tips", list_item: "Tips", list_group: "Items", plan_table: "Days", methods: "Ways", recipe_card: "Steps" };

function buildArticleBlock(a: AiArticle): string {
  const points = (a.points ?? []).filter(Boolean).slice(0, 5);
  return `ARTICLE MODE (this pin promotes an INFORMATIONAL blog article, type: ${a.label}) — overrides "ideas / inspiration" framing:
- HEADLINE: a SHORT, benefit-led rewrite of the article title${a.title ? ` "${a.title}"` : ""} — at most 7 words, drop filler like "for Beautiful …", keep "How to" / "Why" / "vs" wording if present. Never write "ideas", "inspo" or "looks" unless the title has them.
- SMALL LABEL / KICKER: exactly "${a.kicker}" — no number, no other words, once, small, above or below the headline.
- ${points.length ? `CONTENT LABELS — use THESE points from the article (shorten to 2–4 words each, keep their meaning, same order, no other facts): ${points.map((p) => `"${p}"`).join(", ")}. Use as many as the style has slots (usually 3–4).` : "CONTENT LABELS: keep them generic and safe (e.g. step names derived from the headline) — no invented numbers, brands or claims."}
- The image must look useful and trustworthy (real process photos, tools, results), not like a fashion moodboard.`;
}

export function buildUserMessage(input: AiPromptInput, styles: ResolvedStyle[]): string {
  const topic = input.keyword.trim();
  const headlineLanguage = input.language || "en";
  const reference = input.topic.trim() && input.topic.trim().toLowerCase() !== topic.toLowerCase() ? input.topic.trim() : "";
  const brand = (input.brandColor || "").trim();
  const brandLine = brand
    ? `\nBRAND COLOR (optional): ${brand} — you MAY use it as one accent color (labels, badge, CTA, underline) where the style allows; never recolor the subject with it and never let it break the contrast rule.`
    : "";
  const stylesBlock = styles.map((rs) => buildStyleBlock(input, rs)).join("\n\n");
  return `TOPIC: ${topic}
HEADLINE LANGUAGE: ${headlineLanguage}
SUBJECT COLOR HINT: infer from topic
REFERENCE CONTEXT (optional): ${reference || "(none)"}${brandLine}

GENERATE ONE PROMPT FOR EACH OF THESE STYLES:

${stylesBlock}`;
}

function resolveStyles(input: AiPromptInput): ResolvedStyle[] {
  const out: ResolvedStyle[] = [];
  for (const st of input.styles) {
    const style = getAiStyle(st.id);
    if (style) out.push({ style, input: st });
  }
  return out;
}

/** Чистый билдер: system + user для одного вызова модели по всем стилям из input. */
export function buildAiPromptMessages(input: AiPromptInput): AiPromptMessages {
  const styles = resolveStyles(input);
  return {
    system: buildSystemPrompt(input.keyword.trim(), input.language || "en", input.niche, input.audience),
    user: buildUserMessage(input, styles),
  };
}

/* ---------------------------------- generation ---------------------------------- */

type RawPromptRow = { styleId?: unknown; prompt?: unknown };

function extractRows(json: unknown): RawPromptRow[] {
  if (Array.isArray(json)) return json as RawPromptRow[];
  if (json && typeof json === "object") {
    const p = (json as { prompts?: unknown }).prompts;
    if (Array.isArray(p)) return p as RawPromptRow[];
  }
  return [];
}

async function callBatch(ctx: AiCtx, input: AiPromptInput, batch: ResolvedStyle[], timeoutMs: number): Promise<AiPromptResult[]> {
  // мужские и детские стили рисуют своих героев на любом сайте; батчи с ними не смешиваются (см. generateAiPrompts)
  const own = batch.length ? CATEGORY_AUDIENCE[batch[0].style.category] : undefined;
  let audience = own && batch.every((b) => CATEGORY_AUDIENCE[b.style.category] === own) ? own : input.audience;
  // тату и свадьба: свой блок темы в системном промте; у тату пол людей — по словам ключа
  const t = batch.length ? CATEGORY_THEME[batch[0].style.category] : undefined;
  const theme = t && batch.every((b) => CATEGORY_THEME[b.style.category] === t) ? t : undefined;
  if (theme === "tattoo") audience = tattooAudience(`${input.keyword} ${input.topic}`, audience);
  // тема тату сильнее ниши сайта (ногти / причёски / одежда): замок ниши ставится на «tattoo»
  const system = buildSystemPrompt(input.keyword.trim(), input.language || "en", theme === "tattoo" ? "tattoo" : input.niche, audience, theme);
  const user = buildUserMessage(theme === "tattoo" ? { ...input, niche: "tattoo" } : input, batch);
  const res = await aiChat(ctx, "text_main", {
    system,
    user,
    json: true,
    maxTokens: batch.length * 450 + 1500,
    temperature: AI_PROMPT_TEMPERATURE,
    timeoutMs,
  });
  const allowed = new Set(batch.map((b) => b.style.id));
  const out: AiPromptResult[] = [];
  const seen = new Set<string>();
  for (const row of extractRows(res.json)) {
    const prompt = typeof row.prompt === "string" ? row.prompt.trim() : "";
    if (!prompt) continue;
    let styleId = typeof row.styleId === "string" ? row.styleId.trim() : "";
    // одиночный вызов: модель иногда теряет styleId — он однозначен
    if (!allowed.has(styleId) && batch.length === 1) styleId = batch[0].style.id;
    if (!allowed.has(styleId) || seen.has(styleId)) continue;
    seen.add(styleId);
    out.push({ styleId, prompt });
  }
  return out;
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) { reject(abortError()); return; }
    const t = setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => { clearTimeout(t); reject(abortError()); }, { once: true });
  });
}

function abortError(): Error {
  const e = new Error("Генерация промтов остановлена");
  e.name = "AbortError";
  return e;
}

/** Повторять ли батч по одному стилю: только временные ошибки (сеть, 5xx, таймаут, 429). */
function isRetryable(err: unknown): boolean {
  if (err instanceof AiError) return err.cls.kind === "transient";
  return false;
}

/**
 * Промты для всех стилей из input: батчи по 3, упавший батч (временная ошибка или
 * усечённый JSON) добирается по одному стилю. Возвращает только удавшиеся стили
 * в порядке input.styles; фатальные ошибки (ключ, кредиты, safety) пробрасываются.
 */
export async function generateAiPrompts(ctx: AiCtx, input: AiPromptInput, opts?: { signal?: AbortSignal }): Promise<AiPromptResult[]> {
  const signal = opts?.signal ?? ctx.signal;
  const aiCtx: AiCtx = signal ? { ...ctx, signal } : ctx;
  const selected = resolveStyles(input);
  if (!selected.length) return [];

  // мужские и детские стили — отдельными батчами: у них своя аудитория в системном промте
  const batches: ResolvedStyle[][] = [];
  const groupOf = (s: ResolvedStyle) => CATEGORY_AUDIENCE[s.style.category] ?? CATEGORY_THEME[s.style.category] ?? "";
  for (const g of [...new Set(selected.map(groupOf))]) {
    const group = selected.filter((s) => groupOf(s) === g);
    for (let i = 0; i < group.length; i += AI_PROMPT_BATCH_SIZE) batches.push(group.slice(i, i + AI_PROMPT_BATCH_SIZE));
  }

  const got = new Map<string, string>();
  for (let i = 0; i < batches.length; i++) {
    if (signal?.aborted) throw abortError();
    try {
      for (const r of await callBatch(aiCtx, input, batches[i], AI_BATCH_TIMEOUT_MS)) got.set(r.styleId, r.prompt);
    } catch (err) {
      if (!isRetryable(err)) throw err;
      console.error("[pins] prompt batch failed; retrying styles individually", batches[i].map((s) => s.style.id), err instanceof Error ? err.message : err);
    }
    if (i < batches.length - 1) await sleep(BETWEEN_BATCH_DELAY_MS, signal);
  }

  // Добор по одному: спасает усечённый JSON и одиночные сбои.
  const missing = selected.filter((s) => !got.has(s.style.id));
  for (const s of missing) {
    if (signal?.aborted) throw abortError();
    try {
      for (const r of await callBatch(aiCtx, input, [s], AI_SINGLE_TIMEOUT_MS)) got.set(r.styleId, r.prompt);
    } catch (err) {
      if (!isRetryable(err)) throw err;
      console.error("[pins] prompt retry failed for style", s.style.id, err instanceof Error ? err.message : err);
    }
    await sleep(BETWEEN_BATCH_DELAY_MS, signal);
  }

  const out: AiPromptResult[] = [];
  for (const s of selected) {
    const prompt = got.get(s.style.id);
    if (prompt) out.push({ styleId: s.style.id, prompt });
  }
  return out;
}
