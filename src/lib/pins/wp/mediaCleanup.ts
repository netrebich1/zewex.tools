/**
 * Автоуборка картинок пинов с сайтов (правило владельца 17.12.2026, автомат с 28.12.2026).
 * Картинка пина нужна сайту, только пока Pinterest её не забрал: через KEEP_DAYS дней после выхода пина
 * файл удаляется из медиатеки WordPress. Данные пина в базе остаются, ставится отметка `wpMediaGoneAt`.
 *
 * НЕ трогаем: будущие пины и пины последних KEEP_DAYS дней, незалитые, отклонённые и снятые,
 * пины с ручной отметкой «залито» (без подтверждения агента), файл, общий с хранимым пином,
 * файл с другим именем на сайте и файл, прикреплённый к записи.
 * Выключатель: PINS_WP_CLEANUP=off в .env.
 */
import { appendFileSync, mkdirSync } from "fs";
import { prisma } from "@/lib/db";
import { decryptSecret } from "@/lib/crypto";
import { deleteMedia, mediaInfo, type WpCreds } from "@/lib/pins/wp/client";
import { mergeRecipe } from "@/lib/pins/types";
import { TZ, dayKey } from "@/lib/pins/runs/stats";
import { addDays, startOfDay } from "@/lib/pins/schedule/math";

export const MEDIA_KEEP_DAYS = 7;
/** Сайты, которые уборка не трогает никогда. */
const NEVER = new Set(["mavinton.com"]);
const LOGDIR = process.env.PINS_WPDEL_LOG_DIR || "/var/www/zewex_tools_usr/data/wpdel-logs";
const PER_SITE = 3000; // пинов одного сайта за ночь (обычный день — 100–300, запас на пропущенные ночи)
const NIGHT_HOUR = 1; // час ночи по времени расписания пинов (TZ)
const SITE_PARALLEL = 2; // запросов к одному сайту одновременно
const SITES_PARALLEL = 4; // сайтов одновременно
const ERR_STOP = 12; // столько ошибок подряд — сайт откладывается до следующего прохода
const KEEP_SAMPLE = 12;

let running = false;
let lastNight = "";
/** Хранимые пины перестали открываться после удаления — уборка стоит до перезапуска воркера и разбора. */
let halted = "";

export type MediaCleanupResult = { sites: number; deleted: number; missing: number; skipped: number; errors: number; halted: string };

const baseName = (u: string) => { try { return decodeURIComponent(new URL(u).pathname.split("/").pop() || "").toLowerCase(); } catch { return ""; } };

async function httpStatus(url: string): Promise<number> {
  for (let a = 0; a < 2; a++) {
    try {
      const r = await fetch(url + (url.includes("?") ? "&" : "?") + "zc=" + Date.now(), { headers: { Range: "bytes=0-0", "Cache-Control": "no-cache" }, signal: AbortSignal.timeout(25_000) });
      return r.status;
    } catch { /* повтор */ }
  }
  return 0;
}

async function pool<T>(items: T[], n: number, fn: (x: T) => Promise<void>) {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (i < items.length) await fn(items[i++]); }));
}

/** Пины, отданные агенту в принятых Pinterest файлах, и задания без списка пинов (старый агент). */
async function agentProof(siteId: string) {
  const tasks = await prisma.uplTask.findMany({ where: { phase: "upload", status: "DONE", pinSiteId: siteId }, select: { pinIds: true, finishedAt: true, result: true } });
  const ids = new Set<string>();
  const loose: number[] = [];
  for (const t of tasks) {
    if ((t.result as { accepted?: boolean } | null)?.accepted !== true) continue;
    const arr = Array.isArray(t.pinIds) ? (t.pinIds as unknown[]).filter((x): x is string => typeof x === "string") : [];
    if (arr.length) for (const x of arr) ids.add(x);
    else if (t.finishedAt) loose.push(t.finishedAt.getTime());
  }
  return (r: { id: string; uploadedAt: Date | null }) => ids.has(r.id) || (!!r.uploadedAt && loose.some((t) => Math.abs(t - r.uploadedAt!.getTime()) < 10 * 60_000));
}

type SiteStat = { deleted: number; missing: number; skipped: number; errors: number; alert: boolean };

async function cleanSite(site: { id: string; name: string; wpConnectionId: string | null }, cutoff: Date, now: Date): Promise<SiteStat> {
  const stat: SiteStat = { deleted: 0, missing: 0, skipped: 0, errors: 0, alert: false };
  const rows = await prisma.pinRunItem.findMany({
    where: {
      siteId: site.id, status: "READY", moderation: "APPROVED", wpMediaGoneAt: null,
      wpMediaId: { not: null }, wpMediaUrl: { not: "" },
      uploadedAt: { not: null, lt: cutoff },
      OR: [{ scheduledAt: { lt: cutoff } }, { scheduledAt: null }],
    },
    select: { id: true, runId: true, wpMediaId: true, wpMediaUrl: true, scheduledAt: true, uploadedAt: true },
    orderBy: [{ scheduledAt: "asc" }, { id: "asc" }],
  });
  if (!rows.length) return stat;
  const byAgent = await agentProof(site.id);
  let cand = rows.filter(byAgent).slice(0, PER_SITE);
  // Правило проверяется второй раз, уже по строкам в памяти.
  cand = cand.filter((r) => r.uploadedAt && r.uploadedAt < cutoff && (!r.scheduledAt || r.scheduledAt < cutoff) && r.wpMediaId && r.wpMediaUrl);
  if (!cand.length) return stat;
  // Тот же файл сайта не должен принадлежать пину, который мы храним.
  const candIds = new Set(cand.map((r) => r.id));
  const others = await prisma.pinRunItem.findMany({
    where: { siteId: site.id, OR: [{ wpMediaId: { in: cand.map((r) => r.wpMediaId as string) } }, { wpMediaUrl: { in: cand.map((r) => r.wpMediaUrl) } }] },
    select: { id: true, wpMediaId: true, wpMediaUrl: true, wpMediaGoneAt: true, uploadedAt: true, scheduledAt: true },
  });
  const sharedIds = new Set<string>(), sharedUrls = new Set<string>();
  for (const x of others) {
    if (candIds.has(x.id) || x.wpMediaGoneAt) continue;
    if (x.wpMediaId) sharedIds.add(x.wpMediaId);
    sharedUrls.add(x.wpMediaUrl);
  }
  cand = cand.filter((r) => !sharedIds.has(r.wpMediaId as string) && !sharedUrls.has(r.wpMediaUrl));
  if (!cand.length) return stat;

  // Контроль: выборка пинов, которые должны остаться, — до и после.
  const keep = await prisma.pinRunItem.findMany({ where: { siteId: site.id, wpMediaUrl: { not: "" }, wpMediaGoneAt: null, scheduledAt: { gte: cutoff } }, select: { wpMediaUrl: true }, orderBy: { scheduledAt: "asc" }, take: 2000 });
  const step = Math.max(1, Math.floor(keep.length / KEEP_SAMPLE));
  const sample = keep.filter((_, i) => i % step === 0).slice(0, KEEP_SAMPLE);
  const failing = async () => { let bad = 0; await pool(sample, 4, async (k) => { const st = await httpStatus(k.wpMediaUrl); if (st !== 200 && st !== 206) bad++; }); return bad; };
  const failBefore = await failing();

  const runs = new Map((await prisma.pinRun.findMany({ where: { id: { in: [...new Set(cand.map((r) => r.runId))] } }, select: { id: true, settings: true } })).map((x) => [x.id, x.settings]));
  const connOf = (r: (typeof cand)[number]) => { try { return mergeRecipe(runs.get(r.runId)).publishing.wpConnectionId || site.wpConnectionId || ""; } catch { return site.wpConnectionId || ""; } };
  const byConn = new Map<string, typeof cand>();
  for (const r of cand) { const c = connOf(r); byConn.set(c, [...(byConn.get(c) || []), r]); }
  let logFile = "";
  try { mkdirSync(LOGDIR, { recursive: true }); logFile = `${LOGDIR}/auto-${site.name.replace(/[^a-z0-9.-]/gi, "_")}-${dayKey(now, TZ)}.tsv`; } catch { /* без журнала */ }
  let streak = 0;
  for (const [connId, todo] of byConn) {
    const conn = connId ? await prisma.siteAccess.findUnique({ where: { id: connId } }) : null;
    if (!conn) { stat.skipped += todo.length; continue; }
    const creds: WpCreds = { baseUrl: conn.mediaBaseUrl || conn.baseUrl, username: conn.mediaUsername || conn.username, appPassword: decryptSecret(conn.mediaAppPasswordEnc || conn.appPasswordEnc) };
    await pool(todo, SITE_PARALLEL, async (r) => {
      if (streak >= ERR_STOP) return;
      let res = "";
      try {
        // Перед удалением сайт сам говорит, что это за файл: имя должно совпасть, и он не должен быть прикреплён к записи.
        const m = await mediaInfo(creds, r.wpMediaId as string, { timeoutMs: 40_000, maxRetries: 1 });
        let gone = false;
        if (!m) { stat.missing++; res = "missing"; gone = true; }
        else if (!baseName(m.sourceUrl) || baseName(m.sourceUrl) !== baseName(r.wpMediaUrl)) { stat.skipped++; res = "skip name " + m.sourceUrl; }
        else if (m.post) { stat.skipped++; res = "skip attached to post " + m.post; }
        else {
          const d = await deleteMedia(creds, r.wpMediaId as string, { timeoutMs: 60_000, maxRetries: 1 });
          if (d === "deleted") stat.deleted++; else stat.missing++;
          res = d; gone = true;
        }
        if (gone) await prisma.pinRunItem.update({ where: { id: r.id }, data: { wpMediaGoneAt: new Date() } });
        streak = 0;
      } catch (e) {
        stat.errors++; streak++;
        res = "ERR " + String(e).replace(/\s+/g, " ").slice(0, 160);
        await new Promise((ok) => setTimeout(ok, 4000));
      }
      if (logFile) try { appendFileSync(logFile, [new Date().toISOString(), r.id, r.wpMediaId, r.wpMediaUrl, r.scheduledAt?.toISOString() || "", r.uploadedAt?.toISOString() || "", res].join("\t") + "\n"); } catch { /* без журнала */ }
    });
  }
  if (stat.deleted && sample.length && (await failing()) > failBefore) stat.alert = true;
  return stat;
}

/**
 * Раз в сутки, в час ночи (решение владельца 28.12.2026: чаще незачем). Вызывается из крона каждые 10 минут
 * и запускает проход один раз за ночь; пропущенную ночь доберёт следующая.
 */
export async function mediaCleanupNightly(now = new Date()): Promise<MediaCleanupResult | null> {
  const hour = Number(new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", hourCycle: "h23" }).format(now));
  const day = dayKey(now, TZ);
  if (hour !== NIGHT_HOUR || lastNight === day || running) return null;
  lastNight = day;
  return mediaCleanupTick(now);
}

/**
 * Один проход по всем сайтам: у каждого до PER_SITE картинок. Повторный запуск ничего не ломает:
 * удалённые отмечены в базе и второй раз не берутся.
 */
export async function mediaCleanupTick(now = new Date()): Promise<MediaCleanupResult> {
  const total: MediaCleanupResult = { sites: 0, deleted: 0, missing: 0, skipped: 0, errors: 0, halted };
  if (process.env.PINS_WP_CLEANUP === "off" || halted || running) return total;
  running = true;
  try {
    // Граница: начало дня (расписание пинов) KEEP_DAYS дней назад. Этот день и новее — храним.
    const cutoff = startOfDay(addDays(dayKey(now, TZ), -MEDIA_KEEP_DAYS), TZ);
    const sites = (await prisma.pinSite.findMany({ select: { id: true, name: true, wpConnectionId: true }, orderBy: { name: "asc" } })).filter((s) => !NEVER.has(s.name));
    await pool(sites, SITES_PARALLEL, async (s) => {
      if (halted) return;
      try {
        const r = await cleanSite(s, cutoff, now);
        if (r.deleted || r.missing || r.errors) total.sites++;
        total.deleted += r.deleted; total.missing += r.missing; total.skipped += r.skipped; total.errors += r.errors;
        if (r.alert) halted = `${s.name}: после удаления перестали открываться хранимые пины`;
      } catch { total.errors++; }
    });
    total.halted = halted;
    return total;
  } finally { running = false; }
}
