/**
 * Разовая сверка «план/факт» заливки за N дней по всем аккаунтам (см. src/lib/uploader/fact.ts).
 *   npx tsx scripts/uploader/fact.ts --days 30            — сверить и записать факт в задания, вывести итог
 *   npx tsx scripts/uploader/fact.ts --days 30 --report   — только итог по уже записанному факту
 */
import { prisma } from "@/lib/db";
import { checkAccountTasks, type UplFact } from "@/lib/uploader/fact";

const arg = (k: string) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : undefined; };
const days = Number(arg("--days") ?? 30);
const reportOnly = process.argv.includes("--report");

(async () => {
  const since = new Date(Date.now() - days * 86_400_000);
  const tasks = await prisma.uplTask.findMany({ where: { phase: "upload", status: "DONE", finishedAt: { gte: since } }, select: { id: true, pinSiteId: true, day: true, rows: true, finishedAt: true, pinIds: true, result: true }, orderBy: { finishedAt: "asc" } });
  const accs = await prisma.uplAccount.findMany({ where: { pinSiteId: { in: [...new Set(tasks.map((t) => t.pinSiteId))] } }, select: { pinSiteId: true, pinUsername: true } });
  const sites = await prisma.pinSite.findMany({ where: { id: { in: accs.map((a) => a.pinSiteId) } }, select: { id: true, name: true, team: { select: { name: true } } } });
  const siteBy = new Map(sites.map((s) => [s.id, s]));
  if (!reportOnly) {
    let i = 0;
    for (const a of accs) {
      i++;
      const mine = tasks.filter((t) => t.pinSiteId === a.pinSiteId);
      if (!a.pinUsername) { console.log(`${i}/${accs.length} ${siteBy.get(a.pinSiteId)?.name}: нет имени аккаунта`); continue; }
      const n = await checkAccountTasks(a.pinUsername, mine);
      console.log(`${i}/${accs.length} ${siteBy.get(a.pinSiteId)?.name}: сверено ${n} из ${mine.length}`);
    }
  }
  // Итог: по командам и дням, и список сайт×день с потерей >10%.
  const fresh = await prisma.uplTask.findMany({ where: { id: { in: tasks.map((t) => t.id) } }, select: { pinSiteId: true, day: true, rows: true, result: true } });
  const best = new Map<string, { site: string; team: string; day: string; plan: number; fact: number }>();
  for (const t of fresh) {
    const f = (t.result as { fact?: UplFact } | null)?.fact; if (!f || f.found < 0) continue;
    const s = siteBy.get(t.pinSiteId); const k = `${t.pinSiteId}|${t.day}`; const cur = best.get(k);
    const v = { site: s?.name ?? "?", team: s?.team?.name ?? "?", day: t.day, plan: Math.max(t.rows ?? 0, f.total), fact: f.found };
    if (!cur || v.fact > cur.fact) best.set(k, v);
  }
  const rows = [...best.values()];
  const byTeam = new Map<string, { plan: number; fact: number; days: number; bad: number }>();
  for (const r of rows) { const c = byTeam.get(r.team) ?? byTeam.set(r.team, { plan: 0, fact: 0, days: 0, bad: 0 }).get(r.team)!; c.plan += r.plan; c.fact += r.fact; c.days++; if (r.fact < r.plan * 0.9) c.bad++; }
  console.log("\nКОМАНДА | сайто-дней | план | факт | % | дней с потерей >10%");
  for (const [t, c] of byTeam) console.log(`${t} | ${c.days} | ${c.plan} | ${c.fact} | ${Math.round((c.fact / Math.max(1, c.plan)) * 100)}% | ${c.bad}`);
  const byTD = new Map<string, { plan: number; fact: number; bad: number }>();
  for (const r of rows) { const k = `${r.team}|${r.day}`; const c = byTD.get(k) ?? byTD.set(k, { plan: 0, fact: 0, bad: 0 }).get(k)!; c.plan += r.plan; c.fact += r.fact; if (r.fact < r.plan * 0.9) c.bad++; }
  console.log("\nПО ДНЯМ (команда день: факт/план, сайтов с потерей)");
  for (const [k, c] of [...byTD].sort()) console.log(`${k}: ${c.fact}/${c.plan} (${Math.round((c.fact / Math.max(1, c.plan)) * 100)}%), с потерей ${c.bad}`);
  console.log("\nПОТЕРИ >10% (команда сайт день план факт)");
  for (const r of rows.filter((x) => x.fact < x.plan * 0.9).sort((a, b) => (a.team + a.day + a.site).localeCompare(b.team + b.day + b.site))) console.log(`${r.team} ${r.site} ${r.day} ${r.plan} ${r.fact}`);
  await prisma.$disconnect(); process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
