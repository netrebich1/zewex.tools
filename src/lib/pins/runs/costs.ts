import { prisma } from "@/lib/db";

/** Расход одного типа пинов, $: картинки ИИ, подготовка (промты ИИ-пинов; крючки и отбор фото Canvas), тексты пинов. */
export type EngineCost = { images: number; prompts: number; texts: number; total: number };

// Картинка gpt-image стоит «фиксированный выход + вход по длине промта»: вес одной = IMAGE_BASE_CHARS + длина промта.
const IMAGE_BASE_CHARS = 4300;

/**
 * Раскладка расхода прогона по типам пинов из журнала UsageLog. Журнал не хранит тип пина, поэтому:
 * картинки и промты делятся между ИИ-пинами и Pinora по объёму промтов; этап вызова определяется по времени задачи
 * (у прогона всегда одна активная задача); всё остальное (ключи, доски, заголовки и описания) — поровну на каждый пин.
 */
export async function runCostsByEngine(runId: string, counters: Array<{ engine: string; planned: number; withImage: number; withText: number }>): Promise<Record<string, EngineCost>> {
  const jobs = await prisma.pinJob.findMany({ where: { runId, stage: { in: ["prompts", "canvas"] } }, select: { stage: true, createdAt: true, finishedAt: true } });
  const sum = async (where: object) => (await prisma.usageLog.aggregate({ _sum: { costUsd: true }, where: { refId: runId, ...where } }))._sum.costUsd ?? 0;
  const stageSum = async (stage: string) => {
    const windows = jobs.filter((j) => j.stage === stage).map((j) => ({ createdAt: { gte: j.createdAt, ...(j.finishedAt ? { lte: j.finishedAt } : {}) } }));
    return windows.length ? sum({ OR: windows, slot: { capability: { not: "IMAGE" } } }) : 0;
  };
  const [all, images, prompts, canvas, volume] = await Promise.all([
    sum({}),
    sum({ slot: { capability: "IMAGE" } }),
    stageSum("prompts"),
    stageSum("canvas"),
    prisma.$queryRaw<Array<{ engine: string; cnt: bigint; chars: bigint | null }>>`
      SELECT engine, COUNT(*) AS cnt, CAST(SUM(CHAR_LENGTH(prompt)) AS SIGNED) AS chars
      FROM PinRunItem WHERE runId = ${runId} AND prompt <> '' AND engine IN ('OPENAI','PINORA') GROUP BY engine`,
  ]);
  const imageWeight = new Map(volume.map((v) => [v.engine as string, Number(v.cnt) * IMAGE_BASE_CHARS + Number(v.chars ?? 0)]));
  const promptWeight = new Map(volume.map((v) => [v.engine as string, Number(v.chars ?? 0)]));
  const share = (m: Map<string, number>, key: string) => {
    const t = [...m.values()].reduce((a, b) => a + b, 0);
    return t ? (m.get(key) ?? 0) / t : 0;
  };
  const textBase = counters.some((c) => c.withText) ? "withText" : "planned";
  const pinsTotal = counters.reduce((a, c) => a + c[textBase], 0);
  const common = Math.max(0, all - images - prompts - canvas);

  const out: Record<string, EngineCost> = {};
  for (const c of counters) {
    const img = images * share(imageWeight, c.engine);
    const prep = c.engine === "CANVAS" ? canvas : prompts * share(promptWeight, c.engine);
    const texts = pinsTotal ? (common * c[textBase]) / pinsTotal : 0;
    out[c.engine] = { images: img, prompts: prep, texts, total: img + prep + texts };
  }
  const rows = Object.values(out);
  const add = (k: keyof EngineCost) => rows.reduce((a, r) => a + r[k], 0);
  out.ALL = { images: add("images"), prompts: add("prompts"), texts: add("texts"), total: add("total") };
  return out;
}
