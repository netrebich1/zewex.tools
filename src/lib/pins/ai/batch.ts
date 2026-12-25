import { createReadStream, createWriteStream } from "node:fs";
import { readFile, unlink } from "node:fs/promises";
import { createInterface } from "node:readline";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { prisma } from "@/lib/db";
import { decryptSecret } from "@/lib/crypto";
import { resolveSlot, type ResolvedSlot } from "@/lib/run";
import { absPath, ensureDir, runDir, writeFileAtomic } from "@/lib/pins/storage";
import { PROJECT_SLUG, SLOT_IMAGE_MAIN } from "../types";
import { AiError, classifyAiError } from "./errors";

/**
 * Пакетная генерация картинок ИИ через OpenAI Batch API (25.12.2026, владелец: «нам не надо мега быстро, надо, чтобы за сутки
 * сгенерилось»). Запросы уходят файлом, OpenAI выполняет их в срок до 24 часов за половину обычной цены (по прайсу), результат
 * приходит файлом в произвольном порядке — картинка привязывается к пину по custom_id = id пина.
 * Работает только с ключом самого OpenAI (не OpenRouter и не посредники): у остальных режим не включается.
 */

/** Цена пакетного запроса относительно обычной (прайс OpenAI: колонка Batch вдвое ниже). */
export const BATCH_PRICE_FACTOR = 0.5;

export type BatchKey = { resolved: ResolvedSlot; secret: string; base: string; model: string };

export type BatchRef = {
  id: string;
  inputFileId: string;
  createdAt: string;
  n: number;
  status: string;
  closed?: boolean;
  ok?: number;
  failed?: number;
  costUsd?: number;
  note?: string;
  /** Сколько раз файл результата перечитывали из-за неполного ответа. */
  reads?: number;
};

/** Состояние пакетов прогона: файл рядом с картинками прогона (схему базы не трогаем). */
export type BatchState = { batches: BatchRef[]; sent: Record<string, string>; rounds: Record<string, number> };

const stateRel = (runId: string) => `${runDir(runId)}/batch.json`;

export async function loadBatchState(runId: string): Promise<BatchState> {
  try {
    const raw = JSON.parse(await readFile(absPath(stateRel(runId)), "utf8")) as Partial<BatchState>;
    return { batches: raw.batches ?? [], sent: raw.sent ?? {}, rounds: raw.rounds ?? {} };
  } catch {
    return { batches: [], sent: {}, rounds: {} };
  }
}

export async function saveBatchState(runId: string, st: BatchState): Promise<void> {
  await writeFileAtomic(stateRel(runId), JSON.stringify(st));
}

/** Ключ слота картинок; null — провайдер не OpenAI напрямую, пакетный режим для него не работает. */
export async function resolveBatchKey(ctx: { userId: string; teamId: string }): Promise<BatchKey | null> {
  const r = await resolveSlot(ctx.userId, PROJECT_SLUG, SLOT_IMAGE_MAIN, ctx.teamId);
  if (!r.ok) throw new AiError({ code: r.status === 409 ? "no_binding" : "resolve", kind: "fatal_run", message: r.error }, r.status);
  const b = r.value.binding;
  if (!/api\.openai\.com/i.test(b.provider.baseUrl) || !b.model) return null;
  const row = await prisma.apiKey.findUniqueOrThrow({ where: { id: b.apiKey.id }, select: { secretEnc: true } });
  return { resolved: r.value, secret: decryptSecret(row.secretEnc), base: b.provider.baseUrl.replace(/\/+$/, ""), model: b.model.modelId };
}

async function api(key: BatchKey, path: string, init: RequestInit = {}, timeoutMs = 120_000): Promise<Response> {
  return fetch(`${key.base}/${path}`, { ...init, headers: { Authorization: `Bearer ${key.secret}`, ...(init.headers ?? {}) }, signal: AbortSignal.timeout(timeoutMs) });
}

async function jsonOrThrow<T>(res: Response): Promise<T> {
  const text = await res.text();
  let data: unknown = null;
  try { data = JSON.parse(text); } catch { /* не JSON */ }
  if (!res.ok) {
    const msg = (data as { error?: { message?: string } } | null)?.error?.message ?? text.slice(0, 300) ?? `HTTP ${res.status}`;
    throw new AiError(classifyAiError(res.status, msg), res.status);
  }
  return data as T;
}

export type BatchRequest = { customId: string; prompt: string; size: string; quality: string };

/** Отправляет пачку: файл JSONL → пакет на /v1/images/generations с окном 24 часа. */
export async function submitImageBatch(key: BatchKey, reqs: BatchRequest[], meta: Record<string, string>): Promise<BatchRef> {
  const lines = reqs.map((r) => JSON.stringify({
    custom_id: r.customId,
    method: "POST",
    url: "/v1/images/generations",
    body: { model: key.model, prompt: r.prompt, n: 1, size: r.size, quality: r.quality, output_format: "jpeg", output_compression: 95 },
  })).join("\n") + "\n";
  const form = new FormData();
  form.append("purpose", "batch");
  form.append("file", new Blob([lines], { type: "application/jsonl" }), "pins-batch.jsonl");
  const file = await jsonOrThrow<{ id: string }>(await api(key, "files", { method: "POST", body: form }, 300_000));
  const batch = await jsonOrThrow<{ id: string; status: string }>(await api(key, "batches", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ input_file_id: file.id, endpoint: "/v1/images/generations", completion_window: "24h", metadata: meta }),
  }));
  return { id: batch.id, inputFileId: file.id, createdAt: new Date().toISOString(), n: reqs.length, status: batch.status };
}

export type BatchInfo = {
  id: string;
  status: string;
  output_file_id?: string | null;
  error_file_id?: string | null;
  errors?: { data?: Array<{ code?: string; message?: string }> } | null;
  request_counts?: { total?: number; completed?: number; failed?: number };
};

export async function getBatch(key: BatchKey, id: string): Promise<BatchInfo> {
  return jsonOrThrow<BatchInfo>(await api(key, `batches/${id}`));
}

export const BATCH_FINAL = ["completed", "expired", "cancelled", "failed"];

export type BatchLine = {
  custom_id?: string;
  response?: { status_code?: number; body?: { data?: Array<{ b64_json?: string; url?: string }>; usage?: { input_tokens?: number; output_tokens?: number }; error?: { message?: string; code?: string } } } | null;
  error?: { message?: string; code?: string } | null;
};

/**
 * Скачивает файл результата на диск и отдаёт строки по одной: в файле лежат картинки в base64 (сотни мегабайт на пачку),
 * целиком в память его брать нельзя.
 */
export async function eachBatchLine(key: BatchKey, runId: string, fileId: string, fn: (line: BatchLine) => Promise<void>): Promise<number> {
  await ensureDir(runDir(runId));
  const tmp = absPath(`${runDir(runId)}/batch-${fileId}.jsonl`);
  const res = await api(key, `files/${fileId}/content`, {}, 30 * 60_000);
  if (!res.ok || !res.body) throw new AiError(classifyAiError(res.status, `файл результата пакета: HTTP ${res.status}`), res.status);
  await pipeline(Readable.fromWeb(res.body as never), createWriteStream(tmp));
  let n = 0;
  try {
    const rl = createInterface({ input: createReadStream(tmp, { encoding: "utf8" }), crlfDelay: Infinity });
    for await (const raw of rl) {
      if (!raw.trim()) continue;
      let line: BatchLine;
      try { line = JSON.parse(raw) as BatchLine; } catch { continue; }
      n++;
      await fn(line);
    }
  } finally {
    await unlink(tmp).catch(() => {});
  }
  return n;
}

/** Запись расхода пакетной картинки в журнал портала: те же токены, цена × BATCH_PRICE_FACTOR. */
export async function logBatchUsage(key: BatchKey, ctx: { userId: string; teamId: string; runId: string }, usage: { input_tokens?: number; output_tokens?: number } | undefined): Promise<number | null> {
  const { project, slot, binding: b } = key.resolved;
  const inT = usage?.input_tokens ?? 0;
  const outT = usage?.output_tokens ?? 0;
  const m = b.model;
  const full = m?.inputPrice == null && m?.outputPrice == null
    ? (m?.unitPrice ?? null)
    : (inT * (m?.inputPrice ?? 0) + outT * (m?.outputPrice ?? 0)) / 1_000_000;
  const costUsd = full == null ? null : full * BATCH_PRICE_FACTOR;
  await prisma.usageLog.create({
    data: { userId: ctx.userId, projectId: project.id, slotId: slot.id, providerId: b.provider.id, modelId: m?.id || null, apiKeyId: b.apiKey.id, scope: b.scope,
      inputTokens: inT, outputTokens: outT, units: 1, costUsd, durationMs: 0, ok: true, error: null, teamId: ctx.teamId, refId: ctx.runId },
  });
  return costUsd;
}
