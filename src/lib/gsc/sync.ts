import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { GaError, sha1, type GaAccountRow } from "@/lib/analytics/google";
import { addDays } from "@/lib/analytics/period";
import { API_HINT, isApiDisabled, isScopeError, listGscSitemaps, listSites, SCOPE_HINT, searchAnalytics, siteHost, type Row } from "./api";
import { scToday } from "./period";
import { HISTORY_DAYS, RESYNC_DAYS, SEARCH_TYPES, SYNC_INTERVAL_MIN, TOP_ROWS, TOPS_EVERY_H } from "./types";

/**
 * Search Console → своя база. Проход по сайту (`syncScSite`):
 *  1) итоги по дням для каждого типа поиска (web, картинки, видео, новости, Discover, Google Новости):
 *     первый раз — вся история (16 мес) одним запросом на тип, дальше — последние RESYNC_DAYS дней;
 *  2) раз в сутки — топ запросов и страниц за 28 дней и 28 дней до них (ScTop) и снимок карт сайта из Search Console.
 */

type SiteRow = { id: string; siteUrl: string; syncState: unknown; topsAt: Date | null; sitemapsGscAt: Date | null; account: GaAccountRow & { status: string } };
export type ScSyncResult = { kind: "ok" | "auth" | "error"; message?: string; requests: number };

const friendly = (e: unknown) => (isScopeError(e) ? SCOPE_HINT : isApiDisabled(e) ? API_HINT : e instanceof Error ? e.message : String(e));

export async function syncScSite(s: SiteRow): Promise<ScSyncResult> {
  const today = scToday();
  const st = (s.syncState ?? {}) as { from?: string; done?: boolean };
  let requests = 0;
  try {
    const from = st.done ? addDays(today, -(RESYNC_DAYS - 1)) : addDays(today, -(HISTORY_DAYS - 1));
    for (const type of SEARCH_TYPES) {
      const rows = await searchAnalytics(s.account, s.siteUrl, { startDate: from, endDate: today, dimensions: ["date"], type, rowLimit: 1000 }).catch((e) => {
        // Не каждый ресурс поддерживает все типы (например, googleNews) — это не ошибка сайта.
        if (e instanceof GaError && e.status === 400 && type !== "web") return [] as Row[];
        throw e;
      });
      requests++;
      await saveDaily(s.id, type, from, today, rows);
    }
    await refreshLast24(s);
    requests++;
    if (!s.topsAt || Date.now() - s.topsAt.getTime() > TOPS_EVERY_H * 3600_000) {
      await loadTops(s);
      requests += 4;
    }
    if (!s.sitemapsGscAt || Date.now() - s.sitemapsGscAt.getTime() > 24 * 3600_000) {
      const maps = await listGscSitemaps(s.account, s.siteUrl).catch(() => null);
      requests++;
      if (maps) await prisma.scSite.update({ where: { id: s.id }, data: { sitemapsGsc: maps as unknown as Prisma.InputJsonValue, sitemapsGscAt: new Date() } });
    }
    await prisma.scSite.update({ where: { id: s.id }, data: { syncState: { from: st.from && st.done ? st.from : from, done: true }, lastSyncAt: new Date(), lastSyncError: null, nextSyncAt: new Date(Date.now() + SYNC_INTERVAL_MIN * 60_000) } });
    return { kind: "ok", requests };
  } catch (e) {
    const msg = friendly(e);
    const auth = (e instanceof GaError && e.auth) || isScopeError(e);
    await prisma.scSite.update({ where: { id: s.id }, data: { lastSyncError: msg, nextSyncAt: new Date(Date.now() + (auth ? 6 * 60 : e instanceof GaError && e.quota ? 60 : 30) * 60_000) } }).catch(() => {});
    if (auth) {
      await prisma.gaAccount.update({ where: { id: s.account.id }, data: isScopeError(e) ? { scError: msg } : { status: "ERROR", lastError: msg } }).catch(() => {});
      return { kind: "auth", message: msg, requests };
    }
    return { kind: "error", message: msg, requests };
  }
}

/**
 * Клики и показы за последние 24 часа (почасовые данные Search Console, веб-поиск, есть за ~10 дней)
 * и за 24 часа до них. Окно кончается последним часом, за который у Google уже есть данные.
 */
export async function refreshLast24(s: { id: string; siteUrl: string; account: GaAccountRow }): Promise<void> {
  const today = scToday();
  const rows = await searchAnalytics(s.account, s.siteUrl, { startDate: addDays(today, -3), endDate: today, dimensions: ["hour"], dataState: "hourly_all", rowLimit: 200 });
  const hours = rows.map((r) => ({ t: Date.parse(r.keys?.[0] ?? ""), c: r.clicks, i: r.impressions })).filter((h) => Number.isFinite(h.t));
  const data = { last24At: new Date() } as Prisma.ScSiteUpdateInput;
  if (hours.length) {
    const end = Math.max(...hours.map((h) => h.t));
    const H = 3600_000;
    const sum = (from: number, to: number) => hours.filter((h) => h.t > from && h.t <= to).reduce((a, h) => ({ c: a.c + h.c, i: a.i + h.i }), { c: 0, i: 0 });
    const cur = sum(end - 24 * H, end);
    const prev = sum(end - 48 * H, end - 24 * H);
    Object.assign(data, { last24Clicks: Math.round(cur.c), last24Impr: Math.round(cur.i), last24PrevClicks: Math.round(prev.c), last24PrevImpr: Math.round(prev.i), last24Until: new Date(end + H) });
  } else {
    Object.assign(data, { last24Clicks: 0, last24Impr: 0, last24PrevClicks: null, last24PrevImpr: null, last24Until: null });
  }
  await prisma.scSite.update({ where: { id: s.id }, data });
}

async function saveDaily(siteId: string, type: string, from: string, to: string, rows: Row[]) {
  const values = rows.filter((r) => /^\d{4}-\d{2}-\d{2}$/.test(r.keys?.[0] ?? "")).map((r) => Prisma.sql`(${siteId}, ${type}, ${r.keys[0]}, ${Math.round(r.clicks)}, ${Math.round(r.impressions)}, ${r.position * r.impressions})`);
  await prisma.$executeRaw`DELETE FROM ScDaily WHERE siteId = ${siteId} AND type = ${type} AND date BETWEEN ${from} AND ${to}`;
  for (const chunk of chunks(values, 500)) {
    await prisma.$executeRaw`INSERT INTO ScDaily (siteId, type, date, clicks, impressions, posSum) VALUES ${Prisma.join(chunk)}`;
  }
}

/** Окна топов: последние 28 дней с позавчера и 28 до них. */
export function topWindows(today = scToday()) {
  const curTo = addDays(today, -2);
  const curFrom = addDays(curTo, -27);
  return { cur: { from: curFrom, to: curTo }, prev: { from: addDays(curFrom, -28), to: addDays(curFrom, -1) } };
}

async function loadTops(s: SiteRow) {
  const w = topWindows();
  for (const kind of ["query", "page"] as const) {
    for (const win of ["cur", "prev"] as const) {
      const rows = await searchAnalytics(s.account, s.siteUrl, { startDate: w[win].from, endDate: w[win].to, dimensions: [kind], type: "web", rowLimit: TOP_ROWS });
      const values = rows.filter((r) => r.keys?.[0]).map((r) => Prisma.sql`(${s.id}, ${kind}, ${win}, ${sha1(r.keys[0])}, ${r.keys[0].slice(0, 1000)}, ${Math.round(r.clicks)}, ${Math.round(r.impressions)}, ${r.position * r.impressions})`);
      await prisma.$executeRaw`DELETE FROM ScTop WHERE siteId = ${s.id} AND kind = ${kind} AND win = ${win}`;
      for (const chunk of chunks(values, 500)) {
        await prisma.$executeRaw`INSERT IGNORE INTO ScTop (siteId, kind, win, keyHash, \`key\`, clicks, impressions, posSum) VALUES ${Prisma.join(chunk)}`;
      }
    }
  }
  await prisma.scSite.update({ where: { id: s.id }, data: { topsAt: new Date() } });
}

function* chunks<T>(arr: T[], size: number): Generator<T[]> {
  for (let i = 0; i < arr.length; i += size) yield arr.slice(i, i + size);
}

/* ---------- Список ресурсов аккаунта ---------- */

/** Перечитать ресурсы Search Console аккаунта: новые добавить выключенными, пропавшие пометить removed. */
export async function refreshAccountScSites(accountId: string): Promise<{ added: number; total: number }> {
  const acc = await prisma.gaAccount.findUniqueOrThrow({ where: { id: accountId } });
  try {
    const list = await listSites(acc);
    const existing = await prisma.scSite.findMany({ where: { accountId }, select: { id: true, siteUrl: true } });
    const seen = new Set<string>();
    let added = 0;
    for (const e of list) {
      seen.add(e.siteUrl);
      const ex = existing.find((x) => x.siteUrl === e.siteUrl);
      const data = { permission: e.permissionLevel, host: siteHost(e.siteUrl), removed: false };
      if (ex) await prisma.scSite.update({ where: { id: ex.id }, data });
      else {
        await prisma.scSite.create({ data: { ...data, accountId, siteUrl: e.siteUrl.slice(0, 255) } });
        added++;
      }
    }
    const gone = existing.filter((x) => !seen.has(x.siteUrl)).map((x) => x.id);
    if (gone.length) await prisma.scSite.updateMany({ where: { id: { in: gone } }, data: { removed: true } });
    await prisma.gaAccount.update({ where: { id: accountId }, data: { scSitesSyncedAt: new Date(), scError: null } });
    return { added, total: list.length };
  } catch (e) {
    const msg = friendly(e);
    await prisma.gaAccount.update({ where: { id: accountId }, data: { scError: msg, ...(e instanceof GaError && e.auth ? { status: "ERROR", lastError: msg } : {}) } }).catch(() => {});
    throw new Error(msg);
  }
}

/* ---------- Очередь воркера ---------- */

export type ClaimedScSite = SiteRow & { host: string };

export async function claimScSite(workerId: string): Promise<ClaimedScSite | null> {
  const now = new Date();
  const stale = new Date(now.getTime() - 20 * 60_000);
  const cand = await prisma.scSite.findFirst({
    where: { enabled: true, removed: false, account: { status: "OK" }, OR: [{ nextSyncAt: null }, { nextSyncAt: { lte: now } }], AND: [{ OR: [{ syncLockedAt: null }, { syncLockedAt: { lt: stale } }] }] },
    orderBy: [{ nextSyncAt: "asc" }],
    include: { account: true },
  });
  if (!cand) return null;
  const r = await prisma.scSite.updateMany({ where: { id: cand.id, syncLockedAt: cand.syncLockedAt }, data: { syncLockedAt: now, syncLockedBy: workerId } });
  return r.count === 1 ? cand : null;
}

export async function releaseScSite(id: string) {
  await prisma.scSite.update({ where: { id }, data: { syncLockedAt: null, syncLockedBy: null } }).catch(() => {});
}

/** Кэш ответов на произвольные периоды старше недели не нужен. */
export async function purgeScCache(): Promise<number> {
  return prisma.$executeRaw`DELETE FROM ScCache WHERE fetchedAt < ${new Date(Date.now() - 8 * 24 * 3600_000)}`;
}
