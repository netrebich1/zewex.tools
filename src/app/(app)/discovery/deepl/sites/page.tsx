import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { Badge, Card, PageHeader } from "@/components/ui";
import { ActionForm } from "@/components/ActionForm";
import { SubmitButton } from "@/components/ui/SubmitButton";
import { DeeplNav } from "@/components/deepl/DeeplNav";
import { findDeeplSites, requestDeeplRun, syncDeeplSite, toggleDeeplSite } from "@/actions/deeplKeys";
import { getSettings, reserveKeys, sitePace, targetFor } from "@/lib/deepl/keysync";
import { fmtDate } from "@/lib/utils";

export const dynamic = "force-dynamic";

/** Сайты с плагином «DeepL ключі»: сколько ключей стоит и в каком они состоянии, обход по кнопке. */
export default async function DeeplSitesPage() {
  await requireUser();
  const [sites, links, settings, reserve, pace] = await Promise.all([
    prisma.deeplSite.findMany({ orderBy: { domain: "asc" } }),
    prisma.deeplKeySite.findMany({ where: { removedAt: null }, select: { accessId: true, status: true, installedBy: true, charUsed: true, charLimit: true, key: { select: { hint: true } } } }),
    getSettings(),
    reserveKeys(),
    sitePace(),
  ]);
  const bySite = new Map<string, typeof links>();
  for (const l of links) bySite.set(l.accessId, [...(bySite.get(l.accessId) ?? []), l]);
  const n = (accessId: string, ...st: string[]) => (bySite.get(accessId) ?? []).filter((l) => st.includes(l.status)).length;
  const working = (accessId: string) => (bySite.get(accessId) ?? []).filter((l) => l.status === "ok" || l.status === "new");
  const free = (accessId: string) => working(accessId).reduce((a, l) => a + Math.max(0, (l.charLimit ?? 500_000) - (l.charUsed ?? 0)), 0);
  const k = (v: number) => (v >= 1_000_000 ? `${(v / 1_000_000).toLocaleString("ru-RU", { maximumFractionDigits: 1 })} млн` : `${Math.round(v / 1000)} тыс.`);
  const dead = sites.filter((s) => s.enabled && (bySite.get(s.accessId)?.length ?? 0) > 0 && n(s.accessId, "ok", "new") === 0).length;

  return (
    <>
      <DeeplNav />
      <PageHeader
        title="Сайты с ключами DeepL"
        subtitle={`Портал заходит на каждый сайт через плагин «DeepL ключі», просит его проверить ключи в DeepL и, если ключ заблокирован, ставит вместо него ключ из резерва. Если резерв пуст, а на сайте меньше двух рабочих ключей, портал ставит туда «общий» ключ с сайта, где свободных ключей больше всего (на том сайте ключ остаётся), и снимает его, когда своих ключей снова полная норма. Обход по расписанию: раз в ${settings.everyHours} ч. Автозамена ${settings.autoReplace ? "включена" : "выключена"}. Последний обход: ${fmtDate(settings.lastRunAt)}.`}
        actions={
          <>
            <ActionForm action={requestDeeplRun} className="inline">
              <SubmitButton className="btn-primary btn-sm" pendingText="…">Обойти все сайты сейчас</SubmitButton>
            </ActionForm>
            <ActionForm action={findDeeplSites} className="inline">
              <SubmitButton className="btn-ghost btn-sm" pendingText="Ищу…">Найти новые сайты</SubmitButton>
            </ActionForm>
          </>
        }
      />

      <div className="grid grid-cols-2 gap-3 mb-5 sm:grid-cols-4">
        {[
          { label: "Сайтов в обходе", value: sites.filter((s) => s.enabled).length },
          { label: "Сайтов без рабочих ключей", value: dead },
          { label: "Заблокированных ключей на сайтах", value: links.filter((l) => l.status === "invalid").length },
          { label: "Ключей в резерве", value: reserve.length },
        ].map((s) => (
          <div key={s.label} className="kpi">
            <div className="kpi-value">{s.value}</div>
            <div className="help">{s.label}</div>
          </div>
        ))}
      </div>

      <Card title={`Сайты (${sites.length})`} description="Сюда попадают украинские сайты из раздела «Сайты», на которых стоит плагин версии 3.4 или новее и у которых заполнены логин администратора и Application Password.">
        {sites.length === 0 ? <p className="help">Сайтов пока нет. Нажмите «Найти новые сайты».</p> : (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Сайт</th><th>Рабочих / норма</th><th>Свободно символов</th><th>Расход в день</th><th>Исчерпано</th><th>Заблокировано</th><th>Последний обход</th><th></th></tr></thead>
              <tbody>
                {sites.map((s) => {
                  const ok = n(s.accessId, "ok", "new");
                  const total = bySite.get(s.accessId)?.length ?? 0;
                  return (
                    <tr key={s.id} className={s.enabled ? "" : "opacity-60"}>
                      <td>
                        <div className="font-medium">{s.domain}</div>
                        <div className="help">плагин {s.plugin ?? "?"}{s.active ? " · активно наполняется" : ""}{s.enabled ? "" : " · выключен из обхода"}</div>
                      </td>
                      <td><Badge tone={ok === 0 ? (total ? "danger" : "neutral") : ok < targetFor(s, settings) ? "warn" : "ok"}>{ok} / {targetFor(s, settings)}</Badge></td>
                      <td>
                        {total ? k(free(s.accessId)) : "—"}
                        {working(s.accessId).some((l) => l.installedBy === "shared") && <div className="help">общих ключей: {working(s.accessId).filter((l) => l.installedBy === "shared").length}</div>}
                      </td>
                      <td>
                        {pace.has(s.accessId) ? (
                          <>
                            {k(pace.get(s.accessId)!)}
                            {pace.get(s.accessId)! > 0 && <div className="help">хватит на {Math.floor(free(s.accessId) / pace.get(s.accessId)!)} дн.</div>}
                          </>
                        ) : <span className="help">копится</span>}
                      </td>
                      <td>{n(s.accessId, "quota") || "—"}</td>
                      <td>{n(s.accessId, "invalid") ? <Badge tone="danger">{n(s.accessId, "invalid")}</Badge> : "—"}</td>
                      <td className="min-w-[260px]">
                        {s.lastSyncAt ? (
                          <>
                            <Badge tone={s.lastSyncOk ? "ok" : "danger"}>{s.lastSyncOk ? "сайт ответил" : "ошибка"}</Badge>
                            <span className="help"> {fmtDate(s.lastSyncAt)}</span>
                            {s.lastSyncNote && <div className={`help ${s.lastSyncOk ? "" : "text-danger"}`}>{s.lastSyncNote}</div>}
                          </>
                        ) : <span className="help">ещё не обходился</span>}
                      </td>
                      <td className="text-right whitespace-nowrap">
                        <ActionForm action={syncDeeplSite} className="inline" hidden={{ accessId: s.accessId }}>
                          <SubmitButton className="btn-ghost btn-sm" pendingText="Проверяю…">Проверить сейчас</SubmitButton>
                        </ActionForm>
                        <ActionForm action={toggleDeeplSite} className="inline" hidden={{ accessId: s.accessId, op: "active" }}>
                          <SubmitButton className="btn-ghost btn-sm" pendingText="…">{s.active ? "Обычная норма" : "Активно наполняется"}</SubmitButton>
                        </ActionForm>
                        <ActionForm action={toggleDeeplSite} className="inline" hidden={{ accessId: s.accessId }}>
                          <SubmitButton className="btn-ghost btn-sm" pendingText="…">{s.enabled ? "Выключить" : "Включить"}</SubmitButton>
                        </ActionForm>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </>
  );
}
