import { prisma } from "@/lib/db";

export type DayTotals = { kcal: number; protein: number; fat: number; carbs: number; items: number; estimates: number };

const eats = { kind: { in: ["food", "drink"] } };

export async function dayTotals(day: string): Promise<DayTotals> {
  const [sum, estimates] = await Promise.all([
    prisma.hlEntry.aggregate({ where: { day, ...eats }, _sum: { kcal: true, protein: true, fat: true, carbs: true }, _count: true }),
    prisma.hlEntry.count({ where: { day, ...eats, estimate: true } }),
  ]);
  return { kcal: sum._sum.kcal ?? 0, protein: sum._sum.protein ?? 0, fat: sum._sum.fat ?? 0, carbs: sum._sum.carbs ?? 0, items: sum._count, estimates };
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

export async function lastWeightBefore(at: Date) {
  return prisma.hlEntry.findFirst({ where: { kind: "weight", at: { lt: at } }, orderBy: { at: "desc" }, select: { amount: true, day: true } });
}
