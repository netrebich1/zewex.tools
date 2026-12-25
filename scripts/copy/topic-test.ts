/**
 * Article Copy, банк тем: пробная сборка без записи (сколько кадров набирается по каждой теме на сайт).
 * Проверка зрением и скачивание в пробной сборке не выполняются — это верхняя оценка по правилам совпадения кадров.
 *   npx tsx scripts/copy/topic-test.ts --set spring27 --site <artSiteId> [--photos 25] [--limit 50] [--out file.tsv]
 */
import { writeFileSync } from "node:fs";
import { prisma } from "@/lib/db";
import { copySettings } from "@/lib/copy/build";
import { buildCopyArticle } from "@/lib/copy/auto";

const arg = (k: string) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : undefined; };

async function main() {
  const setKey = arg("set") ?? "spring27";
  const siteId = arg("site");
  if (!siteId) throw new Error("нужен --site");
  const photos = Number(arg("photos") ?? 25);
  const limit = Number(arg("limit") ?? 0);
  const site = await prisma.artSite.findUnique({ where: { id: siteId }, select: { id: true, teamId: true, name: true, nicheCode: true } });
  if (!site) throw new Error("сайт не найден");
  const st = await copySettings();
  let topics = await prisma.copyTopic.findMany({ where: { setKey }, orderBy: [{ volume: "desc" }, { focus: "asc" }] });
  if (limit) topics = topics.slice(0, limit);
  const lines = ["focus\tniche\tgrp\tvolClass\tok\tphotos\tdonors\tkeyword\treason"];
  const sum = { topics: topics.length, ok: 0, full: 0, fail: 0, reasons: {} as Record<string, number> };
  for (let i = 0; i < topics.length; i += 6) {
    await Promise.all(topics.slice(i, i + 6).map(async (t) => {
      const r = await buildCopyArticle(site, st, { niche: t.niche, core: t.focus, formulations: [] }, { topic: { focus: t.focus, titles: (t.titles as string[]) ?? [] }, pubOnly: true, dry: true, photos, year: 2027 }).catch((e) => ({ ok: false as const, core: t.focus, reason: e instanceof Error ? e.message : String(e) }));
      if (r.ok) { sum.ok++; if (r.photos >= photos) sum.full++; lines.push([t.focus, t.niche, t.grp, t.volClass ?? "", 1, r.photos, r.donors, r.keyword, ""].join("\t")); }
      else { sum.fail++; const k = r.reason.replace(/\d+/g, "N").slice(0, 60); sum.reasons[k] = (sum.reasons[k] ?? 0) + 1; lines.push([t.focus, t.niche, t.grp, t.volClass ?? "", 0, 0, 0, "", r.reason].join("\t")); }
    }));
  }
  const out = arg("out");
  if (out) writeFileSync(out, lines.join("\n") + "\n");
  console.log(JSON.stringify({ site: site.name, ...sum }));
}
main().catch((e) => { console.error(e); process.exit(1); }).finally(() => prisma.$disconnect());
