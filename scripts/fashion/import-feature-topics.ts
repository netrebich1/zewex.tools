/**
 * Fashion генератор: загрузка тем по разбору фото в таблицу FashionFeatureTopic.
 * Файл собирается на ПК (keyword-data/features/match.py → feature-topics.json: { uk: [...], cs: [...] }) и кладётся на сервер:
 *   /var/www/zewex_tools_usr/data/fashion-bank/keys/feature-topics.json
 * Запуск: sudo -u zewex_tools_usr -H npx tsx --env-file=.env scripts/fashion/import-feature-topics.ts <teamId> [файл]
 * Прежние строки команды заменяются новыми (таблица — расчёт, а не данные пользователей).
 */
import fs from "node:fs";
import { prisma } from "@/lib/db";

type Row = { vertical: string; ids: string[]; key: string; volume: number; sum: number; photos_free: number; articles: number; generic?: boolean; alts?: unknown[] };

async function main() {
  const teamId = process.argv[2];
  if (!teamId) throw new Error("укажите teamId");
  const file = process.argv[3] || `${process.env.FASHION_BANK_DIR || "/var/www/zewex_tools_usr/data/fashion-bank"}/keys/feature-topics.json`;
  const all = JSON.parse(fs.readFileSync(file, "utf8")) as Record<string, Row[]>;
  for (const [lang, rows] of Object.entries(all)) {
    const data = rows.filter((r) => r.key && r.ids?.length).map((r) => ({ teamId, lang, vertical: r.vertical, features: r.ids.join("+").slice(0, 160), key: String(r.key).slice(0, 190), volume: Math.round(r.volume || 0), sumVolume: Math.round(r.sum || 0), photos: Math.round(r.photos_free || 0), articles: Math.round(r.articles || 0), generic: !!r.generic, alts: (r.alts ?? []) as object }));
    await prisma.$transaction([prisma.fashionFeatureTopic.deleteMany({ where: { teamId, lang } }), prisma.fashionFeatureTopic.createMany({ data, skipDuplicates: true })]);
    console.log(`${lang}: тем ${data.length}, статей ${data.reduce((a, r) => a + r.articles, 0)}`);
  }
}
main().catch((e) => { console.error(e); process.exit(1); }).finally(() => prisma.$disconnect());
