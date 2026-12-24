/**
 * Fashion генератор: вызов моделей через прокси портала (resolveSlot → runSlot → UsageLog), проект `fashion`.
 * Тот же способ вызова, что в тестах (callJson в ga-test14.ts): OpenRouter, ответ строго JSON, рассуждения выключены,
 * таймаут 300 с, до трёх попыток с паузой 5 и 10 с. Модель задаётся шагом движка (`openrouter:<модель>`), а не правилом слота.
 * Деньги — только с ключа команды статьи: общий или чужой ключ не берётся (правило владельца «только ключи своей команды»).
 * Расход пишется в журнал с командой и refId = id статьи (или настройки темы).
 */
import { prisma } from "@/lib/db";
import { resolveSlot, runSlot, type ResolvedSlot } from "@/lib/run";
import { isOpenRouter } from "@/lib/adapters";
import { acquire } from "@/lib/pins/ai/limiter";
import { parseJsonLenient } from "@/lib/pins/ai/json";
import type { CallResult, ContentPart } from "./engine/core";

export const PROJECT_SLUG = "fashion";
export type FashionSlot = "text_main" | "vision";
export type AiCtx = { userId: string; teamId: string; refId?: string };

/**
 * Тариф OpenAI flex через OpenRouter (25.12.2026): та же модель и тот же ответ, цена вдвое ниже обычной. По счетам провайдера
 * на пробных вызовах: gpt-6.1-terra $0,00300 → $0,00151, gpt-6-luna-pro $0,00078 → $0,00036, gpt-6-luna с фото $0,00024 → $0,00012;
 * время ответа то же. Если flex занят, OpenRouter в том же запросе уходит на обычный тариф (как у Gemini в adapters.ts).
 * FASHION_FLEX=off — рубильник без правки кода: все вызовы снова идут по обычному тарифу.
 */
export const FLEX_ON = process.env.FASHION_FLEX !== "off";
const FLEX_ROUTE = { order: ["openai/flex", "openai"], allow_fallbacks: true };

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
  if (key?.teamId !== ctx.teamId) throw new FashionAiError("Для Fashion генератора у команды нет своего ключа: подключите ключ OpenRouter команды к инструменту на странице ключа.", 409, true);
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

/**
 * Один вызов модели с ответом JSON. `spent` — сколько потрачено на все попытки (в том числе неудачные): его обязан учесть
 * вызывающий, даже если вызов закончился ошибкой (поле `spent` у ошибки).
 */
export async function callJson(ctx: AiCtx, model: string, system: string, user: string | ContentPart[], maxTokens: number, temperature: number, slot: FashionSlot = "text_main"): Promise<CallResult> {
  const started = Date.now();
  let spent = 0;
  let last: FashionAiError | null = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt) await sleep(RETRY_PAUSE_MS[attempt - 1]);
    let pre: ResolvedSlot;
    try {
      pre = await resolveFashionSlot(ctx, slot);
    } catch (e) {
      throw Object.assign(e as Error, { spent });
    }
    const release = await acquire(`${pre.binding.apiKey.id}:fashion`, KEY_CONCURRENCY);
    try {
      const messages: Array<Record<string, unknown>> = [];
      if (system) messages.push({ role: "system", content: system });
      messages.push({ role: "user", content: user });
      const res = await runSlot({
        userId: ctx.userId,
        projectSlug: PROJECT_SLUG,
        slotKey: slot,
        payload: { messages, temperature, max_tokens: maxTokens, response_format: { type: "json_object" }, reasoning: { effort: "none" }, ...(FLEX_ON && model.startsWith("openai/") ? { provider: FLEX_ROUTE } : {}) },
        model: `openrouter:${model}`,
        timeoutMs: TIMEOUT_MS,
        meta: { teamId: ctx.teamId, refId: ctx.refId },
        pre,
      });
      spent += res.meta?.costUsd ?? 0;
      if (!res.ok) {
        const fatal = [401, 402, 403, 409].includes(res.status) || /исчерпал месячный лимит|insufficient|credits/i.test(res.error ?? "");
        last = new FashionAiError(`${model}: ${(res.error ?? `HTTP ${res.status}`).slice(0, 300)}`, res.status, fatal);
        if (fatal) break;
        continue;
      }
      const inner = (res.data as { error?: { message?: string; code?: number } } | null)?.error;
      if (inner) {
        last = new FashionAiError(`${model}: ${String(inner.message ?? "ошибка провайдера").slice(0, 300)}`, Number(inner.code) || 502, false);
        continue;
      }
      const text = extractText(res.data);
      const json = text.trim() ? parseJsonLenient(text) : null;
      if (json == null || typeof json !== "object") {
        last = new FashionAiError(`${model}: ${text.trim() ? "ответ не разобран как JSON" : "пустой ответ"}`, 502, false);
        continue;
      }
      return { json, cost: spent, sec: Math.round((Date.now() - started) / 1000) };
    } finally {
      release();
    }
  }
  throw Object.assign(last ?? new FashionAiError(`${model}: вызов не удался`, 502, false), { spent });
}

/** Сколько потрачено неудачным вызовом (для учёта расхода шага). */
export const spentOf = (e: unknown): number => Number((e as { spent?: number } | null)?.spent ?? 0) || 0;
