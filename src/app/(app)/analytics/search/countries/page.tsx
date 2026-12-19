import { requireAnalytics } from "@/lib/analytics/access";
import { scContext } from "@/lib/gsc/page";
import { scPerSite } from "@/lib/gsc/query";
import { AnalyticsNav } from "@/components/analytics/AnalyticsNav";
import { ScPeriodBar } from "@/components/gsc/ScPeriodBar";
import { GroupAgg } from "@/components/gsc/GroupAgg";
import { Card, Empty, PageHeader, type SearchParams } from "@/components/ui";

export const dynamic = "force-dynamic";

const regionName = (code: string) => {
  try {
    return new Intl.DisplayNames(["ru"], { type: "region" }).of(code) ?? code;
  } catch {
    return code;
  }
};

/** Страны: сайты по целевой стране (задаётся в настройках сайта) — число сайтов, клики и показы за период. */
export default async function SearchCountries({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const me = await requireAnalytics();
  const ctx = await scContext(me, await searchParams);
  const stats = await scPerSite(ctx.sites.map((s) => s.id), ctx.range);
  const codes = [...new Set(ctx.sites.flatMap((s) => s.countries))].sort();
  const groups = codes.map((c) => ({ key: c, label: `${regionName(c)} (${c})`, siteIds: ctx.sites.filter((s) => s.countries.includes(c)).map((s) => s.id), href: ctx.link("/analytics/search", { country: c, tag: undefined }) }));
  const none = ctx.sites.filter((s) => !s.countries.length).length;
  return (
    <>
      <PageHeader title="Страны" subtitle="Трафик сайтов по их целевой стране. Страну сайта указывают в его настройках (US, GB, DE…)." />
      <AnalyticsNav />
      <ScPeriodBar range={ctx.range} />
      {groups.length ? (
        <Card description={`Нажмите на страну — откроется обзор её сайтов.${none ? ` Без страны: ${none} сайтов.` : ""} Откуда на самом деле приходят люди, видно на странице каждого сайта (блок «Страны»).`}><GroupAgg groups={groups} stats={stats} title="Страна" /></Card>
      ) : (
        <Empty title="Странам сайты ещё не назначены" hint="Откройте сайт → «Настройки» и впишите целевые страны (например US, CA). Здесь появится трафик по каждой стране." />
      )}
    </>
  );
}
