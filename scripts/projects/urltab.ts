/**
 * Вкладки «URL» и «Возраст» в таблицах CRM команд, на сервере с .env:
 * `npx tsx scripts/projects/urltab.ts` — перезаписать; `… dry [slug]` — только показать итоги и первые строки.
 */
import { prisma } from "@/lib/db";
import { buildUrlTabs, urlTabTick } from "@/lib/projects/urltab";

(async () => {
  if (process.argv[2] === "dry") {
    const b = await buildUrlTabs(process.argv[3] || "zewex");
    if (!b) { console.log("нет данных"); return; }
    console.log(JSON.stringify(b.url[0]));
    for (const r of b.url.slice(2, 10)) console.log(JSON.stringify(r));
    console.log("строк", b.url.length - 2, "обновить пины", b.refresh);
    for (const r of b.age.slice(0, 14)) console.log(JSON.stringify(r));
    return;
  }
  const r = await urlTabTick(true);
  console.log("OK:", r.written.join("; ") || "нечего писать");
  if (r.errors.length) { console.error("ERR", r.errors.join("\n")); process.exitCode = 1; }
})()
  .catch((e) => { console.error("ERR", e instanceof Error ? e.message : e); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());
