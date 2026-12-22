"use server";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";

/** Действия «CRM Pinterest»: решения по уведомлениям (пропустить / позже / в задачу) и задачи. Только главным админам. */

const STATES = ["new", "skipped", "later", "task", "work", "done"];
const touch = () => { revalidatePath("/pinterest/analytics"); revalidatePath("/pinterest/analytics/tasks"); };
async function admin() {
  const me = await requireUser();
  if (!me.superAdmin) throw new Error("Доступно только главным админам");
  return me;
}

/** Сменить статус уведомления. «Позже» — скрыть на days дней. Пропуск уже погасшего сигнала просто удаляет запись. */
export async function crmSetState(id: string, state: string, days = 3): Promise<void> {
  const me = await admin();
  if (!STATES.includes(state)) throw new Error("Неизвестный статус");
  const row = await prisma.prjCrmSignal.findUnique({ where: { id }, select: { active: true, type: true } });
  if (!row) return;
  if (state === "skipped" && (!row.active || row.type === "manual")) await prisma.prjCrmSignal.delete({ where: { id } });
  else {
    const until = state === "later" ? new Date(Date.now() + Math.min(Math.max(days, 1), 30) * 86_400_000).toISOString().slice(0, 10) : null;
    await prisma.prjCrmSignal.update({ where: { id }, data: { state, until, stateAt: new Date(), stateBy: me.id } });
  }
  touch();
}

/** Заметка к задаче: что решили делать. */
export async function crmSaveNote(id: string, note: string): Promise<void> {
  await admin();
  await prisma.prjCrmSignal.update({ where: { id }, data: { note: note.trim().slice(0, 4000) || null } });
  touch();
}

/** Задача, заведённая руками (не из уведомления). */
export async function crmAddTask(text: string, site: string, kind = "traffic"): Promise<void> {
  const me = await admin();
  const t = text.trim().slice(0, 2000);
  if (!t) return;
  await prisma.prjCrmSignal.create({ data: { key: `manual|${crypto.randomUUID()}`, team: "", site: site.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "").slice(0, 190), type: "manual", sev: "warn", text: t, kind: kind === "revenue" ? "revenue" : "traffic", active: false, state: "task", stateAt: new Date(), stateBy: me.id } });
  touch();
}

/** Вид задачи: трафик или доход (от него зависит цепочка шагов). */
export async function crmSetKind(id: string, kind: string): Promise<void> {
  await admin();
  await prisma.prjCrmSignal.update({ where: { id }, data: { kind: kind === "revenue" ? "revenue" : "traffic", steps: null } });
  touch();
}

/** Отметить или снять шаг цепочки. Первый отмеченный шаг переводит новую задачу «в работу». */
export async function crmToggleStep(id: string, step: string): Promise<void> {
  await admin();
  const row = await prisma.prjCrmSignal.findUnique({ where: { id }, select: { steps: true, state: true } });
  if (!row || !/^[a-z_]{1,30}$/.test(step)) return;
  const set = new Set((row.steps ?? "").split(",").filter(Boolean));
  if (set.has(step)) set.delete(step); else set.add(step);
  await prisma.prjCrmSignal.update({ where: { id }, data: { steps: [...set].join(",") || null, ...(row.state === "task" && set.size ? { state: "work", stateAt: new Date() } : {}) } });
  touch();
}
