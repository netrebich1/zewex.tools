import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { Card, Empty, PageHeader, sp, type SearchParams } from "@/components/ui";
import { AutoRefresh } from "@/components/blog/AutoRefresh";
import { FashionNav } from "@/components/fashion/FashionNav";
import { ArticlesTable, ARTICLE_ROW_SELECT } from "@/components/fashion/ArticlesTable";
import { ALL_TEAMS } from "@/lib/fashion/bank";
import { articlesPath, teamPath, teamOptions } from "@/lib/fashion/query";

export const dynamic = "force-dynamic";
const LIMIT = 300;

/** Все статьи генератора: по команде, свежие сверху. `site=none` — только статьи без сайта (написаны до прогонов). */
export default async function FashionArticlesPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const me = await requireUser();
  const q = await searchParams;
  const teams = await teamOptions(me);
  const teamId = teams.find((t) => t.id === sp(q, "team"))?.id ?? teams[0]?.id ?? "";
  const noSite = sp(q, "site") === "none";
  const where = { ...(teamId === ALL_TEAMS ? {} : { teamId }), ...(noSite ? { runId: null } : {}) };
  const [rows, total, sum] = await Promise.all([
    prisma.fashionArticle.findMany({ where, orderBy: { createdAt: "desc" }, take: LIMIT, select: ARTICLE_ROW_SELECT }),
    prisma.fashionArticle.count({ where }),
    prisma.fashionArticle.aggregate({ where, _sum: { costUsd: true } }),
  ]);
  const busy = rows.some((r) => r.status === "pending" || r.status === "processing");
  const done = rows.filter((r) => r.status === "done");
  const avg = done.length ? done.reduce((s, r) => s + r.costUsd, 0) / done.length : null;

  return (
    <>
      <FashionNav />
      <AutoRefresh enabled={busy} everyMs={10_000} />
      <PageHeader
        title={noSite ? "Статьи без сайта" : "Все статьи"}
        subtitle={noSite ? "Статьи, написанные до появления прогонов: сайта у них нет, на сайт они не выгружаются. Их можно открыть и скопировать HTML." : "Все статьи генератора команды: статус, шаг, цена с разбивкой. Новые статьи запускаются прогоном для сайта; выгрузка на сайт — кнопками в прогоне."}
        actions={<Link href={teamPath(teamId && teamId !== ALL_TEAMS ? teamId : undefined)} className="btn-brand">Сайты и прогоны</Link>}
      />
      {teams.length > 1 && (
        <div className="mb-4 flex flex-wrap items-center gap-1.5">
          <span className="text-[13px] text-muted mr-1">Команда:</span>
          {teams.map((t) => <Link key={t.id} href={articlesPath(t.id, noSite ? "none" : undefined)} className={`tab ${t.id === teamId ? "active" : ""}`}>{t.name}</Link>)}
        </div>
      )}
      {rows.length === 0 ? (
        <Empty title="Статей ещё нет" hint="Откройте «Сайты и прогоны», выберите сайт и нажмите «Новый прогон»." />
      ) : (
        <Card title={`Статей: ${total}${total > rows.length ? ` (показаны последние ${rows.length})` : ""}`} description={`Потрачено всего: $${(sum._sum.costUsd ?? 0).toFixed(4)}${avg != null ? ` · средняя цена готовой статьи: $${avg.toFixed(4)}` : ""}`}>
          <ArticlesTable rows={rows} />
        </Card>
      )}
    </>
  );
}
