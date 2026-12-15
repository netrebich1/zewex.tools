import Link from "next/link";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { Alert, sp, type SearchParams } from "@/components/ui";
import { ToolsBrowser, type ToolSection } from "@/components/tools/ToolsBrowser";
import { canViewKeys, canViewProviders, canViewUsage, keyWhere, toolWhere, usageWhere } from "@/lib/permissions";

/** Разделы, где только закрытые инструменты: без доступа их не видно даже пустыми. */
const privateOnly = new Set(["wexora"]);

export const dynamic = "force-dynamic";

function firstName(name: string) {
  return name.trim().split(/\s+/)[0] || name;
}

/** Главная: инструменты по разделам, избранное и поиск. Разделы и инструменты заводятся через prisma/seed.mjs. */
export default async function Dashboard({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const me = await requireUser();
  const params = await searchParams;
  const isAdmin = me.role === "ADMIN";
  const [sections, favorites, keys, rules, calls] = await Promise.all([
    prisma.section.findMany({ orderBy: { order: "asc" }, include: { projects: { where: toolWhere(me), orderBy: [{ order: "asc" }, { name: "asc" }], include: { _count: { select: { slots: true } } } } } }),
    prisma.favoriteTool.findMany({ where: { userId: me.id }, select: { projectId: true } }),
    prisma.apiKey.count({ where: { status: "ACTIVE", ...(keyWhere(me) ?? { id: "" }) } }),
    prisma.binding.count(),
    prisma.usageLog.count({ where: { createdAt: { gte: new Date(Date.now() - 7 * 86400000) }, ...usageWhere(me) } }),
  ]);
  // Сотруднику с ограниченным списком инструментов пустые разделы не показываем; раздел только из закрытых инструментов — никому.
  const restricted = !isAdmin && me.perms.tools !== "all";
  const data: ToolSection[] = sections.filter((s) => s.projects.length > 0 || (!restricted && !privateOnly.has(s.slug))).map((s) => ({
    id: s.id, slug: s.slug, name: s.name, icon: s.icon,
    projects: s.projects.map((p) => ({ id: p.id, slug: p.slug, name: p.name, description: p.description, url: p.url, status: p.status, slots: p._count.slots })),
  }));
  const total = data.reduce((n, s) => n + s.projects.length, 0);
  const live = data.reduce((n, s) => n + s.projects.filter((p) => p.status === "ACTIVE").length, 0);

  return (
    <>
      {sp(params, "denied") && <div className="mb-4"><Alert tone="warn">Этот раздел вам не открыт. Если он нужен для работы, напишите администратору.</Alert></div>}
      {restricted && total === 0 && <div className="mb-4"><Alert>Вам пока не открыт ни один инструмент. Напишите администратору.</Alert></div>}
      <div className="mb-6 flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="text-[13px] text-muted mb-1">Привет, {firstName(me.name)}</p>
          <h1 className="h1">Инструменты</h1>
          <p className="help mt-1">Работает {live} из {total}. Звёздочка в строке добавляет инструмент в избранное.</p>
        </div>
        <div className="flex flex-wrap gap-x-5 gap-y-1 text-[14px]">
          {[
            { label: "ключей", value: keys, href: "/keys", show: canViewKeys(me) },
            { label: "правил", value: rules, href: "/providers", show: canViewProviders(me) },
            { label: "вызовов за 7 дней", value: calls, href: "/usage", show: canViewUsage(me) },
          ].filter((s) => s.show).map((s) => (
            <Link key={s.href} href={s.href} className="text-muted hover:text-ink transition">
              <span className="font-semibold tabular-nums text-ink">{s.value.toLocaleString("ru-RU")}</span> {s.label}
            </Link>
          ))}
        </div>
      </div>

      <ToolsBrowser sections={data} favoriteIds={favorites.map((f) => f.projectId)} isAdmin={isAdmin} initialTab={sp(params, "section")} />
    </>
  );
}
