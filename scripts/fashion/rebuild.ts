/**
 * Fashion генератор: пересчитать банк тем вручную (то же делает воркер по кнопке и раз в сутки) и показать итог.
 *   cd /var/www/zewex_tools_usr/data/app && sudo -u zewex_tools_usr -H bash -c "set -a; . ./.env; set +a; nice -n 19 npx tsx scripts/fashion/rebuild.ts"
 *   … rebuild.ts show — только показать сохранённую сводку, без пересчёта.
 */
import { prisma } from "@/lib/db";
import { ALL_TEAMS, rebuildFashionBank } from "@/lib/fashion/bank";
import { VERTICALS } from "@/lib/fashion/vertical";

async function main() {
  if (process.argv[2] !== "show") {
    const r = await rebuildFashionBank();
    console.log(`тем (строк): ${r.topics}, ${r.ms} мс, запросов: ${r.stats.queries}`);
    console.log(`статей женских сценариев: ${r.stats.articles}, размещений фото в банке: ${r.stats.placements}, уникальных фото в пяти тематиках: ${r.stats.photos}`);
    console.log(`не вошли по правилу: ${JSON.stringify(r.stats.skippedArticles)}`);
  }
  const teams = new Map((await prisma.team.findMany({ select: { id: true, name: true } })).map((t) => [t.id, t.name]));
  const rows = await prisma.fashionSummary.findMany();
  const teamIds = [ALL_TEAMS, ...[...new Set(rows.map((r) => r.teamId))].filter((t) => t !== ALL_TEAMS)];
  for (const teamId of teamIds) {
    console.log(`\n== ${teamId === ALL_TEAMS ? "Все команды" : (teams.get(teamId) ?? teamId)}`);
    console.log("тематика | тем | тем с 20+ | статей | мешап | фото все | строгие | крупные | потолок | без повторов по темам");
    for (const v of VERTICALS) {
      const s = rows.find((r) => r.teamId === teamId && r.vertical === v);
      if (s) console.log([v, s.topics, s.topicsReady, s.articles, s.mashups, s.photosAll, s.photosStrict, s.photosBig, s.capacity, s.capacityTopics].join(" | "));
    }
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
