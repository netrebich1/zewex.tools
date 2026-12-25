/**
 * Факт заливки: сколько пинов файла Pinterest реально создал на аккаунте.
 *
 * Зачем (21.12.2026): Pinterest принимает файл («Upload successful»), а пины создаёт сам, ~1 в 5 минут, и часть молча
 * выбрасывает. 19.12 у 11 сайтов PinOra вышло 1–69 из 100, хотя задание «готово». Ни ответ на загрузку, ни проверка
 * «Scheduled Pins» через 20 минут этого не ловят.
 *
 * Как: открытый список пинов аккаунта (тот же ресурс, что грузит вкладку Created; входа не нужно) → сверка по
 * заголовку с пинами задания среди пинов, созданных не раньше чем за 2 ч до конца заливки. Итог — в UplTask.result.fact:
 * { found, total, missing[], checkedAt, final }. Проверка дважды: через 3 ч после заливки (предварительно) и через
 * 24 ч (итог, final). Тик — factTick из worker/cron.ts; разовая сверка за N дней — scripts/uploader/fact.ts.
 * План/факт показывают вкладка «Заливка» в таблицах команд (lib/projects/uploads.ts) и CRM (lib/projects/crm.ts).
 */
import { prisma } from "@/lib/db";

export type UplFact = { found: number; total: number; missing: string[]; checkedAt: string; final: boolean };

const H = 3_600_000;
const FIRST_AFTER = 3 * H;
const FINAL_AFTER = 24 * H;
const LOOKBACK = 3 * 24 * H;
const PAGE = 50; // больше — Pinterest обрывает ответ
const MAX_PAGES = 90;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export const normTitle = (s: string | null | undefined) => (s ?? "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");

type Pub = { at: number; t: string };

/** Пины аккаунта, созданные после `sinceMs` (новые первыми). null — Pinterest не отдал список. */
export async function fetchCreatedPins(username: string, sinceMs: number): Promise<Pub[] | null> {
  const out: Pub[] = [];
  let bookmark: string | null = null;
  for (let page = 0, fails = 0; page < MAX_PAGES; ) {
    const options: Record<string, unknown> = { username, page_size: PAGE, field_set_key: "grid_item" };
    if (bookmark) options.bookmarks = [bookmark];
    const url = `https://www.pinterest.com/resource/UserActivityPinsResource/get/?source_url=${encodeURIComponent(`/${username}/_created/`)}&data=${encodeURIComponent(JSON.stringify({ options, context: {} }))}`;
    let d: { resource_response?: { data?: Array<{ created_at?: string; title?: string; grid_title?: string }> }; resource?: { options?: { bookmarks?: string[] } } };
    try {
      const r = await fetch(url, { headers: { "User-Agent": "Mozilla/5.0", Accept: "application/json", "X-Requested-With": "XMLHttpRequest", "X-Pinterest-PWS-Handler": "www/[username]/_created.js" }, signal: AbortSignal.timeout(60_000) });
      if (r.status === 404) return out; // аккаунт не найден / переименован
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      d = await r.json();
    } catch {
      if (++fails > 4) return page === 0 ? null : out;
      await sleep(5_000 * fails);
      continue;
    }
    const rows = d.resource_response?.data ?? [];
    let oldest = Infinity;
    for (const p of rows) {
      if (!p.created_at) continue;
      const at = Date.parse(p.created_at);
      oldest = Math.min(oldest, at);
      if (at >= sinceMs) out.push({ at, t: normTitle(p.title || p.grid_title) });
    }
    bookmark = d.resource?.options?.bookmarks?.[0] ?? null;
    page++;
    if (!rows.length || !bookmark || bookmark === "-end-" || oldest < sinceMs) break;
    await sleep(1_200);
  }
  return out;
}

type Task = { id: string; finishedAt: Date | null; pinIds: unknown; result: unknown };

/** Сверить задания одного аккаунта (один запрос списка на все). Возвращает число сверенных заданий. */
export async function checkAccountTasks(username: string, tasks: Task[], now = Date.now()): Promise<number> {
  const done = tasks.filter((t) => t.finishedAt);
  if (!done.length) return 0;
  const since = Math.min(...done.map((t) => t.finishedAt!.getTime())) - 2 * H;
  const pins = await fetchCreatedPins(username, since);
  if (!pins) return 0;
  const ids = [...new Set(done.flatMap((t) => (Array.isArray(t.pinIds) ? (t.pinIds as string[]) : [])))];
  const titles = new Map((await prisma.pinRunItem.findMany({ where: { id: { in: ids } }, select: { id: true, title: true } })).map((x) => [x.id, normTitle(x.title)] as const));
  let n = 0;
  for (const t of done) {
    const from = t.finishedAt!.getTime() - 2 * H;
    const seen = new Set(pins.filter((p) => p.at >= from).map((p) => p.t));
    const pinIds = Array.isArray(t.pinIds) ? (t.pinIds as string[]) : [];
    const missing = pinIds.filter((id) => !seen.has(titles.get(id) ?? "\u0000"));
    const fact: UplFact = { found: pinIds.length - missing.length, total: pinIds.length, missing, checkedAt: new Date(now).toISOString(), final: now - t.finishedAt!.getTime() >= FINAL_AFTER };
    const result = { ...((t.result as Record<string, unknown> | null) ?? {}), fact };
    await prisma.uplTask.update({ where: { id: t.id }, data: { result } });
    n++;
  }
  return n;
}

const factOf = (r: unknown) => (r as { fact?: UplFact } | null)?.fact ?? null;

/** Раз в 10 минут: до 4 аккаунтов, у которых подошла сверка (3 ч после заливки — первая, 24 ч — итоговая). */
export async function factTick(limit = 4): Promise<number> {
  const now = Date.now();
  const tasks = await prisma.uplTask.findMany({
    where: { phase: "upload", status: "DONE", finishedAt: { gte: new Date(now - LOOKBACK), lte: new Date(now - FIRST_AFTER) } },
    select: { id: true, pinSiteId: true, finishedAt: true, pinIds: true, result: true },
    orderBy: { finishedAt: "asc" },
  });
  const due = tasks.filter((t) => {
    const f = factOf(t.result); const age = now - t.finishedAt!.getTime();
    return !f || (!f.final && age >= FINAL_AFTER);
  });
  const sites = [...new Set(due.map((t) => t.pinSiteId))].slice(0, limit);
  if (!sites.length) return 0;
  const accs = await prisma.uplAccount.findMany({ where: { pinSiteId: { in: sites } }, select: { pinSiteId: true, pinUsername: true } });
  let n = 0;
  for (const site of sites) {
    const user = accs.find((a) => a.pinSiteId === site)?.pinUsername;
    const mine = tasks.filter((t) => t.pinSiteId === site); // все задания сайта за 3 дня — заодно освежить
    if (!user) {
      // Без имени аккаунта сверить нечем — помечаем итог как «неизвестно», чтобы не крутить заново.
      for (const t of due.filter((x) => x.pinSiteId === site)) await prisma.uplTask.update({ where: { id: t.id }, data: { result: { ...((t.result as object) ?? {}), fact: { found: -1, total: 0, missing: [], checkedAt: new Date(now).toISOString(), final: true } } } });
      continue;
    }
    n += await checkAccountTasks(user, mine, now);
    // Итог дня с потерей больше 10% — невышедшие пины сами возвращаются в начало очереди (lib/uploader/requeue.ts).
    try {
      const { autoRequeueSite } = await import("./requeue");
      const r = await autoRequeueSite(site, user, now);
      if (r?.lost) console.log(`[uploader] автовозврат ${site}: ${r.lost} пинов за ${r.days.join(", ")} → с ${r.start}, конец очереди ${r.lastBefore || "—"} → ${r.lastAfter}`);
    } catch (e) {
      console.error("[uploader] автовозврат", site, e);
    }
  }
  return n;
}

/** План/факт дня сайта из заданий дня: план — строк в принятом файле, факт — пинов найдено (лучшее из заданий). */
export function dayFact(tasks: Array<{ status: string; rows: number | null; result: unknown }>): { plan: number; fact: number | null; final: boolean } | null {
  const ok = tasks.filter((t) => t.status === "DONE");
  if (!ok.length) return null;
  const facts = ok.map((t) => factOf(t.result)).filter((f): f is UplFact => !!f && f.found >= 0);
  const plan = Math.max(...ok.map((t) => t.rows ?? 0));
  if (!facts.length) return { plan, fact: null, final: false };
  // Повторная заливка дня — те же пины: факт = найдено хотя бы в одном из заданий.
  const best = facts.reduce((a, b) => (b.found > a.found ? b : a));
  return { plan: Math.max(plan, best.total), fact: best.found, final: facts.some((f) => f.final) };
}

/** Факт сильно меньше плана (больше 10%) — красим оранжевым. */
export const factShort = (f: { plan: number; fact: number | null; final: boolean } | null) => !!f && f.fact != null && f.final && f.plan > 0 && f.fact < f.plan * 0.9;
