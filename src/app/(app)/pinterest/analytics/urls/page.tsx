import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { seesAllSites } from "@/lib/permissions";
import { Empty, PageHeader, type SearchParams, sp } from "@/components/ui";
import { UrlTable, type UrlRow } from "@/components/pinanalytics/UrlTable";
import { loadCrm } from "@/lib/projects/crm";

export const dynamic = "force-dynamic";

const TZ = process.env.SHEETS_TZ || "Europe/Kyiv";
const MIN_VISITS = 35;

/**
 * «Аналитика Pinterest → URL»: трафик страниц из Яндекс Метрики за 7 дней против предыдущих 7 — что выросло, что упало, по сайтам.
 * Строки готовит воркер (urlTabTick → PrjUrlRow): статьи моложе 7 дней, служебные страницы и страницы вне сезона сюда не попадают.
 */
export default async function PinAnalyticsUrlsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const me = await requireUser();
  const wantSite = sp(await searchParams, "site") ?? "";
  const rows = await prisma.prjUrlRow.findMany({ where: seesAllSites(me) ? {} : { teamId: { in: me.teamIds } }, orderBy: { v7: "desc" } });
  // Общий трафик кластеров — из сводки CRM (воркер, раз в 15 минут); сотрудник видит только сайты своих команд.
  const crm = await loadCrm();
  const mine = seesAllSites(me) ? null : new Set((await prisma.team.findMany({ where: { id: { in: me.teamIds } }, select: { slug: true } })).map((t) => t.slug));
  const clusters = (crm?.clusters ?? []).filter((c) => !mine || mine.has(c.team));
  const today = new Date().toLocaleDateString("en-CA", { timeZone: TZ });
  const asOf = rows.reduce((m, r) => (r.asOf > m ? r.asOf : m), "");
  const list: UrlRow[] = rows.map((r) => ({ site: r.site, kind: r.kind, url: r.url, type: r.type, keyword: r.keyword, topic: r.topic, niche: r.niche, published: r.published, age: r.age, v7: r.v7, p7: r.p7, d1: r.d1, pd: r.pd, pins: r.pins, lastPin: r.lastPin, season: r.season, state: r.state, rec: r.rec }));
  return (
    <div>
      <PageHeader title="Страницы" subtitle={`Трафик страниц и кластеров за 7 дней против предыдущих 7 (Яндекс Метрика${asOf ? `, данные до ${asOf.slice(8, 10)}.${asOf.slice(5, 7)}` : ""}).`} />
      {!list.length ? <Empty title="Данных пока нет" hint="Строки появятся после ближайшего пересчёта (раз в 30 минут) для команд с подключённой Метрикой" /> : <UrlTable rows={list} today={today} minVisits={MIN_VISITS} clusters={clusters} asOf={asOf} initialSite={list.some((r) => r.site === wantSite) ? wantSite : ""} />}
    </div>
  );
}
