import { requireAnalytics } from "@/lib/analytics/access";
import { scContext } from "@/lib/gsc/page";
import { scPerSite } from "@/lib/gsc/query";
import { AnalyticsNav } from "@/components/analytics/AnalyticsNav";
import { ScPeriodBar } from "@/components/gsc/ScPeriodBar";
import { GroupAgg } from "@/components/gsc/GroupAgg";
import { Card, Empty, PageHeader, type SearchParams } from "@/components/ui";

export const dynamic = "force-dynamic";

/** Метки: сколько сайтов, сколько кликов и показов за период по каждой метке. */
export default async function SearchTags({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const me = await requireAnalytics();
  const ctx = await scContext(me, await searchParams);
  const stats = await scPerSite(ctx.sites.map((s) => s.id), ctx.range);
  const untagged = ctx.sites.filter((s) => !s.tags.length).map((s) => s.id);
  const groups = [
    ...ctx.tags.map((t) => ({ key: t.tag, label: t.tag, siteIds: ctx.sites.filter((s) => s.tags.includes(t.tag)).map((s) => s.id), href: ctx.link("/analytics/search", { tag: t.tag, country: undefined }) })),
    ...(untagged.length ? [{ key: "", label: "Без метки", siteIds: untagged, href: ctx.link("/analytics/search", { tag: undefined, country: undefined }) }] : []),
  ];
  return (
    <>
      <PageHeader title="Метки" subtitle="Трафик из Google по меткам сайтов. Метки ставятся прямо в таблице сайтов на обзоре или в настройках сайта." />
      <AnalyticsNav />
      <ScPeriodBar range={ctx.range} />
      {ctx.tags.length ? (
        <Card description="Нажмите на метку — откроется обзор только её сайтов. Сайт с несколькими метками учитывается в каждой."><GroupAgg groups={groups} stats={stats} title="Метка" /></Card>
      ) : (
        <Empty title="Меток пока нет" hint="Добавьте метки сайтам (например «мода», «декор», «WexOra») — кнопкой «+ метка» в таблице сайтов на обзоре." />
      )}
    </>
  );
}
