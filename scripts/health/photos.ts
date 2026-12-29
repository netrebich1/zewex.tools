/**
 * Фото еды за день для пересмотра порций ежедневным разбором: скачивает из Telegram снимки, которые владелец присылал боту.
 *   npx tsx scripts/health/photos.ts YYYY-MM-DD папка
 * В папку кладёт <msgId>.jpg и печатает JSON: [{ msgId, file, entries: [{ id, title, amount, unit, kcal }] }].
 * Telegram хранит файлы ограниченное время: старое фото может не скачаться, тогда оно в списке с error.
 */
import { mkdirSync, writeFileSync } from "fs";
import { join } from "path";
import { prisma } from "@/lib/db";
import { decryptSecret } from "@/lib/crypto";
import { tgDownload } from "@/lib/tasks/telegram";

async function main() {
  const [day, dir] = process.argv.slice(2);
  if (!day || !/^\d{4}-\d{2}-\d{2}$/.test(day) || !dir) throw new Error("npx tsx scripts/health/photos.ts YYYY-MM-DD папка");
  const s = await prisma.hlSettings.findUniqueOrThrow({ where: { id: "main" } });
  if (!s.botTokenEnc) throw new Error("Бот не подключён");
  const token = decryptSecret(s.botTokenEnc);
  const entries = await prisma.hlEntry.findMany({ where: { day, source: "photo" }, orderBy: { at: "asc" }, select: { id: true, msgId: true, title: true, amount: true, unit: true, kcal: true, photoId: true } });
  mkdirSync(dir, { recursive: true });
  const out: unknown[] = [];
  for (const msgId of [...new Set(entries.map((e) => e.msgId))]) {
    const group = entries.filter((e) => e.msgId === msgId);
    const photoId = group.find((e) => e.photoId)?.photoId;
    const row: Record<string, unknown> = { msgId, entries: group.map((e) => ({ id: e.id, title: e.title, amount: e.amount, unit: e.unit, kcal: e.kcal })) };
    if (!photoId) row.error = "у записи нет фото (внесена до 29.12.2026)";
    else {
      const f = await tgDownload(token, photoId);
      if (!f.ok) row.error = f.error;
      else { const file = join(dir, `${msgId}.jpg`); writeFileSync(file, f.buf); row.file = file; }
    }
    out.push(row);
  }
  console.log(JSON.stringify(out, null, 1));
}
main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); }).finally(() => prisma.$disconnect());
