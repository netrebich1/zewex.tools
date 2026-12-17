/**
 * Сводка серверов для плашки в шапке: по строке на сервер, проблемные сверху.
 * Видимость: админ — все серверы, остальные — серверы своих команд (в режиме «Сотрудник» роль уже MEMBER).
 */
import { prisma } from "@/lib/db";
import { diskLevel, growthPerDay, type DiskLevel } from "./risk";

export type ServerRow = {
  id: string; name: string; team: string; totalGb: number | null; freeGb: number | null; usedPct: number | null;
  sites: number; load1: number | null; cores: number | null; checkedAt: string | null; daysLeft: number | null;
  level: DiskLevel; /** Что не так, простыми словами; null — всё в порядке */ problem: string | null; severity: 0 | 1 | 2;
};
export type ServersSummary = { at: string; rows: ServerRow[]; problems: number; danger: number };

const STALE_MS = 40 * 60_000;

export async function serversSummary(me: { role: string; teamIds: string[] }): Promise<ServersSummary> {
  const list = await prisma.server.findMany({
    where: me.role === "ADMIN" ? {} : { teamId: { in: me.teamIds } },
    select: { id: true, name: true, diskTotalGb: true, diskFreeGb: true, load1: true, cores: true, checkedAt: true, connectedAt: true, lastError: true, sites: true, team: { select: { name: true } }, samples: { orderBy: { day: "desc" }, take: 8, select: { day: true, usedGb: true } } },
  });
  const now = Date.now();
  const rows: ServerRow[] = list.map((s) => {
    const level = s.connectedAt ? diskLevel(s.diskTotalGb, s.diskFreeGb) : "unknown";
    const g = growthPerDay(s.samples);
    const daysLeft = g && g > 0.1 && s.diskFreeGb != null ? Math.floor(s.diskFreeGb / g) : null;
    let problem: string | null = null; let severity: 0 | 1 | 2 = 0;
    if (!s.connectedAt) { problem = "не подключён"; severity = 1; }
    else if (s.lastError) { problem = "не отвечает"; severity = 2; }
    else if (!s.checkedAt || now - s.checkedAt.getTime() > STALE_MS) { problem = "замер устарел"; severity = 1; }
    else if (level === "danger") { problem = "диск почти полон"; severity = 2; }
    else if (level === "warn") { problem = "мало места"; severity = 1; }
    else if (daysLeft != null && daysLeft < 14) { problem = `места на ${daysLeft} дн.`; severity = 1; }
    return {
      id: s.id, name: s.name, team: s.team.name, totalGb: s.diskTotalGb, freeGb: s.diskFreeGb,
      usedPct: s.diskTotalGb && s.diskFreeGb != null ? Math.round(((s.diskTotalGb - s.diskFreeGb) / s.diskTotalGb) * 100) : null,
      sites: Array.isArray(s.sites) ? (s.sites as unknown[]).length : 0, load1: s.load1, cores: s.cores,
      checkedAt: s.checkedAt?.toISOString() ?? null, daysLeft, level, problem, severity,
    };
  });
  rows.sort((a, b) => b.severity - a.severity || (a.freeGb ?? 1e9) - (b.freeGb ?? 1e9));
  return { at: new Date().toISOString(), rows, problems: rows.filter((r) => r.severity > 0).length, danger: rows.filter((r) => r.severity === 2).length };
}
