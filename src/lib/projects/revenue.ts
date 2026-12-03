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
export const SOURCE_LABEL: Record<string, string> = { ezoic: "Ezoic", adsense: "AdSense", mediavine: "Mediavine" };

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
async function siteTeams(): Promise<Map<string, string>> {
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
  await prisma.prjRevAccount.update({ where: { id }, data: { lastTryAt: new Date() } });
  try {
    const secret = decryptSecret(acc.secretEnc);
    const f = acc.source === "adsense" ? await fetchAdsense(secret) : await fetchEzoic(secret);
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
    for (const a of await prisma.prjRevAccount.findMany({ select: { id: true, source: true, label: true, lastSyncAt: true, lastTryAt: true } })) {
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

/**
 * Вкладка «Доходы» команды: первая строка — итог, дальше строка на пару «сайт + сеть» по убыванию дохода за 30 дней
 * (один сайт в двух аккаунтах одной сети складывается). kinds — ниша сайта из сетки (домен → «женские» / «декор» / …).
 * null — у команды нет ни аккаунтов сетей, ни данных (вкладку не создаём).
 */
export async function buildRevenueTab(teamSlug: string, kinds: Map<string, string>, today: string): Promise<Tab | null> {
  const team = await prisma.team.findUnique({ where: { slug: teamSlug }, select: { id: true } });
  if (!team) return null;
  const rows = await prisma.prjRevStat.findMany({ where: { teamId: team.id, day: { gte: addDays(today, -(KEEP_DAYS + 2)) } }, select: { accountId: true, source: true, site: true, day: true, revenue: true, visits: true, pageviews: true } });
  // Состояние сбора: аккаунты самой команды и чужие аккаунты, в которых нашлись её сайты.
  const accounts = await prisma.prjRevAccount.findMany({ where: { OR: [{ teamId: team.id }, { id: { in: [...new Set(rows.map((r) => r.accountId))] } }] }, orderBy: [{ source: "asc" }, { createdAt: "asc" }], select: { source: true, label: true, lastSyncAt: true, lastError: true } });
  if (!accounts.length && !rows.length) return null;

  type S = { site: string; source: string; rev: Series; vis: Series; pv: Series; last: string; hasVis: boolean; hasPv: boolean };
  const by = new Map<string, S>();
  const add = (m: Series, d: string, v: number) => m.set(d, (m.get(d) ?? 0) + v);
  for (const r of rows) {
    const k = `${r.source}|${r.site}`;
    const s = by.get(k) ?? by.set(k, { site: r.site, source: r.source, rev: new Map(), vis: new Map(), pv: new Map(), last: r.day, hasVis: false, hasPv: false }).get(k)!;
    add(s.rev, r.day, r.revenue);
    if (r.visits != null) { add(s.vis, r.day, r.visits); s.hasVis = true; }
    if (r.pageviews != null) { add(s.pv, r.day, r.pageviews); s.hasPv = true; }
    if (r.day > s.last) s.last = r.day;
  }
  const list = [...by.values()];
  // Общий последний день — тот, до которого дошло большинство сайтов: сеть закрывает дни с задержкой, и свежий день
  // сначала появляется у одного-двух сайтов (03.12.2026: 02.12 был у одного сайта из 41 — итог за день показывал $0 ▼100%).
  // Такой неполный день не считаем ни у кого, пока он не появится у большинства.
  const lastCount = new Map<string, number>();
  for (const s of list) lastCount.set(s.last, (lastCount.get(s.last) ?? 0) + 1);
  const end = [...lastCount].sort((a, b) => b[1] - a[1] || b[0].localeCompare(a[0]))[0]?.[0] ?? "";
  for (const s of list) if (s.last > end) s.last = end;
  list.sort((a, b) => sum(b.rev, end, 30) - sum(a.rev, end, 30) || a.site.localeCompare(b.site));
  // Итог: доход — по всем сетям; визиты и RPM на визит — только по строкам, где сеть отдаёт визиты (иначе RPM занижался бы).
  const total: S = { site: "ИТОГО", source: "", rev: new Map(), vis: new Map(), pv: new Map(), last: end, hasVis: false, hasPv: false };
  const visRev: Series = new Map(), pvRev: Series = new Map();
  for (const s of list) {
    for (const [d, v] of s.rev) { add(total.rev, d, v); if (s.hasVis) add(visRev, d, v); if (s.hasPv) add(pvRev, d, v); }
    for (const [d, v] of s.vis) add(total.vis, d, v);
    for (const [d, v] of s.pv) add(total.pv, d, v);
    total.hasVis ||= s.hasVis; total.hasPv ||= s.hasPv;
  }

  const h1 = ["САЙТ", "НИША", "СЕТЬ", "ДОХОД", "", "", "RPM · ДОХОД НА 1000 ВИЗИТОВ", "", "", "ВИЗИТЫ ПО ДАННЫМ СЕТИ", "", "", "RPM СТРАНИЦЫ", "ДАННЫЕ НА", "ПРИМЕЧАНИЕ"];
  const h2 = ["", "", "", "день", "7 дней", "30 дней", "день", "7 дней", "30 дней", "день", "7 дней", "30 дней", "30 дней · на 1000 просмотров", "", ""];
  const values: (string | number)[][] = [h1, h2];
  const colors: [number, number, Color][] = [];
  const rpm = (rev: number, n: number) => (n > 0 ? (rev / n) * 1000 : 0);
  const state = accounts.map((a) => `${SOURCE_LABEL[a.source] ?? a.source} «${a.label}»: ${a.lastError ? `ошибка — ${a.lastError}` : a.lastSyncAt ? `собрано ${a.lastSyncAt.toLocaleString("ru-RU", { timeZone: TZ, dateStyle: "short", timeStyle: "short" })}` : "первый сбор в течение 10 минут"}`).join("; ");

  const line = (s: S, isTotal: boolean) => {
    const r = values.length; const row: (string | number)[] = [s.site, isTotal ? "" : kinds.get(s.site) ?? "—", isTotal ? [...new Set(list.map((x) => SOURCE_LABEL[x.source] ?? x.source))].join(" + ") : SOURCE_LABEL[s.source] ?? s.source];
    const put = (c: Cell) => { if (c.color) colors.push([r, row.length, c.color]); row.push(c.text); };
    const none = (n: number) => { for (let i = 0; i < n; i++) { colors.push([r, row.length, "x"]); row.push("—"); } };
    const e = s.last;
    // Доход, с которым сравниваются визиты и просмотры: у итога — только строки сетей, отдающих этот знаменатель.
    const rv = isTotal ? visRev : s.rev, rp = isTotal ? pvRev : s.rev;
    // Три окна: день к тому же дню недели неделей раньше, 7 дней к предыдущим 7, 30 к предыдущим 30.
    const win: Array<[number, number]> = [[1, 7], [7, 7], [30, 30]];
    for (const [n, back] of win) put(cmp(sum(s.rev, e, n), sum(s.rev, addDays(e, -back), n), usd));
    if (s.hasVis) {
      for (const [n, back] of win) put(cmp(rpm(sum(rv, e, n), sum(s.vis, e, n)), rpm(sum(rv, addDays(e, -back), n), sum(s.vis, addDays(e, -back), n)), usd));
      for (const [n, back] of win) put(cmp(sum(s.vis, e, n), sum(s.vis, addDays(e, -back), n), int));
    } else none(6);
    if (s.hasPv) put(cmp(rpm(sum(rp, e, 30), sum(s.pv, e, 30)), rpm(sum(rp, addDays(e, -30), 30), sum(s.pv, addDays(e, -30), 30)), usd)); else none(1);
    const notes: string[] = [];
    if (isTotal) { if (state) notes.push(state); }
    else {
      if (!kinds.has(s.site)) notes.push("сайта нет в сетке портала");
      if (!s.hasVis) notes.push("сеть не отдаёт визиты — считается только RPM страницы");
      if (e < end) notes.push(`сеть не отдала данные после ${dm(e)}`);
    }
    row.push(`по ${dm(e)}`, notes.join("; "));
    if (isTotal) colors.push([r, 0, "y"]);
    values.push(row);
  };
  if (list.length) { line(total, true); for (const s of list) line(s, false); }
  else values.push(["нет данных", "", "", "—", "—", "—", "—", "—", "—", "—", "—", "—", "—", "—", state]);

  const widths: Record<number, number> = { 0: 200, 1: 85, 2: 80, 12: 130, 13: 80, 14: 420 };
  for (let c = 3; c <= 11; c++) widths[c] = 120;
  return {
    title: REVENUE_TAB, values: values.slice(0, 300), colors: colors.filter(([r]) => r < 300),
    merges: [[0, 2, 0, 1], [0, 2, 1, 2], [0, 2, 2, 3], [0, 1, 3, 6], [0, 1, 6, 9], [0, 1, 9, 12], [0, 2, 13, 14], [0, 2, 14, 15]],
    widths, dates: [], groups: [3, 6, 9, 12, 13], cols: h1.length, noteCol: -1, frozenCols: 1,
  };
}
