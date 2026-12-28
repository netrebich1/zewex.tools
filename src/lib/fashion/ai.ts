/**
 * Fashion генератор: вызов моделей через прокси портала (resolveSlot → runSlot → UsageLog), проект `fashion`.
 * Тот же способ вызова, что в тестах (callJson в ga-test14.ts): OpenRouter, ответ строго JSON, рассуждения выключены,
 * таймаут 300 с, до трёх попыток с паузой 5 и 10 с. Модель задаётся шагом движка (`openrouter:<модель>`), а не правилом слота.
 * Деньги — только с ключа команды статьи: общий или чужой ключ не берётся (правило владельца «только ключи своей команды»).
 * Расход пишется в журнал с командой и refId = id статьи (или настройки темы).
 * С 27.12.2026 вызов может идти с рассуждениями (opts.effort: "low" и т. п.) — так на стенде качества работали справка темы,
 * план и текст состава «q3»: к лимиту ответа прибавляется 6000 токенов на рассуждения, таймаут 600 с. Без opts всё по-старому.
 */
import { prisma } from "@/lib/db";
import { resolveSlot, runSlot, type ResolvedSlot, type RunRequest, type RunResponse } from "@/lib/run";
import { isOpenRouter } from "@/lib/adapters";
import { acquire } from "@/lib/pins/ai/limiter";
import { parseJsonLenient } from "@/lib/pins/ai/json";
import { batchDone, batchForget, batchHash, batchLive, batchSent, type BatchOutcome } from "./batch";
import type { CallResult, ContentPart } from "./engine/core";

export const PROJECT_SLUG = "fashion";
export type FashionSlot = "text_main" | "vision" | "claude";
/**
 * Модель шага «claude:<id>» (28.12.2026) идёт напрямую в Claude API через слот «claude» и ключ Claude (Anthropic) команды —
 * свой ключ команды или общий, подключённый к ней на странице ключа. Остальные модели — как раньше, через OpenRouter.
 */
export const CLAUDE_PREFIX = "claude:";
export const isClaudeModel = (model: string) => model.startsWith(CLAUDE_PREFIX);
/**
 * Запас токенов сверху лимита ответа для Claude: размышления моделей 5.x входят в max_tokens. Обычный запас — 16 000 (на усилии
 * medium 24 000, high и выше 32 000). Запаса 8000 не хватало: Sonnet 5.6 на усилии low на шаге текста тратил 15–17 тыс. токенов
 * при лимите 17 тыс., ответ обрезало, и вызов оплачивался дважды (замер 28.12.2026). Haiku 5.5 с включёнными размышлениями «пишет
 * черновик в уме»: на шаге текста у неё выходит 40–50 тыс. токенов — ей запас 64 000 (выход у Haiku $0,5 за млн). Предел моделей —
 * 128 тыс. Запас ничего не стоит, пока не потрачен.
 */
const claudeRoom = (model: string, think: string): number => (/haiku/.test(model) && think ? 64000 : /^(high|xhigh|max)$/.test(think) ? 32000 : think === "medium" ? 24000 : 16000);
/**
 * Пакетный режим Claude для вызовов одного захода шага статьи (28.12.2026): вдвое дешевле, ответ позже. step — шаг; n — счётчик
 * вызовов шага (по номеру вызова повтор шага находит свой пакет в учёте, batch.ts); stop — воркер останавливается; parked —
 * ожидание прервано, новых пакетов в этом заходе не отправлять; sent и waitSec — сколько пакетов получено и сколько их ждали.
 */
export type BatchCtx = { step: string; n: number; stop?: () => boolean; parked?: boolean; sent?: number; waitSec?: number };
export type AiCtx = { userId: string; teamId: string; refId?: string; /** задан — вызовы моделей «claude:…» идут пакетами */ batch?: BatchCtx };

/**
 * Тариф OpenAI flex через OpenRouter (25.12.2026): та же модель и тот же ответ, цена вдвое ниже обычной. По счетам провайдера
 * на пробных вызовах: gpt-6.1-terra $0,00300 → $0,00151, gpt-6-luna-pro $0,00078 → $0,00036, gpt-6-luna с фото $0,00024 → $0,00012;
 * время ответа то же. Если flex занят, OpenRouter в том же запросе уходит на обычный тариф (как у Gemini в adapters.ts).
 * FASHION_FLEX=off — рубильник без правки кода: все вызовы снова идут по обычному тарифу.
 */
export const FLEX_ON = process.env.FASHION_FLEX !== "off";
const FLEX_ROUTE = { order: ["openai/flex", "openai"], allow_fallbacks: true };
/**
 * Терпеливый flex (слово владельца 25.12.2026: «нам не надо мега быстро, надо, чтобы за сутки сгенерилось»). Запрос идёт ТОЛЬКО
 * на flex, без ухода на обычный тариф; если flex занят или отвечает долго — ждём и повторяем с растущей паузой. На обычный
 * тариф (вдвое дороже) вызов уходит, только когда flex не ответил за FASHION_FLEX_WAIT_MIN минут (по умолчанию 30).
 * FASHION_FLEX_WAIT_MIN=0 — прежнее поведение: flex первым, обычный тариф сразу в том же запросе.
 */
const FLEX_ONLY = { order: ["openai/flex"], allow_fallbacks: false };
const FLEX_WAIT_MS = Math.max(0, Number(process.env.FASHION_FLEX_WAIT_MIN ?? 30) || 0) * 60_000;
const FLEX_TIMEOUT_MS = 600_000;
const FLEX_PAUSE_MS = [15_000, 30_000, 60_000, 120_000, 300_000];

/** Одновременных запросов инструмента на один ключ (в тестах — 6 статей разом, у каждой по одному запросу). */
const KEY_CONCURRENCY = 8;
const TIMEOUT_MS = 300_000;
const RETRY_PAUSE_MS = [5_000, 10_000];

/** fatal — повторять бессмысленно, пока не починят ключ или правило (нет денег, ключ отклонён, нет правила). */
export class FashionAiError extends Error {
  constructor(message: string, public readonly status: number, public readonly fatal: boolean) {
    super(message);
    this.name = "FashionAiError";
  }
}

/** Правило слота строго с ключом OpenRouter самой команды. */
export async function resolveFashionSlot(ctx: { userId: string; teamId: string }, slot: FashionSlot): Promise<ResolvedSlot> {
  const r = await resolveSlot(ctx.userId, PROJECT_SLUG, slot, ctx.teamId);
  if (!r.ok) throw new FashionAiError(`${r.error} Fashion генератор работает только на ключе OpenRouter своей команды.`, r.status, true);
  const b = r.value.binding;
  const key = await prisma.apiKey.findUnique({ where: { id: b.apiKey.id }, select: { teamId: true } });
  // Свой ключ команды — или общий ключ (без команды), который администратор подключил именно к этой команде.
  const sharedForTeam = key != null && key.teamId == null && b.teamId === ctx.teamId;
  if (slot === "claude") {
    if (b.provider.adapter !== "ANTHROPIC") throw new FashionAiError(`Для шагов на Claude у команды нет ключа Claude: подключите ключ Claude (Anthropic) к команде и к «Fashion генератору» на странице ключа.`, 409, true);
    if (key?.teamId !== ctx.teamId && !sharedForTeam) throw new FashionAiError("Ключ Claude не подключён к этой команде: отметьте команду на странице ключа.", 409, true);
    return r.value;
  }
  if (key?.teamId !== ctx.teamId && !sharedForTeam) throw new FashionAiError("Для Fashion генератора у команды нет своего ключа: подключите ключ OpenRouter команды к инструменту на странице ключа.", 409, true);
  if (!isOpenRouter(b.provider)) throw new FashionAiError(`Правило слота «${r.value.slot.name}» ведёт на ${b.provider.name}, а генератор работает через OpenRouter: поправьте правило на странице проекта.`, 409, true);
  return r.value;
}

function extractText(data: unknown): string {
  const d = data as { choices?: Array<{ message?: { content?: string | Array<{ text?: string }> } }> };
  const raw = d?.choices?.[0]?.message?.content;
  if (typeof raw === "string") return raw;
  if (Array.isArray(raw)) return raw.map((p) => p?.text ?? "").join("");
  return "";
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/* ---------- Пакетный режим Claude ---------- */

/** Одновременных ожиданий пакета на один ключ Claude: ожидание ключ не нагружает, поэтому предел выше обычного. */
const BATCH_KEY_CONCURRENCY = 40;
/** Сколько вызовов сейчас ждут ответ пакета Claude: такие статьи работой не заняты, очередь берёт вместо них следующие (worker/fashion.ts). */
let batchWaiting = 0;
export const fashionBatchWaiting = (): number => batchWaiting;
/** Расход неудачного вызова, который повтор шага поднимет из учёта пакетов, а не оплатит заново. */
export const replayOf = (e: unknown): number => Number((e as { replay?: number } | null)?.replay ?? 0) || 0;
/** Вызов прерван остановкой воркера во время ожидания пакета: это не сбой шага, статья возвращается в очередь без потери попытки. */
export const isParked = (e: unknown): boolean => !!(e as { parked?: boolean } | null)?.parked;

/**
 * Вызов Claude пакетом с учётом в FashionBatch (batch.ts). seq — номер вызова в шаге × 10 + номер отправки внутри вызова.
 * counted: пакет этого номера существует (отправлен сейчас или в прошлый заход шага) — номер занят, следующая отправка берёт
 * следующий. Повтор шага находит запись по номеру: итог уже есть — он возвращается без вызова и без оплаты; пакет ещё
 * считается — ждём его же. Запрос повтора отличается от записанного (другие данные статьи, новый код) — старый ответ не берётся.
 */
async function batchCall(ctx: AiCtx, bt: BatchCtx, seq: number, req: RunRequest): Promise<{ res: RunResponse; counted: boolean; lost: number }> {
  const refId = String(ctx.refId);
  const model = String(req.model ?? "");
  const hash = batchHash(model, req.payload);
  let rec = await batchLive(refId, bt.step, seq);
  // lost — расход готовых ответов прошлого захода, которые теперь не подходят: он уже в журнале портала, к статье прибавляется здесь.
  let lost = 0;
  if (rec && rec.hash !== hash) {
    console.warn(`[fashion] пакет ${rec.batchId}: запрос шага изменился, его ответ не используется (статья ${refId}, шаг ${bt.step}, вызов ${seq})`);
    lost = (await batchForget(refId, bt.step, "stale", seq)).costUsd;
    rec = null;
  }
  const saved = rec?.state === "done" ? (rec.result as unknown as BatchOutcome | null) : null;
  if (rec && saved) {
    bt.sent = (bt.sent ?? 0) + 1;
    bt.waitSec = (bt.waitSec ?? 0) + rec.waitSec;
    return { counted: true, lost, res: { ok: !!saved.ok, status: Number(saved.status) || (saved.ok ? 200 : 502), data: saved.data, error: saved.error ?? undefined, meta: { provider: "Claude", model: rec.model, key: "", scope: "", inputTokens: rec.inputTokens, outputTokens: rec.outputTokens, costUsd: rec.costUsd, durationMs: 0 } } };
  }
  let rowId = rec?.id ?? "";
  let res: RunResponse;
  batchWaiting++;
  try {
    res = await runSlot({
      ...req,
      batch: {
        resume: rec?.batchId ?? null,
        customId: `s${seq}`,
        shouldStop: bt.stop,
        onCreated: async (batchId) => {
          rowId = (await batchSent({ teamId: ctx.teamId, refId, step: bt.step, seq, hash, batchId, model })).id;
        },
      },
    });
  } finally {
    batchWaiting--;
  }
  if (res.parked) return { res, counted: false, lost };
  // Пакет не отправлен (отказ при отправке) — номер свободен. Вызов не удался, а исход пакета неизвестен (отказ ключа при чтении,
  // ответ готового пакета не читается, сбой до чтения): пакет мог посчитаться и оплатиться — запись остаётся «отправлен», и
  // следующая попытка (или повтор шага после починки ключа) спросит тот же пакет, а не отправит запрос заново.
  const open = !res.ok && (!res.meta?.batch || !!res.meta.batch.open);
  if (!rowId || open) return { res, counted: false, lost };
  const waitSec = Math.round((res.meta?.batch?.waitMs ?? 0) / 1000);
  await batchDone(rowId, { ok: res.ok, status: res.status, error: res.error ?? null, data: res.ok ? res.data : null }, { costUsd: res.meta?.costUsd ?? 0, inputTokens: res.meta?.inputTokens ?? 0, outputTokens: res.meta?.outputTokens ?? 0, waitSec, tier: res.meta?.batch?.tier ?? null }).catch(() => undefined);
  bt.sent = (bt.sent ?? 0) + 1;
  bt.waitSec = (bt.waitSec ?? 0) + waitSec;
  return { res, counted: true, lost };
}

/**
 * Один вызов модели с ответом JSON. `spent` — сколько потрачено на все попытки (в том числе неудачные): его обязан учесть
 * вызывающий, даже если вызов закончился ошибкой (поле `spent` у ошибки).
 */
export async function callJson(ctx: AiCtx, model: string, system: string, user: string | ContentPart[], maxTokens: number, temperature: number, slot: FashionSlot = "text_main", opts: { effort?: string; flexWaitMin?: number } = {}): Promise<CallResult> {
  const started = Date.now();
  // Уровень рассуждений модели; пусто или "none" — рассуждения выключены (как было всегда).
  const think = opts.effort && opts.effort !== "none" ? opts.effort : "";
  let spent = 0;
  let last: FashionAiError | null = null;
  const claude = isClaudeModel(model);
  if (claude) slot = "claude";
  // Пакетный режим Claude (ctx.batch): номер вызова в шаге берётся сразу, до первого ожидания, — по нему повтор шага находит свой пакет.
  const bt = claude && ctx.batch && ctx.refId ? ctx.batch : null;
  const callNo = bt ? bt.n++ : 0;
  let made = 0; // пакетов этого вызова отправлено или поднято из учёта
  let replay = 0; // расход, который повтор шага поднимет из учёта пакетов, а не оплатит заново
  const tail = () => (bt ? { spent, replay } : { spent });
  const parkedError = (why: string) => {
    if (bt) bt.parked = true;
    return Object.assign(new FashionAiError(`${model}: ${why}`, 499, false), { ...tail(), parked: true, stop: true });
  };
  let room = claude ? claudeRoom(model, think) : 0; // запас токенов на размышления Claude; после обрезанного ответа удваивается
  const useFlex = !claude && FLEX_ON && model.startsWith("openai/");
  // Сколько ждать flex: общая настройка, либо своё число минут у вызова (0 — не ждать: flex первым, обычный тариф в том же запросе).
  const flexWaitMs = typeof opts.flexWaitMin === "number" ? Math.max(0, opts.flexWaitMin) * 60_000 : FLEX_WAIT_MS;
  const flexUntil = useFlex && flexWaitMs ? started + flexWaitMs : 0;
  let waits = 0; // сколько раз ждали flex
  let pause = 0; // пауза перед следующей попыткой
  // attempt считает попытки «обычного» счёта (до трёх); ожидание flex в этот счёт не входит.
  for (let attempt = 0; attempt < 3; ) {
    if (pause) await sleep(pause);
    // Воркер останавливается: новых пакетов не отправляем — статья вернётся в очередь без потери попытки.
    if (bt && (bt.parked || bt.stop?.())) throw parkedError("воркер останавливается, пакет не отправлен");
    const patient = flexUntil > Date.now();
    // Перед каждой попыткой продлеваем аренду статьи у воркера, чтобы её не сочли зависшей и не взяли второй раз. С 26.12.2026 —
    // и вне ожидания flex: шаг из двух-трёх вызовов с таймаутами (3 попытки по 5 минут каждая) шёл дольше 15 минут аренды, проверка
    // зависших (раз в 3 минуты) вернула бы статью в очередь, и её шаг был бы оплачен дважды.
    if (ctx.refId) await prisma.fashionArticle.updateMany({ where: { id: ctx.refId, status: "processing" }, data: { leaseUntil: new Date(Date.now() + (patient || think ? FLEX_TIMEOUT_MS : TIMEOUT_MS) + 10 * 60_000) } }).catch(() => undefined);
    let pre: ResolvedSlot;
    try {
      pre = await resolveFashionSlot(ctx, slot);
    } catch (e) {
      throw Object.assign(e as Error, tail());
    }
    const release = await acquire(`${pre.binding.apiKey.id}:${bt ? "fashion-batch" : "fashion"}`, bt ? BATCH_KEY_CONCURRENCY : KEY_CONCURRENCY);
    try {
      const messages: Array<Record<string, unknown>> = [];
      if (system) messages.push({ role: "system", content: system });
      messages.push({ role: "user", content: user });
      const req: RunRequest = {
        userId: ctx.userId,
        projectSlug: PROJECT_SLUG,
        slotKey: slot,
        // Claude: рассуждения у моделей 5.x входят в max_tokens — запас сверху считает claudeRoom; глубина — effort («none» → low).
        payload: claude
          ? { messages, max_tokens: maxTokens + room, response_format: { type: "json_object" }, reasoning: { effort: think || "none" } }
          : { messages, temperature, max_tokens: maxTokens + (think ? 6000 : 0), response_format: { type: "json_object" }, reasoning: { effort: think || "none" }, ...(useFlex ? { provider: patient ? FLEX_ONLY : FLEX_ROUTE } : {}) },
        model: claude ? `anthropic:${model.slice(CLAUDE_PREFIX.length)}` : `openrouter:${model}`,
        timeoutMs: patient || think ? FLEX_TIMEOUT_MS : TIMEOUT_MS,
        meta: { teamId: ctx.teamId, refId: ctx.refId },
        pre,
      };
      let res: RunResponse;
      if (bt) {
        const b = await batchCall(ctx, bt, callNo * 10 + made, req);
        res = b.res;
        spent += b.lost;
        if (res.parked) throw parkedError("ожидание пакета прервано: воркер останавливается, ответ заберёт повтор шага");
        if (b.counted) {
          made++;
          replay += res.meta?.costUsd ?? 0;
        }
      } else {
        res = await runSlot(req);
      }
      spent += res.meta?.costUsd ?? 0;
      if (!res.ok) {
        const fatal = [401, 402, 403, 409].includes(res.status) || /исчерпал месячный лимит|insufficient|credits/i.test(res.error ?? "");
        last = new FashionAiError(`${model}: ${(res.error ?? `HTTP ${res.status}`).slice(0, 300)}`, res.status, fatal);
        if (fatal) break;
        // Отказ или молчание flex — не ошибка: ждём и пробуем снова, пока не выйдет срок ожидания. Отказ «запрос неверный»
        // (400, 413, 422: например, модель не смогла открыть фото по адресу) ожиданием не лечится — это обычная попытка из трёх,
        // иначе один такой вызов держал бы статью (и подбор фото всей команды) до 30 минут (аудит 26.12.2026).
        if (patient && ![400, 413, 422].includes(res.status)) { pause = Math.min(FLEX_PAUSE_MS[Math.min(waits++, FLEX_PAUSE_MS.length - 1)], Math.max(1_000, flexUntil - Date.now())); continue; }
        pause = RETRY_PAUSE_MS[Math.min(attempt++, RETRY_PAUSE_MS.length - 1)];
        continue;
      }
      const inner = (res.data as { error?: { message?: string; code?: number } } | null)?.error;
      if (inner) {
        last = new FashionAiError(`${model}: ${String(inner.message ?? "ошибка провайдера").slice(0, 300)}`, Number(inner.code) || 502, false);
        if (patient) { pause = Math.min(FLEX_PAUSE_MS[Math.min(waits++, FLEX_PAUSE_MS.length - 1)], Math.max(1_000, flexUntil - Date.now())); continue; }
        pause = RETRY_PAUSE_MS[Math.min(attempt++, RETRY_PAUSE_MS.length - 1)];
        continue;
      }
      // Ответ Claude обрезан по лимиту токенов (рассуждения съели запас): обрывок JSON за ответ не принимаем. Тем же лимитом
      // не повторяем (обрезало бы снова): следующая попытка идёт с удвоенным запасом, но не больше 96 тыс. токенов.
      if (claude && (res.data as { choices?: Array<{ finish_reason?: string }> } | null)?.choices?.[0]?.finish_reason === "length") {
        last = new FashionAiError(`${model}: ответ обрезан по лимиту токенов (max_tokens ${maxTokens + room})`, 502, false);
        room = Math.min(room * 2, 96000);
        pause = RETRY_PAUSE_MS[Math.min(attempt++, RETRY_PAUSE_MS.length - 1)];
        continue;
      }
      const text = extractText(res.data);
      const json = text.trim() ? parseJsonLenient(text) : null;
      if (json == null || typeof json !== "object") {
        last = new FashionAiError(`${model}: ${text.trim() ? "ответ не разобран как JSON" : "пустой ответ"}`, 502, false);
        pause = RETRY_PAUSE_MS[Math.min(attempt++, RETRY_PAUSE_MS.length - 1)];
        continue;
      }
      return { json, cost: spent, sec: Math.round((Date.now() - started) / 1000), ...(bt ? { replay } : {}) };
    } finally {
      release();
    }
  }
  throw Object.assign(last ?? new FashionAiError(`${model}: вызов не удался`, 502, false), tail());
}

/** Сколько потрачено неудачным вызовом (для учёта расхода шага). */
export const spentOf = (e: unknown): number => Number((e as { spent?: number } | null)?.spent ?? 0) || 0;
