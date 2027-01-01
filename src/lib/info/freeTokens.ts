/**
 * Бесплатные дневные токены OpenAI (программа «complimentary daily tokens» за передачу запросов и ответов на обучение,
 * включена владельцем 31.12.2026 на аккаунте ключа WexOra). У аккаунта два дневных лимита: на большие модели и на мини;
 * счётчик OpenAI обнуляется в 00:00 UTC. Запрос, который переваливает лимит, оплачивается целиком по обычной цене,
 * поэтому перед каждым вызовом здесь считается, сколько токенов группы ключ уже потратил за день (по журналу портала),
 * и если вызов может не поместиться — он уходит на запасную модель. Работает только для ключей, перечисленных в
 * InfoSettings.freeOpenai, и только на прямом провайдере `openai` (через OpenRouter программа не действует).
 * Списки моделей — как в кабинете OpenAI на 31.12.2026; модели шестой серии там не названы и бесплатными не считаются.
 */
import { prisma } from "@/lib/db";

export type FreeGroup = "big" | "mini";
export type FreeConfig = { keys: Record<string, { big: number; mini: number }>; fallback: string | null };
export type FreeVerdict =
  | { kind: "none" }
  | { kind: "free"; group: FreeGroup; used: number; limit: number }
  | { kind: "over"; group: FreeGroup; used: number; limit: number; fallback: string | null };

const DATE = "(-\\d{4}-\\d{2}-\\d{2})?$";
const MINI = new RegExp("^(gpt-5\\.4-mini|gpt-5\\.4-nano|gpt-5-mini|gpt-5-nano|gpt-4\\.1-mini|gpt-4\\.1-nano|gpt-4o-mini|o3-mini|o4-mini)" + DATE);
const BIG = new RegExp("^(gpt-5\\.4|gpt-5\\.2|gpt-5\\.1|gpt-5|gpt-4\\.1|gpt-4o|o1|o3)" + DATE);

/** Группа бесплатного лимита, в которую входит модель; null — модель в программу не входит. */
export function freeGroup(modelId: string): FreeGroup | null {
  const m = modelId.trim().toLowerCase();
  if (MINI.test(m)) return "mini";
  if (BIG.test(m)) return "big";
  return null;
}

/** Доля лимита, до которой вызовы считаются бесплатными: запас на параллельные статьи и неточную оценку размера. */
const SAFE_SHARE = 0.9;
const CONFIG_TTL_MS = 60_000;
const USED_TTL_MS = 30_000;

let configCache: { at: number; value: FreeConfig | null } | null = null;
const usedCache = new Map<string, { at: number; day: string; value: number }>();

const utcDay = () => new Date().toISOString().slice(0, 10);

export function parseFreeConfig(raw: unknown): FreeConfig | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as { keys?: unknown; fallback?: unknown };
  const keys: FreeConfig["keys"] = {};
  if (r.keys && typeof r.keys === "object") {
    for (const [id, v] of Object.entries(r.keys as Record<string, { big?: unknown; mini?: unknown }>)) {
      const big = Number(v?.big), mini = Number(v?.mini);
      if (id && Number.isFinite(big) && Number.isFinite(mini) && big >= 0 && mini >= 0) keys[id] = { big, mini };
    }
  }
  if (!Object.keys(keys).length) return null;
  return { keys, fallback: typeof r.fallback === "string" && r.fallback.trim() ? r.fallback.trim() : null };
}

async function loadConfig(): Promise<FreeConfig | null> {
  if (configCache && Date.now() - configCache.at < CONFIG_TTL_MS) return configCache.value;
  const row = await prisma.infoSettings.findUnique({ where: { id: "main" }, select: { freeOpenai: true } });
  configCache = { at: Date.now(), value: parseFreeConfig(row?.freeOpenai) };
  return configCache.value;
}

/** Токены группы, потраченные ключом с 00:00 UTC: по журналу портала (все инструменты), вход + выход. */
export async function freeUsedToday(apiKeyId: string, group: FreeGroup): Promise<number> {
  const day = utcDay();
  const ck = `${apiKeyId}:${group}`;
  const c = usedCache.get(ck);
  if (c && c.day === day && Date.now() - c.at < USED_TTL_MS) return c.value;
  const rows = await prisma.usageLog.groupBy({
    by: ["modelId"],
    where: { apiKeyId, createdAt: { gte: new Date(`${day}T00:00:00.000Z`) }, modelId: { not: null } },
    _sum: { inputTokens: true, outputTokens: true },
  });
  const ids = rows.map((r) => r.modelId!).filter(Boolean);
  const models = ids.length ? await prisma.model.findMany({ where: { id: { in: ids } }, select: { id: true, modelId: true } }) : [];
  const name = new Map(models.map((m) => [m.id, m.modelId]));
  let used = 0;
  for (const r of rows) if (freeGroup(name.get(r.modelId!) ?? "") === group) used += (r._sum.inputTokens ?? 0) + (r._sum.outputTokens ?? 0);
  usedCache.set(ck, { at: Date.now(), day, value: used });
  return used;
}

/** Поместится ли вызов примерно на `estTokens` токенов в бесплатный лимит дня. */
export async function freeCheck(apiKeyId: string, modelId: string, estTokens: number): Promise<FreeVerdict> {
  const group = freeGroup(modelId);
  if (!group) return { kind: "none" };
  const cfg = await loadConfig();
  const lim = cfg?.keys[apiKeyId];
  if (!cfg || !lim) return { kind: "none" };
  const limit = lim[group];
  const used = await freeUsedToday(apiKeyId, group);
  if (used + Math.max(0, estTokens) <= limit * SAFE_SHARE) return { kind: "free", group, used, limit };
  return { kind: "over", group, used, limit, fallback: cfg.fallback };
}

/** Учесть только что потраченные токены, не дожидаясь пересчёта по журналу (параллельные статьи видят расход сразу). */
export function freeNote(apiKeyId: string, group: FreeGroup, tokens: number): void {
  const c = usedCache.get(`${apiKeyId}:${group}`);
  if (c && c.day === utcDay()) c.value += Math.max(0, tokens);
}

/** Сводка для экрана и проверок: по каждому ключу программы — потрачено и лимит за сегодня (UTC). */
export async function freeSummary(): Promise<Array<{ apiKeyId: string; group: FreeGroup; used: number; limit: number }>> {
  const cfg = await loadConfig();
  if (!cfg) return [];
  const out: Array<{ apiKeyId: string; group: FreeGroup; used: number; limit: number }> = [];
  for (const [id, lim] of Object.entries(cfg.keys)) {
    for (const group of ["big", "mini"] as const) out.push({ apiKeyId: id, group, used: await freeUsedToday(id, group), limit: lim[group] });
  }
  return out;
}
