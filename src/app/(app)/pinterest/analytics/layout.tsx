import { PinAnalyticsNav } from "@/components/pinanalytics/PinAnalyticsNav";

export default function PinAnalyticsLayout({ children }: { children: React.ReactNode }) {
  return (
    <div>
      <PinAnalyticsNav />
      {children}
    </div>
  );
}
