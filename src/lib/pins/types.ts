/**
 * Общие типы и константы сервиса Pinterest Pins.
 * Этапы прогона выполняет только воркер; Next.js ставит задачи и читает агрегаты.
 */

import { cleanGrowth, DEFAULT_GROWTH, type GrowthStep } from "@/lib/pins/schedule/growth";

export const PIN_STAGES = [
  "pages",
  "meta",
  "photos",
  "plan",
  "prompts",
  "images",
  "canvas",
  "moderation",
  "texts",
  "upload",
  "schedule",
  "ready",
] as const;
export type PinStage = (typeof PIN_STAGES)[number];

/** Этапы, которые можно поставить в очередь как задачу воркера. */
export const JOB_STAGES = ["noop", "meta", "photos", "plan", "prompts", "images", "canvas", "texts", "upload", "schedule", "previews"] as const;
export type JobStage = (typeof JOB_STAGES)[number];

export const PROJECT_SLUG = "pins";
export const SLOT_TEXT_MAIN = "text_main";
export const SLOT_TEXT_FAST = "text_fast";
export const SLOT_IMAGE_MAIN = "image_main";

/** Лимиты Pinterest на тексты пина. */
export const LIMITS = { title: 100, alt: 490, description: 500, descriptionWithTags: 350 } as const;
export const MAX_PINS_PER_DAY = 100;
/** Pinterest ставит по времени не больше 100 пинов в файле дня: всё сверх 100 в этот день публикуется сразу при загрузке файла. */
export const SCHEDULED_PER_DAY = 100;
/** Потолок пинов сайта в день при перераспределении и «вклинивании» (100 по времени + до 100 сразу; файл Pinterest — до 200 строк). */
export const MAX_DAY_PINS = 200;
/** Максимум статей (ссылок) в одном прогоне. */
export const MAX_RUN_PAGES = 3000;
export type BlogRecipe = { mode: "auto" | "all" | "none"; ai: number; canvas: number; photos: number };
// Canvas блогу по умолчанию выключен (пробный прогон 2026-10-29): фото наших статей — уже пины с надписями,
// Canvas режет их и надписи выходят обрубками («OOTHE DRY SCAL…»).
export const DEFAULT_BLOG: BlogRecipe = { mode: "auto", ai: 2, canvas: 0, photos: 2 };
const clampInt = (v: unknown, min: number, max: number, def: number): number => { const n = Math.floor(Number(v)); return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : def; };
export type ScheduleMode = "fixed" | "dates" | "growth" | "insert";
export const SCHEDULE_MODES: readonly ScheduleMode[] = ["fixed", "dates", "growth", "insert"];
export const asScheduleMode = (v: unknown): ScheduleMode => (SCHEDULE_MODES.includes(v as ScheduleMode) ? (v as ScheduleMode) : "fixed");
export const SCHEDULE = { windowDays: 30, perPagePerDay: 2, firstPinWindowDays: 3, stepMinDays: 2, stepMaxDays: 5, hourFrom: 8, hourTo: 21 } as const;

export type ModerationMode = "required" | "auto" | "sample";

/** Правило года: любое из слов (без учёта регистра, вхождение подстроки) → этот год. */
export type YearRule = { words: string[]; year: string };
export type YearRules = { enabled: boolean; rules: YearRule[] };
export const MAX_YEAR_RULES = 10;

/** Чистит правила года: слова без пустых, год из 4 цифр, правила без слов или года отбрасываются. */
export function cleanYearRules(v: unknown): YearRules {
  const o = (v && typeof v === "object" ? v : {}) as Partial<YearRules>;
  const rules = (Array.isArray(o.rules) ? o.rules : [])
    .map((r) => ({
      words: [...new Set((Array.isArray(r?.words) ? r.words : []).map((w) => String(w ?? "").trim().toLocaleLowerCase().slice(0, 60)).filter(Boolean))].slice(0, 30),
      year: /^\d{4}$/.test(String(r?.year ?? "")) ? String(r!.year) : "",
    }))
    .filter((r) => r.words.length && r.year)
    .slice(0, MAX_YEAR_RULES);
  return { enabled: !!o.enabled, rules };
}

export type ElementPercents = { season: number; year: number; number: number; cta: number; siteName: number; hashtags: number };
export const ELEMENT_KEYS: ReadonlyArray<keyof ElementPercents> = ["season", "year", "number", "cta", "siteName", "hashtags"];

export type PagesPeriod = "all" | "range" | "days";

/**
 * Откуда брать статьи для прогона: вставлять ссылки вручную или подтягивать
 * из WordPress по REST API (тип записей, категории, период публикации, лимит).
 */
export type PagesSource = {
  source: "manual" | "wp";
  postType: "posts" | "pages";
  /** Id категорий WordPress; excludeCategories — брать все, кроме этих. */
  categories: number[];
  excludeCategories: boolean;
  /** all — любые даты; range — с after по before; days — за последние N дней от запуска. */
  period: PagesPeriod;
  /** yyyy-mm-dd */
  after: string;
  before: string;
  days: number;
  limit: number;
  /** Не брать статьи, которые уже были в прогонах сайта. */
  skipUsed: boolean;
};

/**
 * Настройки пинов. Хранятся в двух местах одним и тем же типом:
 * - PinSite.recipe — уровень сайта в сервисе: наборы стилей (sets), язык/аудитория/цвет (text.language, audience, brandColor),
 *   публикация (publishing). Остальные поля там — только исторические значения.
 * - PinRun.settings — уровень прогона: источник статей (pages), сколько пинов (mix, photosMode, photoLinkPercent),
 *   тексты (percents, numberSource), расписание и модерация (schedule), доски (boards). Плюс снимок сайтовых полей.
 * Поля формы прогона подставляются из последнего прогона сайта (runDefaultsFrom), а не из сайта.
 */
export type Recipe = {
  pages: PagesSource;
  mix: { ai: number; photos: number; canvas: number; pinora: number };
  /**
   * Блоговые статьи (уровень прогона, 2026-10-29): mode — auto (по статье) | all (все статьи прогона блоговые) | none (все подборки);
   * свой набор пинов на статью: ai — блоговые ИИ-пины, canvas — блоговые Canvas, photos — сколько готовых фото-пинов
   * (вертикальные фото статьи в формате пина) публиковать как есть, все со ссылкой; Pinora блоговым статьям не делается.
   */
  blog: BlogRecipe;
  /**
   * Какие фото статьи брать: auto — для кулинарных статей только миниатюра записи из WordPress, для остальных фото из статьи;
   * sections — всегда фото из статьи (первое в каждом разделе H2); featured_only — всегда только миниатюра.
   * Старое значение "all" читается как auto.
   */
  photosMode: "auto" | "sections" | "featured_only";
  /** Какие фото статьи идут фото-пинами: random — случайные по всей статье; bottom — с конца статьи (последние разделы). */
  photosFrom?: "random" | "bottom";
  /** canvasStyleIds — утверждённые Canvas-стили каталога, выбранные напрямую; canvasSetIds — старые наборы (совместимость). */
  /** pinoraNiche — ниша Pinora: "auto" (по каждой статье) или id ниши (decor, nails, hair, outfit, cooking). */
  /** canvasPhotoCounts — допустимое число фото на Canvas-пине (1/2/3/4/6); пусто — любое, что умеет стиль. */
  /** aiSetWeights (25.12) — доли наборов при aiSplit: id набора → вес (3 и 1 при 4 пинах → 3 + 1). aiBatch (25.12) — картинки ИИ пакетами через OpenAI Batch API: до 24 часов, вдвое дешевле. */
  /** aiSplit (2026-12-04) — ИИ-пины статьи делятся поровну между всеми наборами прогона (4 пина, 2 набора → 2 + 2); иначе статья берёт один набор. */
  sets: { aiSetIds: string[]; canvasSetIds: string[]; canvasStyleIds: string[]; pinoraTypes: string[]; pinoraNiche: string; canvasPhotoCounts: number[]; aiSplit?: boolean; aiSetWeights?: Record<string, number>; aiBatch?: boolean };
  text: {
    language: string;
    /** Устаревшие поля (до percents): hashtags/variety/elements. Сохраняются для совместимости. */
    hashtags: boolean;
    variety: number;
    elements: { season: boolean; year: boolean; number: boolean; cta: boolean; siteName: boolean };
    /** Доля пинов (0–100), получающих элемент: сезон, год, число идей, призыв, имя сайта, хэштеги. */
    percents: ElementPercents;
    /** Откуда берётся «число идей»: по разделам статьи (первое фото в H2), по всем фото, или не считать. */
    numberSource: "sections" | "images" | "none";
    audience: "women" | "men" | "mix";
    brandColor?: string;
    /** Год на пинах и в текстах; пусто — текущий (с октября уже следующий). Уровень прогона. */
    year: string;
    /** Особые годы по словам: если ключ (или заголовок статьи) содержит слово правила — берётся год правила. Уровень прогона. */
    yearRules: YearRules;
    /** Имя сайта на пинах и в текстах; пусто — домен сайта (домен для ссылок или хост статьи). Уровень прогона. */
    siteName: string;
  };
  /** utm — дописывать UTM-метки к ссылкам пинов прогона (lib/pins/utm.ts). Уровень прогона. */
  publishing: { wpConnectionId: string | null; linkDomain: string; photoLinkPercent: number; utm?: boolean };
  /**
   * Расписание прогона: pinsPerDay — потолок на сайт в день; windowDays — окно; perPagePerDay — максимум пинов одной статьи в день;
   * firstPinWindowDays — первый пин статьи в первые N дней; stepMinDays/stepMaxDays — шаг между пинами одной статьи.
   */
  schedule: {
    /**
     * fixed — строго pinsPerDay в день (окно растёт само); dates — равномерно от startFrom до lastDate;
     * growth — «плавный рост» по ступеням growth (после последней — её норма);
     * insert — «вклинить в график»: pinsPerDay этого прогона в день поверх уже стоящих пинов сайта;
     * insertTotal > 0 — пины других прогонов с этих дней сдвигаются, чтобы в дне было не больше insertTotal.
     */
    dailyMode: ScheduleMode;
    growth: GrowthStep[];
    insertTotal: number;
    pinsPerDay: number; startFrom: "next_free_day" | string; lastDate: string;
    /** Режим fixed: > pinsPerDay — норма дня случайная от pinsPerDay до pinsPerDayMax («90–99 в день»); 0 — ровно pinsPerDay. */
    pinsPerDayMax: number;
    moderationMode: ModerationMode; samplePercent: number;
    /** Мягкие предпочтения раскладки (норма дня важнее): окно (только старое поле), пинов статьи в день, первый пин, шаг. */
    windowDays: number; perPagePerDay: number; firstPinWindowDays: number; stepMinDays: number; stepMaxDays: number;
    /** perPagePerDay — жёстко (владелец 23.11: «строго 1 пин на URL в день»): норма дня его не ломает, недобор уходит на следующие дни. */
    perPageStrict?: boolean;
  };
  /** minBoards (03.12, владелец): > 0 — статья обязательно в N разных досках, пины статьи раздаются по ним по кругу. 0 — как раньше (все пины в первую доску). */
  /** match (25.12) — прогон выбирает только из досок, в названии которых есть это слово (сезонные доски: «spring»). */
  /** upTo (27.12, владелец: «не все доски релевантные»): minBoards становится верхней границей — модель даёт от 1 до N только подходящих досок, добора по словам нет. */
  boards: { multiBoard: boolean; minBoards?: number; match?: string; upTo?: boolean };
};

export const DEFAULT_RECIPE: Recipe = {
  pages: { source: "manual", postType: "posts", categories: [], excludeCategories: false, period: "all", after: "", before: "", days: 30, limit: 100, skipUsed: true },
  mix: { ai: 3, photos: 4, canvas: 2, pinora: 0 },
  blog: DEFAULT_BLOG,
  photosMode: "auto",
  sets: { aiSetIds: [], canvasSetIds: [], canvasStyleIds: [], pinoraTypes: [], pinoraNiche: "auto", canvasPhotoCounts: [] },
  text: {
    language: "en",
    hashtags: true,
    variety: 60,
    elements: { season: true, year: true, number: true, cta: true, siteName: false },
    percents: { season: 60, year: 60, number: 60, cta: 60, siteName: 0, hashtags: 60 },
    numberSource: "sections",
    audience: "women",
    year: "",
    yearRules: { enabled: false, rules: [] },
    siteName: "",
  },
  publishing: { wpConnectionId: null, linkDomain: "", photoLinkPercent: 40 },
  schedule: { dailyMode: "fixed", pinsPerDay: 90, pinsPerDayMax: 0, startFrom: "next_free_day", lastDate: "", growth: DEFAULT_GROWTH, insertTotal: 0, moderationMode: "required", samplePercent: 20, windowDays: SCHEDULE.windowDays, perPagePerDay: SCHEDULE.perPagePerDay, firstPinWindowDays: SCHEDULE.firstPinWindowDays, stepMinDays: SCHEDULE.stepMinDays, stepMaxDays: SCHEDULE.stepMaxDays },
  boards: { multiBoard: false },
};

/** Снимок настроек прогона = рецепт + параметры запуска. */
/**
 * Резерв денег под прогон: оценка стоимости по ключам в момент запуска (`runEstimate`). Пока прогон идёт,
 * остаток резерва (оценка минус уже потраченное по ключу) считается «в работе» и вычитается из остатка на счёте
 * в оценке следующих прогонов — чтобы ночная пачка из десяти сайтов не разобрала один баланс по кругу.
 */
export type RunReservation = {
  at: string;
  totalUsd: number | null;
  byKey: Array<{ keyId: string; keyLabel: string; keyOwner?: string; providerSlug: string; providerName: string; costUsd: number }>;
};

export type RunSettings = Recipe & {
  siteName: string;
  siteSlug: string;
  seed: number;
  launchedAt: string;
  /** Резерв при запуске; у старых прогонов нет. */
  estimate?: RunReservation;
};

const pct = (v: unknown, def: number) => { const n = Number(v); return Number.isFinite(n) ? Math.max(0, Math.min(100, Math.round(n))) : def; };

/** Старые рецепты (переключатели + variety) переводятся в проценты по элементам. */
function mergeText(t: Partial<Recipe["text"]> | undefined): Recipe["text"] {
  const d = DEFAULT_RECIPE.text;
  const elements = { ...d.elements, ...(t?.elements ?? {}) };
  const variety = pct(t?.variety, d.variety);
  const hashtags = t?.hashtags ?? d.hashtags;
  const legacy: ElementPercents = {
    season: elements.season ? variety : 0, year: elements.year ? variety : 0, number: elements.number ? variety : 0,
    cta: elements.cta ? variety : 0, siteName: elements.siteName ? variety : 0, hashtags: hashtags ? variety : 0,
  };
  const pp = (t?.percents ?? {}) as Partial<ElementPercents>;
  const percents: ElementPercents = t?.percents
    ? { season: pct(pp.season, 0), year: pct(pp.year, 0), number: pct(pp.number, 0), cta: pct(pp.cta, 0), siteName: pct(pp.siteName, 0), hashtags: pct(pp.hashtags, 0) }
    : legacy;
  return {
    ...d, ...(t ?? {}), elements, variety, hashtags, percents,
    numberSource: t?.numberSource === "images" || t?.numberSource === "none" ? t.numberSource : "sections",
    year: /^\d{4}$/.test(String(t?.year ?? "")) ? String(t!.year) : "",
    yearRules: cleanYearRules(t?.yearRules),
    siteName: String(t?.siteName ?? "").trim().slice(0, 80),
  };
}

/** Число идей страницы по настройке рецепта. */
export function ideaCountFor(page: { sectionImageCount?: number | null; imageCount?: number | null }, text: Pick<Recipe["text"], "numberSource">): number {
  if (text.numberSource === "none") return 0;
  const sections = page.sectionImageCount ?? 0, images = page.imageCount ?? 0;
  return text.numberSource === "images" ? images || sections : sections || images;
}

const isoDay = (v: unknown) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : "");

function mergePages(p: Partial<PagesSource> | undefined): PagesSource {
  const d = DEFAULT_RECIPE.pages;
  const days = Number(p?.days), limit = Number(p?.limit);
  return {
    source: p?.source === "wp" ? "wp" : "manual",
    postType: p?.postType === "pages" ? "pages" : "posts",
    categories: Array.isArray(p?.categories) ? p!.categories.map(Number).filter((n) => Number.isInteger(n) && n > 0) : [],
    excludeCategories: p?.excludeCategories === true,
    period: p?.period === "range" || p?.period === "days" ? p.period : "all",
    after: isoDay(p?.after), before: isoDay(p?.before),
    days: Number.isFinite(days) ? Math.min(3650, Math.max(1, Math.round(days))) : d.days,
    limit: Number.isFinite(limit) ? Math.min(MAX_RUN_PAGES, Math.max(1, Math.round(limit))) : d.limit,
    skipUsed: p?.skipUsed !== false,
  };
}

/** Окно дат публикации по настройке источника: для «за последние N дней» считается от момента запуска. */
export function pagesDateWindow(p: PagesSource, now = new Date()): { after?: string; before?: string } {
  if (p.period === "range") return { after: p.after || undefined, before: p.before || undefined };
  if (p.period === "days") {
    const from = new Date(now.getTime() - p.days * 86_400_000);
    return { after: from.toISOString().slice(0, 10) };
  }
  return {};
}

/** Короткое описание источника статей для подсказок в интерфейсе. */
export function describePagesSource(p: PagesSource): string {
  if (p.source !== "wp") return "ссылки вручную";
  const parts = [p.postType === "pages" ? "страницы WordPress" : "записи WordPress"];
  if (p.categories.length) parts.push(`${p.excludeCategories ? "кроме" : "из"} ${p.categories.length} категорий`);
  if (p.period === "days") parts.push(`за последние ${p.days} дн.`);
  if (p.period === "range") parts.push(`${p.after ? "с " + p.after : ""}${p.before ? " по " + p.before : ""}`.trim());
  parts.push(`до ${p.limit}`);
  if (p.skipUsed) parts.push("без уже использованных");
  return parts.join(", ");
}

/** Поля уровня прогона из последнего прогона сайта поверх сайтовых полей; без прогонов — значения по умолчанию. */
export function runDefaultsFrom(siteRecipe: unknown, lastRunSettings: unknown | null): Recipe {
  const site = mergeRecipe(siteRecipe);
  const last = lastRunSettings ? mergeRecipe(lastRunSettings) : DEFAULT_RECIPE;
  return {
    ...site,
    pages: last.pages, mix: last.mix, blog: last.blog, photosMode: last.photosMode, photosFrom: last.photosFrom,
    // Число фото на Canvas-пине задаётся только в прогоне — берём из прошлого прогона, остальные наборы — из сайта.
    sets: { ...site.sets, canvasPhotoCounts: last.sets.canvasPhotoCounts },
    text: { ...site.text, percents: last.text.percents, numberSource: last.text.numberSource, hashtags: last.text.hashtags, variety: last.text.variety, elements: last.text.elements, year: last.text.year, yearRules: last.text.yearRules, siteName: last.text.siteName },
    publishing: { ...site.publishing, photoLinkPercent: last.publishing.photoLinkPercent, utm: !!last.publishing.utm },
    // «Вклинить» и «плавный рост» — разовые решения под конкретный прогон: следующий прогон начинается
    // со «строго N в день» (после роста — с нормой последней ступени), ступени запоминаются для формы.
    schedule: {
      ...last.schedule, startFrom: "next_free_day",
      ...(last.schedule.dailyMode === "insert" || last.schedule.dailyMode === "growth"
        ? { dailyMode: "fixed" as const, pinsPerDay: last.schedule.dailyMode === "growth" ? (last.schedule.growth.at(-1)?.perDay ?? last.schedule.pinsPerDay) : last.schedule.pinsPerDay, insertTotal: 0 }
        : {}),
    },
    boards: last.boards,
  };
}

/** Для этой статьи брать только миниатюру? (режим прогона + ниша статьи/сайта; кулинария — всегда миниатюра в режиме auto) */
export function featuredOnlyFor(mode: Recipe["photosMode"], pageNiche?: string | null, siteNiche?: string | null): boolean {
  if (mode === "featured_only") return true;
  if (mode === "sections") return false;
  return (pageNiche || siteNiche || "") === "cooking";
}

export function mergeRecipe(partial: unknown): Recipe {
  const p = (partial && typeof partial === "object" ? partial : {}) as Partial<Recipe>;
  const d = DEFAULT_RECIPE;
  return {
    pages: mergePages(p.pages),
    mix: { ...d.mix, ...(p.mix ?? {}) },
    blog: ((b) => ({ mode: b.mode === "all" || b.mode === "none" ? b.mode : "auto", ai: clampInt(b.ai, 0, 20, DEFAULT_BLOG.ai), canvas: clampInt(b.canvas, 0, 20, DEFAULT_BLOG.canvas), photos: clampInt(b.photos, 0, 20, DEFAULT_BLOG.photos) }))({ ...DEFAULT_BLOG, ...((p.blog as Partial<BlogRecipe> | undefined) ?? {}) }),
    photosMode: p.photosMode === "featured_only" || p.photosMode === "sections" ? p.photosMode : "auto",
    photosFrom: p.photosFrom === "bottom" ? "bottom" : "random",
    sets: {
      ...d.sets, ...(p.sets ?? {}),
      pinoraNiche: String((p.sets as Partial<Recipe["sets"]> | undefined)?.pinoraNiche || "auto"),
      canvasPhotoCounts: (Array.isArray((p.sets as Partial<Recipe["sets"]> | undefined)?.canvasPhotoCounts) ? (p.sets as Recipe["sets"]).canvasPhotoCounts : []).map(Number).filter((n) => [1, 2, 3, 4, 6].includes(n)),
    },
    text: mergeText(p.text),
    publishing: { ...d.publishing, ...(p.publishing ?? {}) },
    schedule: (() => {
      const ps = p.schedule as Partial<Recipe["schedule"]> | undefined;
      const growth = cleanGrowth(ps?.growth);
      const perDay = Number(ps?.pinsPerDay ?? d.schedule.pinsPerDay);
      const perDayMax = Math.min(100, Math.floor(Number(ps?.pinsPerDayMax) || 0));
      return { ...d.schedule, ...(ps ?? {}), dailyMode: asScheduleMode(ps?.dailyMode), lastDate: isoDay(ps?.lastDate), growth: growth.length ? growth : DEFAULT_GROWTH, insertTotal: Math.max(0, Math.min(MAX_DAY_PINS, Math.floor(Number(ps?.insertTotal) || 0))), pinsPerDayMax: perDayMax > perDay ? perDayMax : 0 };
    })(),
    boards: { ...d.boards, ...(p.boards ?? {}) },
  };
}
