/**
 * Разовый перенос истории владельца из другого приложения (итоги дней питания и взвешивания).
 * Сами данные в репозиторий не кладутся: файл передаётся на сервер отдельно.
 *   npx tsx scripts/health/import-history.ts путь/к/history.json
 * history.json: { label: "FatSecret", food: [[день, ккал, жиры, белок, углеводы], ...], weight: [[день, кг], ...] }
 * Повторный запуск заменяет прежний перенос (записи с source = "import").
 */
import { readFileSync } from "fs";
import { prisma } from "@/lib/db";

const id = (p: string, day: string) => `${p}-0000-0000-0000-${day.replace(/-/g, "")}0000`; // 36 символов
const isDay = (d: unknown): d is string => typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d);

async function main() {
  const file = process.argv[2];
  if (!file) throw new Error("Укажите путь к history.json");
  const h = JSON.parse(readFileSync(file, "utf8")) as { label?: string; food?: [string, number, number, number, number][]; weight?: [string, number][] };
  const label = (h.label || "Перенос").slice(0, 40);
  const food = (h.food ?? []).filter((r) => isDay(r[0]) && r[1] > 0);
  const weight = (h.weight ?? []).filter((r) => isDay(r[0]) && r[1] > 30 && r[1] < 300);
  const raw = `Перенос: ${label}`;
  const del = await prisma.hlEntry.deleteMany({ where: { source: "import" } });
  const res = await prisma.hlEntry.createMany({
    data: [
      ...food.map(([day, kcal, fat, protein, carbs]) => ({ day, at: new Date(`${day}T18:00:00Z`), kind: "food", title: kcal < 1000 ? `${label}: итог дня (неполный день)` : `${label}: итог дня`, kcal, protein, fat, carbs, estimate: false, source: "import", msgId: id("imfood00", day), raw })),
      ...weight.map(([day, kg]) => ({ day, at: new Date(`${day}T06:00:00Z`), kind: "weight", title: `Вес (${label})`, amount: kg, unit: "кг", estimate: false, source: "import", msgId: id("imweight", day), raw })),
    ],
  });
  console.log(`removed ${del.count}, imported ${res.count} (food days ${food.length}, weights ${weight.length})`);
}
main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); }).finally(() => prisma.$disconnect());
