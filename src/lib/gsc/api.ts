import { createSign } from "crypto";
import { googleFetch, GaError, type GaAccountRow } from "@/lib/analytics/google";

/**
 * Search Console API от имени подключённого Google-аккаунта (GaAccount; токен общий с GA).
 * Search Analytics, Sitemaps, URL Inspection. Indexing API — отдельно, сервисными аккаунтами (indexingPublish).
 */

const GSC = "https://searchconsole.googleapis.com/webmasters/v3";
const INSPECT = "https://searchconsole.googleapis.com/v1/urlInspection/index:inspect";
const INDEXING = "https://indexing.googleapis.com/v3/urlNotifications:publish";

/** Аккаунт подключён без разрешения на Search Console (старое подключение) — нужно переподключить. */
export const isScopeError = (e: unknown) => e instanceof GaError && e.status === 403 && /insufficient authentication scopes|ACCESS_TOKEN_SCOPE_INSUFFICIENT/i.test(e.message);
export const SCOPE_HINT = "Этому подключению не выдан доступ к Search Console. Нажмите «Подключить Google-аккаунт» и войдите в этот же аккаунт ещё раз — Google спросит разрешение на Search Console.";
/** Search Console API не включён в проекте Google Cloud. */
export const isApiDisabled = (e: unknown) => e instanceof GaError && e.status === 403 && /has not been used|is disabled|SERVICE_DISABLED/i.test(e.message);
export const API_HINT = "В проекте Google Cloud не включён «Google Search Console API»: APIs & Services → Library → Google Search Console API → Enable, через пару минут обновите список.";

export type ScSiteEntry = { siteUrl: string; permissionLevel: string };

export async function listSites(acc: GaAccountRow): Promise<ScSiteEntry[]> {
  const r = await googleFetch<{ siteEntry?: ScSiteEntry[] }>(acc, `${GSC}/sites`);
  return r.siteEntry ?? [];
}

export type Row = { keys: string[]; clicks: number; impressions: number; ctr: number; position: number };
export type QueryBody = {
  startDate: string;
  endDate: string;
  dimensions?: string[];
  type?: string;
  rowLimit?: number;
  startRow?: number;
  dataState?: "all" | "final" | "hourly_all";
  aggregationType?: "auto" | "byPage" | "byProperty";
  dimensionFilterGroups?: Array<{ filters: Array<{ dimension: string; operator: string; expression: string }> }>;
};

/** searchAnalytics.query; rowLimit больше 25 000 — постранично. */
export async function searchAnalytics(acc: GaAccountRow, siteUrl: string, body: QueryBody): Promise<Row[]> {
  const total = body.rowLimit ?? 1000;
  const out: Row[] = [];
  let startRow = body.startRow ?? 0;
  for (;;) {
    const rowLimit = Math.min(25_000, total - out.length);
    const r = await googleFetch<{ rows?: Row[] }>(acc, `${GSC}/sites/${encodeURIComponent(siteUrl)}/searchAnalytics/query`, {
      method: "POST",
      body: JSON.stringify({ dataState: "all", ...body, rowLimit, startRow }),
    });
    const rows = r.rows ?? [];
    out.push(...rows);
    startRow += rows.length;
    if (rows.length < rowLimit || out.length >= total) break;
  }
  return out;
}

export type GscSitemap = { path: string; lastSubmitted: string | null; lastDownloaded: string | null; isPending: boolean; isIndex: boolean; warnings: number; errors: number; submitted: number; indexed: number };

export async function listGscSitemaps(acc: GaAccountRow, siteUrl: string): Promise<GscSitemap[]> {
  type Raw = { path: string; lastSubmitted?: string; lastDownloaded?: string; isPending?: boolean; isSitemapsIndex?: boolean; warnings?: string; errors?: string; contents?: Array<{ submitted?: string; indexed?: string }> };
  const r = await googleFetch<{ sitemap?: Raw[] }>(acc, `${GSC}/sites/${encodeURIComponent(siteUrl)}/sitemaps`);
  return (r.sitemap ?? []).map((s) => ({
    path: s.path,
    lastSubmitted: s.lastSubmitted ?? null,
    lastDownloaded: s.lastDownloaded ?? null,
    isPending: !!s.isPending,
    isIndex: !!s.isSitemapsIndex,
    warnings: Number(s.warnings ?? 0),
    errors: Number(s.errors ?? 0),
    submitted: (s.contents ?? []).reduce((a, c) => a + Number(c.submitted ?? 0), 0),
    indexed: (s.contents ?? []).reduce((a, c) => a + Number(c.indexed ?? 0), 0),
  }));
}

export type Inspect = { verdict: string | null; coverage: string | null; lastCrawl: string | null; error?: string; quota?: boolean };

export async function inspectUrl(acc: GaAccountRow, siteUrl: string, url: string): Promise<Inspect> {
  try {
    const r = await googleFetch<{ inspectionResult?: { indexStatusResult?: { verdict?: string; coverageState?: string; lastCrawlTime?: string } } }>(acc, INSPECT, {
      method: "POST",
      body: JSON.stringify({ inspectionUrl: url, siteUrl, languageCode: "en-US" }),
    });
    const s = r.inspectionResult?.indexStatusResult;
    return { verdict: s?.verdict ?? null, coverage: s?.coverageState ?? null, lastCrawl: s?.lastCrawlTime ?? null };
  } catch (e) {
    if (e instanceof GaError && e.auth) throw e;
    const msg = e instanceof Error ? e.message : String(e);
    return { verdict: null, coverage: null, lastCrawl: null, error: msg.slice(0, 480), quota: e instanceof GaError && e.quota };
  }
}

/* ---------- Indexing API (сервисный аккаунт) ---------- */

export type IndexingKey = { client_email: string; private_key: string; project_id?: string };

export function parseIndexingKey(raw: string): IndexingKey {
  let j: Record<string, unknown>;
  try {
    j = JSON.parse(raw);
  } catch {
    throw new Error("Это не JSON. В Google Cloud: IAM → Service accounts → ваш аккаунт → Keys → Add key → JSON, вставьте файл целиком.");
  }
  if (j.type !== "service_account" || typeof j.client_email !== "string" || typeof j.private_key !== "string") throw new Error("Нужен ключ сервисного аккаунта (type: service_account с client_email и private_key).");
  return { client_email: j.client_email, private_key: j.private_key, project_id: typeof j.project_id === "string" ? j.project_id : undefined };
}

const tokenCache = new Map<string, { token: string; exp: number }>();

async function indexingToken(key: IndexingKey): Promise<string> {
  const c = tokenCache.get(key.client_email);
  if (c && c.exp - Date.now() > 120_000) return c.token;
  const now = Math.floor(Date.now() / 1000);
  const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const unsigned = `${b64({ alg: "RS256", typ: "JWT" })}.${b64({ iss: key.client_email, scope: "https://www.googleapis.com/auth/indexing", aud: "https://oauth2.googleapis.com/token", iat: now, exp: now + 3600 })}`;
  const sig = createSign("RSA-SHA256").update(unsigned).sign(key.private_key, "base64url");
  const r = await fetch("https://oauth2.googleapis.com/token", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: `${unsigned}.${sig}` }) });
  const j = (await r.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; error_description?: string; error?: string };
  if (!r.ok || !j.access_token) throw new Error(j.error_description || j.error || `Google token: HTTP ${r.status}`);
  tokenCache.set(key.client_email, { token: j.access_token, exp: Date.now() + (j.expires_in ?? 3600) * 1000 });
  return j.access_token;
}

/** URL_UPDATED в Indexing API. ok=false — ответ Google в message (403: сервисный аккаунт не владелец ресурса). */
export async function indexingPublish(key: IndexingKey, url: string): Promise<{ ok: boolean; status: number; message: string }> {
  const token = await indexingToken(key);
  const r = await fetch(INDEXING, { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify({ url, type: "URL_UPDATED" }) });
  const text = await r.text();
  return { ok: r.ok, status: r.status, message: text.slice(0, 2000) };
}

/* ---------- Карта сайта ---------- */

/** Карта сайта (или индекс карт, рекурсивно до 3 уровней): адреса и lastmod. */
export async function fetchSitemap(url: string, seen = new Set<string>(), depth = 0): Promise<Array<{ loc: string; lastmod: string | null }>> {
  if (seen.has(url) || depth > 3) return [];
  seen.add(url);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 60_000);
  let xml: string;
  try {
    const r = await fetch(url, { headers: { "User-Agent": "Mozilla/5.0 (compatible; ZewexTools/1.0; +https://zewex.tools)" }, signal: ctrl.signal, redirect: "follow" });
    if (!r.ok) throw new Error(`карта ${url} ответила ${r.status}`);
    xml = await r.text();
  } finally {
    clearTimeout(timer);
  }
  if (/<sitemapindex[\s>]/i.test(xml)) {
    const nested = [...xml.matchAll(/<sitemap>[\s\S]*?<loc>\s*([^<]+?)\s*<\/loc>[\s\S]*?<\/sitemap>/gi)].map((m) => decodeXml(m[1]));
    const all: Array<{ loc: string; lastmod: string | null }> = [];
    for (const u of nested) all.push(...(await fetchSitemap(u, seen, depth + 1).catch(() => [])));
    return all;
  }
  const out: Array<{ loc: string; lastmod: string | null }> = [];
  for (const m of xml.matchAll(/<url>([\s\S]*?)<\/url>/gi)) {
    const loc = /<loc>\s*([^<]+?)\s*<\/loc>/i.exec(m[1])?.[1];
    if (!loc) continue;
    const lastmod = /<lastmod>\s*([^<]+?)\s*<\/lastmod>/i.exec(m[1])?.[1] ?? null;
    out.push({ loc: decodeXml(loc), lastmod });
  }
  return out;
}

const decodeXml = (s: string) => s.replace(/<!\[CDATA\[|\]\]>/g, "").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").trim();

/** Адрес сайта для ресурса: «https://site.com/» → как есть, «sc-domain:site.com» → https://site.com */
export function siteOrigin(siteUrl: string): string {
  if (siteUrl.startsWith("sc-domain:")) return `https://${siteUrl.slice(10)}`;
  try {
    return new URL(siteUrl).origin;
  } catch {
    return siteUrl.replace(/\/+$/, "");
  }
}
export function siteHost(siteUrl: string): string {
  if (siteUrl.startsWith("sc-domain:")) return siteUrl.slice(10).replace(/^www\./, "").toLowerCase();
  try {
    return new URL(siteUrl).host.replace(/^www\./, "").toLowerCase();
  } catch {
    return siteUrl;
  }
}
