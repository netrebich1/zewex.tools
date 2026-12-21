import { randomUUID } from "crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { decryptSecret } from "@/lib/crypto";
import { GaError, sha1 } from "@/lib/analytics/google";
import { fetchSitemap, indexingPublish, inspectUrl, parseIndexingKey, siteOrigin } from "./api";
import { scToday } from "./period";
import { DEFAULT_SITEMAP_PATH, HTTP_CONCURRENCY, HTTP_MAX_HOPS, HTTP_TIMEOUT_MS, INDEX_EVERY_H, INSPECT_CONCURRENCY, INSPECT_PER_DAY, RECRAWL_CHECK_H } from "./types";

/**
 * Индексация (как в SERP Console): карта сайта → ScUrl, проверка каждого URL через URL Inspection API
 * (квота ~2000 в сутки на ресурс — большие сайты проверяются за несколько дней), история «в индексе / выпал»,
 * HTTP-ответы, переобход через Indexing API и замер через 48 часов. Всё долгое — в воркере, кнопки только ставят задачу.
 */

const STALE_MS = 60 * 60_000;
const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Карты сайта для проверки; если своих нет — /post-sitemap.xml (заводится при первом проходе). */
export async function siteSitemaps(siteId: string, siteUrl: string): Promise<string[]> {
  const maps = await prisma.scSitemap.findMany({ where: { siteId }, orderBy: { createdAt: "asc" } });
  if (!maps.length) {
    const url = `${siteOrigin(siteUrl)}${DEFAULT_SITEMAP_PATH}`;
    await prisma.scSitemap.create({ data: { siteId, url } }).catch(() => {});
    return [url];
  }
  return maps.filter((m) => m.enabled).map((m) => m.url);
}

/* ---------- Проверка индексации ---------- */

export async function claimIndexSite() {
  const now = new Date();
  const base = { enabled: true, removed: false, account: { status: "OK" }, OR: [{ indexLockedAt: null }, { indexLockedAt: { lt: new Date(now.getTime() - STALE_MS) } }] };
  // Ручной запуск — первым, потом плановые.
  const cand =
    (await prisma.scSite.findFirst({ where: { ...base, indexRequestedAt: { not: null } }, orderBy: { indexRequestedAt: "asc" }, include: { account: true } })) ??
    (await prisma.scSite.findFirst({ where: { ...base, AND: [{ OR: [{ indexNextAt: null }, { indexNextAt: { lte: now } }] }] }, orderBy: { indexNextAt: "asc" }, include: { account: true } }));
  if (!cand) return null;
  const r = await prisma.scSite.updateMany({ where: { id: cand.id, indexLockedAt: cand.indexLockedAt }, data: { indexLockedAt: now } });
  return r.count === 1 ? cand : null;
}
export type IndexSite = NonNullable<Awaited<ReturnType<typeof claimIndexSite>>>;

const note = (id: string, text: string) => prisma.scSite.update({ where: { id }, data: { indexNote: text, indexLockedAt: new Date() } }).catch(() => {});

export async function runIndexation(site: IndexSite): Promise<string> {
  const started = new Date();
  const requestedAt = site.indexRequestedAt;
  try {
    // 1. Карта сайта.
    if (site.indexReload) {
      await note(site.id, "Перезагружаю карту: удаляю старый список адресов…");
      await prisma.scUrl.deleteMany({ where: { siteId: site.id } });
    }
    const maps = await siteSitemaps(site.id, site.siteUrl);
    await note(site.id, `Читаю карту сайта (${maps.length})…`);
    const entries = new Map<string, string | null>();
    const mapErrors: string[] = [];
    for (const m of maps) {
      try {
        for (const e of await fetchSitemap(m)) if (/^https?:\/\//i.test(e.loc)) entries.set(e.loc, e.lastmod);
      } catch (e) {
        mapErrors.push(msg(e));
      }
    }
    if (entries.size) await upsertUrls(site.id, entries, started);

    // 2. Сколько можно проверить сегодня.
    const day = scToday();
    let used = site.inspectDay === day ? site.inspectUsed : 0;
    const budget = Math.max(0, INSPECT_PER_DAY - used);
    const todo = budget
      ? await prisma.$queryRaw<Array<{ id: string; url: string; verdict: string | null }>>(Prisma.sql`
          SELECT id, url, verdict FROM ScUrl WHERE siteId = ${site.id} AND lastSeenAt >= ${started}
          ORDER BY checkedAt IS NOT NULL, verdict = 'PASS', checkedAt ASC LIMIT ${budget}`)
      : [];
    let done = 0;
    let quotaHit = false;
    let authError: unknown = null;
    const queue = [...todo];
    await note(site.id, `Проверяю индексацию: 0 из ${todo.length}${entries.size > todo.length ? ` (в карте ${entries.size}, остальные — в следующие дни из-за квоты Google)` : ""}`);
    const worker = async () => {
      while (queue.length && !quotaHit && !authError) {
        const u = queue.shift()!;
        let res;
        try {
          res = await inspectUrl(site.account, site.siteUrl, u.url);
        } catch (e) {
          authError = e;
          break;
        }
        used++;
        if (res.quota) {
          quotaHit = true;
          break;
        }
        await saveInspection(u.id, u.verdict, res);
        done++;
        if (done % 50 === 0) {
          await prisma.scSite.update({ where: { id: site.id }, data: { inspectDay: day, inspectUsed: used } }).catch(() => {});
          await note(site.id, `Проверяю индексацию: ${done} из ${todo.length}`);
        }
      }
    };
    await Promise.all(Array.from({ length: INSPECT_CONCURRENCY }, worker));
    if (authError) throw authError;

    // 3. Снимок.
    const [s] = await prisma.$queryRaw<Array<Record<string, unknown>>>(Prisma.sql`
      SELECT COUNT(*) total, SUM(verdict = 'PASS') indexed, SUM(verdict IS NOT NULL AND verdict <> 'PASS') notIndexed, SUM(verdict IS NULL AND checkError IS NOT NULL) errors
      FROM ScUrl WHERE siteId = ${site.id}`);
    const num = (v: unknown) => Number(v) || 0;
    if (done) await prisma.scIndexSnap.create({ data: { siteId: site.id, total: num(s?.total), indexed: num(s?.indexed), notIndexed: num(s?.notIndexed), errors: num(s?.errors) } });

    const left = entries.size - done;
    const summary = [
      mapErrors.length && !entries.size ? `Карта сайта не прочиталась: ${mapErrors[0]}` : null,
      mapErrors.length && entries.size ? `Часть карт не прочиталась (${mapErrors.length}): ${mapErrors[0]}` : null,
      entries.size ? `В карте ${entries.size} адресов, проверено сейчас ${done}.` : null,
      quotaHit || (!budget && entries.size) ? "Дневная квота Google на проверку исчерпана — продолжу завтра." : left > 0 && done ? `Остальные ${left} проверятся в следующие дни (квота Google ~2000 в сутки).` : null,
    ].filter(Boolean).join(" ");
    const stillRequested = await prisma.scSite.findUnique({ where: { id: site.id }, select: { indexRequestedAt: true } });
    await prisma.scSite.update({
      where: { id: site.id },
      data: {
        inspectDay: day,
        inspectUsed: used,
        indexLockedAt: null,
        indexReload: false,
        indexCheckedAt: new Date(),
        indexNote: summary || "Готово",
        indexNextAt: new Date(Date.now() + INDEX_EVERY_H * 3600_000),
        // Нажали ещё раз, пока шла проверка, — оставить запрос.
        ...(stillRequested?.indexRequestedAt && requestedAt && stillRequested.indexRequestedAt > requestedAt ? {} : { indexRequestedAt: null }),
      },
    });
    return `${done} checked, ${entries.size} in sitemap${quotaHit ? ", quota" : ""}`;
  } catch (e) {
    const auth = e instanceof GaError && e.auth;
    await prisma.scSite.update({ where: { id: site.id }, data: { indexLockedAt: null, indexRequestedAt: null, indexNote: `Ошибка проверки: ${msg(e)}`, indexNextAt: new Date(Date.now() + (auth ? 12 : 3) * 3600_000) } }).catch(() => {});
    if (auth) await prisma.gaAccount.update({ where: { id: site.account.id }, data: { status: "ERROR", lastError: msg(e) } }).catch(() => {});
    throw e;
  }
}

export async function upsertUrls(siteId: string, entries: Map<string, string | null>, seenAt: Date) {
  const values = [...entries].map(([url, lastmod]) => {
    const d = lastmod ? new Date(lastmod) : null;
    return Prisma.sql`(${randomUUID()}, ${siteId}, ${sha1(url)}, ${url.slice(0, 1000)}, ${d && !Number.isNaN(d.getTime()) ? d : null}, ${seenAt}, ${seenAt})`;
  });
  for (let i = 0; i < values.length; i += 500) {
    await prisma.$executeRaw`INSERT INTO ScUrl (id, siteId, urlHash, url, lastmod, firstSeenAt, lastSeenAt) VALUES ${Prisma.join(values.slice(i, i + 500))}
      ON DUPLICATE KEY UPDATE lastmod = COALESCE(VALUES(lastmod), lastmod), lastSeenAt = VALUES(lastSeenAt)`;
  }
}

/** Записать результат проверки: даты «впервые в индексе», «последний раз в индексе», «выпал». */
async function saveInspection(id: string, before: string | null, res: { verdict: string | null; coverage: string | null; lastCrawl: string | null; error?: string }) {
  const now = new Date();
  if (res.error) {
    await prisma.scUrl.update({ where: { id }, data: { checkedAt: now, checkError: res.error.slice(0, 500) } }).catch(() => {});
    return;
  }
  const crawl = res.lastCrawl ? new Date(res.lastCrawl) : null;
  const data: Prisma.ScUrlUpdateInput = { verdict: res.verdict, coverage: res.coverage?.slice(0, 190) ?? null, lastCrawlAt: crawl && !Number.isNaN(crawl.getTime()) ? crawl : null, checkedAt: now, checkError: null };
  if (res.verdict === "PASS") data.lastIndexedAt = now;
  else if (before === "PASS" && res.verdict) data.lastDeindexedAt = now;
  await prisma.scUrl.update({ where: { id }, data }).catch(() => {});
  if (res.verdict === "PASS") await prisma.scUrl.updateMany({ where: { id, firstIndexedAt: null }, data: { firstIndexedAt: now } }).catch(() => {});
}

/* ---------- HTTP-ответы ---------- */

export async function claimHttpSite() {
  const now = new Date();
  const cand = await prisma.scSite.findFirst({
    where: { enabled: true, removed: false, httpRequestedAt: { not: null }, OR: [{ httpLockedAt: null }, { httpLockedAt: { lt: new Date(now.getTime() - STALE_MS) } }] },
    orderBy: { httpRequestedAt: "asc" },
    select: { id: true, host: true, httpLockedAt: true, httpRequestedAt: true },
  });
  if (!cand) return null;
  const r = await prisma.scSite.updateMany({ where: { id: cand.id, httpLockedAt: cand.httpLockedAt }, data: { httpLockedAt: now } });
  return r.count === 1 ? cand : null;
}

export async function runHttpCheck(site: { id: string; httpRequestedAt: Date | null }): Promise<string> {
  const urls = await prisma.scUrl.findMany({ where: { siteId: site.id }, select: { id: true, url: true }, orderBy: { lastSeenAt: "desc" } });
  const queue = [...urls];
  let done = 0;
  const counts = { ok: 0, redirect: 0, broken: 0, server: 0, failed: 0 };
  const worker = async () => {
    while (queue.length) {
      const u = queue.shift()!;
      const r = await checkHttp(u.url);
      if (r.error) counts.failed++;
      else if (r.status! < 300) counts.ok++;
      else if (r.status! < 400) counts.redirect++;
      else if (r.status! < 500) counts.broken++;
      else counts.server++;
      await prisma.scUrl.update({ where: { id: u.id }, data: { httpStatus: r.status, httpFinalStatus: r.finalStatus, httpFinalUrl: r.finalUrl?.slice(0, 1000) ?? null, httpCheckedAt: new Date(), httpError: r.error?.slice(0, 300) ?? null } }).catch(() => {});
      done++;
      if (done % 100 === 0) await prisma.scSite.update({ where: { id: site.id }, data: { httpNote: `Проверяю ответы сервера: ${done} из ${urls.length}`, httpLockedAt: new Date() } }).catch(() => {});
    }
  };
  await Promise.all(Array.from({ length: HTTP_CONCURRENCY }, worker));
  const text = urls.length
    ? `Проверено ${urls.length}: 2xx ${counts.ok}, 3xx ${counts.redirect}, 4xx ${counts.broken}, 5xx ${counts.server}, не ответили ${counts.failed}.`
    : "Адресов нет: сначала нажмите «Проверить индексацию» — она прочитает карту сайта.";
  const still = await prisma.scSite.findUnique({ where: { id: site.id }, select: { httpRequestedAt: true } });
  await prisma.scSite.update({
    where: { id: site.id },
    data: { httpLockedAt: null, httpNote: text, httpCheckedAt: new Date(), ...(still?.httpRequestedAt && site.httpRequestedAt && still.httpRequestedAt > site.httpRequestedAt ? {} : { httpRequestedAt: null }) },
  });
  return text;
}

/** Первый ответ (без перехода) и конец цепочки редиректов. HEAD, при отказе — GET. */
export async function checkHttp(url: string): Promise<{ status: number | null; finalStatus: number | null; finalUrl: string | null; error?: string }> {
  const headers = { "User-Agent": "Mozilla/5.0 (compatible; ZewexTools/1.0; +https://zewex.tools)", Accept: "text/html,*/*" };
  let first: number | null = null;
  let current = url;
  try {
    for (let hop = 0; hop < HTTP_MAX_HOPS; hop++) {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), HTTP_TIMEOUT_MS);
      let res: Response;
      try {
        res = await fetch(current, { method: "HEAD", redirect: "manual", signal: ctrl.signal, headers });
        if (res.status === 405 || res.status === 501 || res.status === 403) res = await fetch(current, { method: "GET", redirect: "manual", signal: ctrl.signal, headers });
        // Тело не нужно: закрыть соединение.
        await res.body?.cancel().catch(() => {});
      } finally {
        clearTimeout(timer);
      }
      if (first == null) first = res.status;
      const loc = res.headers.get("location");
      if (res.status >= 300 && res.status < 400 && loc) {
        current = new URL(loc, current).toString();
        continue;
      }
      return { status: first, finalStatus: res.status, finalUrl: current };
    }
    return { status: first, finalStatus: null, finalUrl: current, error: "слишком много редиректов" };
  } catch (e) {
    const m = e instanceof Error && e.name === "AbortError" ? `нет ответа за ${HTTP_TIMEOUT_MS / 1000} с` : msg(e);
    return { status: first, finalStatus: null, finalUrl: first ? current : null, error: m };
  }
}

/* ---------- Переобход (Indexing API) ---------- */

/** Отправить ждущие заявки: ключи по очереди, у каждого 200 в сутки. */
export async function submitRecrawls(limit = 100): Promise<number> {
  const queued = await prisma.scRecrawl.findMany({ where: { status: "queued" }, orderBy: { createdAt: "asc" }, take: limit });
  if (!queued.length) return 0;
  const day = scToday();
  const keys = await prisma.scIndexKey.findMany({ where: { enabled: true } });
  for (const k of keys) if (k.quotaDay !== day) { k.usedToday = 0; k.quotaDay = day; }
  let sent = 0;
  for (const q of queued) {
    const key = keys.filter((k) => k.usedToday < k.dailyQuota).sort((a, b) => b.dailyQuota - b.usedToday - (a.dailyQuota - a.usedToday))[0];
    if (!key) break;
    let ok = false;
    let response = "";
    try {
      const r = await indexingPublish(parseIndexingKey(decryptSecret(key.keyEnc)), q.url);
      ok = r.ok;
      response = r.ok ? r.message : `HTTP ${r.status}: ${r.message}`;
      if (r.status === 429) key.usedToday = key.dailyQuota;
      else key.usedToday++;
      await prisma.scIndexKey.update({ where: { id: key.id }, data: { usedToday: key.usedToday, quotaDay: day, lastError: ok ? null : response.slice(0, 1000) } });
    } catch (e) {
      response = msg(e);
      key.usedToday = key.dailyQuota;
      await prisma.scIndexKey.update({ where: { id: key.id }, data: { lastError: response.slice(0, 1000), usedToday: key.dailyQuota, quotaDay: day } });
      continue;
    }
    const now = new Date();
    await prisma.scRecrawl.update({ where: { id: q.id }, data: { status: ok ? "ok" : "error", response: response.slice(0, 2000), keyId: key.id, submittedAt: now, checkAt: ok ? new Date(now.getTime() + RECRAWL_CHECK_H * 3600_000) : null } });
    sent++;
  }
  return sent;
}

/** Через 48 часов после отправки — проверить индексацию и записать «помогло / нет». */
export async function checkRecrawls(limit = 200): Promise<number> {
  const due = await prisma.scRecrawl.findMany({ where: { status: "ok", checkedAt: null, checkAt: { lte: new Date() } }, orderBy: { checkAt: "asc" }, take: limit, include: { site: { include: { account: true } } } });
  let done = 0;
  for (const r of due) {
    if (r.site.account.status !== "OK") continue;
    const res = await inspectUrl(r.site.account, r.site.siteUrl, r.url).catch(() => null);
    if (!res || res.quota) break;
    if (res.error) {
      await prisma.scRecrawl.update({ where: { id: r.id }, data: { checkedAt: new Date(), response: `${r.response ?? ""}\nПроверка: ${res.error}`.slice(0, 2000) } });
      continue;
    }
    await prisma.scRecrawl.update({ where: { id: r.id }, data: { verdictAfter: res.verdict, checkedAt: new Date() } });
    if (r.urlId) {
      const u = await prisma.scUrl.findUnique({ where: { id: r.urlId }, select: { id: true, verdict: true } });
      if (u) await saveInspection(u.id, u.verdict, res);
    }
    done++;
  }
  return done;
}
