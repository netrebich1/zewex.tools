import { prisma } from "@/lib/db";
import { decryptSecret } from "@/lib/crypto";
import { requireUploader } from "@/lib/uploader/access";
import { mediavineKeyInfo } from "@/lib/projects/revenue";
import { Alert, Card, PageHeader } from "@/components/ui";
import { MediavineBookmark } from "@/components/uploader/MediavineBookmark";

export const dynamic = "force-dynamic";

const dt = (d: Date | string | null) => (d ? new Date(d).toLocaleString("ru-RU", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Kyiv" }) : "—");

/** Обновление ключа Mediavine в два клика: закладка для Chrome, приём ключа от неё и состояние подключённых аккаунтов. */
export default async function MediavinePage() {
  const me = await requireUploader();
  if (!me.superAdmin) return <Alert tone="warn">Ключ Mediavine обновляет только главный администратор.</Alert>;
  const [teams, accs] = await Promise.all([
    prisma.team.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }),
    prisma.prjRevAccount.findMany({ where: { source: "mediavine" }, orderBy: { createdAt: "asc" }, select: { id: true, label: true, teamId: true, secretEnc: true, lastSyncAt: true, lastError: true, sites: true } }),
  ]);
  const teamName = new Map(teams.map((t) => [t.id, t.name]));
  const rows = accs.map((a) => {
    let exp: string | null = null;
    try { exp = mediavineKeyInfo(decryptSecret(a.secretEnc))?.exp ?? null; } catch { /* ключ не читается */ }
    const left = exp ? Math.floor((Date.parse(exp) - Date.now()) / 86_400_000) : -1;
    return { id: a.id, label: a.label, team: teamName.get(a.teamId) ?? "", exp, left, sync: a.lastSyncAt, err: a.lastError, sites: Array.isArray(a.sites) ? a.sites.length : 0 };
  });
  return (
    <div className="space-y-5">
      <PageHeader title="Ключ Mediavine" subtitle="Доходы Mediavine портал собирает сам каждые 6 часов. Раз в 7 дней ему нужен новый ключ — закладка передаёт его в два клика." />
      {rows.length > 0 && (
        <Card title="Подключённые аккаунты Mediavine">
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Аккаунт</th><th>Команда</th><th>Ключ действует до</th><th>Последний сбор</th><th>Сайтов</th><th>Состояние</th></tr></thead>
              <tbody>{rows.map((r) => (
                <tr key={r.id}>
                  <td className="font-semibold">{r.label}</td>
                  <td>{r.team}</td>
                  <td className={r.left < 0 ? "text-danger font-semibold" : r.left < 2 ? "text-warn font-semibold" : ""}>{r.exp ? `${dt(r.exp)} (${r.left < 0 ? "истёк" : `ещё ${r.left} дн.`})` : "не читается"}</td>
                  <td>{dt(r.sync)}</td>
                  <td className="tabular-nums">{r.sites || "—"}</td>
                  <td className={r.err ? "text-danger" : "text-ok"}>{r.err ?? (r.sync ? "собирается" : "ждёт первого сбора (до 10 минут)")}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        </Card>
      )}
      <MediavineBookmark teams={teams} />
    </div>
  );
}
