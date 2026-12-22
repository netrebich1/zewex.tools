/**
 * Proxyline (panel.proxyline.net) — прокси профилей Dolphin. У каждой команды свой ключ API (владелец 15.12.2026): командный ключ
 * провайдера «Proxyline» на странице «Ключи» (`ApiKey`, slug proxyline); настройки починки команды — `UplProxyKey`.
 * Документация: https://panel.proxyline.net/dev/ — ключ в заголовке `API-KEY`, не больше 50 запросов в минуту,
 * ошибки 400 вида `{ "поле": ["текст"] }`. Деньги списываются с баланса аккаунта (renew, new-order).
 * Без next/* — файл нужен воркеру.
 */
import { ProxyAgent, fetch as ufetch } from "undici";
import { prisma } from "@/lib/db";
import { decryptSecret } from "@/lib/crypto";

const BASE = "https://panel.proxyline.net/api";

/** Сроки продления и покупки, которые принимает Proxyline (дней). */
export const PL_PERIODS = [5, 10, 20, 30, 60, 90, 120, 150, 180, 210, 240, 270, 300, 330, 360] as const;

export type PlProxy = {
  id: number; ip: string; port_http: number; port_socks5: number; username: string; password: string;
  order_id: number | null; type: string; ip_version: number; country: string; date: string; date_end: string;
};

export class ProxylineError extends Error {
  constructor(message: string, public status = 0) { super(message); }
}

/** Текст ошибки Proxyline: `{поле: [текст]}` / `{detail}` / строка. */
function errText(data: unknown, status: number): string {
  if (typeof data === "string" && data.trim()) return data.trim().slice(0, 200);
  if (data && typeof data === "object") {
    const parts = Object.entries(data as Record<string, unknown>).map(([k, v]) => `${k === "detail" || k === "non_field_errors" ? "" : `${k}: `}${Array.isArray(v) ? v.join(" ") : String(v)}`);
    if (parts.length) return parts.join("; ").slice(0, 200);
  }
  return `HTTP ${status}`;
}

async function call<T>(key: string, method: "GET" | "POST", path: string, params?: Array<[string, string | number]>): Promise<T> {
  const qs = params && method === "GET" ? `${path.includes("?") ? "&" : "?"}${new URLSearchParams(params.map(([k, v]) => [k, String(v)])).toString()}` : "";
  let res: Response;
  try {
    res = await fetch(`${BASE}/${path}${qs}`, {
      method,
      headers: { "API-KEY": key, Accept: "application/json", ...(method === "POST" ? { "Content-Type": "application/x-www-form-urlencoded" } : {}) },
      body: method === "POST" ? new URLSearchParams((params ?? []).map(([k, v]) => [k, String(v)])).toString() : undefined,
      signal: AbortSignal.timeout(method === "POST" ? 60_000 : 20_000),
      cache: "no-store",
    });
  } catch (e) {
    throw new ProxylineError(`Proxyline не отвечает: ${e instanceof Error ? e.message : e}`);
  }
  const text = await res.text();
  let data: unknown = text;
  try { data = text ? JSON.parse(text) : null; } catch { /* текст */ }
  if (res.status === 401 || res.status === 403) throw new ProxylineError("Proxyline не принял ключ API — проверьте ключ команды в настройках заливки", res.status);
  if (!res.ok) throw new ProxylineError(`Proxyline: ${errText(data, res.status)}`, res.status);
  return data as T;
}

export const plBalance = async (key: string): Promise<{ balance: number | null; partner: number | null }> => {
  const d = await call<Record<string, unknown>>(key, "GET", "balance/");
  const n = (v: unknown) => (typeof v === "number" ? v : typeof v === "string" && v.trim() && Number.isFinite(Number(v)) ? Number(v) : null);
  return { balance: n(d?.balance), partner: n(d?.partner_balance) };
};

/** Все прокси аккаунта (до 2000 на страницу, по `next`). Удалённые не берём. */
export async function plProxies(key: string): Promise<PlProxy[]> {
  const out: PlProxy[] = [];
  for (let offset = 0; offset < 20_000; offset += 2000) {
    const d = await call<{ count?: number; results?: PlProxy[] }>(key, "GET", "proxies/", [["limit", 2000], ["offset", offset], ["status", "exclude_deleted"]]);
    const list = Array.isArray(d?.results) ? d.results : [];
    out.push(...list);
    if (list.length < 2000 || out.length >= (d.count ?? 0)) break;
  }
  return out;
}

export const plRenew = (key: string, proxyId: number, period: number) =>
  call<PlProxy[]>(key, "POST", "renew/", [["proxies", proxyId], ["period", period]]);

/** Тип новой покупки по старому прокси: IPv6 → ipv6, общий → shared_ipv4, иначе выделенный IPv4. */
export function plOrderType(p: Pick<PlProxy, "type" | "ip_version">): string {
  if (p.ip_version === 6) return "ipv6";
  return /^(2|shared)$/i.test(String(p.type)) ? "shared_ipv4" : "dedicated_ipv4";
}

export async function plOrderAmount(key: string, type: string, country: string, period: number): Promise<number | null> {
  const d = await call<Record<string, unknown>>(key, "POST", "new-order-amount/", [["type", type], ["country", country], ["period", period], ["quantity", 1]]);
  const v = d?.amount ?? d?.price ?? d?.total ?? d?.sum;
  return typeof v === "number" ? v : typeof v === "string" && Number.isFinite(Number(v)) ? Number(v) : null;
}

export async function plNewOrder(key: string, type: string, country: string, period: number): Promise<PlProxy> {
  const d = await call<PlProxy[] | { results?: PlProxy[] }>(key, "POST", "new-order/", [["type", type], ["country", country], ["period", period], ["quantity", 1]]);
  const list = Array.isArray(d) ? d : Array.isArray(d?.results) ? d.results : [];
  if (!list[0]?.ip) throw new ProxylineError("Proxyline принял заказ, но не вернул новый прокси — проверьте заказы в кабинете Proxyline");
  return list[0];
}

/**
 * Живая проверка прокси с нашего сервера: HTTP-прокси с логином → https://api.ipify.org. true — прокси пропускает трафик.
 * Это не то же самое, что проверка Dolphin с ПК, но мёртвый прокси видно и отсюда.
 */
export async function plAlive(p: Pick<PlProxy, "ip" | "port_http" | "username" | "password">, timeoutMs = 15_000): Promise<{ ok: boolean; note: string }> {
  const agent = new ProxyAgent({ uri: `http://${p.ip}:${p.port_http}`, token: `Basic ${Buffer.from(`${p.username}:${p.password}`).toString("base64")}` });
  try {
    const r = await ufetch("https://api.ipify.org?format=json", { dispatcher: agent, signal: AbortSignal.timeout(timeoutMs) });
    const t = await r.text();
    return r.ok ? { ok: true, note: `ответил, внешний IP ${t.match(/"ip"\s*:\s*"([^"]+)"/)?.[1] ?? "?"}` } : { ok: false, note: `HTTP ${r.status}` };
  } catch (e) {
    const c = e as { message?: string; cause?: { message?: string; code?: string } };
    return { ok: false, note: (c.cause?.code ?? c.cause?.message ?? c.message ?? String(e)).slice(0, 120) };
  } finally {
    void agent.close().catch(() => null);
  }
}

// ───────── ключи команд ─────────

/** Активные командные ключи Proxyline со страницы «Ключи»: команда → ключ (самый ранний, если их несколько). */
export async function proxyKeyRows(teamIds?: string[]): Promise<Array<{ teamId: string; keyId: string; label: string; hint: string; secretEnc: string }>> {
  const keys = await prisma.apiKey.findMany({
    where: { provider: { slug: "proxyline" }, status: "ACTIVE", teamId: teamIds ? { in: teamIds } : { not: null } },
    orderBy: { createdAt: "asc" }, select: { id: true, teamId: true, label: true, secretHint: true, secretEnc: true },
  });
  const seen = new Set<string>();
  return keys.filter((k) => k.teamId && !seen.has(k.teamId) && !!seen.add(k.teamId)).map((k) => ({ teamId: k.teamId!, keyId: k.id, label: k.label, hint: k.secretHint, secretEnc: k.secretEnc }));
}

export async function teamProxyKey(teamId: string | null | undefined): Promise<string | null> {
  if (!teamId) return null;
  const [k] = await proxyKeyRows([teamId]);
  if (k) { try { return decryptSecret(k.secretEnc); } catch { return null; } }
  // Ключ, введённый в «Настройках» заливки до переноса на страницу «Ключи».
  const old = await prisma.uplProxyKey.findUnique({ where: { teamId }, select: { keyEnc: true } });
  if (!old?.keyEnc) return null;
  try { return decryptSecret(old.keyEnc); } catch { return null; }
}

/** Команды, у которых есть ключ Proxyline (страница «Ключи» или старый ввод в настройках заливки). */
export async function proxyTeamIds(teamIds?: string[]): Promise<string[]> {
  const [keys, old] = await Promise.all([
    proxyKeyRows(teamIds),
    prisma.uplProxyKey.findMany({ where: { keyEnc: { not: null }, ...(teamIds ? { teamId: { in: teamIds } } : {}) }, select: { teamId: true } }),
  ]);
  return [...new Set([...keys.map((k) => k.teamId), ...old.map((o) => o.teamId)])];
}

/** Список прокси аккаунта — кэш на 5 минут (лимит 50 запросов в минуту). */
const listCache = new Map<string, { at: number; list: PlProxy[] }>();
export async function teamProxies(teamId: string, force = false): Promise<PlProxy[] | null> {
  const key = await teamProxyKey(teamId);
  if (!key) return null;
  const hit = listCache.get(teamId);
  if (!force && hit && Date.now() - hit.at < 5 * 60_000) return hit.list;
  const list = await plProxies(key);
  listCache.set(teamId, { at: Date.now(), list });
  return list;
}
export const forgetTeamProxies = (teamId: string) => listCache.delete(teamId);

/** Баланс команды с кэшем 5 минут; результат пишется в UplProxyKey (видно на «Настройках» и в шапке). */
const balCache = new Map<string, { at: number; value: { balance: number | null; note: string | null } }>();
export async function teamProxyBalance(teamId: string, force = false): Promise<{ balance: number | null; note: string | null } | null> {
  const key = await teamProxyKey(teamId);
  if (!key) return null;
  const hit = balCache.get(teamId);
  if (!force && hit && Date.now() - hit.at < 5 * 60_000) return hit.value;
  let value: { balance: number | null; note: string | null };
  try {
    const b = await plBalance(key);
    value = { balance: b.balance, note: b.balance == null ? "Proxyline не вернул баланс" : null };
    if (b.balance != null) await prisma.uplProxyKey.upsert({ where: { teamId }, update: { balance: b.balance, balanceAt: new Date(), lastError: null }, create: { teamId, balance: b.balance, balanceAt: new Date() } }).catch(() => null);
  } catch (e) {
    value = { balance: null, note: e instanceof Error ? e.message : String(e) };
    await prisma.uplProxyKey.upsert({ where: { teamId }, update: { lastError: value.note!.slice(0, 255) }, create: { teamId, lastError: value.note!.slice(0, 255) } }).catch(() => null);
  }
  balCache.set(teamId, { at: Date.now(), value });
  return value;
}
export const forgetTeamBalance = (teamId: string) => balCache.delete(teamId);
