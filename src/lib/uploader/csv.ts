/**
 * CSV для агента: тот же файл дня, что скачивает человек в «Выгрузке» (dayItems + buildDayFiles),
 * но без события «выгрузка скачана» — событие заливки придёт, когда агент закончит.
 */
import { prisma } from "@/lib/db";
import { buildDayFiles } from "@/lib/pins/export/day";
import { dayItemsChecked, itemsByIds, type DupeReport } from "@/lib/pins/export/service";
import { TZ } from "@/lib/pins/runs/stats";
import { todayKey } from "@/lib/pins/schedule/math";

/** count 0 при dupes — на день есть пины, но все они дубли (уже залиты): файла нет, заливать нечего. */
export type DayPreview = { fileName: string; count: number; issues: number; dupes: DupeReport };

const hasDupes = (d: DupeReport) => d.uploaded > 0 || d.sameImage > 0 || (d.own ?? 0) > 0;

/** Сколько пинов попадёт в файл сайта на день и как он будет называться (без записи в базу). */
export async function previewDay(siteId: string, siteName: string, day: string, now = new Date()): Promise<DayPreview | null> {
  const { items, dupes } = await dayItemsChecked(siteId, day);
  if (!items.length) return hasDupes(dupes) ? { fileName: "", count: 0, issues: 0, dupes } : null;
  const f = buildDayFiles({ items, day, siteName, tz: TZ, now, isToday: day === todayKey(now, TZ) });
  if (!f.count) return hasDupes(dupes) ? { fileName: "", count: 0, issues: 0, dupes } : null;
  return { fileName: f.fileName, count: f.count, issues: f.issues.length, dupes };
}

/**
 * CSV из пинов уже залитого файла (UplTask.pinIds) — когда Pinterest ответил «Upload successful», но пины не создал:
 * обычный файл дня пуст (пины помечены залитыми). Время сегодняшних пинов пересчитывается до конца дня, в базу не пишется.
 */
export async function buildPinsCsv(siteId: string, day: string, ids: string[]): Promise<{ fileName: string; csv: string; count: number } | null> {
  const site = await prisma.pinSite.findUnique({ where: { id: siteId }, select: { name: true } });
  const items = await itemsByIds(ids);
  if (!site || !items.length) return null;
  const now = new Date();
  const f = buildDayFiles({ items, day, siteName: site.name, tz: TZ, now, isToday: day === todayKey(now, TZ) });
  return f.count ? { fileName: `REUPLOAD_${f.fileName}`, csv: "﻿" + f.csv, count: f.count } : null;
}

/** Готовый CSV для задания: сегодняшние пропущенные слоты пересчитываются и сохраняются, как при ручной выгрузке; пишется PinExportLog без пользователя. */
export async function buildTaskCsv(siteId: string, day: string): Promise<{ fileName: string; csv: string; count: number; pinIds: string[] } | null> {
  const site = await prisma.pinSite.findUnique({ where: { id: siteId }, select: { id: true, name: true, teamId: true } });
  if (!site) return null;
  const { items } = await dayItemsChecked(siteId, day);
  if (!items.length) return null;
  const now = new Date();
  const f = buildDayFiles({ items, day, siteName: site.name, tz: TZ, now, isToday: day === todayKey(now, TZ) });
  if (!f.count) return null;
  for (const [id, at] of f.retimedAt) await prisma.pinRunItem.update({ where: { id }, data: { scheduledAt: at, scheduleFixed: true } });
  await prisma.pinExportLog.create({ data: { teamId: site.teamId, siteId, day, fileName: f.fileName, rows: f.count, userId: null } });
  return { fileName: f.fileName, csv: "﻿" + f.csv, count: f.count, pinIds: f.rows.map((r) => r.id) };
}

/**
 * CSV части файла дня (разбор отказа Pinterest, см. reject.ts): только пины из списка, которые всё ещё одобрены и не залиты.
 * Имя с меткой части — чтобы в Pinterest и в логах не путать с целым файлом.
 */
export async function buildPartCsv(siteId: string, day: string, ids: string[], tag: string): Promise<{ fileName: string; csv: string; count: number; pinIds: string[] } | null> {
  const site = await prisma.pinSite.findUnique({ where: { id: siteId }, select: { name: true } });
  if (!site || !ids.length) return null;
  const live = await prisma.pinRunItem.findMany({ where: { id: { in: ids }, siteId, status: "READY", moderation: "APPROVED", uploadedAt: null }, select: { id: true } });
  const items = await itemsByIds(live.map((r) => r.id));
  if (!items.length) return null;
  const now = new Date();
  const f = buildDayFiles({ items, day, siteName: site.name, tz: TZ, now, isToday: day === todayKey(now, TZ) });
  if (!f.count) return null;
  for (const [id, at] of f.retimedAt) await prisma.pinRunItem.update({ where: { id }, data: { scheduledAt: at, scheduleFixed: true } });
  return { fileName: f.fileName.replace(/\.csv$/i, `_${tag}.csv`), csv: "﻿" + f.csv, count: f.count, pinIds: f.rows.map((r) => r.id) };
}
