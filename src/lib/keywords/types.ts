/** Подбор ключей Pinterest: константы и общие типы. Инструмент — проект `keywords`, страницы /pinterest/keywords. */

export const KEYWORDS = "keywords";

/** Порог частотности по умолчанию (аудитория Ads Manager US/мес). */
export const MIN_VOLUME = 3000;

export const NICHES = [
  { key: "nails", label: "Ногти", scenario: "2" },
  { key: "hair", label: "Волосы", scenario: "5" },
  { key: "outfits", label: "Одежда", scenario: "7" },
  /** Декор-ключи из «Темы 2027»/Decor, загружены 07.11.2026 только с частотностью (scripts/keywords/import-decor.ts). */
  { key: "interior", label: "Интерьер", scenario: "" },
  /** Пулы ручного сбора, загружены 15.12.2026 (scripts/keywords/import-pools.ts). */
  { key: "outdoor", label: "Outdoor", scenario: "9" },
  { key: "tattoo", label: "Тату", scenario: "18" },
  { key: "wedding", label: "Свадьба", scenario: "" },
] as const;

export const AUDIENCES = [
  { key: "women", label: "Женские" },
  { key: "men", label: "Мужские" },
  { key: "kids", label: "Детские" },
  { key: "unisex", label: "Унисекс" },
  { key: "couple", label: "Парные" },
] as const;
export const audienceLabel = (k: string) => AUDIENCES.find((n) => n.key === k)?.label ?? "—";

export const POOLS = [
  { key: "evergreen", label: "Evergreen" },
  { key: "spring", label: "Весна" },
  /** 29.12.2026: 100 тем мужской весны под статьи (keyword-data/spring27/men_spring100.py). */
  { key: "spring-men", label: "Весна мужская · 100 под статьи" },
  /** 29.12.2026: 100 тем детской весны под статьи (keyword-data/spring27/kids_spring100.py). */
  { key: "spring-kids", label: "Весна детская · 100 под статьи" },
  { key: "outdoor", label: "Outdoor" },
  { key: "tattoo", label: "Тату" },
  { key: "wedding", label: "Свадьба" },
  { key: "men", label: "Мужская" },
  { key: "kids", label: "Детская" },
] as const;
/** Вкладки пула «Весна» (женский пул 2027 от 23.12.2026): значение — KwKeyword.kwType. */
export const SPRING_TABS = [
  { key: "word", label: "Со словом Spring", kwType: "Spring 2027: со словом Spring", hint: "Spring стоит в заголовке статьи; запрос в Pinterest прежний" },
  { key: "peak", label: "Без слова Spring · весенний пик", kwType: "Spring 2027: без слова, весенний пик", hint: "По кривой Pinterest Trends спрос весной выше среднего за год на 30 % и больше" },
] as const;
/** Вкладка пула Evergreen: темы, которых в пуле не было (весенний прирост меньше 30 % — не сезонные). */
export const EVERGREEN_TABS = [
  { key: "new", label: "Новая семантика 2027", kwType: "Evergreen 2027: новая семантика", hint: "Добавлено 23.12.2026: темы из Метрики и добор цвета волос, которых в Evergreen не было; спрос ровный весь год" },
] as const;
export const poolLabel = (k: string) => k.split(",").filter(Boolean).map((x) => POOLS.find((n) => n.key === x)?.label ?? x).join(", ");

export const VOL_CLASSES = [
  { key: "hf", label: "ВЧ", hint: "от 10 000" },
  { key: "mf", label: "СЧ", hint: "3 000–10 000" },
  { key: "lf", label: "НЧ", hint: "до 3 000" },
] as const;
export const volClassOf = (demand: number | null | undefined) => (demand == null || demand <= 0 ? "" : demand >= 10000 ? "hf" : demand >= 3000 ? "mf" : "lf");
export const volClassLabel = (k: string) => VOL_CLASSES.find((n) => n.key === k)?.label ?? "—";

export const WORK_KINDS = [
  { key: "list", label: "Подборка" },
  { key: "mashup", label: "Мешап" },
  { key: "blog", label: "Блог" },
] as const;
export const workKindLabel = (k: string) => WORK_KINDS.find((n) => n.key === k)?.label ?? k;
export type Niche = (typeof NICHES)[number]["key"];
export const nicheLabel = (k: string) => NICHES.find((n) => n.key === k)?.label ?? "—";
/** Сценарий запуска статей по нише (как в Google Таблице: 2 ногти, 5 волосы, 7 одежда). */
export const nicheScenario = (k: string) => NICHES.find((n) => n.key === k)?.scenario ?? "";
export const scenarioNiche = (s: string): Niche | "" => NICHES.find((n) => n.scenario === s)?.key ?? "";

export const VERDICTS = [
  { key: "easy", label: "✅ изи", tone: "ok" },
  { key: "medium", label: "🟡 средний", tone: "warn" },
  { key: "hard", label: "🔴 тяжёлый", tone: "danger" },
  { key: "commercial", label: "❌ реклама/товары", tone: "danger" },
  { key: "low_volume", label: "❌ мало частоты", tone: "neutral" },
] as const;
export type Verdict = (typeof VERDICTS)[number]["key"];
export const verdictLabel = (k: string | null | undefined) => VERDICTS.find((v) => v.key === k)?.label ?? "";

export const FLAGS = [
  { key: "video", label: "📹 видео-выдача" },
  { key: "big_media", label: "🏢 крупные СМИ" },
  { key: "weak_opt", label: "🎯 слабая оптимизация топа" },
  { key: "small_accounts", label: "👶 малые аккаунты в топе" },
  { key: "old_articles", label: "🕰 старые статьи в топе" },
  { key: "resaved", label: "🔁 в топе пересохранения пользователей" },
  { key: "few_sites", label: "🔒 топ держат 1-3 сайта" },
  { key: "fresh_top", label: "🆕 свежий пин в топ-3" },
  { key: "old_years", label: "📅 устаревшие годы в заголовках топа" },
  { key: "our_site", label: "🏠 наш сайт в топе" },
  { key: "no_links", label: "🚫 почти нет пинов со ссылкой" },
  { key: "captured", label: "🏰 топ захвачен одним сайтом" },
  { key: "frozen", label: "🧊 замороженная выдача" },
] as const;
export type Flag = (typeof FLAGS)[number]["key"];
export const flagLabel = (k: string) => FLAGS.find((f) => f.key === k)?.label ?? k;

export const SEASONS = [
  { key: "none", label: "Вечнозелёный" },
  { key: "soft", label: "Мягкая сезонность" },
  { key: "trend", label: "Тренды (привязка к году)" },
  { key: "hard", label: "Сезонный" },
] as const;
export const seasonLabel = (k: string) => SEASONS.find((s) => s.key === k)?.label ?? k;

export const SOURCES = [
  { key: "sheet", label: "Таблица Evergreen" },
  { key: "autocomplete", label: "Подсказки Pinterest" },
  { key: "generated", label: "Генерация" },
  { key: "manual", label: "Вручную" },
  { key: "work", label: "Из наших статей" },
] as const;
export const sourceLabel = (k: string) => SOURCES.find((s) => s.key === k)?.label ?? k;

export const STATUSES = [
  { key: "new", label: "Не разобран" },
  { key: "picked", label: "В работу" },
  { key: "rejected", label: "Отклонён" },
  { key: "sent", label: "Отправлен в статьи" },
] as const;
export const statusLabel = (k: string) => STATUSES.find((s) => s.key === k)?.label ?? k;

export type MinAvgMax = { min: number; avg: number; max: number } | null;
/** Профиль автора топа: [просмотры/мес, охват/мес, подписчики, пины, доски, бизнес, подтверждённый сайт, проверенный магазин]. */
export type PinnerTuple = [number | null, number | null, number | null, number | null, number | null, 0 | 1, 0 | 1, 0 | 1];
/** Топ-10: [ссылка, дата пина YYYY-MM-DD, сохранения]. */
export type TopTuple = [string, string, number | ""];

/**
 * Агрегаты одного снимка выдачи — формат прототипа (`__analyze` в docs/keyword-research/prototype/serp-analyze.js).
 * n — пинов на первом экране (до 20), org — без рекламы; проценты считаются от n, а tmatch/own/resaved — от org.
 */
export type SerpAgg = {
  n: number; org: number; ad: number; prod: number; info: number; nolink: number;
  fresh: number; fresh3: number; video: number; tmatch: number;
  med: number | null; fol: number | null; listn: number | null;
  udom: number; ndom: number; big: number;
  own?: number; resaved?: number; upload?: number;
  un?: number; views?: MinAvgMax; reach?: MinAvgMax; fols?: MinAvgMax; pins?: MinAvgMax; boards?: MinAvgMax;
  biz?: number; dv?: number; mer?: number;
  /** Органических пинов первого экрана с годом в заголовке и разбивка по годам (новые снимки; у стартовых нет заголовков) */
  ty?: number; tyears?: Record<string, number>;
  ul?: PinnerTuple[];
  top?: TopTuple[]; guides?: string[]; ta?: string[];
  acc?: string;
};

/** Профиль авторов топ-10 (по `ul`), как `prof()` прототипа. */
export type KwProfile = {
  n: number; biz: number; personal: number;
  views: MinAvgMax; reach: MinAvgMax; followers: MinAvgMax;
  pinsAvg: number | null; boardsAvg: number | null; dv: number; mer: number;
};

/** Всё посчитанное для показа строки — `KwKeyword.metrics`. */
export type KwMetrics = {
  agg: Omit<SerpAgg, "top" | "ta" | "guides" | "ul"> | null;
  prof: KwProfile | null;
  /** Статьи топ-10 с датой: возраст в месяцах на момент расчёта */
  art: { newest: number; oldest: number; avg: number; count: number } | null;
  top: TopTuple[];
  variants: string[];
  suggestions: string[];
  guides: string[];
  account: string | null;
  computedAt: string;
  /** Сигналы с учётом позиции (топ-10 органики): см. `positionSignals` */
  pos?: PositionSignals | null;
  /** Статьи топ-10 по позициям (тот же порядок, что `top`): заголовок, год в заголовке, слов, фото */
  topArt?: Array<TopArt | null>;
  /** Оформление пинов топ-10 по позициям: collage | text | photo | unknown | null (ещё не смотрели) */
  topStyle?: Array<string | null>;
  /** Сводка оформления топ-10 (только по определённым пинам) */
  style?: { n: number; collage: number; text: number; photo: number } | null;
  /** Ссылки топ-10: всего, на блоги, на платформы/магазины, разных блогов, блогов на местах 1–5 */
  blogs?: { links: number; blogs: number; platforms: number; domains: number; top5: number } | null;
};

export type PositionSignals = {
  /** Пинов топа с датой */
  n: number;
  /** Доля свежих (< 3 мес) с весом позиции, 0–100 */
  freshW: number;
  /** Свежих пинов на позициях 1–3 */
  freshTop3: number;
  /** Пинов со ссылкой на позициях 1–5 */
  linkTop5: number;
  /** Медиана сохранений позиций 1–3 */
  savesTop3: number | null;
};

export type TopArt = { title: string | null; year: number | null; words: number | null; images: number | null; outdated: boolean; /** ссылка на блог/сайт, а не на платформу или магазин */ blog?: boolean };
