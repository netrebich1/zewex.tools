import { prisma } from "@/lib/db";
import { decryptSecret, encryptSecret } from "@/lib/crypto";
import type { Prisma } from "@prisma/client";

/**
 * Whoop, официальный API v2 (developer.whoop.com). Владелец заводит своё приложение, вставляет Client ID и Secret
 * в «Здоровье → Настройки» и один раз входит в Whoop. Дальше воркер сам забирает сутки, восстановление, сон и тренировки.
 * Refresh-токен у Whoop одноразовый: обновляет его только воркер (один процесс), веб лишь просит «забери сейчас».
 */

const AUTH_URL = "https://api.prod.whoop.com/oauth/oauth2/auth";
const TOKEN_URL = "https://api.prod.whoop.com/oauth/oauth2/token";
const API = "https://api.prod.whoop.com/developer";
export const WHOOP_SCOPES = "offline read:recovery read:cycles read:workout read:sleep read:profile read:body_measurement";

export function whoopRedirectUri(): string {
  return `${(process.env.APP_URL || "https://zewex.tools").replace(/\/$/, "")}/api/health/whoop/callback`;
}

export function whoopAuthUrl(clientId: string, state: string): string {
  return `${AUTH_URL}?${new URLSearchParams({ response_type: "code", client_id: clientId, redirect_uri: whoopRedirectUri(), scope: WHOOP_SCOPES, state })}`;
}

type Tokens = { access_token?: string; refresh_token?: string; expires_in?: number; error?: string; error_description?: string; error_hint?: string };

async function tokenCall(body: Record<string, string>): Promise<{ access: string; refresh: string | null; expiresAt: Date }> {
  const res = await fetch(TOKEN_URL, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(body), signal: AbortSignal.timeout(30_000) });
  const j = (await res.json().catch(() => ({}))) as Tokens;
  if (!res.ok || !j.access_token) throw new Error(`Whoop не выдал доступ (${res.status}): ${j.error_description || j.error_hint || j.error || "нет ответа"}`);
  return { access: j.access_token, refresh: j.refresh_token ?? null, expiresAt: new Date(Date.now() + ((j.expires_in ?? 3600) - 120) * 1000) };
}

/** Обмен кода на токены после входа владельца. Вызывается из /api/health/whoop/callback. */
export async function whoopExchange(code: string): Promise<void> {
  const s = await prisma.hlSettings.findUniqueOrThrow({ where: { id: "main" } });
  if (!s.whoopClientId || !s.whoopSecretEnc) throw new Error("Сначала сохраните Client ID и Client Secret приложения Whoop");
  const t = await tokenCall({ grant_type: "authorization_code", code, client_id: s.whoopClientId, client_secret: decryptSecret(s.whoopSecretEnc), redirect_uri: whoopRedirectUri() });
  if (!t.refresh) throw new Error("Whoop не выдал постоянный доступ (refresh token). Проверьте, что вход запрошен с правом offline.");
  await prisma.hlSettings.update({
    where: { id: "main" },
    data: { whoopAccessEnc: encryptSecret(t.access), whoopRefreshEnc: encryptSecret(t.refresh), whoopExpiresAt: t.expiresAt, whoopState: null, whoopError: null, whoopSyncedAt: null, whoopFullDone: false },
  });
}

async function accessToken(): Promise<string> {
  const s = await prisma.hlSettings.findUniqueOrThrow({ where: { id: "main" } });
  if (!s.whoopClientId || !s.whoopSecretEnc || !s.whoopRefreshEnc) throw new Error("Whoop не подключён");
  if (s.whoopAccessEnc && s.whoopExpiresAt && s.whoopExpiresAt.getTime() > Date.now()) return decryptSecret(s.whoopAccessEnc);
  const t = await tokenCall({ grant_type: "refresh_token", refresh_token: decryptSecret(s.whoopRefreshEnc), client_id: s.whoopClientId, client_secret: decryptSecret(s.whoopSecretEnc), scope: "offline" });
  await prisma.hlSettings.update({
    where: { id: "main" },
    data: { whoopAccessEnc: encryptSecret(t.access), whoopExpiresAt: t.expiresAt, ...(t.refresh ? { whoopRefreshEnc: encryptSecret(t.refresh) } : {}) },
  });
  return t.access;
}

type Rec = Record<string, unknown>;
const obj = (v: unknown): Rec => (v && typeof v === "object" ? (v as Rec) : {});
const numv = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const intv = (v: unknown): number | null => { const x = numv(v); return x == null ? null : Math.round(x); };
const kcalOf = (kj: unknown): number | null => { const x = numv(kj); return x == null ? null : Math.round(x / 4.184); };

/** Местная дата записи: время + смещение пояса из самой записи ("+02:00"). */
function localDay(iso: string, offset: unknown, plusHours = 0): string {
  const m = /^([+-])(\d{2}):?(\d{2})$/.exec(typeof offset === "string" ? offset : "");
  const off = m ? (m[1] === "-" ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3])) : 0;
  return new Date(new Date(iso).getTime() + (off + plusHours * 60) * 60_000).toISOString().slice(0, 10);
}

async function collection(token: string, path: string, start: Date | null, maxPages: number): Promise<Rec[]> {
  const out: Rec[] = [];
  let next: string | null = null;
  for (let page = 0; page < maxPages; page++) {
    const q = new URLSearchParams({ limit: "25" });
    if (start) q.set("start", start.toISOString());
    if (next) q.set("nextToken", next);
    const res = await fetch(`${API}${path}?${q}`, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(30_000) });
    if (res.status === 429) { await sleep(20_000); page--; continue; }
    if (!res.ok) throw new Error(`Whoop ${path}: ответ ${res.status}`);
    const j = (await res.json()) as { records?: Rec[]; next_token?: string | null };
    out.push(...(j.records ?? []));
    next = j.next_token || null;
    if (!next) break;
    await sleep(700);
  }
  return out;
}

export type WhoopSyncResult = { cycles: number; recoveries: number; sleeps: number; workouts: number; full: boolean };

/**
 * Забрать данные. Первый раз — всю историю, потом — последние 10 дней (Whoop досчитывает и правит свежие записи).
 * Зовёт только воркер.
 */
export async function whoopSync(): Promise<WhoopSyncResult> {
  const s = await prisma.hlSettings.findUniqueOrThrow({ where: { id: "main" } });
  const full = !s.whoopFullDone;
  const start = full ? null : new Date(Date.now() - 10 * 86_400_000);
  const maxPages = full ? 200 : 4;
  const token = await accessToken();

  const cycles = await collection(token, "/v2/cycle", start, maxPages);
  const cycleDay = new Map<string, string>();
  for (const c of cycles) {
    const sc = obj(c.score);
    const day = localDay(String(c.start), c.timezone_offset, 12);
    cycleDay.set(String(c.id), day);
    await save(`cycle:${c.id}`, { kind: "cycle", day, start: new Date(String(c.start)), end: c.end ? new Date(String(c.end)) : null, scored: c.score_state === "SCORED", strain: numv(sc.strain), avgHr: intv(sc.average_heart_rate), maxHr: intv(sc.max_heart_rate), kcal: kcalOf(sc.kilojoule), data: c as Prisma.InputJsonValue });
  }

  const sleeps = await collection(token, "/v2/activity/sleep", start, maxPages);
  for (const sl of sleeps) {
    const sc = obj(sl.score);
    const st = obj(sc.stage_summary);
    const asleep = (numv(st.total_light_sleep_time_milli) ?? 0) + (numv(st.total_slow_wave_sleep_time_milli) ?? 0) + (numv(st.total_rem_sleep_time_milli) ?? 0);
    const end = sl.end ? String(sl.end) : String(sl.start);
    await save(`sleep:${sl.id}`, { kind: "sleep", day: localDay(end, sl.timezone_offset), start: new Date(String(sl.start)), end: sl.end ? new Date(String(sl.end)) : null, scored: sl.score_state === "SCORED", sleepMin: asleep ? Math.round(asleep / 60_000) : null, sleepPerf: intv(sc.sleep_performance_percentage), nap: sl.nap === true, data: sl as Prisma.InputJsonValue });
  }

  const recoveries = await collection(token, "/v2/recovery", start, maxPages);
  for (const r of recoveries) {
    const sc = obj(r.score);
    const cid = String(r.cycle_id);
    const known = cycleDay.get(cid) ?? (await prisma.hlWhoop.findUnique({ where: { id: `cycle:${cid}` }, select: { day: true } }))?.day;
    const at = String(r.created_at ?? new Date().toISOString());
    await save(`recovery:${cid}`, { kind: "recovery", day: known ?? at.slice(0, 10), start: new Date(at), end: null, scored: r.score_state === "SCORED", recovery: intv(sc.recovery_score), hrv: numv(sc.hrv_rmssd_milli), rhr: intv(sc.resting_heart_rate), data: r as Prisma.InputJsonValue });
  }

  const workouts = await collection(token, "/v2/activity/workout", start, maxPages);
  for (const w of workouts) {
    const sc = obj(w.score);
    await save(`workout:${w.id}`, { kind: "workout", day: localDay(String(w.start), w.timezone_offset), start: new Date(String(w.start)), end: w.end ? new Date(String(w.end)) : null, scored: w.score_state === "SCORED", strain: numv(sc.strain), sport: w.sport_name ? String(w.sport_name).slice(0, 60) : null, avgHr: intv(sc.average_heart_rate), maxHr: intv(sc.max_heart_rate), kcal: kcalOf(sc.kilojoule), data: w as Prisma.InputJsonValue });
  }

  // Замеры тела (рост, вес, максимальный пульс): Whoop отдаёт только текущие, поэтому копим по одной записи в день.
  try {
    const res = await fetch(`${API}/v2/user/measurement/body`, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(30_000) });
    if (res.ok) {
      const b = (await res.json()) as Rec;
      const today = new Intl.DateTimeFormat("en-CA", { timeZone: s.tz || "Europe/Kyiv" }).format(new Date());
      await save(`body:${today}`, { kind: "body", day: today, start: new Date(), end: null, scored: true, maxHr: intv(b.max_heart_rate), data: b as Prisma.InputJsonValue });
    }
  } catch { /* замеры не критичны: остальное уже сохранено */ }

  await prisma.hlSettings.update({ where: { id: "main" }, data: { whoopSyncedAt: new Date(), whoopFullDone: true, whoopError: null } });
  return { cycles: cycles.length, recoveries: recoveries.length, sleeps: sleeps.length, workouts: workouts.length, full };
}

type Row = Omit<Prisma.HlWhoopCreateInput, "id">;
async function save(id: string, row: Row) {
  await prisma.hlWhoop.upsert({ where: { id }, create: { id, ...row }, update: row });
}

/** Проход воркера: забрать, если подключено и прошло больше двух часов (или попросили «сейчас»). */
export async function whoopTick(): Promise<WhoopSyncResult | null> {
  const s = await prisma.hlSettings.findUnique({ where: { id: "main" } });
  if (!s?.whoopRefreshEnc) return null;
  if (s.whoopSyncedAt && Date.now() - s.whoopSyncedAt.getTime() < 2 * 3600_000) return null;
  try {
    return await whoopSync();
  } catch (e) {
    // Отметка времени ставится и при ошибке: повтор через два часа, а не на каждом проходе.
    await prisma.hlSettings.update({ where: { id: "main" }, data: { whoopSyncedAt: new Date(), whoopError: (e instanceof Error ? e.message : String(e)).slice(0, 1000) } }).catch(() => {});
    throw e;
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
