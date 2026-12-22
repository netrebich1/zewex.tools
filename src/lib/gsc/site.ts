import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { addDays, iso } from "@/lib/analytics/period";
import type { CurrentUser } from "@/lib/auth";
import { siteDates } from "./dates";
import { scSiteFor, strList, visibleScSites } from "./access";

/** Сайт для страниц /analytics/search/sites/[id]: проверка доступа + всё для шапки. */
export async function loadScSite(me: CurrentUser, id: string) {
  const s = await scSiteFor(me, id);
  if (!s) return null;
  const allTags = [...new Set((await visibleScSites(me)).flatMap((x) => x.tags))].sort();
  const dates = (await siteDates([s.id])).get(s.id);
  return {
    site: { ...s, dates, tags: strList(s.tags), countries: strList(s.countries), accountEmail: s.account.email },
    allTags,
  };
}

/** Сканирование, публикации и индекс по дням за последние `days` дней (для столбиков на странице сайта). */
export async function crawlDays(siteId: string, days = 60) {
  const to = iso(new Date());
  const from = addDays(to, -(days - 1));
  const keys: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) keys.push(d);
  const [crawl, pub, snaps] = await Promise.all([
    prisma.$queryRaw<Array<{ d: string; c: unknown }>>(Prisma.sql`SELECT DATE_FORMAT(lastCrawlAt, '%Y-%m-%d') d, COUNT(*) c FROM ScUrl WHERE siteId = ${siteId} AND lastCrawlAt >= ${from} GROUP BY d`),
    prisma.$queryRaw<Array<{ d: string; c: unknown }>>(Prisma.sql`SELECT DATE_FORMAT(lastmod, '%Y-%m-%d') d, COUNT(*) c FROM ScUrl WHERE siteId = ${siteId} AND lastmod >= ${from} GROUP BY d`),
    prisma.scIndexSnap.findMany({ where: { siteId, takenAt: { gte: new Date(`${from}T00:00:00Z`) } }, orderBy: { takenAt: "asc" } }),
  ]);
  const cm = new Map(crawl.map((r) => [r.d, Number(r.c) || 0]));
  const pm = new Map(pub.map((r) => [r.d, Number(r.c) || 0]));
  const sm = new Map<string, number>();
  for (const s of snaps) sm.set(iso(s.takenAt), s.indexed);
  return {
    keys,
    crawled: keys.map((k) => cm.get(k) ?? 0),
    published: keys.map((k) => pm.get(k) ?? 0),
    indexed: keys.map((k) => sm.get(k) ?? null),
    snaps,
  };
}
