/**
 * Article Copy: загрузить банк тем (CopyTopic) из файла JSON [{focus, titles[], grp, volume, volClass}].
 * Ниша темы берётся из базы: ниша большинства статей с таким focusKeyword. Тема без статей в базе пропускается.
 *   npx tsx scripts/copy/topics-import.ts --set spring27 --file topics.json [--dry]
 */
import { readFileSync } from "node:fs";
import { prisma } from "@/lib/db";

const arg = (k: string) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : undefined; };

async function main() {
  const setKey = arg("set");
  const file = arg("file");
  const dry = process.argv.includes("--dry");
  if (!setKey || !file) throw new Error("нужны --set и --file");
  const rows = JSON.parse(readFileSync(file, "utf8")) as Array<{ focus: string; titles: string[]; grp?: string; volume?: number | null; volClass?: string | null }>;
  const niches = await prisma.$queryRaw<Array<{ f: string; niche: string; n: bigint }>>`
    SELECT LOWER(TRIM(a.focusKeyword)) f, COALESCE(r.nicheCode, s.nicheCode, 'other') niche, COUNT(*) n
    FROM Article a LEFT JOIN ArtRecipe r ON r.id = a.recipeId JOIN ArtSite s ON s.id = a.siteId
    WHERE a.focusKeyword <> '' AND a.publishedAt IS NOT NULL GROUP BY 1, 2`;
  const best = new Map<string, { niche: string; n: number }>();
  for (const r of niches) { const b = best.get(r.f); if (!b || Number(r.n) > b.n) best.set(r.f, { niche: r.niche, n: Number(r.n) }); }
  let saved = 0;
  const skipped: string[] = [];
  const byNiche: Record<string, number> = {};
  for (const r of rows) {
    const focus = r.focus.trim().toLowerCase();
    const titles = [...new Set((r.titles ?? []).map((t) => t.trim()).filter(Boolean))];
    const b = best.get(focus);
    if (!b || !titles.length) { skipped.push(focus); continue; }
    byNiche[b.niche] = (byNiche[b.niche] ?? 0) + 1;
    const data = { niche: b.niche, titles, grp: r.grp || "s", volume: r.volume ?? null, volClass: r.volClass ?? null };
    if (!dry) await prisma.copyTopic.upsert({ where: { setKey_focus: { setKey, focus } }, update: data, create: { setKey, focus, ...data } });
    saved++;
  }
  console.log(JSON.stringify({ setKey, saved, byNiche, skipped: skipped.length, skippedSample: skipped.slice(0, 20), dry }));
}
main().catch((e) => { console.error(e); process.exit(1); }).finally(() => prisma.$disconnect());
