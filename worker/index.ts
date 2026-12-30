import { hostname } from "os";
import { setDefaultResultOrder } from "dns";
import { prisma } from "@/lib/db";
import { claimNextJob, requeueOrphans, requeueStale } from "./queue";
import { processJob } from "./runner";
import { startCron } from "./cron";
import { log } from "./log";
import { join } from "path";
import { installNodeCanvasHost } from "@/lib/pins/canvas/host.node";
import { storageRoot } from "@/lib/pins/storage";
import { domainsInflight, domainsLoop, domainsRequeueStale } from "./domains";
import { articlesInflight, articlesLoop, articlesStartup } from "./articles";
import { aiModerationInflight, aiModerationLoop } from "./articles/aiModeration";
import { deeplInflight, deeplLoop, deeplRequeueStale } from "./deepl";
import { analyticsInflight, analyticsLoop, analyticsRequeueStale } from "./analytics";
import { gscInflight, gscLoop, gscRequeueStale } from "./gsc";
import { blogInflight, blogLoop, blogStartup } from "./blog";
import { infoInflight, infoLoop, infoStartup } from "./info";
import { newsInflight, newsLoop, newsStartup } from "./news";
import { tasksPollLoop } from "./tasks";
import { healthPollLoop } from "./health";
import { socialInflight, socialLoop, socialRequeueStale } from "./social";
import { competitorsInflight, competitorsLoop, competitorsStartup } from "./competitors";
import { stylistInflight, stylistLoop, stylistSpiritLoop, stylistStartup } from "./stylist";
import { fashionInflight, fashionLoop, fashionRequeueStale } from "./fashion";
import sharp from "sharp";

/**
 * Воркер сервиса пинов: единственный процесс, который двигает прогоны.
 * Запуск: systemd unit zewex-worker (deploy/zewex-worker.service).
 */

setDefaultResultOrder("ipv4first");
// sharp явно: один поток libvips (как в images.ts); кэш операций выключен — входы Buffer, попаданий нет, только память.
sharp.concurrency(1);
sharp.cache(false);
// Забытый .catch у фонового промиса не должен ронять весь воркер (пины, домены, статьи): пишем в журнал и работаем дальше.
process.on("unhandledRejection", (e) => log.error("unhandled rejection", e));

/**
 * Помощник-рисовальщик (2026-12-18): PINS_WORKER_ROLE=canvas — отдельный процесс, который берёт только этап canvas.
 * Рисование идёт в главном потоке Node (~1 с процессора на пин), поэтому один процесс даёт не больше ~55–60 пинов в минуту,
 * сколько бы потоков ему ни дали; второй процесс занимает второе ядро. Остальные очереди (статьи, домены, новости, cron)
 * помощник не трогает. Имя помощника не подпадает под `<хост>-%`, поэтому перезапуск основного воркера его задачи не возвращает в очередь.
 */
const ROLE = process.env.PINS_WORKER_ROLE === "canvas" ? "canvas" : "";
const ROLE_PREFIX = `${hostname()}:${ROLE}${process.env.PINS_WORKER_SLOT || "1"}`;
const WORKER_ID = ROLE ? `${ROLE_PREFIX}-${process.pid}` : `${hostname()}-${process.pid}`;
/**
 * Места воркера пинов (2026-10-22): всего `CONCURRENCY` задач разом, из них тяжёлых этапов (картинки ИИ и Canvas —
 * длинные, держат место по часу) не больше `HEAVY_CAP`. Остальные места всегда свободны для лёгких этапов
 * (ключи и доски, фото, план, промты, тексты, WordPress, расписание), иначе новый прогон часами стоит «В очереди»
 * за чужими картинками. Canvas грузит процессор (на сервере 2 ядра), поэтому тяжёлых мест не больше, чем раньше.
 */
const CONCURRENCY = Number(process.env.PINS_WORKER_CONCURRENCY || 4);
const HEAVY_CAP = Math.max(1, Math.min(CONCURRENCY, Number(process.env.PINS_WORKER_HEAVY || 2)));
export const HEAVY_STAGES = ["images", "canvas"] as const;
const IDLE_MS = 2_000;

let shuttingDown = false;
const inflight = new Set<Promise<void>>();
/** Этап каждой выполняемой задачи — чтобы считать занятые тяжёлые места. */
const inflightStage = new Map<Promise<void>, string>();
const heavyInflight = () => [...inflightStage.values()].filter((s) => (HEAVY_STAGES as readonly string[]).includes(s)).length;

async function loop() {
  while (!shuttingDown) {
    if (inflight.size >= CONCURRENCY) {
      await Promise.race(inflight);
      continue;
    }
    let job = null;
    try {
      job = await claimNextJob(WORKER_ID, ROLE ? { onlyStages: [ROLE] } : { skipStages: heavyInflight() >= HEAVY_CAP ? HEAVY_STAGES : [] });
    } catch (e) {
      log.warn("claim failed", e);
      await sleep(5_000);
      continue;
    }
    if (!job) {
      await sleep(IDLE_MS);
      continue;
    }
    const p: Promise<void> = processJob(job, () => shuttingDown)
      .catch((e) => log.error(`processJob crashed for ${job!.id}`, e))
      .finally(() => { inflight.delete(p); inflightStage.delete(p); });
    inflight.add(p);
    inflightStage.set(p, job.stage);
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function main() {
  log.info(`worker ${WORKER_ID} starting (concurrency ${CONCURRENCY}, heavy ${HEAVY_CAP}: ${HEAVY_STAGES.join("/")}${ROLE ? `, role ${ROLE}` : ""})`);
  await prisma.$queryRaw`SELECT 1`;
  try {
    const f = installNodeCanvasHost(join(storageRoot(), "pins/fonts"));
    log.info(`canvas host ready: ${f.families} font families, ${f.files} files`);
  } catch (e) {
    log.warn("canvas host init failed (canvas stage will fail until fixed)", e);
  }
  if (ROLE) {
    // Помощник: только очередь пинов и только свой этап; свои брошенные задачи возвращает сам.
    await requeueOrphans(ROLE_PREFIX);
    const stop = async (sig: string) => {
      if (shuttingDown) return;
      shuttingDown = true;
      log.info(`${sig}: finishing ${inflight.size} job(s), up to 60s`);
      const t = setTimeout(() => { log.warn("forced exit"); process.exit(1); }, 60_000);
      await Promise.allSettled([...inflight]);
      clearTimeout(t);
      await prisma.$disconnect();
      process.exit(0);
    };
    process.on("SIGTERM", () => void stop("SIGTERM"));
    process.on("SIGINT", () => void stop("SIGINT"));
    await loop();
    return;
  }
  await requeueOrphans(hostname());
  await requeueStale();
  await domainsRequeueStale(hostname()).catch((e) => log.warn("domains requeue failed", e));
  await articlesStartup(hostname());
  await blogStartup(hostname());
  await infoStartup(hostname());
  await deeplRequeueStale(hostname()).catch((e) => log.warn("deepl requeue failed", e));
  await analyticsRequeueStale(hostname()).catch((e) => log.warn("analytics requeue failed", e));
  await gscRequeueStale(true).catch((e) => log.warn("gsc requeue failed", e));
  await newsStartup(hostname()).catch((e) => log.warn("news startup failed", e));
  await socialRequeueStale(hostname()).catch((e) => log.warn("social requeue failed", e));
  await competitorsStartup(hostname()).catch((e) => log.warn("competitors startup failed", e));
  await stylistStartup(hostname()).catch((e) => log.warn("stylist startup failed", e));
  await fashionRequeueStale(hostname()).catch((e) => log.warn("fashion requeue failed", e));
  const stopCron = startCron();
  const shutdown = async (sig: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    log.info(`${sig}: finishing ${inflight.size} job(s), ${domainsInflight().size} domain run(s) and ${articlesInflight().size} article(s), ${blogInflight().size} blog post(s), ${infoInflight().size} info post(s), ${aiModerationInflight().size} AI review(s), ${deeplInflight().size} DeepL article(s), ${analyticsInflight().size} GA sync(s), ${newsInflight().size} news run(s), up to 60s`);
    stopCron();
    const t = setTimeout(() => {
      log.warn("forced exit");
      process.exit(1);
    }, 60_000);
    await Promise.allSettled([...inflight, ...domainsInflight(), ...articlesInflight(), ...blogInflight(), ...infoInflight(), ...aiModerationInflight(), ...deeplInflight(), ...analyticsInflight(), ...gscInflight(), ...newsInflight(), ...socialInflight(), ...competitorsInflight(), ...stylistInflight(), ...fashionInflight()]);
    clearTimeout(t);
    await prisma.$disconnect();
    log.info("bye");
    process.exit(0);
  };
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
  process.on("SIGINT", () => void shutdown("SIGINT"));
  // Очереди подборов доменов и статей работают рядом с очередью пинов в том же процессе.
  await Promise.all([loop(), domainsLoop(WORKER_ID, () => shuttingDown), articlesLoop(WORKER_ID, () => shuttingDown), blogLoop(WORKER_ID, () => shuttingDown), infoLoop(WORKER_ID, () => shuttingDown), aiModerationLoop(WORKER_ID, () => shuttingDown), deeplLoop(WORKER_ID, () => shuttingDown), analyticsLoop(WORKER_ID, () => shuttingDown), gscLoop(WORKER_ID, () => shuttingDown), newsLoop(WORKER_ID, () => shuttingDown), socialLoop(WORKER_ID, () => shuttingDown), competitorsLoop(WORKER_ID, () => shuttingDown), stylistLoop(WORKER_ID, () => shuttingDown), fashionLoop(WORKER_ID, () => shuttingDown), stylistSpiritLoop(() => shuttingDown), tasksPollLoop(() => shuttingDown).catch((e) => log.error("tasks poll loop crashed", e)), healthPollLoop(() => shuttingDown).catch((e) => log.error("health poll loop crashed", e))]);
}

main().catch((e) => {
  log.error("fatal", e);
  process.exit(1);
});
