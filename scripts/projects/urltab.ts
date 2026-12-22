/**
 * Вкладки «URL» и «Возраст» в таблицах CRM команд, на сервере с .env:
 * `npx tsx scripts/projects/urltab.ts` — перезаписать; `… dry [slug]` — только показать итоги и первые строки.
 */
import { prisma } from "@/lib/db";
import { buildUrlTabs, urlTabTick } from "@/lib/projects/urltab";

(async () => {
  if (process.argv[2] === "dry") {
    const b = await buildUrlTabs(process.argv[3] || "zewex", process.argv[4] !== "nosync");
    if (!b) { console.log("нет данных"); return; }
    for (const t of b.tabs) {
      console.log(`\n== ${t.title}: ${t.values.length - 2}`, JSON.stringify(t.values[0]));
      for (const r of t.values.slice(2, 2 + (Number(process.argv[5]) || 6))) console.log(JSON.stringify(r));
    }
    if (process.argv[6] === "seasonal") for (const r of b.tabs[0].values.slice(2).filter((r) => String(r[15]).startsWith("сезонный")).slice(0, 40)) console.log("S", JSON.stringify([r[1], r[6], r[7], r[14]]));
    for (const r of b.age.slice(0, 12)) console.log(JSON.stringify(r));
    return;
  }
  const r = await urlTabTick(true);
  console.log("OK:", r.written.join("; ") || "нечего писать");
  if (r.errors.length) { console.error("ERR", r.errors.join("\n")); process.exitCode = 1; }
})()
  .catch((e) => { console.error("ERR", e instanceof Error ? e.message : e); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());
