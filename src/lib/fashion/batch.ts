/**
 * Fashion генератор: учёт пакетных вызовов Claude (Message Batches API, вдвое дешевле обычных; 28.12.2026) — таблица FashionBatch.
 * Зачем учёт. Пакет оплачивается, даже если его ответ никто не забрал. Шаг статьи, ждущий ответ пакета, может быть прерван
 * перезапуском воркера (выкладка идёт несколько раз в день), и статья начнёт шаг заново. Чтобы запрос не оплачивался второй
 * раз, номер пакета пишется сюда сразу после отправки, а итог — когда он пришёл. Повтор шага идёт по тем же номерам вызовов
 * (seq) и получает: готовый итог — без вызова и без оплаты; пакет, который ещё считается, — продолжение ожидания.
 * Запись живёт в пределах одного «захода» шага: когда шаг закончен или не удался по существу, его записи гасятся (batchForget) —
 * следующая попытка спрашивает модель заново, а не поднимает прежний ответ.
 */
import crypto from "node:crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";

/** Итог пакета, как он лежит в записи до конца шага: успешный ответ (в виде chat/completions) или отказ. */
export type BatchOutcome = { ok: boolean; status: number; error?: string | null; data?: unknown };

/** Отпечаток запроса: по нему видно, что повтор шага спрашивает то же самое. */
export const batchHash = (model: string, payload: unknown): string => crypto.createHash("sha1").update(`${model}\n${JSON.stringify(payload)}`).digest("hex");

/** Живая запись вызова: пакет отправлен (sent) или его итог уже получен (done). */
export function batchLive(refId: string, step: string, seq: number) {
  return prisma.fashionBatch.findFirst({ where: { refId, step, seq, state: { in: ["sent", "done"] } }, orderBy: { createdAt: "desc" } });
}

/** Пакет отправлен: запись появляется до ожидания ответа. */
export function batchSent(p: { teamId?: string | null; refId: string; step: string; seq: number; hash: string; batchId: string; model: string }) {
  return prisma.fashionBatch.create({ data: { teamId: p.teamId ?? null, refId: p.refId, step: p.step, seq: p.seq, hash: p.hash, batchId: p.batchId, model: p.model.slice(0, 80), state: "sent" }, select: { id: true } });
}

/** Итог пакета получен: лежит в записи, пока шаг не закончен. */
export async function batchDone(id: string, outcome: BatchOutcome, m: { costUsd: number; inputTokens: number; outputTokens: number; waitSec: number; tier: string | null }): Promise<void> {
  await prisma.fashionBatch.update({ where: { id }, data: { state: "done", result: outcome as unknown as Prisma.InputJsonValue, costUsd: m.costUsd, inputTokens: m.inputTokens, outputTokens: m.outputTokens, waitSec: m.waitSec, tier: m.tier ? m.tier.slice(0, 16) : null } });
}

/**
 * Гасит живые записи шага (с номера fromSeq): used — шаг закончен или не удался по существу; stale — запрос изменился.
 * Итог стирается, строка остаётся журналом (номер пакета, модель, токены, цена, ожидание). Пакет, чей ответ так и не забрали
 * (запись «отправлен»), получает состояние lost: Claude его досчитает и возьмёт за него деньги, а в журнал расхода портала он
 * не попал — такие строки видны в таблице по состоянию. Возвращает, сколько записей погашено и сколько стоили погашенные
 * готовые ответы (этот расход уже в журнале портала, но к статье ещё не прибавлен).
 */
export async function batchForget(refId: string, step: string, state: "used" | "stale", fromSeq = 0): Promise<{ count: number; costUsd: number }> {
  const where = { refId, step, seq: { gte: fromSeq } };
  const paid = await prisma.fashionBatch.aggregate({ where: { ...where, state: "done" }, _sum: { costUsd: true } });
  const lost = await prisma.fashionBatch.updateMany({ where: { ...where, state: "sent" }, data: { state: "lost" } });
  const done = await prisma.fashionBatch.updateMany({ where: { ...where, state: "done" }, data: { state, result: Prisma.DbNull } });
  return { count: lost.count + done.count, costUsd: paid._sum.costUsd ?? 0 };
}
