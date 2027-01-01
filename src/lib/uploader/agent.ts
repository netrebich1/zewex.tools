/**
 * Протокол агента «Zewex Uploader» (agent/uploader): токены, hello / profiles / next / progress / finish / fail / state.
 * API — src/app/api/uploader/agent/[action]/route.ts. Вход — токен агента (Authorization: Bearer zxu_…), не сессия.
 */
import { createHash } from "node:crypto";
import { Prisma, type UplAgent, type UplTask } from "@prisma/client";
import { prisma } from "@/lib/db";
import { randomToken } from "@/lib/crypto";
import { canUseTool, resolvePermissions } from "@/lib/permissions";
import { writeFileAtomic, publicUrl } from "@/lib/pins/storage";
import { eventText, logEventByPinSite } from "@/lib/projects/events";
import { matchScore } from "./match";
import { agentTeamId, teamDolphinToken } from "./teams";
import { savePinStats } from "@/lib/projects/stats";
import { saveTopPins } from "@/lib/projects/toppins";
import { markDayUploaded, markPinsUploaded } from "@/lib/pins/export/uploaded";
import { STATS_WITH_UPLOAD_MS } from "./stats";
import { afterReject, canHandleReject, partStep, settleParts } from "./reject";
import { canFixProxy, openProxyCase } from "./proxy";
import { applyVerify, leaseUntil, settleRun, uplSettings, verifyText } from "./runs";
import { ERROR_LABELS, MAX_ATTEMPTS, PAUSE_HOURS, PROTOCOL, TRANSIENT, UPLOADER, parseHumanize, type AgentTask, type ErrorKind, type Step, type TaskResult, type VerifyResult } from "./types";

export const hashToken = (t: string) => createHash("sha256").update(t).digest("hex");

export class UploaderError extends Error {
  constructor(message: string, public status = 400, public code = "bad_request") {
    super(message);
  }
}

/** Новый токен агента: сам токен показывается один раз, в базе — только sha256. */
export async function issueAgentToken(userId: string, name: string, teamId: string | null = null): Promise<{ id: string; token: string }> {
  const token = `zxu_${randomToken(24)}`;
  const a = await prisma.uplAgent.create({ data: { userId, teamId, name: name.slice(0, 120) || "Агент", tokenHash: hashToken(token), tokenHint: token.slice(0, 10) }, select: { id: true } });
  return { id: a.id, token };
}

export type Ctx = { agent: UplAgent; userId: string };

export async function authAgent(req: Request): Promise<Ctx> {
  const m = /^Bearer\s+(\S+)$/i.exec(req.headers.get("authorization") ?? "");
  if (!m) throw new UploaderError("Нет токена. Вставьте токен агента со страницы «Агенты».", 401, "no_token");
  const agent = await prisma.uplAgent.findUnique({ where: { tokenHash: hashToken(m[1]) } });
  if (!agent || agent.revokedAt) throw new UploaderError("Токен не найден или отозван. Выдайте новый на странице «Агенты».", 401, "bad_token");
  const user = await prisma.user.findUnique({ where: { id: agent.userId }, select: { id: true, role: true, isActive: true, permissions: true } });
  if (!user?.isActive) throw new UploaderError("Пользователь, на которого выдан токен, отключён.", 403, "user_off");
  const actor = { id: user.id, role: user.role, teamIds: [], leadTeamIds: [], perms: resolvePermissions(user.role, user.permissions) };
  if (!canUseTool(actor, UPLOADER)) throw new UploaderError("Инструмент «Заливка в Pinterest» этому пользователю не выдан.", 403, "no_access");
  return { agent, userId: user.id };
}

type Body = Record<string, unknown>;
/** «Top Pins» аккаунта снимаем не чаще раза в 6,5 дня (владелец 10.12.2026: «такие анализы можно делать раз в неделю»). */
/**
 * «Top Pins» снимаем раз в неделю, в ночь на субботу по Киеву (владелец 10.12.2026): в субботу — если прошлый сбор старше 2 дней;
 * в другой день — только первый сбор аккаунта или догон, когда субботу пропустили (ПК был выключен) и сбору больше 8 дней.
 */
export function topPinsDue(at: Date | null, now = new Date()): boolean {
  if (!at) return true;
  const age = now.getTime() - at.getTime();
  const saturday = new Intl.DateTimeFormat("en-US", { timeZone: "Europe/Kyiv", weekday: "short" }).format(now) === "Sat";
  return saturday ? age > 2 * 86_400_000 : age > 8 * 86_400_000;
}
const str = (v: unknown, max = 190) => (typeof v === "string" ? v.slice(0, max) : null);
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? Math.round(v) : null);

async function touch(ctx: Ctx, b: Body, status: "online" | "busy" = "online") {
  const state = str(b.state);
  const version = str(b.version, 20);
  ctx.agent = await prisma.uplAgent.update({ where: { id: ctx.agent.id }, data: { status, lastSeenAt: new Date(), ...(state ? { state } : {}), ...(version ? { version } : {}), ...(b.hostInfo && typeof b.hostInfo === "object" ? { hostInfo: b.hostInfo as Prisma.InputJsonValue } : {}) } });
}

/** Первое знакомство: токен Dolphin команды агента (расшифрованный — только ему), «человечность», адрес массовой загрузки. */
export async function hello(ctx: Ctx, b: Body) {
  await touch(ctx, b);
  const s = await uplSettings();
  const dolphinToken = await teamDolphinToken(await agentTeamId(ctx.agent));
  return { protocol: PROTOCOL, agent: { id: ctx.agent.id, name: ctx.agent.name }, dolphinToken, humanize: parseHumanize(s.humanize), bulkUrl: s.bulkUrl, pollSec: 20 };
}

/** Список профилей Dolphin от агента (для выпадающего списка сопоставления). */
export async function profiles(ctx: Ctx, b: Body) {
  await touch(ctx, b);
  const list = Array.isArray(b.profiles) ? (b.profiles as Array<Record<string, unknown>>) : [];
  const now = new Date();
  // Профили принадлежат команде агента: их аккаунт Dolphin = токен этой команды.
  const teamId = await agentTeamId(ctx.agent);
  let n = 0;
  // Профиль уже принадлежит другой команде — не перехватываем: значит, Dolphin на этом ПК вошёл в чужой аккаунт.
  const ids = list.map((p) => str(p.id, 40)).filter((x): x is string => !!x);
  const owned = await prisma.uplProfile.findMany({ where: { id: { in: ids }, teamId: { not: null } }, select: { id: true, teamId: true } });
  const foreign = new Set(owned.filter((p) => teamId && p.teamId !== teamId).map((p) => p.id));
  if (foreign.size) console.warn(`[uploader] агент «${ctx.agent.name}»: ${foreign.size} профилей другой команды не приняты — Dolphin на ПК вошёл в чужой аккаунт`);
  for (const p of list.slice(0, 5000)) {
    const id = str(p.id, 40);
    const name = str(p.name, 190);
    if (!id || !name || foreign.has(id)) continue;
    const data = { agentId: ctx.agent.id, teamId, name, platform: str(p.platform, 20), tags: Array.isArray(p.tags) ? (p.tags.slice(0, 20) as Prisma.InputJsonValue) : Prisma.DbNull, seenAt: now };
    await prisma.uplProfile.upsert({ where: { id }, update: data, create: { id, ...data } });
    n++;
  }
  // Имена профилей в сопоставлениях обновляем (профиль могли переименовать в Dolphin).
  const accounts = await prisma.uplAccount.findMany({ where: { profileId: { in: ids.filter((id) => !foreign.has(id)) } }, select: { id: true, profileId: true, profileName: true } });
  for (const a of accounts) {
    const p = list.find((x) => str(x.id, 40) === a.profileId);
    const name = p ? str(p.name, 190) : null;
    if (name && name !== a.profileName) await prisma.uplAccount.update({ where: { id: a.id }, data: { profileName: name } });
  }
  if (ctx.agent.profilesAsked) await prisma.uplAgent.update({ where: { id: ctx.agent.id }, data: { profilesAsked: null } });
  return { ok: true, saved: n, foreign: foreign.size };
}

/** Принятые Pinterest файлы сайта за тот же день, по которым проверка решила «пины не появились» или «файл оборван» — ради них и идёт перезаливка. */
async function priorUploads(t: UplTask): Promise<UplTask[]> {
  const done = await prisma.uplTask.findMany({ where: { pinSiteId: t.pinSiteId, day: t.day, phase: "upload", status: "DONE", id: { not: t.id } }, orderBy: { finishedAt: "desc" } });
  return done.filter((x) => { const v = (x.result as TaskResult | null)?.verify; return !!v && (v.missing || !!v.partial); });
}

async function toAgentTask(t: UplTask): Promise<AgentTask> {
  const [site, acc] = await Promise.all([
    prisma.pinSite.findUnique({ where: { id: t.pinSiteId }, select: { id: true, name: true } }),
    prisma.uplAccount.findUnique({ where: { pinSiteId: t.pinSiteId }, select: { profileName: true, pinUsername: true, statsAt: true, topPins: true, topPinsAt: true } }),
  ]);
  return {
    id: t.id, runId: t.runId, phase: t.phase as "upload" | "verify" | "stats", topPins: !!acc?.topPins && topPinsDue(acc.topPinsAt),
    stats: (t.phase === "upload" || t.phase === "verify") && (!acc?.statsAt || Date.now() - acc.statsAt.getTime() > STATS_WITH_UPLOAD_MS), steps: (t.steps as Step[]) ?? [],
    site: { id: t.pinSiteId, name: site?.name ?? "сайт" }, profileId: t.profileId, profileName: acc?.profileName ?? null, day: t.day,
    fileName: t.fileName, rows: t.rows, fileUrl: t.phase === "upload" ? `/api/uploader/file?task=${t.id}` : null,
    pinUsername: acc?.pinUsername ?? null, expectFileName: t.fileName,
    precheck: t.phase === "upload" && !partStep(t) && (await priorUploads(t)).length > 0,
  };
}

/**
 * Следующие задания агента: из его живых запусков, не больше `parallel` занятых одновременно.
 * Ответ: { tasks: AgentTask[], stop: runId[] } или { wait, reason }.
 */
export async function next(ctx: Ctx, b: Body) {
  await touch(ctx, b);
  const now = new Date();
  const busy = Math.max(0, num(b.busy) ?? 0);
  const runs = await prisma.uplRun.findMany({ where: { agentId: ctx.agent.id, status: { in: ["QUEUED", "RUNNING", "VERIFYING"] } }, orderBy: { createdAt: "asc" } });
  const stop = runs.filter((r) => r.stopRequested).map((r) => r.id);
  const out: AgentTask[] = [];
  for (const run of runs) {
    if (run.stopRequested) continue;
    const leased = await prisma.uplTask.count({ where: { runId: run.id, status: "LEASED", leaseUntil: { gt: now } } });
    let free = run.parallel - leased - busy - out.length;
    if (free <= 0) continue;
    const cands = await prisma.uplTask.findMany({ where: { runId: run.id, phase: run.phase, OR: [{ status: "QUEUED" }, { status: "LEASED", leaseUntil: { lt: now } }] }, orderBy: { order: "asc" }, take: free + 3 });
    for (const c of cands) {
      if (free <= 0) break;
      // Аккаунт мог уйти на паузу / потерять вход после создания запуска.
      const acc = await prisma.uplAccount.findUnique({ where: { pinSiteId: c.pinSiteId } });
      if (c.phase === "upload" && acc && (acc.status === "needs_login" || acc.status === "off" || acc.status === "banned" || ((acc.status === "paused" || acc.status === "limited") && acc.pausedUntil && acc.pausedUntil > now))) {
        await prisma.uplTask.update({ where: { id: c.id }, data: { status: "SKIPPED", error: `аккаунт: ${acc.status}`, errorKind: acc.status === "needs_login" ? "not_logged_in" : "rate_limited", finishedAt: now } });
        await settleRun(run.id);
        continue;
      }
      if (c.phase === "upload" && !partStep(c) && run.source !== "retry" && (await prisma.prjUpload.findUnique({ where: { pinSiteId_day: { pinSiteId: c.pinSiteId, day: c.day } }, select: { id: true } }))) {
        // Уже залито (другим запуском или руками) — второй раз тот же файл не отправляем.
        await prisma.uplTask.update({ where: { id: c.id }, data: { status: "SKIPPED", error: "уже отмечено залитым за этот день", finishedAt: now } });
        await settleRun(run.id);
        continue;
      }
      const won = await prisma.uplTask.updateMany({ where: { id: c.id, status: c.status, updatedAt: c.updatedAt }, data: { status: "LEASED", leaseUntil: leaseUntil(now), attempts: { increment: 1 }, startedAt: c.startedAt ?? now, step: "выдано агенту" } });
      if (!won.count) continue;
      if (run.status === "QUEUED") await prisma.uplRun.update({ where: { id: run.id }, data: { status: "RUNNING", startedAt: run.startedAt ?? now } });
      out.push(await toAgentTask({ ...c, status: "LEASED" }));
      free--;
    }
  }
  const syncProfiles = !!ctx.agent.profilesAsked;
  if (!out.length && !stop.length) return { tasks: [], stop: [], wait: 20, reason: runs.length ? "Все задания в работе." : "Запусков нет.", syncProfiles };
  if (out.length) await prisma.uplAgent.update({ where: { id: ctx.agent.id }, data: { status: "busy" } });
  return { tasks: out, stop, syncProfiles };
}

async function leasedTask(taskId: unknown): Promise<UplTask> {
  const t = typeof taskId === "string" ? await prisma.uplTask.findUnique({ where: { id: taskId } }) : null;
  if (!t) throw new UploaderError("Задание не найдено.", 404, "no_task");
  if (t.status !== "LEASED") throw new UploaderError("Задание уже закрыто или возвращено в очередь.", 409, "lost_lease");
  return t;
}

/** Снимок экрана от агента (base64 JPEG/PNG, ≤ 2 МБ) → файл хранилища, публичный адрес. */
async function saveShot(taskId: string, b64: unknown, label: string): Promise<string | null> {
  if (typeof b64 !== "string" || !b64) return null;
  const m = /^data:image\/(png|jpeg);base64,(.+)$/.exec(b64);
  const raw = m ? m[2] : b64;
  if (raw.length > 2_800_000) return null;
  const ext = m?.[1] === "png" ? "png" : "jpg";
  const rel = `uploader/${taskId}/${label}-${Date.now()}.${ext}`;
  try {
    await writeFileAtomic(rel, Buffer.from(raw, "base64"));
    return publicUrl(rel);
  } catch {
    return null;
  }
}

const event = (pinSiteId: string, taskId: string | null, kind: string, result: "ok" | "error" | "empty", summary: string, payload?: unknown) =>
  prisma.uplEvent.create({ data: { pinSiteId, taskId, kind, result, summary: summary.slice(0, 255), payload: payload === undefined ? undefined : (payload as Prisma.InputJsonValue) } }).catch(() => null);

/** Шаг задания: строка состояния, продление аренды, снимок экрана (необязательно). */
export async function progress(ctx: Ctx, b: Body) {
  await touch(ctx, b, "busy");
  const t = await leasedTask(b.taskId);
  const shot = await saveShot(t.id, b.screenshot, "step");
  const prev = (t.result as TaskResult | null) ?? {};
  const data: Prisma.UplTaskUpdateInput = { leaseUntil: leaseUntil(), step: str(b.step) ?? t.step };
  if (shot) data.result = { ...prev, screenshot: shot } as Prisma.InputJsonValue;
  if (b.username) {
    const u = (str(b.username, 120) ?? "").replace(/^@/, "").toLowerCase();
    if (u) await prisma.uplAccount.updateMany({ where: { pinSiteId: t.pinSiteId, pinUsername: null }, data: { pinUsername: u } });
  }
  await prisma.uplTask.update({ where: { id: t.id }, data });
  return { ok: true };
}

/** На столько пинов расписание должно вырасти с прошлой проверки, чтобы считать первый файл ожившим (1–4 пина висят на некоторых аккаунтах постоянно). */
const PRECHECK_GROWN = 5;

/**
 * Перед повторной заливкой (28.12.2026): Pinterest стал создавать пины через 2–6 ч, а между последней проверкой и перезаливкой
 * проходит больше часа — пины первого файла успевали появиться, и второй файл давал дубли. Агент смотрит «Scheduled Pins»
 * в том же визите: пинов прибавилось → файл не нужен, задание закрывается, пинам и дню возвращается «залито».
 * Недосозданные пины вернёт сверка факта через сутки (fact.ts → requeue.ts).
 */
export async function precheck(ctx: Ctx, b: Body) {
  await touch(ctx, b, "busy");
  const t = await leasedTask(b.taskId);
  const vr = (b.verify && typeof b.verify === "object" ? b.verify : {}) as Record<string, unknown>;
  const shot = await saveShot(t.id, b.screenshot, "precheck");
  const v: VerifyResult = { published: null, failed: null, processing: vr.processing === true, scheduled: num(vr.scheduled), text: str(vr.text, 2000), screenshot: shot, checkedAt: new Date().toISOString() };
  const prior = await priorUploads(t);
  const before = (prior[0]?.result as TaskResult | null)?.verify?.scheduled ?? 0;
  if (!prior.length || v.scheduled == null || v.scheduled - before < PRECHECK_GROWN) {
    await prisma.uplTask.update({ where: { id: t.id }, data: { leaseUntil: leaseUntil(), step: `в расписании ${v.scheduled ?? "?"} — заливаю повторно` } });
    return { ok: true, skip: false };
  }
  const now = new Date();
  const last = prior[0].finishedAt ?? now;
  const reason = `пины первого файла уже появились (в расписании ${v.scheduled}) — повторная заливка не нужна`;
  await prisma.uplTask.update({ where: { id: t.id }, data: { status: "SKIPPED", leaseUntil: null, finishedAt: now, step: null, error: reason, errorKind: null, result: { ...((t.result as TaskResult | null) ?? {}), verify: v, screenshot: shot } as Prisma.InputJsonValue } });
  for (const p of prior) {
    const ids = Array.isArray(p.pinIds) ? (p.pinIds as unknown[]).filter((x): x is string => typeof x === "string") : [];
    if (ids.length) await markPinsUploaded(ids, p.finishedAt ?? now); else await markDayUploaded(t.pinSiteId, t.day, p.finishedAt ?? now);
    await prisma.uplTask.update({ where: { id: p.id }, data: { result: { ...((p.result as TaskResult | null) ?? {}), verify: v } as Prisma.InputJsonValue } });
  }
  const note = `авто · агент ${ctx.agent.name} · проверка: ${verifyText(v)}${shot ? ` · ${shot}` : ""}`;
  await prisma.prjUpload.upsert({ where: { pinSiteId_day: { pinSiteId: t.pinSiteId, day: t.day } }, update: { note }, create: { pinSiteId: t.pinSiteId, day: t.day, uploadedAt: last, uploadedById: null, source: "auto", note } });
  await prisma.uplAccount.updateMany({ where: { pinSiteId: t.pinSiteId }, data: { lastCheckAt: now } });
  void logEventByPinSite(t.pinSiteId, { kind: "export_verified", refId: `${t.pinSiteId}|${t.day}`, summary: `✓ За ${t.day}: ${reason}`, payload: { scheduled: v.scheduled, before, screenshot: shot } });
  await event(t.pinSiteId, t.id, "check", "ok", `${t.day}: ${reason}`);
  await settleRun(t.runId);
  return { ok: true, skip: true };
}

/** Задание выполнено. upload: отметка в CRM и событие; verify: результат проверки в исходное задание. */
export async function finish(ctx: Ctx, b: Body) {
  await touch(ctx, b);
  const t = await leasedTask(b.taskId);
  const now = new Date();
  const r = (b.result && typeof b.result === "object" ? b.result : {}) as Record<string, unknown>;
  const shot = await saveShot(t.id, r.screenshot ?? b.screenshot, "done");
  const prev = (t.result as TaskResult | null) ?? {};
  if (t.phase === "upload") {
    const rows = num(r.rowsSeen);
    const result: TaskResult = { ...prev, accepted: true, rowsSeen: rows, message: str(r.message, 255), screenshot: shot ?? prev.screenshot ?? null, timings: (r.timings as Record<string, number>) ?? undefined };
    await prisma.uplTask.update({ where: { id: t.id }, data: { status: "DONE", leaseUntil: null, finishedAt: now, step: "готово", error: null, errorKind: null, result: result as Prisma.InputJsonValue } });
    const note = `авто · агент ${ctx.agent.name}${t.rows != null ? ` · ${t.rows} пинов` : ""}${shot ? ` · ${shot}` : ""}`;
    await prisma.prjUpload.upsert({ where: { pinSiteId_day: { pinSiteId: t.pinSiteId, day: t.day } }, update: { uploadedAt: now, uploadedById: null, source: "auto", note }, create: { pinSiteId: t.pinSiteId, day: t.day, uploadedById: null, source: "auto", note } });
    // Защита от дублей: залитые пины помечаются и больше не попадут ни в один файл.
    const ids = Array.isArray(t.pinIds) ? (t.pinIds as unknown[]).filter((x): x is string => typeof x === "string") : [];
    if (ids.length) await markPinsUploaded(ids, now); else await markDayUploaded(t.pinSiteId, t.day, now);
    await prisma.uplAccount.updateMany({ where: { pinSiteId: t.pinSiteId }, data: { lastUploadAt: now, agentId: ctx.agent.id, status: "ok", pausedUntil: null, blockStep: 0, lastError: null } });
    // Залил профиль-двойник (основной не открылся) — дальше сайт работает через него.
    const acc = await prisma.uplAccount.findUnique({ where: { pinSiteId: t.pinSiteId }, select: { profileId: true, profileName: true } });
    if (acc && acc.profileId !== t.profileId) {
      const p = await prisma.uplProfile.findUnique({ where: { id: t.profileId }, select: { name: true } });
      await prisma.uplAccount.updateMany({ where: { pinSiteId: t.pinSiteId }, data: { profileId: t.profileId, profileName: p?.name ?? null } });
      await event(t.pinSiteId, t.id, "visit", "ok", `профиль сайта заменён: ${acc.profileName ?? ""} (${acc.profileId}) не открывался → ${p?.name ?? ""} (${t.profileId})`);
    }
    void logEventByPinSite(t.pinSiteId, { kind: "export_uploaded", refId: `${t.pinSiteId}|${t.day}`, summary: eventText.exportUploadedAuto(t.day, t.rows ?? 0, ctx.agent.name), payload: { taskId: t.id, runId: t.runId, screenshot: shot } });
    await event(t.pinSiteId, t.id, "upload", "ok", `${t.day}: файл ${t.fileName ?? ""} принят${rows != null ? `, строк ${rows}` : ""}`);
    if (partStep(t)) void settleParts(t.runId).catch((e) => console.error("[uploader] части файла", e));
  } else if (t.phase === "stats") {
    const st = await savePinStats(t.pinSiteId, r.stats);
    await prisma.uplTask.update({ where: { id: t.id }, data: { status: "DONE", leaseUntil: null, finishedAt: now, step: "готово", error: null, errorKind: null, result: { ...prev, stats: st, screenshot: shot ?? prev.screenshot ?? null } as Prisma.InputJsonValue } });
    await event(t.pinSiteId, t.id, "check", st.ok ? "ok" : "empty", st.ok ? `аналитика: ${st.saved} дней` : `аналитика не снята: ${st.note ?? ""}`);
  } else {
    const vr = (r.verify && typeof r.verify === "object" ? r.verify : r) as Record<string, unknown>;
    const v: VerifyResult = { published: num(vr.published), failed: num(vr.failed), processing: vr.processing === true, scheduled: num(vr.scheduled), text: str(vr.text, 2000), screenshot: shot };
    await prisma.uplTask.update({ where: { id: t.id }, data: { status: "DONE", leaseUntil: null, finishedAt: now, step: "готово", result: { ...prev, verify: v, screenshot: shot } as Prisma.InputJsonValue } });
    await applyVerify(t, v);
    await event(t.pinSiteId, t.id, "check", "ok", `${t.day}: ${verifyText(v)}`);
  }
  await settleRun(t.runId);
  return { ok: true };
}

/**
 * Сбой задания. Временные (Dolphin/сеть) — ещё попытка до MAX_ATTEMPTS; остальные — FAILED.
 * Аккаунт: нет входа → needs_login; отказ/ограничение Pinterest → пауза на часы (ступени PAUSE_HOURS).
 */
export async function fail(ctx: Ctx, b: Body) {
  await touch(ctx, b);
  const t = await leasedTask(b.taskId);
  const now = new Date();
  let kind = (typeof b.kind === "string" && b.kind in ERROR_LABELS ? b.kind : "unknown") as ErrorKind;
  const msg = str(b.error, 255) ?? ERROR_LABELS[kind];
  // Агенты до 0.1.5 присылали мёртвый прокси и недокачанное ядро как dolphin_offline / profile_not_found.
  if ((kind === "dolphin_offline" || kind === "profile_not_found") && /proxy|operation timed out/i.test(msg)) kind = "proxy_failed";
  else if ((kind === "dolphin_offline" || kind === "profile_not_found") && /executable not found|anty\.exe/i.test(msg)) kind = "browser_missing";
  const shot = await saveShot(t.id, b.screenshot, "fail");
  const prev = (t.result as TaskResult | null) ?? {};
  const result: TaskResult = { ...prev, message: msg, screenshot: shot ?? prev.screenshot ?? null, html: kind === "unknown" || kind === "upload_form_changed" ? str(b.html, 200_000) : prev.html ?? null };
  const stopped = kind === "stopped";
  // Прокси чиним у профиля, привязанного к сайту (01.01.2027): раньше сбой уводил на старый профиль-двойник — портал продлевал
  // его прокси, а в нём нет входа в Pinterest («страница не догрузилась»); рабочий профиль так и стоял с истёкшим прокси.
  const linkedId = kind === "proxy_failed" ? (await prisma.uplAccount.findUnique({ where: { pinSiteId: t.pinSiteId }, select: { profileId: true } }))?.profileId ?? t.profileId : t.profileId;
  const fixProxy = kind === "proxy_failed" && (await canFixProxy(t.pinSiteId, linkedId));
  // Профиль не открылся (ядро, не тот аккаунт, прокси без автопочинки) — пробуем другой профиль Dolphin с тем же доменом сайта.
  if (!fixProxy && (kind === "proxy_failed" || kind === "browser_missing" || kind === "profile_not_found")) {
    const tried = [...(prev.triedProfiles ?? []), t.profileId];
    const twin = await twinProfile(t.pinSiteId, tried, t.profileId);
    if (twin) {
      await prisma.uplTask.update({ where: { id: t.id }, data: { status: "QUEUED", profileId: twin.id, attempts: 0, leaseUntil: null, step: null, error: msg, errorKind: kind, result: { ...result, triedProfiles: tried } as Prisma.InputJsonValue } });
      await event(t.pinSiteId, t.id, "fail", "error", `${t.day}: ${msg}; пробую другой профиль ${twin.name} (${twin.id})`);
      return { ok: true, retry: true };
    }
  }
  // Починка прокси: проверка срока в Proxyline, продление, замена, повтор заливки (proxy.ts).
  if (kind === "proxy_failed") await openProxyCase({ ...t, profileId: linkedId }, msg).catch((e) => console.error("[uploader] случай прокси", e));
  const retry = !stopped && TRANSIENT.has(kind) && t.attempts < MAX_ATTEMPTS;
  await prisma.uplTask.update({
    where: { id: t.id },
    data: retry
      ? { status: "QUEUED", leaseUntil: null, step: null, error: msg, errorKind: kind, result: result as Prisma.InputJsonValue }
      : { status: stopped ? "SKIPPED" : "FAILED", leaseUntil: null, finishedAt: now, step: null, error: msg, errorKind: kind, result: result as Prisma.InputJsonValue },
  });
  const acc = await prisma.uplAccount.findUnique({ where: { pinSiteId: t.pinSiteId } });
  let rejectAudit = false;
  if (acc && kind === "not_logged_in" && (!acc.profileId || acc.profileId === t.profileId)) {
    await prisma.uplAccount.update({ where: { id: acc.id }, data: { status: "needs_login", lastError: msg } });
    await event(t.pinSiteId, t.id, "login_lost", "error", `${t.day}: ${msg}`);
  } else if (kind === "pinterest_rejected" && (await canHandleReject(t))) {
    // Не пауза вслепую: проверка файла, снятие плохих пинов и заливка по частям (reject.ts). Паузу поставит разбор, если дело в аккаунте.
    rejectAudit = true;
    await event(t.pinSiteId, t.id, "fail", "error", `${t.day}: ${msg}; проверяю файл`);
  } else if (acc && (kind === "pinterest_rejected" || kind === "rate_limited")) {
    const hours = PAUSE_HOURS[Math.min(acc.blockStep, PAUSE_HOURS.length - 1)];
    await prisma.uplAccount.update({ where: { id: acc.id }, data: { status: kind === "rate_limited" ? "limited" : "paused", pausedUntil: new Date(now.getTime() + hours * 3600_000), blockStep: { increment: 1 }, lastError: msg } });
    await event(t.pinSiteId, t.id, "paused", "error", `${t.day}: ${msg}; пауза ${hours} ч`, { hours });
  } else {
    await event(t.pinSiteId, t.id, "fail", "error", `${t.day}: ${msg}${retry ? " (ещё попытка)" : ""}`);
    if (acc && !retry && !stopped) await prisma.uplAccount.update({ where: { id: acc.id }, data: { lastError: msg } });
  }
  if (!retry && !stopped && t.phase === "upload") {
    void logEventByPinSite(t.pinSiteId, { kind: "export_upload_failed", refId: `${t.pinSiteId}|${t.day}`, summary: eventText.exportUploadFailed(t.day, `${ERROR_LABELS[kind]}${msg && msg !== ERROR_LABELS[kind] ? ` — ${msg}` : ""}`), payload: { taskId: t.id, runId: t.runId, kind, screenshot: shot } });
  }
  if (!retry) await settleRun(t.runId);
  if (rejectAudit) void afterReject(t.id).catch((e) => console.error("[uploader] разбор отказа", e));
  else if (!retry && partStep(t)) void settleParts(t.runId).catch((e) => console.error("[uploader] части файла", e));
  return { ok: true, retry };
}

/**
 * Другой профиль Dolphin для сайта (той же команды): полный домен в имени/тегах/заметке, ещё не пробовали в этом задании
 * и он не привязан к другому сайту. Свежие (виденные агентом позже) — первыми.
 */
async function twinProfile(pinSiteId: string, tried: string[], failedId: string): Promise<{ id: string; name: string } | null> {
  const site = await prisma.pinSite.findUnique({ where: { id: pinSiteId }, select: { id: true, name: true } });
  if (!site) return null;
  // Только из того же аккаунта Dolphin (команды), что и упавший профиль: чужой агент его не откроет.
  const team = (await prisma.uplProfile.findUnique({ where: { id: failedId }, select: { teamId: true } }))?.teamId ?? null;
  const [profiles, taken] = await Promise.all([
    prisma.uplProfile.findMany({ where: { id: { notIn: tried }, ...(team ? { teamId: team } : {}) }, orderBy: { seenAt: "desc" }, select: { id: true, name: true, tags: true } }),
    prisma.uplAccount.findMany({ where: { pinSiteId: { not: pinSiteId }, profileId: { not: null } }, select: { profileId: true } }),
  ]);
  const busy = new Set(taken.map((a) => a.profileId));
  return profiles.find((p) => !busy.has(p.id) && matchScore(site, p) === 2) ?? null;
}

/** Аналитика аккаунта, снятая в том же визите после заливки: задание уже закрыто, поэтому отдельным действием. */
export async function stats(ctx: Ctx, b: Body) {
  await touch(ctx, b, "busy");
  const t = typeof b.taskId === "string" ? await prisma.uplTask.findUnique({ where: { id: b.taskId }, include: { run: { select: { agentId: true } } } }) : null;
  if (!t || t.run.agentId !== ctx.agent.id) throw new UploaderError("Задание не найдено.", 404, "no_task");
  const st = await savePinStats(t.pinSiteId, b.stats);
  const prev = (t.result as TaskResult | null) ?? {};
  await prisma.uplTask.update({ where: { id: t.id }, data: { result: { ...prev, stats: st } as Prisma.InputJsonValue } });
  await event(t.pinSiteId, t.id, "check", st.ok ? "ok" : "empty", st.ok ? `аналитика: ${st.saved} дней` : `аналитика не снята: ${st.note ?? ""}`);
  return { ok: true, saved: st.saved };
}

/**
 * Ответ аналитики «Top Pins» от агента 0.1.18+ (label «<срез>:top» или «<срез>:top:<МЕТРИКА>»): только для аккаунтов с UplAccount.topPins,
 * до 60 кусков на задание. Разбор — saveTopPins (src/lib/projects/toppins.ts) → PrjTopPin; сырьё в UplCapture остаётся, только если
 * разобрать не вышло или агент прислал ошибку.
 */
export async function capture(ctx: Ctx, b: Body) {
  await touch(ctx, b, "busy");
  const t = typeof b.taskId === "string" ? await prisma.uplTask.findUnique({ where: { id: b.taskId }, include: { run: { select: { agentId: true } } } }) : null;
  if (!t || t.run.agentId !== ctx.agent.id) throw new UploaderError("Задание не найдено.", 404, "no_task");
  const acc = await prisma.uplAccount.findUnique({ where: { pinSiteId: t.pinSiteId }, select: { topPins: true } });
  const body = str(b.body, 800_000);
  if (!acc?.topPins || !body) return { ok: true, saved: false };
  const label = str(b.label, 60) ?? "?";
  const parsed = await saveTopPins(t.pinSiteId, label, body).catch((e) => { console.error("[uploader] top pins", e); return 0; });
  if (t.status === "LEASED") await prisma.uplTask.update({ where: { id: t.id }, data: { leaseUntil: leaseUntil() } });
  if (parsed) { await event(t.pinSiteId, t.id, "check", "ok", `топ пинов ${label}: ${parsed} строк`); return { ok: true, saved: true, rows: parsed }; }
  if ((await prisma.uplCapture.count({ where: { taskId: t.id } })) >= 60) return { ok: true, saved: false };
  await prisma.uplCapture.create({ data: { pinSiteId: t.pinSiteId, taskId: t.id, label, url: str(b.url, 1000), req: str(b.req, 8000), body } });
  return { ok: true, saved: true };
}

/** Строка состояния агента (что делает сейчас). */
export async function state(ctx: Ctx, b: Body) {
  await touch(ctx, b, b.busy ? "busy" : "online");
  return { ok: true };
}
