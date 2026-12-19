import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";

/** Выборка адресов сайта для вкладки «Индексация» и CSV: фильтры статуса, HTTP, поиск, даты, сортировка. */

export type UrlFilter = {
  status: string; // all | indexed | not | errors | unchecked | cov:<coverage>
  http: string; // all | ok | redirect | broken | server | failed | unchecked
  q?: string;
  sort: string; // lastmod | crawl | indexed | deindexed | checked | url
  dir: "asc" | "desc";
  dateField?: string; // lastmod | crawl | indexed | deindexed
  from?: string;
  to?: string;
};

const DATE_COL: Record<string, string> = { lastmod: "lastmod", crawl: "lastCrawlAt", indexed: "firstIndexedAt", deindexed: "lastDeindexedAt", checked: "checkedAt" };

export function parseUrlFilter(get: (k: string) => string | undefined): UrlFilter {
  const sort = get("sort") ?? "lastmod";
  return {
    status: get("status") ?? "all",
    http: get("http") ?? "all",
    q: get("q")?.trim() || undefined,
    sort: sort in DATE_COL || sort === "url" ? sort : "lastmod",
    dir: get("dir") === "asc" ? "asc" : "desc",
    dateField: get("df") && get("df")! in DATE_COL ? get("df") : undefined,
    from: /^\d{4}-\d{2}-\d{2}$/.test(get("df_from") ?? "") ? get("df_from") : undefined,
    to: /^\d{4}-\d{2}-\d{2}$/.test(get("df_to") ?? "") ? get("df_to") : undefined,
  };
}

function statusSql(status: string): Prisma.Sql {
  if (status === "indexed") return Prisma.sql`verdict = 'PASS'`;
  if (status === "not") return Prisma.sql`verdict IS NOT NULL AND verdict <> 'PASS'`;
  if (status === "errors") return Prisma.sql`verdict IS NULL AND checkError IS NOT NULL`;
  if (status === "unchecked") return Prisma.sql`verdict IS NULL AND checkError IS NULL`;
  if (status === "deindexed") return Prisma.sql`lastDeindexedAt IS NOT NULL AND (verdict IS NULL OR verdict <> 'PASS')`;
  if (status.startsWith("cov:")) return Prisma.sql`coverage = ${status.slice(4)}`;
  return Prisma.sql`1 = 1`;
}
function httpSql(http: string): Prisma.Sql {
  if (http === "ok") return Prisma.sql`httpStatus BETWEEN 200 AND 299`;
  if (http === "redirect") return Prisma.sql`httpStatus BETWEEN 300 AND 399`;
  if (http === "broken") return Prisma.sql`httpStatus BETWEEN 400 AND 499`;
  if (http === "server") return Prisma.sql`httpStatus >= 500`;
  if (http === "failed") return Prisma.sql`httpCheckedAt IS NOT NULL AND httpStatus IS NULL`;
  if (http === "unchecked") return Prisma.sql`httpCheckedAt IS NULL`;
  return Prisma.sql`1 = 1`;
}

function where(siteIds: string[], f: UrlFilter, skip?: "status" | "http"): Prisma.Sql {
  const parts: Prisma.Sql[] = [Prisma.sql`siteId IN (${Prisma.join(siteIds)})`];
  if (skip !== "status") parts.push(statusSql(f.status));
  if (skip !== "http") parts.push(httpSql(f.http));
  if (f.q) parts.push(Prisma.sql`url LIKE ${`%${f.q.replace(/[%_\\]/g, (m) => `\\${m}`)}%`}`);
  if (f.dateField && (f.from || f.to)) {
    const col = Prisma.raw(DATE_COL[f.dateField]);
    if (f.from) parts.push(Prisma.sql`${col} >= ${f.from}`);
    if (f.to) parts.push(Prisma.sql`${col} < DATE_ADD(${f.to}, INTERVAL 1 DAY)`);
  }
  return Prisma.join(parts, " AND ");
}

export type UrlRow = {
  id: string; siteId: string; url: string; lastmod: Date | null; verdict: string | null; coverage: string | null; lastCrawlAt: Date | null; checkedAt: Date | null; checkError: string | null;
  firstIndexedAt: Date | null; lastIndexedAt: Date | null; lastDeindexedAt: Date | null; httpStatus: number | null; httpFinalStatus: number | null; httpFinalUrl: string | null; httpCheckedAt: Date | null; httpError: string | null;
};

export async function listUrls(siteIds: string[], f: UrlFilter, limit: number, offset: number): Promise<{ rows: UrlRow[]; total: number }> {
  if (!siteIds.length) return { rows: [], total: 0 };
  const col = f.sort === "url" ? Prisma.raw("url") : Prisma.raw(DATE_COL[f.sort]);
  const dir = Prisma.raw(f.dir === "asc" ? "ASC" : "DESC");
  const w = where(siteIds, f);
  const [rows, cnt] = await Promise.all([
    prisma.$queryRaw<UrlRow[]>(Prisma.sql`SELECT id, siteId, url, lastmod, verdict, coverage, lastCrawlAt, checkedAt, checkError, firstIndexedAt, lastIndexedAt, lastDeindexedAt, httpStatus, httpFinalStatus, httpFinalUrl, httpCheckedAt, httpError
      FROM ScUrl WHERE ${w} ORDER BY ${col} IS NULL, ${col} ${dir}, url LIMIT ${limit} OFFSET ${offset}`),
    prisma.$queryRaw<Array<{ t: unknown }>>(Prisma.sql`SELECT COUNT(*) t FROM ScUrl WHERE ${w}`),
  ]);
  return { rows: rows.map((r) => ({ ...r, httpStatus: r.httpStatus == null ? null : Number(r.httpStatus), httpFinalStatus: r.httpFinalStatus == null ? null : Number(r.httpFinalStatus) })), total: Number(cnt[0]?.t) || 0 };
}

/** Счётчики для вкладок: статусы (с учётом фильтра HTTP) и HTTP (с учётом фильтра статуса), плюс разбивка по coverage. */
export async function urlCounts(siteIds: string[], f: UrlFilter) {
  const n = (v: unknown) => Number(v) || 0;
  const [st, ht, cov] = await Promise.all([
    prisma.$queryRaw<Array<Record<string, unknown>>>(Prisma.sql`SELECT COUNT(*) total, SUM(verdict = 'PASS') indexed, SUM(verdict IS NOT NULL AND verdict <> 'PASS') nott, SUM(verdict IS NULL AND checkError IS NOT NULL) errors, SUM(verdict IS NULL AND checkError IS NULL) unchecked, SUM(lastDeindexedAt IS NOT NULL AND (verdict IS NULL OR verdict <> 'PASS')) deindexed FROM ScUrl WHERE ${where(siteIds, f, "status")}`),
    prisma.$queryRaw<Array<Record<string, unknown>>>(Prisma.sql`SELECT COUNT(*) total, SUM(httpStatus BETWEEN 200 AND 299) ok, SUM(httpStatus BETWEEN 300 AND 399) redirect, SUM(httpStatus BETWEEN 400 AND 499) broken, SUM(httpStatus >= 500) server, SUM(httpCheckedAt IS NOT NULL AND httpStatus IS NULL) failed, SUM(httpCheckedAt IS NULL) unchecked FROM ScUrl WHERE ${where(siteIds, f, "http")}`),
    prisma.$queryRaw<Array<{ coverage: string; c: unknown }>>(Prisma.sql`SELECT coverage, COUNT(*) c FROM ScUrl WHERE ${where(siteIds, f, "status")} AND coverage IS NOT NULL GROUP BY coverage ORDER BY c DESC`),
  ]);
  const s = st[0] ?? {};
  const h = ht[0] ?? {};
  return {
    status: { all: n(s.total), indexed: n(s.indexed), not: n(s.nott), errors: n(s.errors), unchecked: n(s.unchecked), deindexed: n(s.deindexed) },
    http: { all: n(h.total), ok: n(h.ok), redirect: n(h.redirect), broken: n(h.broken), server: n(h.server), failed: n(h.failed), unchecked: n(h.unchecked) },
    coverage: cov.map((c) => ({ coverage: c.coverage, count: n(c.c) })),
  };
}
