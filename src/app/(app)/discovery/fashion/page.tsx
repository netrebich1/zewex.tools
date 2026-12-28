import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { Badge, Card, Empty, PageHeader, sp, type SearchParams } from "@/components/ui";
import { ShowMoreRows } from "@/components/ui/ShowMore";
import { AutoRefresh } from "@/components/blog/AutoRefresh";
import { FashionNav } from "@/components/fashion/FashionNav";
import { ModelModes } from "@/components/fashion/ModelModes";
import { RunsTable } from "@/components/fashion/RunsTable";
import { usd2, usd4 } from "@/lib/fashion/costs";
import { BANK_PATH, articlesPath, newRunPath, sitePath, siteTeams, teamPath } from "@/lib/fashion/query";
import { siteStats, teamSites, teamSpend } from "@/lib/fashion/runs";

export const dynamic = "force-dynamic";

/** Главная генератора: вкладки команд → сайты команды (прогоны, статьи, расход) → последние прогоны. */
export default async function FashionHome({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const me = await requireUser();
  const q = await searchParams;
  // Вкладки — только команды, у которых есть сайт с отметкой инструмента «Fashion генератор».
  const { teams, owners } = await siteTeams(me);
  const teamId = teams.find((t) => t.id === sp(q, "team"))?.id ?? teams[0]?.id ?? "";
  const find = (sp(q, "q") ?? "").trim().toLowerCase().slice(0, 60);
  const [sites, stats, spend, runs] = teamId
    ? await Promise.all([teamSites(me, teamId), siteStats(teamId), teamSpend(teamId), prisma.fashionRun.findMany({ where: { teamId }, orderBy: { createdAt: "desc" }, take: 15 })])
    : [[], new Map(), { total: 0, articles: 0, topics: 0, noSite: 0, noSiteCount: 0 }, []];
  // Админу: статьи без сайта (тестовые, до прогонов) у команд, которых нет во вкладках, — одной строкой, чтобы расход не терялся.
  const tabIds = teams.map((t) => t.id);
  const strayRows = me.role === "ADMIN" ? await prisma.fashionArticle.groupBy({ by: ["teamId"], where: { runId: null, teamId: { notIn: tabIds } }, _count: { _all: true }, _sum: { costUsd: true } }) : [];
  const strayTeams = strayRows.length ? await prisma.team.findMany({ where: { id: { in: strayRows.map((r) => r.teamId) } }, select: { id: true, name: true } }) : [];
  const visible = new Set(sites.map((s) => s.id));
  const shownRuns = runs.filter((r) => visible.has(r.siteId));
  // Сайты с прогонами — первыми (свежие расходы сверху), остальные по алфавиту.
  const list = sites
    .filter((s) => !find || s.name.includes(find))
    .sort((a, b) => (stats.get(b.id)?.runs ?? 0) - (stats.get(a.id)?.runs ?? 0) || (stats.get(b.id)?.costUsd ?? 0) - (stats.get(a.id)?.costUsd ?? 0) || a.name.localeCompare(b.name));
  const withRuns = list.filter((s) => (stats.get(s.id)?.runs ?? 0) > 0).length;
  const busy = shownRuns.some((r) => r.status === "running");

  return (
    <>
      <FashionNav />
      <AutoRefresh enabled={busy} everyMs={15_000} />
      <PageHeader
        title="Fashion генератор"
        subtitle="Статьи под Google на наших фото. Команда → сайт → прогон → статьи: прогон пишет пачку статей для одного сайта, потом их можно выгрузить на сайт черновиками и опубликовать."
        actions={<Link href={`${BANK_PATH}${teamId ? `?team=${teamId}` : ""}`} className="btn-ghost">Банк тем</Link>}
      />
      {teams.length === 0 ? (
        <Empty title="В этом режиме сайтов генератора нет" hint={owners.length ? `Сайты Fashion генератора принадлежат ${owners.length === 1 ? "команде" : "командам"} ${owners.join(", ")}. Переключите команду в шапке на «Все команды» или ${owners.join(" / ")}.` : "Ни одному сайту не отмечен инструмент «Fashion генератор». Отметьте его у нужных сайтов в разделе «Сайты»."} />
      ) : (
        <>
          <div className="mb-4 flex flex-wrap items-center gap-1.5">
            <span className="text-[13px] text-muted mr-1">Команда:</span>
            {teams.map((t) => <Link key={t.id} href={teamPath(t.id)} className={`tab ${t.id === teamId ? "active" : ""}`}>{t.name}</Link>)}
          </div>

          {strayRows.length > 0 && (
            <p className="help mb-4">
              Тестовые статьи без сайта у команд без сайтов генератора:{" "}
              {strayRows.map((r, i) => (
                <span key={r.teamId}>{i > 0 ? "; " : ""}<Link href={articlesPath(r.teamId, "none")} className="underline">{strayTeams.find((t) => t.id === r.teamId)?.name ?? "команда"} — {r._count._all} шт., расход {usd4(r._sum.costUsd ?? 0)}</Link></span>
              ))}
            </p>
          )}

          <div className="grid gap-3 sm:grid-cols-3">
            <div className="card p-4">
              <div className="text-[12.5px] font-semibold uppercase tracking-wider text-muted">Расход на статьи под Google</div>
              <div className="kpi-value tabular-nums mt-2">{usd2(spend.total)}</div>
              <div className="help">статьи {usd4(spend.articles)} + разовые расходы тем {usd4(spend.topics)}</div>
            </div>
            <div className="card p-4">
              <div className="text-[12.5px] font-semibold uppercase tracking-wider text-muted">Сайтов с прогонами</div>
              <div className="kpi-value tabular-nums mt-2">{[...stats.keys()].filter((id) => visible.has(id)).length}</div>
              <div className="help">из {sites.length} сайтов команды</div>
            </div>
            <Link href={articlesPath(teamId, "none")} className="card p-4 block hover:border-ink">
              <div className="text-[12.5px] font-semibold uppercase tracking-wider text-muted">Статьи без сайта</div>
              <div className="kpi-value tabular-nums mt-2">{spend.noSiteCount}</div>
              <div className="help">написаны до прогонов, расход {usd4(spend.noSite)}</div>
            </Link>
          </div>

          <div className="mt-4">
            <Card title={`Сайты команды${find ? ` — поиск «${find}»` : ""}`} description="Откройте сайт, чтобы увидеть его прогоны и запустить новый. Здесь только сайты, которым в разделе «Сайты» отмечен инструмент «Fashion генератор»." actions={
              <form method="get" className="flex items-center gap-2">
                <input type="hidden" name="team" value={teamId} />
                <input name="q" defaultValue={find} placeholder="поиск сайта" className="input sm:!w-[200px]" />
                <button type="submit" className="btn-ghost btn-sm">Найти</button>
              </form>
            }>
              {list.length === 0 ? <p className="help">Сайтов не найдено.</p> : (
                <div className="table-wrap">
                  <table className="table">
                    <thead>
                      <tr><th>Сайт</th><th>Прогонов</th><th>Статей готово</th><th className="col-sm">На сайте</th><th>Расход</th><th></th></tr>
                    </thead>
                    <tbody>
                      <ShowMoreRows colSpan={6} initial={Math.max(12, withRuns)} step={100} noun="сайтов" rows={list.map((s) => {
                        const st = stats.get(s.id);
                        return (
                          <tr key={s.id}>
                            <td>
                              <Link href={sitePath(teamId, s.id)} className="font-medium hover:underline">{s.name}</Link>
                              {s.blocked && <span className="ml-2"><Badge tone="danger">закрыт для генератора</Badge></span>}
                              {st?.active ? <span className="ml-2"><Badge tone="brand">идёт прогон</Badge></span> : null}
                            </td>
                            <td className="tabular-nums">{st?.runs ?? "—"}</td>
                            <td className="tabular-nums">{st ? `${st.done} из ${st.articles}` : "—"}</td>
                            <td className="col-sm tabular-nums">{st ? <>{st.uploaded} <span className="text-muted">(опубл. {st.published})</span></> : "—"}</td>
                            <td className="tabular-nums">{st ? usd4(st.costUsd) : "—"}</td>
                            <td className="whitespace-nowrap">
                              <Link href={sitePath(teamId, s.id)} className="btn-ghost btn-sm">Открыть</Link>{" "}
                              {!s.blocked && <Link href={newRunPath({ team: teamId, site: s.id })} className="btn-brand btn-sm">Новый прогон</Link>}
                            </td>
                          </tr>
                        );
                      })} />
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          </div>

          <div className="mt-4">
            <ModelModes teamId={teamId} />
          </div>

          {shownRuns.length > 0 && (
            <div className="mt-4">
              <Card title="Последние прогоны команды">
                <RunsTable rows={shownRuns} showSite />
              </Card>
            </div>
          )}
        </>
      )}
    </>
  );
}
