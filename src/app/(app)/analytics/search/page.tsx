import { Prisma } from "@prisma/client";
import Link from "next/link";
import { prisma } from "@/lib/db";
import { accountWhere, requireAnalytics } from "@/lib/analytics/access";
import { fmtInt, plural } from "@/lib/analytics/format";
import { scContext, prevLabel } from "@/lib/gsc/page";
import { ctrOf, indexStats, INDEX_ZERO, posOf, scPerSite, scSeries, scSparkKeys, scTotals, scTypeTotals, SC_ZERO } from "@/lib/gsc/query";
import { requestIndexCheckAllAction } from "@/actions/gsc";
import { AnalyticsNav } from "@/components/analytics/AnalyticsNav";
import { ScPeriodBar } from "@/components/gsc/ScPeriodBar";
import { ScKpis } from "@/components/gsc/ScKpis";
import { ScChart } from "@/components/gsc/ScChart";
import { ScSitesTable, type ScSiteRow } from "@/components/gsc/ScSitesTable";
import { siteDates } from "@/lib/gsc/dates";
import { TR_ZERO, translationCounts, trProblems } from "@/lib/gsc/translation";
import { TagChips } from "@/components/gsc/TagChips";
import { SubmitButton } from "@/components/ui/SubmitButton";
import { Alert, Card, Empty, PageHeader, type SearchParams } from "@/components/ui";

export const dynamic = "force-dynamic";

/** Search Console — обзор всех сайтов (или метки/страны): клики, показы, CTR, позиция, индексация, Discover и Новости. */
export default async function SearchHome({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const me = await requireAnalytics();
  const params = await searchParams;
  const ctx = await scContext(me, params);
  const { range: r, ids, list } = ctx;

  if (!ctx.sites.length) {
    const [accounts, sites] = await Promise.all([prisma.gaAccount.count({ where: accountWhere(me) }), prisma.scSite.count({ where: { removed: false, account: accountWhere(me) } })]);
    return (
      <>
        <PageHeader title="Search Console" subtitle="Все сайты из Google Search Console в одном кабинете: клики, показы, позиции, запросы, страницы, индексация." />
        <AnalyticsNav />
        <Empty
          title={sites ? "Выберите, какие сайты показывать" : accounts ? "Обновите список сайтов Search Console" : "Подключите Google-аккаунт"}
          hint={sites ? "Аккаунт подключён, но ни один сайт пока не включён. В настройках отметьте сайты — история за 16 месяцев загрузится за пару минут." : accounts ? "Аккаунт подключён, но список сайтов Search Console пуст. Откройте настройки и нажмите «Обновить список сайтов» (или переподключите аккаунт, чтобы дать доступ к Search Console)." : "Нажмите «Подключить Google-аккаунт» в настройках. Аккаунтов можно подключить сколько угодно — как ящики в почтовой программе."}
          action={<Link href="/analytics/search/settings" className="btn-brand">Открыть настройки</Link>}
        />
      </>
    );
  }

  const [cur, prev, chart, stats, types, idx, last24, seen, trc, dates] = await Promise.all([
    scTotals(ids, r.from, r.to),
    r.prev ? scTotals(ids, r.prev.from, r.prev.to) : null,
    scSeries(ids, r),
    scPerSite(ids, r),
    scTypeTotals(ids, r.from, r.to),
    indexStats(ids),
    prisma.scSite.findMany({ where: { id: { in: ids } }, select: { id: true, paused: true, note: true, last24Clicks: true, last24Impr: true, last24PrevClicks: true, last24PrevImpr: true, last24Until: true } }),
    // Когда сайт последний раз был в Discover / Google Новостях (за всю загруженную историю, 16 мес).
    prisma.$queryRaw<Array<{ siteId: string; type: string; last: Date }>>(Prisma.sql`SELECT siteId, type, MAX(date) last FROM ScDaily WHERE siteId IN (${Prisma.join(ids)}) AND type IN ('discover', 'googleNews') AND impressions > 0 GROUP BY siteId, type`),
    translationCounts(ids),
    siteDates(ids),
  ]);
  const spark = scSparkKeys(r);
  const l24 = new Map(last24.map((x) => [x.id, x]));
  const lastSeen = (id: string, type: string) => { const d = seen.find((x) => x.siteId === id && x.type === type)?.last; return d ? new Date(d).toISOString().slice(0, 10) : null; };
  const allTags = ctx.tags.map((t) => t.tag);
  const rows: ScSiteRow[] = list.map((s) => {
    const st = stats.get(s.id) ?? { cur: SC_ZERO, prev: null, spark: [], discover: SC_ZERO, news: SC_ZERO };
    const ix = idx.get(s.id) ?? INDEX_ZERO;
    return {
      id: s.id, name: s.name, host: s.host, tags: s.tags, countries: s.countries,
      clicks: st.cur.clicks, prevClicks: st.prev?.clicks ?? null, impressions: st.cur.impressions, prevImpressions: st.prev?.impressions ?? null,
      ctr: ctrOf(st.cur), position: posOf(st.cur), prevPosition: st.prev ? posOf(st.prev) : null, spark: st.spark,
      discover: st.discover.clicks, discoverImpr: st.discover.impressions, news: st.news.clicks, newsImpr: st.news.impressions,
      indexed: ix.indexed, total: ix.total, lastPub: ix.lastPub?.toISOString() ?? null, lastCrawl: ix.lastCrawl?.toISOString() ?? null,
      backfilling: s.backfilling, error: s.lastSyncError,
      discoverLast: lastSeen(s.id, "discover"), newsLast: lastSeen(s.id, "googleNews"),
      c24: l24.get(s.id)?.last24Clicks ?? null, i24: l24.get(s.id)?.last24Impr ?? null,
      c24prev: l24.get(s.id)?.last24PrevClicks ?? null, i24prev: l24.get(s.id)?.last24PrevImpr ?? null,
      until24: l24.get(s.id)?.last24Until?.toISOString() ?? null,
      paused: l24.get(s.id)?.paused ?? false, note: l24.get(s.id)?.note ?? "",
      dates: dates.get(s.id) ?? null,
      trTotal: trc.get(s.id)?.total ?? 0, trBad: trProblems(trc.get(s.id) ?? TR_ZERO),
    };
  });
  const totalIdx = rows.reduce((a, x) => ({ indexed: a.indexed + x.indexed, total: a.total + x.total }), { indexed: 0, total: 0 });
  const discover = types.get("discover") ?? SC_ZERO;
  const news = types.get("googleNews") ?? SC_ZERO;
  const loading = list.filter((s) => s.backfilling && !s.lastSyncError).length;
  const errors = list.filter((s) => s.lastSyncError).length;
  const title = ctx.tag ? `Метка «${ctx.tag}»` : ctx.country ? `Страна ${ctx.country}` : "Search Console";

  return (
    <>
      <PageHeader
        title={title}
        subtitle={`${list.length} ${plural(list.length, "сайт", "сайта", "сайтов")} из Google Search Console. Цифры обновляются каждые 3 часа, Google досчитывает данные 2 дня.`}
        actions={
          <>
            <a href={`/api/analytics/gsc/export?kind=sites&${ctx.qs}`} className="btn-ghost btn-sm">Скачать CSV</a>
            <form action={requestIndexCheckAllAction}><SubmitButton className="btn-ghost btn-sm" pendingText="Ставим…" confirm="Поставить проверку индексации всех сайтов в очередь? Google даёт ~2000 проверок в сутки на сайт — большие сайты проверятся за несколько дней.">Проверить индексацию всех</SubmitButton></form>
          </>
        }
      />
      <AnalyticsNav />
      <ScPeriodBar range={r} />
      <TagChips tags={ctx.tags} active={ctx.tag} total={ctx.sites.length} href={(tag) => ctx.link("/analytics/search", { tag })} country={ctx.country} clearCountry={ctx.link("/analytics/search", { country: undefined })} />
      {(loading > 0 || errors > 0) && (
        <div className="mb-4"><Alert tone={errors ? "warn" : "neutral"}>
          {loading > 0 && <>Для {loading} {plural(loading, "сайта", "сайтов", "сайтов")} история ещё загружается — обновите страницу через минуту. </>}
          {errors > 0 && <>У {errors} {plural(errors, "сайта", "сайтов", "сайтов")} ошибка загрузки — подробности в <Link href="/analytics/search/settings" className="underline">настройках</Link>.</>}
        </Alert></div>
      )}
      <ScKpis
        cur={cur}
        prev={prev}
        extra={[
          { label: "В индексе", value: totalIdx.total ? `${fmtInt(totalIdx.indexed)}` : "—", hint: totalIdx.total ? `из ${fmtInt(totalIdx.total)} в картах` : "ещё не проверяли" },
          { label: "Discover", value: fmtInt(discover.clicks), hint: `показов ${fmtInt(discover.impressions)}` },
          { label: "Google Новости", value: fmtInt(news.clicks), hint: `показов ${fmtInt(news.impressions)}` },
        ]}
      />
      <Card className="mb-4"><ScChart cur={chart.cur} prev={chart.prev} grain={r.grain} metric={r.metric} prevLabel={prevLabel(r)} /></Card>
      <Card title="Сайты" description="Нажмите на сайт — запросы, страницы, страны, устройства и индексация. Метки можно менять прямо в строке.">
        <ScSitesTable rows={rows} qs={ctx.qs} allTags={allTags} sparkKeys={spark.keys} sparkWeek={spark.grain === "week"} />
      </Card>
    </>
  );
}
