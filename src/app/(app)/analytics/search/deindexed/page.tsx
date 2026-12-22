import Link from "next/link";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { requireAnalytics } from "@/lib/analytics/access";
import { fmtInt } from "@/lib/analytics/format";
import { one, scContext } from "@/lib/gsc/page";
import { listUrls, parseUrlFilter } from "@/lib/gsc/urls";
import { coverageLabel } from "@/lib/gsc/types";
import { fmtDate } from "@/lib/gsc/format";
import { AnalyticsNav } from "@/components/analytics/AnalyticsNav";
import { TagChips } from "@/components/gsc/TagChips";
import { Card, Empty, PageHeader, type SearchParams } from "@/components/ui";

export const dynamic = "force-dynamic";
const PAGE = 100;

/** Выпали из индекса: адреса всех сайтов, которые были в индексе Google и пропали (сейчас не в индексе). */
export default async function SearchDeindexed({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const me = await requireAnalytics();
  const params = await searchParams;
  const ctx = await scContext(me, params);
  const siteId = one(params, "site");
  const ids = siteId ? ctx.ids.filter((x) => x === siteId) : ctx.ids;
  const f = { ...parseUrlFilter((k) => one(params, k)), status: "deindexed", http: "all", sort: "deindexed", dir: "desc" as const };
  const pg = Math.max(1, Number(one(params, "pg")) || 1);
  const [list, perSite] = await Promise.all([
    listUrls(ids, f, PAGE, (pg - 1) * PAGE),
    ctx.ids.length ? prisma.$queryRaw<Array<{ siteId: string; c: unknown }>>(Prisma.sql`SELECT siteId, COUNT(*) c FROM ScUrl WHERE siteId IN (${Prisma.join(ctx.ids)}) AND lastDeindexedAt IS NOT NULL AND (verdict IS NULL OR verdict <> 'PASS') GROUP BY siteId ORDER BY c DESC`) : [],
  ]);
  const byId = new Map(ctx.sites.map((s) => [s.id, s]));
  const href = (patch: Record<string, string | undefined>) => {
    const cur: Record<string, string | undefined> = { tag: ctx.tag, site: siteId, q: f.q, ...patch };
    const s = new URLSearchParams(Object.entries(cur).filter(([, v]) => v) as [string, string][]).toString();
    return `/analytics/search/deindexed${s ? `?${s}` : ""}`;
  };
  const pages = Math.ceil(list.total / PAGE);
  const exportQs = new URLSearchParams(Object.entries({ kind: "deindexed", tag: ctx.tag ?? "", site: siteId ?? "", q: f.q ?? "" }).filter(([, v]) => v)).toString();

  return (
    <>
      <PageHeader title="Выпали из индекса" subtitle="Страницы, которые были в индексе Google, а при последней проверке их там нет. Проверка идёт раз в сутки." actions={<a href={`/api/analytics/gsc/export?${exportQs}`} className="btn-ghost btn-sm">Скачать CSV</a>} />
      <AnalyticsNav />
      <TagChips tags={ctx.tags} active={ctx.tag} total={ctx.sites.length} href={(tag) => href({ tag, site: undefined, pg: undefined })} />
      {perSite.length > 0 && (
        <div className="mb-4 flex flex-wrap gap-1.5">
          {siteId && <Link href={href({ site: undefined, pg: undefined })} className="inline-flex rounded-full border border-ink bg-ink px-3 py-1 text-[13px] font-medium text-bg">Все сайты ×</Link>}
          {perSite.map((p) => {
            const s = byId.get(p.siteId);
            return s ? <Link key={p.siteId} href={href({ site: p.siteId, pg: undefined })} className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[13px] font-medium ${siteId === p.siteId ? "border-ink bg-ink text-bg" : "border-line text-ink-2 hover:border-ink/40"}`}>{s.name} <span className="opacity-60 tabular-nums">{fmtInt(Number(p.c))}</span></Link> : null;
          })}
        </div>
      )}
      {!list.rows.length ? (
        <Empty title="Выпавших страниц нет" hint="Если индексацию ещё не проверяли — откройте сайт → «Индексация» → «Проверить индексацию». Дальше проверка идёт сама раз в сутки, и выпавшие страницы появятся здесь." />
      ) : (
        <Card>
          <form action="/analytics/search/deindexed" className="mb-3 flex flex-wrap items-center gap-2">
            {ctx.tag && <input type="hidden" name="tag" value={ctx.tag} />}
            {siteId && <input type="hidden" name="site" value={siteId} />}
            <input name="q" defaultValue={f.q} className="input !w-64 !py-1.5 sm:!text-[13px]" placeholder="Часть адреса" />
            <button className="btn-primary btn-sm">Найти</button>
            <span className="help ml-auto">Всего: {fmtInt(list.total)}</span>
          </form>
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>URL</th><th>Сайт</th><th>Сейчас</th><th className="text-right">Выпал</th><th className="text-right col-sm">Был в индексе с</th><th className="text-right col-md">Сканирование</th><th className="text-right col-md">Публикация</th></tr></thead>
              <tbody>
                {list.rows.map((u) => {
                  const s = byId.get(u.siteId);
                  return (
                    <tr key={u.id}>
                      <td className="max-w-[420px]"><a href={u.url} target="_blank" rel="noreferrer" className="break-all text-[13px] hover:underline">{u.url.replace(/^https?:\/\/[^/]+/, "") || "/"}</a></td>
                      <td className="text-[13px] whitespace-nowrap">{s ? <Link href={`/analytics/search/sites/${s.id}/indexation?status=deindexed`} className="hover:underline">{s.name}</Link> : "—"}</td>
                      <td className="text-[13px]">{coverageLabel(u.coverage)}</td>
                      <td className="text-right text-[13px] whitespace-nowrap text-danger">{fmtDate(u.lastDeindexedAt)}</td>
                      <td className="text-right text-[13px] whitespace-nowrap col-sm">{fmtDate(u.firstIndexedAt)}</td>
                      <td className="text-right text-[13px] whitespace-nowrap col-md">{fmtDate(u.lastCrawlAt)}</td>
                      <td className="text-right text-[13px] whitespace-nowrap col-md">{fmtDate(u.lastmod)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {pages > 1 && (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              {pg > 1 && <Link href={href({ pg: String(pg - 1) })} className="btn-ghost btn-sm">← Назад</Link>}
              <span className="help">Страница {pg} из {pages}</span>
              {pg < pages && <Link href={href({ pg: String(pg + 1) })} className="btn-ghost btn-sm">Дальше →</Link>}
            </div>
          )}
        </Card>
      )}
    </>
  );
}
