# Трафик сайтов → Search Console (перенос SERP Console из Lovable)

Вкладка «Search Console» инструмента «Трафик сайтов»: `/analytics/search`. Перенос сервиса SERP Console
(Lovable, `C:\Users\zewex\Downloads\serp-console.zip`, его документация — SERVICE.md и MIGRATION.md там же) в портал.
Всё, что было в SERP Console, есть здесь; отличия — в конце.

## Разовая настройка Google Cloud (тот же OAuth-клиент, что и для Google Analytics)

Один вход Google даёт сразу и Analytics, и Search Console. Если OAuth-клиент ещё не создан — шаги в `README.md` рядом, плюс:

1. **APIs & Services → Library**: включить **Google Search Console API** (и, для переобхода, **Web Search Indexing API**).
2. **OAuth consent screen → Data access (Scopes)**: добавить `.../auth/webmasters.readonly` (рядом с `analytics.readonly`).
   Статус приложения — **In production** (в Testing Google отзывает доступ через 7 дней).
   Для `webmasters.readonly` Google показывает «unverified app» → «Advanced» → «Go to … (unsafe)» — это нормально.
3. Redirect URI тот же: `https://zewex.tools/api/analytics/oauth/callback`.
4. `GOOGLE_OAUTH_CLIENT_ID` / `GOOGLE_OAUTH_CLIENT_SECRET` в `.env` на сервере, `systemctl restart zewex-tools zewex-worker`.

Аккаунт, подключённый до появления Search Console (без `webmasters.readonly`), получает пометку «нет доступа к Search Console» —
нужно нажать «Переподключить» (войти в тот же аккаунт ещё раз).

## Подключение (в кабинете)
1. `/analytics/search/settings` → «Подключить Google-аккаунт» → аккаунт, где подтверждены сайты. Повторить для всех аккаунтов.
2. Отметить сайты. История за 16 месяцев грузится за пару минут, дальше цифры каждые 3 часа (`GSC_SYNC_INTERVAL_MIN`).
3. Метки и страны — в строке таблицы обзора или «Настройки» сайта.
4. Индексация: сайт → «Индексация» → «Проверить индексацию» (первый раз вручную, дальше сама раз в сутки).
5. Переобход: «Indexing API» в настройках → JSON сервисного аккаунта; его почта — **владелец** сайта в Search Console.
6. Сотрудникам: «Доступ сотрудников» (только админ) — отдельный сайт или все сайты с меткой.

## Экраны
| Адрес | Что |
|---|---|
| `/analytics/search` | обзор: клики, показы, CTR, позиция, в индексе, Discover, Google Новости; график (показы/CTR/позиция переключателем); таблица сайтов с мини-графиком, метками в строке, бейджами Discover/News, индексацией, датами публикации и сканирования; фильтр по метке/стране |
| `/analytics/search/queries` | запросы и страницы всех сайтов за 28 дней против 28 до них: поиск, рост/падение/новые, переход к сайту с фильтром |
| `/analytics/search/tags`, `/countries` | суммы по меткам и целевым странам |
| `/analytics/search/deindexed` | выпавшие из индекса адреса всех сайтов |
| `/analytics/search/sites/[id]` | сайт: показатели, график, типы поиска (веб, картинки, видео, новости, Discover, Google Новости), сканирование/публикации/индекс по дням, запросы, страницы (запрос → страницы, страница → запросы), страны, устройства, вид в выдаче, карты сайта из GSC |
| `…/indexation` | каждый URL карты: статус, причина Google, HTTP (первый код → финальный), публикация, сканирование, попал/выпал; вкладки со счётчиками, даты, CSV; кнопки «Проверить индексацию», «Проверить HTTP», «Перезагрузить карту» |
| `…/recrawl` | отправка в Indexing API и замер через 48 ч |
| `…/settings` | имя, метки, страны, карты сайта |
| `/analytics/search/settings` | аккаунты и их сайты, ключи Indexing API, доступ сотрудников |
| `/api/analytics/gsc/export?kind=sites|queries|pages|urls|deindexed` | CSV |

## Как устроено (для разработки)
- Модели `Sc*` в `prisma/schema.prisma`; аккаунты — общие `GaAccount` (`scSitesSyncedAt`, `scError`).
- `src/lib/gsc/api.ts` — Search Analytics, Sitemaps, URL Inspection (токен общий с GA, `googleFetch`), Indexing API (JWT сервисного аккаунта), разбор карт сайта.
- `src/lib/gsc/sync.ts` — `syncScSite`: `ScDaily` по 6 типам поиска (первый раз 486 дней, дальше последние 6), раз в сутки `ScTop` (топ-2000 запросов и страниц за 28 дней и 28 до них) и снимок карт из GSC. `refreshAccountScSites` — список ресурсов.
- `src/lib/gsc/indexation.ts` — проверка индексации (карта → `ScUrl` → URL Inspection, до `GSC_INSPECT_PER_DAY`=1900 в сутки на сайт, 5 потоков, снимок `ScIndexSnap`), HTTP (10 потоков, 20 с, HEAD→GET, ручные редиректы), переобход (`submitRecrawls`, ключи по очереди, `checkRecrawls` через 48 ч).
- `src/lib/gsc/live.ts` — разрезы на произвольный период для страницы сайта прямо из Google, кэш `ScCache` 6 ч (для старых периодов — неделя).
- `src/lib/gsc/query.ts` — выборки из своих таблиц; позиция = `posSum / impressions`.
- `src/lib/gsc/access.ts` — видимость: админ всё; сотрудник — сайты своих аккаунтов + `ScAccess` (сайт или метка). Вкл/выкл сайтов — автор аккаунта и админ.
- Воркер: `worker/gsc.ts` (`gscLoop`: синхронизация до 3 сайтов, индексация до 2, HTTP по одному), таймеры в `worker/cron.ts`.
- Периоды: `src/lib/gsc/period.ts` — даты по Тихоокеанскому времени, готовые периоды кончаются позавчера («Вчера» — неполные данные).

## Отличия от SERP Console
- Данные хранятся в своей базе (дашборд по сотням сайтов не ходит в Google на каждое открытие), история не теряется.
- Добавлено: типы поиска картинки/видео/вкладка «Новости», общий поиск по запросам и страницам всех сайтов, фильтр сайта по запросу/странице, CSV по всем экранам.
- Сотрудники и вход — портальные (`/users`), а не отдельная регистрация; доступ к инструменту — галочка «Трафик сайтов».
- Проверки и переобход идут в воркере: кнопка ставит задачу, страница показывает ход («Проверяю индексацию: 300 из 1200»).
