import { requeueStale } from "./queue";
import { log } from "./log";
import { domainsRequeueStale } from "./domains";
import { requeueStaleArticles } from "./articles";
import { requeueStalePosts } from "./blog";
import { requeueStalePosts as requeueStaleInfoPosts } from "./info";
import { autostartTick } from "./articles/autostart";
import { purgePublishedBacklog } from "@/lib/articles/wp/cleanup";
import { measureStorage } from "@/lib/articles/storage";
import { prisma } from "@/lib/db";
import { purgeOldRuns } from "@/lib/pins/runs/cleanup";
import { mediaCleanupNightly } from "@/lib/pins/wp/mediaCleanup";
import { autoResumeKeyBlockedRuns } from "@/lib/pins/runs/autoResume";
import { resyncSheets } from "@/lib/articles/sheets";
import { failedKeywordsTick } from "@/lib/articles/failedKeywords";
import { deeplKeysTick, deeplPurgeCache, deeplRequeueStale } from "./deepl";
import { analyticsPurge, analyticsRequeueStale } from "./analytics";
import { gscDatesTick, gscLast24Tick, gscPurge, gscTranslationTick, gscRecrawlCheckTick, gscRecrawlTick, gscRequeueStale } from "./gsc";
import { keywordsArticleDatesTick, keywordsDaily, keywordsRequeueStale, keywordsStyleTick } from "./keywords";
import { uploaderTick } from "@/lib/uploader/runs";
import { proxyTick } from "@/lib/uploader/proxy";
import { factTick } from "@/lib/uploader/fact";
import { strandedTick } from "@/lib/uploader/requeue";
import { uplBotTick } from "@/lib/uploader/tgbot";
import { newsDaily, newsFailStale } from "./news";
import { socialPurgeFiles, socialRequeueStale } from "./social";
import { tasksTick } from "./tasks";
import { copyTick } from "@/lib/copy/build";
import { fashionTick } from "@/lib/fashion/bank";
import { fashionRequeueStale } from "./fashion";
import { copyAutoTick } from "@/lib/copy/auto";
import { copyBatchTick } from "@/lib/copy/batch";
import { copySheetTick, copyTeamSheetTick } from "@/lib/copy/sheet";
import { prjGridTick } from "@/lib/projects/grid";
import { crmTick } from "@/lib/projects/crm";
import { pinfinTick } from "@/lib/projects/pinfin";
import { metrikaTick } from "@/lib/projects/stats";
import { revenueTick } from "@/lib/projects/revenue";
import { oldUrlsTick } from "@/lib/projects/oldurls";
import { urlTabTick } from "@/lib/projects/urltab";
import { topPinsTabTick } from "@/lib/projects/toppins";
import { teamUrlSheetTick } from "@/lib/projects/urlsheet";
import { recurringTick } from "@/lib/finance/recurring";
import { serversTick } from "@/lib/servers/collect";

/** Периодические задачи воркера: сторож зависших задач, уборка (позже). */
export function startCron(): () => void {
  const timers: NodeJS.Timeout[] = [];
  // Серверы хостинга (раздел «Серверы»): место на диске раз в 10 мин, размеры сайтов раз в 6 ч; проход каждые 2 мин.
  timers.push(setInterval(() => serversTick().catch((e) => log.warn("serversTick failed", e)), 2 * 60_000));
  timers.push(setInterval(() => requeueStale().catch((e) => log.warn("requeueStale failed", e)), 5 * 60_000));
  timers.push(setInterval(() => domainsRequeueStale().catch((e) => log.warn("domains requeueStale failed", e)), 5 * 60_000));
  // Уборка прогонов старше 90 дней после последнего пина: раз в сутки и через минуту после старта.
  const purge = () => purgeOldRuns().then((r) => { if (r.deleted.length) log.info(`purged ${r.deleted.length} old runs`); }).catch((e) => log.warn("purgeOldRuns failed", e));
  timers.push(setTimeout(purge, 60_000));
  timers.push(setInterval(purge, 24 * 60 * 60_000));
  // Картинки пинов, вышедших больше 7 дней назад, убираются с сайтов: раз в сутки, в час ночи.
  const media = () => mediaCleanupNightly().then((r) => { if (r) log.info(`pin media cleanup: sites ${r.sites}, deleted ${r.deleted}, missing ${r.missing}, skipped ${r.skipped}, errors ${r.errors}${r.halted ? ", HALTED " + r.halted : ""}`); }).catch((e) => log.warn("pin media cleanup failed", e));
  timers.push(setInterval(media, 10 * 60_000));
  // Ключи ИИ: автоотключённые (нет баланса / отклонён) проверяются настоящим запросом и включаются обратно,
  // прогоны пинов, вставшие из-за ключа, продолжаются сами — через 2 мин после старта и каждые 10 мин.
  const keys = () => autoResumeKeyBlockedRuns().then((r) => {
    if (r.keysEnabled.length) log.info(`keys re-enabled after check: ${r.keysEnabled.join(", ")}`);
    if (r.resumed.length) log.info(`pins runs auto-resumed after key check: ${r.resumed.join(", ")}`);
    if (r.waiting) log.info(`pins runs still waiting for a working key: ${r.waiting}`);
  }).catch((e) => log.warn("key health check failed", e));
  timers.push(setTimeout(keys, 2 * 60_000), setInterval(keys, 10 * 60_000));
  timers.push(setInterval(() => requeueStaleArticles().catch((e) => log.warn("articles requeueStale failed", e)), 5 * 60_000));
  // Инфо-статьи (Pin Blog Article): посты с истёкшей арендой — в очередь.
  timers.push(setInterval(() => requeueStalePosts().catch((e) => log.warn("blog requeueStale failed", e)), 5 * 60_000));
  // Инфо-статьи под Google (Discovery): то же для своей очереди.
  timers.push(setInterval(() => requeueStaleInfoPosts().catch((e) => log.warn("info requeueStale failed", e)), 5 * 60_000));
  // Статьи: файлы фото опубликованных статей — каждые 30 мин. Строки опубликованных статей НЕ удаляются (аудит 2026-10-14):
  // журнал, расходы, защита от повторного ключа и досылка в Google Таблицу живут на них.
  timers.push(setInterval(() => purgePublishedBacklog(50).catch((e) => log.warn("articles purgePublishedBacklog failed", e)), 30 * 60_000));
  // Статьи: разовая миграция старых настроек автозапуска (выключение по простою убрано 2026-10-15, см. worker/articles/autostart.ts).
  timers.push(setInterval(() => autostartTick().then((r) => { if (r.enabled || r.disabled) log.info(`articles autostart: enabled ${r.enabled}, disabled ${r.disabled}`); }).catch((e) => log.warn("articles autostartTick failed", e)), 60_000));
  // Статьи: досылка отчётов в Google Таблицы, которые не записались при публикации (оригинал: publish-worker, каждый тик).
  timers.push(setInterval(() => resyncSheets(10).then((r) => { if (r.tried) log.info(`articles sheets resync: ${r.ok}/${r.tried}`); }).catch((e) => log.warn("articles resyncSheets failed", e)), 5 * 60_000));
  // Статьи: место на диске для экрана «Автозапуск» (данные хранятся, решение 2026-10-19) — через 2 мин после старта и раз в 30 мин.
  const disk = () => measureStorage().then((d) => prisma.artSettings.upsert({ where: { id: "main" }, update: { ...d, storageAt: new Date() }, create: { id: "main", ...d, storageAt: new Date() } })).catch((e) => log.warn("articles measureStorage failed", e));
  timers.push(setTimeout(disk, 2 * 60_000), setInterval(disk, 30 * 60_000));
  // Статьи: список «Неудачные ключи» — полный проход через 90 с после старта (он же бэкфилл), затем изменения каждые 10 мин.
  const failedKw = (full: boolean) => () => failedKeywordsTick(full).then((r) => { if (r.created || r.updated || r.orphansDeleted) log.info(`articles failed keywords${r.full ? " (full)" : ""}: +${r.created}, ~${r.updated}, -${r.orphansDeleted}`); }).catch((e) => log.warn("articles failedKeywords failed", e));
  timers.push(setTimeout(failedKw(true), 90_000), setInterval(failedKw(false), 10 * 60_000));
  // DeepL Articler: статьи с истёкшей арендой — в очередь; кэш переводов старше 90 дней — раз в сутки.
  timers.push(setInterval(() => deeplRequeueStale().catch((e) => log.warn("deepl requeueStale failed", e)), 2 * 60_000));
  timers.push(setInterval(() => socialRequeueStale().catch((e) => log.warn("social requeueStale failed", e)), 2 * 60_000));
  timers.push(setInterval(() => socialPurgeFiles().catch((e) => log.warn("social purgeFiles failed", e)), 24 * 60 * 60_000));
  timers.push(setInterval(() => deeplPurgeCache().catch((e) => log.warn("deepl purgeCache failed", e)), 24 * 60 * 60_000));
  // DeepL Keys: обход сайтов с плагином по расписанию из настроек (12/24/72 ч) или по кнопке «Обойти все сайты сейчас».
  // Прежняя ежечасная проверка ключей напрямую из портала убрана 29.12.2026: ключи проверяет плагин сайта, со своего IP.
  timers.push(setInterval(() => deeplKeysTick().catch((e) => log.warn("deepl keys tick failed", e)), 60_000));
  // Трафик сайтов (GA4): зависшие аренды — каждые 5 мин; часы/страницы/разрезы старше 400 дней — раз в сутки.
  timers.push(setInterval(() => analyticsRequeueStale().catch((e) => log.warn("analytics requeueStale failed", e)), 5 * 60_000));
  timers.push(setInterval(() => analyticsPurge().catch((e) => log.warn("analytics purge failed", e)), 24 * 60 * 60_000));
  // Трафик сайтов → Search Console: зависшие аренды — каждые 5 мин; отправка на переобход — раз в 2 мин; замер через 48 ч — раз в 30 мин; кэш разрезов старше недели — раз в сутки.
  timers.push(setInterval(() => gscRequeueStale().catch((e) => log.warn("gsc requeueStale failed", e)), 5 * 60_000));
  timers.push(setInterval(() => gscRecrawlTick().catch((e) => log.warn("gsc recrawl failed", e)), 2 * 60_000));
  timers.push(setInterval(() => gscRecrawlCheckTick().catch((e) => log.warn("gsc recrawl check failed", e)), 30 * 60_000));
  timers.push(setInterval(() => gscPurge().catch((e) => log.warn("gsc purge failed", e)), 24 * 60 * 60_000));
  timers.push(setInterval(() => gscLast24Tick().catch((e) => log.warn("gsc last24 failed", e)), 60 * 60_000));
  timers.push(setTimeout(() => gscLast24Tick().catch((e) => log.warn("gsc last24 failed", e)), 90_000));
  timers.push(setInterval(() => gscDatesTick().catch((e) => log.warn("gsc dates failed", e)), 10 * 60_000));
  timers.push(setTimeout(() => gscDatesTick().catch((e) => log.warn("gsc dates failed", e)), 30_000));
  timers.push(setInterval(() => gscTranslationTick().catch((e) => log.warn("gsc translation tick failed", e)), 30 * 60_000));
  timers.push(setTimeout(() => gscTranslationTick().catch((e) => log.warn("gsc translation tick failed", e)), 120_000));
  // Подбор ключей Pinterest: даты статей топа — через 3 мин после старта и каждые 10 мин; пересчёт оценок и уборка очереди — раз в сутки.
  const artDates = () => keywordsArticleDatesTick().catch((e) => log.warn("keywords articleDates failed", e));
  timers.push(setTimeout(artDates, 3 * 60_000), setInterval(artDates, 10 * 60_000));
  timers.push(setInterval(() => keywordsRequeueStale().catch((e) => log.warn("keywords requeueStale failed", e)), 5 * 60_000));
  // Оформление пинов новых снимков (модель со зрением, слот vision) — каждые 2 мин по 5 снимков.
  timers.push(setInterval(() => keywordsStyleTick().catch((e) => log.warn("keywords styles failed", e)), 2 * 60_000));
  timers.push(setInterval(() => keywordsDaily().catch((e) => log.warn("keywords daily failed", e)), 24 * 60 * 60_000));
  // Заливка в Pinterest (Pin Uploader): агенты офлайн, просроченные аренды, фаза проверки, расписание — раз в минуту.
  timers.push(setInterval(() => uploaderTick().then((r) => { if (r.verify || r.scheduled) log.info(`uploader tick: verify ${r.verify}, scheduled ${r.scheduled}, stale ${r.stale}`); }).catch((e) => log.warn("uploader tick failed", e)), 60_000));
  // Прокси профилей Dolphin (Proxyline): проверка, продление, замена и повтор заливки после сбоя proxy_failed — раз в минуту.
  timers.push(setInterval(() => proxyTick().then((n) => { if (n) log.info(`proxy tick: ${n} cases`); }).catch((e) => log.warn("proxy tick failed", e)), 60_000));
  // План/факт заливки: сколько пинов Pinterest реально создал (через 3 ч и 24 ч после заливки).
  timers.push(setInterval(() => factTick().then((n) => { if (n) log.info(`fact tick: ${n} tasks`); }).catch((e) => log.warn("fact tick failed", e)), 10 * 60_000));
  timers.push(setInterval(() => strandedTick().then((r) => { for (const x of r) log.info(`stranded pins ${x.site}: ${x.lost} за ${x.days.join(", ")} → с ${x.start}, конец очереди ${x.lastBefore || "—"} → ${x.lastAfter}`); }).catch((e) => log.warn("stranded tick failed", e)), 10 * 60_000));
  // Telegram-бот заливки: новые чаты и сводки в свои часы (по умолчанию 9, 13, 17).
  timers.push(setInterval(() => uplBotTick().then((r) => { if (r) log.info(`uploader bot: ${r}`); }).catch((e) => log.warn("uploader bot failed", e)), 20_000));
  // Новости (Google Discover): уборка старых инфоповодов, избранного и векторов — только в 04:00 по Киеву (решение владельца 07.11:
  // редакция работает до ночи, а раньше уборка шла через 5 мин после каждого перезапуска, то есть после каждого деплоя, и днём).
  // Проверка раз в минуту; перезапуск в 04:xx повторит уборку — она идемпотентна.
  let newsPurgedDay = "";
  const news = () => {
    const kyiv = new Date().toLocaleString("sv-SE", { timeZone: "Europe/Kyiv" });
    if (kyiv.slice(11, 13) !== "04" || kyiv.slice(0, 10) === newsPurgedDay) return;
    newsPurgedDay = kyiv.slice(0, 10);
    newsDaily().catch((e) => log.warn("news daily failed", e));
  };
  timers.push(setInterval(news, 60_000));
  // Зависшие прогоны новостей закрываются при старте воркера (newsStartup) и раз в час.
  timers.push(setInterval(() => newsFailStale().catch((e) => log.warn("news failStaleRuns failed", e)), 60 * 60_000));
  // Задачи: регламенты → задачи, дайджесты в Telegram в свой час — раз в минуту (через 30 с после старта).
  const tasks = () => tasksTick().then((r) => { if (r.routines || r.digest) log.info(`tasks tick: routines +${r.routines}${r.digest ? `, digest ${r.digest}` : ""}`); }).catch((e) => log.warn("tasks tick failed", e));
  timers.push(setTimeout(tasks, 30_000), setInterval(tasks, 60_000));
  // Article Copy: карта ключей и запас — пересчёт по запросу с экрана и раз в 6 часов (через 4 мин после старта, затем раз в минуту проверка).
  const copy = () => copyTick().then((r) => { if (r.rebuilt) log.info(`copy map rebuilt: ${r.cores} cores in ${r.ms} ms`); }).catch((e) => log.warn("copy tick failed", e));
  timers.push(setTimeout(copy, 4 * 60_000), setInterval(copy, 60_000));
  // Fashion генератор: банк тем — пересчёт по кнопке с экрана и раз в сутки (через 8 мин после старта, затем раз в минуту проверка).
  const fashion = () => fashionTick().then((r) => { if (r.rebuilt) log.info(`fashion bank rebuilt: ${r.topics} topics in ${r.ms} ms`); }).catch((e) => log.warn("fashion tick failed", e));
  timers.push(setTimeout(fashion, 8 * 60_000), setInterval(fashion, 60_000));
  // Fashion генератор: статьи, чей воркер пропал (аренда 15 минут истекла), возвращаются в очередь.
  timers.push(setInterval(() => fashionRequeueStale().catch((e) => log.warn("fashion requeueStale failed", e)), 3 * 60_000));
  // Article Copy, автосборка: если включена — до двух мешап-статей в минуту на привязанные сайты в пределах суточной нормы.
  timers.push(setInterval(() => copyAutoTick().then((r) => { if (r.created) log.info(`copy auto: +${r.created}
${r.note}`); }).catch((e) => log.warn("copy auto failed", e)), 60_000));
  // Article Copy, партии: собирает пункты идущих партий (до 15 в минуту); текст пишет очередь «Статей».
  timers.push(setInterval(() => copyBatchTick().then((r) => { if (r.built || r.failed) log.info(`copy batch: +${r.built} built, ${r.failed} failed`); }).catch((e) => log.warn("copy batch failed", e)), 60_000));
  // Article Copy → таблица публикаций (вкладка = домен: ключ, ниша, частотность, URL) — для пинов; раз в 5 минут, до 100 статей за проход.
  const copySheet = () => copySheetTick().then((r) => { if (r.written) log.info(`copy sheet: +${r.written} rows`); if (r.error) log.warn(`copy sheet failed: ${r.error}`); }).catch((e) => log.warn("copy sheet failed", e));
  timers.push(setTimeout(copySheet, 2 * 60_000), setInterval(copySheet, 5 * 60_000));
  // Мешап → таблицы команд (WexOra Articles): все опубликованные ссылки сайтов команды, без дублей по URL; раз в 5 минут.
  const teamSheet = () => copyTeamSheetTick().then((r) => { if (r.written) log.info(`copy team sheet: +${r.written} rows`); if (r.errors.length) log.warn(`copy team sheet errors: ${r.errors.join("; ")}`); }).catch((e) => log.warn("copy team sheet failed", e));
  timers.push(setTimeout(teamSheet, 3 * 60_000), setInterval(teamSheet, 5 * 60_000));
  // Проекты: сетка и вкладка «Трафик» в Google-таблицах команд — через 3 мин после старта и раз в 15 минут (пишет только при изменениях:
  // так статистика, которую агент заливки снимает с аккаунтов, появляется в таблице в течение четверти часа, а не через час).
  const grid = () => prjGridTick().then((r) => { if (r.written) log.info(`projects grid: sheets rewritten, ${r.sites} sites`); if (r.errors.length) log.warn(`projects grid errors: ${r.errors.join("; ")}`); }).catch((e) => log.warn("projects grid failed", e));
  timers.push(setTimeout(grid, 3 * 60_000), setInterval(grid, 15 * 60_000));
  // CRM Pinterest в веб-интерфейсе (/pinterest/analytics): сводка по сайтам всех команд и сигналы — через 4 мин после старта и раз в 15 минут.
  const crm = () => crmTick().then((r) => log.info(`crm snapshot: ${r.sites} sites, ${r.signals} signals`)).catch((e) => log.warn("crm snapshot failed", e));
  timers.push(setTimeout(crm, 4 * 60_000), setInterval(crm, 15 * 60_000));
  // PinFin (/pinterest/analytics/finance): доход сетей против расхода на ключи API по месяцам — через 9 минут после старта, дальше раз в час.
  const pinfin = () => pinfinTick().then((r) => log.info(`pinfin snapshot: ${r.months} months, ${r.costs} cost rows`)).catch((e) => log.warn("pinfin snapshot failed", e));
  timers.push(setTimeout(pinfin, 9 * 60_000), setInterval(pinfin, 60 * 60_000));
  // Проекты: таблица «Старые URL» (ниши, кандидаты, пачки старых страниц под новые пины) — через 6 мин после старта и раз в 30 минут, только при изменениях.
  const oldUrls = () => oldUrlsTick().then((r) => { if (r.written) log.info(`old urls sheet rewritten, ${r.tabs} tabs`); if (r.error) log.warn(`old urls sheet failed: ${r.error}`); }).catch((e) => log.warn("old urls failed", e));
  timers.push(setTimeout(oldUrls, 6 * 60_000), setInterval(oldUrls, 30 * 60_000));
  // Проекты: учёт всех URL статей команды в её таблице CRM (PinOraReport: вкладка = домен сайта, строка = опубликованная статья с типом) — раз в 5 минут, только дописывает.
  const urlSheet = () => teamUrlSheetTick().then((r) => { if (r.written || r.tabs) log.info(`team url sheet: +${r.written} rows, ${r.tabs} new tabs`); if (r.errors.length) log.warn(`team url sheet errors: ${r.errors.join("; ")}`); }).catch((e) => log.warn("team url sheet failed", e));
  timers.push(setTimeout(urlSheet, 7 * 60_000), setInterval(urlSheet, 5 * 60_000));
  // «Проекты»: вкладки «URL» и «Возраст» (все страницы с трафиком, рекомендации «обновить пины») и «Топ пинов» / «Типы пинов».
  const urlTab = () => urlTabTick().then((r) => { if (r.written.length) log.info(`url tab: ${r.written.join("; ")}`); if (r.errors.length) log.warn(`url tab errors: ${r.errors.join("; ")}`); }).catch((e) => log.warn("url tab failed", e));
  timers.push(setTimeout(urlTab, 9 * 60_000), setInterval(urlTab, 30 * 60_000));
  const topPins = () => topPinsTabTick().then((r) => { if (r.written.length) log.info(`top pins tab: ${r.written.join("; ")}`); if (r.errors.length) log.warn(`top pins tab errors: ${r.errors.join("; ")}`); }).catch((e) => log.warn("top pins tab failed", e));
  timers.push(setTimeout(topPins, 11 * 60_000), setInterval(topPins, 30 * 60_000));
  // Проекты, вкладка «Трафик»: Яндекс Метрика по токенам команд — новый токен сразу, дальше раз в сутки после 03:00 по Киеву.
  const metrika = () => metrikaTick().then((r) => { if (r.synced.length) log.info(`metrika synced: ${r.synced.join("; ")}`); if (r.errors.length) log.warn(`metrika errors: ${r.errors.join("; ")}`); }).catch((e) => log.warn("metrika tick failed", e));
  timers.push(setTimeout(metrika, 5 * 60_000), setInterval(metrika, 10 * 60_000));
  // Проекты, вкладка «Доходы»: доход сайтов из рекламных сетей (Ezoic) по ключам команд — новый ключ сразу, дальше раз в 6 часов.
  const revenue = () => revenueTick().then((r) => { if (r.synced.length) log.info(`revenue synced: ${r.synced.join("; ")}`); if (r.errors.length) log.warn(`revenue errors: ${r.errors.join("; ")}`); }).catch((e) => log.warn("revenue tick failed", e));
  timers.push(setTimeout(revenue, 4 * 60_000), setInterval(revenue, 10 * 60_000));
  // Финансы: регулярные операции — раз в час проверяем, не пора ли внести (и через минуту после старта).
  const finRecurring = () => recurringTick().then((r) => { if (r.created || r.skipped) log.info(`finance recurring: +${r.created}, skipped ${r.skipped}`); }).catch((e) => log.warn("finance recurring failed", e));
  timers.push(setTimeout(finRecurring, 60_000), setInterval(finRecurring, 60 * 60_000));
  return () => timers.forEach(clearInterval);
}
