import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { requireAnalytics } from "@/lib/analytics/access";
import { delta, fmtInt } from "@/lib/analytics/format";
import { one } from "@/lib/gsc/page";
import { parseScRange, scRangeParams } from "@/lib/gsc/period";
import { indexStats, INDEX_ZERO, scSeries, scTotals, scTypeTotals, SC_ZERO, ctrOf, posOf } from "@/lib/gsc/query";
import { crawlDays, loadScSite } from "@/lib/gsc/site";
import { liveDimension } from "@/lib/gsc/live";
import { fmtCtr, fmtDate, fmtPos, ago } from "@/lib/gsc/format";
import { DEVICE_LABELS, SEARCH_TYPES, SEARCH_TYPE_LABELS } from "@/lib/gsc/types";
import type { GscSitemap } from "@/lib/gsc/api";
import { SiteHeader } from "@/components/gsc/SiteHeader";
import { ScPeriodBar } from "@/components/gsc/ScPeriodBar";
import { ScKpis } from "@/components/gsc/ScKpis";
import { ScChart } from "@/components/gsc/ScChart";
import { LiveTable } from "@/components/gsc/LiveTable";
import { DayBars } from "@/components/gsc/DayBars";
import { Delta } from "@/components/analytics/Delta";
import { Alert, Badge, Card, type SearchParams } from "@/components/ui";

export const dynamic = "force-dynamic";

const regionName = (code: string) => {
  try {
    return new Intl.DisplayNames(["ru"], { type: "region" }).of(code.toUpperCase()) ?? code;
  } catch {
    return code;
  }
};
// Search Console отдаёт страны трёхбуквенными кодами (usa, gbr…); Intl понимает только двухбуквенные — показываем как есть, если не вышло.
const ISO3: Record<string, string> = { usa: "US", gbr: "GB", can: "CA", aus: "AU", deu: "DE", fra: "FR", ind: "IN", ukr: "UA", pol: "PL", esp: "ES", ita: "IT", nld: "NL", bra: "BR", mex: "MX", phl: "PH", irl: "IE", nzl: "NZ", zaf: "ZA", swe: "SE", nor: "NO", dnk: "DK", fin: "FI", aut: "AT", che: "CH", bel: "BE", prt: "PT", cze: "CZ", rou: "RO", hun: "HU", grc: "GR", tur: "TR", rus: "RU", jpn: "JP", kor: "KR", sgp: "SG", mys: "MY", idn: "ID", pak: "PK", bgd: "BD", nga: "NG", egy: "EG", are: "AE", sau: "SA", isr: "IL", arg: "AR", col: "CO", chl: "CL", per: "PE", vnm: "VN", tha: "TH", mlt: "MT", kaz: "KZ", blr: "BY" };
const countryLabel = (c: string) => (ISO3[c] ? `${regionName(ISO3[c])}` : c.toUpperCase());

/** Сайт Search Console: показатели, график, типы поиска, сканирование и публикации, запросы, страницы, страны, устройства, карты. */
export default async function SearchSite({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<SearchParams> }) {
  const me = await requireAnalytics();
  const { id } = await params;
  const sp = await searchParams;
  const loaded = await loadScSite(me, id);
  if (!loaded) notFound();
  const { site, allTags } = loaded;
  const r = parseScRange(sp);
  const qs = new URLSearchParams(scRangeParams(r)).toString();
  const fq = one(sp, "query");
  const fp = one(sp, "page");
  const filter = fq ? { dimension: "query" as const, expression: fq } : fp ? { dimension: "page" as const, expression: fp } : undefined;
  const ids = [site.id];
  const account = await prisma.gaAccount.findUniqueOrThrow({ where: { id: site.accountId } });
  const live = { id: site.id, siteUrl: site.siteUrl, account };

  const [cur, prev, chart, types, prevTypes, idx, crawl, queries, pages, countries, devices, appearance] = await Promise.all([
    scTotals(ids, r.from, r.to),
    r.prev ? scTotals(ids, r.prev.from, r.prev.to) : null,
    scSeries(ids, r),
    scTypeTotals(ids, r.from, r.to),
    r.prev ? scTypeTotals(ids, r.prev.from, r.prev.to) : null,
    indexStats(ids),
    crawlDays(site.id),
    fp ? null : liveDimension(live, "query", r.from, r.to, { rowLimit: 5000, filter }),
    fq ? null : liveDimension(live, "page", r.from, r.to, { rowLimit: 5000, filter }),
    liveDimension(live, "country", r.from, r.to, { rowLimit: 250, filter }),
    liveDimension(live, "device", r.from, r.to, { rowLimit: 10, filter }),
    filter ? null : liveDimension(live, "searchAppearance", r.from, r.to, { rowLimit: 100 }),
  ]);
  const ix = idx.get(site.id) ?? INDEX_ZERO;
  const discover = types.get("discover") ?? SC_ZERO;
  const news = types.get("googleNews") ?? SC_ZERO;
  const liveError = [queries, pages, countries, devices].find((x) => x?.error)?.error;
  const drill = (k: "query" | "page", v: string) => `/analytics/search/sites/${site.id}?${new URLSearchParams({ ...scRangeParams(r), [k]: v })}`;
  const maps = (site.sitemapsGsc ?? []) as unknown as GscSitemap[];
  // Итоги с фильтром — по строкам разреза (ScDaily хранит только весь сайт).
  const filtered = filter ? (countries?.rows ?? []).reduce((a, x) => ({ clicks: a.clicks + x.clicks, impressions: a.impressions + x.impressions, posSum: a.posSum + x.position * x.impressions }), { clicks: 0, impressions: 0, posSum: 0 }) : null;

  return (
    <>
      <SiteHeader site={site} tab="overview" qs={qs} allTags={allTags} actions={<a href={`https://search.google.com/search-console?resource_id=${encodeURIComponent(site.siteUrl)}`} target="_blank" rel="noreferrer" className="btn-ghost btn-sm">Открыть в Search Console</a>} />
      <ScPeriodBar range={r} />
      {site.lastSyncError && <div className="mb-4"><Alert tone="warn">Последняя загрузка не удалась: {site.lastSyncError}</Alert></div>}
      {liveError && <div className="mb-4"><Alert tone="warn">Разрезы не загрузились из Google: {liveError}</Alert></div>}
      {filter && (
        <div className="mb-4 flex flex-wrap items-center gap-2 rounded-xl border border-line bg-surface px-4 py-3 text-[14px]">
          <span className="text-muted">{fq ? "Запрос:" : "Страница:"}</span>
          <b className="break-all">{fq ?? fp}</b>
          <Link href={`/analytics/search/sites/${site.id}${qs ? `?${qs}` : ""}`} className="btn-ghost btn-sm ml-auto">Убрать фильтр ×</Link>
        </div>
      )}

      {filtered ? (
        <ScKpis cur={filtered} prev={null} />
      ) : (
        <ScKpis
          cur={cur}
          prev={prev}
          extra={[
            { label: "В индексе", value: ix.total ? fmtInt(ix.indexed) : "—", hint: ix.total ? `из ${fmtInt(ix.total)}` : "не проверяли", href: `/analytics/search/sites/${site.id}/indexation` },
            { label: "Discover", value: fmtInt(discover.clicks), hint: `показов ${fmtInt(discover.impressions)}` },
            { label: "Google Новости", value: fmtInt(news.clicks), hint: `показов ${fmtInt(news.impressions)}` },
          ]}
        />
      )}
      {!filter && <Card className="mb-4"><ScChart cur={chart.cur} prev={chart.prev} grain={r.grain} metric={r.metric} prevLabel={r.compare === "year" ? "прошлый год" : "прошлый период"} /></Card>}

      {!filter && (
        <div className="grid gap-4 lg:grid-cols-2 mb-4">
          <Card title="Где показывается сайт" description="Типы поиска Google за период.">
            <div className="table-wrap">
              <table className="table">
                <thead><tr><th>Тип</th><th className="text-right">Клики</th><th className="text-right">Изменение</th><th className="text-right">Показы</th><th className="text-right col-sm">CTR</th><th className="text-right col-sm">Позиция</th></tr></thead>
                <tbody>
                  {SEARCH_TYPES.map((t) => {
                    const c = types.get(t) ?? SC_ZERO;
                    const p = prevTypes?.get(t) ?? null;
                    if (!c.impressions && !p?.impressions) return null;
                    return (
                      <tr key={t}>
                        <td className="font-medium">{SEARCH_TYPE_LABELS[t]}</td>
                        <td className="text-right tabular-nums font-semibold">{fmtInt(c.clicks)}</td>
                        <td className="text-right"><Delta d={prevTypes ? delta(c.clicks, p?.clicks ?? 0) : null} /></td>
                        <td className="text-right tabular-nums">{fmtInt(c.impressions)}</td>
                        <td className="text-right tabular-nums col-sm">{fmtCtr(ctrOf(c))}</td>
                        <td className="text-right tabular-nums col-sm">{t === "discover" || t === "googleNews" ? "—" : fmtPos(posOf(c))}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Card>
          <Card title="Сканирование и публикации" description={`За 60 дней. Последняя публикация: ${fmtDate(ix.lastPub)} (${ago(ix.lastPub)}), последнее сканирование: ${fmtDate(ix.lastCrawl)}.`}>
            {ix.total ? (
              <>
                <div className="help mb-1">Просканировано страниц за день (по дате последнего захода Google) · зелёная линия — в индексе</div>
                <DayBars days={crawl.keys} values={crawl.crawled} line={crawl.indexed} lineLabel="в индексе" />
                <div className="help mt-3 mb-1">Опубликовано / обновлено статей за день (по карте сайта)</div>
                <DayBars days={crawl.keys} values={crawl.published} color="var(--viz-prev)" height={90} />
              </>
            ) : (
              <p className="help">Появится после первой проверки индексации — вкладка «Индексация».</p>
            )}
          </Card>
        </div>
      )}

      <div className="grid gap-4 xl:grid-cols-2 mb-4">
        {queries && (
          <Card title={fp ? "Запросы этой страницы" : "Запросы"} description="Нажмите «страницы →», чтобы увидеть, какие страницы показываются по запросу.">
            <LiveTable rows={queries.rows.map((x) => ({ ...x, drill: fp ? undefined : drill("query", x.key) }))} keyLabel="Запрос" drillLabel="страницы" />
          </Card>
        )}
        {pages && (
          <Card title={fq ? "Страницы по этому запросу" : "Страницы"} description="Нажмите «запросы →», чтобы увидеть запросы страницы.">
            <LiveTable rows={pages.rows.map((x) => ({ ...x, label: x.key.replace(/^https?:\/\/[^/]+/, "") || "/", drill: fq ? undefined : drill("page", x.key) }))} keyLabel="Страница" link drillLabel="запросы" />
          </Card>
        )}
      </div>
      <div className="grid gap-4 lg:grid-cols-3 mb-4">
        <Card title="Страны"><LiveTable rows={(countries?.rows ?? []).map((x) => ({ ...x, label: countryLabel(x.key) }))} keyLabel="Страна" initial={10} /></Card>
        <Card title="Устройства"><LiveTable rows={(devices?.rows ?? []).map((x) => ({ ...x, label: DEVICE_LABELS[x.key] ?? x.key }))} keyLabel="Устройство" searchable={false} initial={5} /></Card>
        {appearance && <Card title="Вид в выдаче" description="Расширенные результаты, видео, AMP и т.п."><LiveTable rows={appearance.rows} keyLabel="Вид" searchable={false} initial={10} /></Card>}
      </div>

      {!filter && (
        <Card title="Карты сайта в Search Console" description={site.sitemapsGscAt ? `Обновлено ${fmtDate(site.sitemapsGscAt, true)}. Ошибки и предупреждения — как их видит Google.` : "Загрузятся при следующей синхронизации."}>
          {maps.length ? (
            <div className="table-wrap">
              <table className="table">
                <thead><tr><th>Карта</th><th className="text-right">Отправлено</th><th className="text-right">Проиндексировано</th><th className="text-right">Ошибки</th><th className="text-right">Предупр.</th><th className="text-right col-sm">Отправлена</th><th className="text-right col-sm">Прочитана</th></tr></thead>
                <tbody>
                  {maps.map((m) => (
                    <tr key={m.path}>
                      <td className="break-all text-[13px]"><a href={m.path} target="_blank" rel="noreferrer" className="hover:underline">{m.path}</a> {m.isIndex && <Badge tone="neutral">индекс</Badge>} {m.isPending && <Badge tone="warn">в обработке</Badge>}</td>
                      <td className="text-right tabular-nums">{fmtInt(m.submitted)}</td>
                      <td className="text-right tabular-nums">{m.indexed ? fmtInt(m.indexed) : "—"}</td>
                      <td className={`text-right tabular-nums ${m.errors ? "text-danger font-semibold" : ""}`}>{fmtInt(m.errors)}</td>
                      <td className={`text-right tabular-nums ${m.warnings ? "text-warn font-semibold" : ""}`}>{fmtInt(m.warnings)}</td>
                      <td className="text-right col-sm text-[13px]">{fmtDate(m.lastSubmitted)}</td>
                      <td className="text-right col-sm text-[13px]">{fmtDate(m.lastDownloaded)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="help">В Search Console не отправлено ни одной карты сайта.</p>
          )}
        </Card>
      )}
      {queries?.fetchedAt && <p className="help mt-3">Разрезы получены из Google {fmtDate(queries.fetchedAt, true)} (кэш до 6 часов).</p>}
    </>
  );
}
