import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { toolWhere } from "@/lib/permissions";
import { Shell, type NavSection } from "@/components/Shell";
import { MediavineKeyAlert } from "@/components/MediavineKeyAlert";
import { mediavineKeyAlerts } from "@/lib/projects/revenue";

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
  // Ключ Mediavine живёт 7 дней: тому, кто его подключал, на любой странице показываем большое окно, когда нужен новый.
  const mv = user.superAdmin ? await mediavineKeyAlerts(user.id) : [];
  return <><Shell user={user} nav={nav}>{children}</Shell>{mv.length > 0 && <MediavineKeyAlert items={mv} />}</>;
}
