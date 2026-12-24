/**
 * Журнал тестов по монетизации («CRM Pinterest → Тесты», PrjMonTest) из консоли.
 *   npx tsx scripts/projects/mon-tests.ts                    — список тестов с цифрами «до» и «после»
 *   npx tsx scripts/projects/mon-tests.ts import <файл.json> — завести / обновить тесты (ключ — num); базу за 30 дней до правки
 *                                                              считает сам и замораживает, если она ещё не записана
 *   npx tsx scripts/projects/mon-tests.ts freeze             — заморозить «после» там, где прошли все 14 дней
 *   npx tsx scripts/projects/mon-tests.ts result <num> <текст> — записать вывод по тесту
 * Файл: [{ num, day, site, network: ezoic|adsense|control, title, before?, after?, verify?, rollback?, checkDay?, result? }].
 * Тот же журнал ведётся во вкладке «Тесты по монетизации» таблицы Pinterest CRM — вносить в оба места.
 */
import { readFileSync } from "node:fs";
import { prisma } from "@/lib/db";
import { MON_AFTER_DAYS, loadMonTests, monAfter, monBase } from "@/lib/projects/montests";

const f2 = (n: number | null | undefined) => (n == null ? "—" : n.toFixed(2));

async function main() {
  const [cmd, a, ...rest] = process.argv.slice(2);
  if (cmd === "import") {
    const list = JSON.parse(readFileSync(a, "utf8")) as Record<string, unknown>[];
    for (const t of list) {
      const s = (k: string) => (t[k] == null || t[k] === "" ? null : String(t[k]));
      const data = { day: String(t.day), site: String(t.site), network: String(t.network), title: String(t.title), before: s("before"), after: s("after"), verify: s("verify"), rollback: s("rollback"), checkDay: s("checkDay") };
      const num = Number(t.num);
      const row = await prisma.prjMonTest.upsert({ where: { num }, create: { num, ...data, result: s("result") }, update: { ...data, ...(s("result") ? { result: s("result") } : {}) } });
      if (row.baseVisits == null) {
        const b = await monBase(row.site, row.day);
        if (b.visits > 0) await prisma.prjMonTest.update({ where: { num }, data: { baseDays: b.days, baseVisits: b.visits, baseEz: b.ez, baseAds: b.ads } });
        console.log(`${num} ${row.site}: база ${b.days} дн., визитов ${b.visits}, Ezoic $${f2(b.ez)}, AdSense $${f2(b.ads)}`);
      }
    }
    console.log(`готово: ${list.length}`);
  } else if (cmd === "freeze") {
    for (const t of await prisma.prjMonTest.findMany({ where: { aftVisits: null } })) {
      const x = await monAfter(t.site, t.day);
      if (x.days < MON_AFTER_DAYS) continue;
      await prisma.prjMonTest.update({ where: { num: t.num }, data: { aftDays: x.days, aftVisits: x.visits, aftEz: x.ez, aftAds: x.ads } });
      console.log(`${t.num} ${t.site}: «после» заморожено`);
    }
  } else if (cmd === "result") {
    await prisma.prjMonTest.update({ where: { num: Number(a) }, data: { result: rest.join(" ") } });
    console.log(`${a}: вывод записан`);
  } else {
    const d = await loadMonTests();
    for (const g of [...d.groups, ...d.controls]) {
      console.log(`${g.control ? "К" : " "} ${g.site.padEnd(26)} ${g.day} | до ${f2(g.base?.total)} (Ez ${f2(g.base?.ez)} + Ads ${f2(g.base?.ads)}, ${g.base?.visits ?? 0} виз.) | после ${f2(g.aft?.total)} (${g.aft?.days ?? 0} дн.) | ${g.pct == null ? "—" : g.pct.toFixed(1) + "%"} | сверх контроля ${g.net == null ? "—" : g.net.toFixed(1)} | тесты ${g.tests.map((t) => t.num).join(",")}`);
    }
    console.log(`контроль: ${d.controlPct == null ? "—" : d.controlPct.toFixed(1) + "%"}; последний день Ezoic ${d.lastDay}`);
  }
}
main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exitCode = 1; }).finally(() => prisma.$disconnect());
