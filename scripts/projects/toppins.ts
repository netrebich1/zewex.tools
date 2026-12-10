/**
 * Вкладки «Топ пинов» и «Типы пинов» в таблицах CRM команд, на сервере с .env:
 * `npx tsx scripts/projects/toppins.ts` — перезаписать; `… dry [slug]` — показать итоги и первые строки;
 * `… reparse` — заново разобрать сырьё UplCapture с метками «…:top» (после правки разбора).
 */
import { prisma } from "@/lib/db";
import { buildTopTabs, matchTopPins, saveTopPins, topPinsTabTick } from "@/lib/projects/toppins";
import { refreshTplData } from "@/lib/projects/tplmade";

(async () => {
  if (process.argv[2] === "reparse") {
    const caps = await prisma.uplCapture.findMany({ where: { label: { contains: ":top" } }, orderBy: { createdAt: "asc" }, select: { pinSiteId: true, label: true, body: true } });
    for (const c of caps) console.log(c.pinSiteId.slice(0, 8), c.label, await saveTopPins(c.pinSiteId, c.label, c.body));
    return;
  }
  if (process.argv[2] === "match") { console.log("сверено строк:", await matchTopPins(process.argv[3] === "all")); return; }
  if (process.argv[2] === "made") { console.log("сайтов пересчитано:", await refreshTplData(true)); return; }
  if (process.argv[2] === "dry") {
    const b = await buildTopTabs(process.argv[3] || "zewex");
    if (!b) { console.log("нет данных"); return; }
    console.log(JSON.stringify(b.top[0]));
    for (const r of b.top.slice(2, 8)) console.log(JSON.stringify(r));
    for (const r of b.types.slice(1, 12)) console.log(JSON.stringify(r));
    return;
  }
  const r = await topPinsTabTick(true);
  console.log("OK:", r.written.join("; ") || "нечего писать");
  if (r.errors.length) { console.error("ERR", r.errors.join("\n")); process.exitCode = 1; }
})()
  .catch((e) => { console.error("ERR", e instanceof Error ? e.message : e); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());
