/**
 * Fashion генератор: состояние прогона (счётчики, расход, пауза, остановка). Отдельно от runs.ts, чтобы очередь статей
 * (article.ts) могла звать эти функции без кругового импорта.
 */
import { prisma } from "@/lib/db";

/** С этих слов начинается причина остановки статьи кнопкой прогона: по ним «Продолжить» возвращает статьи в очередь. */
export const RUN_STOP_NOTE = "Прогон остановлен";

/** Пересчитывает счётчики и расход прогона по его статьям; идущий прогон без статей в работе становится завершённым. */
export async function refreshRun(runId: string | null | undefined): Promise<void> {
  if (!runId) return;
  const [byStatus, byPub] = await Promise.all([
    prisma.fashionArticle.groupBy({ by: ["status"], where: { runId }, _count: { _all: true }, _sum: { costUsd: true } }),
    prisma.fashionArticle.groupBy({ by: ["pubState"], where: { runId }, _count: { _all: true } }),
  ]);
  const n = (s: string) => byStatus.find((g) => g.status === s)?._count._all ?? 0;
  const pub = (s: string) => byPub.find((g) => g.pubState === s)?._count._all ?? 0;
  const total = byStatus.reduce((s, g) => s + g._count._all, 0);
  const cost = byStatus.reduce((s, g) => s + (g._sum.costUsd ?? 0), 0);
  const busy = n("pending") + n("processing");
  await prisma.$executeRaw`UPDATE FashionRun SET total = ${total}, done = ${n("done")}, failed = ${n("error")}, uploaded = ${pub("draft") + pub("scheduled") + pub("published")}, published = ${pub("published")},
    costUsd = topicCostUsd + ${cost}, updatedAt = NOW(3) WHERE id = ${runId}`;
  if (busy === 0) await prisma.$executeRaw`UPDATE FashionRun SET status = 'done', finishedAt = NOW(3) WHERE id = ${runId} AND status = 'running'`;
}

/** Знания темы — разовый расход темы: ложится на прогон, а не на статью. */
export async function addRunKnowCost(runId: string, cost: number): Promise<void> {
  if (!(cost > 0)) return;
  await prisma.$executeRaw`UPDATE FashionRun SET knowCostUsd = knowCostUsd + ${cost}, topicCostUsd = topicCostUsd + ${cost}, costUsd = costUsd + ${cost} WHERE id = ${runId}`;
}

export async function pauseRun(runId: string, reason: string): Promise<void> {
  await prisma.fashionRun.updateMany({ where: { id: runId, status: "running" }, data: { status: "paused", pauseReason: reason.slice(0, 1000) } });
}

export type Gate = { go: true } | { go: false; kind: "stop" | "wait"; reason: string };

/** Проверка перед каждым шагом статьи: прогон остановлен, на паузе или дошёл до потолка расхода. */
export async function runGate(runId: string): Promise<Gate> {
  const run = await prisma.fashionRun.findUnique({ where: { id: runId }, select: { status: true, costUsd: true, costCapUsd: true, pauseReason: true } });
  if (!run) return { go: true };
  if (run.status === "stopped") return { go: false, kind: "stop", reason: `${RUN_STOP_NOTE} кнопкой.` };
  if (run.status === "paused") return { go: false, kind: "wait", reason: run.pauseReason ?? "Прогон на паузе." };
  if (run.costCapUsd > 0 && run.costUsd >= run.costCapUsd) {
    const reason = `Потолок расхода на прогон $${run.costCapUsd.toFixed(2)}: потрачено $${run.costUsd.toFixed(4)}. Поднимите потолок и нажмите «Продолжить» или остановите прогон.`;
    await pauseRun(runId, reason);
    return { go: false, kind: "wait", reason };
  }
  return { go: true };
}

/** Кнопка «Остановить»: статьи в очереди сразу снимаются, пишущиеся останавливаются после текущего шага. */
export async function stopRun(runId: string): Promise<number> {
  const n = await prisma.fashionRun.updateMany({ where: { id: runId, status: { in: ["running", "paused"] } }, data: { status: "stopped", pauseReason: null, finishedAt: new Date() } });
  if (!n.count) return 0;
  const stopped = await prisma.fashionArticle.updateMany({ where: { runId, status: "pending" }, data: { status: "stopped", error: `${RUN_STOP_NOTE} кнопкой.`, finishedAt: new Date(), workerId: null, leaseUntil: null, retryAt: null } });
  await refreshRun(runId);
  return stopped.count;
}

/** Кнопка «Продолжить»: прогон снова идёт, снятые кнопкой статьи возвращаются в очередь с того шага, где встали. */
export async function resumeRun(runId: string, newCapUsd?: number): Promise<number> {
  const run = await prisma.fashionRun.findUnique({ where: { id: runId }, select: { status: true, costUsd: true, costCapUsd: true } });
  if (!run || !["paused", "stopped"].includes(run.status)) return 0;
  const cap = newCapUsd != null && Number.isFinite(newCapUsd) && newCapUsd > 0 ? newCapUsd : run.costCapUsd;
  if (run.costUsd >= cap) throw new Error(`Потолок расхода $${cap.toFixed(2)} уже достигнут (потрачено $${run.costUsd.toFixed(4)}): поднимите потолок.`);
  const back = await prisma.fashionArticle.updateMany({ where: { runId, status: "stopped", error: { startsWith: RUN_STOP_NOTE } }, data: { status: "pending", error: null, attempts: 0, retryAt: null, finishedAt: null } });
  await prisma.fashionRun.update({ where: { id: runId }, data: { status: "running", pauseReason: null, finishedAt: null, costCapUsd: cap } });
  await refreshRun(runId);
  return back.count;
}

