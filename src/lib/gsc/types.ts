/**
 * Трафик сайтов → Search Console (перенос SERP Console из Lovable, docs/analytics/SEARCH-CONSOLE.md).
 * Константы и подписи. Аккаунты Google общие с GA (GaAccount), сайты — ScSite.
 */

/** Типы поиска, которые храним по дням (ScDaily.type) и как их называет API. */
export const SEARCH_TYPES = ["web", "image", "video", "news", "discover", "googleNews"] as const;
export type SearchType = (typeof SEARCH_TYPES)[number];
export const SEARCH_TYPE_LABELS: Record<SearchType, string> = {
  web: "Поиск",
  image: "Картинки",
  video: "Видео",
  news: "Вкладка «Новости»",
  discover: "Discover",
  googleNews: "Google Новости",
};

/** Search Console хранит 16 месяцев. */
export const HISTORY_DAYS = 486;
/** Сколько последних дней перечитываем при каждой синхронизации (Google досчитывает данные 2–3 дня). */
export const RESYNC_DAYS = 6;
/** Пауза между синхронизациями сайта, минуты. */
export const SYNC_INTERVAL_MIN = Number(process.env.GSC_SYNC_INTERVAL_MIN || 180);
/** Топ запросов и страниц за 28 дней: строк на вид и окно. */
export const TOP_ROWS = 2000;
/** Топы обновляем раз в столько часов. */
export const TOPS_EVERY_H = 24;
/** Кэш ответов на произвольный период (страница сайта), часы; для периодов, закончившихся неделю назад, — дольше. */
export const CACHE_HOURS = 6;
export const CACHE_HOURS_OLD = 7 * 24;

/** URL Inspection: квота Google ~2000 в сутки на ресурс (оставляем запас), 600 в минуту. */
export const INSPECT_PER_DAY = Number(process.env.GSC_INSPECT_PER_DAY || 1900);
export const INSPECT_CONCURRENCY = 5;
/** Плановая проверка индексации раз в сутки. */
export const INDEX_EVERY_H = 24;
/** HTTP-проверка: потоки, таймаут, переходов по редиректам. */
export const HTTP_CONCURRENCY = 10;
export const HTTP_TIMEOUT_MS = 20_000;
export const HTTP_MAX_HOPS = 6;
/** Переобход: размер пакета по умолчанию и максимум, когда замерять результат. */
export const RECRAWL_DEFAULT = 200;
export const RECRAWL_MAX = 500;
export const RECRAWL_CHECK_H = 48;
export const INDEXING_DAILY_QUOTA = 200;

/** Карта сайта по умолчанию (WordPress + Yoast/Rank Math: только записи). */
/** Проверка перевода: страниц параллельно, ожидание ответа, как часто ставить сайт, когда перепроверять переведённые и проблемные */
export const TR_CONCURRENCY = Number(process.env.GSC_TR_CONCURRENCY || 4);
export const TR_TIMEOUT_MS = 30_000;
export const TR_EVERY_H = 3;
export const TR_RECHECK_OK_DAYS = 14;
export const TR_RECHECK_BAD_H = 6;
export const TR_STATUS_LABELS: Record<string, string> = { ok: "Переведена", partial: "Частично", none: "Не переведена", empty: "Нет текста", error: "Ошибка" };

export const DEFAULT_SITEMAP_PATH = "/post-sitemap.xml";

/** Вердикты URL Inspection. */
export const VERDICT_LABELS: Record<string, string> = {
  PASS: "В индексе",
  NEUTRAL: "Не в индексе",
  PARTIAL: "Частично",
  FAIL: "Ошибка",
};

/** Частые состояния покрытия по-русски (остальные показываем как у Google). */
export const COVERAGE_LABELS: Record<string, string> = {
  "Submitted and indexed": "Отправлен и проиндексирован",
  "Indexed, not submitted in sitemap": "Проиндексирован, не в карте",
  "Crawled - currently not indexed": "Просканирован, не проиндексирован",
  "Discovered - currently not indexed": "Обнаружен, не проиндексирован",
  "Page with redirect": "Страница с редиректом",
  "Not found (404)": "Не найден (404)",
  "Excluded by ‘noindex’ tag": "Исключён тегом noindex",
  "Excluded by 'noindex' tag": "Исключён тегом noindex",
  "Duplicate without user-selected canonical": "Дубль без канонической",
  "Duplicate, Google chose different canonical than user": "Дубль: Google выбрал другую каноническую",
  "Alternate page with proper canonical tag": "Альтернативная с канонической",
  "Blocked by robots.txt": "Заблокирован в robots.txt",
  "Soft 404": "Мягкая 404",
  "Server error (5xx)": "Ошибка сервера (5xx)",
  "Redirect error": "Ошибка редиректа",
  "URL is unknown to Google": "Google не знает этот URL",
  "Blocked due to access forbidden (403)": "Доступ запрещён (403)",
};
export const coverageLabel = (s: string | null | undefined) => (s ? COVERAGE_LABELS[s] ?? s : "—");

export const DEVICE_LABELS: Record<string, string> = { DESKTOP: "Компьютер", MOBILE: "Телефон", TABLET: "Планшет" };

export const PERMISSION_LABELS: Record<string, string> = {
  siteOwner: "владелец",
  siteFullUser: "полный доступ",
  siteRestrictedUser: "ограниченный доступ",
  siteUnverifiedUser: "не подтверждён",
};
