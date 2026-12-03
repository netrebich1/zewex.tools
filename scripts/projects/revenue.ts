/** Ручной сбор доходов по всем аккаунтам рекламных сетей (на сервере, с .env): `npx tsx scripts/projects/revenue.ts [ezoic|adsense]`. Не дожидается расписания воркера. */
import { prisma } from "@/lib/db";
import { syncAccount } from "@/lib/projects/revenue";

async function main() {
  const only = process.argv[2]; // необязательно: ezoic | adsense
  const accounts = await prisma.prjRevAccount.findMany({ where: only ? { source: only } : {}, orderBy: [{ source: "asc" }, { createdAt: "asc" }], select: { id: true, source: true, label: true } });
  if (!accounts.length) { console.log("аккаунтов нет"); return; }
  for (const a of accounts) {
    const t = Date.now();
    try {
      const r = await syncAccount(a.id);
      console.log(`OK ${a.source} «${a.label}»: сайтов ${r.sites}, с данными ${r.withData}, строк ${r.days}${r.failed.length ? `, не собраны: ${r.failed.join(", ")}` : ""} (${Math.round((Date.now() - t) / 1000)} с)`);
    } catch (e) { console.error(`ERR ${a.source} «${a.label}»: ${e instanceof Error ? e.message : e}`); process.exitCode = 1; }
  }
}

main().finally(() => prisma.$disconnect());
