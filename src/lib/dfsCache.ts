/**
 * Кэш ответов DataForSEO (live-эндпоинты) — против дублей задач.
 *
 * 03.12.2026 DataForSEO прислал рекомендацию «избегайте дублирующихся задач». Разбор истории задач за 30 дней
 * (serp/id_list): портал на ключах Main и PinOra повторял тот же запрос с тем же payload ~8,8 тыс. раз (~$22),
 * 95% повторов — в пределах суток: одинаковые запросы картинок у статей/постов одной партии, повтор этапа
 * той же статьи (кэш кандидатов брал только чужие статьи и только при ≥40 кандидатах), субтитры одних и тех же
 * видео YouTube у разных постов. Здесь: одинаковый (эндпоинт + тело) в пределах срока берётся из БД без запроса,
 * одновременные одинаковые запросы склеиваются в один. Кэшируются только успешные задачи (status_code 20000).
 * Выдача публичная (Google/YouTube), поэтому кэш общий для команд — как и кэш кандидатов фото.
 */
import { createHash } from "node:crypto";
import { gunzipSync, gzipSync } from "node:zlib";
import { prisma } from "@/lib/db";

export type DfsResult = { ok: boolean; status: number; data: unknown; error?: string; costUsd: number | null; cached?: boolean };

const HOUR = 3600_000;
/** Срок жизни по эндпоинту; эндпоинты не из списка не кэшируются. */
const TTL: Array<[RegExp, number]> = [
  [/^serp\/youtube\/video_subtitles\//, 90 * 24 * HOUR], // субтитры видео не меняются
  [/^serp\/google\/images\/live\//, 72 * HOUR],
  [/^serp\/youtube\/organic\/live\//, 72 * HOUR],
  [/^serp\/google\/organic\/live\//, 72 * HOUR],
  [/^dataforseo_labs\/google\/historical_serps\/live/, 7 * 24 * HOUR], // снимки выдачи из базы Labs, обновляются редко
];
const ttlFor = (endpoint: string) => TTL.find(([re]) => re.test(endpoint))?.[1] ?? 0;

/** Ключ: эндпоинт + тело с упорядоченными полями; регистр keyword не влияет на выдачу DataForSEO. */
function hashOf(endpoint: string, body: unknown[]): string {
  const norm = (v: unknown, k?: string): unknown => {
    if (Array.isArray(v)) return v.map((x) => norm(x));
    if (v && typeof v === "object") return Object.fromEntries(Object.keys(v as object).sort().map((key) => [key, norm((v as Record<string, unknown>)[key], key)]));
    if (typeof v === "string" && k === "keyword") return v.trim().replace(/\s+/g, " ").toLowerCase();
    return v;
  };
  return createHash("sha256").update(`${endpoint}\n${JSON.stringify(norm(body))}`).digest("hex");
}

const inflight = new Map<string, Promise<DfsResult>>();
let lastPrune = 0;

async function pruneExpired() {
  if (Date.now() - lastPrune < 30 * 60_000) return;
  lastPrune = Date.now();
  await prisma.dfsCache.deleteMany({ where: { expiresAt: { lt: new Date() } } }).catch(() => {});
}

function taskOk(data: unknown): boolean {
  const t = (data as { tasks?: Array<{ status_code?: number }> } | null)?.tasks?.[0];
  return Number(t?.status_code) === 20000;
}

/** Выполнить запрос DataForSEO через кэш: `run` вызывается, только если готового ответа нет. */
export async function cachedDfs(endpoint: string, body: unknown[], run: () => Promise<DfsResult>): Promise<DfsResult> {
  const ttl = ttlFor(endpoint);
  if (!ttl) return run();
  const hash = hashOf(endpoint, body);
  const pending = inflight.get(hash);
  if (pending) {
    const r = await pending;
    return r.ok ? { ...r, costUsd: 0, cached: true } : run();
  }
  const p = (async (): Promise<DfsResult> => {
    const row = await prisma.dfsCache.findUnique({ where: { hash } }).catch(() => null);
    if (row && row.expiresAt > new Date()) {
      try {
        const data = JSON.parse(gunzipSync(Buffer.from(row.data)).toString("utf8"));
        prisma.dfsCache.update({ where: { hash }, data: { hits: { increment: 1 } } }).catch(() => {});
        return { ok: true, status: 200, data, costUsd: 0, cached: true };
      } catch {
        /* битая запись — запросим заново */
      }
    }
    const res = await run();
    if (res.ok && taskOk(res.data)) {
      const data = gzipSync(Buffer.from(JSON.stringify(res.data)));
      const expiresAt = new Date(Date.now() + ttl);
      await prisma.dfsCache
        .upsert({ where: { hash }, create: { hash, endpoint: endpoint.slice(0, 120), data, costUsd: res.costUsd, expiresAt }, update: { data, costUsd: res.costUsd, expiresAt, createdAt: new Date() } })
        .catch(() => {});
      void pruneExpired();
    }
    return res;
  })();
  inflight.set(hash, p);
  try {
    return await p;
  } finally {
    inflight.delete(hash);
  }
}
