import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { allowedRegistrationEmails, isOwnerEmail, realSession, requireAdmin } from "@/lib/auth";
import { parsePermissions, publicToolWhere } from "@/lib/permissions";
import { Alert, Badge, Card, Field, PageHeader } from "@/components/ui";
import { ActionForm } from "@/components/ActionForm";
import { SubmitButton } from "@/components/ui/SubmitButton";
import { addTeamMember, deleteUser, removeTeamMember, resetUserPassword, updateUser, updateUserPermissions } from "@/actions/admin";
import { PermissionsFields } from "@/components/PermissionsFields";
import { PasswordInput } from "@/components/users/PasswordInput";
import { ToolsAccessFields } from "@/components/users/ToolsAccessFields";
import { fmtDate } from "@/lib/utils";
import { setSuperAdmin } from "@/actions/viewAs";
import { EnterCabinetButton } from "@/components/ViewAs";
import { setToolAccess } from "@/actions/toolAccess";
import { setUserTrafficAccessAction } from "@/actions/gsc";
import { isDomainTag } from "@/lib/gsc/dates";

export const dynamic = "force-dynamic";

/** Карточка сотрудника: логин, роль и доступ, права, команды, пароль. Только для админа. */
export default async function UserPage({ params }: { params: Promise<{ id: string }> }) {
  const me = await requireAdmin();
  const { id } = await params;
  const [u, teams, projects] = await Promise.all([
    prisma.user.findUnique({ where: { id }, include: { memberships: { include: { team: { select: { id: true, name: true, slug: true } } }, orderBy: { createdAt: "asc" } }, apiKeys: { select: { id: true, label: true, provider: { select: { name: true } } } } } }),
    prisma.team.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }),
    prisma.project.findMany({ where: publicToolWhere, orderBy: [{ section: { order: "asc" } }, { order: "asc" }, { name: "asc" }], select: { slug: true, name: true, section: { select: { name: true } } } }),
  ]);
  if (!u) notFound();
  const perms = parsePermissions(u.permissions);
  const pending = !u.passwordHash;
  const memberIds = new Set(u.memberships.map((m) => m.teamId));
  const isSelf = u.id === me.id;
  const loginLocked = isSelf || allowedRegistrationEmails().includes(u.email);
  const session = await realSession();
  const iAmOwner = !!session && !session.actAsUserId && isOwnerEmail(session.user.email);
  const isOwner = isOwnerEmail(u.email);
  const isSuper = u.role === "ADMIN" && (u.superAdmin || isOwner);
  const canEnter = me.superAdmin && !isSelf && u.isActive && !isSuper;
  // Закрытый инструмент «Финансы»: выдаёт только владелец, сам владелец видит его всегда.
  // «Трафик сайтов»: метки сайтов Search Console и что выдано сотруднику.
  const [scSites, scGrants] = await Promise.all([
    prisma.scSite.findMany({ where: { removed: false }, select: { host: true, tags: true, enabled: true } }),
    prisma.scAccess.findMany({ where: { userId: id }, include: { site: { select: { host: true } } } }),
  ]);
  const tagSites = new Map<string, string[]>();
  for (const s of scSites) for (const t of Array.isArray(s.tags) ? (s.tags as unknown[]) : []) if (typeof t === "string" && s.enabled) tagSites.set(t, [...(tagSites.get(t) ?? []), s.host]);
  const grantedTags = new Set(scGrants.map((g) => g.tag).filter(Boolean) as string[]);
  // Автометки «домен ноя 2026» — для фильтров, а не для прав: показываем, только если уже выданы.
  const allTags = [...new Set([...[...tagSites.keys()].filter((t) => !isDomainTag(t)), ...grantedTags])].sort();
  const trafficOn = perms.tools === "all" || perms.tools.includes("analytics");
  const financeOn = iAmOwner && !isOwner ? !!(await prisma.toolAccess.findUnique({ where: { userId_slug: { userId: u.id, slug: "finance" } } })) : false;

  return (
    <>
      <PageHeader back={{ href: "/users", label: "Пользователи" }} title={u.name} subtitle={`${u.email} · с ${fmtDate(u.createdAt)}`} actions={<div className="flex gap-1.5"><Badge tone={u.role === "ADMIN" ? "ink" : "neutral"}>{u.role === "ADMIN" ? (isSuper ? "главный админ" : "админ") : "сотрудник"}</Badge>{!u.isActive && <Badge tone="danger">отключён</Badge>}{pending && <Badge tone="warn">пароль не задан</Badge>}</div>} />
      <div className="grid gap-4 lg:grid-cols-[1fr_360px]">
        <div className="space-y-4">
          {iAmOwner && !isOwner && (
            <Card title="Закрытые инструменты" description="Видны только тем, кому вы выдали доступ здесь, — даже админы без галочки их не видят. Выдавать может только владелец.">
              <ActionForm action={setToolAccess} className="flex flex-wrap items-center justify-between gap-3" hidden={{ userId: u.id, slug: "finance", on: financeOn ? "0" : "1" }}>
                <div>
                  <span className="font-medium">Финансы Wexora</span> {financeOn ? <Badge tone="ok">доступ есть</Badge> : <Badge>нет доступа</Badge>}
                  <p className="help mt-0.5">Доходы, расходы, кто кому должен.</p>
                </div>
                <SubmitButton className={financeOn ? "btn-ghost btn-sm" : "btn-primary btn-sm"} confirm={financeOn ? `Закрыть ${u.name} доступ к финансам?` : `Открыть ${u.name} доступ к финансам?`} pendingText="…">{financeOn ? "Закрыть доступ" : "Открыть доступ"}</SubmitButton>
              </ActionForm>
            </Card>
          )}
          <Card title="Права" description={u.role === "ADMIN" ? (isSuper ? "Админ может всё. Эти права работают, когда главный админ переключается в режим «Сотрудник» у аватарки: тогда он видит только свои команды, сайты и отмеченные инструменты. Если права не сохранять, в режиме сотрудника открыты все инструменты." : "Админ может всё: эти настройки не ограничивают его. Они вступят в силу, если сменить роль на «сотрудник».") : "Отметьте инструменты, которые видит сотрудник, затем выберите готовый профиль или настройте каждое право отдельно. Лидер команды дополнительно получает уровень «команда» в своей команде."}>
            <ActionForm action={updateUserPermissions} hidden={{ id: u.id }}>
              <div>
                <span className="label">Инструменты</span>
                <ToolsAccessFields tools={projects.map((p) => ({ slug: p.slug, name: p.name, section: p.section.name }))} value={perms.tools} />
              </div>
              <PermissionsFields value={perms} />
              <SubmitButton pendingText="Сохраняю…">Сохранить права</SubmitButton>
            </ActionForm>
          </Card>

          {u.role !== "ADMIN" && (
            <Card title="Трафик сайтов" description="Открыть сотруднику инструмент и выбрать метки: он увидит только сайты с отмеченными метками — в Search Console и в Google Analytics (сайт GA с тем же адресом). Новые сайты с отмеченной меткой откроются ему сами.">
              <ActionForm action={setUserTrafficAccessAction} hidden={{ userId: u.id }}>
                <label className="mb-3 flex items-center gap-2 text-[14px] font-medium">
                  <input type="checkbox" name="tool" value="1" defaultChecked={trafficOn} disabled={perms.tools === "all"} className="h-4 w-4" /> Открыть инструмент «Трафик сайтов»
                  {perms.tools === "all" && <span className="help font-normal">(у сотрудника открыты все инструменты)</span>}
                </label>
                <span className="label">Метки, которые он видит</span>
                {allTags.length ? (
                  <div className="mb-3 grid gap-1.5 sm:grid-cols-2">
                    {allTags.map((t) => (
                      <label key={t} className="flex items-start gap-2 text-[14px]">
                        <input type="checkbox" name="tags" value={t} defaultChecked={grantedTags.has(t)} className="mt-0.5 h-4 w-4" />
                        <span><b>{t}</b> <span className="help">— сайтов: {(tagSites.get(t) ?? []).length}{(tagSites.get(t) ?? []).length ? ` (${(tagSites.get(t) ?? []).slice(0, 3).join(", ")}${(tagSites.get(t) ?? []).length > 3 ? "…" : ""})` : ""}</span></span>
                      </label>
                    ))}
                  </div>
                ) : <p className="help mb-3">Меток пока нет: их ставят у сайтов в «Трафик сайтов» → Search Console.</p>}
                {scGrants.some((g) => g.siteId) && <p className="help mb-3">Ещё выданы отдельные сайты: {scGrants.filter((g) => g.siteId).map((g) => g.site?.host ?? "удалён").join(", ")} (меняются в настройках Search Console).</p>}
                <SubmitButton pendingText="Сохраняю…">Сохранить</SubmitButton>
              </ActionForm>
            </Card>
          )}

          <Card title="Команды" description="В какой команде человек состоит и лидер ли он. Лидер управляет ключами, правилами и составом своей команды.">
            {u.memberships.length === 0 ? <p className="help">Не состоит ни в одной команде.</p> : (
              <ul className="divide-y divide-line">
                {u.memberships.map((m) => (
                  <li key={m.teamId} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 py-2">
                    <div className="min-w-0 flex-1"><span className="font-medium">{m.team.name}</span> {m.role === "LEAD" && <Badge tone="brand">лидер</Badge>}</div>
                    <div className="flex shrink-0 items-center gap-1">
                      <ActionForm action={addTeamMember} className="inline" hidden={{ teamId: m.teamId, userId: u.id, slug: m.team.slug, role: m.role === "LEAD" ? "MEMBER" : "LEAD" }}>
                        <SubmitButton className="btn-ghost btn-sm" pendingText="…">{m.role === "LEAD" ? "Снять лидера" : "Сделать лидером"}</SubmitButton>
                      </ActionForm>
                      <ActionForm action={removeTeamMember} className="inline" hidden={{ teamId: m.teamId, userId: u.id, slug: m.team.slug }}>
                        <SubmitButton className="btn-ghost btn-sm" confirm={`Убрать из команды «${m.team.name}»?`} pendingText="…">Убрать</SubmitButton>
                      </ActionForm>
                    </div>
                  </li>
                ))}
              </ul>
            )}
            {teams.some((t) => !memberIds.has(t.id)) && (
              <ActionForm action={addTeamMember} className="mt-3 flex flex-wrap items-end gap-2 border-t border-line pt-3" hidden={{ userId: u.id, slug: "" }}>
                <div className="flex-1 min-w-[180px]"><Field label="Добавить в команду">
                  <select name="teamId" className="input">{teams.filter((t) => !memberIds.has(t.id)).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select>
                </Field></div>
                <div className="w-36"><Field label="Роль"><select name="role" className="input"><option value="MEMBER">участник</option><option value="LEAD">лидер</option></select></Field></div>
                <SubmitButton className="btn-primary btn-sm" pendingText="…">Добавить</SubmitButton>
              </ActionForm>
            )}
          </Card>
        </div>

        <div className="space-y-4">
          {canEnter && (
            <Card title="Кабинет сотрудника" description="Портал откроется так, как его видит этот сотрудник: его инструменты, сайты и прогоны. Всё, что вы сделаете, будет сделано от его имени. Вернуться — кнопкой в фиолетовой полосе сверху.">
              <EnterCabinetButton userId={u.id} />
            </Card>
          )}

          {iAmOwner && u.role === "ADMIN" && !isSelf && (
            <Card title="Главный админ" description={isOwner ? "Владелец портала — главный админ всегда." : "Главный админ переключается в режим сотрудника и входит в кабинет любого сотрудника. Назначает только владелец портала."}>
              {!isOwner && (
                <ActionForm action={setSuperAdmin} hidden={{ id: u.id, on: u.superAdmin ? "0" : "1" }}>
                  <SubmitButton className={u.superAdmin ? "btn-ghost btn-sm" : "btn-primary btn-sm"} pendingText="…">{u.superAdmin ? "Снять отметку" : "Сделать главным админом"}</SubmitButton>
                </ActionForm>
              )}
            </Card>
          )}

          <Card title="Роль и доступ">
            <ActionForm action={updateUser} hidden={{ id: u.id }}>
              <Field label="Логин" hint={loginLocked ? "Логин владельца портала не меняется." : "С ним сотрудник входит в портал. Латинские буквы, цифры и знаки . _ - @."}>
                <input name="login" className="input" defaultValue={u.email} readOnly={loginLocked} minLength={3} maxLength={64} autoComplete="off" autoCapitalize="none" spellCheck={false} />
              </Field>
              <Field label="Имя"><input name="name" className="input" defaultValue={u.name} /></Field>
              <Field label="Роль">
                <select name="role" className="input" defaultValue={u.role} disabled={isSelf}>
                  <option value="MEMBER">Сотрудник: по правам выше</option>
                  <option value="ADMIN">Админ: полные права</option>
                </select>
              </Field>
              <Field label="Доступ к порталу">
                <select name="isActive" className="input" defaultValue={u.isActive ? "1" : "0"} disabled={isSelf}>
                  <option value="1">Открыт</option>
                  <option value="0">Закрыт (сессии сбрасываются)</option>
                </select>
              </Field>
              {isSelf && <><input type="hidden" name="role" value="ADMIN" /><input type="hidden" name="isActive" value="1" /></>}
              <SubmitButton pendingText="…">Сохранить</SubmitButton>
            </ActionForm>
          </Card>

          {!isSelf && (
            <Card title="Пароль" description="Пароль хранится в зашифрованном виде и не показывается. Если сотрудник его забыл, задайте новый и передайте ему.">
              {pending && <div className="mb-3"><Alert tone="warn">Пароль ещё не задан: войти в портал этот человек не может.</Alert></div>}
              <ActionForm action={resetUserPassword} hidden={{ id: u.id }}>
                <Field label={pending ? "Задать пароль" : "Задать новый пароль"} hint={pending ? undefined : "Сессии пользователя будут сброшены."}><PasswordInput /></Field>
                <SubmitButton className="btn-ghost btn-sm" pendingText="…">Задать пароль</SubmitButton>
              </ActionForm>
            </Card>
          )}

          {u.apiKeys.length > 0 && (
            <Card title="Личные ключи">
              <ul className="space-y-1 text-[14px]">{u.apiKeys.map((k) => <li key={k.id}>{k.label} <span className="help">· {k.provider.name}</span></li>)}</ul>
              <p className="help mt-2">Пока у пользователя есть личные ключи, удалить его нельзя.</p>
            </Card>
          )}

          {!isSelf && (
            <ActionForm action={deleteUser} hidden={{ id: u.id }}>
              <SubmitButton className="btn-danger w-full" confirm={`Удалить пользователя ${u.email}?`} pendingText="…">Удалить пользователя</SubmitButton>
            </ActionForm>
          )}
        </div>
      </div>
    </>
  );
}
