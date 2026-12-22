import { Card, Field, Messages, PageHeader, sp, type SearchParams } from "@/components/ui";
import { ActionForm } from "@/components/ActionForm";
import { SubmitButton } from "@/components/ui/SubmitButton";
import { isAdmin, requireUploader } from "@/lib/uploader/access";
import { uplSettings } from "@/lib/uploader/runs";
import { HUMANIZE_FIELDS, parseHumanize } from "@/lib/uploader/types";
import { addEzoicAccountAction, addMediavineAccountAction, deleteRevAccountAction, saveDolphinTokenAction, saveProxyOptionsAction, saveGoogleClientAction, saveMetrikaTokenAction, saveSettingsAction } from "@/actions/uploader";
import { prisma } from "@/lib/db";
import { teamTokenRows } from "@/lib/uploader/teams";
import { PL_PERIODS, proxyKeyRows, proxyTeamIds, teamProxies, teamProxyBalance } from "@/lib/uploader/proxyline";
import { BUY_PER_DAY, RENEW_PER_DAY, STAGE_LABEL, proxyCaseRows } from "@/lib/uploader/proxy";
import { adsenseRedirectUri, googleClient, SOURCE_LABEL } from "@/lib/projects/revenue";

export const dynamic = "force-dynamic";

/** Настройки: токены Dolphin API по командам портала, «человечность» агента, задержки проверки, адрес массовой загрузки. */
export default async function UploaderSettingsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const me = await requireUploader();
  const params = await searchParams;
  const [s, tokens] = await Promise.all([uplSettings(), teamTokenRows(me)]);
  const h = parseHumanize(s.humanize);
  const metrika = new Map((await prisma.prjMetrikaToken.findMany({ where: { teamId: { in: tokens.map((t) => t.teamId) } }, select: { teamId: true, hint: true, lastSyncAt: true, lastError: true, counters: true } })).map((m) => [m.teamId, m]));
  // Доходы (аккаунты рекламных сетей) — только главный админ.
  const revAccounts = me.superAdmin ? await prisma.prjRevAccount.findMany({ orderBy: [{ source: "asc" }, { createdAt: "asc" }], select: { id: true, teamId: true, source: true, label: true, hint: true, lastSyncAt: true, lastError: true, sites: true } }) : [];
  const gClient = me.superAdmin ? await googleClient() : null;
  const gClientId = me.superAdmin ? (await prisma.prjGoogleClient.findUnique({ where: { id: 1 }, select: { clientId: true } }))?.clientId ?? null : null;
  const admin = isAdmin(me);
  // Proxyline по командам: ключ, баланс (кэш 5 мин) и сводка по срокам прокси аккаунта.
  const teamIds = tokens.map((t) => t.teamId);
  const [plOpts, plRows, plTeams] = await Promise.all([
    prisma.uplProxyKey.findMany({ where: { teamId: { in: teamIds } } }),
    proxyKeyRows(teamIds),
    proxyTeamIds(teamIds),
  ]);
  const plOpt = new Map(plOpts.map((k) => [k.teamId, k]));
  const plKey = new Map(plRows.map((k) => [k.teamId, k]));
  const plInfo = new Map(await Promise.all(plTeams.map(async (teamId) => {
    const bal = await teamProxyBalance(teamId).catch(() => null);
    let sum: { active: number; soon: number; expired: number } | null = null;
    let err: string | null = null;
    try {
      const list = (await teamProxies(teamId)) ?? [];
      const now = Date.now();
      sum = { active: 0, soon: 0, expired: 0 };
      for (const p of list) { const end = new Date(p.date_end).getTime(); if (end < now) sum.expired++; else { sum.active++; if (end < now + 3 * 86400_000) sum.soon++; } }
    } catch (e) { err = e instanceof Error ? e.message : String(e); }
    return [teamId, { bal, sum, err }] as const;
  })));
  const cases = await proxyCaseRows(me.role === "ADMIN" ? "all" : tokens.map((t) => t.teamId), 30);
  const fmt = (d: Date) => d.toLocaleString("ru-RU", { timeZone: "Europe/Kyiv", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
  return (
    <>
      <PageHeader title="Настройки" subtitle="Общие для всех агентов. Меняет администратор; агенты получают настройки при каждом выходе на связь, пересобирать программу не нужно." />
      <Messages error={sp(params, "error")} ok={sp(params, "ok")} />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Токены Dolphin Anty API по командам" description="У каждой команды свой аккаунт Dolphin и свой токен (dolphin-anty.com → API). Агент получает токен только своей команды, и в сопоставлении сайтам предлагаются только профили их команды — профили команд не пересекаются. Меняет администратор или лид команды; хранится зашифрованным.">
          <div className="space-y-3">{tokens.map((t) => (
            <div key={t.teamId} className="rounded-xl border border-line p-3">
              <div className="flex flex-wrap items-center gap-2 text-[13.5px]"><b>{t.teamName}</b>{t.hint ? <code>{t.hint}</code> : <span className="text-warn">токен не задан — агенты команды не откроют профили</span>}{t.updatedAt ? <span className="help">· {t.updatedAt.toLocaleString("ru-RU", { timeZone: "Europe/Kyiv" })}</span> : null}</div>
              {t.canEdit && (
                <ActionForm action={saveDolphinTokenAction} className="mt-2 flex flex-wrap gap-2">
                  <input type="hidden" name="teamId" value={t.teamId} />
                  <input name="token" className="input font-mono text-[12.5px] min-w-[240px] flex-1" placeholder={`токен Dolphin API команды ${t.teamName}`} autoComplete="off" required />
                  <SubmitButton className="btn-primary" pendingText="Сохраняю…">{t.hint ? "Заменить" : "Сохранить"}</SubmitButton>
                </ActionForm>
              )}
            </div>
          ))}</div>
        </Card>
        <Card title="Прокси профилей: Proxyline по командам" description={`Когда Dolphin не может открыть профиль из‑за прокси, портал сам: смотрит в Proxyline срок прокси этого профиля; срок вышел — продлевает (не вышло — ещё 2 раза через 15 мин); срок в порядке и прокси отвечает — считает это временным глюком и повторяет заливку через час; прокси мёртв или глючит второй раз за сутки — покупает новый (всегда США) и вписывает его в профиль Dolphin, затем повторяет заливку. Деньги — с баланса Proxyline команды сайта. Предел в сутки на команду: ${RENEW_PER_DAY} продлений и ${BUY_PER_DAY} покупок. Ключ — командный ключ провайдера «Proxyline» на странице «Ключи».`}>
          <div className="space-y-3">{tokens.map((t) => {
            const key = plKey.get(t.teamId);
            const has = plTeams.includes(t.teamId);
            const o = plOpt.get(t.teamId);
            const info = plInfo.get(t.teamId);
            return (
              <div key={t.teamId} className="rounded-xl border border-line p-3">
                <div className="flex flex-wrap items-center gap-2 text-[13.5px]"><b>{t.teamName}</b>
                  {key ? <a className="underline" href={`/keys/${key.keyId}`}>{key.label} · <code>{key.hint}</code></a> : has ? <span className="help">ключ из старых настроек</span> : <span className="help">ключа нет — прокси не чинятся, баланса нет · <a className="underline" href={`/keys/new?team=${t.teamId}`}>добавить ключ Proxyline</a></span>}
                  {has && <span>· баланс <b className={info?.bal?.balance != null && info.bal.balance < 5 ? "text-danger" : ""}>{info?.bal?.balance ?? "—"}</b></span>}
                  {info?.sum && <span className="help">· прокси: действующих {info.sum.active}{info.sum.soon ? <>, <span className="text-warn">истекают за 3 дня: {info.sum.soon}</span></> : null}{info.sum.expired ? `, истёкших ${info.sum.expired}` : ""}</span>}
                  {has && o && !o.auto && <span className="text-warn">· автопочинка выключена</span>}
                  {(info?.bal?.note || info?.err) && <span className="text-danger">· {info?.err ?? info?.bal?.note}</span>}
                </div>
                {t.canEdit && has && (
                  <ActionForm action={saveProxyOptionsAction} className="mt-2 flex flex-wrap items-center gap-2 text-[13px]">
                    <input type="hidden" name="teamId" value={t.teamId} />
                    <label className="flex items-center gap-1.5"><input type="checkbox" name="auto" defaultChecked={o?.auto ?? true} /> чинить самому (продлевать и покупать)</label>
                    <label className="flex items-center gap-1.5">срок <select name="period" className="input w-[90px]" defaultValue={String(o?.period ?? 30)}>{PL_PERIODS.map((d) => <option key={d} value={d}>{d} дн.</option>)}</select></label>
                    <SubmitButton className="btn" pendingText="Сохраняю…">Сохранить</SubmitButton>
                  </ActionForm>
                )}
              </div>
            );
          })}</div>
          <div className="help mt-3">Ключ добавляется на странице <a className="underline" href="/keys/new">«Ключи» → «Добавить ключ»</a>: провайдер «Proxyline», в «Чей ключ» — команда. Сам ключ — в кабинете Proxyline команды: <a className="underline" href="https://panel.proxyline.net/dev/" target="_blank" rel="noreferrer">panel.proxyline.net/dev/</a>, блок «Your API-key». Портал ищет прокси профиля по IP сначала в Proxyline команды сайта, потом команды, в чьём Dolphin лежит профиль.</div>
        </Card>
        <Card title="Починка прокси: журнал" description="Последние 30 случаев, когда Dolphin не открыл профиль из‑за прокси, и что портал сделал по шагам.">
          {!cases.length ? <div className="help">Случаев пока не было.</div> : (
            <div className="space-y-2">{cases.map((c) => (
              <details key={c.id} className="rounded-xl border border-line p-2.5 text-[13px]">
                <summary className="cursor-pointer"><b>{c.site}</b> <span className="help">· {fmt(c.createdAt)}{c.ip ? ` · ${c.ip}` : ""}</span> · <span className={c.stage === "manual" ? "text-danger" : c.stage === "done" ? "text-ok" : "text-warn"}>{STAGE_LABEL[c.stage] ?? c.stage}</span>{c.result ? <span className="help"> · {c.result}</span> : null}{c.spent != null ? <span className="help"> · потрачено {c.spent}</span> : null}</summary>
                <ul className="mt-1.5 space-y-0.5 pl-4">{c.log.map((l, i) => <li key={i}><span className="help">{fmt(new Date(l.at))}</span> {l.text}</li>)}</ul>
              </details>
            ))}</div>
          )}
        </Card>
        <Card title="Яндекс Метрика по командам" description="Для вкладки «Трафик» в таблице команды: визиты сайтов без роботов и отдельно переходы с Pinterest. Портал каждую ночь сам находит счётчики сайтов команды по домену. Нужен токен OAuth с правом «Яндекс Метрика: чтение статистики» от аккаунта, которому видны счётчики. Хранится зашифрованным.">
          <div className="space-y-3">{tokens.map((t) => {
            const m = metrika.get(t.teamId);
            const list = (m?.counters as Array<{ matched?: boolean }> | null) ?? [];
            return (
              <div key={t.teamId} className="rounded-xl border border-line p-3">
                <div className="flex flex-wrap items-center gap-2 text-[13.5px]"><b>{t.teamName}</b>{m ? <code>{m.hint}</code> : <span className="help">не подключена</span>}
                  {m?.lastSyncAt ? <span className="help">· собрано {m.lastSyncAt.toLocaleString("ru-RU", { timeZone: "Europe/Kyiv" })} · счётчиков сайтов команды {list.filter((c) => c.matched).length} из {list.length}</span> : m && !m.lastError ? <span className="help">· первый сбор в течение 10 минут</span> : null}
                  {m?.lastError ? <span className="text-danger">· {m.lastError}</span> : null}</div>
                {t.canEdit && (
                  <ActionForm action={saveMetrikaTokenAction} className="mt-2 flex flex-wrap gap-2">
                    <input type="hidden" name="teamId" value={t.teamId} />
                    <input name="token" className="input font-mono text-[12.5px] min-w-[240px] flex-1" placeholder={`токен Метрики команды ${t.teamName}`} autoComplete="off" required />
                    <SubmitButton className="btn-primary" pendingText="Проверяю…">{m ? "Заменить" : "Подключить"}</SubmitButton>
                  </ActionForm>
                )}
              </div>
            );
          })}</div>
          <div className="help mt-3">Как получить токен: 1) на oauth.yandex.ru создайте приложение («Для доступа к API или отладки»), в правах отметьте «Яндекс Метрика → Получение статистики, чтение параметров своих и доверенных счётчиков»; 2) откройте в браузере, где вошли в нужный аккаунт Яндекса, адрес <code>https://oauth.yandex.ru/authorize?response_type=token&amp;client_id=ИДЕНТИФИКАТОР_ПРИЛОЖЕНИЯ</code> и разрешите доступ; 3) скопируйте выданный токен сюда.</div>
        </Card>
        {/* Поля ключей ниже — type="text", не password: на пару «текст + пароль» Chrome подставлял сохранённые почту и пароль Google (03.12.2026). */}
        {me.superAdmin && (
          <Card title="Доходы: аккаунты Ezoic, Mediavine и AdSense по командам" description="Для вкладки «Доходы» в таблицах команд. У команды может быть несколько аккаунтов каждой сети — добавляйте все. Доход сайта попадает той команде, чей это сайт в портале (сайты WexOra из любого аккаунта — на вкладку «Доходы WexOra»); сайт, которого в портале нет, остаётся у команды аккаунта. Сбор каждые 6 часов. Карточку видит только главный администратор; вкладку «Доходы» увидят все, у кого открыта таблица.">
            <div className="space-y-3">{tokens.map((t) => {
              const mine = revAccounts.filter((a) => a.teamId === t.teamId);
              return (
                <div key={t.teamId} className="rounded-xl border border-line p-3">
                  <div className="text-[13.5px]"><b>{t.teamName}</b>{!mine.length ? <span className="help"> · аккаунтов нет</span> : null}</div>
                  {mine.map((a) => {
                    const list = (a.sites as Array<{ days?: number; team?: string }> | null) ?? [];
                    const other = [...new Set(list.filter((x) => (x.days ?? 0) > 0 && x.team && x.team !== t.teamName).map((x) => x.team))];
                    return (
                      <div key={a.id} className="mt-2 flex flex-wrap items-center gap-2 text-[13px]">
                        <span className="badge">{SOURCE_LABEL[a.source] ?? a.source}</span><span>{a.label}</span>{a.source === "ezoic" ? <code>{a.hint}</code> : null}
                        {a.lastSyncAt ? <span className="help">· собрано {a.lastSyncAt.toLocaleString("ru-RU", { timeZone: "Europe/Kyiv" })} · сайтов с данными {list.filter((x) => (x.days ?? 0) > 0).length} из {list.length}{other.length ? ` · есть сайты команд: ${other.join(", ")}` : ""}</span> : !a.lastError ? <span className="help">· первый сбор в течение 10 минут</span> : null}
                        {a.lastError ? <span className="text-danger">· {a.lastError}</span> : null}
                        <ActionForm action={deleteRevAccountAction} className="ml-auto">
                          <input type="hidden" name="id" value={a.id} />
                          <SubmitButton className="btn-ghost text-[12.5px]" pendingText="Отключаю…">Отключить</SubmitButton>
                        </ActionForm>
                      </div>
                    );
                  })}
                  <ActionForm action={addEzoicAccountAction} className="mt-3 flex flex-wrap gap-2">
                    <input type="hidden" name="teamId" value={t.teamId} />
                    <input name="label" type="search" className="input text-[12.5px] w-[170px]" placeholder="название, напр. Ezoic Ярослав" autoComplete="off" data-1p-ignore data-lpignore="true" maxLength={120} />
                    <input name="key" type="text" className="input font-mono text-[12.5px] min-w-[200px] flex-1" placeholder="ключ API Ezoic" autoComplete="off" data-1p-ignore data-lpignore="true" spellCheck={false} required />
                    <SubmitButton className="btn-primary" pendingText="Проверяю…">Добавить Ezoic</SubmitButton>
                  </ActionForm>
                  <ActionForm action={addMediavineAccountAction} className="mt-2 flex flex-wrap gap-2">
                    <input type="hidden" name="teamId" value={t.teamId} />
                    <input name="label" type="search" className="input text-[12.5px] w-[170px]" placeholder="название, напр. Mediavine Ярослав" autoComplete="off" data-1p-ignore data-lpignore="true" maxLength={120} />
                    <input name="key" type="text" className="input font-mono text-[12.5px] min-w-[200px] flex-1" placeholder="ключ Mediavine (строка jwt, начинается с eyJ)" autoComplete="off" data-1p-ignore data-lpignore="true" spellCheck={false} required />
                    <SubmitButton className="btn-primary" pendingText="Проверяю…">Добавить Mediavine</SubmitButton>
                  </ActionForm>
                  <div className="mt-2">{gClient
                    ? <a href={`/api/revenue/oauth/start?team=${t.teamId}`} className="btn">Подключить AdSense (вход через Google)</a>
                    : <span className="help">AdSense: сначала заполните карточку «Доходы: Google AdSense — разовая настройка».</span>}</div>
                </div>
              );
            })}</div>
            <div className="help mt-3 space-y-1.5">
              <div><b>Где взять ключ Ezoic.</b> 1) Войдите в нужный аккаунт Ezoic и откройте <a className="underline" href="https://pubdash.ezoic.com/settings/api" target="_blank" rel="noreferrer">pubdash.ezoic.com/settings/api</a> (в меню: Settings → API). 2) В блоке «API Services» переключатель «Big Data Analytics» должен быть ON — если OFF, включите. 3) В блоке «Your API key» нажмите значок копирования справа от точек (ключ создавать не нужно, он уже есть; «Regenerate» не нажимайте — старый ключ перестанет работать). 4) Вставьте ключ в поле «ключ API Ezoic» у нужной команды и нажмите «Добавить Ezoic».</div>
              <div className="rounded-lg border border-line bg-surface-2/60 p-3">
                <div className="mb-1.5"><a className="btn btn-primary btn-sm" href="/pinterest/uploader/mediavine">Проще всего: закладка «Ключ Mediavine → портал» — обновление в два клика →</a></div>
                <div><b>Mediavine: где взять ключ и куда вставить (вручную).</b> У Mediavine нет страницы с ключом API. Ключ — это «пропуск», который кабинет сам хранит в браузере после входа. Его нужно скопировать и вставить сюда. Он живёт 7 дней, потом вставляется новый (в CRM придёт уведомление).</div>
                <ol className="mt-1.5 list-decimal space-y-1 pl-5">
                  <li>В том же браузере, где вы обычно смотрите Mediavine, откройте <a className="underline" href="https://reporting.mediavine.com/sites/" target="_blank" rel="noreferrer">reporting.mediavine.com/sites</a>. Должен открыться список ваших сайтов с доходами. Если просит войти — войдите.</li>
                  <li>На этой странице нажмите на клавиатуре <b>F12</b>. Справа или снизу откроется панель разработчика.</li>
                  <li>В верхней строке панели нажмите вкладку <b>Console</b> (если её не видно — нажмите <b>»</b> и выберите Console).</li>
                  <li>Скопируйте эту строку целиком: <code className="select-all break-all">copy(JSON.parse(localStorage.dashboard).jwt)</code></li>
                  <li>Щёлкните в пустое место внизу панели Console (там мигает курсор после знака <b>&gt;</b>), вставьте строку (Ctrl+V) и нажмите <b>Enter</b>. Если Chrome пишет, что вставка запрещена, — наберите руками <code>allow pasting</code>, нажмите Enter и вставьте строку ещё раз. В ответ появится слово <code>undefined</code> — это нормально: ключ уже в буфере обмена.</li>
                  <li>Вернитесь на эту страницу портала. У нужной команды щёлкните в поле <b>«ключ Mediavine»</b>, вставьте (Ctrl+V) и нажмите <b>«Добавить Mediavine»</b>.</li>
                  <li>Портал ответит «Ключ принят», перечислит сайты аккаунта и напишет, до какого числа ключ действует. Доходы появятся в CRM и на вкладке «Доходы» таблицы в течение 10 минут.</li>
                </ol>
                <div className="mt-1.5"><b>Другой способ, без Console.</b> F12 → вкладка <b>Application</b> → слева <b>Local Storage</b> → <b>https://reporting.mediavine.com</b> → строка <b>dashboard</b> → внизу в раскрытом значении строка <b>jwt</b>: двойной щелчок по значению, Ctrl+C. Вставьте сюда (кавычки по краям можно не убирать).</div>
                <div className="mt-1.5"><b>Когда ключ истечёт.</b> Откройте <a className="underline" href="https://reporting.mediavine.com/sites/" target="_blank" rel="noreferrer">кабинет Mediavine</a>. Если он открылся без входа, а портал новый ключ не принимает («уже истёк») — нажмите в кабинете Sign out и войдите снова, затем повторите шаги 2–6. Собранные раньше дни не теряются.</div>
                <div className="mt-1.5"><b>Важно.</b> Этот ключ равен паролю от кабинета: никому его не пересылайте и не вставляйте в чаты. В портале он хранится зашифрованным и используется только для чтения отчётов о доходах раз в 6 часов. Способ неофициальный: Mediavine может его закрыть.</div>
              </div>
              <div><b>Несколько аккаунтов.</b> Для второго аккаунта Ezoic выйдите из первого, войдите во второй, скопируйте его ключ с той же страницы и добавьте ещё раз. Аккаунт партнёра добавляется к его команде его ключом.</div>
              <div><b>AdSense.</b> Нажмите «Подключить AdSense» → выберите Google-аккаунт, на котором открыт AdSense → на экране «Google hasn’t verified this app» нажмите Advanced → Go to… → Разрешить. Для второго аккаунта AdSense нажмите кнопку ещё раз и выберите другой Google-аккаунт.</div>
            </div>
          </Card>
        )}
        {me.superAdmin && (
          <Card title="Доходы: Google AdSense — разовая настройка" description="У AdSense нет ключа, который можно скопировать: Google пускает только через «Войти с Google». Для этого один раз создаётся бесплатный клиент в Google Cloud — его Client ID и Client secret вставляются сюда. После этого аккаунты AdSense подключаются кнопкой в карточке выше.">
            <div className="text-[13.5px]">{gClient ? <>Клиент задан{gClientId ? <>: <code>{gClientId.slice(0, 18)}…</code></> : " (из .env сервера)"}</> : <span className="text-warn">клиент не задан — кнопка «Подключить AdSense» не появится</span>}</div>
            <ActionForm action={saveGoogleClientAction} className="mt-2 flex flex-wrap gap-2">
              <input name="clientId" type="search" className="input font-mono text-[12.5px] min-w-[240px] flex-1" placeholder="Client ID (…apps.googleusercontent.com)" autoComplete="off" data-1p-ignore data-lpignore="true" spellCheck={false} required />
              <input name="clientSecret" type="text" className="input font-mono text-[12.5px] min-w-[200px] flex-1" placeholder="Client secret" autoComplete="off" data-1p-ignore data-lpignore="true" spellCheck={false} required />
              <SubmitButton className="btn-primary" pendingText="Сохраняю…">{gClient ? "Заменить" : "Сохранить"}</SubmitButton>
            </ActionForm>
            <ol className="help mt-3 list-decimal space-y-1.5 pl-5">
              <li>Откройте <a className="underline" href="https://console.cloud.google.com/projectcreate" target="_blank" rel="noreferrer">console.cloud.google.com/projectcreate</a> (любой ваш Google-аккаунт), название проекта — «Zewex Tools», нажмите Create и выберите этот проект вверху страницы.</li>
              <li>Откройте <a className="underline" href="https://console.cloud.google.com/apis/library/adsense.googleapis.com" target="_blank" rel="noreferrer">console.cloud.google.com/apis/library/adsense.googleapis.com</a> и нажмите Enable (это «AdSense Management API»).</li>
              <li>Откройте <a className="underline" href="https://console.cloud.google.com/auth/overview" target="_blank" rel="noreferrer">console.cloud.google.com/auth/overview</a> → Get started: App name «Zewex Tools», ваша почта, Audience — External, снова почта, согласие → Create.</li>
              <li>Откройте <a className="underline" href="https://console.cloud.google.com/auth/audience" target="_blank" rel="noreferrer">console.cloud.google.com/auth/audience</a> и нажмите Publish app → Confirm. Без этого Google отключает доступ каждые 7 дней.</li>
              <li>Откройте <a className="underline" href="https://console.cloud.google.com/auth/clients" target="_blank" rel="noreferrer">console.cloud.google.com/auth/clients</a> → Create client → Application type: Web application → в «Authorized redirect URIs» нажмите Add URI и вставьте <code>{adsenseRedirectUri()}</code> → Create.</li>
              <li>В появившемся окне скопируйте Client ID и Client secret, вставьте в поля выше и нажмите «Сохранить».</li>
            </ol>
          </Card>
        )}
        <Card title="Поведение агента («как человек»)" description="Диапазоны «от–до»: агент каждый раз берёт случайное значение. Проверка истории: через сколько минут после конца заливки и как часто повторять, если Pinterest ещё обрабатывает.">
          <ActionForm action={saveSettingsAction} className="space-y-3">
            <fieldset disabled={!admin} className="space-y-3">
              <div className="grid gap-2 sm:grid-cols-2">
                {HUMANIZE_FIELDS.map((f) => (
                  <Field key={f.key} label={`${f.label}, ${f.unit}`}>
                    <div className="flex items-center gap-1.5"><input name={`${f.key}_min`} type="number" min={0} className="input w-[90px]" defaultValue={h[f.key][0]} /><span className="help">—</span><input name={`${f.key}_max`} type="number" min={0} className="input w-[90px]" defaultValue={h[f.key][1]} /></div>
                  </Field>
                ))}
              </div>
              <label className="flex items-center gap-1.5 text-[13.5px]"><input type="checkbox" name="browseFeed" defaultChecked={h.browseFeed} /> Перед загрузкой прокрутить ленту Pinterest</label>
              <div className="grid gap-2 sm:grid-cols-3">
                <Field label="Проверка через, мин"><input name="verifyDelayMin" type="number" min={1} max={240} className="input" defaultValue={s.verifyDelayMin} /></Field>
                <Field label="Повтор проверки через, мин"><input name="verifyRetryMin" type="number" min={5} max={720} className="input" defaultValue={s.verifyRetryMin} /></Field>
                <Field label="Окно проверки"><div className="help pt-2">до 2 ч после заливки; пинов нет — большое предупреждение</div></Field>
              </div>
              <Field label="Адрес страницы массовой загрузки Pinterest (если пусто — агент находит сам)" hint="Если Pinterest поменял адрес, впишите новый сюда — агент возьмёт его без обновления.">
                <input name="bulkUrl" className="input font-mono text-[12.5px]" defaultValue={s.bulkUrl ?? ""} placeholder="https://www.pinterest.com/…" />
              </Field>
              {admin && <SubmitButton className="btn-primary" pendingText="Сохраняю…">Сохранить</SubmitButton>}
            </fieldset>
          </ActionForm>
        </Card>
      </div>
    </>
  );
}
