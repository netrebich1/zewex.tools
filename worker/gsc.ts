import { prisma } from "@/lib/db";
import { claimScSite, purgeScCache, releaseScSite, syncScSite } from "@/lib/gsc/sync";
import { checkRecrawls, claimHttpSite, claimIndexSite, runHttpCheck, runIndexation, submitRecrawls } from "@/lib/gsc/indexation";
import { log } from "./log";

/**
 * Трафик сайтов → Search Console. Три очереди в одном цикле:
 *  - синхронизация цифр (ScDaily, топы, карты из GSC) — до GSC_SYNC_CONCURRENCY сайтов параллельно;
 *  - проверка индексации (URL Inspection, до ~1900 адресов на сайт в сутки) — до GSC_INDEX_CONCURRENCY сайтов;
 *  - проверка HTTP-ответов по кнопке — по одному сайту.
 * Переобход (Indexing API) и замер через 48 ч — таймерами в cron.ts.
 */
const SYNC_CONCURRENCY = Number(process.env.GSC_SYNC_CONCURRENCY || 3);
const INDEX_CONCURRENCY = Number(process.env.GSC_INDEX_CONCURRENCY || 2);
const IDLE_MS = 7_000;
const inflight = new Set<Promise<void>>();
let syncN = 0;
let indexN = 0;
let httpN = 0;

export function gscInflight(): Set<Promise<void>> {
  return inflight;
}

const track = (p: Promise<void>) => {
  const q = p.finally(() => inflight.delete(q));
  inflight.add(q);
};

export async function gscLoop(workerId: string, shouldStop: () => boolean): Promise<void> {
  while (!shouldStop()) {
    let started = false;
    try {
      if (syncN < SYNC_CONCURRENCY) {
        const s = await claimScSite(workerId);
        if (s) {
          started = true;
          syncN++;
          track((async () => {
            const t = Date.now();
            try {
              const r = await syncScSite(s);
              if (r.kind === "ok") log.info(`gsc: ${s.host} synced in ${Math.round((Date.now() - t) / 1000)}s (${r.requests} requests)`);
              else log.warn(`gsc: ${s.host} ${r.kind}: ${r.message}`);
            } catch (e) {
              log.error(`gsc: ${s.host} crashed`, e);
            } finally {
              syncN--;
              await releaseScSite(s.id);
            }
          })());
        }
      }
      if (indexN < INDEX_CONCURRENCY) {
        const s = await claimIndexSite();
        if (s) {
          started = true;
          indexN++;
          track((async () => {
            try {
              log.info(`gsc index: ${s.host} ${await runIndexation(s)}`);
            } catch (e) {
              log.warn(`gsc index: ${s.host} failed`, e);
            } finally {
              indexN--;
            }
          })());
        }
      }
      if (httpN < 1) {
        const s = await claimHttpSite();
        if (s) {
          started = true;
          httpN++;
          track((async () => {
            try {
              log.info(`gsc http: ${s.host} ${await runHttpCheck(s)}`);
            } catch (e) {
              log.warn(`gsc http: ${s.host} failed`, e);
              await prisma.scSite.update({ where: { id: s.id }, data: { httpLockedAt: null, httpRequestedAt: null, httpNote: `Ошибка проверки: ${e instanceof Error ? e.message : String(e)}` } }).catch(() => {});
            } finally {
              httpN--;
            }
          })());
        }
      }
    } catch (e) {
      log.warn("gsc: claim failed", e);
      await sleep(15_000);
      continue;
    }
    if (!started) await sleep(IDLE_MS);
  }
}

/** Аренды, оставшиеся от упавшего воркера (на старте — все этого хоста). */
export async function gscRequeueStale(all = false): Promise<void> {
  const stale = new Date(Date.now() - 20 * 60_000);
  const r = await prisma.scSite.updateMany({ where: { syncLockedAt: all ? { not: null } : { lt: stale } }, data: { syncLockedAt: null, syncLockedBy: null } });
  if (all) await prisma.scSite.updateMany({ where: { OR: [{ indexLockedAt: { not: null } }, { httpLockedAt: { not: null } }] }, data: { indexLockedAt: null, httpLockedAt: null } });
  if (r.count) log.info(`gsc: released ${r.count} stale lock(s)`);
}

export async function gscRecrawlTick(): Promise<void> {
  const sent = await submitRecrawls();
  if (sent) log.info(`gsc recrawl: submitted ${sent}`);
}
export async function gscRecrawlCheckTick(): Promise<void> {
  const n = await checkRecrawls();
  if (n) log.info(`gsc recrawl: checked ${n}`);
}
export async function gscPurge(): Promise<void> {
  const n = await purgeScCache();
  if (n) log.info(`gsc: purged ${n} cached answers`);
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
