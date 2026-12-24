import { claimArticle, processArticle, requeueStaleArticles } from "@/lib/fashion/article";
import { log } from "./log";

/**
 * Очередь «Fashion генератора» (раздел Discovery): одна задача = одна статья (подбор фото, карточки зрения, план, ключи,
 * автор, порады и вставки — около 15 вызовов моделей, 4–6 минут). Работа сетевая — до FASHION_WORKER_CONCURRENCY статей
 * одновременно; статьи одной темы идут по очереди (см. claimArticle). При остановке воркера статья возвращается в очередь
 * после текущего шага и продолжается со следующего.
 */
const CONCURRENCY = Number(process.env.FASHION_WORKER_CONCURRENCY || 3);
const IDLE_MS = 4_000;

const inflight = new Set<Promise<void>>();

export function fashionInflight(): Set<Promise<void>> {
  return inflight;
}

export async function fashionLoop(workerId: string, shouldStop: () => boolean): Promise<void> {
  while (!shouldStop()) {
    if (inflight.size >= CONCURRENCY) {
      await Promise.race(inflight);
      continue;
    }
    let item = null;
    try {
      item = await claimArticle(workerId);
    } catch (e) {
      log.warn("fashion: claim failed", e);
      await sleep(5_000);
      continue;
    }
    if (!item) {
      await sleep(IDLE_MS);
      continue;
    }
    const id = item.id;
    const p = processArticle(item, shouldStop)
      .catch((e) => log.error(`fashion: article ${id} crashed`, e))
      .finally(() => inflight.delete(p));
    inflight.add(p);
  }
}

export async function fashionRequeueStale(hostPrefix?: string): Promise<void> {
  const n = await requeueStaleArticles(hostPrefix);
  if (n) log.info(`fashion: requeued ${n} stale article(s)`);
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
