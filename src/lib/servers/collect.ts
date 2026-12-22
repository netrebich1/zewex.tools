/**
 * Сбор замеров с серверов хостинга: быстрый (диск, память, нагрузка) и полный (ещё сайты и их размер).
 * Быстрый — раз в 10 минут, полный — раз в 6 часов (обход всех файлов сайта нагружает диск сервера).
 */
import { prisma } from "@/lib/db";
import { sshError, sshStat } from "./ssh";

export type ServerSite = { domain: string; gb: number; new3dGb: number };
type Parsed = { totalGb: number; freeGb: number; ramGb: number; cores: number; load1: number; sites: ServerSite[]; complete: boolean };

const GB = 1024 ** 3;
const r1 = (v: number) => Math.round(v * 10) / 10;
const r2 = (v: number) => Math.round(v * 100) / 100;
const FAST_MS = 10 * 60_000;
const FULL_MS = 6 * 60 * 60_000;

export function parseStat(out: string): Parsed | null {
  const p: Parsed = { totalGb: 0, freeGb: 0, ramGb: 0, cores: 0, load1: 0, sites: [], complete: false };
  for (const line of out.split("\n")) {
    const [k, a, b, c] = line.trim().split(/\s+/);
    if (k === "disk") { p.totalGb = r1(Number(a) / GB); p.freeGb = r1(Number(b) / GB); }
    else if (k === "mem") p.ramGb = r1(Number(a) / 1024 / 1024);
    else if (k === "cores") p.cores = Number(a) || 0;
    else if (k === "load") p.load1 = Number(a) || 0;
    else if (k === "site" && a && /^[a-z0-9.-]+\.[a-z]{2,}$/i.test(a)) p.sites.push({ domain: a.toLowerCase().replace(/^www\./, ""), gb: r1(Number(b) / 1024 / 1024), new3dGb: r2(Number(c) / 1024 / 1024) });
    else if (k === "end") p.complete = true;
  }
  return p.complete && p.totalGb > 0 ? p : null;
}

/** Один замер сервера. Ошибка пишется в `lastError`, прежние цифры остаются. */
export async function collectServer(id: string, mode: "fast" | "full"): Promise<{ ok: boolean; error?: string }> {
  const s = await prisma.server.findUnique({ where: { id } });
  if (!s) return { ok: false, error: "Сервер не найден" };
  const now = new Date();
  let error = "";
  try {
    const r = await sshStat({ host: s.host, port: s.port, hostKey: s.hostKey }, mode);
    const p = r.code === 0 ? parseStat(r.out) : null;
    if (p) {
      // Один сайт может лежать в двух папках (старая и новая) — берём большую.
      const sites = new Map<string, ServerSite>();
      for (const x of p.sites) { const o = sites.get(x.domain); if (!o || x.gb > o.gb) sites.set(x.domain, x); }
      await prisma.server.update({
        where: { id },
        data: {
          checkedAt: now, lastError: null, connectedAt: s.connectedAt ?? now, hostKey: s.hostKey ?? r.hostKey,
          diskTotalGb: p.totalGb, diskFreeGb: p.freeGb, ramGb: p.ramGb, cores: p.cores, load1: p.load1,
          ...(mode === "full" ? { fullAt: now, sites: [...sites.values()].sort((a, b) => b.gb - a.gb) } : {}),
        },
      });
      const day = now.toISOString().slice(0, 10);
      const usedGb = r1(p.totalGb - p.freeGb);
      await prisma.serverSample.upsert({ where: { serverId_day: { serverId: id, day } }, update: { usedGb }, create: { serverId: id, day, usedGb } });
      await prisma.serverOutage.updateMany({ where: { serverId: id, endedAt: null }, data: { endedAt: now } });
      return { ok: true };
    }
    error = r.code === 0 ? "Сервер ответил не так, как ожидалось: переустановите ключ портала (кнопка «Подключить заново»)" : sshError(r);
  } catch (e) {
    error = e instanceof Error ? e.message : String(e);
  }
  // Журнал недоступности: одна открытая запись на весь сбой (только для уже подключённых серверов).
  if (s.connectedAt && !(await prisma.serverOutage.findFirst({ where: { serverId: id, endedAt: null }, select: { id: true } }))) {
    await prisma.serverOutage.create({ data: { serverId: id, startedAt: now, error: error.slice(0, 500) } });
  }
  // При сбое полного замера не повторяем его каждый проход: следующая попытка через час.
  await prisma.server.update({ where: { id }, data: { checkedAt: now, lastError: error.slice(0, 500), ...(mode === "full" ? { fullAt: new Date(now.getTime() - FULL_MS + 60 * 60_000) } : {}) } });
  return { ok: false, error };
}

let busy = false;
/** Проход воркера (раз в 2 минуты): серверы по одному, сначала быстрые замеры, затем один полный. */
export async function serversTick(): Promise<void> {
  if (busy) return;
  busy = true;
  try {
    const now = Date.now();
    const list = await prisma.server.findMany({ where: { connectedAt: { not: null } }, select: { id: true, checkedAt: true, fullAt: true }, orderBy: { checkedAt: "asc" } });
    for (const s of list) if (!s.checkedAt || now - s.checkedAt.getTime() > FAST_MS) await collectServer(s.id, "fast");
    const full = list.filter((s) => !s.fullAt || now - s.fullAt.getTime() > FULL_MS).sort((a, b) => (a.fullAt?.getTime() ?? 0) - (b.fullAt?.getTime() ?? 0))[0];
    if (full) await collectServer(full.id, "full");
    // История по дням — 400 дней.
    const old = new Date(now - 400 * 86400_000).toISOString().slice(0, 10);
    await prisma.serverSample.deleteMany({ where: { day: { lt: old } } });
  } finally {
    busy = false;
  }
}
