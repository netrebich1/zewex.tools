/**
 * Автовозврат невышедших пинов в очередь (владелец 22.12.2026: «если есть несовпадение — дорабатывать пины самому»).
 *
 * Когда итоговая сверка дня (lib/uploader/fact.ts, через сутки после заливки) показала потерю больше 10%:
 * невышедшие пины сайта встают В НАЧАЛО очереди с завтрашнего дня (сегодняшний файл уже мог уйти), будущие незалитые
 * пины сдвигаются на столько же МЕСТ (placeFront) — норма каждого дня не меняется. Перед этим повторная проверка по списку пинов аккаунта —
 * чтобы не залить дважды. День помечается result.requeuedAt у его заданий — второй раз не трогаем.
 * Копия старых дат: storage/pins/requeue-lost-auto-<время>.json, откат — scripts/uploader/requeue-lost.ts --undo <файл>.
 * Вызывается из factTick; руками за период — scripts/uploader/requeue-lost.ts.
 */
import { mkdirSync, writeFileSync } from "fs";
import path from "path";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { logEventByPinSite } from "@/lib/projects/events";
import { TZ } from "@/lib/pins/runs/stats";
import { writeDates } from "@/lib/pins/runs/reschedule";
import { addDays, dayKey, spreadEven, startOfDay, todayKey, zonedToUtc, DAY_START_MIN, DAY_LAST_MIN } from "@/lib/pins/schedule/math";
import { dayFact, factShort, fetchCreatedPins, normTitle, type UplFact } from "./fact";

const H = 3_600_000;
/** Меньше стольких пропавших очередь не двигаем (и так меньше 10% дня). */
const MIN_LOST = 10;

type Res = { fact?: UplFact; requeuedAt?: string } | null;

/**
 * Оставляет пины, чья картинка ещё лежит на сайте. 23.12.2026: в очередь вернулись пины за ноябрь — начало декабря,
 * картинки которых удалены с сайтов 17.12 (правило «храним 7 дней»); Pinterest принял такие файлы и не создал ни одного пина
 * (divagaze.com, placeideal.com, quotableideas.com). Убираем только при точном ответе 404/410 — сбой сети пином не считается.
 */
export async function liveImages<T extends { wpMediaUrl: string | null }>(items: T[]): Promise<T[]> {
  const dead = new Set<T>();
  const check = async (it: T) => {
    if (!it.wpMediaUrl) { dead.add(it); return; }
    try {
      const r = await fetch(it.wpMediaUrl, { headers: { Range: "bytes=0-10", "User-Agent": "Mozilla/5.0" }, signal: AbortSignal.timeout(25_000) });
      if (r.status === 404 || r.status === 410) dead.add(it);
    } catch { /* сеть — не повод снимать пин */ }
  };
  for (let i = 0; i < items.length; i += 6) await Promise.all(items.slice(i, i + 6).map(check));
  return items.filter((it) => !dead.has(it));
}

type Dated = { id: string; scheduledAt: Date | null };
export type FrontPlan = { dates: Map<string, Date>; lostIds: string[]; futureDates: Array<[string, string]>; per: number; lastBefore: string; lastAfter: string };

/**
 * Расставляет вернувшиеся пины первыми, сохраняя норму дней. До 25.12.2026 очередь сдвигалась на целые дни, и 13 вернувшихся
 * пинов занимали день целиком (besttattoo.wiki 25.12 — 13 пинов вместо 100). Теперь места очереди остаются прежними:
 * вернувшиеся занимают первые, остальные съезжают на столько же мест, недостающие места берём так — пустые дни
 * внутри очереди, затем последний день до нормы, затем новые дни. `taken` — дни, где уже есть залитые пины: их не трогаем.
 */
export function placeFront(lost: Dated[], future: Dated[], start: string, taken: ReadonlySet<string> = new Set()): FrontPlan {
  const queue = future.filter((f) => f.scheduledAt).sort((a, b) => a.scheduledAt!.getTime() - b.scheduledAt!.getTime() || (a.id < b.id ? -1 : 1));
  const byDay = new Map<string, Date[]>();
  for (const f of queue) { const k = dayKey(f.scheduledAt!, TZ); (byDay.get(k) ?? byDay.set(k, []).get(k)!).push(f.scheduledAt!); }
  const keys = [...byDay.keys()].sort();
  const lastBefore = keys[keys.length - 1] ?? "";
  const per = keys.length ? Math.min(100, Math.max(...keys.slice(0, 14).map((k) => byDay.get(k)!.length))) : 100;
  const spread = (day: string, n: number) => spreadEven(n, DAY_START_MIN, DAY_LAST_MIN).map((m) => zonedToUtc(day, m, TZ));
  let need = lost.length;
  for (let d = start; need > 0; d = addDays(d, 1)) {
    if (taken.has(d)) continue;
    const have = byDay.get(d)?.length ?? 0;
    // Непустой день внутри очереди — его норма (разгон, доли прогонов), не добиваем; последний день добиваем до нормы.
    if (have && d !== lastBefore) continue;
    const add = Math.min(need, Math.max(0, per - have));
    if (!add) continue;
    byDay.set(d, spread(d, have + add));
    need -= add;
  }
  const slots = [...byDay.values()].flat().sort((a, b) => a.getTime() - b.getTime());
  const dates = new Map<string, Date>();
  [...lost, ...queue].forEach((p, i) => dates.set(p.id, slots[i]));
  return { dates, lostIds: lost.map((l) => l.id), futureDates: queue.map((f) => [f.id, f.scheduledAt!.toISOString()]), per, lastBefore, lastAfter: [...byDay.keys()].sort().at(-1) ?? "" };
}

/** Будущая очередь сайта с дня `start` и дни, где уже есть залитые пины или отметка «залито». */
export async function futureQueue(siteId: string, start: string): Promise<{ future: Array<{ id: string; scheduledAt: Date | null; pageId: string }>; taken: Set<string> }> {
  const at = startOfDay(start, TZ);
  const [future, done, marks] = await Promise.all([
    prisma.pinRunItem.findMany({ where: { siteId, status: "READY", moderation: "APPROVED", uploadedAt: null, scheduledAt: { gte: at } }, select: { id: true, scheduledAt: true, pageId: true } }),
    prisma.pinRunItem.findMany({ where: { siteId, uploadedAt: { not: null }, scheduledAt: { gte: at } }, select: { scheduledAt: true } }),
    prisma.prjUpload.findMany({ where: { pinSiteId: siteId, day: { gte: start } }, select: { day: true } }),
  ]);
  return { future, taken: new Set([...done.map((d) => dayKey(d.scheduledAt!, TZ)), ...marks.map((m) => m.day)]) };
}

/** Записать расстановку одной транзакцией: даты всех, у вернувшихся снять «залит» и закрепить день. */
export async function writeFront(siteId: string, plan: FrontPlan): Promise<void> {
  await prisma.$transaction(async (db) => {
    await db.$queryRaw`SELECT id FROM PinSite WHERE id = ${siteId} FOR UPDATE`;
    await writeDates(db, plan.dates);
    await db.pinRunItem.updateMany({ where: { id: { in: plan.lostIds } }, data: { uploadedAt: null, scheduleFixed: true } });
  }, { timeout: 600_000, maxWait: 30_000 });
}

type LostRow = { id: string; scheduledAt: Date | null; uploadedAt: Date | null; scheduleFixed: boolean };

/** Копия старых дат для отката (requeue-lost.ts --undo). false — не записалась, очередь трогать нельзя. */
function backupDates(siteId: string, start: string, plan: FrontPlan, lost: LostRow[], now: number): boolean {
  const backup = { at: new Date(now).toISOString(), start, sites: [{ siteId, futureDates: plan.futureDates, lost: lost.map((l) => ({ id: l.id, scheduledAt: l.scheduledAt?.toISOString() ?? null, uploadedAt: l.uploadedAt?.toISOString() ?? null, scheduleFixed: l.scheduleFixed })) }] };
  try {
    const dir = path.join(process.env.PINS_STORAGE_DIR || "storage", "pins");
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, `requeue-lost-auto-${backup.at.replace(/[:.]/g, "-")}-${siteId.slice(0, 8)}.json`), JSON.stringify(backup));
    return true;
  } catch (e) {
    console.error("[uploader] автовозврат: копия старых дат не записана — очередь не трогаю", e);
    return false;
  }
}

/** Возвращает число пинов, поставленных обратно в очередь (0 — нечего или не подошло). dry — только посчитать. */
export async function autoRequeueSite(siteId: string, username: string, now = Date.now(), dry = false): Promise<{ lost: number; days: string[]; start: string; lastBefore: string; lastAfter: string } | null> {
  const tasks = await prisma.uplTask.findMany({ where: { pinSiteId: siteId, phase: "upload", status: "DONE", finishedAt: { gte: new Date(now - 4 * 24 * H) } }, select: { id: true, day: true, status: true, rows: true, finishedAt: true, result: true } });
  const byDay = new Map<string, typeof tasks>();
  for (const t of tasks) (byDay.get(t.day) ?? byDay.set(t.day, []).get(t.day)!).push(t);
  const shortDays = [...byDay].filter(([, ts]) => !ts.some((t) => (t.result as Res)?.requeuedAt) && factShort(dayFact(ts)));
  if (!shortDays.length) return null;
  const marked = shortDays.flatMap(([, ts]) => ts);
  // Пропавшие дня — по заданию с лучшим фактом (сверка идёт по всему аккаунту, повторная заливка дня уже учтена).
  // Пин, который после своего «короткого» дня снова ушёл в файл (ручной возврат, доливка), потерянным не считаем:
  // он стоит в расписании Pinterest и в открытом списке появится позже (23.12.2026: 11 сайтов вернулись в очередь второй раз).
  const later = await prisma.uplTask.findMany({ where: { pinSiteId: siteId, phase: "upload", status: "DONE", finishedAt: { gte: new Date(now - 4 * 24 * H) } }, select: { day: true, pinIds: true } });
  const lastDay = new Map<string, string>();
  for (const t of later) for (const id of Array.isArray(t.pinIds) ? (t.pinIds as unknown[]) : []) if (typeof id === "string" && (lastDay.get(id) ?? "") < t.day) lastDay.set(id, t.day);
  const cand = [...new Set(shortDays.flatMap(([d, ts]) => {
    const best = ts.map((t) => (t.result as Res)?.fact).filter((f): f is UplFact => !!f && f.final && f.found >= 0).sort((a, b) => b.found - a.found)[0];
    return (best?.missing ?? []).filter((id) => (lastDay.get(id) ?? d) <= d);
  }))];
  const mark = async () => { if (!dry) for (const t of marked) await prisma.uplTask.update({ where: { id: t.id }, data: { result: { ...((t.result as object) ?? {}), requeuedAt: new Date(now).toISOString() } as Prisma.InputJsonValue } }); };
  const since = Math.min(...marked.map((t) => t.finishedAt?.getTime() ?? now)) - 2 * H;
  const pub = await fetchCreatedPins(username, since);
  if (!pub) return null; // Pinterest не отдал список — попробуем в следующий тик
  const pubTitles = new Set(pub.map((p) => p.t));
  const items = await prisma.pinRunItem.findMany({ where: { id: { in: cand } }, select: { id: true, title: true, status: true, moderation: true, scheduledAt: true, uploadedAt: true, scheduleFixed: true, wpMediaUrl: true } });
  // uploadedAt пуст — пин уже возвращён в очередь раньше (доливка, ручной скрипт).
  const lost = await liveImages(items.filter((i) => i.status === "READY" && i.moderation === "APPROVED" && i.wpMediaUrl && i.uploadedAt && !pubTitles.has(normTitle(i.title))).sort((a, b) => (a.scheduledAt?.getTime() ?? 0) - (b.scheduledAt?.getTime() ?? 0)));
  const days = shortDays.map(([d]) => d).sort();
  const start = addDays(todayKey(new Date(now), TZ), 1);
  if (lost.length < MIN_LOST) { await mark(); return { lost: 0, days, start, lastBefore: "", lastAfter: "" }; }
  const { future, taken } = await futureQueue(siteId, start);
  const plan = placeFront(lost, future, start, taken);
  if (dry) return { lost: lost.length, days, start, lastBefore: plan.lastBefore, lastAfter: plan.lastAfter };
  if (!backupDates(siteId, start, plan, lost, now)) return null;
  await mark();
  await writeFront(siteId, plan);
  void logEventByPinSite(siteId, { kind: "export_verified", refId: `${siteId}|${days[days.length - 1]}`, summary: `↻ Pinterest не создал ${lost.length} пинов за ${days.join(", ")} — они возвращены в начало очереди с ${start}, остальные сдвинуты на столько же мест, норма дней прежняя`, payload: { requeued: lost.length, days, start, lastBefore: plan.lastBefore, lastAfter: plan.lastAfter } });
  return { lost: lost.length, days, start, lastBefore: plan.lastBefore, lastAfter: plan.lastAfter };
}

/** За сколько прошедших дней ищем пины, которые так и не ушли в Pinterest. */
const STRANDED_DAYS = 4;
/** Повторная попытка по сайту (Pinterest не отдал список, осталось меньше MIN_LOST) — не чаще раза в час. */
const strandedTried = new Map<string, number>();

/**
 * Застрявшие пины (владелец 01.01.2027): день прошёл, а пины не залиты. Так бывает, когда файл вообще не ушёл (Dolphin не оплачен,
 * прокси) или перед перезаливкой с пинов сняли «залит», а перезаливка сорвалась. autoRequeueSite их не видит: он берёт только
 * пины с отметкой «залит» — 30–31.12.2026 так осталось 600 пинов на 6 сайтах.
 * Берём сайты в работе, у которых заливка идёт через портал; принятый Pinterest файл этого дня должен отлежаться сутки, и пин
 * не должен быть в списке аккаунта (дубли). День, за который файл незадолго до даты скачивал человек, не трогаем — могли залить руками.
 */
export async function strandedTick(opts: { limit?: number; now?: number; dry?: boolean; force?: boolean } = {}): Promise<Array<{ site: string; lost: number; days: string[]; start: string; lastBefore: string; lastAfter: string }>> {
  const { limit = 3, now = Date.now(), dry = false, force = false } = opts;
  const today = todayKey(new Date(now), TZ);
  const from = addDays(today, -STRANDED_DAYS);
  const rows = await prisma.pinRunItem.findMany({
    where: { status: "READY", moderation: "APPROVED", uploadedAt: null, title: { not: "" }, scheduledAt: { gte: startOfDay(from, TZ), lt: startOfDay(today, TZ) } },
    select: { id: true, siteId: true, title: true, scheduledAt: true, uploadedAt: true, scheduleFixed: true, wpMediaUrl: true },
    orderBy: { scheduledAt: "asc" },
  });
  const bySite = new Map<string, typeof rows>();
  for (const r of rows) if (r.siteId) (bySite.get(r.siteId) ?? bySite.set(r.siteId, []).get(r.siteId)!).push(r);
  const ids = [...bySite].filter(([, ps]) => ps.length >= MIN_LOST).map(([id]) => id);
  if (!ids.length) return [];
  const [sites, accs, tasks, manual] = await Promise.all([
    prisma.pinSite.findMany({ where: { id: { in: ids }, isActive: true }, select: { id: true, name: true } }),
    prisma.uplAccount.findMany({ where: { pinSiteId: { in: ids }, status: "ok", profileId: { not: null } }, select: { pinSiteId: true, pinUsername: true } }),
    prisma.uplTask.findMany({ where: { pinSiteId: { in: ids }, phase: "upload", createdAt: { gte: new Date(now - 14 * 24 * H) } }, select: { pinSiteId: true, day: true, status: true, finishedAt: true } }),
    prisma.pinExportLog.findMany({ where: { siteId: { in: ids }, day: { gte: from, lt: today }, userId: { not: null } }, select: { siteId: true, day: true, createdAt: true } }),
  ]);
  // Выгрузка пачкой на месяцы вперёд (26.10.2026, zentrosy.com) ручной заливкой дня не считается — только скачанное рядом с датой.
  const byHand = new Set(manual.filter((m) => m.createdAt.getTime() >= startOfDay(m.day, TZ).getTime() - 3 * 24 * H).map((m) => `${m.siteId}|${m.day}`));
  const out: Awaited<ReturnType<typeof strandedTick>> = [];
  let tried = 0;
  for (const site of sites) {
    if (tried >= limit) break;
    const user = accs.find((a) => a.pinSiteId === site.id)?.pinUsername;
    const mine = tasks.filter((t) => t.pinSiteId === site.id);
    if (!user || !mine.length || (!force && now - (strandedTried.get(site.id) ?? 0) < H)) continue;
    const busy = (day: string) => byHand.has(`${site.id}|${day}`) || mine.some((t) => t.day === day && (t.status === "QUEUED" || t.status === "LEASED" || (t.status === "DONE" && now - (t.finishedAt?.getTime() ?? now) < 24 * H)));
    const cand = bySite.get(site.id)!.filter((p) => !busy(dayKey(p.scheduledAt!, TZ)));
    if (cand.length < MIN_LOST) continue;
    tried++;
    strandedTried.set(site.id, now);
    const pub = await fetchCreatedPins(user, startOfDay(dayKey(cand[0].scheduledAt!, TZ), TZ).getTime() - 2 * H);
    if (!pub) continue;
    const pubTitles = new Set(pub.map((p) => p.t));
    const lost = await liveImages(cand.filter((p) => !pubTitles.has(normTitle(p.title))));
    if (lost.length < MIN_LOST) continue;
    const days = [...new Set(lost.map((p) => dayKey(p.scheduledAt!, TZ)))].sort();
    const start = addDays(today, 1);
    const { future, taken } = await futureQueue(site.id, start);
    const plan = placeFront(lost, future, start, taken);
    const res = { site: site.name, lost: lost.length, days, start, lastBefore: plan.lastBefore, lastAfter: plan.lastAfter };
    if (!dry) {
      if (!backupDates(site.id, start, plan, lost, now)) continue;
      await writeFront(site.id, plan);
      void logEventByPinSite(site.id, { kind: "export_verified", refId: `${site.id}|${days[days.length - 1]}`, summary: `↻ ${lost.length} пинов за ${days.join(", ")} не ушли в Pinterest — они возвращены в начало очереди с ${start}, остальные сдвинуты на столько же мест, норма дней прежняя`, payload: { requeued: lost.length, stranded: true, days, start, lastBefore: plan.lastBefore, lastAfter: plan.lastAfter } });
    }
    out.push(res);
  }
  return out;
}
