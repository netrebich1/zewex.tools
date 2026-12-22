import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAnalytics } from "@/lib/analytics/access";
import { fmtInt } from "@/lib/analytics/format";
import { one } from "@/lib/gsc/page";
import { loadScSite } from "@/lib/gsc/site";
import { listUrls, parseUrlFilter, urlCounts } from "@/lib/gsc/urls";
import { coverageLabel, VERDICT_LABELS } from "@/lib/gsc/types";
import { fmtDate } from "@/lib/gsc/format";
import { requestHttpCheckAction, requestIndexCheckAction } from "@/actions/gsc";
import { SiteHeader } from "@/components/gsc/SiteHeader";
import { SubmitButton } from "@/components/ui/SubmitButton";
import { Alert, Card, type SearchParams } from "@/components/ui";

export const dynamic = "force-dynamic";
const PAGE = 100;

/** Индексация сайта: каждый URL из карты — в индексе ли, когда попал и выпал, когда заходил Google, что отвечает сервер. */
export default async function SearchSiteIndexation({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<SearchParams> }) {
  const me = await requireAnalytics();
  const { id } = await params;
  const sp = await searchParams;
  const loaded = await loadScSite(me, id);
  if (!loaded) notFound();
  const { site, allTags } = loaded;
  const f = parseUrlFilter((k) => one(sp, k));
  const pg = Math.max(1, Number(one(sp, "pg")) || 1);
  const [counts, list] = await Promise.all([urlCounts([site.id], f), listUrls([site.id], f, PAGE, (pg - 1) * PAGE)]);
  const base = `/analytics/search/sites/${site.id}/indexation`;
  const href = (patch: Record<string, string | undefined>) => {
    const cur: Record<string, string | undefined> = { status: f.status === "all" ? undefined : f.status, http: f.http === "all" ? undefined : f.http, q: f.q, sort: f.sort === "lastmod" ? undefined : f.sort, dir: f.dir === "desc" ? undefined : f.dir, df: f.dateField, df_from: f.from, df_to: f.to, ...patch };
    const s = new URLSearchParams(Object.entries(cur).filter(([, v]) => v) as [string, string][]).toString();
    return s ? `${base}?${s}` : base;
  };
  const exportQs = new URLSearchParams(Object.entries({ kind: "urls", site: site.id, status: f.status, http: f.http, q: f.q ?? "", sort: f.sort, dir: f.dir, df: f.dateField ?? "", df_from: f.from ?? "", df_to: f.to ?? "" }).filter(([, v]) => v)).toString();
  const pages = Math.ceil(list.total / PAGE);
  const running = !!site.indexLockedAt || !!site.indexRequestedAt;
  const httpRunning = !!site.httpLockedAt || !!site.httpRequestedAt;
  const tab = (on: boolean) => `inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[13px] font-medium transition ${on ? "border-ink bg-ink text-bg" : "border-line text-ink-2 hover:border-ink/40"}`;
  const sortTh = (key: string, label: string, cls = "") => (
    <th className={`text-right ${cls}`}><Link href={href({ sort: key, dir: f.sort === key && f.dir === "desc" ? "asc" : undefined, pg: undefined })} className="inline-flex items-center gap-1 hover:text-ink">{label}{f.sort === key && <span>{f.dir === "desc" ? "↓" : "↑"}</span>}</Link></th>
  );
  const STATUS = [
    { key: "all", label: "Все", n: counts.status.all },
    { key: "indexed", label: "В индексе", n: counts.status.indexed },
    { key: "not", label: "Не в индексе", n: counts.status.not },
    { key: "deindexed", label: "Выпали", n: counts.status.deindexed },
    { key: "errors", label: "Ошибки проверки", n: counts.status.errors },
    { key: "unchecked", label: "Не проверены", n: counts.status.unchecked },
  ];
  const HTTP = [
    { key: "all", label: "Все", n: counts.http.all },
    { key: "ok", label: "2xx", n: counts.http.ok },
    { key: "redirect", label: "3xx редирект", n: counts.http.redirect },
    { key: "broken", label: "4xx битые", n: counts.http.broken },
    { key: "server", label: "5xx сервер", n: counts.http.server },
    { key: "failed", label: "Не ответили", n: counts.http.failed },
    { key: "unchecked", label: "Не проверено", n: counts.http.unchecked },
  ];

  return (
    <>
      <SiteHeader
        site={site}
        tab="indexation"
        allTags={allTags}
        actions={
          <>
            <form action={requestIndexCheckAction}><input type="hidden" name="id" value={site.id} /><SubmitButton className="btn-primary btn-sm" pendingText="Ставим…">{running ? "Проверка идёт…" : "Проверить индексацию"}</SubmitButton></form>
            <form action={requestHttpCheckAction}><input type="hidden" name="id" value={site.id} /><SubmitButton className="btn-ghost btn-sm" pendingText="Ставим…">{httpRunning ? "HTTP проверяется…" : "Проверить HTTP"}</SubmitButton></form>
            <form action={requestIndexCheckAction}><input type="hidden" name="id" value={site.id} /><input type="hidden" name="reload" value="1" /><SubmitButton className="btn-ghost btn-sm" pendingText="Ставим…" confirm="Удалить все адреса сайта и прочитать карту заново? История индексации этих адресов (даты попадания и выпадения) сотрётся.">Перезагрузить карту</SubmitButton></form>
            <Link href={`/analytics/search/sites/${site.id}/recrawl`} className="btn-ghost btn-sm">Переобход не проиндексированных</Link>
            <a href={`/api/analytics/gsc/export?${exportQs}`} className="btn-ghost btn-sm">CSV</a>
          </>
        }
      />
      <div className="mb-4 grid gap-2">
        {site.indexNote && <Alert tone={/Ошибка|не прочиталась/.test(site.indexNote) ? "warn" : "neutral"}>{running ? "⏳ " : ""}{site.indexNote}{site.indexCheckedAt && !running ? ` · последняя проверка ${fmtDate(site.indexCheckedAt, true)}` : ""}</Alert>}
        {site.httpNote && <Alert tone="neutral">{httpRunning ? "⏳ " : ""}{site.httpNote}{site.httpCheckedAt && !httpRunning ? ` · ${fmtDate(site.httpCheckedAt, true)}` : ""}</Alert>}
        {!site.indexNote && !counts.status.all && <Alert tone="neutral">Адресов ещё нет. Нажмите «Проверить индексацию» — сервер прочитает карту сайта (по умолчанию /post-sitemap.xml, свои карты — во вкладке «Настройки») и проверит каждый адрес в Google. Google даёт ~2000 проверок в сутки на сайт; дальше проверка идёт сама раз в сутки.</Alert>}
      </div>

      <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          { label: "Всего адресов", v: counts.status.all },
          { label: "В индексе", v: counts.status.indexed, cls: "text-ok" },
          { label: "Не в индексе", v: counts.status.not, cls: "text-warn" },
          { label: "Ошибки проверки", v: counts.status.errors, cls: counts.status.errors ? "text-danger" : "" },
        ].map((k) => (
          <div key={k.label} className="kpi"><span className="text-[12.5px] font-semibold uppercase tracking-wider text-muted">{k.label}</span><span className={`kpi-value tabular-nums !text-[26px] ${k.cls ?? ""}`}>{fmtInt(k.v)}</span></div>
        ))}
      </div>

      <Card className="mb-4">
        <div className="mb-2 flex flex-wrap items-center gap-1.5">
          <span className="help mr-1 w-20">Индекс:</span>
          {STATUS.map((s) => <Link key={s.key} href={href({ status: s.key === "all" ? undefined : s.key, pg: undefined })} className={tab(f.status === s.key)}>{s.label} <span className="opacity-60 tabular-nums">{fmtInt(s.n)}</span></Link>)}
        </div>
        {counts.coverage.length > 0 && (
          <div className="mb-2 flex flex-wrap items-center gap-1.5">
            <span className="help mr-1 w-20">Причина:</span>
            {counts.coverage.map((c) => <Link key={c.coverage} href={href({ status: `cov:${c.coverage}`, pg: undefined })} className={tab(f.status === `cov:${c.coverage}`)} title={c.coverage}>{coverageLabel(c.coverage)} <span className="opacity-60 tabular-nums">{fmtInt(c.count)}</span></Link>)}
          </div>
        )}
        <div className="mb-3 flex flex-wrap items-center gap-1.5">
          <span className="help mr-1 w-20">HTTP:</span>
          {HTTP.map((s) => <Link key={s.key} href={href({ http: s.key === "all" ? undefined : s.key, pg: undefined })} className={tab(f.http === s.key)}>{s.label} <span className="opacity-60 tabular-nums">{fmtInt(s.n)}</span></Link>)}
        </div>
        <form action={base} className="flex flex-wrap items-center gap-2">
          {f.status !== "all" && <input type="hidden" name="status" value={f.status} />}
          {f.http !== "all" && <input type="hidden" name="http" value={f.http} />}
          {f.sort !== "lastmod" && <input type="hidden" name="sort" value={f.sort} />}
          {f.dir !== "desc" && <input type="hidden" name="dir" value={f.dir} />}
          <input name="q" defaultValue={f.q} className="input !w-64 !py-1.5 sm:!text-[13px]" placeholder="Часть адреса" />
          <select name="df" defaultValue={f.dateField ?? ""} className="input !w-auto !py-1.5 sm:!text-[13px]">
            <option value="">Даты: любые</option>
            <option value="lastmod">Публикация</option>
            <option value="crawl">Сканирование</option>
            <option value="indexed">Попал в индекс</option>
            <option value="deindexed">Выпал из индекса</option>
          </select>
          <input type="date" name="df_from" defaultValue={f.from} className="input !w-auto !py-1.5 sm:!text-[13px]" />
          <span className="text-muted">—</span>
          <input type="date" name="df_to" defaultValue={f.to} className="input !w-auto !py-1.5 sm:!text-[13px]" />
          <button className="btn-primary btn-sm">Показать</button>
          {(f.q || f.dateField) && <Link href={href({ q: undefined, df: undefined, df_from: undefined, df_to: undefined, pg: undefined })} className="btn-ghost btn-sm">Сбросить</Link>}
          <span className="help ml-auto">Найдено: {fmtInt(list.total)}</span>
        </form>
      </Card>

      <Card>
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th><Link href={href({ sort: "url", dir: f.sort === "url" && f.dir === "asc" ? "desc" : "asc", pg: undefined })} className="hover:text-ink">URL</Link></th>
                <th>Статус</th>
                <th className="col-sm">HTTP</th>
                {sortTh("lastmod", "Публикация")}
                {sortTh("crawl", "Сканирование", "col-sm")}
                {sortTh("indexed", "В индексе с", "col-md")}
                {sortTh("deindexed", "Выпал", "col-md")}
                {sortTh("checked", "Проверен", "hidden lg:table-cell")}
              </tr>
            </thead>
            <tbody>
              {list.rows.map((u) => (
                <tr key={u.id}>
                  <td className="max-w-[420px]"><a href={u.url} target="_blank" rel="noreferrer" className="break-all text-[13px] hover:underline">{u.url.replace(/^https?:\/\/[^/]+/, "") || "/"}</a></td>
                  <td className="text-[13px]">
                    {u.verdict ? <span className={`font-semibold ${u.verdict === "PASS" ? "text-ok" : "text-warn"}`}>{VERDICT_LABELS[u.verdict] ?? u.verdict}</span> : u.checkError ? <span className="text-danger font-semibold" title={u.checkError}>ошибка</span> : <span className="text-muted">не проверен</span>}
                    {u.coverage && <div className="help" title={u.coverage}>{coverageLabel(u.coverage)}</div>}
                  </td>
                  <td className="col-sm text-[13px] whitespace-nowrap">
                    {u.httpStatus != null ? (
                      <span title={u.httpFinalUrl ?? ""} className={u.httpStatus >= 400 ? "text-danger font-semibold" : u.httpStatus >= 300 ? "text-info font-semibold" : "text-ok"}>
                        {u.httpStatus}{u.httpFinalStatus != null && u.httpFinalStatus !== u.httpStatus ? ` → ${u.httpFinalStatus}` : ""}
                      </span>
                    ) : u.httpError ? <span className="text-danger" title={u.httpError}>нет ответа</span> : <span className="text-muted">—</span>}
                    {u.httpFinalUrl && u.httpFinalUrl !== u.url && u.httpStatus != null && u.httpStatus >= 300 && u.httpStatus < 400 && <div className="help break-all max-w-[200px]">{u.httpFinalUrl.replace(/^https?:\/\/[^/]+/, "")}</div>}
                  </td>
                  <td className="text-right text-[13px] whitespace-nowrap">{fmtDate(u.lastmod)}</td>
                  <td className="text-right text-[13px] whitespace-nowrap col-sm">{fmtDate(u.lastCrawlAt)}</td>
                  <td className="text-right text-[13px] whitespace-nowrap col-md">{fmtDate(u.firstIndexedAt)}</td>
                  <td className={`text-right text-[13px] whitespace-nowrap col-md ${u.lastDeindexedAt ? "text-danger" : ""}`}>{fmtDate(u.lastDeindexedAt)}</td>
                  <td className="text-right text-[13px] whitespace-nowrap hidden lg:table-cell">{fmtDate(u.checkedAt)}</td>
                </tr>
              ))}
              {!list.rows.length && <tr><td colSpan={8} className="text-center help py-6">Нет адресов с такими условиями</td></tr>}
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
    </>
  );
}
