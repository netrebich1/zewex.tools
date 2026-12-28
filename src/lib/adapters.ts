import type { Adapter, AuthType } from "@prisma/client";
import { Agent, fetch as ufetch } from "undici";

export type ProviderLike = { adapter: Adapter; authType: AuthType; baseUrl: string; modelsEndpoint?: string | null };

export type RunResult = {
  ok: boolean;
  status: number;
  data: unknown;
  inputTokens: number;
  outputTokens: number;
  units: number;
  error?: string;
  /** Точная стоимость от провайдера (OpenRouter), если он её сообщил. */
  exactCostUsd?: number;
  /** Множитель к цене по тарифу модели: 0,5 у пакетного режима Claude. */
  costFactor?: number;
  /**
   * Пакетный режим Claude: номер пакета, сколько он считался у Claude (от отправки до готовности), тариф из ответа.
   * open — вызов не удался, но пакет ещё может отдать оплаченный ответ (не читается состояние или ответ): его надо спросить снова.
   */
  batch?: { id: string; waitMs?: number; tier?: string | null; open?: boolean };
  /** Ожидание пакета Claude прервано остановкой воркера: пакет считается дальше, ответ заберёт повтор шага. Это не сбой вызова. */
  parked?: boolean;
};

export type FetchedModel = {
  modelId: string;
  name: string;
  inputPrice: number | null;
  outputPrice: number | null;
  contextLength: number | null;
  capabilities: string;
};

function joinUrl(base: string, path: string) {
  return base.replace(/\/+$/, "") + "/" + path.replace(/^\/+/, "");
}

function authHeaders(p: ProviderLike, secret: string): Record<string, string> {
  if (p.adapter === "ANTHROPIC") return { "x-api-key": secret, "anthropic-version": ANTHROPIC_VERSION };
  if (p.authType === "BEARER") return { Authorization: `Bearer ${secret}` };
  if (p.authType === "BASIC") return { Authorization: `Basic ${Buffer.from(secret).toString("base64")}` };
  return {};
}

function withQueryKey(p: ProviderLike, url: string, secret: string) {
  if (p.authType !== "QUERY") return url;
  const u = new URL(url);
  u.searchParams.set("api_key", secret);
  return u.toString();
}

async function readJson(res: Response): Promise<unknown> {
  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch {
    return { raw: text.slice(0, 2000) };
  }
}

function errorMessage(data: unknown, status: number): string {
  const d = data as { error?: { message?: string } | string; message?: string; status_message?: string; raw?: string };
  if (typeof d?.error === "string") return d.error;
  const m = d?.error?.message ?? d?.message ?? d?.status_message ?? d?.raw;
  if (typeof m === "string") return m;
  if (m != null) return JSON.stringify(m).slice(0, 500);
  if (d?.error != null) return JSON.stringify(d.error).slice(0, 500);
  return `HTTP ${status}`;
}

/* ---------- Claude API (Anthropic), родной вход /v1/messages ---------- */
// Совместимый с OpenAI вход Anthropic отвечает 400 на response_format json_object и на temperature ниже 1 у новых моделей,
// а инструменты портала шлют и то и другое. Поэтому запрос в формате OpenAI переводится здесь в родной формат и обратно.
export const ANTHROPIC_VERSION = "2023-06-01";

/** Цены Claude API за 1 млн токенов, $ (вход, выход) — platform.claude.com/docs/en/about-claude/pricing, 28.12.2026. */
export const CLAUDE_PRICES: Array<[RegExp, string, number, number]> = [
  [/^claude-fable-5-2/, "Claude Fable 5.2", 8, 40],
  [/^claude-fable-5-1/, "Claude Fable 5.1", 10, 50],
  [/^claude-fable-5/, "Claude Fable 5", 10, 50],
  [/^claude-opus-5-[56]/, "Claude Opus 5.5–5.6", 4, 20],
  [/^claude-opus-5/, "Claude Opus 5", 5, 25],
  [/^claude-opus-4/, "Claude Opus 4.x", 5, 25],
  [/^claude-sonnet-5/, "Claude Sonnet 5.x", 2, 10],
  [/^claude-sonnet-4/, "Claude Sonnet 4.x", 3, 15],
  [/^claude-haiku-5/, "Claude Haiku 5.5", 0.1, 0.5],
  [/^claude-haiku-4/, "Claude Haiku 4.5", 1, 5],
];
export function claudePrice(modelId: string): { input: number; output: number } | null {
  const hit = CLAUDE_PRICES.find(([re]) => re.test(modelId));
  return hit ? { input: hit[2], output: hit[3] } : null;
}

type OaiPart = { type?: string; text?: string; image_url?: { url?: string } | string };
function claudeContent(content: unknown): unknown {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return String(content ?? "");
  return (content as OaiPart[]).map((part) => {
    if (part?.type === "image_url") {
      const url = typeof part.image_url === "string" ? part.image_url : part.image_url?.url ?? "";
      const m = /^data:([^;]+);base64,(.*)$/s.exec(url);
      return m ? { type: "image", source: { type: "base64", media_type: m[1], data: m[2] } } : { type: "image", source: { type: "url", url } };
    }
    return { type: "text", text: String(part?.text ?? "") };
  });
}

/** Запрос chat/completions (формат OpenAI) → тело /v1/messages. */
function toClaudeBody(model: string, body: Record<string, unknown>): Record<string, unknown> {
  const msgs = (body.messages as Array<{ role: string; content: unknown }>) ?? [];
  const system: string[] = [];
  const messages: Array<{ role: string; content: unknown }> = [];
  for (const m of msgs) {
    if (m.role === "system" || m.role === "developer") system.push(typeof m.content === "string" ? m.content : (m.content as OaiPart[]).map((x) => x?.text ?? "").join("\n"));
    else messages.push({ role: m.role === "assistant" ? "assistant" : "user", content: claudeContent(m.content) });
  }
  // Ответ строго JSON (response_format json_object): у Claude такого режима без схемы нет — просим в системной инструкции,
  // ответ разбирают те же «мягкие» парсеры, что и у других моделей.
  const rf = body.response_format as { type?: string } | undefined;
  if (rf?.type === "json_object") system.push("Return only one valid JSON object, with no text, comments or code fences before or after it.");
  const out: Record<string, unknown> = {
    model,
    max_tokens: Number(body.max_tokens ?? body.max_completion_tokens ?? 4096),
    messages,
  };
  if (system.length) out.system = system.join("\n\n");
  // temperature/top_p не передаются: Claude 4.7 и новее отвечают 400 на любое значение, кроме значений по умолчанию.
  // Глубина рассуждений: reasoning.effort (формат OpenRouter) → output_config.effort; «none» — самая лёгкая ступень.
  const effort = (body.reasoning as { effort?: string } | undefined)?.effort ?? (body.reasoning_effort as string | undefined);
  if (effort && /^claude-(opus|sonnet|fable|haiku)-5/.test(model)) out.output_config = { effort: effort === "none" || effort === "minimal" ? "low" : effort };
  // «Без рассуждений»: у Haiku 5.5, Sonnet 5 и Opus 5 размышления выключаются совсем (thinking disabled, effort ≤ high);
  // у Sonnet/Opus 5.5–5.6 и Fable выключить нельзя (400) — остаётся effort low. Размышления оплачиваются как выход:
  // 28.12.2026 Haiku с размышлениями по умолчанию на оценке фото статьи Pinterest дал 89 тыс. выходных токенов за 25 вызовов.
  if ((effort === "none" || effort === "minimal") && /^claude-(haiku-5-5|sonnet-5(-\d{8})?$|opus-5(-\d{8})?$)/.test(model)) out.thinking = { type: "disabled" };
  return out;
}

/** Ответ /v1/messages → ответ в формате chat/completions (текстовые блоки подряд, без блоков рассуждений). */
function fromClaudeResponse(data: unknown): { data: unknown; inputTokens: number; outputTokens: number } {
  const d = data as { id?: string; model?: string; stop_reason?: string; content?: Array<{ type?: string; text?: string }>; usage?: { input_tokens?: number; output_tokens?: number; cache_read_input_tokens?: number; cache_creation_input_tokens?: number } };
  const text = (d.content ?? []).filter((b) => b?.type === "text").map((b) => b.text ?? "").join("");
  const u = d.usage ?? {};
  const inputTokens = (u.input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0);
  const outputTokens = u.output_tokens ?? 0;
  const finish = d.stop_reason === "max_tokens" ? "length" : d.stop_reason === "refusal" ? "content_filter" : "stop";
  return {
    data: { id: d.id, object: "chat.completion", model: d.model, choices: [{ index: 0, message: { role: "assistant", content: text }, finish_reason: finish }], usage: { prompt_tokens: inputTokens, completion_tokens: outputTokens } },
    inputTokens,
    outputTokens,
  };
}

/** Ошибка Claude API «нет денег» приходит как 400 — для портала это 402, как у остальных провайдеров (ключ, прогоны, шапка). */
function claudeStatus(status: number, message: string): number {
  return /credit balance is too low|purchase credits|billing/i.test(message) ? 402 : status;
}

/**
 * Lightweight connectivity check for a key.
 * OpenAI-compatible providers with a models endpoint are checked with GET /models.
 * Providers without one (Perplexity) are checked with a 1-token chat completion on `probeModel`.
 */
export async function checkKey(p: ProviderLike, secret: string, probeModel?: string | null): Promise<{ ok: boolean; note: string }> {
  try {
    if (p.adapter === "OPENAI_COMPAT" && !p.modelsEndpoint) {
      if (!probeModel) return { ok: false, note: "У провайдера нет списка моделей: включите хотя бы одну модель, чтобы проверить ключ" };
      const res = await fetch(joinUrl(p.baseUrl, "chat/completions"), {
        method: "POST",
        headers: { "Content-Type": "application/json", ...authHeaders(p, secret) },
        body: JSON.stringify({ model: probeModel, messages: [{ role: "user", content: "ping" }], max_tokens: 1, stream: false }),
        signal: AbortSignal.timeout(30000),
      });
      const data = await readJson(res);
      if (!res.ok) return { ok: false, note: errorMessage(data, res.status) };
      return { ok: true, note: `Ключ работает (проверено моделью ${probeModel})` };
    }
    if (p.adapter === "OPENAI_COMPAT") {
      const res = await fetch(joinUrl(p.baseUrl, p.modelsEndpoint ?? "models"), {
        headers: authHeaders(p, secret),
        signal: AbortSignal.timeout(20000),
      });
      const data = await readJson(res);
      if (!res.ok) return { ok: false, note: errorMessage(data, res.status) };
      const n = Array.isArray((data as { data?: unknown[] }).data) ? (data as { data: unknown[] }).data.length : 0;
      return { ok: true, note: n ? `Ключ работает, доступно моделей: ${n}` : "Ключ работает" };
    }
    if (p.adapter === "ANTHROPIC") {
      const res = await fetch(joinUrl(p.baseUrl, "models?limit=1000"), { headers: authHeaders(p, secret), signal: AbortSignal.timeout(20000) });
      const data = await readJson(res);
      if (!res.ok) return { ok: false, note: errorMessage(data, res.status) };
      const n = Array.isArray((data as { data?: unknown[] }).data) ? (data as { data: unknown[] }).data.length : 0;
      return { ok: true, note: n ? `Ключ Claude работает, доступно моделей: ${n}` : "Ключ Claude работает" };
    }
    if (p.adapter === "DATAFORSEO") {
      const res = await fetch(joinUrl(p.baseUrl, "appendix/user_data"), {
        headers: authHeaders(p, secret),
        signal: AbortSignal.timeout(20000),
      });
      const data = (await readJson(res)) as { status_code?: number; status_message?: string; tasks?: Array<{ result?: Array<{ money?: { balance?: number } }> }> };
      if (!res.ok || data.status_code !== 20000) return { ok: false, note: data.status_message ?? `HTTP ${res.status}` };
      const bal = data.tasks?.[0]?.result?.[0]?.money?.balance;
      return { ok: true, note: bal != null ? `Ключ работает, баланс $${bal.toFixed(2)}` : "Ключ работает" };
    }
    if (p.adapter === "PROXYLINE") {
      const res = await fetch(joinUrl(p.baseUrl, "balance/"), { headers: { "API-KEY": secret, Accept: "application/json" }, signal: AbortSignal.timeout(20000) });
      const data = (await readJson(res)) as { balance?: number | string };
      if (res.status === 401 || res.status === 403) return { ok: false, note: "Proxyline не принял ключ API" };
      if (!res.ok) return { ok: false, note: errorMessage(data, res.status) };
      const bal = data?.balance != null && Number.isFinite(Number(data.balance)) ? Number(data.balance) : null;
      return { ok: true, note: bal != null ? `Ключ работает, баланс ${bal.toFixed(2)}` : "Ключ работает" };
    }
    if (p.adapter === "SERPAPI") {
      const res = await fetch(withQueryKey(p, joinUrl(p.baseUrl, "account.json"), secret), { signal: AbortSignal.timeout(20000) });
      const data = (await readJson(res)) as { error?: string; total_searches_left?: number; plan_searches_left?: number };
      if (!res.ok || data.error) return { ok: false, note: data.error ?? `HTTP ${res.status}` };
      const left = data.total_searches_left ?? data.plan_searches_left;
      return { ok: true, note: left != null ? `Ключ работает, осталось запросов: ${left}` : "Ключ работает" };
    }
    return { ok: false, note: "Неизвестный адаптер" };
  } catch (e) {
    return { ok: false, note: e instanceof Error ? e.message : String(e) };
  }
}

/** Pull the model catalog from an OpenAI-compatible provider. */
export async function fetchModels(p: ProviderLike, secret: string): Promise<FetchedModel[]> {
  if (p.adapter === "ANTHROPIC") {
    // Список моделей Claude без цен: цены берутся из CLAUDE_PRICES (официальная таблица), неизвестные — без цены.
    const res = await fetch(joinUrl(p.baseUrl, "models?limit=1000"), { headers: authHeaders(p, secret), signal: AbortSignal.timeout(30000) });
    const data = await readJson(res);
    if (!res.ok) throw new Error(errorMessage(data, res.status));
    const list = ((data as { data?: unknown[] }).data ?? []) as Array<{ id?: string; display_name?: string; max_input_tokens?: number }>;
    return list.filter((m) => typeof m.id === "string").map((m) => {
      const price = claudePrice(m.id!);
      return { modelId: m.id!, name: m.display_name ?? m.id!, inputPrice: price?.input ?? null, outputPrice: price?.output ?? null, contextLength: typeof m.max_input_tokens === "number" ? m.max_input_tokens : null, capabilities: "CHAT" };
    });
  }
  if (p.adapter !== "OPENAI_COMPAT" || !p.modelsEndpoint) return [];
  const res = await fetch(joinUrl(p.baseUrl, p.modelsEndpoint ?? "models"), {
    headers: authHeaders(p, secret),
    signal: AbortSignal.timeout(30000),
  });
  const data = await readJson(res);
  if (!res.ok) throw new Error(errorMessage(data, res.status));
  const list = ((data as { data?: unknown[] }).data ?? []) as Array<Record<string, unknown>>;
  return list
    .filter((m) => typeof m.id === "string")
    .map((m) => {
      const pricing = (m.pricing ?? {}) as { prompt?: string; completion?: string };
      const arch = (m.architecture ?? {}) as { modality?: string; output_modalities?: string[] };
      const caps: string[] = [];
      const modality = arch.modality ?? "";
      const out = arch.output_modalities ?? [];
      if (out.includes("image") || /image|dall-e|flux/i.test(String(m.id))) caps.push("IMAGE");
      if (/embedding/i.test(String(m.id))) caps.push("EMBEDDING");
      if (!caps.length || modality.includes("text")) caps.unshift("CHAT");
      const toPerM = (s?: string) => (s != null && s !== "" && Number.isFinite(Number(s)) ? Number(s) * 1_000_000 : null);
      return {
        modelId: String(m.id),
        name: typeof m.name === "string" ? m.name : String(m.id),
        inputPrice: toPerM(pricing.prompt),
        outputPrice: toPerM(pricing.completion),
        contextLength: typeof m.context_length === "number" ? m.context_length : null,
        capabilities: Array.from(new Set(caps)).join(","),
      };
    });
}

export type RunInput =
  | { kind: "chat"; model: string; body: Record<string, unknown> }
  | { kind: "image"; model: string; body: Record<string, unknown> }
  | { kind: "embedding"; model: string; body: Record<string, unknown> }
  | { kind: "serp"; params: Record<string, string> }
  | { kind: "seo_data"; endpoint: string; body: unknown };

/**
 * Пакетный режим Claude (Message Batches API, 28.12.2026): запрос уходит пакетом из одного сообщения и стоит вдвое дешевле
 * обычного (вход и выход; platform.claude.com/docs/en/build-with-claude/batch-processing), но ответ приходит не сразу: на
 * пробе короткий запрос считался 81–90 с, по документации обычно до часа, предел 24 часа. Отправленный пакет оплачивается,
 * даже если его ответ никто не забрал, поэтому вызывающий сохраняет номер пакета (onCreated) и при повторе шага передаёт его
 * в resume — тогда новый пакет не отправляется.
 */
export type ClaudeBatchOpts = {
  /** Номер уже отправленного пакета: дождаться его ответа, а не отправлять запрос заново. */
  resume?: string | null;
  /** Зовётся сразу после отправки пакета, до ожидания ответа. */
  onCreated?: (batchId: string) => Promise<void>;
  /** true — воркер останавливается: ожидание прерывается (итог parked), пакет продолжает считаться. */
  shouldStop?: () => boolean;
  /** Метка запроса внутри пакета: до 64 знаков, латиница, цифры, дефис и подчёркивание. */
  customId?: string;
};
/** Пакет живёт у Claude до 24 часов; после этого срока ждать нечего. */
const BATCH_MAX_WAIT_MS = 25 * 3_600_000;

export type RunOptions = { timeoutMs?: number; signal?: AbortSignal; /** только Claude: пакетный режим */ batch?: ClaudeBatchOpts };

/**
 * Claude отвечает одним куском, без потока: заголовки ответа приходят, только когда текст готов целиком. У обычного fetch предел
 * ожидания заголовков 300 с, и длинный ответ с размышлениями обрывался на 301-й секунде ошибкой «fetch failed»: расход в журнал
 * не попадал, шаг статьи повторялся впустую (замер 28.12.2026, Haiku 5.5 на шаге текста). Этот диспетчер ждёт до 11 минут;
 * срок самого вызова по-прежнему задаёт timeoutMs (у Claude API ответ без потока рассчитан на время до 10 минут).
 */
const claudeAgent = new Agent({ headersTimeout: 11 * 60_000, bodyTimeout: 11 * 60_000 });

function combinedSignal(timeoutMs: number, outer?: AbortSignal): AbortSignal {
  const t = AbortSignal.timeout(timeoutMs);
  if (!outer) return t;
  const ac = new AbortController();
  const fwd = (s: AbortSignal) => () => ac.abort(s.reason);
  if (outer.aborted) ac.abort(outer.reason);
  else outer.addEventListener("abort", fwd(outer), { once: true });
  t.addEventListener("abort", fwd(t), { once: true });
  return ac.signal;
}

export function isOpenRouter(p: ProviderLike): boolean {
  return /openrouter\.ai/i.test(p.baseUrl);
}

/** Пауза с проверкой остановки раз в секунду. */
async function pauseUnless(ms: number, stopped: () => boolean): Promise<void> {
  for (let t = 0; t < ms && !stopped(); t += 1_000) await new Promise((r) => setTimeout(r, Math.min(1_000, ms - t)));
}

/**
 * Один запрос к Claude пакетом: отправка (или продолжение по номеру пакета), ожидание, разбор ответа. Запрос и ответ — в том же
 * виде, что у обычного вызова. Пока пакет считается, сбой сети или сервера состояния — не причина бросать оплаченный пакет:
 * состояние спрашивается снова. Итоги запроса в пакете: succeeded — ответ; errored, expired, canceled — не оплачиваются.
 */
async function runClaudeBatch(p: ProviderLike, secret: string, model: string, body: Record<string, unknown>, opts: RunOptions): Promise<RunResult> {
  const base = { inputTokens: 0, outputTokens: 0, units: 1 };
  const b = opts.batch ?? {};
  const headers = { "Content-Type": "application/json", ...authHeaders(p, secret) };
  const customId = (b.customId ?? "r1").replace(/[^a-zA-Z0-9_-]/g, "-").slice(0, 64) || "r1";
  const stopped = () => !!b.shouldStop?.() || !!opts.signal?.aborted;
  let id = String(b.resume ?? "");
  if (!id) {
    const payload = JSON.stringify({ requests: [{ custom_id: customId, params: toClaudeBody(model, body) }] });
    let raw: unknown = null;
    // Отправка. «Слишком часто» (429) и «перегружен» (529) значат, что пакет не принят: ждём полминуты и отправляем снова, до шести раз.
    for (let n = 0; ; n++) {
      if (stopped()) return { ...base, ok: false, status: 499, data: null, error: "пакет не отправлен: воркер останавливается", parked: true };
      const res = (await ufetch(joinUrl(p.baseUrl, "messages/batches"), { method: "POST", headers, body: payload, signal: AbortSignal.timeout(120_000), dispatcher: claudeAgent })) as unknown as Response;
      raw = await readJson(res);
      if (res.ok) break;
      if ((res.status === 429 || res.status === 529) && n < 5) { await pauseUnless(30_000, stopped); continue; }
      const error = errorMessage(raw, res.status);
      return { ...base, ok: false, status: claudeStatus(res.status, error), data: raw, error };
    }
    id = String((raw as { id?: string } | null)?.id ?? "");
    if (!id) return { ...base, ok: false, status: 502, data: raw, error: "Claude не вернул номер пакета" };
    // Номер пакета сохраняется до ожидания. Сбой записи ожиданию не мешает: ответ этого пакета всё равно будет забран здесь.
    await b.onCreated?.(id).catch(() => undefined);
    // Быстрее полутора минут пакет не считается (проба 28.12.2026: 81–90 с на коротком запросе): первый вопрос о состоянии — позже.
    await pauseUnless(45_000, stopped);
  }
  const started = Date.now();
  let info: { processing_status?: string; created_at?: string; ended_at?: string } | null = null;
  let denied = 0;
  for (;;) {
    if (stopped()) return { ...base, ok: false, status: 499, data: null, error: `ожидание пакета ${id} прервано: воркер останавливается`, parked: true, batch: { id } };
    try {
      const res = (await ufetch(joinUrl(p.baseUrl, `messages/batches/${id}`), { headers, signal: AbortSignal.timeout(30_000) })) as unknown as Response;
      const raw = await readJson(res);
      if (res.ok) {
        info = raw as { processing_status?: string; created_at?: string; ended_at?: string };
        denied = 0;
        if (info.processing_status === "ended") break;
      } else if (res.status === 404) {
        return { ...base, ok: false, status: 502, data: raw, error: `пакет ${id} не найден у Claude`, batch: { id } };
      } else if ((res.status === 401 || res.status === 403) && ++denied >= 5) {
        return { ...base, ok: false, status: res.status, data: raw, error: `состояние пакета ${id} не читается: ${errorMessage(raw, res.status)}`, batch: { id, open: true } };
      }
    } catch {
      // сеть: пакет считается дальше, спросим ещё раз
    }
    const waited = Date.now() - started;
    if (waited > BATCH_MAX_WAIT_MS) return { ...base, ok: false, status: 504, data: null, error: `пакет ${id} не посчитан за ${Math.round(waited / 3_600_000)} ч`, batch: { id } };
    // Состояние спрашивается раз в 20 с, после четверти часа — раз в минуту: у пакетного режима свой предел запросов в минуту
    // (на младшем уровне доступа — 50 на все пакеты ключа), а ждать ответа одновременно могут полтора десятка статей.
    await pauseUnless(waited < 900_000 ? 20_000 : 60_000, stopped);
  }
  const waitMs = info?.created_at && info?.ended_at ? Math.max(0, Date.parse(info.ended_at) - Date.parse(info.created_at)) : Date.now() - started;
  type Line = { custom_id?: string; result?: { type?: string; message?: unknown; error?: unknown } };
  let lines: Line[] | null = null;
  let why = "";
  // Ответ готового пакета: короткий сбой чтения пережидаем (до 15 минут) — пакет уже оплачен.
  for (let n = 0; n < 90 && !lines; n++) {
    if (stopped()) return { ...base, ok: false, status: 499, data: null, error: `чтение ответа пакета ${id} прервано: воркер останавливается`, parked: true, batch: { id } };
    try {
      const res = (await ufetch(joinUrl(p.baseUrl, `messages/batches/${id}/results`), { headers, signal: AbortSignal.timeout(120_000), dispatcher: claudeAgent })) as unknown as Response;
      const text = await res.text();
      if (res.ok) lines = text.split("\n").map((s) => s.trim()).filter(Boolean).map((s) => { try { return JSON.parse(s) as Line; } catch { return {}; } });
      else why = `HTTP ${res.status}`;
    } catch (e) {
      why = e instanceof Error ? e.message : String(e);
    }
    if (!lines) await pauseUnless(10_000, stopped);
  }
  if (!lines) return { ...base, ok: false, status: 502, data: null, error: `ответ пакета ${id} не читается: ${why}`, batch: { id, waitMs, open: true } };
  const one = lines.find((l) => l?.custom_id === customId) ?? lines[0];
  const r = one?.result;
  if (r?.type === "succeeded" && r.message) {
    const conv = fromClaudeResponse(r.message);
    const tier = (r.message as { usage?: { service_tier?: string } }).usage?.service_tier ?? null;
    return { ok: true, status: 200, data: conv.data, inputTokens: conv.inputTokens, outputTokens: conv.outputTokens, units: 1, costFactor: 0.5, batch: { id, waitMs, tier } };
  }
  if (r?.type === "errored") {
    const error = errorMessage(r.error, 502);
    const kind = (r.error as { error?: { type?: string } } | undefined)?.error?.type ?? "";
    return { ...base, ok: false, status: claudeStatus(kind === "invalid_request_error" ? 400 : 502, error), data: r.error, error: `пакет ${id}: ${error}`, batch: { id, waitMs } };
  }
  const what = r?.type === "expired" ? "не посчитан за 24 часа (не оплачен)" : r?.type === "canceled" ? "отменён (не оплачен)" : "в ответе нет результата запроса";
  return { ...base, ok: false, status: r?.type === "expired" ? 504 : 502, data: one ?? null, error: `пакет ${id}: ${what}`, batch: { id, waitMs } };
}

export async function runProvider(p: ProviderLike, secret: string, input: RunInput, opts: RunOptions = {}): Promise<RunResult> {
  const base = { inputTokens: 0, outputTokens: 0, units: 1 };
  try {
    if (p.adapter === "ANTHROPIC") {
      if (input.kind !== "chat") return { ...base, ok: false, status: 400, data: null, error: "Claude API в портале подключён только для текстов (чат)" };
      if (opts.batch) return await runClaudeBatch(p, secret, input.model, input.body, opts);
      const res = (await ufetch(joinUrl(p.baseUrl, "messages"), {
        method: "POST",
        headers: { "Content-Type": "application/json", ...authHeaders(p, secret) },
        body: JSON.stringify(toClaudeBody(input.model, input.body)),
        signal: combinedSignal(opts.timeoutMs ?? 180000, opts.signal),
        dispatcher: claudeAgent,
      })) as unknown as Response;
      const raw = await readJson(res);
      if (!res.ok) {
        const error = errorMessage(raw, res.status);
        return { ...base, ok: false, status: claudeStatus(res.status, error), data: raw, error };
      }
      const r = fromClaudeResponse(raw);
      return { ok: true, status: res.status, data: r.data, inputTokens: r.inputTokens, outputTokens: r.outputTokens, units: 1 };
    }
    if (input.kind === "chat" || input.kind === "image" || input.kind === "embedding") {
      const path = input.kind === "chat" ? "chat/completions" : input.kind === "image" ? "images/generations" : "embeddings";
      const body: Record<string, unknown> = { ...input.body, model: input.model };
      if (input.kind !== "image") body.stream = false;
      // OpenRouter отдаёт точную стоимость ответа, если попросить usage в теле
      if (isOpenRouter(p)) body.usage = { include: true };
      // Gemini через OpenRouter — по умолчанию тариф Google flex (вдвое дешевле, та же модель). Если flex отказал,
      // OpenRouter в том же запросе уходит на обычный тариф; следующий запрос снова пробует flex первым.
      if (isOpenRouter(p) && input.kind === "chat" && /^google\/gemini/i.test(input.model) && body.provider == null && body.service_tier == null) {
        body.provider = { order: ["google-ai-studio/flex", "google-ai-studio"], allow_fallbacks: true };
      }
      const extraHeaders: Record<string, string> = isOpenRouter(p) ? { "HTTP-Referer": "https://zewex.tools", "X-Title": "Zewex Tools" } : {};
      const res = await fetch(joinUrl(p.baseUrl, path), {
        method: "POST",
        headers: { "Content-Type": "application/json", ...authHeaders(p, secret), ...extraHeaders },
        body: JSON.stringify(body),
        signal: combinedSignal(opts.timeoutMs ?? 180000, opts.signal),
      });
      const data = await readJson(res);
      if (!res.ok) return { ...base, ok: false, status: res.status, data, error: errorMessage(data, res.status) };
      // chat: prompt_tokens/completion_tokens; images API: input_tokens/output_tokens
      const usage = (data as { usage?: { prompt_tokens?: number; completion_tokens?: number; input_tokens?: number; output_tokens?: number; cost?: number } }).usage ?? {};
      const n = input.kind === "image" ? Math.max(1, Number((input.body as { n?: number }).n ?? 1)) : 1;
      return {
        ok: true,
        status: res.status,
        data,
        inputTokens: usage.prompt_tokens ?? usage.input_tokens ?? 0,
        outputTokens: usage.completion_tokens ?? usage.output_tokens ?? 0,
        units: n,
        exactCostUsd: typeof usage.cost === "number" ? usage.cost : undefined,
      };
    }
    if (input.kind === "serp") {
      const u = new URL(joinUrl(p.baseUrl, "search.json"));
      for (const [k, v] of Object.entries(input.params)) u.searchParams.set(k, v);
      const res = await fetch(withQueryKey(p, u.toString(), secret), { signal: AbortSignal.timeout(60000) });
      const data = await readJson(res);
      const err = (data as { error?: unknown }).error;
      if (!res.ok || err) return { ...base, ok: false, status: res.status, data, error: errorMessage(data, res.status) };
      return { ...base, ok: true, status: res.status, data };
    }
    if (input.kind === "seo_data") {
      const res = await fetch(joinUrl(p.baseUrl, input.endpoint), {
        method: "POST",
        headers: { "Content-Type": "application/json", ...authHeaders(p, secret) },
        body: JSON.stringify(input.body),
        signal: AbortSignal.timeout(120000),
      });
      const data = (await readJson(res)) as { status_code?: number; status_message?: string; cost?: number; tasks?: unknown[] };
      if (!res.ok || (data.status_code && data.status_code !== 20000)) {
        return { ...base, ok: false, status: res.status, data, error: data.status_message ?? `HTTP ${res.status}` };
      }
      return { ...base, ok: true, status: res.status, data, units: Array.isArray(data.tasks) ? data.tasks.length : 1 };
    }
    return { ...base, ok: false, status: 400, data: null, error: "Неизвестный тип запроса" };
  } catch (e) {
    return { ...base, ok: false, status: 0, data: null, error: e instanceof Error ? e.message : String(e) };
  }
}
