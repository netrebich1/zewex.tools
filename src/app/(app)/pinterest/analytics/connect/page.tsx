import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { Card, Messages, PageHeader, sp, type SearchParams } from "@/components/ui";
import { ActionForm } from "@/components/ActionForm";
import { SubmitButton } from "@/components/ui/SubmitButton";
import { deleteRevAccountAction } from "@/actions/uploader";
import { googleClient, SOURCE_LABEL } from "@/lib/projects/revenue";

export const dynamic = "force-dynamic";

/** «Пин-аналитика → Подключения»: одна кнопка «Подключить Google» для AdSense и список всех подключённых аккаунтов рекламных сетей. Только главный администратор. */
export default async function ConnectPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const me = await requireUser();
  if (!me.superAdmin) redirect("/pinterest/analytics/pins");
  const params = await searchParams;
  const [teams, accounts, client] = await Promise.all([
    prisma.team.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }),
    prisma.prjRevAccount.findMany({ orderBy: [{ source: "asc" }, { createdAt: "asc" }], select: { id: true, teamId: true, source: true, label: true, lastSyncAt: true, lastError: true, sites: true } }),
    googleClient(),
  ]);
  const teamName = new Map(teams.map((t) => [t.id, t.name]));
  const zewex = teams.find((t) => t.name === "Zewex")?.id ?? teams[0]?.id;
  const when = (d: Date) => d.toLocaleString("ru-RU", { timeZone: "Europe/Kyiv", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
  return (
    <div className="max-w-[900px]">
      <PageHeader title="Подключения" subtitle="Откуда CRM берёт доходы сайтов. AdSense подключается одной кнопкой через вход в Google." />
      <Messages error={sp(params, "error")} ok={sp(params, "ok")} />

      <Card title="Google AdSense">
        {client ? (
          <form action="/api/revenue/oauth/start" method="get" className="flex flex-wrap items-center gap-3">
            <input type="hidden" name="back" value="crm" />
            <label className="text-[13.5px]">Команда
              <select name="team" defaultValue={zewex} className="input ml-2 w-auto">
                {teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
            </label>
            <button type="submit" className="btn btn-primary">Подключить Google</button>
          </form>
        ) : <div className="text-warn text-[13.5px]">Приложение Google для AdSense не настроено — см. «Заливка → Настройки».</div>}
        <ol className="help mt-3 list-decimal space-y-1 pl-5">
          <li>Нажмите «Подключить Google» и выберите Google-аккаунт, на котором открыт AdSense.</li>
          <li>Если Google покажет «Google hasn’t verified this app» — нажмите <b>Advanced</b> (Дополнительно) → <b>Go to …</b> (Перейти) → <b>Continue / Разрешить</b>. Это наше собственное приложение, просто без проверки Google.</li>
          <li>Вас вернёт сюда с сообщением «AdSense … подключён». Доходы появятся в CRM в течение 10 минут.</li>
        </ol>
        <div className="help mt-2">Второй аккаунт AdSense — нажмите кнопку ещё раз и выберите другой Google-аккаунт. Тот же аккаунт повторно — просто обновит доступ. Доход сайта всё равно попадает той команде, чей это сайт в портале; команда здесь важна только для сайтов, которых в портале нет.</div>
      </Card>

      <Card title="Подключённые аккаунты" className="mt-4" description="Ezoic и Mediavine добавляются ключом в «Заливка → Настройки → Доходы» (у них нет входа через Google). IdealMedia передаёт закладка: «Заливка → IdealMedia» (/pinterest/uploader/idealmedia).">
        {!accounts.length ? <div className="help">Пока ничего не подключено.</div> : (
          <div className="divide-y divide-line">
            {accounts.map((a) => {
              const list = (a.sites as Array<{ days?: number }> | null) ?? [];
              return (
                <div key={a.id} className="flex flex-wrap items-center gap-2 py-2 text-[13.5px]">
                  <span className="badge">{SOURCE_LABEL[a.source] ?? a.source}</span>
                  <span>{a.label}</span>
                  <span className="help">· {teamName.get(a.teamId) ?? "—"}</span>
                  {a.lastError ? <span className="text-danger">· {a.lastError}</span>
                    : a.lastSyncAt ? <span className="help">· работает, собрано {when(a.lastSyncAt)}, сайтов с данными {list.filter((x) => (x.days ?? 0) > 0).length}</span>
                    : <span className="help">· первый сбор в течение 10 минут</span>}
                  <ActionForm action={deleteRevAccountAction} className="ml-auto">
                    <input type="hidden" name="id" value={a.id} />
                    <SubmitButton className="btn-ghost text-[12.5px]" pendingText="Отключаю…">Отключить</SubmitButton>
                  </ActionForm>
                </div>
              );
            })}
          </div>
        )}
      </Card>
    </div>
  );
}
