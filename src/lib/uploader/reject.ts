/**
 * Разбор отказа Pinterest («Hmm…that didn't work») — владелец 09.12.2026: после ошибки проверять файл, чинить и заливать заново.
 * 1) Проверка строк файла: длины полей, доска, повторы картинки, открывается ли картинка и это правда картинка, жива ли ссылка.
 *    Плохие пины снимаются с заливки (модерация «отклонён» с причиной), остальные сразу заливаются заново.
 * 2) Файл чистый, а Pinterest всё равно отказал — заливка по частям (пополам): часть прошла, часть нет → плохая строка в
 *    непрошедшей части, её делим дальше, пока не останется один пин — он снимается с заливки. Ни одна часть не прошла →
 *    дело в аккаунте, а не в файле: пауза аккаунта и понятная запись.
 * Части — задания с `steps[0].only` (список id пинов) в запусках source "retry"; защита от дублей остаётся по пинам (uploadedAt).
 */
import type { Prisma, UplTask } from "@prisma/client";
import { prisma } from "@/lib/db";
import { eventText, logEventByPinSite } from "@/lib/projects/events";
import { PAUSE_HOURS, type TaskResult } from "./types";

/** Сколько заданий-частей на сайт в день (каждое — визит в профиль) и на сколько раз делим файл. */
const MAX_PARTS_PER_DAY = 10;
const MAX_DEPTH = 5;
const LIMIT = { title: 100, description: 500, board: 50, imageBytes: 20 * 1024 * 1024 };

export type PartStep = { kind: "upload_csv"; only?: string[]; depth?: number };
export type AuditBad = { id: string; reason: string };
export type AuditReport = { checked: number; bad: AuditBad[]; at: string };

export const partStep = (t: Pick<UplTask, "steps">): PartStep | null => {
  const s = Array.isArray(t.steps) ? (t.steps[0] as PartStep | undefined) : undefined;
  return s && Array.isArray(s.only) && s.only.length ? s : null;
};
const idsOf = (t: Pick<UplTask, "pinIds">): string[] => (Array.isArray(t.pinIds) ? (t.pinIds as unknown[]).filter((x): x is string => typeof x === "string") : []);

const note = (pinSiteId: string, taskId: string | null, result: "ok" | "error" | "empty", summary: string, payload?: unknown) =>
  prisma.uplEvent.create({ data: { pinSiteId, taskId, kind: "audit", result, summary: summary.slice(0, 255), payload: payload === undefined ? undefined : (payload as Prisma.InputJsonValue) } }).catch(() => null);

/** Можно ли разбирать отказ этого задания (иначе — обычная пауза аккаунта). Дешёвая проверка, без сети. */
export async function canHandleReject(t: UplTask): Promise<boolean> {
  if (t.phase !== "upload" || !idsOf(t).length) return false;
  const day = await prisma.uplTask.findMany({ where: { pinSiteId: t.pinSiteId, day: t.day, phase: "upload" }, select: { steps: true } });
  return day.filter((x) => partStep(x)).length < MAX_PARTS_PER_DAY;
}

async function head(url: string, wantImage: boolean): Promise<string | null> {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(url, { headers: { Range: "bytes=0-4095", "User-Agent": "Mozilla/5.0 (compatible; Pinterestbot/1.0; +http://www.pinterest.com/bot.html)" }, redirect: "follow", signal: AbortSignal.timeout(20_000) });
      if (res.status === 404 || res.status === 410) return `отвечает ${res.status}`;
      if (!wantImage) { void res.body?.cancel().catch(() => {}); return null; }
      if (res.status >= 400) { void res.body?.cancel().catch(() => {}); if (attempt === 0) continue; return null; } // 403/429/5xx — не доказательство
      const type = (res.headers.get("content-type") ?? "").toLowerCase();
      const total = Number((res.headers.get("content-range") ?? "").split("/")[1] ?? res.headers.get("content-length") ?? 0);
      const buf = Buffer.from(await res.arrayBuffer()).subarray(0, 16);
      const magic = buf.subarray(0, 2).toString("hex") === "ffd8" || buf.subarray(0, 4).toString("hex") === "89504e47" || buf.subarray(0, 3).toString("latin1") === "GIF" || (buf.subarray(0, 4).toString("latin1") === "RIFF" && buf.subarray(8, 12).toString("latin1") === "WEBP");
      if (type && !type.startsWith("image/")) return `не картинка (${type.split(";")[0]})`;
      if (!magic) return "файл не похож на JPEG/PNG/WEBP/GIF";
      if (total > LIMIT.imageBytes) return `картинка больше 20 МБ (${Math.round(total / 1048576)} МБ)`;
      return null;
    } catch { /* сеть/таймаут — ещё раз, потом считаем «не доказано» */ }
  }
  return null;
}

async function pool<T, R>(items: T[], n: number, fn: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (i < items.length) { const k = i++; out[k] = await fn(items[k]); } }));
  return out;
}

/** Проверка пинов файла. Плохим считается только доказанное: длина, пустая доска, повтор, 404/410, не картинка. */
export async function auditPins(ids: string[]): Promise<AuditReport> {
  const rows = await prisma.pinRunItem.findMany({ where: { id: { in: ids } }, select: { id: true, title: true, description: true, wpMediaUrl: true, sourceImageUrl: true, targetLink: true, boardName: true } });
  const bad = new Map<string, string>();
  const put = (id: string, reason: string) => { if (!bad.has(id)) bad.set(id, reason); };
  const seen = new Set<string>();
  for (const r of rows) {
    const media = r.wpMediaUrl || r.sourceImageUrl;
    if (r.title.trim().length > LIMIT.title) put(r.id, `заголовок длиннее ${LIMIT.title} знаков`);
    if (r.description.trim().length > LIMIT.description) put(r.id, `описание длиннее ${LIMIT.description} знаков`);
    if (!r.boardName.trim()) put(r.id, "не указана доска");
    else if (r.boardName.trim().length > LIMIT.board) put(r.id, `название доски длиннее ${LIMIT.board} знаков`);
    if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(r.title + r.description + r.boardName)) put(r.id, "в тексте служебные символы");
    if (!/^https?:\/\//i.test(media)) put(r.id, "нет адреса картинки");
    else if (seen.has(media)) put(r.id, "та же картинка дважды в файле");
    else seen.add(media);
    if (r.targetLink && !/^https?:\/\//i.test(r.targetLink)) put(r.id, "ссылка не похожа на адрес");
  }
  const ok = rows.filter((r) => !bad.has(r.id));
  const media = await pool(ok, 6, async (r) => ({ id: r.id, why: await head(r.wpMediaUrl || r.sourceImageUrl, true) }));
  for (const m of media) if (m.why) put(m.id, `картинка: ${m.why}`);
  const links = [...new Set(ok.map((r) => r.targetLink).filter((l) => /^https?:\/\//i.test(l)))];
  const dead = new Map((await pool(links, 4, async (l) => [l, await head(l, false)] as const)).filter((x): x is readonly [string, string] => !!x[1]));
  for (const r of ok) { const why = dead.get(r.targetLink); if (why) put(r.id, `ссылка статьи ${why}`); }
  return { checked: rows.length, bad: [...bad].map(([id, reason]) => ({ id, reason })), at: new Date().toISOString() };
}

/** Снять пины с заливки: в файлы попадают только одобренные, поэтому «отклонён» с причиной (видно в модерации прогона). */
async function holdPins(bad: AuditBad[]): Promise<void> {
  for (const b of bad) await prisma.pinRunItem.updateMany({ where: { id: b.id, uploadedAt: null }, data: { moderation: "REJECTED", rejectReason: `Pinterest не принял файл: ${b.reason}`.slice(0, 190) } });
}

async function createParts(t: UplTask, parts: string[][], depth: number): Promise<string | null> {
  const run = await prisma.uplRun.findUnique({ where: { id: t.runId }, select: { agentId: true, userId: true } });
  if (!run) return null;
  const tasks = parts.filter((p) => p.length).map((ids, i) => ({
    pinSiteId: t.pinSiteId, profileId: t.profileId, day: t.day, phase: "upload", status: "QUEUED", order: i, rows: ids.length,
    steps: [{ kind: "upload_csv", only: ids, depth }] as unknown as Prisma.InputJsonValue, pinIds: ids as unknown as Prisma.InputJsonValue,
  }));
  if (!tasks.length) return null;
  const r = await prisma.uplRun.create({ data: { agentId: run.agentId, userId: run.userId, source: "retry", day: t.day, parallel: 1, total: tasks.length, tasks: { createMany: { data: tasks } } }, select: { id: true } });
  return r.id;
}

const halves = (ids: string[]): string[][] => { const m = Math.ceil(ids.length / 2); return [ids.slice(0, m), ids.slice(m)]; };

async function pause(t: UplTask, msg: string): Promise<void> {
  const acc = await prisma.uplAccount.findUnique({ where: { pinSiteId: t.pinSiteId } });
  if (!acc) return;
  const hours = PAUSE_HOURS[Math.min(acc.blockStep, PAUSE_HOURS.length - 1)];
  await prisma.uplAccount.update({ where: { id: acc.id }, data: { status: "paused", pausedUntil: new Date(Date.now() + hours * 3600_000), blockStep: { increment: 1 }, lastError: msg.slice(0, 255) } });
  await prisma.uplEvent.create({ data: { pinSiteId: t.pinSiteId, taskId: t.id, kind: "paused", result: "error", summary: `${t.day}: ${msg}; пауза ${hours} ч`.slice(0, 255), payload: { hours } } }).catch(() => null);
}

async function setVerdict(t: UplTask, verdict: string, audit?: AuditReport): Promise<void> {
  const prev = (t.result as (TaskResult & { audit?: AuditReport; verdict?: string; rejectHandled?: boolean }) | null) ?? {};
  await prisma.uplTask.update({ where: { id: t.id }, data: { error: `${verdict} · ${t.error ?? ""}`.slice(0, 255), result: { ...prev, ...(audit ? { audit } : {}), verdict, rejectHandled: true } as unknown as Prisma.InputJsonValue } });
  void logEventByPinSite(t.pinSiteId, { kind: "export_upload_failed", refId: `${t.pinSiteId}|${t.day}|audit|${t.id}`, summary: eventText.exportUploadFailed(t.day, verdict), payload: { taskId: t.id, runId: t.runId, audit: audit ? { checked: audit.checked, bad: audit.bad.slice(0, 20) } : undefined } });
}

/** Отказ Pinterest по заданию `taskId` (оно уже FAILED). Фоновая работа: сама ставит следующие задания или паузу аккаунта. */
export async function afterReject(taskId: string): Promise<void> {
  const t = await prisma.uplTask.findUnique({ where: { id: taskId } });
  if (!t || t.status !== "FAILED") return;
  const ids = idsOf(t);
  const part = partStep(t);
  try {
    if (!part) {
      // Первый отказ по целому файлу: проверка строк.
      const audit = await auditPins(ids);
      if (audit.bad.length) {
        await holdPins(audit.bad);
        const badIds = new Set(audit.bad.map((b) => b.id));
        const rest = ids.filter((id) => !badIds.has(id));
        const reasons = [...new Set(audit.bad.map((b) => b.reason))].slice(0, 3).join("; ");
        await setVerdict(t, `Проверка файла: плохих пинов ${audit.bad.length} из ${audit.checked} (${reasons}) — сняты с заливки, остальные ${rest.length} заливаю заново`, audit);
        await note(t.pinSiteId, t.id, "error", `${t.day}: проверка файла — сняты ${audit.bad.length} пин.: ${reasons}`, audit);
        if (rest.length) await createParts(t, [rest], 0);
        return;
      }
      await setVerdict(t, `Проверка файла: ошибок в ${audit.checked} строках нет — заливаю двумя частями, чтобы найти причину`, audit);
      await note(t.pinSiteId, t.id, "ok", `${t.day}: проверка файла — ошибок нет (${audit.checked} строк), заливка по частям`);
      if (ids.length >= 2) await createParts(t, halves(ids), 1); else await pause(t, "Pinterest не принимает файл из одного пина — проверьте аккаунт");
      return;
    }
    await settleParts(t.runId);
  } catch (e) {
    console.error("[uploader] разбор отказа Pinterest не удался", e);
    await pause(t, t.error ?? "Pinterest отклонил файл");
  }
}

/** Запуск из частей: когда все части закрыты — решить, что делать с непрошедшими. Вызывается после сбоя и после успеха части. */
export async function settleParts(runId: string): Promise<void> {
  const tasks = await prisma.uplTask.findMany({ where: { runId, phase: "upload" }, orderBy: { order: "asc" } });
  if (!tasks.length || !tasks.every((x) => partStep(x)) || tasks.some((x) => x.status === "QUEUED" || x.status === "LEASED")) return;
  const failed = tasks.filter((x) => x.status === "FAILED" && x.errorKind === "pinterest_rejected" && !(x.result as { rejectHandled?: boolean } | null)?.rejectHandled);
  if (!failed.length) return;
  const passed = tasks.filter((x) => x.status === "DONE");
  if (!passed.length) {
    const first = failed[0];
    const depth = partStep(first)?.depth ?? 0;
    const ids = idsOf(first);
    if (tasks.length === 1 && depth === 0 && ids.length >= 2) {
      // Файл без снятых проверкой пинов тоже не прошёл — дальше по частям.
      await setVerdict(first, "После снятия плохих пинов Pinterest снова отказал — заливаю двумя частями");
      await createParts(first, halves(ids), 1);
      return;
    }
    for (const f of failed) await setVerdict(f, "Pinterest не принял ни одну часть файла — причина в аккаунте, а не в файле. Проверьте аккаунт в Pinterest (ограничения, письма) и залейте позже");
    await note(first.pinSiteId, first.id, "error", `${first.day}: ни одна часть файла не принята — причина в аккаунте Pinterest, не в файле`);
    await pause(first, "Pinterest не принимает ни одну часть файла — причина в аккаунте, а не в файле");
    return;
  }
  for (const f of failed) {
    const ids = idsOf(f);
    const depth = partStep(f)?.depth ?? 0;
    if (ids.length === 1) {
      const pin = await prisma.pinRunItem.findUnique({ where: { id: ids[0] }, select: { title: true } });
      await holdPins([{ id: ids[0], reason: "Pinterest отклоняет файл с этим пином (найден заливкой по частям)" }]);
      await setVerdict(f, `Найден пин, из-за которого Pinterest отклонял файл: «${(pin?.title ?? "").slice(0, 80)}» — снят с заливки, остальные залиты`);
      await note(f.pinSiteId, f.id, "error", `${f.day}: найден плохой пин «${(pin?.title ?? "").slice(0, 80)}» — снят с заливки`, { pinId: ids[0] });
    } else if (depth >= MAX_DEPTH || !(await canHandleReject(f))) {
      await setVerdict(f, `Плохая строка где-то среди ${ids.length} пинов — предел попыток на сегодня, эти пины не залиты`);
      await note(f.pinSiteId, f.id, "error", `${f.day}: плохая строка среди ${ids.length} пинов, предел попыток`);
    } else {
      await setVerdict(f, `Часть из ${ids.length} пинов не принята, соседняя принята — делю дальше`);
      await createParts(f, halves(ids), depth + 1);
    }
  }
}
