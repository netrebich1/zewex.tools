import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { toolWhere } from "@/lib/permissions";
import { Shell, type NavSection } from "@/components/Shell";

/** Боковое меню: только рабочие инструменты, открытые этому пользователю. Сбой запроса не должен ронять страницу. */
async function loadNav(user: Parameters<typeof toolWhere>[0]): Promise<NavSection[]> {
  try {
    const sections = await prisma.section.findMany({
      orderBy: { order: "asc" },
      select: { slug: true, name: true, projects: { where: { AND: [toolWhere(user), { status: { in: ["ACTIVE", "MIGRATING"] } }] }, orderBy: [{ order: "asc" }, { name: "asc" }], select: { slug: true, name: true, url: true } } },
    });
    return sections.map((s) => ({ slug: s.slug, name: s.name, items: s.projects.filter((p) => p.url?.startsWith("/")).map((p) => ({ slug: p.slug, name: p.name, url: p.url as string })) }));
  } catch {
    return [];
  }
}

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const nav = await loadNav(user);
  return <Shell user={user} nav={nav}>{children}</Shell>;
}
