// Отметка `wpMediaGoneAt` по журналам прошлых ручных уборок (17.12 и 28.12.2026): пины, чьи картинки уже удалены с сайтов,
// автоуборка (lib/pins/wp/mediaCleanup.ts) не должна проверять заново. Запуск: npx tsx scripts/pins/media-gone-backfill.ts [папка журналов]
import { readdirSync, readFileSync } from "fs";
import { prisma } from "@/lib/db";

const dir = process.argv[2] || "/var/www/zewex_tools_usr/data/wpdel-logs";

async function main() {
  const gone = new Map<string, Date>();
  for (const f of readdirSync(dir).filter((x) => x.endsWith(".tsv"))) {
    for (const line of readFileSync(`${dir}/${f}`, "utf8").split("\n")) {
      const c = line.split("\t");
      if (c.length < 7 || (c[6] !== "deleted" && c[6] !== "missing")) continue;
      const at = new Date(c[0]);
      if (!c[1] || Number.isNaN(at.getTime())) continue;
      gone.set(c[1], at);
    }
  }
  console.log("в журналах удалённых картинок:", gone.size);
  const byDay = new Map<string, string[]>();
  for (const [id, at] of gone) { const d = at.toISOString().slice(0, 13); byDay.set(d, [...(byDay.get(d) || []), id]); }
  let marked = 0;
  for (const [hour, ids] of byDay) {
    const at = new Date(hour + ":00:00.000Z");
    for (let i = 0; i < ids.length; i += 1000) {
      const r = await prisma.pinRunItem.updateMany({ where: { id: { in: ids.slice(i, i + 1000) }, wpMediaGoneAt: null }, data: { wpMediaGoneAt: at } });
      marked += r.count;
    }
  }
  console.log("отмечено пинов:", marked);
}
main().catch((e) => { console.error(String(e).slice(0, 1500)); process.exitCode = 1; }).finally(() => prisma.$disconnect());
