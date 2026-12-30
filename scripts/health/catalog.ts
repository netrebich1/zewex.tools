/**
 * Справочник своих продуктов и добавок «Здоровья» (HlSettings.catalog, см. src/lib/health/catalog.ts).
 *   npx tsx scripts/health/catalog.ts                      — напечатать текущий справочник
 *   npx tsx scripts/health/catalog.ts файл.json            — записать справочник из файла ({ "items": [...] }), целиком
 *   npx tsx scripts/health/catalog.ts --recalc YYYY-MM-DD  — пересчитать по справочнику записи начиная с этого дня
 * Можно вместе: файл.json --recalc 2026-12-28. Пересчёт печатает, что изменилось, и итоги дней до и после.
 * Сам файл со значениями в репозиторий не кладётся: это личные данные.
 */
import { readFileSync } from "fs";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { cleanCatalog, fromCatalog } from "@/lib/health/catalog";

async function main() {
  const args = process.argv.slice(2);
  const ri = args.indexOf("--recalc");
  const from = ri >= 0 ? args[ri + 1] : null;
  const file = args.find((a, i) => !a.startsWith("--") && i !== ri + 1);
  if (ri >= 0 && (!from || !/^\d{4}-\d{2}-\d{2}$/.test(from))) throw new Error("--recalc YYYY-MM-DD");

  if (file) {
    const j = JSON.parse(readFileSync(file, "utf8")) as { items?: unknown };
    const items = cleanCatalog(j.items);
    if (!items.length) throw new Error("В файле нет годных строк items");
    await prisma.hlSettings.update({ where: { id: "main" }, data: { catalog: items as unknown as Prisma.InputJsonValue } });
    console.log(`Справочник записан: ${items.length} строк`);
  }
  const s = await prisma.hlSettings.findUniqueOrThrow({ where: { id: "main" } });
  const catalog = cleanCatalog(s.catalog);
  if (!file && !from) { console.log(JSON.stringify({ items: catalog }, null, 1)); return; }
  if (!from) return;

  const totals = async () => prisma.hlEntry.groupBy({ by: ["day"], where: { day: { gte: from }, kind: { in: ["food", "drink"] } }, _sum: { kcal: true, protein: true, fat: true, carbs: true }, orderBy: { day: "asc" } });
  const before = await totals();
  const entries = await prisma.hlEntry.findMany({ where: { day: { gte: from }, kind: { in: ["food", "drink", "supplement"] } }, orderBy: [{ day: "asc" }, { at: "asc" }] });
  let changed = 0;
  for (const e of entries) {
    const c = fromCatalog(catalog, e);
    if (!c) continue;
    const { micro, ...nums } = c.set;
    const same = Object.entries(nums).every(([k, v]) => (e as unknown as Record<string, unknown>)[k] === v) && (!micro || JSON.stringify(micro) === JSON.stringify(e.micro));
    if (same) continue;
    await prisma.hlEntry.update({ where: { id: e.id }, data: { ...nums, ...(micro ? { micro } : {}) } });
    changed++;
    console.log(`${e.day} ${e.title} ${e.amount ?? ""}${e.unit ?? ""}: ккал ${e.kcal ?? "—"} → ${nums.kcal ?? "—"}, белок ${e.protein ?? "—"} → ${nums.protein ?? "—"}${micro ? `, микро ${JSON.stringify(e.micro ?? {})} → ${JSON.stringify(micro)}` : ""} [${c.item.name}]`);
  }
  const after = await totals();
  console.log(`Изменено записей: ${changed}`);
  for (const a of after) {
    const b = before.find((x) => x.day === a.day);
    const r = (x: number | null | undefined) => Math.round(x ?? 0);
    console.log(`${a.day}: ккал ${r(b?._sum.kcal)} → ${r(a._sum.kcal)}, белок ${r(b?._sum.protein)} → ${r(a._sum.protein)}, жиры ${r(b?._sum.fat)} → ${r(a._sum.fat)}, углеводы ${r(b?._sum.carbs)} → ${r(a._sum.carbs)}`);
  }
}
main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exitCode = 1; }).finally(() => prisma.$disconnect());
