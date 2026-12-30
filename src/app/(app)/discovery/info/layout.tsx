import { InfoNav } from "@/components/info/InfoNav";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { infoPostWhere } from "@/lib/info/access";

export default async function InfoLayout({ children }: { children: React.ReactNode }) {
  const me = await getCurrentUser();
  const review = me ? await prisma.infoPost.count({ where: { ...(await infoPostWhere(me)), status: { in: ["REVIEW_PENDING", "NEEDS_REWORK"] } } }).catch(() => 0) : 0;
  return (
    <div>
      <InfoNav counts={{ review }} />
      {children}
    </div>
  );
}
