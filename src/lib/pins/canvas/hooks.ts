/**
 * Тексты для Canvas-пинов («хуки»): порт supabase/functions/canvas-generate-hooks.
 *
 * Что сохранено из легаси: смысловое правило (заголовок = тот же запрос страницы,
 * расширенный LSI-словами), запрет цифр и годов (их подставляет шаблон, кроме цифр
 * из ключа/H1), пачки по 3 страницы, 4 параллельных запроса, 3 попытки, второй проход
 * по одной странице для «недобранных», фолбэк из заголовка страницы.
 * Что изменилось: заголовок ≤ 44 знаков (цель — 2–3 строки), без эмодзи, язык из входа,
 * обрезанные посреди фразы хуки («Styles For 4th Of») не допускаются: лишние слова снимаются
 * целиком вместе с повисшим предлогом, а хуки, которые пришлось резать, идут последними,
 * вызов идёт через aiChat (слот text_main), ключ выбирает портал — ротация на повторе
 * происходит сама, если предыдущий ключ отключён.
 */

import { aiChat, type AiCtx } from "@/lib/pins/ai/client";
import { AiError } from "@/lib/pins/ai/errors";
import { SLOT_TEXT_MAIN } from "@/lib/pins/types";
import { canvasLang, ctaMaxFor, langPack, type CanvasLangPack } from "./lang";

export interface HookPageInput {
  id: string;
  keyword: string;
  title: string;
  topic: string;
  niche: string;
  season?: string;
  ideaCount?: number;
}

export interface GenerateHooksInput {
  pages: HookPageInput[];
  language: string;
  audience: string;
  perPage: number;
}

export interface CanvasHook {
  title: string;
  kicker?: string;
  cta?: string;
  /** 1–2 слова подряд из title — главная конкретика темы; шаблон выделяет их акцентным цветом. */
  focus?: string;
  /** Тот же заголовок в форме после числа 5+ («28 stylizacji…», «28 образів…») — только польский и украинский. */
  titleNum?: string;
  /** focus в той форме, в какой он стоит в titleNum. */
  focusNum?: string;
}

export interface GenerateHooksOptions {
  signal?: AbortSignal;
}

export const HOOK_TITLE_MAX = 44;
export const HOOK_KICKER_MAX = 22;
export const HOOK_CTA_MAX = 18;

const BATCH = 3;
const CONCURRENCY = 4;
const ATTEMPTS = 3;
const CALL_TIMEOUT_MS = 30_000;

/* ---------- чистка текста ---------- */

const EMOJI_RE = /\p{Extended_Pictographic}|️|‍|[\u{1F1E6}-\u{1F1FF}]/gu;

/** Служебные слова, на которые заголовок заканчиваться не должен (en/ru/uk/de/fr/es). */
const DANGLING_RE = /\s+(?:for|of|and|or|with|to|the|a|an|in|on|at|by|from|your|that|this|into|и|в|во|на|с|со|для|из|к|ко|по|от|о|об|у|за|до|при|про|та|і|й|з|із|зі|до|для|під|над|при|und|mit|für|von|zu|der|die|das|et|de|du|des|pour|avec|y|con|para|el|la|los|las)$/iu;

function stripDangling(s: string): string {
  let out = s;
  for (let i = 0; i < 3; i++) {
    const next = out.replace(DANGLING_RE, "").replace(/[\s,:;—–-]+$/, "").trim();
    if (next === out) break;
    out = next;
  }
  return out;
}

function clean(s: unknown, max: number): string {
  const base = String(s ?? "")
    .replace(EMOJI_RE, "")
    .replace(/[«»"“”]/g, "")
    .replace(/\s{2,}/g, " ")
    .replace(/[.!]+$/, "")
    .trim();
  if (base.length <= max) return stripDangling(base);
  // Режем по границе слова и снимаем повисший предлог, чтобы не оставлять обрубков фразы.
  const cut = base.slice(0, max + 1);
  const sp = cut.lastIndexOf(" ");
  // Слово посреди не режем никогда («Fine Hair Transformati»): лучше короче на слово.
  return stripDangling((sp > 0 ? cut.slice(0, sp) : base.slice(0, max)).replace(/[\s,:;—–-]+$/, "").trim());
}

/** Слова сезонов на языках пинов. Сезон на пине — только если он есть в ключе страницы. */
const SEASON_RE = /(?<!\p{L})(?:winter|spring|summer|fall|autumn(?:al)?|зим\p{L}*|весн\p{L}*|весен\p{L}*|весін\p{L}*|лето|летн\p{L}*|літо|літн\p{L}*|осен\p{L}*|осін\p{L}*|frühling|sommer|herbst|hiver|printemps|été|automne|invierno|primavera|verano|otoño|inverno|estate|autunno|verão|outono|zim[aoyę]\p{L}*|wiosn\p{L}*|lato|letni\p{L}*|jesie\p{L}*)(?!\p{L})/giu;

function stripSeason(s: string): string {
  return stripDangling(s.replace(SEASON_RE, " ").replace(/\s{2,}/g, " ").replace(/^[\s,:;—–-]+|[\s,:;—–-]+$/g, "").trim());
}

/** Есть ли сезон в ключе страницы (поле season или сезонное слово в ключе/заголовке). */
export function pageHasSeason(p: { season?: string | null; keyword?: string | null; title?: string | null }): boolean {
  return !!p.season || new RegExp(SEASON_RE.source, "iu").test(`${p.keyword ?? ""} ${p.title ?? ""}`);
}

/**
 * Заголовок со словом сезона. Многие макеты берут из надзаголовка только год, поэтому сезон, стоящий
 * лишь в надзаголовке, на пине не виден: если в заголовке сезона нет — ставим его перед ключом страницы
 * («Cute Bunny Nails» → «Cute Spring Bunny Nails»), а если ключа в заголовке нет — в конец («… for Spring») или, для других языков, в начало.
 */
export function withSeason(title: string, season: string, keyword?: string | null): string {
  const t = (title || "").trim(), s = (season || "").trim();
  if (!t || !s) return t;
  if (new RegExp(SEASON_RE.source, "iu").test(t)) return t;
  const word = s.charAt(0).toLocaleUpperCase() + s.slice(1);
  const kw = (keyword || "").trim();
  if (kw) {
    const i = t.toLocaleLowerCase().indexOf(kw.toLocaleLowerCase());
    if (i >= 0 && (i === 0 || /\s/.test(t[i - 1]))) return `${t.slice(0, i)}${word} ${t.slice(i)}`;
  }
  // Английский заголовок без ключа: «Adorable Bunny Looks for Spring» читается естественнее, чем сезон в начале.
  return /^(spring|summer|fall|autumn|winter)$/i.test(s) ? `${t} for ${word}` : `${word} ${t}`;
}

/** Хук без сезонных слов, если у страницы сезона нет (и для уже сохранённых хуков). */
export function seasonSafeHook(h: CanvasHook, keepSeason: boolean): CanvasHook {
  if (keepSeason) return h;
  const title = stripSeason(h.title);
  const kicker = h.kicker ? stripSeason(h.kicker) : "";
  const cta = h.cta ? stripSeason(h.cta) : "";
  const t = title.split(" ").length >= 2 ? title : h.title;
  const focus = h.focus && focusIn(t, h.focus) ? h.focus : "";
  const tn = h.titleNum ? stripSeason(h.titleNum) : "";
  const titleNum = tn && tn.split(" ").length >= 2 ? tn : t === h.title ? h.titleNum ?? "" : "";
  const focusNum = titleNum && h.focusNum && focusIn(titleNum, h.focusNum) ? h.focusNum : "";
  return { title: t, ...(kicker ? { kicker } : {}), ...(cta ? { cta } : {}), ...(focus ? { focus } : {}), ...(titleNum ? { titleNum } : {}), ...(focusNum ? { focusNum } : {}) };
}

/** focus годится, если это 1–2 слова подряд из заголовка и не весь заголовок. */
export function focusIn(title: string, focus: string): boolean {
  const norm = (x: string) => x.toLocaleLowerCase().replace(/[^\p{L}\p{N}\s'-]/gu, "").split(/\s+/).filter(Boolean);
  const t = norm(title), f = norm(focus);
  if (!f.length || f.length > 2 || f.length >= t.length) return false;
  for (let i = 0; i + f.length <= t.length; i++) if (f.every((w, j) => t[i + j] === w)) return true;
  return false;
}

/**
 * Заголовок, который плохо читается на шаблоне: после цифры («25 Elevate Your…») и как подпись к фото.
 * Начало с глагола-призыва, двоеточие, обращение к читателю. Такие варианты идут в хвост списка.
 */
const WEAK_TITLE_RE = /^(?:get|try|elevate|transform|discover|find|make|create|explore|upgrade|rock|shop|master|style|embrace|unlock|steal|say|meet|go|add|give|wear|keep|let)\b|:|\byou(?:r|'ll|’ll)?\b/i;
/** Слова в призыве, которые обещают то, чего на странице нет (покупка, урок) или звучат как реклама. */
const BAD_CTA_RE = /\b(?:click|tap|shop|buy|tutorial|order|subscribe|sign up|download)\b/i;

/** Пришлось ли резать текст (длиннее лимита). */
function wasCut(s: unknown, max: number): boolean {
  return String(s ?? "").replace(EMOJI_RE, "").replace(/[«»"“”]/g, "").replace(/\s{2,}/g, " ").replace(/[.!]+$/, "").trim().length > max;
}

/** Цифры в текст не пускаем: число идей и год подставляет движок шаблона.
 *  Исключение: цифры из ключевого слова/заголовка (возраст «Over 40», размер) сохраняем. */
function stripDigits(s: string, allowed: readonly string[]): string {
  const keep = new Set(allowed);
  return s
    .replace(/\d+/g, (digit) => (keep.has(digit) ? digit : " "))
    .replace(/\s{2,}/g, " ")
    .replace(/^[\s:—–-]+|[\s:—–-]+$/g, "")
    .trim();
}

/** Цифры, встречающиеся в ключевом слове или заголовке страницы. */
function keywordDigits(...parts: Array<string | undefined>): string[] {
  const found = new Set<string>();
  for (const p of parts) for (const m of String(p ?? "").matchAll(/\d+/g)) found.add(m[0]);
  return Array.from(found).sort((a, b) => b.length - a.length);
}

/* ---------- промт ---------- */

function systemPrompt(language: string, audience: string, perPage: number): string {
  return [
    `Ти — копірайтер Pinterest-пінів. Пишеш ТІЛЬКИ мовою: ${language}.`,
    audience ? `Аудиторія сайту: ${audience}.` : "",
    `Для кожної сторінки дай ${perPage} варіантів тексту для картинки піна.`,
    "Тематика сайту і ніша вказані у кожній сторінці (поля topic, niche).",
    "ГОЛОВНЕ ПРАВИЛО СМИСЛУ: кожен заголовок — це той самий запит сторінки, лише трохи розширений",
    "LSI-словами і тематичними ключами (синоніми, уточнення, аудиторія, привід, довжина/тип).",
    "СЕЗОН: згадуй сезон (осінь, зима, весна, літо) ТІЛЬКИ якщо поле season сторінки непорожнє — і тільки цей сезон.",
    "Якщо season порожнє — жодних сезонів ні в title, ні в kicker, ні в cta.",
    "Заборонено підміняти тему або звужувати її до іншого підвиду: якщо стаття про «короткі стрижки»,",
    "не можна писати «стрижка піксі», «каре» чи будь-який інший конкретний підвид, якого немає в keyword/title.",
    "Ключове слово (або його очевидний синонім/словоформа) має бути присутнє в кожному title.",
    "Не додавай фактів, яких немає в keyword/title (бренди, імена, конкретні техніки, ціни, локації).",
    "Варіанти різняться формулюванням і акцентом, а не темою.",
    "Правила форми:",
    `- title: 3-5 слів, ідеально до 32 знаків, СУВОРО до ${HOOK_TITLE_MAX - 4} знаків разом із пробілами (читається у 2-3 короткі рядки), закінчена фраза; БЕЗ крапки в кінці, без лапок і двокрапок. Довші за ліміт варіанти будуть відкинуті — краще коротше.`,
    "- title — це НАЗИВНА фраза (про що добірка), яка природно читається після числа: «25 <title>» і як підпис до фото.",
    "  НЕ починай із дієслова чи заклику (Get, Try, Elevate, Transform, Discover, Find, Rock), не звертайся до читача",
    "  (you, your, you'll love) і не додавай порожніх хвостів (for women, for you, for any look, to try), якщо їх немає в keyword.",
    "- Ключову фразу зберігай ЦІЛОЮ і в тому ж порядку слів; додавай 1-2 слова до або після неї. Не замінюй слова ключа синонімами.",
    "  Якщо ключ уже закінчується на Ideas / Designs / Inspiration / Styles / Looks — додавай слово лише ПЕРЕД ключем, без ще одного іменника в кінці (не «Deck Ideas Inspiration», не «Design Ideas Layouts»).",
    "- Перше слово у варіантів однієї сторінки має бути РІЗНИМ. Затерті прикметники (Chic, Stylish, Elegant, Stunning, Trendy,",
    "  Modern, Beautiful, Gorgeous) — не більше ОДНОГО на сторінку. Інші варіанти будуй так: сам ключ + Ideas / Inspiration / Looks;",
    "  або ключ + конкретне слово ніші, яке не звужує тему (Easy, Simple, Everyday, Classy, Cozy, Bold, Minimal, Cute, Best, Fresh).",
    "- Усі значущі слова title — з великої літери (Title Case).",
    "- Жодних емодзі та спецсимволів у жодному полі.",
    "- СУВОРО ЗАБОРОНЕНО використовувати будь-які цифри та роки в title, kicker, cta",
    "  (кількість ідей і рік підставляє шаблон автоматично). Не пиши «7 ідей», «2025» тощо.",
    "- ВИНЯТОК: цифри, що вже є в keyword/title сторінки (вік «Over 40», розмір, номер моделі),",
    "  ЗБЕРІГАЙ у title обов'язково — це частина теми, а не лічильник ідей.",
    `- kicker: рубрика з 1-2 ЦІЛИХ слів, до ${HOOK_KICKER_MAX - 4} знаків (сезон — лише якщо season непорожнє), теж у межах теми, без цифр; не повторює title дослівно.`,
    `- cta: 2-3 слова, до ${HOOK_CTA_MAX} знаків: заклик подивитися добірку. У варіантів однієї сторінки cta РІЗНІ; частину прив'язуй до теми (See The Nails, View Hairstyles, Browse The Rooms, More Outfit Ideas), частину бери загальні (Get Inspired, See All Ideas, Save For Later).`,
    "  Заборонено в cta: click, tap, shop, buy, tutorial, download — сторінка нічого не продає і не є уроком.",
    "- focus: 1-2 слова ПІДРЯД із title (точно як у title), які несуть головну конкретику теми — колір, форму, предмет, стиль",
    "  («Cherry Red», «French Tip», «Farmhouse», «Fine Line»). Не загальні слова (Ideas, Looks, Chic, Best) і не весь ключ цілком, якщо в ньому більше двох слів. Шаблон виділить їх кольором.",
    "- Не повторювати назву бренду або домен у тексті.",
    "- Не дублювати однакові заголовки між варіантами.",
    'Формат відповіді — суворо JSON: {"results":[{"id":"<id сторінки>","hooks":[{"title":"","kicker":"","cta":"","focus":""}]}]}',
  ].filter(Boolean).join("\n");
}

/** Примеры формы «после числа» для языков, где существительное меняет падеж. */
const NUMBER_EXAMPLES: Record<string, string> = {
  pl: "«Stylizacje ze szpilkami» → «stylizacji ze szpilkami»; «Modne fryzury bob» → «modnych fryzur bob»; «Krótkie okrągłe paznokcie» → «krótkich okrągłych paznokci»",
  uk: "«Образи на підборах» → «образів на підборах»; «Модні зачіски каре» → «модних зачісок каре»; «Короткі овальні нігті» → «коротких овальних нігтів»",
};

/** Промт для языков со словарём (canvas/lang.ts): те же правила смысла, форма — по нормам языка. */
function systemPromptLang(pk: CanvasLangPack, code: string, audience: string, perPage: number, ctaMax: number): string {
  const num = pk.numberCase ? NUMBER_EXAMPLES[code] : "";
  return [
    `Ти — копірайтер Pinterest-пінів. Пишеш ТІЛЬКИ мовою: ${pk.name}.`,
    "Тексти мають звучати так, як пише носій цієї мови: природно, граматично правильно, з усіма діакритичними знаками, без кальок з англійської.",
    "Англійські слова — лише ті, що вже є в keyword/title сторінки або давно звичні в цій мові (look, outfit, mix).",
    audience ? `Аудиторія сайту: ${audience}.` : "",
    `Для кожної сторінки дай ${perPage} варіантів тексту для картинки піна.`,
    "Тематика сайту і ніша вказані у кожній сторінці (поля topic, niche).",
    "ГОЛОВНЕ ПРАВИЛО СМИСЛУ: кожен заголовок — це той самий запит сторінки, лише трохи розширений",
    "LSI-словами і тематичними ключами (синоніми, уточнення, аудиторія, привід, довжина/тип).",
    "СЕЗОН: згадуй сезон ТІЛЬКИ якщо поле season сторінки непорожнє — і тільки цей сезон.",
    "Якщо season порожнє — жодних сезонів ні в title, ні в kicker, ні в cta.",
    "Заборонено підміняти тему або звужувати її до іншого підвиду, якого немає в keyword/title.",
    "Ключове слово (або його словоформа) має бути присутнє в кожному title.",
    "Не додавай фактів, яких немає в keyword/title (бренди, імена, конкретні техніки, ціни, локації).",
    "Варіанти різняться формулюванням і акцентом, а не темою.",
    "Правила форми:",
    `- title: 3-6 слів, ідеально до 34 знаків, СУВОРО до ${HOOK_TITLE_MAX - 4} знаків разом із пробілами (читається у 2-3 короткі рядки), закінчена фраза; БЕЗ крапки в кінці, без лапок і двокрапок. Довші за ліміт варіанти будуть відкинуті — краще коротше.`,
    "- title — це НАЗИВНА фраза у МНОЖИНІ (про що добірка): починається з іменника або з прикметника при іменнику і природно читається як підпис до фото та після числа («25 <title>»).",
    "  НЕ починай із дієслова чи заклику, не звертайся до читача (ти, ви, твій, ваш) і не додавай порожніх хвостів, яких немає в keyword.",
    "- Ключову фразу зберігай ЦІЛОЮ; порядок слів і відмінки — як вимагає граматика мови. Додавай 1-2 слова до або після неї.",
    `- Перше слово у варіантів однієї сторінки має бути РІЗНИМ. Затерті прикметники (${pk.worn.join(", ")}) — не більше ОДНОГО на сторінку.`,
    `  Інші варіанти будуй так: сам ключ + ${pk.nouns.join(" / ")}; або ключ + слово, яке не звужує тему (${pk.adjectives.join(", ")}) — узгоджуй рід, число й відмінок.`,
    `- ${pk.caseRule}`,
    "- Жодних емодзі та спецсимволів у жодному полі.",
    "- СУВОРО ЗАБОРОНЕНО використовувати будь-які цифри та роки в title, kicker, cta",
    "  (кількість ідей і рік підставляє шаблон автоматично).",
    "- ВИНЯТОК: цифри, що вже є в keyword/title сторінки (вік, розмір, номер моделі),",
    "  ЗБЕРІГАЙ у title обов'язково — це частина теми, а не лічильник ідей.",
    `- kicker: рубрика з 1-2 ЦІЛИХ слів, до ${HOOK_KICKER_MAX - 4} знаків (сезон — лише якщо season непорожнє), теж у межах теми, без цифр; не повторює title дослівно.`,
    `- cta: 2-4 слова, до ${ctaMax} знаків: заклик подивитися добірку. У варіантів однієї сторінки cta РІЗНІ; частину прив'язуй до теми (${pk.cta.topic.join(", ")}), частину бери загальні (${pk.cta.general.join(", ")}).`,
    "  Заборонено в cta: заклики клікнути, натиснути, купити, замовити, підписатися, завантажити і слова «магазин», «урок» — сторінка нічого не продає і не є уроком.",
    `- focus: 1-2 слова ПІДРЯД із title (точно як у title, у тій самій формі), які несуть головну конкретику теми — колір, форму, предмет, стиль («${pk.focus.join("», «")}»).`,
    `  Не загальні слова (${pk.nouns.join(", ")}) і не весь ключ цілком, якщо в ньому більше двох слів. Шаблон виділить їх кольором.`,
    num ? `- title_num: ТОЙ САМИЙ title у формі, граматично правильній після числівника 5 і більше (родовий відмінок множини), щоб читалося «28 <title_num>»: ${num}.` : "",
    num ? "  Змінюються лише головний іменник і узгоджені з ним прикметники; решта слів — без змін. Якщо title уже починається з цифри або не змінюється — повтори title." : "",
    num ? "- focus_num: focus у тій формі, в якій він стоїть у title_num (1-2 слова підряд із title_num)." : "",
    "- Не повторювати назву бренду або домен у тексті.",
    "- Не дублювати однакові заголовки між варіантами.",
    num
      ? 'Формат відповіді — суворо JSON: {"results":[{"id":"<id сторінки>","hooks":[{"title":"","title_num":"","kicker":"","cta":"","focus":"","focus_num":""}]}]}'
      : 'Формат відповіді — суворо JSON: {"results":[{"id":"<id сторінки>","hooks":[{"title":"","kicker":"","cta":"","focus":""}]}]}',
  ].filter(Boolean).join("\n");
}

/** Модель написала каждое слово с заглавной (английская привычка) — возвращаем регистр языка. */
function fixCase(title: string, code: string, pk: CanvasLangPack): string {
  const words = title.split(" ");
  const long = words.filter((w) => w.length > 3 && /^\p{L}/u.test(w));
  if (words.length < 3 || long.length < 2 || !long.every((w) => /^\p{Lu}/u.test(w))) return title;
  const small = new Set(pk.dangling);
  return words.map((w, i) => {
    if (i === 0 || /\d/.test(w) || /\p{Lu}/u.test(w.slice(1))) return w;
    // Немецкий: существительные остаются с заглавной, строчными делаем только служебные слова.
    if (code === "de") return small.has(w.toLocaleLowerCase()) ? w.toLocaleLowerCase() : w;
    return w.toLocaleLowerCase();
  }).join(" ");
}

function userPayload(chunk: HookPageInput[]): string {
  return JSON.stringify(chunk.map((p) => ({
    id: p.id,
    title: p.title || "",
    keyword: p.keyword || "",
    topic: p.topic || "",
    niche: p.niche || "",
    season: p.season || "",
    ideas: p.ideaCount ?? null,
  })));
}

/* ---------- разбор ответа ---------- */

type RawHook = { title?: unknown; kicker?: unknown; cta?: unknown; focus?: unknown; title_num?: unknown; focus_num?: unknown };
type RawRow = { id?: unknown; hooks?: unknown };

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function parseResults(json: unknown): RawRow[] {
  if (!isRecord(json)) return [];
  const arr = json.results;
  return Array.isArray(arr) ? arr.filter(isRecord) : [];
}

function toHooks(row: RawRow, src: HookPageInput, language = ""): CanvasHook[] {
  const code = canvasLang(language), pk = langPack(language), ctaMax = ctaMaxFor(language, HOOK_CTA_MAX);
  // Служебные слова языка, на которые текст не должен обрываться.
  const dang = pk ? new RegExp(`\\s+(?:${pk.dangling.join("|")})$`, "iu") : null;
  const tidy = (x: string) => { let o = x; if (dang) for (let i = 0; i < 3; i++) { const n = o.replace(dang, "").replace(/[\s,:;—–-]+$/, "").trim(); if (n === o) break; o = n; } return o; };
  const allow = keywordDigits(src.keyword, src.title);
  // Сезона нет в ключе — сезонные слова модели снимаем (кроме тех, что есть в самом ключе/заголовке).
  const keepSeason = pageHasSeason(src);
  const noSeason = (s: string) => (keepSeason ? s : stripSeason(s));
  const list = Array.isArray(row.hooks) ? row.hooks.filter(isRecord) : [];
  const out: Array<CanvasHook & { cut: boolean }> = [];
  const seen = new Set<string>();
  for (const h of list as RawHook[]) {
    const title0 = noSeason(stripDigits(clean(h.title, HOOK_TITLE_MAX), allow));
    const title = pk && code ? fixCase(wasCut(h.title, HOOK_TITLE_MAX) ? tidy(title0) : title0, code, pk) : title0;
    if (!title || title.split(" ").length < 2 || seen.has(title.toLowerCase())) continue;
    seen.add(title.toLowerCase());
    const kicker = noSeason(stripDigits(clean(h.kicker, HOOK_KICKER_MAX), allow));
    const ctaRaw = stripDigits(clean(h.cta, ctaMax), allow);
    // Призыв «купить/кликнуть/урок» допустим, только если это слово есть в самом ключе страницы.
    const badCta = pk ? null : BAD_CTA_RE.exec(ctaRaw);
    const badLang = !!pk && pk.badCta.test(ctaRaw) && !pk.badCta.test(`${src.keyword} ${src.title}`);
    const cta = badLang || (badCta && !new RegExp(`\\b${badCta[0]}`, "i").test(`${src.keyword} ${src.title}`)) ? "" : ctaRaw;
    const focusRaw = clean(h.focus, 24);
    const focus = focusRaw && focusIn(title, focusRaw) ? focusRaw : "";
    // Слабый заголовок (призыв, двоеточие, обращение), которого нет в самом ключе, — в хвост, как и резаный.
    const weakRe = pk ? pk.weakTitle : WEAK_TITLE_RE;
    const weak = weakRe.test(title) && !weakRe.test(src.keyword);
    // Форма «после числа» (польский, украинский): та же фраза, поэтому число слов должно совпасть; резаную не берём.
    const tnRaw = pk?.numberCase && code && !wasCut(h.title_num, HOOK_TITLE_MAX + 6) ? fixCase(noSeason(stripDigits(clean(h.title_num, HOOK_TITLE_MAX + 6), allow)), code, pk) : "";
    const titleNum = tnRaw && tnRaw.split(" ").length === title.split(" ").length && !wasCut(h.title, HOOK_TITLE_MAX) ? tnRaw : "";
    const fnRaw = titleNum ? clean(h.focus_num, 28) : "";
    const focusNum = fnRaw && focusIn(titleNum, fnRaw) ? fnRaw : "";
    out.push({ title, ...(kicker ? { kicker } : {}), ...(cta ? { cta } : {}), ...(focus ? { focus } : {}), ...(titleNum ? { titleNum } : {}), ...(focusNum ? { focusNum } : {}), cut: wasCut(h.title, HOOK_TITLE_MAX) || weak });
  }
  // Целые хуки вперёд, резаные — в хвост (их возьмут, только если целых не хватило).
  return out.sort((a, b) => Number(a.cut) - Number(b.cut)).map(({ cut: _c, ...h }) => h);
}

const sleep = (ms: number, signal?: AbortSignal) => new Promise<void>((resolve) => {
  const t = setTimeout(resolve, ms);
  signal?.addEventListener("abort", () => { clearTimeout(t); resolve(); }, { once: true });
});

/* ---------- основной вызов ---------- */

export async function generateHooks(
  ctx: AiCtx,
  input: GenerateHooksInput,
  opts: GenerateHooksOptions = {},
): Promise<Map<string, CanvasHook[]>> {
  const signal = opts.signal ?? ctx.signal;
  const aiCtx: AiCtx = { ...ctx, signal };
  const perPage = Math.max(1, Math.min(5, Math.floor(input.perPage) || 1));
  const pack = langPack(input.language), code = canvasLang(input.language);
  const system = pack && code
    ? systemPromptLang(pack, code, input.audience || "", perPage, ctaMaxFor(input.language, HOOK_CTA_MAX))
    : systemPrompt(input.language || "українська", input.audience || "", perPage);
  const results = new Map<string, CanvasHook[]>();
  const errors: string[] = [];

  async function runChunk(chunk: HookPageInput[]): Promise<void> {
    const user = userPayload(chunk);
    for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
      if (signal?.aborted) return;
      try {
        const res = await aiChat(aiCtx, SLOT_TEXT_MAIN, {
          system, user, json: true, temperature: 0.8, maxTokens: 4000, timeoutMs: CALL_TIMEOUT_MS,
        });
        for (const row of parseResults(res.json)) {
          const id = String(row.id ?? "");
          const src = chunk.find((p) => p.id === id);
          if (!src) continue;
          const hooks = toHooks(row, src, input.language);
          if (hooks.length && hooks.length >= (results.get(id)?.length ?? 0)) results.set(id, hooks.slice(0, perPage));
        }
        return;
      } catch (e) {
        if (e instanceof AiError && e.cls.kind === "fatal_run") throw e;
        if (e instanceof AiError && e.cls.kind === "permanent") { errors.push(e.message); return; }
        if (attempt === ATTEMPTS - 1) errors.push(e instanceof Error ? e.message : String(e));
        else await sleep(1200 * (attempt + 1), signal);
      }
    }
  }

  async function runPool(list: HookPageInput[], size: number): Promise<void> {
    const chunks: HookPageInput[][] = [];
    for (let i = 0; i < list.length; i += size) chunks.push(list.slice(i, i + size));
    let cursor = 0;
    const workers = Array.from({ length: Math.min(CONCURRENCY, chunks.length) }, async () => {
      while (cursor < chunks.length && !signal?.aborted) {
        const chunk = chunks[cursor++];
        await runChunk(chunk);
      }
    });
    await Promise.all(workers);
  }

  // 1-й проход — пачками, параллельно.
  await runPool(input.pages, BATCH);
  // 2-й проход — добираем страницы, где вариантов меньше запрошенного.
  const incomplete = input.pages.filter((p) => (results.get(p.id)?.length ?? 0) < perPage);
  if (incomplete.length && !signal?.aborted) await runPool(incomplete, 1);

  // Прервано пользователем или перезапуском: не подменять хуки заглушками.
  if (signal?.aborted) throw signal.reason instanceof Error ? signal.reason : new Error("aborted");
  // Фолбэк: страницы без хуков получают заголовок/ключ страницы.
  for (const p of input.pages) {
    if (results.get(p.id)?.length) continue;
    const base = (p.title || p.keyword || "").trim();
    if (!base) continue;
    const allow = keywordDigits(p.keyword, p.title);
    const kicker = stripDigits(clean(p.season || p.topic || "", HOOK_KICKER_MAX), allow);
    results.set(p.id, [{ title: stripDigits(clean(base, HOOK_TITLE_MAX), allow), ...(kicker ? { kicker } : {}) }]);
  }

  if (errors.length && results.size === 0) throw new Error(`Хуки не сгенерированы: ${errors[0]}`);
  return results;
}
