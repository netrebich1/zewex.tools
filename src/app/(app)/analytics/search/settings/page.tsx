import { prisma } from "@/lib/db";
import { accountWhere, requireAnalytics } from "@/lib/analytics/access";
import { oauthConfig, oauthRedirectUri } from "@/lib/analytics/google";
import { strList, visibleScSites } from "@/lib/gsc/access";
import { scToday } from "@/lib/gsc/period";
import { fmtDate } from "@/lib/gsc/format";
import { removeAccountAction } from "@/actions/analytics";
import { refreshScAccountAction, removeIndexKeyAction, removeScAccessAction, setAllScSitesAction, toggleIndexKeyAction } from "@/actions/gsc";
import { AnalyticsNav } from "@/components/analytics/AnalyticsNav";
import { ScSitesToggle, type ScSiteItem } from "@/components/gsc/ScSitesToggle";
import { AccessForm, IndexKeyForm, OAuthClientForm, ScServiceForm } from "@/components/gsc/Forms";
import { SubmitButton } from "@/components/ui/SubmitButton";
import { Alert, Badge, Card, Messages, PageHeader, sp, type SearchParams } from "@/components/ui";

export const dynamic = "force-dynamic";

/** Настройки Search Console: Google-аккаунты и их сайты, ключи Indexing API, доступ сотрудников. */
export default async function SearchSettings({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const me = await requireAnalytics();
  const params = await searchParams;
  const oauthCfg = await oauthConfig();
  const oauth = !!oauthCfg;
  const [accounts, keys] = await Promise.all([
    prisma.gaAccount.findMany({ where: accountWhere(me), orderBy: { createdAt: "asc" }, include: { scSites: { orderBy: { host: "asc" } }, user: { select: { name: true } } } }),
    prisma.scIndexKey.findMany({ where: me.role === "ADMIN" ? {} : { userId: me.id }, orderBy: { createdAt: "asc" } }),
  ]);
  // Один и тот же сайт может быть подтверждён в нескольких аккаунтах — подсказать, где он уже включён.
  const enabledBy = new Map<string, string>();
  for (const a of accounts) for (const s of a.scSites) if (s.enabled) enabledBy.set(s.siteUrl, a.email);
  const error = sp(params, "error") === "oauth" ? "Вход через Google не настроен: администратор должен загрузить JSON-файл приложения в блоке «Приложение Google» ниже." : sp(params, "error");
  const today = scToday();

  let access: { users: Array<{ id: string; name: string; email: string }>; grants: Array<{ id: string; user: string; what: string }>; sites: Array<{ id: string; name: string }>; tags: string[] } | null = null;
  if (me.role === "ADMIN") {
    const [users, grants, all] = await Promise.all([
      prisma.user.findMany({ where: { isActive: true, role: "MEMBER" }, orderBy: { name: "asc" }, select: { id: true, name: true, email: true } }),
      prisma.scAccess.findMany({ orderBy: { createdAt: "asc" }, include: { site: { select: { host: true, displayName: true } } } }),
      visibleScSites(me),
    ]);
    const names = new Map(users.map((u) => [u.id, u.name]));
    access = {
      users,
      sites: all.map((s) => ({ id: s.id, name: s.name })),
      tags: [...new Set(all.flatMap((s) => s.tags))].sort(),
      grants: grants.map((g) => ({ id: g.id, user: names.get(g.userId) ?? "(сотрудник удалён)", what: g.tag ? `все сайты с меткой «${g.tag}»` : g.site ? g.site.displayName || g.site.host : "сайт удалён" })),
    };
  }

  return (
    <>
      <PageHeader title="Настройки Search Console" subtitle="Подключите все Google-аккаунты, где подтверждены ваши сайты, и отметьте, какие показывать. Один вход Google даёт и Analytics, и Search Console." />
      <AnalyticsNav />
      <Messages error={error} ok={sp(params, "ok")} />

      {me.role === "ADMIN" && oauthCfg?.source !== "env" && (
        <Card className="mb-4" title="Приложение Google" description={oauth ? `Вход через Google настроен (Client ID ${oauthCfg!.clientId.slice(0, 14)}…). Одно приложение на Search Console и Google Analytics.` : "Один раз: загрузите JSON-файл приложения, скачанный из Google Cloud. После этого заработает кнопка «Подключить Google-аккаунт»."}>
          <OAuthClientForm redirectUri={oauthRedirectUri()} saved={oauth} />
        </Card>
      )}

      <Card className="mb-4" title="Google-аккаунты" description="Доступ только на чтение. Аккаунты видите вы и администраторы; сотрудникам сайты выдаются ниже, в «Доступе»." actions={
        <>
          {oauth ? <a href="/api/analytics/oauth/start?back=search" className="btn-brand">Подключить Google-аккаунт</a> : <span className="help max-w-xs">Кнопка появится, когда администратор загрузит JSON-файл приложения Google (блок выше).</span>}
          <ScServiceForm />
        </>
      }>
        {!accounts.length ? (
          <div className="rounded-xl border border-dashed border-line p-5 text-[14px]">
            <p className="font-medium">Как это работает</p>
            <ol className="mt-2 list-decimal space-y-1 pl-5 text-ink-2">
              <li>Нажмите «Подключить Google-аккаунт» и выберите аккаунт, в котором подтверждены сайты в Search Console. Google спросит разрешение только на чтение.</li>
              <li>Повторите для каждого Google-аккаунта — их может быть сколько угодно.</li>
              <li>Отметьте сайты, которые показывать. История за 16 месяцев загрузится за пару минут, дальше цифры обновляются каждые 3 часа, индексация проверяется раз в сутки.</li>
              <li>Разложите сайты по меткам («мода», «декор», «WexOra»…) — по ним фильтруется обзор и выдаётся доступ сотрудникам.</li>
            </ol>
          </div>
        ) : (
          <div className="space-y-6">
            {accounts.map((a) => {
              const live = a.scSites.filter((s) => !s.removed);
              const on = live.filter((s) => s.enabled).length;
              const items: ScSiteItem[] = a.scSites.filter((s) => !s.removed || s.enabled).map((s) => ({
                id: s.id, siteUrl: s.siteUrl, host: s.host, permission: s.permission, enabled: s.enabled, removed: s.removed, tags: strList(s.tags),
                lastSyncAt: s.lastSyncAt?.toISOString() ?? null, lastSyncError: s.lastSyncError,
                duplicateOf: !s.enabled && enabledBy.get(s.siteUrl) && enabledBy.get(s.siteUrl) !== a.email ? enabledBy.get(s.siteUrl)! : null,
              }));
              return (
                <section key={a.id} className="rounded-2xl border border-line">
                  <div className="flex flex-wrap items-center gap-3 border-b border-line px-4 py-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-[15px] truncate">{a.label || a.email}</span>
                        <Badge tone="neutral">{a.kind === "service" ? "сервисный аккаунт" : "Google"}</Badge>
                        {a.status !== "OK" ? <Badge tone="danger">нужно переподключить</Badge> : a.scError ? <Badge tone="warn">нет доступа к Search Console</Badge> : <Badge tone="ok">подключён</Badge>}
                      </div>
                      <div className="help truncate">{a.label ? `${a.email} · ` : ""}сайтов: {live.length}, показываем: {on}{me.role === "ADMIN" && a.user.name ? ` · подключил ${a.user.name}` : ""}{a.scSitesSyncedAt ? ` · список обновлён ${fmtDate(a.scSitesSyncedAt, true)}` : ""}</div>
                    </div>
                    <div className="ml-auto flex flex-wrap gap-2">
                      {live.length > 0 && on < live.length && <form action={setAllScSitesAction}><input type="hidden" name="accountId" value={a.id} /><input type="hidden" name="enabled" value="1" /><SubmitButton className="btn-ghost btn-sm" pendingText="…">Включить все</SubmitButton></form>}
                      {on > 0 && <form action={setAllScSitesAction}><input type="hidden" name="accountId" value={a.id} /><input type="hidden" name="enabled" value="0" /><SubmitButton className="btn-ghost btn-sm" pendingText="…">Выключить все</SubmitButton></form>}
                      <form action={refreshScAccountAction}><input type="hidden" name="id" value={a.id} /><SubmitButton className="btn-ghost btn-sm" pendingText="Обновляем…">Обновить список сайтов</SubmitButton></form>
                      {(a.status !== "OK" || a.scError) && a.kind === "oauth" && oauth && <a href="/api/analytics/oauth/start?back=search" className="btn-primary btn-sm">Переподключить</a>}
                      <form action={removeAccountAction}><input type="hidden" name="id" value={a.id} /><SubmitButton className="btn-danger btn-sm" pendingText="…" confirm={`Отключить аккаунт ${a.email}? Он пропадёт и из Search Console, и из Google Analytics, вместе с загруженной статистикой его сайтов.`}>Отключить</SubmitButton></form>
                    </div>
                  </div>
                  {(a.scError || (a.status !== "OK" && a.lastError)) && <div className="px-4 pt-3"><Alert tone={a.status === "OK" ? "warn" : "danger"}>{a.scError ?? a.lastError}</Alert></div>}
                  <div className="p-4">
                    {items.length ? <ScSitesToggle items={items} /> : <p className="help">{a.scSitesSyncedAt ? "В Search Console этого аккаунта нет ни одного сайта." : "Список сайтов ещё не загружался — нажмите «Обновить список сайтов»."}{a.kind === "service" ? " Добавьте почту сервисного аккаунта пользователем в Search Console и обновите список." : ""}</p>}
                  </div>
                </section>
              );
            })}
          </div>
        )}
      </Card>

      <Card className="mb-4" title="Indexing API (переобход)" description="Сервисные аккаунты Google Cloud для кнопки «Переобход не проиндексированных». У каждого 200 адресов в сутки, используются по очереди. Почта аккаунта должна быть владельцем сайта в Search Console." actions={<IndexKeyForm />}>
        {keys.length ? (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Аккаунт</th><th className="text-right">Сегодня</th><th>Состояние</th><th></th></tr></thead>
              <tbody>
                {keys.map((k) => (
                  <tr key={k.id}>
                    <td><div className="font-medium text-[13.5px]">{k.email}</div>{k.projectId && <div className="help">{k.projectId}</div>}</td>
                    <td className="text-right tabular-nums">{k.quotaDay === today ? k.usedToday : 0} / {k.dailyQuota}</td>
                    <td className="text-[13px]">{!k.enabled ? <Badge tone="neutral">выключен</Badge> : k.lastError ? <span className="text-danger" title={k.lastError}>ошибка: {k.lastError.slice(0, 120)}</span> : <Badge tone="ok">работает</Badge>}</td>
                    <td className="text-right whitespace-nowrap">
                      <form action={toggleIndexKeyAction} className="inline"><input type="hidden" name="id" value={k.id} /><SubmitButton className="btn-ghost btn-sm" pendingText="…">{k.enabled ? "Выключить" : "Включить"}</SubmitButton></form>{" "}
                      <form action={removeIndexKeyAction} className="inline"><input type="hidden" name="id" value={k.id} /><SubmitButton className="btn-danger btn-sm" pendingText="…" confirm={`Удалить ключ ${k.email}?`}>Удалить</SubmitButton></form>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <p className="help">Ключей нет. Без них переобход недоступен, остальное работает.</p>}
      </Card>

      {access && (
        <Card title="Доступ сотрудников" description="Сотрудник с инструментом «Трафик сайтов» видит сайты аккаунтов, которые подключил сам, и те, что выданы здесь: отдельный сайт или все сайты с меткой (новые сайты с этой меткой откроются ему сами). Видящий сайт может менять метки, карты и запускать проверки.">
          <div className="space-y-1.5 mb-4">
            {access.grants.map((g) => (
              <form key={g.id} action={removeScAccessAction} className="flex flex-wrap items-center gap-2 rounded-xl border border-line px-3 py-2 text-[14px]">
                <input type="hidden" name="id" value={g.id} />
                <b>{g.user}</b><span className="text-muted">→</span><span>{g.what}</span>
                <span className="ml-auto"><SubmitButton className="btn-ghost btn-sm" pendingText="…">Забрать</SubmitButton></span>
              </form>
            ))}
            {!access.grants.length && <p className="help">Доступ пока никому не выдан.</p>}
          </div>
          <AccessForm users={access.users} sites={access.sites} tags={access.tags} />
        </Card>
      )}
    </>
  );
}
