/**
 * Исправление записей дневника «Здоровья» ежедневным разбором: уточнить порцию и калории, дописать качество еды и микроэлементы.
 *   npx tsx scripts/health/fix.ts файл.json
 * JSON: { "entries": [ { "id": "<id записи>", "set": { "title"?, "amount"?, "unit"?, "kcal"?, "protein"?, "fat"?, "carbs"?,
 *         "sugar"?, "fastCarbs"?, "fiber"?, "satFat"?, "proteinFull"?, "quality"?: "whole|processed|junk",
 *         "basis"?: "weighed|label|photo|typical", "estimate"?: boolean, "micro"?: { vitD, vitC, b12, calcium, iron, magnesium, potassium, zinc, omega3, sodium } },
 *         "why"?: "почему изменено" } ] }
 * Меняются только перечисленные поля; запись помечается checked. Удалять и создавать записи скрипт не умеет.
 */
import { readFileSync } from "fs";
import { prisma } from "@/lib/db";
import { cleanMicro, isBasis, isQuality } from "@/lib/health/nutrients";

const NUM = ["amount", "kcal", "protein", "fat", "carbs", "sugar", "fastCarbs", "fiber", "satFat", "proteinFull"] as const;
const MAX: Record<string, number> = { amount: 5000, kcal: 5000, protein: 400, fat: 400, carbs: 800, sugar: 500, fastCarbs: 800, fiber: 150, satFat: 200, proteinFull: 400 };

async function main() {
  const file = process.argv[2];
  if (!file) throw new Error("Укажите файл: npx tsx scripts/health/fix.ts файл.json");
  const j = JSON.parse(readFileSync(file, "utf8")) as { entries?: { id?: string; set?: Record<string, unknown>; why?: string }[] };
  const list = Array.isArray(j.entries) ? j.entries : [];
  if (!list.length) throw new Error("В файле нет entries");
  if (list.length > 200) throw new Error("Слишком много записей за один раз (больше 200)");
  let changed = 0;
  for (const it of list) {
    if (!it.id || !it.set) { console.log("skip: нет id или set"); continue; }
    const e = await prisma.hlEntry.findUnique({ where: { id: it.id } });
    if (!e) { console.log("skip: записи нет", it.id); continue; }
    const data: Record<string, unknown> = { checked: true };
    for (const k of NUM) {
      const v = it.set[k];
      if (v == null) continue;
      if (typeof v !== "number" || !Number.isFinite(v) || v < 0 || v > MAX[k]) throw new Error(`${it.id}: ${k} вне разумных границ (0–${MAX[k]})`);
      data[k] = Math.round(v * 10) / 10;
    }
    if (typeof it.set.title === "string" && it.set.title.trim()) data.title = it.set.title.trim().slice(0, 300);
    if (typeof it.set.unit === "string" && it.set.unit.trim()) data.unit = it.set.unit.trim().slice(0, 12);
    if (it.set.quality != null) { if (!isQuality(it.set.quality)) throw new Error(`${it.id}: quality — whole, processed или junk`); data.quality = it.set.quality; }
    if (it.set.basis != null) { if (!isBasis(it.set.basis)) throw new Error(`${it.id}: basis — weighed, label, photo или typical`); data.basis = it.set.basis; }
    if (typeof it.set.estimate === "boolean") data.estimate = it.set.estimate;
    if (it.set.micro != null) { const m = cleanMicro(it.set.micro); if (m) data.micro = m; }
    await prisma.hlEntry.update({ where: { id: e.id }, data });
    changed++;
    const kcal = data.kcal != null && data.kcal !== e.kcal ? ` ккал ${e.kcal ?? "—"} → ${data.kcal}` : "";
    console.log(`fixed ${e.day} «${e.title}»${kcal}${it.why ? ` (${it.why})` : ""}`);
  }
  console.log("changed", changed, "of", list.length);
}
main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); }).finally(() => prisma.$disconnect());
