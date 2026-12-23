/**
 * Автовозврат невышедших пинов в очередь (владелец 22.12.2026: «если есть несовпадение — дорабатывать пины самому»).
 *
 * Когда итоговая сверка дня (lib/uploader/fact.ts, через сутки после заливки) показала потерю больше 10%:
 * невышедшие пины сайта встают В НАЧАЛО очереди с завтрашнего дня (сегодняшний файл уже мог уйти), будущие незалитые
 * пины сдвигаются на D дней (D = пропавших / пинов в день). Перед этим повторная проверка по списку пинов аккаунта —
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

/** Возвращает число пинов, поставленных обратно в очередь (0 — нечего или не подошло). dry — только посчитать. */
export async function autoRequeueSite(siteId: string, username: string, now = Date.now(), dry = false): Promise<{ lost: number; days: string[]; shift: number; start: string } | null> {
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
  if (lost.length < MIN_LOST) { await mark(); return { lost: 0, days, shift: 0, start }; }
  const future = await prisma.pinRunItem.findMany({ where: { siteId, status: "READY", moderation: "APPROVED", uploadedAt: null, scheduledAt: { gte: startOfDay(start, TZ) } }, select: { id: true, scheduledAt: true } });
  const perDayMap = new Map<string, number>();
  for (const f of future) { const k = dayKey(f.scheduledAt!, TZ); perDayMap.set(k, (perDayMap.get(k) ?? 0) + 1); }
  const perDay = Math.min(100, Math.max(1, ...[...perDayMap.values()].slice(0, 14)));
  const D = Math.ceil(lost.length / (perDayMap.size ? perDay : 100));
  const per = perDayMap.size ? perDay : 100;
  if (dry) return { lost: lost.length, days, shift: D, start };
  const backup = { at: new Date(now).toISOString(), start, sites: [{ siteId, shiftDays: D, futureIds: future.map((f) => f.id), lost: lost.map((l) => ({ id: l.id, scheduledAt: l.scheduledAt?.toISOString() ?? null, uploadedAt: l.uploadedAt?.toISOString() ?? null, scheduleFixed: l.scheduleFixed })) }] };
  try {
    const dir = path.join(process.env.PINS_STORAGE_DIR || "storage", "pins");
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, `requeue-lost-auto-${backup.at.replace(/[:.]/g, "-")}-${siteId.slice(0, 8)}.json`), JSON.stringify(backup));
  } catch (e) {
    console.error("[uploader] автовозврат: копия старых дат не записана — очередь не трогаю", e);
    return null;
  }
  await mark();
  const ids = future.map((f) => f.id);
  for (let i = 0; i < ids.length; i += 1000) {
    const part = ids.slice(i, i + 1000);
    await prisma.$executeRawUnsafe(`UPDATE PinRunItem SET scheduledAt = DATE_ADD(scheduledAt, INTERVAL ${D} DAY) WHERE id IN (${part.map(() => "?").join(",")})`, ...part);
  }
  for (let d = 0; d < D; d++) {
    const chunk = lost.slice(d * per, (d + 1) * per);
    const day = addDays(start, d);
    const mins = spreadEven(chunk.length, DAY_START_MIN, DAY_LAST_MIN);
    for (let j = 0; j < chunk.length; j++) await prisma.pinRunItem.update({ where: { id: chunk[j].id }, data: { scheduledAt: zonedToUtc(day, mins[j], TZ), uploadedAt: null, scheduleFixed: true } });
  }
  void logEventByPinSite(siteId, { kind: "export_verified", refId: `${siteId}|${days[days.length - 1]}`, summary: `↻ Pinterest не создал ${lost.length} пинов за ${days.join(", ")} — они возвращены в начало очереди с ${start}, остальная очередь сдвинута на ${D} дн.`, payload: { requeued: lost.length, days, shiftDays: D, start } });
  return { lost: lost.length, days, shift: D, start };
}
