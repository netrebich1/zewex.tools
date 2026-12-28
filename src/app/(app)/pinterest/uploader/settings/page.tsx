import { Card, Field, Messages, PageHeader, sp, type SearchParams } from "@/components/ui";
import { ActionForm } from "@/components/ActionForm";
import { SubmitButton } from "@/components/ui/SubmitButton";
import { isAdmin, requireUploader } from "@/lib/uploader/access";
import { uplSettings } from "@/lib/uploader/runs";
import { HUMANIZE_FIELDS, parseHumanize } from "@/lib/uploader/types";
import { saveDolphinTokenAction, saveProxyOptionsAction, saveMetrikaTokenAction, saveSettingsAction } from "@/actions/uploader";
import { RevenueNetworks } from "@/components/uploader/RevenueNetworks";
import { BotCard } from "@/components/uploader/BotCard";
import { prisma } from "@/lib/db";
import { teamTokenRows } from "@/lib/uploader/teams";
import { PL_PERIODS, proxyKeyRows, proxyTeamIds, teamProxies, teamProxyBalance } from "@/lib/uploader/proxyline";
import { BUY_PER_DAY, RENEW_PER_DAY, STAGE_LABEL, proxyCaseRows } from "@/lib/uploader/proxy";
import { googleClient } from "@/lib/projects/revenue";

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
      {me.superAdmin && <div className="mb-3"><a className="btn btn-sm" href="#revenue">Доходы рекламных сетей (AdSense, Ezoic, Mediavine, IdealMedia) ↓</a></div>}
      <div className="grid gap-4 lg:grid-cols-2">
        {me.superAdmin && <BotCard />}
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
        {/* Поля ключей — type="text", не password: на пару «текст + пароль» Chrome подставлял сохранённые почту и пароль Google (03.12.2026). */}
        {me.superAdmin && <RevenueNetworks accounts={revAccounts} teams={tokens.map((t) => ({ id: t.teamId, name: t.teamName }))} gClient={!!gClient} gClientId={gClientId} />}
      </div>
    </>
  );
}
