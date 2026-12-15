import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { PinAnalyticsNav } from "@/components/pinanalytics/PinAnalyticsNav";

export default async function PinAnalyticsLayout({ children }: { children: React.ReactNode }) {
  const me = await requireUser();
  const tasks = me.superAdmin ? await prisma.prjCrmSignal.count({ where: { state: { in: ["task", "work"] } } }).catch(() => 0) : 0;
  return (
    <div>
      <PinAnalyticsNav crm={me.superAdmin} tasks={tasks} />
      {children}
    </div>
  );
}
