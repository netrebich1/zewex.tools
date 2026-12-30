import { prisma } from "@/lib/db";

export type DayTotals = { kcal: number; protein: number; fat: number; carbs: number; sugar: number | null; fastCarbs: number | null; fiber: number | null; items: number; estimates: number; estKcal: number };

const eats = { kind: { in: ["food", "drink"] } };

export async function dayTotals(day: string): Promise<DayTotals> {
  const [sum, estimates] = await Promise.all([
    prisma.hlEntry.aggregate({ where: { day, ...eats }, _sum: { kcal: true, protein: true, fat: true, carbs: true, sugar: true, fastCarbs: true, fiber: true }, _count: true }),
    // Оценка веса у кофе и воды итог дня не меняет: считаем только записи от 15 ккал.
    prisma.hlEntry.aggregate({ where: { day, ...eats, estimate: true, kcal: { gte: 15 } }, _sum: { kcal: true }, _count: true }),
  ]);
  return { kcal: sum._sum.kcal ?? 0, protein: sum._sum.protein ?? 0, fat: sum._sum.fat ?? 0, carbs: sum._sum.carbs ?? 0, sugar: sum._sum.sugar, fastCarbs: sum._sum.fastCarbs, fiber: sum._sum.fiber, items: sum._count, estimates: estimates._count, estKcal: estimates._sum.kcal ?? 0 };
}

/** Итоги по дням за период: калории и БЖУ, последний вес дня. */
export async function daysSummary(from: string, to: string) {
  const [food, weights] = await Promise.all([
    prisma.hlEntry.groupBy({ by: ["day"], where: { day: { gte: from, lte: to }, ...eats }, _sum: { kcal: true, protein: true, fat: true, carbs: true }, _count: true }),
    prisma.hlEntry.findMany({ where: { day: { gte: from, lte: to }, kind: "weight" }, orderBy: { at: "asc" }, select: { day: true, amount: true } }),
  ]);
  const map = new Map<string, { kcal: number; protein: number; fat: number; carbs: number; items: number; weight: number | null }>();
  for (const f of food) map.set(f.day, { kcal: f._sum.kcal ?? 0, protein: f._sum.protein ?? 0, fat: f._sum.fat ?? 0, carbs: f._sum.carbs ?? 0, items: f._count, weight: null });
  for (const w of weights) {
    const row = map.get(w.day) ?? { kcal: 0, protein: 0, fat: 0, carbs: 0, items: 0, weight: null };
    row.weight = w.amount;
    map.set(w.day, row);
  }
  return map;
}

export type WhoopDay = { recovery: number | null; hrv: number | null; rhr: number | null; sleepMin: number | null; sleepPerf: number | null; strain: number | null; kcal: number | null; workouts: { sport: string | null; minutes: number | null; strain: number | null; avgHr: number | null; kcal: number | null }[] };

/** Whoop по дням за период: восстановление, главный сон (не дневной), нагрузка суток и тренировки. */
export async function whoopDays(from: string, to: string): Promise<Map<string, WhoopDay>> {
  const rows = await prisma.hlWhoop.findMany({ where: { day: { gte: from, lte: to } }, orderBy: { start: "asc" }, select: { kind: true, day: true, start: true, end: true, strain: true, recovery: true, hrv: true, rhr: true, sleepMin: true, sleepPerf: true, nap: true, sport: true, avgHr: true, kcal: true } });
  const map = new Map<string, WhoopDay>();
  const get = (d: string) => { let x = map.get(d); if (!x) { x = { recovery: null, hrv: null, rhr: null, sleepMin: null, sleepPerf: null, strain: null, kcal: null, workouts: [] }; map.set(d, x); } return x; };
  for (const r of rows) {
    const d = get(r.day);
    if (r.kind === "recovery") { d.recovery = r.recovery; d.hrv = r.hrv; d.rhr = r.rhr; }
    else if (r.kind === "cycle") { d.strain = r.strain; d.kcal = r.kcal; }
    else if (r.kind === "sleep" && !r.nap && (r.sleepMin ?? 0) >= (d.sleepMin ?? 0)) { d.sleepMin = r.sleepMin; d.sleepPerf = r.sleepPerf; }
    else if (r.kind === "workout") d.workouts.push({ sport: r.sport, minutes: r.end ? Math.round((r.end.getTime() - r.start.getTime()) / 60_000) : null, strain: r.strain, avgHr: r.avgHr, kcal: r.kcal });
  }
  return map;
}

export async function lastWeightBefore(at: Date) {
  return prisma.hlEntry.findFirst({ where: { kind: "weight", at: { lt: at } }, orderBy: { at: "desc" }, select: { amount: true, day: true } });
}
