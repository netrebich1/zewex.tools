// Повторная проверка кадров опубликованных мешап-статей (src/lib/copy/recheck.ts): плохие кадры убираются, запись WP обновляется.
//   npx tsx scripts/copy/recheck.ts --ids <id,id> | --ids-file <файл> [--dry]
//   npx tsx scripts/copy/recheck.ts --batch "Zewex 14.12" [--limit 200] [--parallel 3] [--dry]
// Порядок: сначала статьи с наибольшей долей кадров из «похожих тем». Проверенные (cursor.copy.recheck) пропускаются.
import { prisma } from "@/lib/db";
import { recheckCopyArticle, refillCopyArticle, type RecheckResult } from "@/lib/copy/recheck";
async function main() {
  const args = process.argv.slice(2);
  const get = (k: string) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : undefined; };
  const dry = args.includes("--dry");
  const parallel = Math.max(1, Number(get("--parallel") ?? 2));
  const limit = Number(get("--limit") ?? 0);
  // --ids-file: длинный список (тысячи статей не помещаются в командную строку), id через запятую или с новой строки.
  const idsFile = get("--ids-file");
  let ids = (idsFile ? (await import("node:fs")).readFileSync(idsFile, "utf8") : get("--ids") ?? "").split(/[\s,]+/).filter(Boolean);
  if (args.includes("--refill")) {
    // Добор: статьи с отметкой needRefill (или явный список --ids) набирают кадры заново; по одной, чтобы не спорить за одни и те же кадры.
    if (!ids.length) ids = (await prisma.$queryRaw<Array<{ id: string }>>`SELECT a.id FROM Article a WHERE a.status = 'COMPLETED' AND JSON_UNQUOTE(JSON_EXTRACT(a.cursor, '$.copy.recheck.state')) = 'needRefill'`).map((r) => r.id);
    if (limit) ids = ids.slice(0, limit);
    console.log(`статей на добор: ${ids.length}`);
    let ok = 0, bad = 0;
    for (const id of ids) {
      const r = await refillCopyArticle(id);
      if (r.ok) ok++; else bad++;
      console.log(`${id} ${r.ok ? `набрано ${r.photos}` : "НЕ набрано"}: ${r.note}`);
    }
    console.log(`итог добора: набрано ${ok}, не набрано ${bad}`);
    await prisma.$disconnect();
    return;
  }
  if (!ids.length) {
    const prefix = get("--batch");
    if (!prefix) throw new Error("нужен --ids или --batch");
    const rows = await prisma.$queryRaw<Array<{ id: string }>>`
      SELECT a.id FROM Article a JOIN CopyArticle c ON c.articleId = a.id JOIN CopyBatch b ON b.id = c.batchId
      WHERE b.name LIKE ${prefix + "%"} AND a.status = 'COMPLETED' AND a.wpPostId IS NOT NULL AND JSON_EXTRACT(a.cursor, '$.copy.recheck') IS NULL
      ORDER BY COALESCE(JSON_EXTRACT(a.cursor, '$.copy.related'), 0) / GREATEST(c.photos, 1) DESC, c.fromReserve / GREATEST(c.photos, 1) DESC`;
    ids = rows.map((r) => r.id);
  }
  if (limit) ids = ids.slice(0, limit);
  console.log(`статей к проверке: ${ids.length}${dry ? " (сухой прогон)" : ""}`);
  const sum: Record<string, number> = {};
  const why: Record<string, number> = {};
  let checked = 0, removed = 0, done = 0;
  const one = async (id: string) => {
    let r: RecheckResult;
    try { r = await recheckCopyArticle(id, { dry }); } catch (e) { r = { articleId: id, state: "skipped", checked: 0, removed: 0, left: 0, why: {}, note: e instanceof Error ? e.message.slice(0, 200) : String(e) }; }
    sum[r.state] = (sum[r.state] ?? 0) + 1;
    checked += r.checked; removed += r.state === "fixed" || dry ? r.removed : 0;
    for (const [k, v] of Object.entries(r.why)) why[k] = (why[k] ?? 0) + v;
    done++;
    if (ids.length <= 20 || r.state === "skipped") console.log(`${id} ${r.state}: кадров ${r.checked}, убрано ${r.removed}, осталось ${r.left} ${JSON.stringify(r.why)} ${r.note ?? ""}`);
    if (done % 50 === 0) console.log(`${new Date().toISOString().slice(11, 19)} ${done}/${ids.length} ${JSON.stringify(sum)} кадров ${checked}, убрано ${removed} ${JSON.stringify(why)}`);
  };
  let k = 0;
  await Promise.all(Array.from({ length: parallel }, async () => { while (k < ids.length) await one(ids[k++]); }));
  console.log(`итог: ${JSON.stringify(sum)} кадров ${checked}, убрано ${removed} ${JSON.stringify(why)}`);
  await prisma.$disconnect();
}
main().then(() => process.exit(0), (e) => { console.error(e); process.exit(1); });
