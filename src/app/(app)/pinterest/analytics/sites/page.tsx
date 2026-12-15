import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { Empty, PageHeader, type SearchParams, sp } from "@/components/ui";
import { buildCrm, loadCrm } from "@/lib/projects/crm";
import { CrmSites } from "@/components/pinanalytics/CrmSites";

export const dynamic = "force-dynamic";

/**
 * «CRM Pinterest → Сайты»: одна строка = сайт, все команды. Трафик / Доход / Заливка / Пины — виды одной таблицы (наборы колонок),
 * период — день / 7 дней / 30 дней. Строка раскрывается в карточку сайта с графиком за 30 дней. Только главным админам.
 */
export default async function CrmSitesPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const me = await requireUser();
  if (!me.superAdmin) redirect("/pinterest/analytics/pins");
  const q = await searchParams;
  const data = (await loadCrm()) ?? (await buildCrm());
  return (
    <div>
      <PageHeader title="Сайты" subtitle="Все сайты всех команд одной таблицей. Вид переключает колонки: трафик, доход, заливка, пины. Нажмите на сайт — откроется его карточка." />
      {!data.sites.length ? <Empty title="Данных пока нет" hint="Сводка появится после ближайшего пересчёта (раз в 15 минут)." /> : (
        <CrmSites sites={data.sites} teams={data.teams} signals={data.signals} clusters={data.clusters ?? []} today={data.today} initialQ={sp(q, "q") ?? ""} initialTeam={sp(q, "team") ?? ""} initialView={sp(q, "view") ?? ""} />
      )}
    </div>
  );
}
