/** Fashion генератор: чтение банка тем для страницы /discovery/fashion (фильтры из адресной строки). */
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import type { CurrentUser } from "@/lib/auth";
import { ALL_TEAMS } from "./bank";
import { VERTICALS, isVertical, type Vertical } from "./vertical";

export const BASE_PATH = "/discovery/fashion";
/** Банк тем: какие темы есть и сколько раз каждую можно написать. */
export const BANK_PATH = `${BASE_PATH}/bank`;
export const teamPath = (teamId?: string) => `${BASE_PATH}${teamId ? `?team=${encodeURIComponent(teamId)}` : ""}`;
export const sitePath = (teamId: string, siteId: string) => `${BASE_PATH}/sites/${siteId}?team=${encodeURIComponent(teamId)}`;
export const runPath = (id: string) => `${BASE_PATH}/runs/${id}`;
export const newRunPath = (p: { team: string; site?: string; v?: string; pick?: string; src?: string; lang?: string }) => `${BASE_PATH}/runs/new?${new URLSearchParams(Object.entries(p).filter(([, v]) => v) as [string, string][]).toString()}`;
/** Все статьи команды; site = "none" — только статьи без сайта (написаны до прогонов). */
export const articlesPath = (teamId?: string, site?: string) => `${BASE_PATH}/articles${teamId ? `?team=${encodeURIComponent(teamId)}${site ? `&site=${encodeURIComponent(site)}` : ""}` : ""}`;
export const articlePath = (id: string) => `${BASE_PATH}/articles/${id}`;
/** Больше строк в таблицу не отдаём: остальное находится поиском и порогом. */
export const MAX_ROWS = 1000;

export const SORTS = {
  capacity: "по числу статей",
  strict: "по строгим фото",
  photos: "по всем фото",
  big: "по крупным фото",
  articles: "по статьям-донорам",
  core: "по названию",
} as const;
export type Sort = keyof typeof SORTS;
export const MIN_OPTIONS = [0, 20, 40, 100, 200] as const;

export type FashionFilter = { teamId: string; vertical: Vertical; q: string; sort: Sort; min: number };
export type TeamOption = { id: string; name: string };

/** Чей банк можно смотреть: админ — все команды вместе и каждую отдельно, сотрудник — свои команды. */
export async function teamOptions(me: CurrentUser): Promise<TeamOption[]> {
  const withData = new Set((await prisma.fashionSummary.findMany({ distinct: ["teamId"], select: { teamId: true } })).map((r) => r.teamId));
  const teams = await prisma.team.findMany({ where: me.role === "ADMIN" ? {} : { id: { in: me.teamIds } }, select: { id: true, name: true }, orderBy: { name: "asc" } });
  const list = teams.filter((t) => withData.has(t.id) || me.role !== "ADMIN");
  return me.role === "ADMIN" ? [{ id: ALL_TEAMS, name: "Все команды" }, ...list] : list;
}

/**
 * Команды для страниц «Сайты и прогоны» (слово владельца 25.12.2026): только те, у кого есть сайт с отметкой инструмента
 * «Fashion генератор». `teams` — доступные пользователю в текущем режиме, `owners` — названия всех таких команд (для подсказки,
 * когда в текущем режиме доступных нет: например, в шапке выбрана команда без сайтов генератора).
 */
export async function siteTeams(me: CurrentUser): Promise<{ teams: TeamOption[]; owners: string[] }> {
  const sites = await prisma.siteAccess.findMany({ where: { projects: { not: Prisma.DbNull } }, select: { teamId: true, projects: true, teams: { select: { teamId: true } } } });
  const ids = new Set<string>();
  for (const s of sites) {
    if (!Array.isArray(s.projects) || !s.projects.includes("fashion")) continue;
    if (s.teamId) ids.add(s.teamId);
    for (const t of s.teams) ids.add(t.teamId);
  }
  const all = await prisma.team.findMany({ where: { id: { in: [...ids] } }, select: { id: true, name: true }, orderBy: { name: "asc" } });
  return { teams: all.filter((t) => me.role === "ADMIN" || me.teamIds.includes(t.id)), owners: all.map((t) => t.name) };
}

export function parseFilter(get: (k: string) => string | undefined, teams: TeamOption[]): FashionFilter {
  const team = get("team");
  const v = get("v");
  const sort = get("sort");
  const min = Number(get("min") ?? 20);
  return {
    teamId: teams.find((t) => t.id === team)?.id ?? teams[0]?.id ?? "",
    vertical: isVertical(v) ? v : VERTICALS[0],
    q: (get("q") ?? "").trim().toLowerCase().slice(0, 100),
    sort: sort && sort in SORTS ? (sort as Sort) : "capacity",
    min: (MIN_OPTIONS as readonly number[]).includes(min) ? min : 20,
  };
}

const ORDER: Record<Sort, Prisma.FashionTopicOrderByWithRelationInput[]> = {
  capacity: [{ capacity: "desc" }, { photosStrict: "desc" }, { core: "asc" }],
  strict: [{ photosStrict: "desc" }, { core: "asc" }],
  photos: [{ photosAll: "desc" }, { core: "asc" }],
  big: [{ photosBig: "desc" }, { core: "asc" }],
  articles: [{ articles: "desc" }, { core: "asc" }],
  core: [{ core: "asc" }],
};

export async function loadBank(filter: FashionFilter) {
  const where: Prisma.FashionTopicWhereInput = {
    teamId: filter.teamId,
    vertical: filter.vertical,
    ...(filter.min > 0 ? { photosStrict: { gte: filter.min } } : {}),
    ...(filter.q ? { core: { contains: filter.q } } : {}),
  };
  const [state, summary, rows, total, sum] = await Promise.all([
    prisma.fashionState.findUnique({ where: { id: "main" } }),
    prisma.fashionSummary.findMany({ where: { teamId: filter.teamId } }),
    prisma.fashionTopic.findMany({ where, orderBy: ORDER[filter.sort], take: MAX_ROWS }),
    prisma.fashionTopic.count({ where }),
    prisma.fashionTopic.aggregate({ where, _sum: { capacity: true, written: true } }),
  ]);
  return { state, summary: VERTICALS.map((v) => ({ vertical: v, row: summary.find((s) => s.vertical === v) ?? null })), rows, total, sumCapacity: sum._sum.capacity ?? 0, sumWritten: sum._sum.written ?? 0 };
}
