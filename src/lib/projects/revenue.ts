/**
 * «Проекты» → вкладка «Доходы» в Google-таблицах команд: доход сайтов по данным рекламных сетей, RPM и динамика.
 * Аккаунты сетей — `PrjRevAccount`: у команды может быть несколько аккаунтов каждой сети (подключает главный админ в
 *   «Заливка в Pinterest → Настройки»). Доход сайта записывается КОМАНДЕ САЙТА в портале (`siteTeams`), а не команде аккаунта:
 *   в одном аккаунте владельца лежат сайты Zewex и общей WexOra, сайты WexOra есть и в аккаунте партнёра. Сайт, которого
 *   в портале нет, достаётся команде аккаунта.
 * Ezoic: Big Data Analytics API v2 (https://api-gateway.ezoic.com/gateway/bdaservices/v2/docs), ключ в заголовке `X-API-Key`;
 *   по каждому сайту аккаунта — доход, визиты и просмотры по дням. Дни по America/Chicago: «вчера» закрывается около 08:00 по Киеву.
 * AdSense: Management API v2 (`reports:generate`, DATE × DOMAIN_NAME, доход в USD и просмотры страниц; визитов AdSense не отдаёт).
 *   Вход — OAuth (`/api/revenue/oauth/{start,callback}`, scope adsense.readonly), клиент Google Cloud — `PrjGoogleClient`
 *   (вводится там же в настройках) или `GOOGLE_OAUTH_CLIENT_ID/SECRET` из .env.
 * Mediavine: официального API нет. Берём те же отчёты, что рисует кабинет reporting.mediavine.com: `dashboard.mediavine.com/api/v1`,
 *   заголовок `Authorization: Bearer <jwt>`. Ключ — JWT из браузера владельца (localStorage → dashboard → jwt), живёт 7 дней: владелец
 *   вставляет его в настройках сам, по истечении сбор встаёт с ошибкой «ключ истёк». Только GET отчётов, раз в 6 часов.
 * `revenueTick` раз в 6 часов перезаписывает последние 75 дней каждого аккаунта (сети уточняют цифры прошедших дней) в `PrjRevStat`.
 * Сравнения: день к тому же дню недели неделей раньше, 7 дней к предыдущим 7, 30 к предыдущим 30; от 5% — зелёным / красным.
 */
import { prisma } from "@/lib/db";
import { decryptSecret } from "@/lib/crypto";
import type { Tab } from "./grid";

export const REVENUE_TAB = "Доходы";
const TZ = process.env.SHEETS_TZ || "Europe/Kyiv";
const KEEP_DAYS = 75;
const SYNC_EVERY_MS = 6 * 60 * 60_000;
export const SOURCE_LABEL: Record<string, string> = { ezoic: "Ezoic", adsense: "AdSense", mediavine: "Mediavine", idealmedia: "IdealMedia" };
/** Сети, которые портал сам не опрашивает: данные приносит закладка из браузера владельца (IdealMedia — кабинет без API-ключа). */
export const BOOKMARK_SOURCES = new Set(["idealmedia"]);

const dom = (s: string | null | undefined) => (s || "").toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/.*$/, "").trim();
const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const dm = (s: string) => `${s.slice(8, 10)}.${s.slice(5, 7)}`;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : Number(v) || 0);
const isDay = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s);
const todayIn = (tz: string) => { try { return new Date().toLocaleDateString("en-CA", { timeZone: tz }); } catch { return new Date().toISOString().slice(0, 10); } };

type ApiError = Error & { status?: number; code?: string };
type Row = { site: string; day: string; revenue: number; visits: number | null; pageviews: number | null };
/** Что отдала сеть: строки по дням, все сайты аккаунта, не собравшиеся сайты и начало перезаписываемого периода. */
type Fetched = { rows: Row[]; sites: string[]; failed: string[]; firstErr: string | null; date1: string };

// ───────────────────────────── Ezoic ─────────────────────────────

const EZOIC = "https://api-gateway.ezoic.com/gateway/bdaservices/v2";

async function ez<T>(key: string, path: string, body?: unknown, attempt = 0): Promise<T> {
  const res = await fetch(`${EZOIC}${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: { "X-API-Key": key, ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(90_000),
  });
  const j = (await res.json().catch(() => ({}))) as { error?: { code?: string; message?: string; details?: Array<{ field?: string; message?: string }> } };
  // Лимиты запросов у Ezoic не опубликованы: на 429 ждём и повторяем, на сбой сервера — тоже.
  if (res.status === 429 && attempt < 4) { await sleep(30_000 * (attempt + 1)); return ez<T>(key, path, body, attempt + 1); }
  if (res.status >= 500 && attempt < 2) { await sleep(5000 * (attempt + 1)); return ez<T>(key, path, body, attempt + 1); }
  if (!res.ok) {
    const d = j.error?.details?.[0];
    const e = new Error(`Ezoic ${res.status}${j.error?.code ? ` ${j.error.code}` : ""}: ${j.error?.message ?? res.statusText}${d?.message ? ` (${d.field ?? ""} ${d.message})` : ""}`) as ApiError;
    e.status = res.status; e.code = j.error?.code;
    throw e;
  }
  return j as T;
}

/** Сайты аккаунта Ezoic — заодно проверка ключа. */
export async function ezoicDomains(key: string): Promise<Array<{ id: number; domain: string }>> {
  const j = await ez<{ domains?: Array<{ domain_id?: number; domain_name?: string }> }>(key, "/domains");
  return (j.domains ?? []).map((d) => ({ id: Number(d.domain_id), domain: dom(d.domain_name) })).filter((d) => d.id > 0 && d.domain);
}

async function fetchEzoic(key: string): Promise<Fetched> {
  const domains = await ezoicDomains(key);
  // Имена метрик берём из справочника колонок набора pageview, а не на веру.
  const cols = await ez<{ columns?: Array<{ name?: string }> }>(key, "/columns?data_set=pageview&column_type=metric");
  const have = new Set((cols.columns ?? []).map((c) => c.name));
  if (!have.has("revenue")) throw new Error("Ezoic: в наборе pageview нет метрики revenue — API изменился");
  const metrics = ["revenue", "visits", "pageviews"].filter((m) => have.has(m));
  const date2 = addDays(todayIn("America/Chicago"), -1), date1 = addDays(date2, -(KEEP_DAYS - 1));
  const rows: Row[] = [], failed: string[] = []; let firstErr: string | null = null;
  for (const d of domains) {
    try {
      const j = await ez<{ rows?: Array<Record<string, unknown>> }>(key, "/query", {
        data_set: "pageview", date_range: { start_date: date1, end_date: date2 }, dimensions: ["report_day"], metrics,
        sort: [{ column: "report_day", direction: "asc" }], limit: 1000, domain_id: d.id,
      });
      for (const r of j.rows ?? []) {
        const day = String(r.report_day ?? "").slice(0, 10);
        if (isDay(day) && day >= date1 && day <= date2) rows.push({ site: d.domain, day, revenue: num(r.revenue), visits: have.has("visits") ? Math.round(num(r.visits)) : null, pageviews: have.has("pageviews") ? Math.round(num(r.pageviews)) : null });
      }
    } catch (e) {
      const st = (e as ApiError).status; if (st === 401 || st === 403) throw e;
      failed.push(d.domain); firstErr ??= e instanceof Error ? e.message.slice(0, 120) : String(e);
      console.warn(`[revenue] ezoic ${d.domain}: не собран: ${e instanceof Error ? e.message.slice(0, 160) : String(e)}`);
    }
    await sleep(400);
  }
  if (domains.length && failed.length === domains.length) throw new Error(firstErr ?? "Ezoic: ни один сайт не собран");
  return { rows, sites: domains.map((d) => d.domain), failed, firstErr, date1 };
}

// ───────────────────────────── Mediavine ─────────────────────────────

const MEDIAVINE = "https://dashboard.mediavine.com/api/v1";
const MV_KEY_ERR = "Mediavine: ключ истёк или не подходит — нужен новый (закладка «Ключ Mediavine → портал»)";

/**
 * Каким аккаунтам Mediavine, подключённым этим пользователем, нужен новый ключ: срок в ключе вышел или Mediavine его отверг.
 * Для большого окна-напоминания на всех страницах; сбой запроса не должен ронять страницу.
 */
export async function mediavineKeyAlerts(userId: string): Promise<Array<{ label: string; exp: string | null }>> {
  try {
    const accs = await prisma.prjRevAccount.findMany({ where: { source: "mediavine", updatedById: userId }, select: { label: true, secretEnc: true, lastError: true } });
    const out: Array<{ label: string; exp: string | null }> = [];
    for (const a of accs) {
      let exp: string | null = null;
      try { exp = mediavineKeyInfo(decryptSecret(a.secretEnc))?.exp ?? null; } catch { /* ключ шифрования сменился — тоже нужен новый */ }
      if (!exp || Date.parse(exp) < Date.now() || a.lastError === MV_KEY_ERR) out.push({ label: a.label, exp });
    }
    return out;
  } catch { return []; }
}

/** Что зашито в ключ Mediavine (JWT): номер пользователя и срок. Подпись не проверяем — это делает сам Mediavine. */
export function mediavineKeyInfo(jwt: string): { userId: number; exp: string } | null {
  const parts = jwt.split(".");
  if (parts.length !== 3) return null;
  try {
    const p = JSON.parse(Buffer.from(parts[1].replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8")) as { user_id?: unknown; exp?: unknown };
    const userId = Number(p.user_id), exp = Number(p.exp);
    return userId > 0 && exp > 0 ? { userId, exp: new Date(exp * 1000).toISOString() } : null;
  } catch { return null; }
}

async function mv<T>(jwt: string, path: string, attempt = 0): Promise<T> {
  const r = await fetch(`${MEDIAVINE}${path}`, { headers: { Authorization: `Bearer ${jwt}`, Accept: "application/json" }, signal: AbortSignal.timeout(30_000) });
  if (r.status === 401 || r.status === 403) { const e = new Error(MV_KEY_ERR) as ApiError; e.status = r.status; throw e; }
  if ((r.status === 429 || r.status >= 500) && attempt < 2) { await sleep(3000 * (attempt + 1)); return mv<T>(jwt, path, attempt + 1); }
  if (!r.ok) { const e = new Error(`Mediavine ${path.split("?")[0]}: HTTP ${r.status}`) as ApiError; e.status = r.status; throw e; }
  return (await r.json()) as T;
}

/** Первое значение ключа name в глубине ответа (формат ответов внутреннего API не описан — ищем терпимо). */
function deep(o: unknown, name: string, depth = 0): unknown {
  if (!o || typeof o !== "object" || depth > 5) return undefined;
  const rec = o as Record<string, unknown>;
  if (name in rec && rec[name] != null) return rec[name];
  for (const v of Object.values(rec)) { const x = deep(v, name, depth + 1); if (x !== undefined) return x; }
  return undefined;
}

/** Сайты аккаунта Mediavine: номера сайтов пользователя → домены. */
export async function mediavineSites(jwt: string): Promise<Array<{ id: number; domain: string }>> {
  const info = mediavineKeyInfo(jwt);
  if (!info) throw new Error("Mediavine: это не ключ входа (нужна строка jwt из трёх частей через точку)");
  const user = await mv<unknown>(jwt, `/users/${info.userId}`);
  const ids = deep(user, "site_ids");
  if (!Array.isArray(ids) || !ids.length) throw new Error("Mediavine: в ответе нет списка сайтов (site_ids) — формат кабинета изменился");
  const out: Array<{ id: number; domain: string }> = [];
  for (const id of ids.map(Number).filter((n) => n > 0)) {
    try { const d = dom(String(deep(await mv<unknown>(jwt, `/sites/${id}`), "domain") ?? "")); if (d) out.push({ id, domain: d }); }
    catch (e) { if ((e as ApiError).status === 401 || (e as ApiError).status === 403) throw e; }
    await sleep(300);
  }
  return out;
}

async function fetchMediavine(jwt: string): Promise<Fetched> {
  const sites = await mediavineSites(jwt);
  // Дни Mediavine — по времени восточного побережья США; «вчера» кабинет отдаёт уже с утра (сначала оценкой, потом уточняет).
  const date2 = addDays(todayIn("America/New_York"), -1), date1 = addDays(date2, -(KEEP_DAYS - 1));
  const rows: Row[] = [], failed: string[] = [], closed: string[] = []; let firstErr: string | null = null;
  for (const s of sites) {
    try {
      const j = await mv<{ earnings?: Array<Record<string, unknown>> }>(jwt, `/sites/${s.id}/reports/metrics/earnings?start_date=${date1}&end_date=${date2}`);
      if (!Array.isArray(j.earnings)) throw new Error("в ответе нет earnings");
      // Сайт заведён в Mediavine, но реклама на нём не запущена (доход 0 за всё окно): строки не пишем, иначе его сессии
      // сложатся с визитами Ezoic того же сайта и испортят RPM.
      if (!j.earnings.some((r) => num(r.revenue) > 0)) { await sleep(300); continue; }
      for (const r of j.earnings) {
        const day = String(r.date ?? "").replace(/\//g, "-").slice(0, 10);
        if (isDay(day) && day >= date1 && day <= date2) rows.push({ site: s.domain, day, revenue: num(r.revenue), visits: r.sessions == null ? null : Math.round(num(r.sessions)), pageviews: r.pageviews == null ? null : Math.round(num(r.pageviews)) });
      }
    } catch (e) {
      // 401/403 на отчёт одного сайта при рабочем ключе: Mediavine не даёт отчёт по этому сайту (не запущен или нет прав) — пропускаем молча.
      const st = (e as ApiError).status; if (st === 401 || st === 403) { closed.push(s.domain); await sleep(300); continue; }
      failed.push(s.domain); firstErr ??= e instanceof Error ? e.message.slice(0, 120) : String(e);
      console.warn(`[revenue] mediavine ${s.domain}: не собран: ${e instanceof Error ? e.message.slice(0, 160) : String(e)}`);
    }
    await sleep(500);
  }
  if (sites.length && closed.length === sites.length) { const e = new Error(MV_KEY_ERR) as ApiError; e.status = 401; throw e; }
  if (sites.length && failed.length + closed.length === sites.length) throw new Error(firstErr ?? "Mediavine: ни один сайт не собран");
  if (closed.length) console.log(`[revenue] mediavine: отчёт закрыт у ${closed.length} сайтов: ${closed.join(", ")}`);
  return { rows, sites: sites.filter((s) => !closed.includes(s.domain)).map((s) => s.domain), failed, firstErr, date1 };
}

/** Сколько полных недель назад держим доход по страницам Mediavine. */
const MV_PAGE_WEEKS = 13;
const mondayOf = (d: string) => addDays(d, -((new Date(Date.parse(`${d}T00:00:00Z`)).getUTCDay() + 6) % 7));

/**
 * Доход по страницам Mediavine → PrjRevPage: по каждому сайту с рекламой досбор полных недель, которых ещё нет
 * (последняя полная неделя пересобирается, пока ей меньше 10 дней: Mediavine уточняет цифры). Сбой не отменяет сбор по сайтам.
 */
export async function syncMediavinePages(accountId: string, teamOf: (site: string) => string): Promise<number> {
  const acc = await prisma.prjRevAccount.findUnique({ where: { id: accountId } });
  if (!acc || acc.source !== "mediavine") return 0;
  const jwt = decryptSecret(acc.secretEnc);
  const earning = new Set((await prisma.prjRevStat.groupBy({ by: ["site"], where: { accountId }, _sum: { revenue: true } })).filter((r) => (r._sum.revenue ?? 0) > 0).map((r) => r.site));
  const sites = (await mediavineSites(jwt)).filter((s) => earning.has(s.domain));
  const today = todayIn("America/New_York");
  const last = addDays(mondayOf(today), -7); // понедельник последней полной недели
  const weeks = Array.from({ length: MV_PAGE_WEEKS }, (_, i) => addDays(last, -7 * i));
  let n = 0;
  for (const s of sites) {
    const have = new Set((await prisma.prjRevPage.groupBy({ by: ["week"], where: { accountId, site: s.domain } })).map((r) => r.week));
    for (const w of weeks) {
      const fresh = addDays(w, 16) > today; // неделя закончилась меньше 10 дней назад
      if (have.has(w) && !fresh) continue;
      const rows: Array<{ path: string; revenue: number; pageviews: number }> = [];
      for (let page = 1; page <= 30; page++) {
        const j = await mv<{ pages?: Array<Record<string, unknown>>; meta?: { total_count?: number } }>(jwt, `/sites/${s.id}/reports/pages?start_date=${w}&end_date=${addDays(w, 6)}&per_page=200&page=${page}`);
        const part = j.pages ?? [];
        for (const r of part) rows.push({ path: String(r.path ?? "").slice(0, 700), revenue: num(r.page_revenue), pageviews: Math.round(num(r.pageviews)) });
        await sleep(300);
        if (part.length < 200 || rows.length >= (j.meta?.total_count ?? 0)) break;
      }
      const data = rows.filter((r) => r.path && (r.revenue > 0 || r.pageviews > 0)).map((r) => ({ ...r, accountId, teamId: teamOf(s.domain), source: "mediavine", site: s.domain, week: w }));
      await prisma.$transaction([prisma.prjRevPage.deleteMany({ where: { accountId, site: s.domain, week: w } }), ...(data.length ? [prisma.prjRevPage.createMany({ data })] : [])]);
      n += data.length;
    }
  }
  return n;
}

// ───────────────────────────── Google AdSense ─────────────────────────────

const ADSENSE = "https://adsense.googleapis.com/v2";
const GOOGLE_TOKEN = "https://oauth2.googleapis.com/token";
const ADSENSE_SCOPES = ["https://www.googleapis.com/auth/adsense.readonly", "openid", "https://www.googleapis.com/auth/userinfo.email"];
const appBase = () => (process.env.APP_URL || "https://zewex.tools").replace(/\/+$/, "");
export const adsenseRedirectUri = () => `${appBase()}/api/revenue/oauth/callback`;

/** OAuth-клиент Google Cloud: из настроек портала, иначе из .env (общий с «Трафиком сайтов»). */
export async function googleClient(): Promise<{ clientId: string; clientSecret: string } | null> {
  const row = await prisma.prjGoogleClient.findUnique({ where: { id: 1 } });
  if (row) { try { return { clientId: row.clientId, clientSecret: decryptSecret(row.secretEnc) }; } catch { /* ключ шифрования сменился — пробуем .env */ } }
  const clientId = process.env.GOOGLE_OAUTH_CLIENT_ID, clientSecret = process.env.GOOGLE_OAUTH_CLIENT_SECRET;
  return clientId && clientSecret ? { clientId, clientSecret } : null;
}

export async function adsenseStartUrl(state: string): Promise<string> {
  const cfg = await googleClient();
  if (!cfg) throw new Error("OAuth-клиент Google не задан");
  const q = new URLSearchParams({ client_id: cfg.clientId, redirect_uri: adsenseRedirectUri(), response_type: "code", scope: ADSENSE_SCOPES.join(" "), access_type: "offline", prompt: "consent select_account", state });
  return `https://accounts.google.com/o/oauth2/v2/auth?${q}`;
}

type GToken = { access_token?: string; refresh_token?: string; error?: string; error_description?: string };
async function googleToken(params: Record<string, string>): Promise<GToken & { access_token: string }> {
  const cfg = await googleClient();
  if (!cfg) throw new Error("OAuth-клиент Google не задан");
  const r = await fetch(GOOGLE_TOKEN, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ ...params, client_id: cfg.clientId, client_secret: cfg.clientSecret }), signal: AbortSignal.timeout(30_000) });
  const j = (await r.json().catch(() => ({}))) as GToken;
  if (!r.ok || !j.access_token) {
    const e = new Error(j.error === "invalid_grant" ? "Google отозвал доступ — подключите аккаунт AdSense заново" : `Google: ${j.error_description || j.error || `HTTP ${r.status}`}`) as ApiError;
    e.status = j.error === "invalid_grant" || j.error === "invalid_client" ? 401 : r.status; e.code = j.error;
    throw e;
  }
  return j as GToken & { access_token: string };
}

/** Обмен кода согласия на refresh token; заодно почта Google и число аккаунтов AdSense (проверка, что API включён и аккаунт есть). */
export async function adsenseExchange(code: string): Promise<{ refreshToken: string; email: string; accounts: number }> {
  const t = await googleToken({ code, redirect_uri: adsenseRedirectUri(), grant_type: "authorization_code" });
  if (!t.refresh_token) throw new Error("Google не выдал постоянный доступ. Откройте myaccount.google.com/permissions, удалите доступ этого приложения и подключите заново.");
  const ui = await fetch("https://openidconnect.googleapis.com/v1/userinfo", { headers: { Authorization: `Bearer ${t.access_token}` }, signal: AbortSignal.timeout(30_000) });
  const email = ((await ui.json().catch(() => ({}))) as { email?: string }).email ?? "";
  const accounts = await adsenseAccounts(t.access_token);
  return { refreshToken: t.refresh_token, email, accounts: accounts.length };
}

async function ads<T>(token: string, path: string, attempt = 0): Promise<T> {
  const res = await fetch(`${ADSENSE}${path}`, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(90_000) });
  const j = (await res.json().catch(() => ({}))) as { error?: { message?: string; status?: string } };
  if ((res.status === 429 || res.status >= 500) && attempt < 3) { await sleep(15_000 * (attempt + 1)); return ads<T>(token, path, attempt + 1); }
  if (!res.ok) { const e = new Error(`AdSense ${res.status}${j.error?.status ? ` ${j.error.status}` : ""}: ${j.error?.message ?? res.statusText}`) as ApiError; e.status = res.status; throw e; }
  return j as T;
}

type AdsAccount = { name: string; tz: string };
async function adsenseAccounts(token: string): Promise<AdsAccount[]> {
  const j = await ads<{ accounts?: Array<{ name?: string; timeZone?: { id?: string } }> }>(token, "/accounts");
  return (j.accounts ?? []).filter((a) => a.name).map((a) => ({ name: a.name!, tz: a.timeZone?.id || "America/Los_Angeles" }));
}

async function fetchAdsense(refreshToken: string): Promise<Fetched> {
  const token = (await googleToken({ refresh_token: refreshToken, grant_type: "refresh_token" })).access_token;
  const accounts = await adsenseAccounts(token);
  if (!accounts.length) throw new Error("AdSense: у этого аккаунта Google нет аккаунта AdSense");
  const acc = new Map<string, Row>(); const sites = new Set<string>(); let first = "";
  for (const a of accounts) {
    const date2 = addDays(todayIn(a.tz), -1), date1 = addDays(date2, -(KEEP_DAYS - 1));
    if (!first || date1 < first) first = date1;
    const q = new URLSearchParams({ dateRange: "CUSTOM", currencyCode: "USD", reportingTimeZone: "ACCOUNT_TIME_ZONE", limit: "50000" });
    for (const [k, d] of [["startDate", date1], ["endDate", date2]] as const) { q.set(`${k}.year`, String(+d.slice(0, 4))); q.set(`${k}.month`, String(+d.slice(5, 7))); q.set(`${k}.day`, String(+d.slice(8, 10))); }
    for (const d of ["DATE", "DOMAIN_NAME"]) q.append("dimensions", d);
    for (const m of ["ESTIMATED_EARNINGS", "PAGE_VIEWS"]) q.append("metrics", m);
    const j = await ads<{ headers?: Array<{ name?: string }>; rows?: Array<{ cells?: Array<{ value?: string }> }> }>(token, `/${a.name}/reports:generate?${q}`);
    const col = (n: string) => (j.headers ?? []).findIndex((h) => h.name === n);
    const [cd, cs, ce, cp] = [col("DATE"), col("DOMAIN_NAME"), col("ESTIMATED_EARNINGS"), col("PAGE_VIEWS")];
    if ((j.rows ?? []).length && (cd < 0 || cs < 0 || ce < 0)) throw new Error("AdSense: в отчёте нет колонок DATE / DOMAIN_NAME / ESTIMATED_EARNINGS — API изменился");
    for (const r of j.rows ?? []) {
      const day = String(r.cells?.[cd]?.value ?? "").slice(0, 10), site = dom(r.cells?.[cs]?.value);
      if (!isDay(day) || !site) continue;
      sites.add(site);
      // www и поддомены одного домена AdSense отдаёт отдельными строками — складываем по домену без www.
      const k = `${site}|${day}`, cur = acc.get(k) ?? acc.set(k, { site, day, revenue: 0, visits: null, pageviews: cp >= 0 ? 0 : null }).get(k)!;
      cur.revenue += num(r.cells?.[ce]?.value);
      if (cp >= 0) cur.pageviews = (cur.pageviews ?? 0) + Math.round(num(r.cells?.[cp]?.value));
    }
  }
  return { rows: [...acc.values()], sites: [...sites], failed: [], firstErr: null, date1: first };
}

// ───────────────────────────── Сбор ─────────────────────────────

/** Домен → команда сайта в портале (все команды): доступы к сайтам, затем сайты пинов, статей и блога. */
export async function siteTeams(): Promise<Map<string, string>> {
  const [access, pin, art, blog] = await Promise.all([
    prisma.siteAccess.findMany({ select: { baseUrl: true, name: true, teamId: true } }),
    prisma.pinSite.findMany({ select: { name: true, teamId: true } }),
    prisma.artSite.findMany({ select: { name: true, teamId: true } }),
    prisma.blogSite.findMany({ select: { name: true, teamId: true } }),
  ]);
  const out = new Map<string, string>();
  const put = (d: string, teamId: string | null) => { if (d && teamId && !out.has(d)) out.set(d, teamId); };
  for (const a of access) put(dom(a.baseUrl) || dom(a.name), a.teamId);
  for (const s of [...pin, ...art, ...blog]) put(dom(s.name), s.teamId);
  return out;
}

export type RevSync = { sites: number; withData: number; days: number; failed: string[] };

/** Сбор одного аккаунта сети: строки по дням → `PrjRevStat` (сайты, которые собрались, перезаписываются за весь период). */
export async function syncAccount(id: string): Promise<RevSync> {
  const acc = await prisma.prjRevAccount.findUnique({ where: { id } });
  if (!acc) throw new Error("аккаунт не найден");
  if (BOOKMARK_SOURCES.has(acc.source)) throw new Error("эту сеть приносит закладка из браузера, портал её сам не опрашивает");
  await prisma.prjRevAccount.update({ where: { id }, data: { lastTryAt: new Date() } });
  try {
    const secret = decryptSecret(acc.secretEnc);
    const f = acc.source === "adsense" ? await fetchAdsense(secret) : acc.source === "mediavine" ? await fetchMediavine(secret) : await fetchEzoic(secret);
    const teams = await siteTeams();
    const teamOf = (site: string) => teams.get(site) ?? acc.teamId;
    const uniq = [...new Map(f.rows.map((r) => [`${r.site}|${r.day}`, r])).values()];
    const ok = f.sites.filter((s) => !f.failed.includes(s));
    const data = uniq.map((r) => ({ ...r, accountId: id, source: acc.source, teamId: teamOf(r.site) }));
    await prisma.$transaction(async (tx) => {
      await tx.prjRevStat.deleteMany({ where: { accountId: id, day: { gte: f.date1 }, site: { in: ok } } });
      for (let i = 0; i < data.length; i += 2000) await tx.prjRevStat.createMany({ data: data.slice(i, i + 2000) });
    }, { timeout: 60_000 });
    const days = new Map<string, number>();
    for (const r of uniq) days.set(r.site, (days.get(r.site) ?? 0) + 1);
    const names = new Map((await prisma.team.findMany({ select: { id: true, name: true } })).map((t) => [t.id, t.name]));
    const sites = f.sites.map((s) => ({ site: s, days: days.get(s) ?? 0, team: names.get(teamOf(s)) ?? "", ...(teams.has(s) ? {} : { unknown: true }), ...(f.failed.includes(s) ? { failed: true } : {}) })).slice(0, 500);
    await prisma.prjRevAccount.update({ where: { id }, data: { lastSyncAt: new Date(), sites, lastError: f.failed.length ? `не собраны (${f.failed.length}): ${f.failed.join(", ")} — ${f.firstErr ?? ""}`.slice(0, 250) : null } });
    if (acc.source === "mediavine") await syncMediavinePages(id, teamOf).then((p) => { if (p) console.log(`[revenue] mediavine: страниц с доходом записано ${p}`); }).catch((e) => console.warn(`[revenue] mediavine страницы: ${e instanceof Error ? e.message.slice(0, 160) : String(e)}`));
    return { sites: f.sites.length, withData: days.size, days: uniq.length, failed: f.failed };
  } catch (e) {
    await prisma.prjRevAccount.update({ where: { id }, data: { lastError: (e instanceof Error ? e.message : String(e)).slice(0, 250) } }).catch(() => null);
    throw e;
  }
}

let busy = false;
/** Тик воркера (раз в 10 мин): новый аккаунт — сразу, дальше раз в 6 часов; после сбоя повтор не чаще раза в час. */
export async function revenueTick(now = new Date()): Promise<{ synced: string[]; errors: string[] }> {
  if (busy) return { synced: [], errors: [] };
  busy = true;
  const synced: string[] = [], errors: string[] = [];
  try {
    for (const a of await prisma.prjRevAccount.findMany({ where: { source: { notIn: [...BOOKMARK_SOURCES] } }, select: { id: true, source: true, label: true, lastSyncAt: true, lastTryAt: true } })) {
      const due = !a.lastSyncAt || now.getTime() - a.lastSyncAt.getTime() >= SYNC_EVERY_MS;
      if (!due || (a.lastTryAt && now.getTime() - a.lastTryAt.getTime() < 60 * 60_000)) continue;
      try { const r = await syncAccount(a.id); synced.push(`${a.source} «${a.label}»: сайтов с данными ${r.withData}/${r.sites}, строк ${r.days}${r.failed.length ? `, не собраны ${r.failed.length}` : ""}`); }
      catch (e) { errors.push(`${a.source} «${a.label}»: ${e instanceof Error ? e.message : String(e)}`); }
    }
  } finally {
    busy = false;
  }
  return { synced, errors };
}

// ───────────────────────────── Вкладка «Доходы» ─────────────────────────────

type Color = "g" | "r" | "y" | "x" | "b";
type Cell = { text: string; color: Color | null };
type Series = Map<string, number>;
const sum = (m: Series, end: string, n: number) => { let s = 0; for (let i = 0; i < n; i++) s += m.get(addDays(end, -i)) ?? 0; return s; };
const int = (n: number) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, " ");
const usd = (n: number) => (n >= 100 ? `$${int(n)}` : `$${n.toFixed(2)}`);

/** Клетка «значение ▲/▼ процент»: рост от 5% — зелёный, падение от 5% — красный. */
function cmp(cur: number, prev: number, f: (n: number) => string): Cell {
  if (cur === 0 && prev === 0) return { text: f(0), color: "x" };
  if (prev === 0) return { text: `${f(cur)} ▲ с нуля`, color: "g" };
  const d = Math.round(((cur - prev) / prev) * 100);
  if (d >= 5) return { text: `${f(cur)} ▲${d}%`, color: "g" };
  if (d <= -5) return { text: `${f(cur)} ▼${-d}%`, color: "r" };
  return { text: `${f(cur)} ≈`, color: null };
}

type S = { site: string; ez: Series; ad: Series; all: Series; vis: Series; pv: Series; lastEz: string; hasEz: boolean; hasAd: boolean };
const blank = (site: string): S => ({ site, ez: new Map(), ad: new Map(), all: new Map(), vis: new Map(), pv: new Map(), lastEz: "", hasEz: false, hasAd: false });
const add = (m: Series, d: string, v: number) => m.set(d, (m.get(d) ?? 0) + v);
const rpmOf = (rev: number, n: number) => (n > 0 ? (rev / n) * 1000 : 0);
const REV_SELECT = { accountId: true, source: true, site: true, day: true, revenue: true, visits: true, pageviews: true } as const;
type RevRow = { source: string; site: string; day: string; revenue: number; visits: number | null; pageviews: number | null };

/** Дневные ряды по сайтам и общий последний день `end` — одинаковые для вкладки «Доходы» и колонок дохода на «Трафике». */
function revSeries(rows: RevRow[]): { by: Map<string, S>; end: string } {
  const by = new Map<string, S>();
  let lastAny = "";
  for (const r of rows) {
    const s = by.get(r.site) ?? by.set(r.site, blank(r.site)).get(r.site)!;
    add(s.all, r.day, r.revenue);
    if (r.source === "idealmedia") { if (r.day > lastAny) lastAny = r.day; continue; } // только в общий доход: своих визитов для RPM не даёт
    if (r.source === "ezoic" || r.source === "mediavine") { s.hasEz = true; add(s.ez, r.day, r.revenue); if (r.visits != null) add(s.vis, r.day, r.visits); if (r.day > s.lastEz) s.lastEz = r.day; }
    else { s.hasAd = true; add(s.ad, r.day, r.revenue); if (r.pageviews != null) add(s.pv, r.day, r.pageviews); }
    if (r.day > lastAny) lastAny = r.day;
  }
  // Общий последний день: до которого дошло большинство сайтов Ezoic (свежий день сначала появляется у одного-двух сайтов —
  // 03.12.2026 итог за такой день показывал $0 ▼100%). Без Ezoic — последний день, что есть.
  const lastCount = new Map<string, number>();
  for (const s of by.values()) if (s.lastEz) lastCount.set(s.lastEz, (lastCount.get(s.lastEz) ?? 0) + 1);
  const end = [...lastCount].sort((a, b) => b[1] - a[1] || b[0].localeCompare(a[0]))[0]?.[0] ?? lastAny;
  return { by, end };
}

type RevRaw = { r7: number; p7: number; d7: number; dp7: number; vis: boolean };
export type RevWeek = { end: string; sites: Map<string, { revenue: Cell; rpm: Cell }>; raw: Map<string, RevRaw> };
/**
 * Для вкладки «Трафик»: общий доход сайта (все сети) за 7 дней и общий RPM за 7 дней с изменением к предыдущим 7 дням —
 * те же цифры, что в блоках «Всего» вкладки «Доходы» (RPM — на 1000 визитов Ezoic, у сайта без Ezoic — на 1000 просмотров AdSense).
 */
export async function revenueWeek(teamSlug: string, today: string): Promise<RevWeek> {
  const out: RevWeek = { end: "", sites: new Map(), raw: new Map() };
  const team = await prisma.team.findUnique({ where: { slug: teamSlug }, select: { id: true } });
  if (!team) return out;
  const { by, end } = revSeries(await prisma.prjRevStat.findMany({ where: { teamId: team.id, day: { gte: addDays(today, -(KEEP_DAYS + 2)) } }, select: REV_SELECT }));
  out.end = end;
  for (const s of by.values()) {
    const den = s.vis.size ? s.vis : s.pv, prev = addDays(end, -7);
    out.raw.set(s.site, { r7: sum(s.all, end, 7), p7: sum(s.all, prev, 7), d7: sum(den, end, 7), dp7: sum(den, prev, 7), vis: s.vis.size > 0 });
    out.sites.set(s.site, {
      revenue: cmp(sum(s.all, end, 7), sum(s.all, prev, 7), usd),
      rpm: den.size ? cmp(rpmOf(sum(s.all, end, 7), sum(den, end, 7)), rpmOf(sum(s.all, prev, 7), sum(den, prev, 7)), usd) : { text: "—", color: "x" },
    });
  }
  return out;
}

/**
 * Итог блока «Доход · 7 дней» на «Трафике» по сайтам вкладки: общий доход и общий RPM. RPM — как в итоге «Доходов»: доход только
 * сайтов с визитами Ezoic на их визиты (если таких нет — на просмотры AdSense). null — по этим сайтам нет данных сетей.
 */
export function revenueWeekTotal(rev: RevWeek, domains: string[]): { revenue: Cell; rpm: Cell } | null {
  const list = domains.map((d) => rev.raw.get(d)).filter((x): x is RevRaw => !!x);
  if (!list.length) return null;
  const anyVis = list.some((x) => x.vis);
  const base = list.filter((x) => (anyVis ? x.vis : x.d7 > 0 || x.dp7 > 0));
  const tot = (a: RevRaw[], k: "r7" | "p7" | "d7" | "dp7") => a.reduce((n, x) => n + x[k], 0);
  return {
    revenue: cmp(tot(list, "r7"), tot(list, "p7"), usd),
    rpm: base.length ? cmp(rpmOf(tot(base, "r7"), tot(base, "d7")), rpmOf(tot(base, "p7"), tot(base, "dp7")), usd) : { text: "—", color: "x" },
  };
}

/**
 * Вкладка «Доходы» команды (расклад владельца 03.12.2026): одна строка = один сайт, по убыванию общего дохода за 30 дней;
 * первая строка — итог. Блоки: общий доход, общий RPM, Ezoic (доход и свой RPM), AdSense (доход и свой RPM), визиты Ezoic; в каждом — день / 7 дней / 30 дней
 * с приростом к прошлому такому же периоду.
 * Все сети считаются ЗА ОДНИ И ТЕ ЖЕ ДНИ — до общего последнего дня `end`: это день, до которого дошло большинство сайтов Ezoic
 * (он закрывает дни позже AdSense). Более свежие дни AdSense не показываются, пока их нет у Ezoic.
 * Общий RPM = весь доход сайта (Ezoic + AdSense) на 1000 визитов по счёту Ezoic. У сайта без Ezoic визитов нет — там RPM
 * считается на 1000 просмотров страниц AdSense, это помечено в примечании.
 * kinds — ниша сайта из сетки (домен → «женские» / «декор» / …). Чужие адреса из AdSense (сайта нет в портале и доход
 * меньше $1 за весь период) не показываются. null — у команды нет ни аккаунтов сетей, ни данных.
 */
export async function buildRevenueTab(teamSlug: string, kinds: Map<string, string>, today: string): Promise<Tab | null> {
  const team = await prisma.team.findUnique({ where: { slug: teamSlug }, select: { id: true } });
  if (!team) return null;
  const rows = await prisma.prjRevStat.findMany({ where: { teamId: team.id, day: { gte: addDays(today, -(KEEP_DAYS + 2)) } }, select: REV_SELECT });
  // Состояние сбора: аккаунты самой команды и чужие аккаунты, в которых нашлись её сайты.
  const accounts = await prisma.prjRevAccount.findMany({ where: { OR: [{ teamId: team.id }, { id: { in: [...new Set(rows.map((r) => r.accountId))] } }] }, orderBy: [{ source: "asc" }, { createdAt: "asc" }], select: { source: true, label: true, lastSyncAt: true, lastError: true } });
  if (!accounts.length && !rows.length) return null;

  const { by, end } = revSeries(rows);
  const total75 = (s: S) => { let t = 0; for (const v of s.all.values()) t += v; return t; };
  const all = [...by.values()];
  const list = all.filter((s) => kinds.has(s.site) || total75(s) >= 1);
  const hidden = all.length - list.length;
  list.sort((a, b) => sum(b.all, end, 30) - sum(a.all, end, 30) || a.site.localeCompare(b.site));
  // Итог. Общий RPM итога — доход только тех сайтов, у которых есть визиты Ezoic, на их визиты (иначе RPM завышался бы доходом сайтов без счётчика визитов).
  const total = blank("ИТОГО"); const visRev: Series = new Map();
  for (const s of list) {
    for (const [m, t] of [[s.ez, total.ez], [s.ad, total.ad], [s.all, total.all], [s.vis, total.vis], [s.pv, total.pv]] as const) for (const [d, v] of m) add(t, d, v);
    if (s.hasEz) for (const [d, v] of s.all) add(visRev, d, v);
    total.hasEz ||= s.hasEz; total.hasAd ||= s.hasAd;
  }

  const day = end ? `день ${dm(end)}` : "день";
  const h1 = ["САЙТ", "НИША", "ВСЕГО · ДОХОД", "", "", "ВСЕГО · RPM (ВЕСЬ ДОХОД НА 1000 ВИЗИТОВ)", "", "", "EZOIC · ДОХОД", "", "", "EZOIC · RPM (НА 1000 ВИЗИТОВ)", "", "", "ADSENSE · ДОХОД", "", "", "ADSENSE · RPM (НА 1000 ПРОСМОТРОВ)", "", "", "ВИЗИТЫ (EZOIC)", "", "ДАННЫЕ ПО", "ПРИМЕЧАНИЕ"];
  const trio = [day, "7 дней", "30 дней"];
  const h2 = ["", "", ...trio, ...trio, ...trio, ...trio, ...trio, ...trio, "7 дней", "30 дней", "", ""];
  const values: (string | number)[][] = [h1, h2];
  const colors: [number, number, Color][] = [];
  const rpm = (rev: number, n: number) => (n > 0 ? (rev / n) * 1000 : 0);
  const state = accounts.map((a) => `${SOURCE_LABEL[a.source] ?? a.source} «${a.label}»: ${a.lastError ? `ошибка — ${a.lastError}` : a.lastSyncAt ? `собрано ${a.lastSyncAt.toLocaleString("ru-RU", { timeZone: TZ, dateStyle: "short", timeStyle: "short" })}` : "первый сбор в течение 10 минут"}`).join("; ");
  // Три окна: день к тому же дню недели неделей раньше, 7 дней к предыдущим 7, 30 к предыдущим 30.
  const win: Array<[number, number]> = [[1, 7], [7, 7], [30, 30]];

  const line = (s: S, isTotal: boolean) => {
    const r = values.length; const row: (string | number)[] = [s.site, isTotal ? "" : kinds.get(s.site) ?? "—"];
    const put = (c: Cell) => { if (c.color) colors.push([r, row.length, c.color]); row.push(c.text); };
    const none = (n: number) => { for (let i = 0; i < n; i++) { colors.push([r, row.length, "x"]); row.push("—"); } };
    const money = (m: Series) => { for (const [n, back] of win) put(cmp(sum(m, end, n), sum(m, addDays(end, -back), n), usd)); };
    const notes: string[] = [];
    money(s.all);
    // Общий RPM: весь доход на визиты Ezoic; у сайта без Ezoic — на просмотры страниц AdSense.
    const hasVis = s.vis.size > 0, rev = isTotal ? visRev : s.all, den = hasVis ? s.vis : s.pv;
    if (den.size) for (const [n, back] of win) put(cmp(rpm(sum(rev, end, n), sum(den, end, n)), rpm(sum(rev, addDays(end, -back), n), sum(den, addDays(end, -back), n)), usd));
    else none(3);
    // RPM сети — как его считает сама сеть: Ezoic — доход Ezoic на 1000 визитов (EPMV), AdSense — доход AdSense на 1000 просмотров страниц.
    const own = (revM: Series, denM: Series) => { for (const [n, back] of win) put(cmp(rpm(sum(revM, end, n), sum(denM, end, n)), rpm(sum(revM, addDays(end, -back), n), sum(denM, addDays(end, -back), n)), usd)); };
    if (s.hasEz) { money(s.ez); if (hasVis) own(s.ez, s.vis); else none(3); } else none(6);
    if (s.hasAd) { money(s.ad); if (s.pv.size) own(s.ad, s.pv); else none(3); } else none(6);
    if (hasVis) { for (const [n, back] of win.slice(1)) put(cmp(sum(s.vis, end, n), sum(s.vis, addDays(end, -back), n), int)); } else none(2);
    if (isTotal) {
      if (state) notes.push(state);
      if (hidden) notes.push(`скрыто чужих адресов из AdSense без дохода: ${hidden}`);
    } else {
      if (!kinds.has(s.site)) notes.push("сайта нет в сетке портала");
      if (!hasVis && den.size) notes.push("нет Ezoic — RPM на 1000 просмотров страниц AdSense");
      if (s.hasEz && s.lastEz < end) notes.push(`Ezoic не отдал данные после ${dm(s.lastEz)}`);
    }
    row.push(end ? `по ${dm(end)}` : "—", notes.join("; "));
    if (isTotal) colors.push([r, 0, "y"]);
    values.push(row);
  };
  if (list.length) { line(total, true); for (const s of list) line(s, false); }
  else values.push(["нет данных", "", ...Array(20).fill("—"), "—", state]);

  const widths: Record<number, number> = { 0: 200, 1: 85, 22: 80, 23: 420 };
  for (let c = 2; c <= 21; c++) widths[c] = 112;
  return {
    title: REVENUE_TAB, values: values.slice(0, 300), colors: colors.filter(([r]) => r < 300),
    merges: [[0, 2, 0, 1], [0, 2, 1, 2], [0, 1, 2, 5], [0, 1, 5, 8], [0, 1, 8, 11], [0, 1, 11, 14], [0, 1, 14, 17], [0, 1, 17, 20], [0, 1, 20, 22], [0, 2, 22, 23], [0, 2, 23, 24]],
    widths, dates: [], groups: [2, 5, 8, 11, 14, 17, 20, 22], cols: h1.length, noteCol: -1, frozenCols: 1, totalRow: list.length > 0,
  };
}
