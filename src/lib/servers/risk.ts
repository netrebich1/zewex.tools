/**
 * Место на сервере сайта: на каком сервере лежит сайт, сколько свободно, темп роста и предупреждение
 * перед запуском работ, которые заливают на сайт картинки (статьи, пины).
 */
import { prisma } from "@/lib/db";
import type { ServerSite } from "./collect";

export const hostOf = (url: string) => url.replace(/^https?:\/\//i, "").replace(/^www\./i, "").replace(/\/.*$/, "").toLowerCase();

/** Порог «красный»: меньше 5 ГБ или 3 % диска. «Жёлтый»: меньше 20 ГБ или 10 %. */
export type DiskLevel = "ok" | "warn" | "danger" | "unknown";
export function diskLevel(totalGb: number | null, freeGb: number | null): DiskLevel {
  if (totalGb == null || freeGb == null || totalGb <= 0) return "unknown";
  if (freeGb < 5 || freeGb / totalGb < 0.03) return "danger";
  if (freeGb < 20 || freeGb / totalGb < 0.1) return "warn";
  return "ok";
}

/** Рост занятого места, ГБ в сутки: по замерам за последние 7 дней (нужно хотя бы два дня). */
export function growthPerDay(samples: Array<{ day: string; usedGb: number }>): number | null {
  const s = [...samples].sort((a, b) => a.day.localeCompare(b.day)).slice(-8);
  if (s.length < 2) return null;
  const days = (Date.parse(s[s.length - 1].day) - Date.parse(s[0].day)) / 86400_000;
  if (days < 1) return null;
  return Math.round(((s[s.length - 1].usedGb - s[0].usedGb) / days) * 10) / 10;
}

export type SiteServer = { id: string; name: string; host: string; totalGb: number | null; freeGb: number | null; level: DiskLevel; checkedAt: Date | null; siteGb: number | null };

let mapCache: { at: number; value: Map<string, SiteServer> } | null = null;

/** Карта «домен сайта → сервер» по последним полным замерам (кэш 30 с: формы запуска спрашивают её для каждого сайта). */
export async function siteServerMap(): Promise<Map<string, SiteServer>> {
  if (mapCache && Date.now() - mapCache.at < 30_000) return mapCache.value;
  const servers = await prisma.server.findMany({ select: { id: true, name: true, host: true, diskTotalGb: true, diskFreeGb: true, checkedAt: true, sites: true } });
  const map = new Map<string, SiteServer>();
  for (const s of servers) {
    for (const x of (Array.isArray(s.sites) ? (s.sites as unknown as ServerSite[]) : [])) {
      map.set(x.domain, { id: s.id, name: s.name, host: s.host, totalGb: s.diskTotalGb, freeGb: s.diskFreeGb, level: diskLevel(s.diskTotalGb, s.diskFreeGb), checkedAt: s.checkedAt, siteGb: x.gb });
    }
  }
  mapCache = { at: Date.now(), value: map };
  return map;
}

/** Предупреждение о месте для сайта (по адресу) или null. Сбой чтения не должен мешать запуску — вызывающий ловит ошибку. */
export async function diskRisk(baseUrl: string | null | undefined): Promise<{ level: "warn" | "danger"; text: string } | null> {
  if (!baseUrl) return null;
  const s = (await siteServerMap()).get(hostOf(baseUrl));
  if (!s || s.freeGb == null || (s.level !== "warn" && s.level !== "danger")) return null;
  const samples = await prisma.serverSample.findMany({ where: { serverId: s.id }, orderBy: { day: "desc" }, take: 8, select: { day: true, usedGb: true } });
  const g = growthPerDay(samples);
  const left = g && g > 0.1 ? ` При нынешнем росте (${g} ГБ в сутки) места хватит примерно на ${Math.max(0, Math.floor(s.freeGb / g))} дн.` : "";
  const where = `На сервере «${s.name}» (${s.host}), где лежит ${hostOf(baseUrl)}, свободно ${s.freeGb} ГБ из ${s.totalGb}.`;
  return s.level === "danger"
    ? { level: "danger", text: `${where} Диск почти полон: новые картинки могут его переполнить, и тогда упадут все сайты этого сервера. Сначала освободите место (раздел «Серверы»).${left}` }
    : { level: "warn", text: `${where} Места мало: большая работа с картинками может заполнить диск.${left}` };
}
