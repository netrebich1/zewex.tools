import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { bucketKeys } from "@/lib/analytics/query";
import type { Grain } from "@/lib/analytics/period";
import type { ScRange } from "./period";

/**
 * Выборки Search Console из своей базы (ScDaily, ScTop, ScUrl) — к Google не ходим.
 * Позиция складывается как posSum / impressions (средняя, взвешенная по показам — так считает и Search Console).
 */

export type ScTotals = { clicks: number; impressions: number; posSum: number };
export const SC_ZERO: ScTotals = { clicks: 0, impressions: 0, posSum: 0 };
export const ctrOf = (t: ScTotals) => (t.impressions ? t.clicks / t.impressions : null);
export const posOf = (t: ScTotals) => (t.impressions ? t.posSum / t.impressions : null);

const n = (v: unknown) => Number(v) || 0;
const inIds = (ids: string[]) => Prisma.sql`siteId IN (${Prisma.join(ids)})`;
const row = (r: Record<string, unknown> | undefined): ScTotals => ({ clicks: n(r?.c), impressions: n(r?.i), posSum: n(r?.p) });

export async function scTotals(ids: string[], from: string, to: string, type = "web"): Promise<ScTotals> {
  if (!ids.length) return SC_ZERO;
  const rows = await prisma.$queryRaw<Array<Record<string, unknown>>>(Prisma.sql`
    SELECT CAST(SUM(clicks) AS DOUBLE) c, CAST(SUM(impressions) AS DOUBLE) i, CAST(SUM(posSum) AS DOUBLE) p
    FROM ScDaily WHERE ${inIds(ids)} AND type = ${type} AND date BETWEEN ${from} AND ${to}`);
  return row(rows[0]);
}

/** Итоги по всем типам поиска. */
export async function scTypeTotals(ids: string[], from: string, to: string): Promise<Map<string, ScTotals>> {
  const out = new Map<string, ScTotals>();
  if (!ids.length) return out;
  const rows = await prisma.$queryRaw<Array<Record<string, unknown>>>(Prisma.sql`
    SELECT type, CAST(SUM(clicks) AS DOUBLE) c, CAST(SUM(impressions) AS DOUBLE) i, CAST(SUM(posSum) AS DOUBLE) p
    FROM ScDaily WHERE ${inIds(ids)} AND date BETWEEN ${from} AND ${to} GROUP BY type`);
  for (const r of rows) out.set(String(r.type), row(r));
  return out;
}

/* ---------- График ---------- */

export type ScPoint = { key: string; clicks: number; impressions: number; ctr: number; position: number };

const keyExpr = (grain: Grain) =>
  grain === "week" ? Prisma.sql`DATE_FORMAT(DATE_SUB(date, INTERVAL WEEKDAY(date) DAY), '%Y-%m-%d')`
  : grain === "month" ? Prisma.sql`DATE_FORMAT(date, '%Y-%m-01')`
  : Prisma.sql`DATE_FORMAT(date, '%Y-%m-%d')`;

const point = (key: string, t: ScTotals): ScPoint => ({ key, clicks: t.clicks, impressions: t.impressions, ctr: t.impressions ? (t.clicks / t.impressions) * 100 : 0, position: t.impressions ? t.posSum / t.impressions : 0 });

async function seriesRaw(ids: string[], from: string, to: string, grain: Grain, type: string): Promise<ScPoint[]> {
  const keys = bucketKeys(from, to, grain);
  const map = new Map<string, ScTotals>(keys.map((k) => [k, SC_ZERO]));
  if (ids.length) {
    const rows = await prisma.$queryRaw<Array<Record<string, unknown>>>(Prisma.sql`
      SELECT ${keyExpr(grain)} k, CAST(SUM(clicks) AS DOUBLE) c, CAST(SUM(impressions) AS DOUBLE) i, CAST(SUM(posSum) AS DOUBLE) p
      FROM ScDaily WHERE ${inIds(ids)} AND type = ${type} AND date BETWEEN ${from} AND ${to} GROUP BY k`);
    for (const r of rows) if (map.has(String(r.k))) map.set(String(r.k), row(r));
  }
  return keys.map((k) => point(k, map.get(k)!));
}

export async function scSeries(ids: string[], r: ScRange, type = "web"): Promise<{ cur: ScPoint[]; prev: ScPoint[] | null }> {
  const grain = r.grain === "hour" ? "day" : r.grain;
  const [cur, prev] = await Promise.all([seriesRaw(ids, r.from, r.to, grain, type), r.prev ? seriesRaw(ids, r.prev.from, r.prev.to, grain, type) : null]);
  if (prev) {
    while (prev.length < cur.length) prev.push({ key: "", clicks: 0, impressions: 0, ctr: 0, position: 0 });
    prev.length = cur.length;
  }
  return { cur, prev };
}

/* ---------- По сайтам ---------- */

export type ScSiteStats = { cur: ScTotals; prev: ScTotals | null; spark: number[]; discover: ScTotals; news: ScTotals };

/** Подписи точек мини-графика в таблице сайтов: дни (до 120 дней) или недели. */
export const scSparkKeys = (r: ScRange) => {
  const grain: Grain = r.days <= 120 ? "day" : "week";
  return { grain, keys: bucketKeys(r.from, r.to, grain) };
};

export async function scPerSite(ids: string[], r: ScRange): Promise<Map<string, ScSiteStats>> {
  const out = new Map<string, ScSiteStats>();
  if (!ids.length) return out;
  const agg = (from: string, to: string) => prisma.$queryRaw<Array<Record<string, unknown>>>(Prisma.sql`
    SELECT siteId, type, CAST(SUM(clicks) AS DOUBLE) c, CAST(SUM(impressions) AS DOUBLE) i, CAST(SUM(posSum) AS DOUBLE) p
    FROM ScDaily WHERE ${inIds(ids)} AND type IN ('web', 'discover', 'googleNews') AND date BETWEEN ${from} AND ${to} GROUP BY siteId, type`);
  const { grain: sparkGrain, keys } = scSparkKeys(r);
  const [cur, prev, spark] = await Promise.all([
    agg(r.from, r.to),
    r.prev ? prisma.$queryRaw<Array<Record<string, unknown>>>(Prisma.sql`
      SELECT siteId, CAST(SUM(clicks) AS DOUBLE) c, CAST(SUM(impressions) AS DOUBLE) i, CAST(SUM(posSum) AS DOUBLE) p
      FROM ScDaily WHERE ${inIds(ids)} AND type = 'web' AND date BETWEEN ${r.prev.from} AND ${r.prev.to} GROUP BY siteId`) : null,
    prisma.$queryRaw<Array<{ siteId: string; k: string; c: unknown }>>(Prisma.sql`
      SELECT siteId, ${keyExpr(sparkGrain)} k, CAST(SUM(clicks) AS DOUBLE) c FROM ScDaily
      WHERE ${inIds(ids)} AND type = 'web' AND date BETWEEN ${r.from} AND ${r.to} GROUP BY siteId, k`),
  ]);
  for (const id of ids) out.set(id, { cur: SC_ZERO, prev: r.prev ? SC_ZERO : null, spark: keys.map(() => 0), discover: SC_ZERO, news: SC_ZERO });
  for (const x of cur) {
    const s = out.get(String(x.siteId));
    if (!s) continue;
    if (x.type === "web") s.cur = row(x);
    else if (x.type === "discover") s.discover = row(x);
    else s.news = row(x);
  }
  for (const x of prev ?? []) {
    const s = out.get(String(x.siteId));
    if (s) s.prev = row(x);
  }
  const idx = new Map(keys.map((k, i) => [k, i]));
  for (const x of spark) {
    const s = out.get(String(x.siteId));
    const i = idx.get(String(x.k));
    if (s && i != null) s.spark[i] = n(x.c);
  }
  return out;
}

/* ---------- Индексация по сайтам ---------- */

export type IndexStats = { total: number; indexed: number; notIndexed: number; errors: number; unchecked: number; lastPub: Date | null; lastCrawl: Date | null };
export const INDEX_ZERO: IndexStats = { total: 0, indexed: 0, notIndexed: 0, errors: 0, unchecked: 0, lastPub: null, lastCrawl: null };

export async function indexStats(ids: string[]): Promise<Map<string, IndexStats>> {
  const out = new Map<string, IndexStats>();
  if (!ids.length) return out;
  const rows = await prisma.$queryRaw<Array<Record<string, unknown>>>(Prisma.sql`
    SELECT siteId, COUNT(*) total,
      SUM(verdict = 'PASS') indexed,
      SUM(verdict IS NOT NULL AND verdict <> 'PASS') notIndexed,
      SUM(verdict IS NULL AND checkError IS NOT NULL) errors,
      SUM(verdict IS NULL AND checkError IS NULL) unchecked,
      MAX(lastmod) lastPub, MAX(lastCrawlAt) lastCrawl
    FROM ScUrl WHERE ${inIds(ids)} GROUP BY siteId`);
  for (const r of rows) {
    out.set(String(r.siteId), { total: n(r.total), indexed: n(r.indexed), notIndexed: n(r.notIndexed), errors: n(r.errors), unchecked: n(r.unchecked), lastPub: (r.lastPub as Date) ?? null, lastCrawl: (r.lastCrawl as Date) ?? null });
  }
  return out;
}

/* ---------- Топы запросов и страниц всех сайтов (28 дней) ---------- */

export type TopRow = { siteId: string; key: string; clicks: number; impressions: number; position: number | null; prevClicks: number; prevImpressions: number; prevPosition: number | null };
export type TopSort = "clicks" | "impressions" | "growth" | "fall" | "position" | "new";

export async function topRows(ids: string[], kind: "query" | "page", opts: { search?: string; sort: TopSort; limit: number; offset: number }): Promise<{ rows: TopRow[]; total: number }> {
  if (!ids.length) return { rows: [], total: 0 };
  const where = Prisma.sql`c.siteId IN (${Prisma.join(ids)}) AND c.kind = ${kind} AND c.win = 'cur'${opts.search ? Prisma.sql` AND c.\`key\` LIKE ${`%${opts.search.replace(/[%_\\]/g, (m) => `\\${m}`)}%`}` : Prisma.empty}`;
  const order =
    opts.sort === "impressions" ? Prisma.sql`c.impressions DESC`
    : opts.sort === "growth" ? Prisma.sql`(c.clicks - COALESCE(p.clicks, 0)) DESC, c.clicks DESC`
    : opts.sort === "fall" ? Prisma.sql`(c.clicks - COALESCE(p.clicks, 0)) ASC, c.clicks DESC`
    : opts.sort === "position" ? Prisma.sql`(c.posSum / NULLIF(c.impressions, 0)) ASC, c.impressions DESC`
    : opts.sort === "new" ? Prisma.sql`(p.keyHash IS NULL) DESC, c.clicks DESC, c.impressions DESC`
    : Prisma.sql`c.clicks DESC, c.impressions DESC`;
  const [rows, cnt] = await Promise.all([
    prisma.$queryRaw<Array<Record<string, unknown>>>(Prisma.sql`
      SELECT c.siteId, c.\`key\` k, c.clicks c, c.impressions i, c.posSum ps, p.clicks pc, p.impressions pi, p.posSum pps
      FROM ScTop c LEFT JOIN ScTop p ON p.siteId = c.siteId AND p.kind = c.kind AND p.win = 'prev' AND p.keyHash = c.keyHash
      WHERE ${where} ORDER BY ${order} LIMIT ${opts.limit} OFFSET ${opts.offset}`),
    prisma.$queryRaw<Array<{ t: unknown }>>(Prisma.sql`SELECT COUNT(*) t FROM ScTop c WHERE ${where}`),
  ]);
  return {
    total: n(cnt[0]?.t),
    rows: rows.map((r) => ({
      siteId: String(r.siteId),
      key: String(r.k),
      clicks: n(r.c),
      impressions: n(r.i),
      position: n(r.i) ? n(r.ps) / n(r.i) : null,
      prevClicks: n(r.pc),
      prevImpressions: n(r.pi),
      prevPosition: n(r.pi) ? n(r.pps) / n(r.pi) : null,
    })),
  };
}
