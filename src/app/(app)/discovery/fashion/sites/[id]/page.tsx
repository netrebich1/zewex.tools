import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { Alert, Card, Empty, PageHeader, sp, type SearchParams } from "@/components/ui";
import { AutoRefresh } from "@/components/blog/AutoRefresh";
import { FashionNav } from "@/components/fashion/FashionNav";
import { RunsTable } from "@/components/fashion/RunsTable";
import { ArticlesTable, ARTICLE_ROW_SELECT } from "@/components/fashion/ArticlesTable";
import { usd4 } from "@/lib/fashion/costs";
import { BANK_PATH, newRunPath, teamPath } from "@/lib/fashion/query";
import { canTeam, siteStats, teamSite } from "@/lib/fashion/runs";

export const dynamic = "force-dynamic";

/** Сайт в генераторе: его прогоны, готовые статьи и расход. */
export default async function FashionSitePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<SearchParams> }) {
  const me = await requireUser();
  const { id } = await params;
  const q = await searchParams;
  let teamId = sp(q, "team") ?? "";
  if (!teamId) teamId = (await prisma.siteAccess.findUnique({ where: { id }, select: { teamId: true } }))?.teamId ?? "";
  if (!teamId || !canTeam(me, teamId)) notFound();
  const site = await teamSite(me, teamId, id);
  if (!site) notFound();
  const [team, runs, stats, articles] = await Promise.all([
    prisma.team.findUnique({ where: { id: teamId }, select: { name: true } }),
    prisma.fashionRun.findMany({ where: { teamId, siteId: id }, orderBy: { createdAt: "desc" }, take: 200 }),
    siteStats(teamId),
    prisma.fashionArticle.findMany({ where: { teamId, siteId: id, status: "done" }, orderBy: { finishedAt: "desc" }, take: 100, select: ARTICLE_ROW_SELECT }),
  ]);
  const st = stats.get(id);
  const busy = runs.some((r) => r.status === "running");

  return (
    <>
      <FashionNav />
      <AutoRefresh enabled={busy} everyMs={15_000} />
      <PageHeader
        title={site.name}
        subtitle={`Команда ${team?.name ?? "—"}. Прогонов: ${st?.runs ?? 0}, статей готово: ${st?.done ?? 0} из ${st?.articles ?? 0}, на сайте: ${st?.uploaded ?? 0} (опубликовано ${st?.published ?? 0}). Расход на статьи под Google для сайта: ${usd4(st?.costUsd ?? 0)}.`}
        back={{ href: teamPath(teamId), label: "Сайты команды" }}
        actions={
          <>
            <Link href={`${BANK_PATH}?team=${teamId}&site=${id}`} className="btn-ghost">Банк тем для сайта</Link>
            {!site.blocked && <Link href={newRunPath({ team: teamId, site: id })} className="btn-brand">Новый прогон</Link>}
          </>
        }
      />
      {site.blocked && <div className="mb-4"><Alert tone="danger">Сайт закрыт для генератора (слово владельца): прогоны и выгрузка для него не запускаются.</Alert></div>}
      {!site.ready && <div className="mb-4"><Alert tone="warn">У сайта не заполнены логин и Application Password в разделе «Сайты»: писать статьи можно, выгрузить на сайт — нет.</Alert></div>}

      {runs.length === 0 ? (
        <Empty title="Прогонов для сайта ещё нет" hint="Нажмите «Новый прогон»: тематика → темы из банка → украинские ключи → оценка цены → запуск." />
      ) : (
        <Card title="Прогоны сайта">
          <RunsTable rows={runs} />
        </Card>
      )}

      {articles.length > 0 && (
        <div className="mt-4">
          <Card title={`Готовые статьи сайта${articles.length === 100 ? " (последние 100)" : ""}`} description="Цена и её разбивка — напротив статьи. Выгрузка на сайт — кнопками в прогоне.">
            <ArticlesTable rows={articles} />
          </Card>
        </div>
      )}
    </>
  );
}
