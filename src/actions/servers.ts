"use server";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { canManageTeam } from "@/lib/permissions";
import { assertHost, installWithPassword, sshError } from "@/lib/servers/ssh";
import { collectServer } from "@/lib/servers/collect";

export type FormState = { error?: string; ok?: string };
const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const fail = (e: unknown): FormState => ({ error: e instanceof Error ? e.message : String(e) });
const PATH = "/servers";

/** Сервер добавляет и меняет лидер команды-владельца или админ. */
export async function saveServer(_p: FormState, f: FormData): Promise<FormState> {
  const me = await requireUser();
  try {
    const id = str(f, "id");
    const teamId = str(f, "teamId");
    const host = str(f, "host").replace(/^https?:\/\//i, "").replace(/[:/].*$/, "").toLowerCase();
    const port = Math.floor(Number(str(f, "port") || 22));
    if (!teamId || !canManageTeam(me, teamId)) return { error: "Добавлять серверы команды может её лидер или админ" };
    assertHost(host);
    if (!(port > 0 && port < 65536)) return { error: "Порт SSH — число от 1 до 65535 (обычно 22)" };
    const cost = str(f, "costMonth").replace(",", ".");
    const data = {
      teamId, host, port, name: str(f, "name").slice(0, 80) || host,
      provider: str(f, "provider").slice(0, 80) || null,
      costMonth: cost && Number.isFinite(Number(cost)) && Number(cost) >= 0 ? Number(cost) : null,
      note: str(f, "note").slice(0, 1000) || null,
    };
    const twin = await prisma.server.findUnique({ where: { host }, select: { id: true } });
    if (twin && twin.id !== id) return { error: `Сервер ${host} уже добавлен` };
    if (id) {
      const before = await prisma.server.findUnique({ where: { id }, select: { teamId: true, host: true, port: true } });
      if (!before || !canManageTeam(me, before.teamId)) return { error: "Сервер не найден" };
      // Другой адрес — другой сервер: отпечаток и подключение сбрасываются.
      const moved = before.host !== host || before.port !== port;
      await prisma.server.update({ where: { id }, data: { ...data, ...(moved ? { hostKey: null, connectedAt: null, fullAt: null, lastError: null } : {}) } });
    } else {
      await prisma.server.create({ data });
    }
    revalidatePath(PATH);
    return { ok: id ? "Сохранено" : "Сервер добавлен. Теперь подключите его: паролем root или командой ниже." };
  } catch (e) { return fail(e); }
}

async function ownServer(id: string) {
  const me = await requireUser();
  const s = await prisma.server.findUnique({ where: { id } });
  if (!s || !canManageTeam(me, s.teamId)) throw new Error("Сервер не найден");
  return s;
}

/** Подключение паролем root: пароль используется один раз для установки ключа портала и не сохраняется. */
export async function connectServerWithPassword(_p: FormState, f: FormData): Promise<FormState> {
  try {
    const s = await ownServer(str(f, "id"));
    const password = String(f.get("password") ?? "");
    if (!password) return { error: "Введите пароль root" };
    // Подключают заново — отпечаток берём свежий (сервер могли переустановить).
    const r = await installWithPassword({ host: s.host, port: s.port, hostKey: null }, password);
    if (r.code !== 0 || !r.out.includes("ZEWEX-INSTALL-OK")) return { error: `Не получилось: ${sshError(r)}` };
    await prisma.server.update({ where: { id: s.id }, data: { hostKey: r.hostKey, connectedAt: new Date(), fullAt: null, lastError: null } });
    const c = await collectServer(s.id, "fast");
    revalidatePath(PATH);
    return c.ok ? { ok: "Сервер подключён. Пароль не сохранён. Размеры сайтов появятся в течение нескольких минут." } : { error: `Ключ установлен, но замер не прошёл: ${c.error}` };
  } catch (e) { return fail(e); }
}

/** Проверка после установки командой (или просто «обновить сейчас»): быстрый замер сразу, полный — ближайшим проходом воркера. */
export async function checkServer(_p: FormState, f: FormData): Promise<FormState> {
  try {
    const s = await ownServer(str(f, "id"));
    const c = await collectServer(s.id, "fast");
    if (c.ok) await prisma.server.update({ where: { id: s.id }, data: { fullAt: null } });
    revalidatePath(PATH);
    return c.ok ? { ok: "Сервер отвечает. Размеры сайтов обновятся в течение нескольких минут." } : { error: c.error };
  } catch (e) { return fail(e); }
}

/** Удаляет сервер из портала. Ключ портала на самом сервере остаётся (он умеет только замеры) — как убрать, написано на странице. */
export async function deleteServer(_p: FormState, f: FormData): Promise<FormState> {
  try {
    const s = await ownServer(str(f, "id"));
    await prisma.server.delete({ where: { id: s.id } });
    revalidatePath(PATH);
    return { ok: `Сервер ${s.host} удалён из портала` };
  } catch (e) { return fail(e); }
}

/** Запись в журнал работ сервера: «сделано» (можно указать, сколько ГБ освободили) или «не сделано». */
export async function addServerLog(_p: FormState, f: FormData): Promise<FormState> {
  try {
    const s = await ownServer(str(f, "id"));
    const text = str(f, "text").slice(0, 2000);
    if (!text) return { error: "Напишите, что сделано или что нужно сделать" };
    const kind = str(f, "kind") === "todo" ? "todo" : "done";
    const day = /^\d{4}-\d{2}-\d{2}$/.test(str(f, "day")) ? str(f, "day") : new Date().toISOString().slice(0, 10);
    const freed = Number(str(f, "freedGb").replace(",", "."));
    await prisma.serverLog.create({ data: { serverId: s.id, kind, day, text, freedGb: kind === "done" && Number.isFinite(freed) && freed > 0 ? freed : null } });
    revalidatePath(PATH);
    return { ok: "Записано" };
  } catch (e) { return fail(e); }
}

/** «Не сделано» → «сделано» (сегодняшним днём) или удаление записи. */
export async function updateServerLog(_p: FormState, f: FormData): Promise<FormState> {
  try {
    const row = await prisma.serverLog.findUnique({ where: { id: Number(str(f, "logId")) || 0 } });
    if (!row) return { error: "Запись не найдена" };
    await ownServer(row.serverId);
    if (str(f, "op") === "delete") await prisma.serverLog.delete({ where: { id: row.id } });
    else await prisma.serverLog.update({ where: { id: row.id }, data: { kind: "done", day: new Date().toISOString().slice(0, 10) } });
    revalidatePath(PATH);
    return { ok: "Готово" };
  } catch (e) { return fail(e); }
}
