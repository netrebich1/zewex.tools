import { prisma } from "@/lib/db";
import { requireUploader } from "@/lib/uploader/access";
import { Alert, Card, PageHeader } from "@/components/ui";
import { IdealmediaBookmark } from "@/components/uploader/IdealmediaBookmark";

export const dynamic = "force-dynamic";

const dt = (d: Date | string | null) => (d ? new Date(d).toLocaleString("ru-RU", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Kyiv" }) : "—");

/** Доходы IdealMedia: закладка для Chrome, приём данных от неё и состояние подключённых кабинетов. */
export default async function IdealmediaPage() {
  const me = await requireUploader();
  if (!me.superAdmin) return <Alert tone="warn">Доходы IdealMedia передаёт только главный администратор.</Alert>;
  const [teams, accs] = await Promise.all([
    prisma.team.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }),
    prisma.prjRevAccount.findMany({ where: { source: "idealmedia" }, orderBy: { createdAt: "asc" }, select: { id: true, label: true, teamId: true, lastSyncAt: true, sites: true } }),
  ]);
  const teamName = new Map(teams.map((t) => [t.id, t.name]));
  const sums = accs.length ? await prisma.prjRevStat.groupBy({ by: ["accountId"], where: { accountId: { in: accs.map((a) => a.id) } }, _sum: { revenue: true }, _min: { day: true }, _max: { day: true } }) : [];
  const sumOf = new Map(sums.map((s) => [s.accountId, s]));
  return (
    <div className="space-y-5">
      <PageHeader title="Доходы IdealMedia" subtitle="У IdealMedia нет ключа API, поэтому доходы передаёт закладка из вашего браузера: открыли кабинет, нажали закладку — цифры по сайтам и дням в портале." />
      {accs.length > 0 && (
        <Card title="Подключённые кабинеты IdealMedia">
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Кабинет</th><th>Чей (команда)</th><th>Последняя передача</th><th>Дни в портале</th><th>Заработок за эти дни</th><th>Сайтов</th></tr></thead>
              <tbody>{accs.map((a) => {
                const s = sumOf.get(a.id);
                const old = !a.lastSyncAt || Date.now() - a.lastSyncAt.getTime() > 8 * 86_400_000;
                return (
                  <tr key={a.id}>
                    <td className="font-semibold">{a.label}</td>
                    <td>{teamName.get(a.teamId) ?? ""}</td>
                    <td className={old ? "text-warn font-semibold" : ""}>{dt(a.lastSyncAt)}{old ? " — пора нажать закладку" : ""}</td>
                    <td className="tabular-nums">{s?._min.day ? `${s._min.day} — ${s._max.day}` : "—"}</td>
                    <td className="tabular-nums">{s?._sum.revenue != null ? `$${s._sum.revenue.toFixed(2)}` : "—"}</td>
                    <td className="tabular-nums">{Array.isArray(a.sites) ? a.sites.length : "—"}</td>
                  </tr>
                );
              })}</tbody>
            </table>
          </div>
        </Card>
      )}
      <IdealmediaBookmark teams={teams} />
    </div>
  );
}
