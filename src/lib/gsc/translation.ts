import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { fetchSitemap } from "./api";
import { siteSitemaps, upsertUrls } from "./indexation";
import { TR_CONCURRENCY, TR_EVERY_H, TR_RECHECK_BAD_H, TR_RECHECK_OK_DAYS, TR_TIMEOUT_MS } from "./types";

/**
 * Проверка перевода (TranslatePress, Polylang…): переведённые страницы — адреса с языковым префиксом (/ru/…).
 * Сервер открывает каждую такую страницу и смотрит текст статьи по абзацам: абзац на другом языке
 * (например, украинский на /ru/) — не переведён. Итог по странице: переведена / частично / не переведена / нет текста / ошибка.
 * Новые страницы берутся из карты сайта; проверка идёт сама каждые TR_EVERY_H часов, как индексация.
 */

const STALE_MS = 60 * 60_000;
const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));
const BROWSER_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";

export const TR_LANGS = ["ru", "uk", "en", "de", "pl", "es", "fr", "it", "pt", "cs", "sk", "ro", "nl", "hu", "bg", "tr", "el", "sv", "da", "fi", "no", "lt", "lv", "et", "hr", "sl", "sr", "kk", "be"];
/** Для SQL: адрес переведённой страницы (первый сегмент пути — код языка). */
export const TR_URL_RE = `^https?://[^/]+/(${TR_LANGS.join("|")})(-[a-z]{2})?/`;
export const trLangOf = (url: string): string | null => {
  const m = /^https?:\/\/[^/]+\/([a-z]{2})(?:-[a-z]{2})?\//i.exec(url);
  return m && TR_LANGS.includes(m[1].toLowerCase()) ? m[1].toLowerCase() : null;
};

export type TrStatus = "ok" | "partial" | "none" | "empty" | "error";
export const TR_PROBLEMS: TrStatus[] = ["partial", "none", "empty", "error"];

/* ---------- Язык абзаца ---------- */

const CYR_LANGS = new Set(["ru", "uk", "bg", "sr", "kk", "be"]);
const STOP: Record<string, Set<string>> = Object.fromEntries(
  Object.entries({
    en: "the and of to is in for with you your that this are it on be as can or",
    de: "der die und das ist nicht mit für ein eine den zu auf sich auch von",
    es: "el la los las y que en por para con una del se es como más",
    fr: "le la les et des est pour avec une dans du que qui sur pas plus",
    it: "il la che di e per con una sono del della gli non si più",
    pl: "i w z na się że jest do nie to jak oraz dla od są",
    pt: "o a os as e de que em para com uma não do da se mais",
    cs: "a v na je se že to s pro jak jsou ale by od nebo",
    nl: "de het en van een is dat op te voor met zijn niet ook",
  }).map(([k, v]) => [k, new Set(v.split(" "))]),
);

/** Язык абзаца или null, если не понять (коротко, нейтральные буквы). */
export function blockLang(t: string): string | null {
  const cyr = (t.match(/[\u0400-\u04FF]/g) ?? []).length;
  const lat = (t.match(/[a-zà-ÿąćęłńóśźżčďěňřšťůž]/gi) ?? []).length;
  if (cyr >= 10 && cyr > lat) {
    const uk = (t.match(/[іїєґ]/gi) ?? []).length;
    const ru = (t.match(/[ыэёъ]/gi) ?? []).length;
    if (uk > ru) return "uk";
    if (ru > uk) return "ru";
    return null;
  }
  if (lat >= 20 && lat > cyr * 3) {
    const words = t.toLowerCase().match(/[a-zà-ÿąćęłńóśźżčďěňřšťůž]+/g) ?? [];
    const score = Object.entries(STOP).map(([k, set]) => [k, words.filter((w) => set.has(w)).length] as const).sort((a, b) => b[1] - a[1]);
    const [best, second] = score;
    if (best[1] >= 3 && best[1] >= second[1] * 1.5) return best[0];
  }
  return null;
}

/** Абзац не на языке страницы. Латиница на кириллической странице (бренды, цитаты) не считается. */
const untranslated = (t: string, target: string) => {
  const l = blockLang(t);
  return !!l && l !== target && !(CYR_LANGS.has(target) && !CYR_LANGS.has(l));
};

const text = (h: string) =>
  h.replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&#8217;|&rsquo;/g, "’").replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/&#\d+;|&[a-z]+;/gi, " ").replace(/\s+/g, " ").trim();

/** Разбор страницы: абзацы статьи, сколько из них не переведено, пример. */
export function analyzePage(html: string, target: string) {
  const clean = html.replace(/<script[\s\S]*?<\/script>/gi, " ").replace(/<style[\s\S]*?<\/style>/gi, " ").replace(/<!--[\s\S]*?-->/g, " ");
  const h1 = text(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i.exec(clean)?.[1] ?? "");
  let body = clean;
  const start = clean.search(/class=["'][^"']*\bentry-content\b/i);
  if (start >= 0) {
    body = clean.slice(start);
    const end = body.slice(20).search(/<footer\b|<div[^>]+class=["'][^"']*(?:post-footer|share-buttons|post-bottom)/i);
    if (end > 0) body = body.slice(0, end + 20);
  } else {
    body = /<article\b[\s\S]*?<\/article>/i.exec(clean)?.[0] ?? /<main\b[\s\S]*?<\/main>/i.exec(clean)?.[0] ?? clean;
  }
  const seen = new Set<string>();
  const blocks: string[] = [];
  for (const m of body.matchAll(/<(p|h[1-6]|li|figcaption|td|th|blockquote)\b[^>]*>([\s\S]*?)<\/\1>/gi)) {
    const t = text(m[2]);
    if (t.length >= 25 && !seen.has(t)) {
      seen.add(t);
      blocks.push(t);
    }
  }
  const bad = blocks.filter((b) => untranslated(b, target));
  const titleBad = !!h1 && untranslated(h1, target);
  let status: TrStatus;
  if (blocks.length < 3) status = titleBad ? "none" : "empty";
  else if (bad.length / blocks.length >= 0.5) status = "none";
  else status = bad.length || titleBad ? "partial" : "ok";
  const sample = titleBad ? `Заголовок: ${h1}` : bad[0] ?? null;
  return { status, blocks: blocks.length, bad: bad.length + (titleBad && !bad.includes(h1) ? 1 : 0), sample: sample?.slice(0, 300) ?? null };
}

async function fetchPage(url: string): Promise<{ status: number; finalUrl: string; html: string }> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TR_TIMEOUT_MS);
  try {
    const r = await fetch(url, { redirect: "follow", signal: ctrl.signal, headers: { "User-Agent": BROWSER_UA, Accept: "text/html,application/xhtml+xml", "Accept-Language": "ru,uk;q=0.8,en;q=0.6" } });
    const html = r.ok ? (await r.text()).slice(0, 3_000_000) : "";
    if (!r.ok) await r.body?.cancel().catch(() => {});
    return { status: r.status, finalUrl: r.url || url, html };
  } finally {
    clearTimeout(timer);
  }
}

/** Проверить одну переведённую страницу. */
export async function checkTranslation(url: string) {
  const target = trLangOf(url);
  if (!target) return { status: "error" as TrStatus, lang: null, blocks: 0, bad: 0, sample: null, error: "в адресе нет языка" };
  try {
    const p = await fetchPage(url);
    if (p.status >= 400) return { status: "error" as TrStatus, lang: target, blocks: 0, bad: 0, sample: null, error: `сервер ответил ${p.status}` };
    if (trLangOf(p.finalUrl) !== target) return { status: "none" as TrStatus, lang: target, blocks: 0, bad: 0, sample: null, error: `перенаправляет на ${p.finalUrl}` };
    const a = analyzePage(p.html, target);
    return { ...a, lang: target, error: null };
  } catch (e) {
    const m = e instanceof Error && e.name === "AbortError" ? `нет ответа за ${TR_TIMEOUT_MS / 1000} с` : msg(e);
    return { status: "error" as TrStatus, lang: target, blocks: 0, bad: 0, sample: null, error: m };
  }
}

/* ---------- Очередь воркера ---------- */

export async function claimTranslationSite() {
  const now = new Date();
  const cand = await prisma.scSite.findFirst({
    where: { enabled: true, removed: false, trRequestedAt: { not: null }, OR: [{ trLockedAt: null }, { trLockedAt: { lt: new Date(now.getTime() - STALE_MS) } }] },
    orderBy: { trRequestedAt: "asc" },
    select: { id: true, host: true, siteUrl: true, trRequestedAt: true, trAll: true, trLockedAt: true },
  });
  if (!cand) return null;
  const r = await prisma.scSite.updateMany({ where: { id: cand.id, trLockedAt: cand.trLockedAt }, data: { trLockedAt: now } });
  return r.count === 1 ? cand : null;
}
export type TrSite = NonNullable<Awaited<ReturnType<typeof claimTranslationSite>>>;

/** Плановая постановка: каждый включённый сайт раз в TR_EVERY_H часов (новые страницы и непереведённые — заново). */
export async function queueTranslationChecks(): Promise<number> {
  const r = await prisma.scSite.updateMany({
    where: { enabled: true, removed: false, trRequestedAt: null, OR: [{ trCheckedAt: null }, { trCheckedAt: { lt: new Date(Date.now() - TR_EVERY_H * 3600_000) } }] },
    data: { trRequestedAt: new Date() },
  });
  return r.count;
}

const note = (id: string, t: string) => prisma.scSite.update({ where: { id }, data: { trNote: t, trLockedAt: new Date() } }).catch(() => {});

export async function runTranslationCheck(site: TrSite): Promise<string> {
  const started = new Date();
  try {
    // 1. Карта сайта — чтобы новые страницы попали в проверку сразу, не дожидаясь индексации.
    const entries = new Map<string, string | null>();
    for (const m of await siteSitemaps(site.id, site.siteUrl)) {
      try {
        for (const e of await fetchSitemap(m)) if (/^https?:\/\//i.test(e.loc)) entries.set(e.loc, e.lastmod);
      } catch {
        /* карта не прочиталась — проверяем то, что уже есть */
      }
    }
    if (entries.size) await upsertUrls(site.id, entries, started);

    // 2. Что проверять: всё (по кнопке) или новые, давно проверенные и с ошибками перевода.
    const okBefore = new Date(Date.now() - TR_RECHECK_OK_DAYS * 86_400_000);
    const badBefore = new Date(Date.now() - TR_RECHECK_BAD_H * 3600_000);
    const alive = new Date(Date.now() - 7 * 86_400_000);
    const todo = await prisma.$queryRaw<Array<{ id: string; url: string }>>(Prisma.sql`
      SELECT id, url FROM ScUrl WHERE siteId = ${site.id} AND url REGEXP ${TR_URL_RE} AND lastSeenAt >= ${alive}
      ${site.trAll ? Prisma.empty : Prisma.sql`AND (trCheckedAt IS NULL OR (trStatus = 'ok' AND trCheckedAt < ${okBefore}) OR (trStatus <> 'ok' AND trCheckedAt < ${badBefore}))`}
      ORDER BY trCheckedAt IS NOT NULL, lastmod DESC`);
    await note(site.id, `Проверяю перевод: 0 из ${todo.length}`);
    const queue = [...todo];
    let done = 0;
    const worker = async () => {
      while (queue.length) {
        const u = queue.shift()!;
        const r = await checkTranslation(u.url);
        await prisma.scUrl.update({
          where: { id: u.id },
          data: { trStatus: r.status, trLang: r.lang, trBlocks: r.blocks, trBad: r.bad, trSample: r.sample, trError: r.error?.slice(0, 300) ?? null, trCheckedAt: new Date() },
        }).catch(() => {});
        done++;
        if (done % 25 === 0) await note(site.id, `Проверяю перевод: ${done} из ${todo.length}`);
      }
    };
    await Promise.all(Array.from({ length: TR_CONCURRENCY }, worker));

    // 3. Итог.
    const c = (await translationCounts([site.id])).get(site.id) ?? TR_ZERO;
    const summary = c.total
      ? `Страниц перевода ${c.total}: переведены ${c.ok}, частично ${c.partial}, не переведены ${c.none}, без текста ${c.empty}, ошибки ${c.error}${c.unchecked ? `, ещё не проверены ${c.unchecked}` : ""}. Проверено сейчас: ${done}.`
      : entries.size
        ? "В карте сайта нет переведённых страниц (адресов вида /ru/…)."
        : "Карта сайта не прочиталась, переведённых страниц в базе нет.";
    const still = await prisma.scSite.findUnique({ where: { id: site.id }, select: { trRequestedAt: true } });
    await prisma.scSite.update({
      where: { id: site.id },
      data: { trLockedAt: null, trAll: false, trNote: summary, trCheckedAt: new Date(), ...(still?.trRequestedAt && site.trRequestedAt && still.trRequestedAt > site.trRequestedAt ? {} : { trRequestedAt: null }) },
    });
    return `${done} checked, ${c.total} translated pages, problems ${c.partial + c.none + c.empty + c.error}`;
  } catch (e) {
    await prisma.scSite.update({ where: { id: site.id }, data: { trLockedAt: null, trRequestedAt: null, trAll: false, trCheckedAt: new Date(), trNote: `Ошибка проверки перевода: ${msg(e)}` } }).catch(() => {});
    throw e;
  }
}

/* ---------- Для экранов ---------- */

export type TrCounts = { total: number; ok: number; partial: number; none: number; empty: number; error: number; unchecked: number };
export const TR_ZERO: TrCounts = { total: 0, ok: 0, partial: 0, none: 0, empty: 0, error: 0, unchecked: 0 };
export const trProblems = (c: TrCounts) => c.partial + c.none + c.empty + c.error;

export async function translationCounts(ids: string[]): Promise<Map<string, TrCounts>> {
  const out = new Map<string, TrCounts>();
  if (!ids.length) return out;
  const rows = await prisma.$queryRaw<Array<{ siteId: string; s: string | null; c: unknown }>>(Prisma.sql`
    SELECT siteId, trStatus s, COUNT(*) c FROM ScUrl WHERE siteId IN (${Prisma.join(ids)}) AND url REGEXP ${TR_URL_RE} GROUP BY siteId, trStatus`);
  for (const r of rows) {
    const c = out.get(r.siteId) ?? { ...TR_ZERO };
    const n = Number(r.c) || 0;
    c.total += n;
    if (r.s && r.s in c) (c as Record<string, number>)[r.s] += n;
    else c.unchecked += n;
    out.set(r.siteId, c);
  }
  return out;
}

export type TrFilter = "problems" | TrStatus | "unchecked" | "all";
export const TR_FILTERS: TrFilter[] = ["problems", "partial", "none", "empty", "error", "ok", "unchecked", "all"];

export async function listTranslationUrls(ids: string[], status: TrFilter, q: string | undefined, limit: number, offset: number) {
  if (!ids.length) return { rows: [], total: 0 };
  const where = [Prisma.sql`siteId IN (${Prisma.join(ids)})`, Prisma.sql`url REGEXP ${TR_URL_RE}`];
  if (status === "problems") where.push(Prisma.sql`trStatus IN (${Prisma.join(TR_PROBLEMS)})`);
  else if (status === "unchecked") where.push(Prisma.sql`trStatus IS NULL`);
  else if (status !== "all") where.push(Prisma.sql`trStatus = ${status}`);
  if (q) where.push(Prisma.sql`url LIKE ${`%${q}%`}`);
  const w = Prisma.join(where, " AND ");
  const [rows, [cnt]] = await Promise.all([
    prisma.$queryRaw<Array<{ id: string; siteId: string; url: string; lastmod: Date | null; trStatus: string | null; trLang: string | null; trBlocks: number | null; trBad: number | null; trSample: string | null; trError: string | null; trCheckedAt: Date | null }>>(Prisma.sql`
      SELECT id, siteId, url, lastmod, trStatus, trLang, trBlocks, trBad, trSample, trError, trCheckedAt FROM ScUrl WHERE ${w}
      ORDER BY FIELD(trStatus, 'empty', 'error', 'partial', 'none') DESC, lastmod DESC LIMIT ${limit} OFFSET ${offset}`),
    prisma.$queryRaw<Array<{ c: unknown }>>(Prisma.sql`SELECT COUNT(*) c FROM ScUrl WHERE ${w}`),
  ]);
  return { rows, total: Number(cnt?.c) || 0 };
}
