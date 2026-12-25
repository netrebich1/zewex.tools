import type { PinRunItem, Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { aiImage } from "@/lib/pins/ai/client";
import { AiError, classifyAiError } from "@/lib/pins/ai/errors";
import { BATCH_FINAL, eachBatchLine, getBatch, loadBatchState, logBatchUsage, resolveBatchKey, saveBatchState, submitImageBatch, type BatchInfo, type BatchKey } from "@/lib/pins/ai/batch";
import { toCleanJpeg, makeThumb } from "@/lib/pins/images";
import { itemImageRel, itemThumbRel, writeFileAtomic } from "@/lib/pins/storage";
import type { StageCtx, StageHandler, StageResult } from "./index";
import { chunk, failItem, loadRunCtx, notRetryYet, okPatch, runQueue, type ItemOutcome, type RunCtx } from "./_shared";

// Картинки ИИ большую часть времени ждут провайдера; 15 одновременно = общий лимит на один ключ (DEFAULT_LIMITS.IMAGE).
const CONCURRENCY = Number(process.env.PINS_IMAGE_CONCURRENCY || 15);
// Пакетный режим: картинок в одной пачке (файл результата ≈ 0,5 МБ на картинку), сколько раз пин уходит в пакет до
// обычной генерации, как часто спрашивать OpenAI о готовности.
const BATCH_SIZE = Number(process.env.PINS_IMAGE_BATCH_SIZE || 300);
const BATCH_ROUNDS = Number(process.env.PINS_IMAGE_BATCH_ROUNDS || 2);
/** Сколько раз перечитываем файл результата, если в нём меньше строк, чем готовых запросов в пакете. */
const BATCH_REREADS = 6;
const BATCH_POLL_MS = Number(process.env.PINS_IMAGE_BATCH_POLL_MIN || 10) * 60_000;

const SIZE = "1024x1536";
const QUALITY = "low";

const pendingWhere = (runId: string): Prisma.PinRunItemWhereInput => ({ runId, kind: "pin", engine: { in: ["OPENAI", "PINORA"] }, prompt: { not: "" }, imagePath: "", status: "PENDING", moderation: { not: "REJECTED" } });

async function saveImage(rc: RunCtx, itemId: string, bytes: Buffer): Promise<void> {
  const jpeg = await toCleanJpeg(bytes, { maxSide: 1536, quality: 92 });
  const rel = itemImageRel(rc.run.id, itemId);
  await writeFileAtomic(rel, jpeg.data);
  const thumbRel = itemThumbRel(rc.run.id, itemId);
  await writeFileAtomic(thumbRel, await makeThumb(jpeg.data));
  await prisma.pinRunItem.update({ where: { id: itemId }, data: { imagePath: rel, thumbPath: thumbRel, imageW: jpeg.width, imageH: jpeg.height, status: "READY", ...okPatch } });
}

/** Обычная генерация: по одному запросу на пин, ответ сразу. */
async function imagesSync(ctx: StageCtx, rc: RunCtx, items: PinRunItem[]): Promise<StageResult> {
  const acc: ItemOutcome = { retry: 0 };
  let done = 0;
  await runQueue(items, CONCURRENCY, async (it) => {
    if (ctx.signal.aborted || acc.fatal) return;
    try {
      const img = await aiImage(rc.ai, { prompt: it.prompt, size: SIZE, quality: QUALITY });
      await saveImage(rc, it.id, img.bytes);
    } catch (e) {
      await failItem(it, "images", e, acc);
    }
    done++;
    await ctx.tick({ done, total: items.length, label: `Картинки ${done}/${items.length}` });
  }, ctx.signal);

  if (acc.fatal) return { fatal: acc.fatal };
  return { retryLater: acc.retry, summary: `картинки: ${done}, отложено ${acc.retry}` };
}

/** Отказ по одному пину из пакета: постоянный (правила контента, плохой запрос) — пин в ERROR; остальное — в следующую пачку. */
async function batchItemError(id: string, status: number, message: string, onFatal: (m: string) => void): Promise<void> {
  const cls = classifyAiError(status, message);
  if (cls.kind === "fatal_run") { onFatal(cls.message); return; }
  if (cls.kind === "permanent") {
    await prisma.pinRunItem.updateMany({ where: { id, status: "PENDING", imagePath: "" }, data: { status: "ERROR", error: cls.message.slice(0, 2000), errorStage: "images", errorKind: cls.code } });
  }
}

/** Пакет отклонён, потому что очередь пакетов у OpenAI заполнена (token_limit_exceeded). */
const isQueueFull = (info: BatchInfo): boolean =>
  (info.errors?.data ?? []).some((e) => e.code === "token_limit_exceeded" || /reserve batch capacity/i.test(e.message ?? ""));

/**
 * Пакетная генерация (Recipe.sets.aiBatch): пины уходят пачками в OpenAI Batch API, этап засыпает и раз в BATCH_POLL_MS
 * спрашивает готовность; место тяжёлого этапа в воркере при этом свободно. Пин, не получивший картинку за BATCH_ROUNDS
 * пакетов (отказ, просрочка 24 часа), доделывается обычным способом.
 */
async function imagesBatch(ctx: StageCtx, rc: RunCtx, key: BatchKey): Promise<StageResult> {
  const runId = rc.run.id;
  const st = await loadBatchState(runId);
  let fatal: string | undefined;
  const setFatal = (m: string) => { fatal ??= m; };

  // 1. Готовые пакеты: разобрать результат.
  for (const b of st.batches.filter((x) => !x.closed)) {
    const info = await getBatch(key, b.id);
    b.status = info.status;
    if (!BATCH_FINAL.includes(info.status)) continue;
    let ok = 0, failed = 0, cost = 0, seen = 0;
    if (info.output_file_id) {
      seen = await eachBatchLine(key, runId, info.output_file_id, async (line) => {
        const id = line.custom_id ?? "";
        if (!id || st.sent[id] !== b.id) return;
        const body = line.response?.body;
        const b64 = body?.data?.[0]?.b64_json;
        if (line.response?.status_code === 200 && b64) {
          const have = await prisma.pinRunItem.findUnique({ where: { id }, select: { imagePath: true, status: true } });
          // Расход пишем только вместе с картинкой: разбор, прерванный перезапуском воркера, при повторе не задваивает журнал.
          if (have && !have.imagePath && have.status === "PENDING") {
            await saveImage(rc, id, Buffer.from(b64, "base64"));
            cost += (await logBatchUsage(key, rc.ai, body?.usage)) ?? 0;
          }
          ok++;
        } else {
          await batchItemError(id, line.response?.status_code ?? 0, body?.error?.message ?? line.error?.message ?? "пустой ответ", setFatal);
          failed++;
        }
        delete st.sent[id];
        if ((ok + failed) % 20 === 0) await ctx.tick({ label: `Картинки: разбор пакета, ${ok + failed}/${b.n}` });
      });
    }
    if (info.error_file_id) {
      await eachBatchLine(key, runId, info.error_file_id, async (line) => {
        const id = line.custom_id ?? "";
        if (!id || st.sent[id] !== b.id) return;
        const code = line.error?.code ?? line.response?.body?.error?.code ?? "";
        const msg = line.response?.body?.error?.message ?? line.error?.message ?? (code || "ошибка пакета");
        // Просроченные за 24 часа — не ошибка пина: уйдут следующей пачкой.
        if (code !== "batch_expired") { await batchItemError(id, line.response?.status_code ?? 0, msg, setFatal); failed++; }
        delete st.sent[id];
      });
    }
    // OpenAI отчитался о готовых картинках, а файл результата пришёл неполным (25.12: пакет «completed» с пустым файлом,
    // 300 картинок ушли на второй круг и оплачены дважды) — пакет не закрываем, файл перечитаем при следующей проверке.
    const expect = info.status === "completed" ? (info.request_counts?.completed ?? 0) + (info.request_counts?.failed ?? 0) : 0;
    if (seen < expect && (b.reads ?? 0) < BATCH_REREADS) {
      Object.assign(b, { reads: (b.reads ?? 0) + 1, ok: (b.ok ?? 0) + ok, failed: (b.failed ?? 0) + failed, costUsd: Number(((b.costUsd ?? 0) + cost).toFixed(4)) });
      await saveBatchState(runId, st);
      ctx.log(`пакет ${b.id}: в файле результата ${seen} строк из ${expect}, перечитаем позже (попытка ${b.reads})`);
      continue;
    }
    // Что пакет не вернул вовсе (отмена, сбой проверки файла) — освобождаем для следующей пачки.
    // Отказ «нет места в очереди пакетов» кругом не считается: пины дождутся места, а не уйдут на обычную цену.
    const noRoom = info.status === "failed" && isQueueFull(info);
    for (const [id, bid] of Object.entries(st.sent)) {
      if (bid !== b.id) continue;
      delete st.sent[id];
      if (noRoom && (st.rounds[id] ?? 0) > 0) st.rounds[id]--;
    }
    const why = info.errors?.data?.map((e) => e.message || e.code).filter(Boolean).join("; ");
    Object.assign(b, { closed: true, ok: (b.ok ?? 0) + ok, failed: (b.failed ?? 0) + failed, costUsd: Number(((b.costUsd ?? 0) + cost).toFixed(4)), note: why ? why.slice(0, 300) : undefined });
    await saveBatchState(runId, st);
    ctx.log(`пакет ${b.id} ${info.status}: картинок ${ok}, отказов ${failed}, $${cost.toFixed(2)}${why ? ` · ${why}` : ""}`);
    if (why) { const cls = classifyAiError(0, why); if (cls.kind === "fatal_run") setFatal(cls.message); }
  }
  if (fatal) return { fatal };

  // 2. Пины без картинки, которых нет в открытых пакетах.
  const pending = await prisma.pinRunItem.findMany({ where: pendingWhere(runId), orderBy: { sortOrder: "asc" } });
  const free = pending.filter((it) => !st.sent[it.id]);
  const toBatch = free.filter((it) => (st.rounds[it.id] ?? 0) < BATCH_ROUNDS);
  const toSync = free.filter((it) => (st.rounds[it.id] ?? 0) >= BATCH_ROUNDS);
  for (const part of chunk(toBatch, BATCH_SIZE)) {
    if (ctx.signal.aborted) break;
    try {
      const ref = await submitImageBatch(key, part.map((it) => ({ customId: it.id, prompt: it.prompt, size: SIZE, quality: QUALITY })), { run: runId, site: rc.site.name.slice(0, 60) });
      st.batches.push(ref);
      for (const it of part) { st.sent[it.id] = ref.id; st.rounds[it.id] = (st.rounds[it.id] ?? 0) + 1; }
      await saveBatchState(runId, st);
      ctx.log(`пакет ${ref.id} отправлен: ${part.length} картинок`);
      // Очередь пакетов у OpenAI ограничена: лишнюю пачку он отклоняет через секунду после приёма. Проверяем сразу —
      // отклонённую снимаем (кругом не считается) и остальные в эту проверку не шлём.
      await new Promise((r) => setTimeout(r, 3000));
      const chk = await getBatch(key, ref.id).catch(() => null);
      if (chk?.status === "failed" && isQueueFull(chk)) {
        Object.assign(ref, { status: "failed", closed: true, ok: 0, failed: 0, costUsd: 0, note: "очередь пакетов OpenAI заполнена" });
        for (const it of part) { delete st.sent[it.id]; st.rounds[it.id] = Math.max(0, (st.rounds[it.id] ?? 1) - 1); }
        await saveBatchState(runId, st);
        ctx.log(`пакет ${ref.id} отклонён: очередь пакетов OpenAI заполнена, остаток уйдёт при следующей проверке`);
        break;
      }
    } catch (e) {
      // Баланс или ключ — прогон блокируется; лимит очереди пакетов и сбои сети — остаток уйдёт при следующей проверке.
      if (e instanceof AiError && e.cls.kind === "fatal_run") return { fatal: `Ключ «${key.resolved.binding.apiKey.label}»: ${e.cls.message}` };
      ctx.log(`пакет не принят (${e instanceof Error ? e.message : String(e)}), повтор при следующей проверке`);
      break;
    }
    await ctx.tick({ label: `Картинки: отправлено пакетом ${Object.keys(st.sent).length}` });
  }

  // 3. Пины, которым пакет не помог BATCH_ROUNDS раз, — обычным способом.
  let syncRes: StageResult = {};
  if (toSync.length) {
    const now = new Date();
    syncRes = await imagesSync(ctx, rc, toSync.filter((it) => !it.nextRetryAt || it.nextRetryAt <= now));
    if (syncRes.fatal) return syncRes;
  }

  // 4. Ждём открытые пакеты: откладываем их пины, задача проснётся к этому сроку (runner.deferredDelayMs).
  const waiting = Object.keys(st.sent);
  const unsent = toBatch.filter((it) => !st.sent[it.id]).map((it) => it.id);
  const sleepIds = [...waiting, ...unsent];
  const made = st.batches.reduce((a, x) => a + (x.ok ?? 0), 0);
  if (sleepIds.length) {
    const at = new Date(Date.now() + BATCH_POLL_MS);
    for (const ids of chunk(sleepIds, 1000)) await prisma.pinRunItem.updateMany({ where: { id: { in: ids }, status: "PENDING", imagePath: "" }, data: { nextRetryAt: at } });
    const open = st.batches.filter((x) => !x.closed).length;
    await ctx.tick({ done: made, total: made + pending.length, label: `Картинки: ждём OpenAI, пакетов ${open}, пинов ${waiting.length}` });
    return { retryLater: sleepIds.length + (syncRes.retryLater ?? 0), summary: `пакеты: ждём ${waiting.length}, не отправлено ${unsent.length}` };
  }
  return { retryLater: syncRes.retryLater ?? 0, summary: `картинки пакетами: ${made}, обычным способом ${toSync.length}` };
}

/** Этап images: картинки по готовым промтам (OpenAI gpt-image-2 через слот image_main). */
export const images: StageHandler = async (ctx) => {
  const rc = await loadRunCtx(ctx);
  if (rc.recipe.sets.aiBatch) {
    let key: BatchKey | null = null;
    try {
      key = await resolveBatchKey(rc.ai);
    } catch (e) {
      if (e instanceof AiError && e.cls.kind === "fatal_run") return { fatal: e.cls.message };
      throw e;
    }
    if (key) return imagesBatch(ctx, rc, key);
    ctx.log("пакетный режим недоступен для ключа слота картинок — обычная генерация");
  }
  const items = await prisma.pinRunItem.findMany({ where: { ...pendingWhere(rc.run.id), ...notRetryYet() }, orderBy: { sortOrder: "asc" } });
  await ctx.tick({ done: 0, total: items.length, label: "Картинки" });
  if (!items.length) return { summary: "картинки готовы" };
  return imagesSync(ctx, rc, items);
};
