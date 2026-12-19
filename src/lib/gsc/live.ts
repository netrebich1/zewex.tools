import { prisma } from "@/lib/db";
import { sha1, type GaAccountRow } from "@/lib/analytics/google";
import { addDays } from "@/lib/analytics/period";
import { searchAnalytics, type QueryBody, type Row } from "./api";
import { scToday } from "./period";
import { CACHE_HOURS, CACHE_HOURS_OLD } from "./types";

/**
 * Разрезы на произвольный период для страницы сайта — запросом в Search Console, с кэшем (ScCache):
 * запросы, страницы, страны, устройства, вид в выдаче; фильтр «по запросу» / «по странице».
 */

export type LiveRow = { key: string; clicks: number; impressions: number; ctr: number; position: number };
export type Dimension = "query" | "page" | "country" | "device" | "searchAppearance";

export async function liveDimension(
  site: { id: string; siteUrl: string; account: GaAccountRow },
  dim: Dimension,
  from: string,
  to: string,
  opts: { rowLimit?: number; type?: string; filter?: { dimension: "query" | "page"; expression: string } } = {},
): Promise<{ rows: LiveRow[]; fetchedAt: Date; error?: string }> {
  const rowLimit = opts.rowLimit ?? 1000;
  const type = opts.type ?? "web";
  const key = sha1(JSON.stringify([site.id, dim, from, to, rowLimit, type, opts.filter ?? null]));
  const ttl = (to < addDays(scToday(), -7) ? CACHE_HOURS_OLD : CACHE_HOURS) * 3600_000;
  const cached = await prisma.scCache.findUnique({ where: { key } });
  if (cached && Date.now() - cached.fetchedAt.getTime() < ttl) return { rows: cached.data as unknown as LiveRow[], fetchedAt: cached.fetchedAt };
  const body: QueryBody = { startDate: from, endDate: to, dimensions: [dim], type, rowLimit };
  if (opts.filter) body.dimensionFilterGroups = [{ filters: [{ dimension: opts.filter.dimension, operator: "equals", expression: opts.filter.expression }] }];
  try {
    const raw: Row[] = await searchAnalytics(site.account, site.siteUrl, body);
    const rows = raw.map((r) => ({ key: r.keys?.[0] ?? "", clicks: r.clicks, impressions: r.impressions, ctr: r.ctr, position: r.position }));
    const now = new Date();
    await prisma.scCache.upsert({ where: { key }, create: { key, siteId: site.id, data: rows, fetchedAt: now }, update: { data: rows, fetchedAt: now } });
    return { rows, fetchedAt: now };
  } catch (e) {
    // Нет связи с Google — показать старый кэш, если есть.
    const error = e instanceof Error ? e.message : String(e);
    if (cached) return { rows: cached.data as unknown as LiveRow[], fetchedAt: cached.fetchedAt, error };
    return { rows: [], fetchedAt: new Date(), error };
  }
}
