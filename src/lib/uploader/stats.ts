/**
 * Визиты агента только за аналитикой Pinterest (фаза `stats`): для сайтов с сопоставленным профилем, по которым статистика
 * не снималась дольше 20 часов. С 09.12.2026 агент с расписанием заливки ходит за аналитикой только ночью (см. statsRunsTick). Сайты, которые заливаются в этот день, отдают аналитику в том же визите — заливки или проверки
 * (AgentTask.stats), отдельный визит им не нужен. Когда: сразу после закрытия запуска заливки (с 26.11), ночь 03:00–07:00
 * по Киеву (если ПК с агентом включён) и «догоняющее» после 15:00.
 * В одном окне — один запуск на агента, даже если часть визитов упала. Сохранение — `savePinStats` (src/lib/projects/stats.ts).
 */
import { prisma } from "@/lib/db";
import { agentTeamId } from "./teams";
import { parseSchedule } from "./types";

export const STATS_AGENT_VERSION = "0.1.8";
/** Аналитику в визите заливки снимаем, если её не снимали дольше этого. */
export const STATS_WITH_UPLOAD_MS = 12 * 3600_000;
const STALE_MS = 20 * 3600_000;

export function versionGte(v: string | null | undefined, min: string): boolean {
  const a = (v ?? "").split(".").map((x) => parseInt(x, 10) || 0), b = min.split(".").map((x) => parseInt(x, 10) || 0);
  for (let i = 0; i < 3; i++) { if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) > (b[i] ?? 0); }
  return true;
}

/** Тик воркера (из uploaderTick, раз в минуту): создать запуски «только аналитика» для агентов на связи. */
export async function statsRunsTick(now = new Date()): Promise<number> {
  const k = now.toLocaleString("sv-SE", { timeZone: "Europe/Kyiv" });
  const hour = Number(k.slice(11, 13)), minute = Number(k.slice(14, 16));
  const night = hour >= 3 && hour < 7;
  // Начало окна — ровно HH:00:00 (без секунд текущего тика, иначе запуск, созданный в 03:00:10, не считался «уже был в этом окне»).
  const startOf = (from: number) => new Date(Math.floor(now.getTime() / 60_000) * 60_000 - ((hour - from) * 60 + minute) * 60_000);
  let created = 0;
  const agents = await prisma.uplAgent.findMany({ where: { revokedAt: null, status: { not: "offline" } } });
  for (const a of agents) {
    if (!versionGte(a.version, STATS_AGENT_VERSION)) continue;
    // 09.12.2026, владелец: днём профили Dolphin открываются поверх окон и мешают работать. Агент с ночным расписанием заливки
    // (ПК включён ночью) ходит за аналитикой только ночью: 03:00–07:00 по Киеву, без дневного «догона» и без обхода после заливки.
    // Агент без расписания (заливают руками днём, ночью ПК выключен) — как раньше: ещё после 15:00 и сразу после заливки.
    const nightOnly = parseSchedule(a.schedule).enabled;
    const from = night ? 3 : !nightOnly && hour >= 15 ? 15 : null;
    const windowSince = from == null ? null : startOf(from);
    // Сразу после заливки (запуск закрыт за последние 3 часа): агент в работе и ПК включён — обходим остальные сайты команды,
    // по которым сегодня не заливали (владелец 26.11: «заходим проверять заливку — тогда же собираем статистику, и по всем сайтам»).
    const afterUpload = nightOnly ? null : await prisma.uplRun.findFirst({ where: { agentId: a.id, source: { not: "stats" }, status: "DONE", finishedAt: { gte: new Date(now.getTime() - 3 * 3600_000) } }, orderBy: { finishedAt: "desc" }, select: { finishedAt: true } });
    const since = afterUpload?.finishedAt && (!windowSince || afterUpload.finishedAt > windowSince) ? afterUpload.finishedAt : windowSince;
    if (!since) continue;
    const blocked = await prisma.uplRun.count({ where: { agentId: a.id, OR: [{ status: { in: ["QUEUED", "RUNNING", "VERIFYING"] } }, { source: "stats", createdAt: { gte: since } }] } });
    if (blocked) continue;
    const teamId = await agentTeamId(a);
    if (!teamId) continue;
    // Сайты на профилях Dolphin команды агента — любой команды: у WexOra своего Dolphin нет, её сайты сидят на профилях Zewex
    // и заливаются агентом владельца (01.12.2026), значит и аналитику по ним снимает он.
    const profiles = await prisma.uplProfile.findMany({ where: { teamId }, select: { id: true } });
    if (!profiles.length) continue;
    const candidates = await prisma.uplAccount.findMany({
      where: { profileId: { in: profiles.map((p) => p.id) }, status: { notIn: ["needs_login", "off", "banned"] }, OR: [{ statsAt: null }, { statsAt: { lt: new Date(now.getTime() - STALE_MS) } }] },
      select: { pinSiteId: true, profileId: true },
    });
    const active = new Set((await prisma.pinSite.findMany({ where: { id: { in: candidates.map((x) => x.pinSiteId) }, isActive: true }, select: { id: true } })).map((s) => s.id));
    const accounts = candidates.filter((x) => active.has(x.pinSiteId));
    if (!accounts.length) continue;
    const open = new Set((await prisma.uplTask.findMany({ where: { pinSiteId: { in: accounts.map((x) => x.pinSiteId) }, status: { in: ["QUEUED", "LEASED"] } }, select: { pinSiteId: true } })).map((t) => t.pinSiteId));
    const todo = accounts.filter((x) => !open.has(x.pinSiteId));
    if (!todo.length) continue;
    const day = k.slice(0, 10);
    await prisma.uplRun.create({
      data: {
        agentId: a.id, userId: null, source: "stats", day, phase: "stats", parallel: 1, total: todo.length,
        tasks: { createMany: { data: todo.map((x, i) => ({ pinSiteId: x.pinSiteId, profileId: x.profileId!, day, phase: "stats", steps: [{ kind: "analytics" }], status: "QUEUED", order: i })) } },
      },
    });
    created++;
  }
  return created;
}
