/** PinFin: пересчитать снимок денег Pinterest (то же делает воркер раз в час) и показать итоги по месяцам. `npx tsx scripts/projects/pinfin.ts [full] [kinds]`. */
import { loadPinFin, pinfinTick } from "@/lib/projects/pinfin";

(async () => {
  const t = Date.now();
  const r = await pinfinTick(process.argv.includes("full"));
  const d = (await loadPinFin())!;
  console.log(`месяцев ${r.months}, строк расхода ${r.costs}, строк дохода ${r.revs}, ${((Date.now() - t) / 1000).toFixed(1)} c`);
  const name = new Map(d.teams.map((x) => [x.id, x.name]));
  const sum = (a: { usd: number }[]) => a.reduce((s, x) => s + x.usd, 0);
  for (const m of d.months) {
    const c = d.costs.filter((x) => x.m === m), v = d.revs.filter((x) => x.m === m);
    console.log(`${m}: доход $${sum(v).toFixed(2)} · расход API $${sum(c).toFixed(2)} · из него без сайта $${sum(c.filter((x) => !x.site)).toFixed(2)} · вызовов без цены ${c.reduce((s, x) => s + x.noPrice, 0)}`);
    if (!process.argv.includes("kinds")) continue;
    const by = new Map<string, number>();
    for (const x of c) { const k = `${name.get(x.team) ?? "без команды"} / ${x.kind}`; by.set(k, (by.get(k) ?? 0) + x.usd); }
    for (const [k, u] of [...by].sort((a, b) => b[1] - a[1]).slice(0, 25)) console.log(`   ${k}: $${u.toFixed(2)}`);
  }
  if (process.argv.includes("clusters")) {
    const by = new Map<string, { rev: number; cost: number; pins: number; visits: number }>();
    const g = (k: string) => by.get(k) ?? by.set(k, { rev: 0, cost: 0, pins: 0, visits: 0 }).get(k)!;
    for (const c of d.cls ?? []) { g(c.cl).rev += c.usd; g(c.cl).visits += c.visits; }
    for (const c of d.costs) { if (c.tool === "articles" || c.tool === "blog") g(c.cl ?? "").cost += c.usd; else if (c.tool === "pins") g(c.cl ?? "").pins += c.usd; }
    console.log(`история страниц с ${d.histFrom}`);
    for (const [k, v] of [...by].sort((a, b) => b[1].rev - a[1].rev)) console.log(`   ${d.clTitles?.[k] ?? k}: визиты ${Math.round(v.visits)} · доход ~$${v.rev.toFixed(2)} · статьи $${v.cost.toFixed(2)} · пины $${v.pins.toFixed(2)}`);
  }
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
