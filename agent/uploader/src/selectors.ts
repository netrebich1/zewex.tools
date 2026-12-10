/**
 * Селекторы Pinterest в одном месте. Pinterest меняет разметку, поэтому для каждого элемента — несколько вариантов
 * (по атрибутам, по тексту кнопок на английском). Первый живой прогон уточняет этот файл; адрес массовой загрузки
 * можно переопределить в настройках портала (bulkUrl) без обновления агента.
 */
export const PINTEREST = {
  home: "https://www.pinterest.com/",
  settings: "https://www.pinterest.com/settings/",
  /** Страница массовой загрузки (проверено 2026-10-24): Settings → Import content → Bulk create Pins, блок «Upload .csv file».
   *  Страница /pin-creation-tool/ — создание ОДНОГО пина с картинкой, CSV туда класть нельзя (ответ «wrong format»). */
  bulkUrls: [
    "https://www.pinterest.com/settings/bulk-create-pins/",
  ],
  /** Признаки «не вошли» */
  loginUrl: /\/login\/?(\?|$)/i,
  loginButtons: ['button:has-text("Log in")', 'a:has-text("Log in")', '[data-test-id="login-button"]', '[data-test-id="simple-login-button"]'],
  /** Признаки «вошли» */
  loggedIn: ['[data-test-id="header-profile"]', '[data-test-id="profile-avatar"]', 'a[href*="/settings/"]', '[data-test-id="header-create-button"]'],
  /** Имя пользователя на странице настроек */
  usernameInput: ['input[name="username"]', '#username', 'input[id*="username"]'],
  /** Кнопки/ссылки «Bulk create» на странице создания */
  bulkEntry: ['a[href*="bulk-create-pins"]', 'a:has-text("Import content")', 'a:has-text("Bulk create")', 'button:has-text("Bulk create")'],
  /** Поле выбора CSV: только такое, что принимает csv/текст; поле для картинок/видео не подходит никогда.
   *  Если accept не задан — первое поле файла внутри блока с текстом «csv». */
  fileInput: ['input[type="file"][accept*="csv"]', 'input[type="file"][accept*="text"]', 'input[type="file"]:not([accept*="image"]):not([accept*="video"]):not([accept*="mp4"]):not([accept*="jpg"]):not([accept*="png"])'],
  /** Текст рядом с нужным полем — проверка, что мы на блоке CSV, а не TXT */
  csvBlockText: /upload \.csv file|\.csv file/i,
  /** Кнопка отправки после выбора файла (если она есть) */
  /** На странице bulk-create-pins CSV уходит сразу после выбора файла; кнопка «Import» там относится к блоку TXT — не трогаем.
   *  Нажимаем только явную кнопку отправки CSV, если она появится; «Create» в шапке — навигация, её тут нет намеренно. */
  submit: ['button:has-text("Upload csv")', 'button:has-text("Upload .csv")', 'button:has-text("Submit")'],
  /** Тексты успеха / ошибки после загрузки */
  success: /uploaded|processing|in progress|will be (published|created)|queued|received|success|being created|complete|imported|we.ll (create|publish)|scheduled/i,
  failure: /error|invalid|failed|wrong format|couldn.t|could not|unable|not supported|too many|limit|try again/i,
  /** Разовый сбой Pinterest («Sorry, something went wrong. Please try again later») — агент повторяет один раз; лимиты не повторяем */
  tryLater: /something went wrong|try again later/i,
  /** Кнопка у отклонённого файла на странице массовой загрузки — открывает список ошибок */
  seeErrors: ['button:has-text("See errors")', 'a:has-text("See errors")', '[role="button"]:has-text("See errors")'],
  hardLimit:/too many|limit|invalid|wrong format|not supported/i,
  /** Текст, по которому видно, что страница массовой загрузки вообще нарисовалась */
  bulkPageText: /bulk create pins|upload \.csv file/i,
  /** Профиль → вкладка Created (проверено 2026-11-02): блок «Scheduled Pins», под ним «4 Pins · Only visible to you». */
  createdUrl: (username: string) => `https://www.pinterest.com/${encodeURIComponent(username)}/_created/`,
  profileLink: ['[data-test-id="header-profile"] a', 'a[data-test-id="header-profile"]', '[data-test-id="profile-avatar"] a'],
  /** Аналитика аккаунта (проверено 2026-11-16): страница сама шлёт POST /_/graphql/ с дневным рядом (variables.useDailyBuckets,
   *  metricTypes); агент повторяет этот же запрос со всеми метриками за 90 дней. Хэш запроса берётся из запроса страницы. */
  /** 28.11.2026: открываем как сам Pinterest по умолчанию — 30 дней с данными в реальном времени (на last90d без include_realtime
   *  агент получал дни после 20.11 нулями, хотя страница показывала их). 90 дней агент добирает отдельным запросом. */
  analytics: "https://analytics.pinterest.com/overview/?aggregation=last30d&include_realtime=true&include_curated=created&recent_pins=true&content_type=all&device_type=all&source_type=all&pin_format=all&claimed_account_type=all&age=all&gender=all&selected_split=NO_SPLIT&primary_metric=OUTBOUND_CLICK",
  analyticsHost: /analytics\.pinterest\.com/i,
  analyticsMetrics: ["IMPRESSION", "ENGAGEMENT", "PIN_CLICK", "OUTBOUND_CLICK", "SAVE"],
  /** Тест 10.12.2026 (агент 0.1.17): срезы страницы аналитики, с которых снимаем таблицу «Top Pins» (до 50 пинов на срез).
   *  Параметры — те же, что в адресе `analytics`; какие значения Pinterest принимает на деле, покажет первый сбор (адрес после загрузки шлём порталу). */
  topVariants: [
    { label: "30d-all", params: { aggregation: "last30d", recent_pins: "false" } },
    { label: "7d-all", params: { aggregation: "last7d", recent_pins: "false" } },
    { label: "30d-recent", params: { aggregation: "last30d", recent_pins: "true" } },
    { label: "90d-all", params: { aggregation: "last90d", recent_pins: "false" } },
  ] as Array<{ label: string; params: Record<string, string> }>,
  scheduledTitle: /scheduled pins?/i,
  scheduledCount: /scheduled pins?\s+(\d[\d,]*)\s*pins?\b/i,
};
