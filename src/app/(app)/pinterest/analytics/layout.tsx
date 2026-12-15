import { requireUser } from "@/lib/auth";
import { PinAnalyticsNav } from "@/components/pinanalytics/PinAnalyticsNav";

export default async function PinAnalyticsLayout({ children }: { children: React.ReactNode }) {
  const me = await requireUser();
  return (
    <div>
      <PinAnalyticsNav crm={me.superAdmin} />
      {children}
    </div>
  );
}
