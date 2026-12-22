import { prisma } from "@/lib/db";
import type { CurrentUser } from "@/lib/auth";

/**
 * Кто какие сайты Search Console видит (как в SERP Console):
 * админ — все; сотрудник — сайты аккаунтов Google, которые он сам подключил, плюс выданные ему (ScAccess: сайт или метка).
 * Видящий сайт может править его метки, страны, карты, запускать проверки и переобход.
 * Включать/выключать сайты и отключать аккаунты — только тот, кто подключил аккаунт, и админ.
 */

export type ScSiteRef = {
  id: string;
  siteUrl: string;
  host: string;
  name: string;
  tags: string[];
  countries: string[];
  accountId: string;
  accountEmail: string;
  lastSyncAt: Date | null;
  lastSyncError: string | null;
  backfilling: boolean;
  indexCheckedAt: Date | null;
};

export const strList = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && !!x.trim()) : []);

/** Условие на ScSite для действий владельца (вкл/выкл, удаление аккаунта). */
export const scOwnerWhere = (me: CurrentUser) => (me.role === "ADMIN" ? {} : { account: { userId: me.id } });

/** Все включённые сайты, которые пользователь видит. */
export async function visibleScSites(me: CurrentUser): Promise<ScSiteRef[]> {
  const rows = await prisma.scSite.findMany({
    where: { enabled: true, removed: false },
    orderBy: [{ host: "asc" }],
    include: { account: { select: { userId: true, email: true } } },
  });
  let allowed: (s: (typeof rows)[number]) => boolean = () => true;
  if (me.role !== "ADMIN") {
    const grants = await prisma.scAccess.findMany({ where: { userId: me.id }, select: { siteId: true, tag: true } });
    const ids = new Set(grants.map((g) => g.siteId).filter(Boolean) as string[]);
    const tags = new Set(grants.map((g) => g.tag).filter(Boolean) as string[]);
    allowed = (s) => s.account.userId === me.id || ids.has(s.id) || strList(s.tags).some((t) => tags.has(t));
  }
  return rows.filter(allowed).map((s) => ({
    id: s.id,
    siteUrl: s.siteUrl,
    host: s.host,
    name: s.displayName || s.host || s.siteUrl,
    tags: strList(s.tags),
    countries: strList(s.countries),
    accountId: s.accountId,
    accountEmail: s.account.email,
    lastSyncAt: s.lastSyncAt,
    lastSyncError: s.lastSyncError,
    backfilling: !(s.syncState as { done?: boolean } | null)?.done,
    indexCheckedAt: s.indexCheckedAt,
  }));
}

/** Сайт, если пользователь его видит (для страниц и действий над одним сайтом). */
export async function scSiteFor(me: CurrentUser, id: string) {
  const s = await prisma.scSite.findFirst({ where: { id, removed: false }, include: { account: { select: { userId: true, email: true, status: true } } } });
  if (!s) return null;
  if (me.role === "ADMIN" || s.account.userId === me.id) return s;
  const grants = await prisma.scAccess.findMany({ where: { userId: me.id }, select: { siteId: true, tag: true } });
  const tags = strList(s.tags);
  return grants.some((g) => g.siteId === s.id || (g.tag && tags.includes(g.tag))) ? s : null;
}

/** Все метки видимых сайтов с числом сайтов. */
export function tagCounts(sites: ScSiteRef[]): Array<{ tag: string; count: number }> {
  const m = new Map<string, number>();
  for (const s of sites) for (const t of s.tags) m.set(t, (m.get(t) ?? 0) + 1);
  return [...m.entries()].map(([tag, count]) => ({ tag, count })).sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
}
