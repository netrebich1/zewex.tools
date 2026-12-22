/** CRM Pinterest: пересчитать сводку (то же делает воркер раз в 15 минут) и показать итог. `npx tsx scripts/projects/crm.ts [signals]`. */
import { crmTick, loadCrm } from "@/lib/projects/crm";

(async () => {
  const t = Date.now();
  const r = await crmTick();
  const d = (await loadCrm())!;
  console.log(`сайтов ${r.sites}, сигналов ${r.signals}, ${((Date.now() - t) / 1000).toFixed(1)} c, сегодня ${d.today}`);
  for (const tm of d.teams) console.log(`${tm.name}: сайтов ${tm.sites} · Метрика до ${tm.mDay || "—"} · доход до ${tm.rDay || "—"} · Pinterest до ${tm.pDay || "—"}`);
  if (process.argv[2] === "signals") for (const s of d.signals) console.log(`[${s.sev}/${s.group}] ${s.team} ${s.site} — ${s.text}`);
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
