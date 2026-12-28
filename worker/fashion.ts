import { fashionBatchWaiting } from "@/lib/fashion/ai";
import { claimArticle, processArticle, releaseStalePhotos, requeueStaleArticles } from "@/lib/fashion/article";
import { claimPublish, processPublish, requeueStalePublish, settleScheduled } from "@/lib/fashion/publish";
import { log } from "./log";

/**
 * Очередь «Fashion генератора» (раздел Discovery): одна задача = одна статья (подбор фото, карточки зрения, план, ключи,
 * автор, порады и вставки — около 15 вызовов моделей, 4–6 минут). Работа сетевая — до FASHION_WORKER_CONCURRENCY статей
 * одновременно (3: как у соседних сетевых очередей — «Соцсети» 4, пины 4; сервер 2 ядра, выше не поднимать без проверки нагрузки);
 * статьи одной темы идут по очереди, статьи прогона на паузе не берутся (см. claimArticle). При остановке воркера статья
 * возвращается в очередь после текущего шага и продолжается со следующего.
 * Вторая очередь — выгрузка готовых статей на сайт (кнопки «Выгрузить черновики» / «Опубликовать»): одна статья за раз
 * (FASHION_PUBLISH_CONCURRENCY), внутри — по две загрузки фото одновременно, как у «Статей» Pinterest.
 */
const CONCURRENCY = Number(process.env.FASHION_WORKER_CONCURRENCY || 3);
/**
 * Пакетный режим Claude (28.12.2026): статья, чей шаг ждёт ответ пакета (минуты, иногда дольше), работой не занята — вместо неё
 * очередь берёт следующую. Сверх обычного числа так может стоять не больше FASHION_BATCH_EXTRA статей (12), иначе при долгих
 * пакетах в памяти копились бы десятки начатых статей.
 */
const BATCH_EXTRA = Number(process.env.FASHION_BATCH_EXTRA || 12);
const PUBLISH_CONCURRENCY = Number(process.env.FASHION_PUBLISH_CONCURRENCY || 1);
const IDLE_MS = 4_000;

const inflight = new Set<Promise<void>>();
const writing = new Set<Promise<void>>();
const publishing = new Set<Promise<void>>();

export function fashionInflight(): Set<Promise<void>> {
  return inflight;
}

function track(p: Promise<void>, group: Set<Promise<void>>): void {
  inflight.add(p);
  group.add(p);
  void p.finally(() => { inflight.delete(p); group.delete(p); });
}

export async function fashionLoop(workerId: string, shouldStop: () => boolean): Promise<void> {
  const abort = new AbortController();
  while (!shouldStop()) {
    let took = false;
    try {
      if (writing.size - Math.min(fashionBatchWaiting(), BATCH_EXTRA) < CONCURRENCY) {
        const item = await claimArticle(workerId);
        if (item) {
          took = true;
          const id = item.id;
          track(processArticle(item, shouldStop).catch((e) => log.error(`fashion: article ${id} crashed`, e)), writing);
        }
      }
      if (publishing.size < PUBLISH_CONCURRENCY) {
        const item = await claimPublish(workerId);
        if (item) {
          took = true;
          const id = item.id;
          track(processPublish(item, abort.signal, (m) => log.info(`fashion: publish ${id}: ${m}`)).catch((e) => log.error(`fashion: publish ${id} crashed`, e)), publishing);
        }
      }
    } catch (e) {
      log.warn("fashion: claim failed", e);
      await sleep(5_000);
      continue;
    }
    if (!took) await sleep(IDLE_MS);
  }
  // Воркер останавливается (деплой): начатая выгрузка прерывается и вернётся в очередь — загруженные фото уже записаны, повтор их не грузит заново.
  abort.abort(new Error("worker stopping"));
}

export async function fashionRequeueStale(hostPrefix?: string): Promise<void> {
  const n = await requeueStaleArticles(hostPrefix);
  if (n) log.info(`fashion: requeued ${n} stale article(s)`);
  const p = await requeueStalePublish(hostPrefix);
  if (p) log.info(`fashion: requeued ${p} stale upload(s)`);
  // Отложенные записи, чьё время вышло: сверяем с сайтом, что они опубликованы (и публикуем сами, если расписание сайта проспало).
  const s = await settleScheduled((m) => log.info(`fashion: scheduled: ${m}`)).catch((e) => { log.warn("fashion: scheduled check failed", e); return 0; });
  if (s) log.info(`fashion: ${s} scheduled post(s) are out`);
  // Раз в час (проверка зовётся каждые три минуты): недописанные статьи старше суток отдают фото обратно в банк.
  if (Date.now() - lastRelease > 3_600_000) {
    lastRelease = Date.now();
    const r = await releaseStalePhotos();
    if (r.photos) log.info(`fashion: released ${r.photos} photo(s) of ${r.articles} unfinished article(s)`);
  }
}
let lastRelease = Date.now() - 3_300_000;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
