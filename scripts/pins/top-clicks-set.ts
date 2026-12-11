/** Набор ИИ-шаблонов «Топ по переходам» на женских сайтах (владелец 11.12.2026: «Да, собери пакет»). `dry` — показать; `go` — создать или обновить (повторный запуск ничего не дублирует). */
import { readFileSync } from "node:fs";
import { prisma } from "@/lib/db";
const fam = (f: string) => [1, 2, 3, 4, 5].map((n) => `${f}-${n}`);
const BASE = [...fam("big-type-minimal"), ...fam("frosted-glass-cover"), ...fam("typographic-hero"), ...fam("center-badge-quad")];
// Нишевые шаблоны (PinSet.meta.nicheStyles): статье этой ниши при квоте от 2 ИИ-пинов один пин — обязательно из них (lib/pins/plan/aiPlan.ts).
const NICHE: Record<string, string[]> = {
  hair: [...fam("peach-brushstroke"), ...fam("text-panel-split"), ...fam("color-block-split")],
  nails: [...fam("soft-luxury-clean-girl"), ...fam("khaki-outdoor"), ...fam("geometric-mosaic")],
};
const NAME = "Топ по переходам", OLD = "Топ по переходам + нишевые";
const SETS: Array<[string, string[]]> = [[NAME, BASE], ["нишевые hair", NICHE.hair], ["нишевые nails", NICHE.nails]];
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
  let created = 0, updated = 0, removed = 0, kept = 0;
  for (const w of women) {
    const set = await prisma.pinSet.findFirst({ where: { siteId: w.pinSiteId, name: NAME } });
    if (!set) { await prisma.pinSet.create({ data: { siteId: w.pinSiteId, name: NAME, topic: "", setKind: "ai", styleIds: BASE, pinCount: BASE.length, meta: { nicheStyles: NICHE } } }); created++; }
    else { await prisma.pinSet.update({ where: { id: set.id }, data: { styleIds: BASE, pinCount: BASE.length, meta: { nicheStyles: NICHE } } }); updated++; }
    // Старый второй набор (нишевые шаблоны шли на все статьи подряд) больше не нужен; убираем, только если им никто не пользовался.
    const old = await prisma.pinSet.findFirst({ where: { siteId: w.pinSiteId, name: OLD } });
    if (!old) continue;
    const site = await prisma.pinSite.findUnique({ where: { id: w.pinSiteId }, select: { recipe: true } });
    const used = JSON.stringify(site?.recipe ?? "").includes(old.id) || (await prisma.pinRunPage.count({ where: { pinSetId: old.id } })) > 0 || (await prisma.pinRun.findMany({ where: { siteId: w.pinSiteId, createdAt: { gte: old.createdAt } }, select: { settings: true } })).some((r) => JSON.stringify(r.settings ?? "").includes(old.id));
    if (used) kept++; else { await prisma.pinSet.delete({ where: { id: old.id } }); removed++; }
  }
  console.log(`создано ${created}, обновлено ${updated}; старый набор «${OLD}»: удалён на ${removed} сайтах, оставлен (используется) на ${kept}`);
  process.exit(0);
})();
