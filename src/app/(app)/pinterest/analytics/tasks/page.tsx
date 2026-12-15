import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { PageHeader } from "@/components/ui";
import { SIGNAL_TYPES, loadNotes } from "@/lib/projects/crm";
import { CrmTasks } from "@/components/pinanalytics/CrmTasks";

export const dynamic = "force-dynamic";

/** «CRM Pinterest → Задачи»: уведомления, которые владелец перевёл в задачу, плюс задачи, заведённые руками. Только главным админам. */
export default async function CrmTasksPage() {
  const me = await requireUser();
  if (!me.superAdmin) redirect("/pinterest/analytics/pins");
  const notes = await loadNotes(["task", "done"]);
  return (
    <div>
      <PageHeader title="Задачи" subtitle="Задачи по Pinterest: уведомления, переведённые в задачу на «Сегодня», и свои. Метка показывает, есть ли причина до сих пор." />
      <CrmTasks notes={notes} types={SIGNAL_TYPES} />
    </div>
  );
}
