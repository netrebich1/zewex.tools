import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { canManageTeam } from "@/lib/permissions";
import { Alert, Badge, Card, Empty, Field, PageHeader } from "@/components/ui";
import { Fold } from "@/components/ui/Fold";
import { SubmitButton } from "@/components/ui/SubmitButton";
import { ActionForm } from "@/components/ActionForm";
import { addServerLog, checkServer, connectServerWithPassword, deleteServer, saveServer, updateServerLog } from "@/actions/servers";
import { diskLevel, growthPerDay, hostOf } from "@/lib/servers/risk";
import type { ServerSite } from "@/lib/servers/collect";
import { fmtDate } from "@/lib/utils";

export const dynamic = "force-dynamic";

const TONE = { ok: "ok", warn: "warn", danger: "danger", unknown: "neutral" } as const;
const LEVEL_TEXT = { ok: "места достаточно", warn: "места мало", danger: "диск почти полон", unknown: "нет данных" } as const;
const BAR = { ok: "bg-ok", warn: "bg-warn", danger: "bg-danger", unknown: "bg-ink/20" } as const;
const gb = (v: number | null | undefined) => (v == null ? "—" : `${Math.round(v * 10) / 10} ГБ`);

/** Серверы хостинга по командам: место на диске, сайты, темп роста. Данные собирает воркер ключом портала (только чтение). */
export default async function ServersPage() {
  const me = await requireUser();
  const admin = me.role === "ADMIN";
  const [teams, servers, accesses, allTeams] = await Promise.all([
    prisma.team.findMany({ where: admin ? {} : { id: { in: me.teamIds } }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    prisma.server.findMany({ where: admin ? {} : { teamId: { in: me.teamIds } }, orderBy: [{ name: "asc" }], include: { samples: { orderBy: { day: "desc" }, take: 8, select: { day: true, usedGb: true } }, outages: { orderBy: { startedAt: "desc" }, take: 10 }, logs: { orderBy: [{ day: "desc" }, { id: "desc" }] } } }),
    prisma.siteAccess.findMany({ select: { baseUrl: true, teamId: true } }),
    prisma.team.findMany({ select: { id: true, name: true } }),
  ]);
  const manageable = teams.filter((t) => canManageTeam(me, t.id));
  const teamNames = new Map(allTeams.map((t) => [t.id, t.name]));
  const siteTeam = new Map(accesses.map((a) => [hostOf(a.baseUrl), { teamId: a.teamId, name: teamNames.get(a.teamId) ?? "команда" }]));
  const visibleTeam = (teamId: string) => admin || me.teamIds.includes(teamId);
  const base = (process.env.APP_URL || "https://zewex.tools").replace(/\/+$/, "");
  const command = `curl -fsSL ${base}/api/servers/install | bash`;

  const byTeam = teams.map((t) => ({ team: t, list: servers.filter((s) => s.teamId === t.id) })).filter((x) => x.list.length);
  const sum = (list: typeof servers) => ({
    total: list.reduce((a, s) => a + (s.diskTotalGb ?? 0), 0), free: list.reduce((a, s) => a + (s.diskFreeGb ?? 0), 0),
    cost: list.reduce((a, s) => a + (s.costMonth ?? 0), 0), noCost: list.filter((s) => s.costMonth == null).length,
    sites: list.reduce((a, s) => a + (Array.isArray(s.sites) ? (s.sites as unknown[]).length : 0), 0),
    freed: list.reduce((a, s) => a + s.logs.reduce((b, l) => b + (l.kind === "done" ? l.freedGb ?? 0 : 0), 0), 0),
    todo: list.reduce((a, s) => a + s.logs.filter((l) => l.kind === "todo").length, 0),
  });

  const form = (s?: (typeof servers)[number]) => (
    <ActionForm action={saveServer} hidden={s ? { id: s.id } : undefined}>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Field label="Адрес сервера (IP)"><input name="host" className="input font-mono" required defaultValue={s?.host ?? ""} placeholder="205.196.80.195" /></Field>
        <Field label="Название" hint="Как вам удобно его называть"><input name="name" className="input" defaultValue={s?.name ?? ""} placeholder="FastVPS 195" /></Field>
        <Field label="Команда"><select name="teamId" className="input" defaultValue={s?.teamId ?? manageable[0]?.id}>{manageable.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></Field>
        <Field label="Порт SSH"><input name="port" className="input" inputMode="numeric" defaultValue={s?.port ?? 22} /></Field>
        <Field label="Хостер"><input name="provider" className="input" defaultValue={s?.provider ?? ""} placeholder="FastVPS" /></Field>
        <Field label="Цена в месяц, $" hint="Для подсчёта расходов на хостинг"><input name="costMonth" className="input" inputMode="decimal" defaultValue={s?.costMonth ?? ""} /></Field>
        <div className="sm:col-span-2"><Field label="Заметка"><input name="note" className="input" defaultValue={s?.note ?? ""} /></Field></div>
      </div>
      <SubmitButton pendingText="Сохраняю…">{s ? "Сохранить" : "Добавить сервер"}</SubmitButton>
    </ActionForm>
  );

  const connect = (s: (typeof servers)[number]) => (
    <div className="grid gap-4 lg:grid-cols-2">
      <div className="space-y-2">
        <p className="font-medium">Способ 1. Паролем root</p>
        <p className="help">Портал один раз зайдёт на сервер с этим паролем, установит свой ключ и сразу забудет пароль: он не сохраняется ни в базе, ни в журнале.</p>
        <ActionForm action={connectServerWithPassword} hidden={{ id: s.id }} className="space-y-2">
          <input name="password" type="password" className="input font-mono" autoComplete="off" placeholder="Пароль root" required />
          <SubmitButton pendingText="Подключаюсь… до минуты">Подключить</SubmitButton>
        </ActionForm>
      </div>
      <div className="space-y-2">
        <p className="font-medium">Способ 2. Командой, без пароля</p>
        <p className="help">Зайдите на сервер под root (консоль хостера или SSH), вставьте строку и нажмите Enter. Затем нажмите «Проверить».</p>
        <pre className="overflow-x-auto rounded-lg bg-ink/5 px-3 py-2 text-[13px]"><code>{command}</code></pre>
        <ActionForm action={checkServer} hidden={{ id: s.id }} className="space-y-2"><SubmitButton className="btn-primary btn-sm" pendingText="Проверяю…">Проверить</SubmitButton></ActionForm>
      </div>
      <p className="help lg:col-span-2">Ключу портала на сервере разрешено одно действие — снять замеры (диск, память, список сайтов и их размер). Менять или удалять что-либо этим ключом нельзя. Убрать доступ: удалить в файле /root/.ssh/authorized_keys строку, которая кончается на zewex-tools-monitor.</p>
    </div>
  );

  return (
    <>
      <PageHeader title="Серверы" subtitle="Серверы хостинга по командам: сколько места занято и свободно, какие сайты где лежат и сколько занимают, что уже оптимизировано и что осталось. Перед запуском статей и пинов портал предупреждает, если на сервере сайта мало места." />
      {manageable.length > 0 && <Card className="mb-4"><Fold bare title="Добавить сервер" defaultOpen={servers.length === 0}><div className="pt-3">{form()}</div></Fold></Card>}
      {servers.length === 0 ? (
        <Empty title="Серверов пока нет" hint={manageable.length ? "Добавьте сервер: адрес и команда. Затем подключите его паролем root или командой." : "Серверы добавляет лидер команды или админ."} />
      ) : (
        <div className="space-y-4">
          <Card title="Итог по командам">
            <div className="table-wrap">
              <table className="table">
                <thead><tr><th>Команда</th><th>Серверов</th><th>Сайтов</th><th>Диск всего</th><th>Занято</th><th>Свободно</th><th>Освобождено работами</th><th>Не сделано</th><th>В месяц</th></tr></thead>
                <tbody>{byTeam.map(({ team, list }) => { const t = sum(list); return (
                  <tr key={team.id}><td className="font-medium">{team.name}</td><td>{list.length}</td><td>{t.sites}</td><td>{gb(t.total)}</td><td>{gb(t.total - t.free)}</td><td>{gb(t.free)}</td><td>{t.freed ? gb(t.freed) : "—"}</td><td>{t.todo || "—"}</td>
                    <td>{t.cost ? `$${Math.round(t.cost)}` : "—"}{t.noCost > 0 && <span className="help"> · без цены: {t.noCost}</span>}</td></tr>
                ); })}</tbody>
              </table>
            </div>
          </Card>
          {byTeam.map(({ team, list }) => (
            <Card key={team.id} title={team.name}>
              <div className="space-y-5">
                {list.map((s) => {
                  const level = diskLevel(s.diskTotalGb, s.diskFreeGb);
                  const usedPct = s.diskTotalGb && s.diskFreeGb != null ? Math.min(100, Math.round(((s.diskTotalGb - s.diskFreeGb) / s.diskTotalGb) * 100)) : 0;
                  const growth = growthPerDay(s.samples);
                  const daysLeft = growth && growth > 0.1 && s.diskFreeGb != null ? Math.floor(s.diskFreeGb / growth) : null;
                  const sites = Array.isArray(s.sites) ? (s.sites as unknown as ServerSite[]) : [];
                  const can = canManageTeam(me, s.teamId);
                  const usedGb = s.diskTotalGb != null && s.diskFreeGb != null ? s.diskTotalGb - s.diskFreeGb : null;
                  const fastest = [...sites].sort((a, b) => b.new3dGb - a.new3dGb)[0];
                  const mins = (a: Date, b: Date | null) => { const m = Math.max(1, Math.round(((b ?? new Date()).getTime() - a.getTime()) / 60_000)); return m < 90 ? `${m} мин` : m < 2880 ? `${Math.round(m / 60)} ч` : `${Math.round(m / 1440)} дн.`; };
                  return (
                    <div key={s.id} className="rounded-xl border border-line p-3 sm:p-4">
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                        <span className="font-medium">{s.name}</span>
                        <span className="help font-mono">{s.host}</span>
                        {s.connectedAt ? <Badge tone={TONE[level]}>{LEVEL_TEXT[level]}</Badge> : <Badge tone="warn">не подключён</Badge>}
                        {s.provider && <span className="help">{s.provider}</span>}
                        {s.costMonth != null && <span className="help">${s.costMonth} в месяц</span>}
                      </div>
                      {s.connectedAt && s.diskTotalGb != null && (
                        <div className="mt-3">
                          <div className="h-2.5 w-full overflow-hidden rounded-full bg-ink/10"><div className={`h-full ${BAR[level]}`} style={{ width: `${usedPct}%` }} /></div>
                          <p className="mt-1.5 text-[14px]">
                            Занято {gb(s.diskTotalGb - (s.diskFreeGb ?? 0))} из {gb(s.diskTotalGb)} ({usedPct} %), <b>свободно {gb(s.diskFreeGb)}</b>
                            {growth != null && <> · рост {growth > 0 ? "+" : ""}{growth} ГБ в сутки</>}
                            {daysLeft != null && <> · <span className={daysLeft < 14 ? "text-danger font-medium" : ""}>хватит примерно на {daysLeft} дн.</span></>}
                          </p>
                          <p className="help">Память {gb(s.ramGb)} · ядер {s.cores ?? "—"} · нагрузка {s.load1 ?? "—"} · замер {fmtDate(s.checkedAt)}{growth == null && " · темп роста появится через сутки"}</p>
                          {(fastest?.new3dGb >= 0.5 || s.costMonth != null) && (
                            <p className="help">
                              {fastest?.new3dGb >= 0.5 && <>Быстрее всех растёт {fastest.domain}: +{gb(fastest.new3dGb)} за 3 суток</>}
                              {fastest?.new3dGb >= 0.5 && s.costMonth != null && " · "}
                              {s.costMonth != null && usedGb != null && usedGb > 0 && <>занятый ГБ стоит ${(s.costMonth / usedGb).toFixed(2)} в месяц{sites.length > 0 && <>, один сайт — ${(s.costMonth / sites.length).toFixed(2)}</>}</>}
                            </p>
                          )}
                        </div>
                      )}
                      {s.lastError && <div className="mt-3"><Alert tone="danger">Последний замер не прошёл: {s.lastError}</Alert></div>}
                      {sites.length > 0 && (
                        <div className="mt-3">
                          <Fold bare title={`Сайты на сервере: ${sites.length}`} summary={`вместе ${gb(sites.reduce((a, x) => a + x.gb, 0))}`}>
                            <div className="table-wrap">
                              <table className="table">
                                <thead><tr><th>Сайт</th><th>Команда сайта</th><th>Размер</th><th>Залито за 3 суток</th></tr></thead>
                                <tbody>{sites.map((x) => { const t = siteTeam.get(x.domain); return (
                                  <tr key={x.domain}><td>{x.domain}</td>
                                    <td className="text-muted">{t ? (visibleTeam(t.teamId) ? t.name : "другая команда") : "нет в «Сайтах»"}</td>
                                    <td>{gb(x.gb)}</td><td className={x.new3dGb >= 1 ? "font-medium" : "text-muted"}>{x.new3dGb > 0 ? gb(x.new3dGb) : "—"}</td></tr>
                                ); })}</tbody>
                              </table>
                            </div>
                          </Fold>
                        </div>
                      )}
                      {s.connectedAt && sites.length === 0 && !s.lastError && <p className="help mt-3">Размеры сайтов считаются — появятся в течение нескольких минут.</p>}
                      {s.outages.length > 0 && (
                        <div className="mt-2">
                          <Fold bare title="Журнал недоступности" summary={s.outages[0].endedAt ? `последний раз ${fmtDate(s.outages[0].startedAt)}` : "не отвечает сейчас"}>
                            <ul className="space-y-1 text-[13px]">{s.outages.map((o) => (
                              <li key={o.id}><span className={o.endedAt ? "" : "text-danger font-medium"}>{fmtDate(o.startedAt)} · {o.endedAt ? `не отвечал ${mins(o.startedAt, o.endedAt)}` : `не отвечает уже ${mins(o.startedAt, null)}`}</span>{o.error && <span className="text-muted"> — {o.error}</span>}</li>
                            ))}</ul>
                          </Fold>
                        </div>
                      )}
                      {(() => {
                        const done = s.logs.filter((l) => l.kind === "done"); const todo = s.logs.filter((l) => l.kind === "todo");
                        const freed = done.reduce((a, l) => a + (l.freedGb ?? 0), 0);
                        const item = (l: (typeof s.logs)[number]) => (
                          <li key={l.id} className="flex flex-wrap items-baseline gap-x-2">
                            <span className="help shrink-0 tabular-nums">{l.day.split("-").reverse().join(".")}</span>
                            <span className="min-w-0 flex-1">{l.text}{l.freedGb ? <b className="text-ok"> · освобождено {gb(l.freedGb)}</b> : null}</span>
                            {can && <span className="flex shrink-0 gap-2">
                              {l.kind === "todo" && <ActionForm action={updateServerLog} hidden={{ logId: String(l.id), op: "done" }} className=""><SubmitButton className="text-[13px] text-muted hover:text-ok" pendingText="…">сделано</SubmitButton></ActionForm>}
                              <ActionForm action={updateServerLog} hidden={{ logId: String(l.id), op: "delete" }} className=""><SubmitButton className="text-[13px] text-muted hover:text-danger" confirm="Удалить запись?" pendingText="…">убрать</SubmitButton></ActionForm>
                            </span>}
                          </li>
                        );
                        return (
                          <div className="mt-2 space-y-1">
                            <Fold bare title={`Что сделано: ${done.length}`} summary={freed ? `освобождено ${gb(freed)}` : done.length ? undefined : "работ не было"}>
                              {done.length ? <ul className="space-y-1.5 text-[13px]">{done.map(item)}</ul> : <p className="help">На этом сервере оптимизация ещё не проводилась.</p>}
                            </Fold>
                            <Fold bare title={`Что не сделано: ${todo.length}`} defaultOpen={todo.length > 0 && todo.length <= 4}>
                              {todo.length ? <ul className="space-y-1.5 text-[13px]">{todo.map(item)}</ul> : <p className="help">Открытых задач нет.</p>}
                            </Fold>
                            {can && (
                              <Fold bare title="Добавить запись">
                                <ActionForm action={addServerLog} hidden={{ id: s.id }} className="space-y-2 pt-2">
                                  <div className="grid gap-2 sm:grid-cols-[150px_150px_130px]">
                                    <select name="kind" className="input" defaultValue="done"><option value="done">Сделано</option><option value="todo">Не сделано</option></select>
                                    <input name="day" type="date" className="input" defaultValue={new Date().toISOString().slice(0, 10)} />
                                    <input name="freedGb" className="input" inputMode="decimal" placeholder="Освобождено, ГБ" />
                                  </div>
                                  <textarea name="text" className="input" rows={2} required placeholder="Что сделано или что нужно сделать" />
                                  <SubmitButton className="btn-primary btn-sm" pendingText="Сохраняю…">Записать</SubmitButton>
                                </ActionForm>
                              </Fold>
                            )}
                          </div>
                        );
                      })()}
                      {s.note && <p className="help mt-2">{s.note}</p>}
                      {can && (
                        <div className="mt-3 space-y-1">
                          <Fold bare title={s.connectedAt ? "Подключить заново" : "Подключить сервер"} defaultOpen={!s.connectedAt}><div className="pt-2">{connect(s)}</div></Fold>
                          <Fold bare title="Настройки: название, команда, хостер, цена"><div className="space-y-3 pt-2">
                            {form(s)}
                            <ActionForm action={deleteServer} hidden={{ id: s.id }} className=""><SubmitButton className="text-[13px] text-muted hover:text-danger" confirm={`Удалить сервер ${s.host} из портала? На самом сервере ничего не изменится.`} pendingText="Удаляю…">Удалить сервер из портала</SubmitButton></ActionForm>
                          </div></Fold>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </Card>
          ))}
        </div>
      )}
    </>
  );
}
