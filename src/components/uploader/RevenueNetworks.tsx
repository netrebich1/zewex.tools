import { Card } from "@/components/ui";
import { ActionForm } from "@/components/ActionForm";
import { SubmitButton } from "@/components/ui/SubmitButton";
import { addEzoicAccountAction, addMediavineAccountAction, deleteRevAccountAction, saveGoogleClientAction } from "@/actions/uploader";
import { MediavineBookmark } from "@/components/uploader/MediavineBookmark";
import { IdealmediaBookmark } from "@/components/uploader/IdealmediaBookmark";
import { adsenseRedirectUri, SOURCE_LABEL } from "@/lib/projects/revenue";

/** Чьи аккаунты: команда аккаунта → человек (слово владельца 25.12.2026). */
const OWNER: Record<string, string> = { zewex: "Ярослав", pinora: "Никита", wexora: "Никита" };
const NET_COLOR: Record<string, string> = { adsense: "#2563eb", ezoic: "#0e6245", mediavine: "#b45309", idealmedia: "#7c3aed" };
const fmt = (d: Date | null) => (d ? d.toLocaleString("ru-RU", { timeZone: "Europe/Kyiv", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "—");
const SETTINGS = "/pinterest/uploader/settings";

type Acc = { id: string; teamId: string; source: string; label: string; hint: string; lastSyncAt: Date | null; lastError: string | null; sites: unknown };
type Team = { id: string; name: string };

function TeamSelect({ teams, name = "teamId", def }: { teams: Team[]; name?: string; def?: string }) {
  return (
    <select name={name} className="input !w-auto text-[13.5px]" defaultValue={def ?? teams.find((t) => t.name.toLowerCase() === "zewex")?.id ?? teams[0]?.id} required>
      {teams.map((t) => <option key={t.id} value={t.id}>{t.name}{OWNER[t.name.toLowerCase()] ? ` (${OWNER[t.name.toLowerCase()]})` : ""}</option>)}
    </select>
  );
}

function Tile({ net, title, children }: { net: string; title: string; children: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-line p-4" style={{ borderTop: `4px solid ${NET_COLOR[net]}` }}>
      <div className="mb-2 text-[16px] font-semibold">{title}</div>
      <div className="space-y-2 text-[13.5px]">{children}</div>
    </div>
  );
}

/**
 * «Доходы рекламных сетей» в настройках заливки: все аккаунты всех сетей одной таблицей и подключение каждой сети в своей плитке
 * (AdSense — вход Google, Ezoic — ключ, Mediavine и IdealMedia — закладка из браузера). Длинные инструкции свёрнуты.
 */
export function RevenueNetworks({ accounts, teams, gClient, gClientId }: { accounts: Acc[]; teams: Team[]; gClient: boolean; gClientId: string | null }) {
  const teamName = new Map(teams.map((t) => [t.id, t.name]));
  const who = (teamId: string) => { const n = teamName.get(teamId) ?? "—"; const p = OWNER[n.toLowerCase()]; return p ? `${p} · ${n}` : n; };
  const order = ["adsense", "ezoic", "mediavine", "idealmedia"];
  const rows = [...accounts].sort((a, b) => order.indexOf(a.source) - order.indexOf(b.source) || a.label.localeCompare(b.label));
  return (
    <Card className="lg:col-span-2" title={<span id="revenue">Доходы рекламных сетей</span>} description="Все аккаунты AdSense, Ezoic, Mediavine и IdealMedia — в одном месте. Доход каждого сайта попадает команде этого сайта; команда аккаунта показывает, чей это аккаунт (Ярослав / Никита), и забирает сайты, которых нет в портале. Видит только главный администратор.">
      <div className="mb-1 text-[15px] font-semibold">Подключённые аккаунты</div>
      {rows.length ? (
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>Сеть</th><th>Аккаунт</th><th>Чей</th><th>Последний сбор</th><th className="text-right">Сайтов с доходом</th><th>Состояние</th><th></th></tr></thead>
            <tbody>{rows.map((a) => {
              const list = (a.sites as Array<{ days?: number }> | null) ?? [];
              const withData = list.filter((x) => (x.days ?? 0) > 0).length;
              const bookmark = a.source === "idealmedia";
              const stale = bookmark && (!a.lastSyncAt || Date.now() - a.lastSyncAt.getTime() > 8 * 86_400_000);
              return (
                <tr key={a.id}>
                  <td><span className="badge" style={{ color: NET_COLOR[a.source], borderColor: NET_COLOR[a.source] }}>{SOURCE_LABEL[a.source] ?? a.source}</span></td>
                  <td className="font-medium">{a.label}{a.source === "ezoic" ? <code className="ml-1.5 text-[11.5px]">{a.hint}</code> : null}</td>
                  <td>{who(a.teamId)}</td>
                  <td className="tabular-nums">{fmt(a.lastSyncAt)}</td>
                  <td className="text-right tabular-nums">{list.length ? `${withData} из ${list.length}` : "—"}</td>
                  <td className={a.lastError ? "text-danger" : stale ? "text-warn" : "text-ok"}>
                    {a.lastError ? a.lastError : stale ? "давно не передавали — нажмите закладку в кабинете IdealMedia" : a.lastSyncAt ? (bookmark ? "работает (закладка)" : "работает, сбор каждые 6 ч") : "первый сбор в течение 10 минут"}
                    {a.source === "mediavine" && a.lastError ? <> · <a className="underline" href="#net-mediavine">обновить ключ закладкой</a></> : null}
                  </td>
                  <td className="text-right">
                    <ActionForm action={deleteRevAccountAction} className="">
                      <input type="hidden" name="id" value={a.id} />
                      <SubmitButton className="btn-ghost text-[12.5px]" pendingText="Отключаю…">Отключить</SubmitButton>
                    </ActionForm>
                  </td>
                </tr>
              );
            })}</tbody>
          </table>
        </div>
      ) : <div className="help">Пока ни одного аккаунта.</div>}

      <div className="mb-2 mt-5 text-[15px] font-semibold">Подключить аккаунт</div>
      <div className="grid gap-3 md:grid-cols-2">
        <Tile net="adsense" title="Google AdSense — кнопка «Подключить Google»">
          {gClient ? (
            <form method="GET" action="/api/revenue/oauth/start" className="flex flex-wrap items-center gap-2">
              <span>Чей аккаунт:</span><TeamSelect teams={teams} name="team" />
              <button type="submit" className="btn btn-primary">Подключить Google</button>
            </form>
          ) : <div className="text-warn">Сначала разовая настройка Google — внизу этого блока.</div>}
          <ol className="help list-decimal space-y-0.5 pl-5">
            <li>Выберите Google-аккаунт, на котором открыт AdSense.</li>
            <li>На экране «Google hasn’t verified this app» — Advanced → Go to… → Разрешить.</li>
            <li>Портал вернёт сюда и напишет «подключён». Второй аккаунт — нажмите кнопку ещё раз и выберите другую почту.</li>
          </ol>
        </Tile>

        <Tile net="ezoic" title="Ezoic — ключ API">
          <ActionForm action={addEzoicAccountAction} className="flex flex-wrap items-center gap-2">
            <TeamSelect teams={teams} />
            <input name="label" type="search" className="input text-[13px] w-[160px]" placeholder="название (необяз.)" autoComplete="off" data-1p-ignore data-lpignore="true" maxLength={120} />
            <input name="key" type="text" className="input font-mono text-[12.5px] min-w-[180px] flex-1" placeholder="ключ API Ezoic" autoComplete="off" data-1p-ignore data-lpignore="true" spellCheck={false} required />
            <SubmitButton className="btn-primary" pendingText="Проверяю…">Добавить</SubmitButton>
          </ActionForm>
          <details className="help">
            <summary className="cursor-pointer font-medium">Где взять ключ Ezoic</summary>
            <ol className="mt-1 list-decimal space-y-0.5 pl-5">
              <li>Войдите в нужный аккаунт Ezoic и откройте <a className="underline" href="https://pubdash.ezoic.com/settings/api" target="_blank" rel="noreferrer">pubdash.ezoic.com/settings/api</a>.</li>
              <li>В блоке «API Services» переключатель «Big Data Analytics» должен быть ON.</li>
              <li>В блоке «Your API key» нажмите значок копирования. «Regenerate» не нажимайте — старый ключ перестанет работать.</li>
              <li>Вставьте ключ в поле выше и нажмите «Добавить». Для второго аккаунта — выйдите из первого, войдите во второй и повторите.</li>
            </ol>
          </details>
        </Tile>

        <div id="net-mediavine">
          <Tile net="mediavine" title="Mediavine — закладка (ключ на 7 дней)">
            <MediavineBookmark teams={teams} path={SETTINGS} compact />
            <details className="help">
              <summary className="cursor-pointer font-medium">Вставить ключ вручную (если закладка не подходит)</summary>
              <ActionForm action={addMediavineAccountAction} className="mt-2 flex flex-wrap items-center gap-2">
                <TeamSelect teams={teams} />
                <input name="key" type="text" className="input font-mono text-[12.5px] min-w-[180px] flex-1" placeholder="ключ Mediavine (jwt, начинается с eyJ)" autoComplete="off" data-1p-ignore data-lpignore="true" spellCheck={false} required />
                <SubmitButton className="btn-primary" pendingText="Проверяю…">Добавить</SubmitButton>
              </ActionForm>
              <ol className="mt-2 list-decimal space-y-0.5 pl-5">
                <li>Откройте <a className="underline" href="https://reporting.mediavine.com/sites/" target="_blank" rel="noreferrer">reporting.mediavine.com/sites</a>, нажмите F12 → вкладка Console.</li>
                <li>Вставьте <code className="select-all break-all">copy(JSON.parse(localStorage.dashboard).jwt)</code> и нажмите Enter (если Chrome запрещает вставку — наберите <code>allow pasting</code>).</li>
                <li>Ключ уже в буфере: вставьте его в поле выше. Ключ равен паролю — никому не пересылайте.</li>
              </ol>
            </details>
          </Tile>
        </div>

        <Tile net="idealmedia" title="IdealMedia — закладка">
          <IdealmediaBookmark teams={teams} path={SETTINGS} compact />
        </Tile>
      </div>

      <details className="mt-4 rounded-xl border border-line p-3 text-[13.5px]">
        <summary className="cursor-pointer font-medium">Разовая настройка Google для AdSense {gClient ? <span className="text-ok">— сделана{gClientId ? ` (${gClientId.slice(0, 14)}…)` : ""}</span> : <span className="text-warn">— не сделана</span>}</summary>
        <div className="help mt-2">У AdSense нет ключа: Google пускает только через «Войти с Google». Для этого один раз создаётся бесплатный клиент в Google Cloud; его Client ID и Client secret вставляются сюда.</div>
        <ActionForm action={saveGoogleClientAction} className="mt-2 flex flex-wrap gap-2">
          <input name="clientId" type="search" className="input font-mono text-[12.5px] min-w-[240px] flex-1" placeholder="Client ID (…apps.googleusercontent.com)" autoComplete="off" data-1p-ignore data-lpignore="true" spellCheck={false} required />
          <input name="clientSecret" type="text" className="input font-mono text-[12.5px] min-w-[200px] flex-1" placeholder="Client secret" autoComplete="off" data-1p-ignore data-lpignore="true" spellCheck={false} required />
          <SubmitButton className="btn-primary" pendingText="Сохраняю…">{gClient ? "Заменить" : "Сохранить"}</SubmitButton>
        </ActionForm>
        <ol className="help mt-2 list-decimal space-y-1 pl-5">
          <li>Откройте <a className="underline" href="https://console.cloud.google.com/projectcreate" target="_blank" rel="noreferrer">console.cloud.google.com/projectcreate</a>, проект «Zewex Tools» → Create, выберите его вверху.</li>
          <li><a className="underline" href="https://console.cloud.google.com/apis/library/adsense.googleapis.com" target="_blank" rel="noreferrer">AdSense Management API</a> → Enable.</li>
          <li><a className="underline" href="https://console.cloud.google.com/auth/overview" target="_blank" rel="noreferrer">auth/overview</a> → Get started: имя «Zewex Tools», почта, Audience — External → Create.</li>
          <li><a className="underline" href="https://console.cloud.google.com/auth/audience" target="_blank" rel="noreferrer">auth/audience</a> → Publish app → Confirm (иначе доступ отключается каждые 7 дней).</li>
          <li><a className="underline" href="https://console.cloud.google.com/auth/clients" target="_blank" rel="noreferrer">auth/clients</a> → Create client → Web application → Authorized redirect URIs: <code>{adsenseRedirectUri()}</code> → Create.</li>
          <li>Скопируйте Client ID и Client secret в поля выше.</li>
        </ol>
      </details>
    </Card>
  );
}
