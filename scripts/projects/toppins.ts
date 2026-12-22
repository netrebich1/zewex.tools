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
  if (process.argv[2] === "result") {
    // Итог вкладки «Результат» текстом: типы, затем семейства (N строк, по умолчанию 60). Третий аргумент — группа ниши (Hair, Outfits…).
    const { loadResult } = await import("@/lib/projects/tplresult");
    const r = await loadResult("all"), g = process.argv[4] || "";
    if (!r) { console.log("результата нет"); return; }
    console.log(JSON.stringify({ days: r.days, sites: r.sites, live: r.live, hits: r.hits, strong: r.strong, clicks: r.clicks, groups: r.groups, families: r.rows.length }));
    for (const t of r.types) console.log("ТИП", t.type, JSON.stringify({ live: t.live, hits: t.hits, exp: t.exp, lift: t.lift, lo: t.lo, hi: t.hi, clicks: t.clicks, expClicks: t.expClicks, v: t.verdict, sites: t.sites }));
    const cnt: Record<string, number> = {}; for (const x of r.rows) cnt[x.verdict] = (cnt[x.verdict] ?? 0) + 1; console.log("вердикты", JSON.stringify(cnt));
    const rows = g ? r.rows.map((x) => ({ x, s: x.groups.find((q) => q.group === g) })).filter((q) => q.s).sort((a, b) => (b.s!.lo ?? -1) - (a.s!.lo ?? -1) || b.s!.hits - a.s!.hits).map((q) => ({ ...q.x, ...q.s! })) : r.rows;
    for (const x of rows.slice(0, Number(process.argv[3]) || 60)) console.log([x.type, x.family, `live ${x.live}`, `hits ${x.hits}/${x.strong}`, `exp ${x.exp}`, `lift ${x.lift} [${x.lo}–${x.hi}]`, `clicks ${x.clicks}/${x.expClicks}`, `sites ${x.sitesHit}/${x.sites}`, x.verdict, x.seasonal, x.where, `best ${x.bestShare}%`].join(" | "));
    return;
  }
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
