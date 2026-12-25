/** Пробный прогон автовозврата (lib/uploader/requeue.ts) по всем аккаунтам: ничего не пишет, показывает, что сделал бы тик. */
import { prisma } from "@/lib/db";
import { autoRequeueSite } from "@/lib/uploader/requeue";

(async () => {
  const accs = await prisma.uplAccount.findMany({ where: { pinUsername: { not: null } }, select: { pinSiteId: true, pinUsername: true } });
  const names = new Map((await prisma.pinSite.findMany({ where: { id: { in: accs.map((a) => a.pinSiteId) } }, select: { id: true, name: true } })).map((s) => [s.id, s.name] as const));
  for (const a of accs) {
    const r = await autoRequeueSite(a.pinSiteId, a.pinUsername!, Date.now(), true);
    if (r) console.log(`${names.get(a.pinSiteId)}: дни с потерей ${r.days.join(", ")} → вернуть ${r.lost} пинов с ${r.start}, конец очереди ${r.lastBefore || "—"} → ${r.lastAfter}`);
  }
  await prisma.$disconnect(); process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
