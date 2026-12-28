/**
 * Запуски заливки: создание пачки заданий по сайтам, остановка, повтор, переход в фазу проверки,
 * расписание и сторож (крон воркера — uploaderTick).
 */
import { Prisma, type UplRun, type UplTask } from "@prisma/client";
import { prisma } from "@/lib/db";
import type { CurrentUser } from "@/lib/auth";
import { logEventByPinSite } from "@/lib/projects/events";
import { TZ } from "@/lib/pins/runs/stats";
import { todayKey } from "@/lib/pins/schedule/math";
import { unmarkDayUploaded } from "@/lib/pins/export/uploaded";
import { previewDay } from "./csv";
import { userAsCurrent, visiblePinSites } from "./sites";
import { setSiteIds } from "./sets";
import { agentTeamId } from "./teams";
import { statsRunsTick } from "./stats";
import { ERROR_LABELS, LEASE_SEC, MAX_ATTEMPTS, OFFLINE_SEC, parseAgentSettings, parseSchedule, type ErrorKind, type TaskResult, type VerifyResult } from "./types";
import { HOLD_TEST, REUPLOAD_AT_MIN, isDue, verifyStep, type VerifyStep } from "./verifyPlan";

export type CreateRunInput = { agentId: string; day: string; siteIds: string[]; parallel?: number; source?: "manual" | "schedule" | "retry"; force?: boolean; userId?: string | null };
export type CreateRunResult = { runId: string | null; queued: number; skipped: Array<{ siteName: string; reason: string }> };

/** Настройки инструмента (одна строка). */
export async function uplSettings() {
  return prisma.uplSettings.upsert({ where: { id: "main" }, update: {}, create: { id: "main" } });
}

/**
 * Запуск: по заданию на каждый сайт с файлом на день. Сайт пропускается (и остаётся в списке как «пропущен»), если
 * профиль не сопоставлен, аккаунт не в работе, файл пуст или день уже отмечен залитым (без force).
 */
export async function createRun(me: CurrentUser, input: CreateRunInput): Promise<CreateRunResult> {
  const agent = await prisma.uplAgent.findUnique({ where: { id: input.agentId } });
  if (!agent || agent.revokedAt) throw new Error("Агент не найден");
  if (me.role !== "ADMIN" && agent.userId !== me.id) throw new Error("Это не ваш агент");
  const sites = (await visiblePinSites(me)).filter((s) => input.siteIds.includes(s.id));
  if (!sites.length) throw new Error("Не выбран ни один сайт");
  const now = new Date();
  const [accounts, uploads] = await Promise.all([
    prisma.uplAccount.findMany({ where: { pinSiteId: { in: sites.map((s) => s.id) } } }),
    prisma.prjUpload.findMany({ where: { pinSiteId: { in: sites.map((s) => s.id) }, day: input.day }, select: { pinSiteId: true } }),
  ]);
  const accBy = new Map(accounts.map((a) => [a.pinSiteId, a]));
  const uploaded = new Set(uploads.map((u) => u.pinSiteId));
  // Профиль из аккаунта Dolphin другой команды агент не откроет (у него токен своей команды) — такой сайт пропускаем.
  const agentTeam = await agentTeamId(agent);
  const profileTeam = new Map((await prisma.uplProfile.findMany({ where: { id: { in: accounts.map((a) => a.profileId).filter((x): x is string => !!x) } }, select: { id: true, teamId: true } })).map((p) => [p.id, p.teamId]));
  const skipped: CreateRunResult["skipped"] = [];
  const tasks: Prisma.UplTaskCreateManyRunInput[] = [];
  let order = 0;
  for (const s of sites) {
    const acc = accBy.get(s.id);
    const skip = (reason: string, errorKind: ErrorKind | null = null) => {
      skipped.push({ siteName: s.name, reason });
      tasks.push({ pinSiteId: s.id, profileId: acc?.profileId ?? "", day: input.day, phase: "upload", steps: [{ kind: "upload_csv" }], status: "SKIPPED", order: order++, error: reason.slice(0, 255), errorKind, finishedAt: now });
    };
    // Сначала файл: сайт без пинов на день — не ошибка (15.12.2026: два сайта без пинов висели как «не залито с ошибкой»).
    const preview = await previewDay(s.id, s.name, input.day, now);
    if (!preview) { skip(ERROR_LABELS.no_file, "no_file"); continue; }
    if (!acc?.profileId) { skip("профиль Dolphin не сопоставлен", "profile_not_found"); continue; }
    // Расписание агента: сайты чужой команды (их Dolphin этот агент не откроет) в запуск не пишем вовсе — их заливает агент той команды.
    if (input.source === "schedule" && agentTeam && profileTeam.get(acc.profileId) !== agentTeam) continue;
    if (agentTeam && profileTeam.get(acc.profileId) !== agentTeam) { skip("профиль из Dolphin другой команды — запускайте агентом этой команды", "profile_not_found"); continue; }
    if (acc.status === "needs_login") { skip(ERROR_LABELS.not_logged_in, "not_logged_in"); continue; }
    if (acc.status === "off" || acc.status === "banned") { skip(`аккаунт: ${acc.status === "off" ? "выключен" : "заблокирован"}`); continue; }
    if ((acc.status === "paused" || acc.status === "limited") && acc.pausedUntil && acc.pausedUntil > now) { skip(`аккаунт на паузе до ${acc.pausedUntil.toLocaleString("ru-RU", { timeZone: "Europe/Kyiv", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}`, "rate_limited"); continue; }
    if (!input.force && uploaded.has(s.id)) { skip("уже отмечено залитым за этот день"); continue; }
    const open = await prisma.uplTask.findFirst({ where: { pinSiteId: s.id, day: input.day, phase: "upload", status: { in: ["QUEUED", "LEASED"] } }, select: { id: true } });
    if (open) { skip("уже в очереди другого запуска"); continue; }
    if (!preview.count) { skip("все пины дня уже залиты — дубли не заливаем", "no_file"); continue; }
    tasks.push({ pinSiteId: s.id, profileId: acc.profileId, day: input.day, phase: "upload", steps: [{ kind: "upload_csv" }], status: "QUEUED", order: order++, fileName: preview.fileName, rows: preview.count });
  }
  const queued = tasks.filter((t) => t.status === "QUEUED").length;
  if (!queued) return { runId: null, queued: 0, skipped };
  const parallel = Math.max(1, Math.min(5, input.parallel ?? parseAgentSettings(agent.settings).parallel));
  const run = await prisma.uplRun.create({
    data: { agentId: agent.id, userId: input.userId === undefined ? me.id : input.userId, source: input.source ?? "manual", day: input.day, parallel, total: queued, skipped: skipped.length, tasks: { createMany: { data: tasks } } },
    select: { id: true },
  });
  return { runId: run.id, queued, skipped };
}

/** Остановить: ждущие задания — «пропущено», занятые агент сам завершит сбоем «остановлено». */
export async function stopRun(runId: string): Promise<void> {
  const run = await prisma.uplRun.findUnique({ where: { id: runId }, select: { status: true } });
  if (!run || !["QUEUED", "RUNNING", "VERIFY_WAIT", "VERIFYING"].includes(run.status)) return;
  await prisma.uplTask.updateMany({ where: { runId, status: "QUEUED" }, data: { status: "SKIPPED", errorKind: "stopped", error: "остановлено", finishedAt: new Date() } });
  await prisma.uplRun.update({ where: { id: runId }, data: { stopRequested: true } });
  await settleRun(runId);
}

/** Повторить неудачные и пропущенные из-за временных причин задания запуска (новая попытка в том же запуске). */
export async function retryFailed(runId: string): Promise<number> {
  const run = await prisma.uplRun.findUnique({ where: { id: runId } });
  if (!run) return 0;
  // Защита от дубля (2026-10-24): сайт, у которого за этот день уже стоит «залито» (другим запуском или руками), второй раз не заливаем.
  const uploaded = new Set((await prisma.prjUpload.findMany({ where: { day: run.day }, select: { pinSiteId: true } })).map((u) => u.pinSiteId));
  const r = await prisma.uplTask.updateMany({
    where: { runId, phase: "upload", status: { in: ["FAILED", "SKIPPED"] }, profileId: { not: "" }, errorKind: { notIn: ["no_file"] }, pinSiteId: { notIn: [...uploaded] } },
    data: { status: "QUEUED", attempts: 0, leaseUntil: null, error: null, errorKind: null, step: null, finishedAt: null },
  });
  if (r.count) await prisma.uplRun.update({ where: { id: runId }, data: { status: "QUEUED", phase: "upload", stopRequested: false, finishedAt: null, error: null, total: { increment: 0 } } });
  return r.count;
}

/** Счётчики запуска из заданий фазы upload. */
async function counters(runId: string, phase = "upload") {
  const g = await prisma.uplTask.groupBy({ by: ["status"], where: { runId, phase }, _count: { _all: true } });
  const n = (s: string) => g.find((x) => x.status === s)?._count._all ?? 0;
  return { done: n("DONE"), failed: n("FAILED"), skipped: n("SKIPPED"), open: n("QUEUED") + n("LEASED"), total: g.reduce((a, x) => a + x._count._all, 0) - n("SKIPPED") };
}

/**
 * После закрытия любого задания: пересчёт счётчиков и переходы фаз.
 * upload: все закрыты → есть успешные → ждём срока проверок (advanceVerify), иначе FAILED/STOPPED/DONE.
 * verify: все закрыты → advanceVerify: проверки через 2 и 3,5 ч после заливки каждого сайта, через 4 ч — перезаливка.
 */
export async function settleRun(runId: string): Promise<void> {
  const run = await prisma.uplRun.findUnique({ where: { id: runId } });
  if (!run) return;
  if (run.phase === "stats") {
    // Запуск «только аналитика»: одна фаза, проверки нет.
    const s = await counters(runId, "stats");
    const live = s.open > 0 && !run.stopRequested;
    await prisma.uplRun.update({ where: { id: runId }, data: { done: s.done, failed: s.failed, skipped: s.skipped, total: s.total, ...(live ? { status: "RUNNING" } : s.open > 0 ? {} : { status: run.stopRequested ? "STOPPED" : s.failed && !s.done ? "FAILED" : "DONE", finishedAt: new Date() }) } });
    return;
  }
  const c = await counters(runId);
  const base = { done: c.done, failed: c.failed, skipped: c.skipped, total: c.total };
  if (run.phase === "upload") {
    if (c.open > 0) {
      await prisma.uplRun.update({ where: { id: runId }, data: { ...base, status: run.stopRequested ? run.status : "RUNNING" } });
      return;
    }
    if (run.stopRequested) { await prisma.uplRun.update({ where: { id: runId }, data: { ...base, status: "STOPPED", finishedAt: new Date() } }); return; }
    if (c.done === 0) { await prisma.uplRun.update({ where: { id: runId }, data: { ...base, status: c.failed ? "FAILED" : "DONE", finishedAt: new Date(), error: c.failed ? "ни один файл не загружен" : null } }); return; }
    await prisma.uplRun.update({ where: { id: runId }, data: base });
    await advanceVerify(run);
    return;
  }
  // verify
  const open = await prisma.uplTask.count({ where: { runId, phase: "verify", status: { in: ["QUEUED", "LEASED"] } } });
  if (open > 0) { await prisma.uplRun.update({ where: { id: runId }, data: { ...base, status: run.stopRequested ? run.status : "VERIFYING" } }); return; }
  if (run.stopRequested) { await prisma.uplRun.update({ where: { id: runId }, data: { ...base, status: "STOPPED", finishedAt: new Date() } }); return; }
  await prisma.uplRun.update({ where: { id: runId }, data: base });
  await advanceVerify(run);
}

const pinIdsOf = (t: Pick<UplTask, "pinIds">) => (Array.isArray(t.pinIds) ? (t.pinIds as unknown[]).filter((x): x is string => typeof x === "string") : []);

/** Пинов в расписании нет, проверка не удалась или создано меньше 90% файла. */
function unsettled(t: Pick<UplTask, "pinIds" | "result">): boolean {
  const v = (t.result as TaskResult | null)?.verify;
  if (!v || v.processing) return true;
  const rows = pinIdsOf(t).length;
  return v.scheduled != null && rows >= 10 && v.scheduled < rows * 0.9;
}

/**
 * Следующий шаг запуска после заливки: решить по сайтам, чьи 4 ч вышли (judge) → поставить проверки, чей срок подошёл →
 * уснуть до ближайшего срока → закрыть запуск. Вызывается после закрытия заданий (settleRun) и по будильнику (uploaderTick).
 */
async function advanceVerify(run: UplRun, now = Date.now()): Promise<void> {
  // Два задания могут закрыться одновременно — дальше идёт один вызов. Упадём посередине — будильник через 10 минут повторит.
  const claim = await prisma.uplRun.updateMany({ where: { id: run.id, stopRequested: false, verifyAt: run.verifyAt, status: { in: ["QUEUED", "RUNNING", "VERIFY_WAIT", "VERIFYING"] } }, data: { status: "VERIFY_WAIT", verifyAt: new Date(now + 10 * 60_000) } });
  if (!claim.count) return;
  const [uploads, visits] = await Promise.all([
    prisma.uplTask.findMany({ where: { runId: run.id, phase: "upload", status: "DONE" }, orderBy: { order: "asc" } }),
    prisma.uplTask.findMany({ where: { runId: run.id, phase: "verify", finishedAt: { not: null } }, select: { pinSiteId: true, finishedAt: true } }),
  ]);
  const sites = [...new Set(uploads.map((t) => t.pinSiteId))];
  const stepOf = (site: string): VerifyStep => {
    const mine = uploads.filter((t) => t.pinSiteId === site);
    return verifyStep({
      uploadedAt: Math.max(...mine.map((t) => (t.finishedAt ?? t.updatedAt).getTime())),
      checks: visits.filter((v) => v.pinSiteId === site).map((v) => v.finishedAt!.getTime()),
      ok: !mine.some(unsettled),
      judged: mine.every((t) => !!(t.result as TaskResult | null)?.judgedAt),
    });
  };
  const steps = new Map(sites.map((s) => [s, stepOf(s)]));
  const ripe = sites.filter((s) => { const x = steps.get(s)!; return x?.kind === "judge" && isDue(x, now); });
  if (ripe.length) {
    await judge(run, uploads.filter((t) => ripe.includes(t.pinSiteId)));
    for (const s of ripe) steps.set(s, null);
  }
  const due = sites.filter((s) => { const x = steps.get(s)!; return x?.kind === "check" && isDue(x, now); });
  if (due.length) {
    // Одна проверка на сайт: при заливке по частям (reject.ts) у сайта в запуске несколько файлов.
    const todo = due.map((s) => uploads.find((t) => t.pinSiteId === s)!);
    await prisma.$transaction([
      prisma.uplTask.createMany({ data: todo.map((t, i) => ({ runId: run.id, pinSiteId: t.pinSiteId, profileId: t.profileId, day: t.day, phase: "verify", steps: [{ kind: "check_history" }], status: "QUEUED", order: 1000 * (run.verifyAttempts + 1) + i, fileName: t.fileName, rows: t.rows })) }),
      prisma.uplRun.update({ where: { id: run.id }, data: { status: "VERIFYING", phase: "verify", verifyAt: null, verifyAttempts: { increment: 1 } } }),
    ]);
    return;
  }
  const wake = Math.min(...[...steps.values()].flatMap((x) => (x ? [x.at] : [])));
  if (Number.isFinite(wake)) { await prisma.uplRun.update({ where: { id: run.id }, data: { status: "VERIFY_WAIT", phase: "verify", verifyAt: new Date(Math.max(wake, now + 60_000)) } }); return; }
  await prisma.uplRun.update({ where: { id: run.id }, data: { status: "DONE", phase: "verify", verifyAt: null, finishedAt: new Date() } });
}

/** 4 ч после заливки прошли: пинов нет — файл заново (раз в день), файл оборван — доливаем хвост, уже перезаливали — только отметка. */
async function judge(run: UplRun, uploads: UplTask[]): Promise<void> {
  const hours = REUPLOAD_AT_MIN / 60;
  const pendingTasks = uploads.filter((t) => { const v = (t.result as TaskResult | null)?.verify; return !v || v.processing; });
  // Решение по файлу — один раз, что бы дальше ни показали проверки.
  const judgedAt = new Date().toISOString();
  for (const t of uploads) {
    t.result = { ...((t.result as TaskResult | null) ?? {}), judgedAt } as Prisma.JsonObject;
    await prisma.uplTask.update({ where: { id: t.id }, data: { result: t.result as Prisma.InputJsonValue } });
  }
  const retrySites: string[] = [];
  const today = todayKey(new Date(), TZ);
  const held = await holdSites(run, pendingTasks);
  for (const t of pendingTasks) {
    const prev = (t.result as TaskResult | null) ?? {};
    // Один раз за день на сайт и только за сегодня; после перезаливки пинов снова нет — третий раз не заливаем (дубли):
    // невышедшие пины через сутки сами вернутся в очередь (requeue.ts).
    const uploadsOfDay = await prisma.uplTask.count({ where: { pinSiteId: t.pinSiteId, day: t.day, phase: "upload", status: "DONE" } });
    const hold = held.has(t.pinSiteId);
    const retry = !hold && t.day === today && uploadsOfDay < MAX_UPLOADS_PER_DAY;
    const v: VerifyResult = { ...(prev.verify ?? { published: null, failed: null, processing: true }), missing: true, reupload: retry };
    await prisma.uplTask.update({ where: { id: t.id }, data: { result: { ...prev, verify: v, ...(hold ? { holdTest: true } : {}) } as Prisma.InputJsonValue } });
    if (retry) {
      // Снимаем «залито» с пинов этого файла и отметку дня — иначе защита от дублей не даст залить их снова.
      const ids = Array.isArray(t.pinIds) ? (t.pinIds as unknown[]).filter((x): x is string => typeof x === "string") : [];
      if (ids.length) await prisma.pinRunItem.updateMany({ where: { id: { in: ids } }, data: { uploadedAt: null } });
      else await unmarkDayUploaded(t.pinSiteId, t.day);
      await prisma.prjUpload.deleteMany({ where: { pinSiteId: t.pinSiteId, day: t.day } });
      retrySites.push(t.pinSiteId);
      void logEventByPinSite(t.pinSiteId, { kind: "export_verified", refId: `${t.pinSiteId}|${t.day}`, summary: `↻ Через ${hours} ч после заливки за ${t.day} пинов в расписании Pinterest нет — файл заливается заново автоматически`, payload: { scheduled: v.scheduled ?? null, screenshot: v.screenshot ?? null, missing: true, reupload: true } });
    } else {
      await prisma.prjUpload.updateMany({ where: { pinSiteId: t.pinSiteId, day: t.day }, data: { note: `⏳ через ${hours} ч после заливки пинов в расписании нет${uploadsOfDay > 1 ? " (и после перезаливки)" : ""} — ждём Pinterest, невышедшие вернутся в очередь${v.screenshot ? ` · ${v.screenshot}` : ""}` } });
      void logEventByPinSite(t.pinSiteId, { kind: "export_verified", refId: `${t.pinSiteId}|${t.day}`, summary: `⏳ Пинов нет: через ${hours} ч после заливки за ${t.day} в расписании Pinterest пусто${uploadsOfDay > 1 ? " и после автоперезаливки" : ""} — ${hold ? "тест: второй раз сегодня не заливаем" : "больше не заливаем"}, невышедшие пины через сутки вернутся в очередь`, payload: { scheduled: v.scheduled ?? null, screenshot: v.screenshot ?? null, missing: true } });
    }
  }
  // Обрыв файла (22.12.2026): Pinterest принял файл, создал первые N пинов по порядку и остановился (20–22.12 — 6 сайтов,
  // 1–47 из 100; через час в расписании столько же, сколько вышло за день). Недостающий хвост заливаем той же ночью.
  const perSite = new Map<string, number>();
  for (const t of uploads) perSite.set(t.pinSiteId, (perSite.get(t.pinSiteId) ?? 0) + 1);
  for (const t of uploads) {
    if (pendingTasks.includes(t) || perSite.get(t.pinSiteId) !== 1 || !t.finishedAt) continue;
    const prev = (t.result as TaskResult | null) ?? {};
    const v = prev.verify;
    const ids = Array.isArray(t.pinIds) ? (t.pinIds as unknown[]).filter((x): x is string => typeof x === "string") : [];
    if (!v || v.processing || v.missing || v.partial || v.scheduled == null || ids.length < 10) continue;
    const checked = v.checkedAt ? Date.parse(v.checkedAt) : 0;
    // Сразу после заливки Pinterest ещё создаёт пины (через 3 мин видели 50–86 из 100) — судим не раньше чем через полчаса.
    if (checked - t.finishedAt.getTime() < PARTIAL_MIN_AGE_MIN * 60_000) continue;
    // Пины, чьё время уже прошло, из расписания ушли в опубликованные — считаем их созданными (ошибка только в сторону «не дублировать»).
    const due = await prisma.pinRunItem.count({ where: { id: { in: ids }, scheduledAt: { lte: new Date(checked) } } });
    const created = v.scheduled + due;
    if (created >= ids.length * 0.9) continue;
    // Создаются по порядку файла, внутри начала бывает один пропуск — отступаем на PARTIAL_MARGIN строк, чтобы не задвоить.
    const tail = ids.slice(Math.min(ids.length, created + PARTIAL_MARGIN));
    const uploadsOfDay = await prisma.uplTask.count({ where: { pinSiteId: t.pinSiteId, day: t.day, phase: "upload", status: "DONE" } });
    const retry = t.day === today && uploadsOfDay < MAX_UPLOADS_PER_DAY && tail.length >= 5;
    await prisma.uplTask.update({ where: { id: t.id }, data: { result: { ...prev, verify: { ...v, partial: { scheduled: v.scheduled, rows: ids.length, tail: tail.length, reupload: retry } } } as Prisma.InputJsonValue } });
    if (retry) {
      await prisma.pinRunItem.updateMany({ where: { id: { in: tail } }, data: { uploadedAt: null } });
      retrySites.push(t.pinSiteId);
      void logEventByPinSite(t.pinSiteId, { kind: "export_verified", refId: `${t.pinSiteId}|${t.day}`, summary: `↻ Pinterest оборвал файл за ${t.day}: в расписании ${created} из ${ids.length} пинов — недостающие ${tail.length} доливаются автоматически`, payload: { scheduled: v.scheduled, screenshot: v.screenshot ?? null, partial: true, reupload: true } });
    } else {
      await prisma.prjUpload.updateMany({ where: { pinSiteId: t.pinSiteId, day: t.day }, data: { note: `⚠ Pinterest создал ${created} из ${ids.length} пинов${uploadsOfDay > 1 ? " (и после доливки)" : ""}${v.screenshot ? ` · ${v.screenshot}` : ""}` } });
      void logEventByPinSite(t.pinSiteId, { kind: "export_verified", refId: `${t.pinSiteId}|${t.day}`, summary: `⚠ Pinterest оборвал файл за ${t.day}: в расписании ${created} из ${ids.length} пинов${uploadsOfDay > 1 ? ", доливка уже была" : ""}`, payload: { scheduled: v.scheduled, screenshot: v.screenshot ?? null, partial: true } });
    }
  }
  if (retrySites.length) await autoReupload(run, [...new Set(retrySites)]);
}

/** Сайты теста «без перезаливки» среди этих заданий: свободные места до HOLD_TEST.max, только первая заливка дня. */
async function holdSites(run: UplRun, pending: UplTask[]): Promise<Set<string>> {
  const out = new Set<string>();
  if (run.day !== HOLD_TEST.day || run.source === "retry" || !pending.length) return out;
  const day = await prisma.uplTask.findMany({ where: { day: run.day, phase: "upload", status: "DONE" }, select: { pinSiteId: true, result: true } });
  const taken = new Set(day.filter((t) => (t.result as TaskResult | null)?.holdTest).map((t) => t.pinSiteId));
  const names = new Map((await prisma.pinSite.findMany({ where: { id: { in: pending.map((t) => t.pinSiteId) } }, select: { id: true, name: true } })).map((s) => [s.id, s.name]));
  for (const t of pending) {
    if (taken.size + out.size >= HOLD_TEST.max) break;
    if (!taken.has(t.pinSiteId) && !HOLD_TEST.exclude.includes(names.get(t.pinSiteId) ?? "")) out.add(t.pinSiteId);
  }
  return out;
}

/** Обрыв файла: судим не раньше чем через столько минут после заливки и отступаем столько строк от созданных. */
const PARTIAL_MIN_AGE_MIN = 30;
const PARTIAL_MARGIN = 2;

/** Сколько раз за день заливаем файл сайта: первая заливка + одна автоперезаливка, если пины не появились. */
const MAX_UPLOADS_PER_DAY = 2;

/** Перезаливка сайтов, где пины не появились: новый запуск тем же агентом (source "retry"). */
async function autoReupload(run: UplRun, siteIds: string[]): Promise<void> {
  try {
    const agent = await prisma.uplAgent.findUnique({ where: { id: run.agentId }, select: { userId: true } });
    const me = await userAsCurrent(run.userId ?? agent?.userId ?? "");
    if (!me) throw new Error("нет пользователя для запуска");
    const r = await createRun(me, { agentId: run.agentId, day: run.day, siteIds, force: true, source: "retry", userId: run.userId });
    if (r.skipped.length) console.warn("[uploader] автоперезаливка: пропущены", r.skipped);
  } catch (e) {
    console.error("[uploader] автоперезаливка не создана", e);
  }
}

/** Итог проверки словами: с 0.1.6 агент считает пины в «Scheduled Pins» на вкладке Created профиля. */
export function verifyText(v: VerifyResult): string {
  if (v.scheduled != null) return v.scheduled > 0 ? `в расписании ${v.scheduled} пинов` : "в расписании пинов нет (Pinterest ещё создаёт?)";
  if (v.processing) return "Pinterest ещё обрабатывает";
  return v.published == null ? "статус не прочитан" : `опубликовано ${v.published}${v.failed ? `, ошибок ${v.failed}` : ""}`;
}

/** Результат проверки — в исходное задание заливки, в отметку CRM и в ленту проекта. */
export async function applyVerify(task: UplTask, v: VerifyResult): Promise<void> {
  for (const upload of await prisma.uplTask.findMany({ where: { runId: task.runId, pinSiteId: task.pinSiteId, day: task.day, phase: "upload", status: "DONE" } })) {
    const prev = (upload.result as TaskResult | null) ?? {};
    await prisma.uplTask.update({ where: { id: upload.id }, data: { result: { ...prev, verify: { ...v, checkedAt: new Date().toISOString() } } as Prisma.InputJsonValue } });
  }
  const note = `проверка: ${verifyText(v)}${v.screenshot ? ` · ${v.screenshot}` : ""}`;
  await prisma.prjUpload.updateMany({ where: { pinSiteId: task.pinSiteId, day: task.day }, data: { note } });
  await prisma.uplAccount.updateMany({ where: { pinSiteId: task.pinSiteId }, data: { lastCheckAt: new Date() } });
  if (!v.processing) void logEventByPinSite(task.pinSiteId, { kind: "export_verified", refId: `${task.pinSiteId}|${task.day}`, summary: `Проверка в Pinterest за ${task.day}: ${verifyText(v)}`, payload: { published: v.published, failed: v.failed, scheduled: v.scheduled ?? null, screenshot: v.screenshot ?? null } });
}

/** Локальное время агента «HH:MM» и день «YYYY-MM-DD» в его поясе. */
function localNow(tz: string, now = new Date()): { time: string; day: string } {
  try {
    const parts = new Intl.DateTimeFormat("en-CA", { timeZone: tz, hour12: false, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).formatToParts(now);
    const g = (t: string) => parts.find((p) => p.type === t)?.value ?? "00";
    return { time: `${g("hour") === "24" ? "00" : g("hour")}:${g("minute")}`, day: `${g("year")}-${g("month")}-${g("day")}` };
  } catch {
    return localNow("Europe/Kyiv", now);
  }
}

/**
 * Сторож и расписание (крон воркера, раз в минуту): агенты офлайн, просроченные аренды — в очередь,
 * VERIFY_WAIT → следующий шаг проверки, расписание агентов → запуск на сегодня.
 */
export async function uploaderTick(now = new Date()): Promise<{ stale: number; verify: number; scheduled: number }> {
  await prisma.uplAgent.updateMany({ where: { status: { not: "offline" }, OR: [{ lastSeenAt: null }, { lastSeenAt: { lt: new Date(now.getTime() - OFFLINE_SEC * 1000) } }] }, data: { status: "offline", state: "не на связи" } });

  // Просроченная аренда: агент пропал посреди задания — ещё попытка, после MAX_ATTEMPTS — ошибка.
  const stale = await prisma.uplTask.findMany({ where: { status: "LEASED", leaseUntil: { lt: now } }, select: { id: true, runId: true, attempts: true } });
  for (const t of stale) {
    const failed = t.attempts >= MAX_ATTEMPTS;
    await prisma.uplTask.update({ where: { id: t.id }, data: failed ? { status: "FAILED", leaseUntil: null, errorKind: "network", error: "агент не ответил — аренда задания истекла", finishedAt: now } : { status: "QUEUED", leaseUntil: null, step: null } });
    if (failed) await settleRun(t.runId);
  }

  const waiting = await prisma.uplRun.findMany({ where: { status: "VERIFY_WAIT", verifyAt: { lte: now }, stopRequested: false } });
  for (const run of waiting) await advanceVerify(run, now.getTime());
  // Запуск «проверяется», а открытых проверок нет (два задания закрылись разом) — подтолкнуть.
  const stuck = await prisma.uplRun.findMany({ where: { status: "VERIFYING", phase: "verify", updatedAt: { lt: new Date(now.getTime() - 5 * 60_000) }, tasks: { none: { phase: "verify", status: { in: ["QUEUED", "LEASED"] } } } }, select: { id: true } });
  for (const r of stuck) await settleRun(r.id);

  let scheduled = 0;
  const agents = await prisma.uplAgent.findMany({ where: { revokedAt: null, status: { not: "offline" } } });
  for (const a of agents) {
    const sch = parseSchedule(a.schedule);
    if (!sch.enabled) continue;
    const { time, day } = localNow(sch.tz, now);
    if (time < sch.time || a.lastScheduledDay === day) continue;
    const me = await userAsCurrent(a.userId);
    if (!me) continue;
    await prisma.uplAgent.update({ where: { id: a.id }, data: { lastScheduledDay: day } });
    let sites = await visiblePinSites(me);
    if (sch.setId) {
      const ids = await setSiteIds(sch.setId);
      if (ids) sites = sites.filter((s) => ids.includes(s.id));
    }
    const mapped = await prisma.uplAccount.findMany({ where: { pinSiteId: { in: sites.map((s) => s.id) }, profileId: { not: null } }, select: { pinSiteId: true } });
    if (!mapped.length) continue;
    try {
      const r = await createRun(me, { agentId: a.id, day: todayKey(now, TZ), siteIds: mapped.map((m) => m.pinSiteId), source: "schedule", userId: null });
      if (r.runId) scheduled++;
    } catch { /* нет сайтов с файлами — просто день отмечен */ }
  }
  // Визиты только за аналитикой Pinterest (вкладка «Трафик») — ночью и «догоняющие» после 15:00.
  await statsRunsTick(now).catch((e) => console.warn("[uploader] statsRunsTick failed", e));
  return { stale: stale.length, verify: waiting.length, scheduled };
}

export const leaseUntil = (now = new Date()) => new Date(now.getTime() + LEASE_SEC * 1000);
