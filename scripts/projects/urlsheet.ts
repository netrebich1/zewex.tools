/**
 * Учёт URL статей по сайтам в таблице CRM команды (вкладка = домен), на сервере с .env:
 * `npx tsx scripts/projects/urlsheet.ts` — дописать недостающее; `… dry` — только показать, сколько строк по сайтам и типам.
 */
import { prisma } from "@/lib/db";
import { collectTeamUrls, teamUrlSheetTick } from "@/lib/projects/urlsheet";

(async () => {
  if (process.argv[2] === "dry") {
    const by = await collectTeamUrls(process.argv[3] || "pinora");
    for (const [d, rows] of [...by].sort((a, b) => a[0].localeCompare(b[0]))) {
      const types: Record<string, number> = {};
      for (const r of rows) types[r.type || "—"] = (types[r.type || "—"] ?? 0) + 1;
      console.log(d, rows.length, JSON.stringify(types));
    }
    return;
  }
  const r = await teamUrlSheetTick(true);
  console.log(`OK: строк +${r.written}, новых вкладок ${r.tabs}`);
  if (r.errors.length) { console.error("ERR", r.errors.join("\n")); process.exitCode = 1; }
})()
  .catch((e) => { console.error("ERR", e instanceof Error ? e.message : e); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());
