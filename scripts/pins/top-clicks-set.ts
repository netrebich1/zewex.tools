/** Набор ИИ-шаблонов «Топ по переходам» на женских сайтах (владелец 11.12.2026: «Да, собери пакет»). `dry` — показать; `go` — создать (повторный запуск ничего не дублирует). */
import { readFileSync } from "node:fs";
import { prisma } from "@/lib/db";
const fam = (f: string) => [1, 2, 3, 4, 5].map((n) => `${f}-${n}`);
const SETS: Array<[string, string[]]> = [
  ["Топ по переходам", [...fam("big-type-minimal"), ...fam("frosted-glass-cover"), ...fam("typographic-hero"), ...fam("center-badge-quad")]],
  ["Топ по переходам + нишевые", [...fam("big-type-minimal"), ...fam("frosted-glass-cover"), ...fam("typographic-hero"), ...fam("center-badge-quad"), ...fam("peach-brushstroke"), ...fam("khaki-outdoor"), ...fam("soft-luxury-clean-girl")]],
];
(async () => {
  const raw = JSON.parse(readFileSync("src/data/pins/ai-styles.json", "utf8"));
  const known = new Set((Array.isArray(raw) ? raw : raw.styles ?? Object.values(raw).flat()).map((x: any) => x?.id));
  for (const [name, ids] of SETS) console.log(name, ids.length, "нет в каталоге:", ids.filter((i) => !known.has(i)).join(",") || "—");
  const made = await prisma.prjTplMade.groupBy({ by: ["pinSiteId", "site", "kind"] });
  const women = made.filter((m) => m.kind === "Женские");
  console.log("женских сайтов:", women.length);
  const one = await prisma.pinSet.findMany({ where: { siteId: women[0].pinSiteId }, select: { name: true, setKind: true, pinCount: true, topic: true, meta: true } });
  console.log("наборы на", women[0].site, JSON.stringify(one).slice(0, 700));
  if (process.argv[2] !== "go") { process.exit(0); }
  let n = 0;
  for (const w of women) for (const [name, ids] of SETS) {
    if (await prisma.pinSet.findFirst({ where: { siteId: w.pinSiteId, name } })) continue;
    await prisma.pinSet.create({ data: { siteId: w.pinSiteId, name, topic: "", setKind: "ai", styleIds: ids, pinCount: ids.length } });
    n++;
  }
  console.log("создано наборов:", n, "| сайты:", women.map((w) => w.site).join(", "));
  process.exit(0);
})();
