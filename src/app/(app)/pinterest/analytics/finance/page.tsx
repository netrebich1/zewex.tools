import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { Empty, PageHeader } from "@/components/ui";
import { loadPinFin } from "@/lib/projects/pinfin";
import { PinFin } from "@/components/pinanalytics/PinFin";

export const dynamic = "force-dynamic";

/** «CRM Pinterest → PinFin»: доход рекламных сетей против расхода на ключи API по месяцам, командам, сайтам и видам работ. Только владельцу и главным администраторам. */
export default async function PinFinPage() {
  const me = await requireUser();
  if (!me.superAdmin) redirect("/pinterest/analytics/pins");
  const data = await loadPinFin();
  return (
    <div>
      <PageHeader title="PinFin" subtitle="Деньги Pinterest-направления: сколько принесла реклама и сколько ушло на ключи API — по месяцам, командам, сайтам и видам работ." />
      {data ? <PinFin data={data} /> : <Empty title="Снимок ещё не собран" hint="Он появится в течение часа." />}
    </div>
  );
}
