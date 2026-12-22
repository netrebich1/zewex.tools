import Link from "next/link";
import { requireAnalytics } from "@/lib/analytics/access";
import { delta, fmtInt } from "@/lib/analytics/format";
import { fmtRange } from "@/lib/analytics/period";
import { one, scContext } from "@/lib/gsc/page";
import { topRows, type TopSort } from "@/lib/gsc/query";
import { fmtCtr, fmtPos, posDelta } from "@/lib/gsc/format";
import { topWindows } from "@/lib/gsc/sync";
import { AnalyticsNav } from "@/components/analytics/AnalyticsNav";
import { Delta } from "@/components/analytics/Delta";
import { PosDelta } from "@/components/gsc/ScKpis";
import { TagChips } from "@/components/gsc/TagChips";
import { Card, Empty, PageHeader, type SearchParams } from "@/components/ui";

export const dynamic = "force-dynamic";
const PAGE = 100;
const SORTS: Array<{ key: TopSort; label: string }> = [
  { key: "clicks", label: "Больше кликов" },
  { key: "impressions", label: "Больше показов" },
  { key: "growth", label: "Выросли" },
  { key: "fall", label: "Упали" },
  { key: "new", label: "Новые" },
  { key: "position", label: "Лучшая позиция" },
];

/** Запросы и страницы всех сайтов за последние 28 дней против 28 дней до них: поиск, рост/падение, новые. */
export default async function SearchQueries({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const me = await requireAnalytics();
  const params = await searchParams;
  const ctx = await scContext(me, params);
  const kind = one(params, "kind") === "page" ? "page" : "query";
  const q = (one(params, "q") ?? "").trim();
  const sort = (SORTS.find((s) => s.key === one(params, "sort"))?.key ?? "clicks") as TopSort;
  const siteId = one(params, "site");
  const pg = Math.max(1, Number(one(params, "pg")) || 1);
  const ids = siteId ? ctx.ids.filter((id) => id === siteId) : ctx.ids;
  const { rows, total } = await topRows(ids, kind, { search: q || undefined, sort, limit: PAGE, offset: (pg - 1) * PAGE });
  const byId = new Map(ctx.sites.map((s) => [s.id, s]));
  const w = topWindows();
  const href = (patch: Record<string, string | undefined>) => {
    const base: Record<string, string | undefined> = { kind: kind === "page" ? "page" : undefined, q: q || undefined, sort: sort === "clicks" ? undefined : sort, site: siteId, tag: ctx.tag, country: ctx.country, ...patch };
    const s = new URLSearchParams(Object.entries(base).filter(([, v]) => v) as [string, string][]).toString();
    return `/analytics/search/queries${s ? `?${s}` : ""}`;
  };
  const pages = Math.ceil(total / PAGE);

  return (
    <>
      <PageHeader title="Запросы и страницы" subtitle={`Все сайты вместе: последние 28 дней (${fmtRange(w.cur.from, w.cur.to)}) против 28 дней до них. Топ-2000 запросов и страниц каждого сайта, обновляется раз в сутки.`} actions={<a href={`/api/analytics/gsc/export?kind=${kind === "page" ? "pages" : "queries"}&${new URLSearchParams(Object.entries({ q, sort, site: siteId ?? "", tag: ctx.tag ?? "", country: ctx.country ?? "" }).filter(([, v]) => v))}`} className="btn-ghost btn-sm">Скачать CSV</a>} />
      <AnalyticsNav />
      <TagChips tags={ctx.tags} active={ctx.tag} total={ctx.sites.length} href={(tag) => href({ tag, pg: undefined })} />
      <Card className="mb-4">
        <form className="flex flex-wrap items-center gap-2" action="/analytics/search/queries">
          <div className="inline-flex gap-1 rounded-xl bg-ink/5 p-1">
            <Link href={href({ kind: undefined, pg: undefined })} className={`rounded-lg px-3 py-1.5 text-[13.5px] font-semibold ${kind === "query" ? "bg-surface text-ink shadow-[var(--shadow-card)]" : "text-muted hover:text-ink"}`}>Запросы</Link>
            <Link href={href({ kind: "page", pg: undefined })} className={`rounded-lg px-3 py-1.5 text-[13.5px] font-semibold ${kind === "page" ? "bg-surface text-ink shadow-[var(--shadow-card)]" : "text-muted hover:text-ink"}`}>Страницы</Link>
          </div>
          {kind === "page" && <input type="hidden" name="kind" value="page" />}
          {ctx.tag && <input type="hidden" name="tag" value={ctx.tag} />}
          {ctx.country && <input type="hidden" name="country" value={ctx.country} />}
          <input name="q" defaultValue={q} className="input !w-72 !py-2 sm:!text-[13.5px]" placeholder={kind === "page" ? "Часть адреса, например /nails/" : "Слово или фраза, например «nail ideas»"} />
          <select name="site" defaultValue={siteId ?? ""} className="input !w-auto !py-2 sm:!text-[13.5px]">
            <option value="">Все сайты</option>
            {ctx.list.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
          <select name="sort" defaultValue={sort} className="input !w-auto !py-2 sm:!text-[13.5px]">
            {SORTS.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
          </select>
          <button className="btn-primary btn-sm">Показать</button>
          <span className="help ml-auto">Найдено: {fmtInt(total)}</span>
        </form>
      </Card>
      {!rows.length ? (
        <Empty title={q ? "Ничего не найдено" : "Данных пока нет"} hint={q ? "Попробуйте часть слова или другой сайт." : "Топы запросов собираются раз в сутки после включения сайта — загляните через несколько минут."} />
      ) : (
        <Card>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>{kind === "page" ? "Страница" : "Запрос"}</th>
                  <th>Сайт</th>
                  <th className="text-right">Клики</th>
                  <th className="text-right">Изменение</th>
                  <th className="text-right">Показы</th>
                  <th className="text-right col-sm">CTR</th>
                  <th className="text-right col-sm">Позиция</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const s = byId.get(r.siteId);
                  const pd = posDelta(r.position, r.prevPosition);
                  const isNew = !r.prevImpressions;
                  return (
                    <tr key={`${r.siteId}|${r.key}`}>
                      <td className="max-w-[460px]">
                        {kind === "page" ? <a href={r.key} target="_blank" rel="noreferrer" className="hover:underline break-all text-[13.5px]">{r.key.replace(/^https?:\/\/[^/]+/, "") || "/"}</a> : <span className="font-medium">{r.key}</span>}
                        {isNew && <span className="ml-2 rounded-md bg-ok-soft px-1.5 py-px text-[11px] font-semibold text-ok">новый</span>}
                        {s && <Link href={`/analytics/search/sites/${s.id}?${new URLSearchParams({ [kind === "page" ? "page" : "query"]: r.key })}`} className="ml-2 help hover:underline">{kind === "page" ? "запросы →" : "страницы →"}</Link>}
                      </td>
                      <td className="text-[13px] text-ink-2 whitespace-nowrap">{s ? <Link href={href({ site: s.id, pg: undefined })} className="hover:underline">{s.name}</Link> : "—"}</td>
                      <td className="text-right tabular-nums font-semibold">{fmtInt(r.clicks)}</td>
                      <td className="text-right whitespace-nowrap">{isNew ? <span className="help">было 0</span> : <Delta d={delta(r.clicks, r.prevClicks)} />}</td>
                      <td className="text-right tabular-nums">{fmtInt(r.impressions)}</td>
                      <td className="text-right tabular-nums col-sm">{fmtCtr(r.impressions ? r.clicks / r.impressions : null)}</td>
                      <td className="text-right tabular-nums col-sm whitespace-nowrap">{fmtPos(r.position)} {pd != null && <PosDelta d={pd} size="sm" />}</td>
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
