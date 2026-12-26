/**
 * Fashion генератор: загрузка ключей тем по странам в таблицу FashionKey (частоты SEMrush, базы ua и cz).
 * Файл данных собирается на ПК из выгрузок (keyword-data/ukraine и keyword-data/czech) и кладётся на сервер рядом с банками:
 *   /var/www/zewex_tools_usr/data/fashion-bank/keys/fashion-keys.json — [{ lang, vertical, core, key, volume, volumeAlt, alts, tails, source }]
 * Запуск: cd /var/www/zewex_tools_usr/data/app && sudo -u zewex_tools_usr -H npx tsx --env-file=.env scripts/fashion/import-keys.ts [путь к файлу]
 * Строки обновляются по (язык, тематика, ядро); старые строки не удаляются.
 */
import fs from "node:fs";
import { prisma } from "@/lib/db";

type Row = { lang: string; vertical: string; core: string; key: string; volume: number; volumeAlt: number; alts: unknown[]; tails: unknown[]; source: string };

async function main() {
  const file = process.argv[2] || `${process.env.FASHION_BANK_DIR || "/var/www/zewex_tools_usr/data/fashion-bank"}/keys/fashion-keys.json`;
  const rows = JSON.parse(fs.readFileSync(file, "utf8")) as Row[];
  let n = 0;
  for (const r of rows) {
    if (!r.lang || !r.vertical || !r.core || !r.key) continue;
    const data = { key: String(r.key).slice(0, 190), volume: Math.round(Number(r.volume) || 0), volumeAlt: Math.round(Number(r.volumeAlt) || 0), alts: (r.alts ?? []) as object, tails: (r.tails ?? []) as object, source: String(r.source ?? "").slice(0, 40) };
    await prisma.fashionKey.upsert({ where: { lang_vertical_core: { lang: r.lang, vertical: r.vertical, core: r.core.slice(0, 190) } }, update: data, create: { lang: r.lang, vertical: r.vertical, core: r.core.slice(0, 190), ...data } });
    n++;
  }
  const stat = await prisma.fashionKey.groupBy({ by: ["lang"], _count: { _all: true }, _sum: { volume: true } });
  console.log(`загружено строк: ${n}`);
  for (const s of stat) console.log(`${s.lang}: тем ${s._count._all}, сумма частот ${s._sum.volume}`);
}
main().catch((e) => { console.error(e); process.exit(1); }).finally(() => prisma.$disconnect());
