/**
 * DeepL Keys: реестр ключей DeepL с метками, проверка и автозамена на сайтах, закономерности блокировок.
 *
 * Ключи живут на сайтах в плагине «ZFX DeepL Keys» (wp-plugins/zfx-deepl-keys, версия 3.4+). Портал сам в DeepL
 * не ходит: и проверка, и замена идут через REST плагина, то есть с IP сервера сайтов — того же, с которого ключи
 * и так работают. Доступ — логин и Application Password сайта из раздела «Сайты» (нужен администратор WP).
 *
 * Резерв — рабочие ключи реестра, которые сейчас не стоят ни на одном сайте. Заблокированный ключ на сайте
 * меняется на самый старый ключ резерва; резерв пуст — сайт не трогаем и пишем в журнал.
 */
import { createHash } from "crypto";
import { prisma } from "@/lib/db";
import { decryptSecret, encryptSecret } from "@/lib/crypto";
import { normalizeBaseUrl } from "@/lib/pins/wp/client";
import { deeplHint, mapLimit } from "./deepl";

export type SiteKeyState = { key: string; status: string; until: number; checked: number; last_ok: number; count: number | null; limit: number | null; note: string };
type StatePayload = { version: string; site: string; time: number; keys: SiteKeyState[]; rejected?: string[] };
export type ProbeRow = { key: string; status: "ok" | "quota" | "invalid" | "error"; code: number; note: string; count?: number; limit?: number };

type Creds = { baseUrl: string; username: string; appPassword: string };

export const keyHash = (secret: string) => createHash("sha256").update(secret.trim().toLowerCase()).digest("hex");
export const domainOf = (baseUrl: string) => baseUrl.replace(/^https?:\/\//i, "").replace(/^www\./i, "").replace(/\/.*$/, "").toLowerCase();

async function creds(accessId: string): Promise<Creds> {
  const a = await prisma.siteAccess.findUnique({ where: { id: accessId }, select: { name: true, baseUrl: true, username: true, appPasswordEnc: true } });
  if (!a) throw new Error("сайта больше нет в разделе «Сайты»");
  if (!a.username || !a.appPasswordEnc) throw new Error("в разделе «Сайты» не заполнены логин и Application Password");
  return { baseUrl: a.baseUrl, username: a.username, appPassword: decryptSecret(a.appPasswordEnc) };
}

/** Запрос к REST плагина. 404 на маршруте — плагина нет или он старее 3.4. */
async function plugin<T>(c: Creds, path: string, body?: unknown, timeoutMs = 60_000): Promise<T> {
  const res = await fetch(`${normalizeBaseUrl(c.baseUrl)}/wp-json/zfx-deepl/v1${path}`, {
    method: body ? "POST" : "GET",
    headers: {
      Authorization: `Basic ${Buffer.from(`${c.username}:${c.appPassword}`, "utf8").toString("base64")}`,
      Accept: "application/json",
      "User-Agent": "ZewexDeeplKeys/1.0 (+https://zewex.tools)",
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(timeoutMs),
    cache: "no-store",
  });
  const text = await res.text();
  if (res.ok) {
    try {
      return JSON.parse(text) as T;
    } catch {
      throw new Error("сайт ответил не JSON (кеш или защита перед сайтом)");
    }
  }
  let code = "";
  let data: unknown = null;
  try {
    const j = JSON.parse(text) as { code?: string; data?: unknown };
    code = j.code ?? "";
    data = j.data ?? null;
  } catch {
    /* не JSON */
  }
  if (res.status === 404 && code === "rest_no_route") throw Object.assign(new Error("плагин «DeepL ключі» не установлен или старее версии 3.4"), { noPlugin: true });
  if (res.status === 401 || res.status === 403) throw new Error(`сайт не пустил (${res.status}): нужен логин администратора и действующий Application Password в разделе «Сайты»`);
  throw Object.assign(new Error(`сайт ответил ${res.status}${code ? ` (${code})` : ""}`), { code, data });
}

/* ───────────────────────── Реестр ───────────────────────── */

const now = () => new Date();

export type SeenEvent = { type: string; keyId: string | null; domain: string | null; note: string | null };
let seen: SeenEvent[] | null = null;

/** Выполнить fn и вернуть события журнала, записанные за это время (для сообщения в бот). */
export async function withEvents<T>(fn: () => Promise<T>): Promise<{ result: T; events: SeenEvent[] }> {
  const events: SeenEvent[] = [];
  seen = events;
  try {
    return { result: await fn(), events };
  } finally {
    seen = null;
  }
}

export async function logEvent(type: string, e: { keyId?: string | null; accessId?: string | null; domain?: string | null; note?: string | null; at?: Date } = {}): Promise<void> {
  seen?.push({ type, keyId: e.keyId ?? null, domain: e.domain ?? null, note: e.note ?? null });
  await prisma.deeplKeyEvent.create({ data: { type, keyId: e.keyId ?? null, accessId: e.accessId ?? null, domain: e.domain ?? null, note: e.note?.slice(0, 1000) ?? null, ...(e.at ? { at: e.at } : {}) } }).catch(() => {});
}

/** Старым строкам (до 29.12.2026) дописать отпечаток ключа. */
async function backfillHashes(): Promise<void> {
  const rows = await prisma.deeplKey.findMany({ where: { secretHash: null }, select: { id: true, secretEnc: true } });
  for (const r of rows) {
    try {
      await prisma.deeplKey.update({ where: { id: r.id }, data: { secretHash: keyHash(decryptSecret(r.secretEnc)) } });
    } catch {
      /* не расшифровался — строка останется без отпечатка */
    }
  }
}

/** Ключ реестра по секрету; нет — завести как найденный на сайте (время регистрации неизвестно). */
async function ensureKey(secret: string, domain: string, accessId: string): Promise<{ id: string; created: boolean }> {
  const hash = keyHash(secret);
  const found = await prisma.deeplKey.findFirst({ where: { secretHash: hash }, orderBy: { createdAt: "asc" }, select: { id: true, deletedAt: true } });
  if (found) {
    if (found.deletedAt) await prisma.deeplKey.update({ where: { id: found.id }, data: { deletedAt: null } });
    return { id: found.id, created: false };
  }
  const k = await prisma.deeplKey.create({
    data: {
      label: `DeepL ${secret.endsWith(":fx") ? "Free" : "Pro"} ${deeplHint(secret)}`,
      secretEnc: encryptSecret(secret),
      secretHash: hash,
      hint: deeplHint(secret),
      source: "site",
      // Этот реестр в переводе статей не участвует: лимит и расход берутся из DeepL как есть.
      charLimit: null,
      limitManual: false,
    },
    select: { id: true },
  });
  await logEvent("found", { keyId: k.id, accessId, domain, note: "ключ уже стоял на сайте; когда он заведён, порталу неизвестно" });
  return { id: k.id, created: true };
}

/** Записать в реестр то, что про ключ сказал DeepL. at — когда это стало известно. */
async function applyStatus(keyId: string, status: string, at: Date, info: { count?: number | null; limit?: number | null; note?: string; domain?: string | null; accessId?: string | null }): Promise<void> {
  const k = await prisma.deeplKey.findUnique({ where: { id: keyId }, select: { deadAt: true, deadReason: true, isActive: true, lastCheckedAt: true } });
  if (!k) return;
  const usage = { ...(typeof info.count === "number" ? { charUsed: info.count } : {}), ...(typeof info.limit === "number" && info.limit > 0 ? { charLimit: info.limit } : {}) };
  const base = { lastCheckedAt: now(), usageAt: now() };
  const where = { domain: info.domain ?? null, accessId: info.accessId ?? null };
  if (status === "invalid") {
    const first = k.deadReason !== "rejected";
    await prisma.deeplKey.update({
      where: { id: keyId },
      data: { ...base, isActive: false, lastCheckOk: false, lastCheckNote: `DeepL отклонил ключ (403)${info.note && info.note !== "HTTP 403" ? `: ${info.note}` : ""}`.slice(0, 500), ...(first ? { deadAt: at, deadReason: "rejected", deadExact: !!k.lastCheckedAt } : {}) },
    });
    if (first) await logEvent("blocked", { keyId, ...where, at, note: k.lastCheckedAt ? "DeepL отклонил ключ (403)" : "DeepL отклонил ключ (403) уже при первой проверке: когда именно заблокирован, неизвестно" });
  } else if (status === "quota") {
    const first = !k.deadAt;
    await prisma.deeplKey.update({
      where: { id: keyId },
      data: { ...base, ...usage, lastCheckOk: true, lastCheckNote: "ключ рабочий, но лимит символов исчерпан", ...(first ? { deadAt: at, deadReason: "exhausted" } : {}) },
    });
    if (first) await logEvent("quota", { keyId, ...where, at, note: "лимит символов исчерпан" });
  } else if (status === "ok" || status === "new") {
    const revived = !!k.deadAt;
    await prisma.deeplKey.update({
      where: { id: keyId },
      data: { ...(status === "ok" ? base : {}), ...usage, isActive: true, lastError: null, ...(status === "ok" ? { lastCheckOk: true, lastCheckNote: "ключ работает" } : {}), ...(revived ? { deadAt: null, deadReason: null, deadExact: true } : {}) },
    });
    if (revived) await logEvent("revived", { keyId, ...where, note: k.deadReason === "rejected" ? "DeepL снова принимает ключ" : "лимит обновился, ключ снова работает" });
  } else {
    await prisma.deeplKey.update({ where: { id: keyId }, data: { lastCheckedAt: now(), lastCheckOk: false, lastCheckNote: `не удалось проверить: ${info.note || status}`.slice(0, 500) } });
  }
}

/** Резерв: рабочие ключи, которые не стоят ни на одном сайте. Самые старые — первыми. */
export async function reserveKeys(take?: number): Promise<{ id: string; secretEnc: string; hint: string }[]> {
  return prisma.deeplKey.findMany({
    where: { deletedAt: null, isActive: true, deadAt: null, reserveOk: true, sites: { none: { removedAt: null } } },
    orderBy: { createdAt: "asc" },
    select: { id: true, secretEnc: true, hint: true },
    ...(take ? { take } : {}),
  });
}

/* ───────────────────────── Сайты ───────────────────────── */

/** Найти сайты с плагином среди украинских сайтов раздела «Сайты» (домен на .ua), которых ещё нет в списке. */
export async function discoverSites(): Promise<{ added: string[]; checked: number }> {
  const known = new Set((await prisma.deeplSite.findMany({ select: { accessId: true } })).map((s) => s.accessId));
  const rows = (await prisma.siteAccess.findMany({ where: { kind: "wordpress" }, select: { id: true, baseUrl: true, username: true, appPasswordEnc: true } }))
    .filter((r) => !known.has(r.id) && r.username && r.appPasswordEnc && /\.ua$/.test(domainOf(r.baseUrl)));
  const added: string[] = [];
  const seen = new Set<string>();
  await mapLimit(rows, 6, async (r) => {
    const domain = domainOf(r.baseUrl);
    if (seen.has(domain)) return;
    seen.add(domain);
    try {
      const st = await plugin<StatePayload>({ baseUrl: r.baseUrl, username: r.username, appPassword: decryptSecret(r.appPasswordEnc) }, "/state", undefined, 20_000);
      if (!st?.version) return;
      await prisma.deeplSite.create({ data: { accessId: r.id, domain, plugin: st.version } });
      added.push(domain);
    } catch {
      /* плагина нет или сайт не ответил — попробуем при следующем поиске */
    }
  });
  return { added: added.sort(), checked: rows.length };
}

export type SyncResult = { domain: string; ok: boolean; note: string; replaced: number; noReserve: number };
/** borrowed — общие ключи на этом сайте (секреты): поставлены порталом с другого сайта, в норму «своих» не входят. */
type SiteRead = { accessId: string; domain: string; target: number; c: Creds; st: StatePayload; borrowed: Set<string> };
type Fresh = { id: string; secretEnc: string; hint: string };

const isWorking = (k: SiteKeyState) => k.status === "ok" || k.status === "new";
const workingOf = (r: SiteRead) => r.st.keys.filter(isWorking).length;
/** Свои рабочие ключи: без общих. По ним считается норма и раздаётся резерв. */
const ownOf = (r: SiteRead) => r.st.keys.filter((k) => isWorking(k) && !r.borrowed.has(k.key)).length;
const freeOf = (k: SiteKeyState) => Math.max(0, (k.limit ?? 500_000) - (k.count ?? 0));

/** Общие ключи (при пустом резерве): до скольких рабочих доводим сайт и на скольких сайтах может стоять один ключ. */
export const SHARE_FLOOR = 2;
export const SHARE_MAX_SITES = 2;
/** Сайт с известным расходом, которому запаса символов хватит меньше чем на столько дней, тоже получает общий ключ. */
export const SHARE_DAYS = 3;

const kyivDay = (d: Date) => d.toLocaleDateString("sv-SE", { timeZone: "Europe/Kyiv" });

/** Расход символов в день по сайтам за последние 7 дней (нужно хотя бы 2 дня записей, иначе расхода «не знаем»). */
export async function sitePace(): Promise<Map<string, number>> {
  const from = kyivDay(new Date(Date.now() - 7 * 86_400_000));
  const rows = await prisma.deeplSiteDay.findMany({ where: { day: { gte: from } }, select: { accessId: true, day: true, chars: true } });
  const by = new Map<string, { sum: number; days: Set<string> }>();
  for (const r of rows) {
    const x = by.get(r.accessId) ?? { sum: 0, days: new Set<string>() };
    x.sum += r.chars;
    x.days.add(r.day);
    by.set(r.accessId, x);
  }
  const out = new Map<string, number>();
  for (const [id, x] of by) if (x.days.size >= 2) out.set(id, x.sum / x.days.size);
  return out;
}

/** Норма рабочих ключей на сайте: один в работе плюс запасные (у активно наполняемых сайтов запасных больше). */
export function targetFor(site: { spare: number | null; active: boolean }, s: { spareDefault: number; spareActive: number }): number {
  return 1 + Math.max(0, site.spare ?? (site.active ? s.spareActive : s.spareDefault));
}

/** Отразить ответ сайта в реестре: связи «ключ стоит на сайте», состояние ключей. */
async function absorb(site: { accessId: string; domain: string }, st: StatePayload, installedByPortal: Set<string>, shared: Set<string> = new Set()): Promise<void> {
  const open = await prisma.deeplKeySite.findMany({ where: { accessId: site.accessId, removedAt: null }, select: { id: true, keyId: true, charUsed: true } });
  const openByKey = new Map(open.map((l) => [l.keyId, l.id]));
  const usedBefore = new Map(open.map((l) => [l.keyId, l.charUsed]));
  let spent = 0;
  for (const row of st.keys) {
    const { id: keyId } = await ensureKey(row.key, site.domain, site.accessId);
    const data = { status: row.status, charUsed: row.count ?? undefined, charLimit: row.limit ?? undefined, checkedAt: row.checked ? new Date(row.checked * 1000) : undefined };
    const linkId = openByKey.get(keyId);
    if (linkId) {
      const before = usedBefore.get(keyId);
      if (typeof before === "number" && typeof row.count === "number" && row.count > before) spent += row.count - before;
      await prisma.deeplKeySite.update({ where: { id: linkId }, data });
      openByKey.delete(keyId);
    } else {
      const byPortal = installedByPortal.has(row.key);
      const byShare = shared.has(row.key);
      await prisma.deeplKeySite.create({ data: { keyId, accessId: site.accessId, domain: site.domain, installedBy: byShare ? "shared" : byPortal ? "portal" : "found", ...data } });
      if (byShare) {
        const also = await prisma.deeplKeySite.findMany({ where: { keyId, removedAt: null, accessId: { not: site.accessId } }, select: { domain: true } });
        await logEvent("shared", { keyId, ...site, note: `резерв пуст: поставлен общий ключ, он же остаётся на ${also.map((a) => a.domain).join(", ") || "другом сайте"}` });
      } else if (byPortal) await logEvent("installed", { keyId, ...site, note: "поставлен порталом из резерва" });
    }
    // Момент блокировки: плагин ставит отметку в ту секунду, когда DeepL ответил 403 на перевод или проверку.
    const at = row.status === "invalid" || row.status === "quota" ? (row.checked ? new Date(row.checked * 1000) : now()) : now();
    await applyStatus(keyId, row.status, at, { count: row.count, limit: row.limit, note: row.note, ...site });
  }
  if (spent > 0) {
    const day = kyivDay(now());
    await prisma.deeplSiteDay.upsert({ where: { accessId_day: { accessId: site.accessId, day } }, update: { chars: { increment: spent } }, create: { accessId: site.accessId, day, chars: spent } }).catch(() => {});
  }
  // Связи, которых на сайте больше нет: ключ убрали руками на сайте (снятые порталом закрыты раньше как «заменён»).
  for (const [keyId, linkId] of openByKey) {
    await prisma.deeplKeySite.update({ where: { id: linkId }, data: { removedAt: now(), removeReason: "gone" } });
    await logEvent("removed", { keyId, ...site, note: "ключа больше нет в списке на сайте (убран не порталом)" });
  }
}

/** Прочитать сайт: плагин проверяет свои ключи в DeepL, состояние пишется в реестр. */
async function readSite(accessId: string, settings: { spareDefault: number; spareActive: number }): Promise<SiteRead> {
  const site = await prisma.deeplSite.findUnique({ where: { accessId } });
  if (!site) throw new Error("Сайт не найден в списке DeepL Keys");
  const c = await creds(accessId);
  const st = await plugin<StatePayload>(c, "/state?check=1", undefined, 150_000);
  await absorb({ accessId, domain: site.domain }, st, new Set());
  const lent = await prisma.deeplKeySite.findMany({ where: { accessId, removedAt: null, installedBy: "shared" }, select: { key: { select: { secretEnc: true } } } });
  const borrowed = new Set<string>();
  for (const l of lent) {
    try { borrowed.add(decryptSecret(l.key.secretEnc).trim()); } catch { /* не расшифровался */ }
  }
  return { accessId, domain: site.domain, target: targetFor(site, settings), c, st, borrowed };
}

/**
 * Записать на сайт новый список: заблокированные ключи снять, ключи из резерва (fresh) добавить.
 * Заблокированный ключ не снимается, только если он последний в списке и заменить его нечем (пустой список плагин не примет).
 */
async function applySite(r: SiteRead, fresh: Fresh[], opts: { share?: boolean; drop?: Set<string> } = {}): Promise<{ placed: number; removed: number }> {
  const ref = { accessId: r.accessId, domain: r.domain };
  const freshSecrets = fresh.map((k) => decryptSecret(k.secretEnc).trim());
  const drop = opts.drop ?? new Set<string>();
  const stay = r.st.keys.filter((k) => k.status !== "invalid" && !drop.has(k.key));
  // Рабочие первыми (плагин берёт первый рабочий по списку), затем новые из резерва, исчерпанные — в конце.
  const list = [...stay.filter((k) => k.status !== "quota").map((k) => k.key), ...freshSecrets, ...stay.filter((k) => k.status === "quota").map((k) => k.key)];
  if (!list.length || (!fresh.length && stay.length === r.st.keys.length)) return { placed: 0, removed: 0 };
  let next: StatePayload;
  try {
    next = await plugin<StatePayload>(r.c, "/keys", { keys: list }, 150_000);
  } catch (e) {
    const err = e as { code?: string; data?: { rejected?: string[] } };
    if (err.code !== "zfx_all_rejected") throw e;
    // DeepL отклонил все новые ключи, а других в списке не было: список на сайте не изменился.
    next = { ...r.st, rejected: err.data?.rejected ?? freshSecrets };
  }
  const rejected = new Set(next.rejected ?? []);
  for (const [i, k] of fresh.entries()) {
    if (rejected.has(freshSecrets[i]!)) await applyStatus(k.id, "invalid", now(), { note: "отклонён при постановке на сайт", ...ref });
  }
  const placed = freshSecrets.filter((s) => next.keys.some((k) => k.key === s));
  const after = new Set(next.keys.map((k) => k.key));
  let removed = 0;
  for (const old of r.st.keys.filter((k) => !after.has(k.key))) {
    const key = await prisma.deeplKey.findFirst({ where: { secretHash: keyHash(old.key) }, select: { id: true } });
    if (!key) continue;
    const unshare = drop.has(old.key);
    await prisma.deeplKeySite.updateMany({ where: { keyId: key.id, accessId: r.accessId, removedAt: null }, data: { removedAt: now(), removeReason: unshare ? "unshared" : "replaced" } });
    await logEvent(unshare ? "unshared" : "removed", { keyId: key.id, ...ref, note: unshare ? "общий ключ снят с этого сайта: своих рабочих ключей снова хватает" : "заблокированный ключ снят с сайта порталом" });
    r.borrowed.delete(old.key);
    removed++;
  }
  await absorb(ref, next, opts.share ? new Set() : new Set(placed), opts.share ? new Set(placed) : new Set());
  if (opts.share) for (const x of placed) r.borrowed.add(x);
  r.st = next;
  return { placed: placed.length, removed };
}

async function finishSite(r: SiteRead, res: SyncResult): Promise<void> {
  const k = r.st.keys;
  const working = k.filter(isWorking).length;
  const lent = working - ownOf(r);
  res.noReserve = Math.max(0, r.target - ownOf(r));
  res.note = `ключей ${k.length}: рабочих ${working}${lent ? ` (из них общих ${lent})` : ""} при норме ${r.target}, исчерпано ${k.filter((x) => x.status === "quota").length}, заблокировано ${k.filter((x) => x.status === "invalid").length}${res.replaced ? ` · поставлено из резерва ${res.replaced}` : ""}${res.noReserve ? ` · до нормы не хватает ${res.noReserve}` : ""}`;
  await prisma.deeplSite.update({ where: { accessId: r.accessId }, data: { lastSyncAt: now(), lastSyncOk: true, lastSyncNote: res.note, plugin: r.st.version } });
}

async function failSite(accessId: string, domain: string, e: unknown): Promise<SyncResult> {
  const note = e instanceof Error ? e.message : String(e);
  await prisma.deeplSite.update({ where: { accessId }, data: { lastSyncAt: now(), lastSyncOk: false, lastSyncNote: note.slice(0, 500) } }).catch(() => {});
  await logEvent("sync_error", { accessId, domain, note });
  return { domain, ok: false, note, replaced: 0, noReserve: 0 };
}

/** Обойти один сайт (кнопка «Проверить сейчас»): проверить ключи и, при replace, довести число рабочих до нормы из резерва. */
export async function syncSite(accessId: string, opts: { replace: boolean }): Promise<SyncResult> {
  const site = await prisma.deeplSite.findUnique({ where: { accessId }, select: { domain: true } });
  if (!site) throw new Error("Сайт не найден в списке DeepL Keys");
  try {
    const r = await readSite(accessId, await getSettings());
    const res: SyncResult = { domain: r.domain, ok: true, note: "", replaced: 0, noReserve: 0 };
    if (opts.replace) {
      for (let round = 0; round < 3; round++) {
        const need = Math.max(0, r.target - ownOf(r));
        const fresh = need ? await reserveKeys(need) : [];
        const a = await applySite(r, fresh);
        res.replaced += a.placed;
        if (!fresh.length || a.placed === fresh.length) break;
      }
    }
    await finishSite(r, res);
    return res;
  } catch (e) {
    return failSite(accessId, site.domain, e);
  }
}

/** Сайт, через который можно спросить DeepL про ключи (последний обход прошёл удачно). */
async function probeSite(): Promise<{ accessId: string; domain: string } | null> {
  return prisma.deeplSite.findFirst({ where: { enabled: true, lastSyncOk: true }, orderBy: { lastSyncAt: "desc" }, select: { accessId: true, domain: true } });
}

/** Проверить ключи в DeepL через плагин сайта, ничего не сохраняя. Сайта нет — null. */
export async function probeKeys(secrets: string[]): Promise<{ via: string; rows: Map<string, ProbeRow> } | null> {
  const site = await probeSite();
  if (!site) return null;
  const c = await creds(site.accessId);
  const rows = new Map<string, ProbeRow>();
  for (let i = 0; i < secrets.length; i += 25) {
    const r = await plugin<{ keys: ProbeRow[] }>(c, "/probe", { keys: secrets.slice(i, i + 25) }, 240_000);
    for (const row of r.keys) rows.set(row.key.toLowerCase(), row);
  }
  return { via: site.domain, rows };
}

/** Проверить в DeepL ключи реестра по id (через плагин сайта) и записать итог. Возвращает число ключей по состояниям. */
export async function checkKeys(ids: string[]): Promise<Record<string, number>> {
  const keys = await prisma.deeplKey.findMany({ where: { id: { in: ids } }, select: { id: true, secretEnc: true } });
  const secrets = keys.map((k) => decryptSecret(k.secretEnc).trim());
  const out: Record<string, number> = {};
  const p = keys.length ? await probeKeys(secrets) : null;
  if (!p) return out;
  for (const [i, k] of keys.entries()) {
    const row = p.rows.get(secrets[i]!.toLowerCase());
    const st = row?.status ?? "error";
    out[st] = (out[st] ?? 0) + 1;
    if (row) await applyStatus(k.id, row.status, now(), { count: row.count, limit: row.limit, note: row.note });
  }
  return out;
}

/** Проверить резерв: ключ может быть заблокирован, даже не поработав, — это тоже закономерность. */
async function checkReserve(): Promise<number> {
  const keys = await reserveKeys();
  if (!keys.length) return 0;
  const secrets = keys.map((k) => decryptSecret(k.secretEnc).trim());
  const p = await probeKeys(secrets).catch(() => null);
  if (!p) return 0;
  for (const [i, k] of keys.entries()) {
    const row = p.rows.get(secrets[i]!.toLowerCase());
    if (row) await applyStatus(k.id, row.status, now(), { count: row.count, limit: row.limit, note: row.note });
  }
  return keys.length;
}

let running = false;

/**
 * Полный обход: новые сайты, резерв, чтение всех сайтов, затем раздача резерва.
 * Резерв раздаётся по одному ключу за круг сайту, где рабочих ключей меньше всего (и меньше нормы): так при нехватке
 * резерва сначала получают ключ сайты без рабочих ключей, потом все подтягиваются до 2, до 3 и так далее.
 */
export async function runAll(opts: { replace?: boolean; by: string }): Promise<{ sites: SyncResult[]; added: string[]; note: string }> {
  if (running) throw new Error("Обход уже идёт — дождитесь окончания");
  running = true;
  try {
    const settings = await getSettings();
    const replace = opts.replace ?? settings.autoReplace;
    await backfillHashes();
    const { added } = await discoverSites().catch(() => ({ added: [] as string[] }));
    await checkReserve();
    const sites = await prisma.deeplSite.findMany({ where: { enabled: true }, orderBy: { domain: "asc" }, select: { accessId: true, domain: true } });
    const out: SyncResult[] = [];
    const reads: { r: SiteRead; res: SyncResult }[] = [];
    const pace = await sitePace();
    /** На сколько дней сайту хватит свободных символов; расход неизвестен — считаем по самим символам (меньше запас — раньше в очереди). */
    const daysLeft = (r: SiteRead) => {
      const free = r.st.keys.filter(isWorking).reduce((a, k) => a + freeOf(k), 0);
      const p = pace.get(r.accessId);
      return p && p > 0 ? free / p : 1000 + free / 1_000_000;
    };
    for (const s of sites) {
      try {
        const r = await readSite(s.accessId, settings);
        reads.push({ r, res: { domain: r.domain, ok: true, note: "", replaced: 0, noReserve: 0 } });
      } catch (e) {
        out.push(await failSite(s.accessId, s.domain, e));
      }
    }
    if (replace) {
      // До трёх кругов: ключ резерва, который DeepL отклонил при постановке, заменяется следующим.
      for (let pass = 0; pass < 3; pass++) {
        const reserve = await reserveKeys();
        const plan = new Map<string, Fresh[]>();
        const count = new Map(reads.map(({ r }) => [r.accessId, ownOf(r)]));
        while (reserve.length) {
          // При равном числе ключей первым получает сайт, которому запаса хватит на меньшее число дней.
          const next = reads.map(({ r }) => r).filter((r) => count.get(r.accessId)! < r.target).sort((a, b) => count.get(a.accessId)! - count.get(b.accessId)! || daysLeft(a) - daysLeft(b) || a.domain.localeCompare(b.domain))[0];
          if (!next) break;
          plan.set(next.accessId, [...(plan.get(next.accessId) ?? []), reserve.shift()!]);
          count.set(next.accessId, count.get(next.accessId)! + 1);
        }
        let shortfall = false;
        for (const x of reads) {
          const fresh = plan.get(x.r.accessId) ?? [];
          try {
            const a = await applySite(x.r, fresh);
            x.res.replaced += a.placed;
            if (a.placed < fresh.length) shortfall = true;
          } catch (e) {
            x.res.ok = false;
            x.res.note = e instanceof Error ? e.message : String(e);
            await logEvent("sync_error", { accessId: x.r.accessId, domain: x.r.domain, note: x.res.note });
          }
        }
        if (!shortfall) break;
      }
    }
    let sharedCount = 0;
    if (replace) {
      // Общие ключи сняты там, где своих ключей снова полная норма (резерв пополнился и ключи поставлены выше).
      for (const x of reads) {
        if (!x.res.ok || !x.r.borrowed.size || ownOf(x.r) < x.r.target) continue;
        try { await applySite(x.r, [], { drop: new Set(x.r.borrowed) }); } catch { /* снимем в следующий обход */ }
      }
      // Резерв пуст, а у сайта мало рабочих ключей: ставим общий ключ с сайта, где свободных больше всего. С того сайта ключ не снимается.
      if (!(await reserveKeys(1)).length) {
        const ok = reads.filter((x) => x.res.ok).map((x) => x.r);
        const onSites = new Map<string, number>();
        for (const r of ok) for (const k of r.st.keys) onSites.set(k.key, (onSites.get(k.key) ?? 0) + 1);
        const since = new Map((await prisma.deeplKeySite.findMany({ where: { removedAt: null }, select: { installedAt: true, key: { select: { secretHash: true } } } })).map((l) => [l.key.secretHash ?? "", l.installedAt.getTime()]));
        const lentBy = new Map<string, number>();
        const spare = (d: SiteRead) => ownOf(d) - (lentBy.get(d.accessId) ?? 0);
        const want = (r: SiteRead) => Math.max(SHARE_FLOOR, pace.has(r.accessId) && daysLeft(r) < SHARE_DAYS ? workingOf(r) + 1 : 0);
        for (let guard = 0; guard < 60; guard++) {
          const to = ok.filter((r) => r.st.keys.length > 0 && workingOf(r) < Math.min(want(r), r.target)).sort((a, b) => workingOf(a) - workingOf(b) || daysLeft(a) - daysLeft(b))[0];
          if (!to) break;
          // Донор: сайт, у которого своих рабочих больше, чем у получателя; ключ почти не тронут, свободна хотя бы половина лимита.
          const cands = ok.filter((d) => d !== to && ownOf(d) >= 2 && ownOf(d) > workingOf(to)).flatMap((d) => d.st.keys
            .filter((k) => isWorking(k) && !d.borrowed.has(k.key) && (onSites.get(k.key) ?? 1) < SHARE_MAX_SITES && !to.st.keys.some((t) => t.key === k.key) && freeOf(k) * 2 >= (k.limit ?? 500_000))
            .map((k) => ({ d, k })));
          cands.sort((a, b) => spare(b.d) - spare(a.d) || (a.k.count ?? 0) - (b.k.count ?? 0) || (since.get(keyHash(a.k.key)) ?? 0) - (since.get(keyHash(b.k.key)) ?? 0));
          const pick = cands[0];
          if (!pick) break;
          const row = await prisma.deeplKey.findFirst({ where: { secretHash: keyHash(pick.k.key) }, select: { id: true, secretEnc: true, hint: true } });
          onSites.set(pick.k.key, SHARE_MAX_SITES);
          lentBy.set(pick.d.accessId, (lentBy.get(pick.d.accessId) ?? 0) + 1);
          if (!row) continue;
          const before = workingOf(to);
          try {
            const a = await applySite(to, [row], { share: true });
            sharedCount += a.placed;
          } catch (e) {
            await logEvent("sync_error", { accessId: to.accessId, domain: to.domain, note: e instanceof Error ? e.message : String(e) });
          }
          if (workingOf(to) <= before) break;
        }
      }
    }
    for (const x of reads) {
      if (x.res.ok) await finishSite(x.r, x.res);
      else await prisma.deeplSite.update({ where: { accessId: x.r.accessId }, data: { lastSyncAt: now(), lastSyncOk: false, lastSyncNote: x.res.note.slice(0, 500) } });
      if (x.res.ok && workingOf(x.r) === 0 && x.r.st.keys.length > 0) await logEvent("no_reserve", { accessId: x.r.accessId, domain: x.r.domain, note: "на сайте нет рабочих ключей, а резерв пуст" });
      out.push(x.res);
    }
    out.sort((a, b) => a.domain.localeCompare(b.domain));
    const reserve = (await reserveKeys()).length;
    const failed = out.filter((r) => !r.ok);
    const note = `сайтов ${out.length}${failed.length ? ` (не ответили: ${failed.map((f) => f.domain).join(", ")})` : ""} · поставлено ключей из резерва ${out.reduce((a, r) => a + r.replaced, 0)} · до нормы не хватает ${out.reduce((a, r) => a + r.noReserve, 0)}${sharedCount ? ` · поставлено общих ключей ${sharedCount}` : ""} · в резерве ${reserve}${added.length ? ` · новые сайты: ${added.join(", ")}` : ""}`;
    await prisma.deeplKeysSettings.update({ where: { id: "main" }, data: { lastRunAt: now(), lastRunNote: `${opts.by}: ${note}` } });
    await logEvent("run", { note: `${opts.by}: ${note}` });
    return { sites: out, added, note };
  } finally {
    running = false;
  }
}

export async function getSettings() {
  return prisma.deeplKeysSettings.upsert({ where: { id: "main" }, update: {}, create: { id: "main" } });
}

/** Тик воркера (раз в 10 минут): пора ли делать обход по расписанию. */
export async function scheduledTick(): Promise<string | null> {
  const s = await getSettings();
  if (s.lastRunAt && Date.now() - s.lastRunAt.getTime() < s.everyHours * 3_600_000 - 5 * 60_000) return null;
  if (!(await prisma.deeplSite.count()) && !(await prisma.siteAccess.count())) return null;
  const r = await runAll({ by: "по расписанию" });
  return r.note;
}

/* ───────────────────────── Сводка и закономерности ───────────────────────── */

const DAY = 86_400_000;
const median = (a: number[]) => (a.length ? [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)]! : null);

export type KeyRow = Awaited<ReturnType<typeof listKeys>>[number];

export async function listKeys() {
  const keys = await prisma.deeplKey.findMany({
    where: { OR: [{ deletedAt: null }, { deadAt: { not: null } }] },
    orderBy: { createdAt: "desc" },
    select: {
      id: true, label: true, hint: true, email: true, tag1: true, tag2: true, tag3: true, source: true, reserveOk: true, createdAt: true, deletedAt: true, isActive: true,
      deadAt: true, deadReason: true, deadExact: true, charUsed: true, charLimit: true, lastCheckedAt: true, lastCheckNote: true,
      sites: { orderBy: { installedAt: "asc" }, select: { domain: true, installedAt: true, installedBy: true, removedAt: true, status: true } },
    },
  });
  return keys.map((k) => {
    const on = k.sites.filter((s) => !s.removedAt);
    const state: "blocked" | "quota" | "site" | "reserve" | "held" | "deleted" = k.deadReason === "rejected" ? "blocked" : k.deletedAt ? "deleted" : k.deadReason === "exhausted" ? "quota" : on.length ? "site" : k.reserveOk ? "reserve" : "held";
    return { ...k, on, state, lifeDays: k.deadAt ? (k.deadAt.getTime() - k.createdAt.getTime()) / DAY : null };
  });
}

export type PatternGroup = { value: string; total: number; blocked: number; share: number; medianLife: number | null; alive: number; medianAliveAge: number | null };
export type Pattern = { title: string; hint: string; groups: PatternGroup[] };
export type Patterns = { total: number; blocked: number; share: number; exactTotal: number; exactBlocked: number; medianLife: number | null; life: { label: string; count: number }[]; dims: Pattern[]; findings: string[]; legacy: string[]; matrix: Matrix; blockDays: BlockDay[] };
/** Почтовый сервис × неделя регистрации: видно, когда сервис начал отключаться, даже если общая доля у него хорошая. */
export type Matrix = { cols: string[]; rows: { label: string; total: number; blocked: number; cells: ({ total: number; blocked: number } | null)[] }[] };
/** Блокировки, момент которых портал застал сам: день блокировки и чьи это ключи. */
export type BlockDay = { day: string; count: number; services: string; medianLife: number | null };

/** Запуск DeepL Keys. Ключи прежнего DeepL Articler (добавлены раньше) в таблицы закономерностей не идут: у них нет меток и они не стояли на сайтах. */
const LAUNCH = new Date("2026-12-29T00:00:00Z");

const LIFE_BUCKETS: [string, number][] = [["до 6 часов", 0.25], ["6–24 часа", 1], ["1–3 дня", 3], ["3–7 дней", 7], ["7–14 дней", 14], ["14–30 дней", 30], ["больше 30 дней", Infinity]];
const kyiv = (d: Date) => new Date(d.toLocaleString("en-US", { timeZone: "Europe/Kyiv" }));
const WEEKDAYS = ["воскресенье", "понедельник", "вторник", "среда", "четверг", "пятница", "суббота"];

/**
 * Закономерности блокировок. «Заблокирован» — DeepL отклонил ключ (403); исчерпанный лимит блокировкой не считается.
 * Срок жизни считается только по ключам, добавленным в портале (source = manual): у найденных на сайтах время
 * регистрации неизвестно. Группы меньше 3 ключей в выводы не попадают — на таких числах закономерности не видно.
 */
export async function keyPatterns(): Promise<Patterns> {
  const keys = await prisma.deeplKey.findMany({
    select: { id: true, email: true, tag1: true, tag2: true, tag3: true, source: true, createdAt: true, deadAt: true, deadReason: true, deadExact: true, deletedAt: true, charUsed: true, sites: { select: { domain: true, installedAt: true } } },
  });
  // Удалённые рабочими (не дожили до блокировки под наблюдением) в расчёт не идут: их судьба неизвестна.
  // Ключи из таблицы владельца тоже старше запуска, но у них есть метки — они в расчёт идут.
  const isLegacy = (k: (typeof keys)[number]) => k.source === "manual" && k.createdAt < LAUNCH && !k.email && !k.tag1 && !k.tag2 && !k.tag3;
  const pop = keys.filter((k) => !isLegacy(k) && (k.deadReason === "rejected" || !k.deletedAt));
  // Прежние ключи — отдельной справкой: когда добавлены и когда DeepL их отклонил (пачками по часу).
  const legacyBy = new Map<string, number>();
  for (const k of keys.filter((x) => isLegacy(x) && x.deadReason === "rejected" && x.deadAt)) {
    const d = kyiv(k.deadAt!);
    const label = `добавлены ${kyiv(k.createdAt).toLocaleDateString("ru-RU")} → отклонены ${d.toLocaleDateString("ru-RU")} около ${String(d.getHours()).padStart(2, "0")}:00, прожили ${fmtLife((k.deadAt!.getTime() - k.createdAt.getTime()) / DAY)}`;
    legacyBy.set(label, (legacyBy.get(label) ?? 0) + 1);
  }
  const legacy = [...legacyBy.entries()].sort((a, b) => b[1] - a[1]).map(([label, n]) => `${n} шт.: ${label}`);
  const isBlocked = (k: (typeof pop)[number]) => k.deadReason === "rejected";
  const exact = pop.filter((k) => k.source === "manual");
  const life = (k: (typeof pop)[number]) => (k.deadAt!.getTime() - k.createdAt.getTime()) / DAY;
  const nowMs = Date.now();

  const group = (title: string, hint: string, rows: (typeof pop), keyOf: (k: (typeof pop)[number]) => string | string[] | null, sortByValue = false): Pattern => {
    const m = new Map<string, (typeof pop)>();
    for (const k of rows) {
      const v = keyOf(k);
      for (const one of Array.isArray(v) ? v : [v]) {
        if (!one) continue;
        m.set(one, [...(m.get(one) ?? []), k]);
      }
    }
    const groups = [...m.entries()].map(([value, ks]) => {
      const b = ks.filter(isBlocked);
      const a = ks.filter((k) => !isBlocked(k));
      return {
        value, total: ks.length, blocked: b.length, share: b.length / ks.length,
        medianLife: median(b.filter((k) => k.source === "manual" && k.deadExact).map(life)),
        alive: a.length,
        medianAliveAge: median(a.filter((k) => k.source === "manual").map((k) => (nowMs - k.createdAt.getTime()) / DAY)),
      };
    });
    groups.sort((x, y) => (sortByValue ? x.value.localeCompare(y.value, "ru") : y.total - x.total || y.share - x.share));
    return { title, hint, groups };
  };

  const hourBand = (d: Date) => {
    const h = kyiv(d).getHours();
    return h < 6 ? "1) ночь 00–06" : h < 12 ? "2) утро 06–12" : h < 18 ? "3) день 12–18" : "4) вечер 18–24";
  };
  const usedBand = (n: number) => (n <= 0 ? "1) не использовался" : n < 50_000 ? "2) до 50 тыс. символов" : n < 250_000 ? "3) 50–250 тыс." : n < 450_000 ? "4) 250–450 тыс." : "5) больше 450 тыс.");
  const dayKey = (v: string) => v.split(".").reverse().join("-");
  const days = group("По дням регистрации", "Сколько ключей зарегистрировано в этот день и сколько из них DeepL уже заблокировал. Свежие дни сверху; красным — дни, где заблокированы все ключи.", exact, (k) => kyiv(k.createdAt).toLocaleDateString("ru-RU"));
  days.groups.sort((a, b) => dayKey(b.value).localeCompare(dayKey(a.value)));
  // Пачки: сколько ключей зарегистрировано в тот же день и как близко по времени к соседнему ключу.
  const iso = (d: Date) => { const k = kyiv(d); return `${k.getFullYear()}-${String(k.getMonth() + 1).padStart(2, "0")}-${String(k.getDate()).padStart(2, "0")}`; };
  const perDay = new Map<string, number>();
  for (const k of exact) perDay.set(iso(k.createdAt), (perDay.get(iso(k.createdAt)) ?? 0) + 1);
  const dayBand = (n: number) => (n <= 5 ? "1) до 5 ключей в день" : n <= 10 ? "2) 6–10 в день" : n <= 20 ? "3) 11–20 в день" : "4) больше 20 в день");
  const byTime = [...exact].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  const gap = new Map<string, number>();
  for (const [i, k] of byTime.entries()) {
    const t = k.createdAt.getTime();
    const near = Math.min(i ? t - byTime[i - 1]!.createdAt.getTime() : Infinity, i < byTime.length - 1 ? byTime[i + 1]!.createdAt.getTime() - t : Infinity);
    gap.set(k.id, near / 60_000);
  }
  const gapBand = (m: number) => (m < 5 ? "1) меньше 5 минут" : m < 15 ? "2) 5–15 минут" : m < 60 ? "3) 15–60 минут" : "4) больше часа");
  // Почтовый сервис × неделя регистрации.
  const monday = (d: Date) => { const k = kyiv(d); k.setDate(k.getDate() - ((k.getDay() + 6) % 7)); k.setHours(0, 0, 0, 0); return k; };
  const dm = (d: Date) => `${String(d.getDate()).padStart(2, "0")}.${String(d.getMonth() + 1).padStart(2, "0")}`;
  const weekOf = (d: Date) => { const m = monday(d); const e = new Date(m); e.setDate(e.getDate() + 6); return { key: m.getTime(), label: `${dm(m)}–${dm(e)}` }; };
  const weeks = [...new Map(exact.map((k) => weekOf(k.createdAt)).map((w) => [w.key, w.label])).entries()].sort((a, b) => a[0] - b[0]);
  const svc = new Map<string, (typeof pop)>();
  for (const k of exact) if (k.tag1) svc.set(k.tag1, [...(svc.get(k.tag1) ?? []), k]);
  const matrix: Matrix = {
    cols: weeks.map((w) => w[1]),
    rows: [...svc.entries()].map(([label, ks]) => ({
      label, total: ks.length, blocked: ks.filter(isBlocked).length,
      cells: weeks.map(([key]) => { const c = ks.filter((k) => weekOf(k.createdAt).key === key); return c.length ? { total: c.length, blocked: c.filter(isBlocked).length } : null; }),
    })).sort((a, b) => b.total - a.total),
  };
  // Блокировки по дням (только те, что портал застал сам).
  const seenBlocks = new Map<string, (typeof pop)>();
  for (const k of pop) if (isBlocked(k) && k.deadExact && k.deadAt) seenBlocks.set(iso(k.deadAt), [...(seenBlocks.get(iso(k.deadAt)) ?? []), k]);
  const blockDays: BlockDay[] = [...seenBlocks.entries()].sort((a, b) => b[0].localeCompare(a[0])).slice(0, 60).map(([day, ks]) => {
    const c = new Map<string, number>();
    for (const k of ks) c.set(k.tag1 ?? "без метки", (c.get(k.tag1 ?? "без метки") ?? 0) + 1);
    return { day: day.split("-").reverse().join("."), count: ks.length, services: [...c.entries()].sort((a, b) => b[1] - a[1]).map(([s, n]) => `${s} — ${n}`).join(", "), medianLife: median(ks.filter((k) => k.source === "manual").map(life)) };
  });
  const dims: Pattern[] = [
    days,
    group("Сколько ключей зарегистрировано в тот же день", "Большие пачки за день против малых.", exact, (k) => dayBand(perDay.get(iso(k.createdAt)) ?? 1), true),
    group("Перерыв до соседней регистрации", "Сколько минут между этим ключом и ближайшим по времени: ключи, сделанные подряд, против сделанных с паузой.", exact, (k) => gapBand(gap.get(k.id) ?? Infinity), true),
    group("Час регистрации", "По киевскому времени.", exact, (k) => `${String(kyiv(k.createdAt).getHours()).padStart(2, "0")}:00–${String(kyiv(k.createdAt).getHours()).padStart(2, "0")}:59`, true),
    group("Почта регистрации", "По метке «почта» у ключа.", pop, (k) => k.email?.toLowerCase() ?? null),
    group("Почтовый сервис", "Часть адреса после @.", pop, (k) => (k.email?.includes("@") ? k.email.split("@")[1]!.toLowerCase() : null)),
    group("Метка 1 (у ключей из таблицы — почтовый сервис)", "Первая произвольная метка.", pop, (k) => k.tag1),
    group("Метка 2 (у ключей из таблицы — сайт назначения)", "Вторая произвольная метка.", pop, (k) => k.tag2),
    group("Метка 3", "Третья произвольная метка.", pop, (k) => k.tag3),
    group("Время суток добавления", "По киевскому времени; только ключи, добавленные в портале.", exact, (k) => hourBand(k.createdAt), true),
    group("День недели добавления", "Только ключи, добавленные в портале.", exact, (k) => `${(kyiv(k.createdAt).getDay() + 6) % 7 + 1}) ${WEEKDAYS[kyiv(k.createdAt).getDay()]}`, true),
    group("Сайт, где стоял ключ", "Ключ считается за каждый сайт, на котором стоял.", pop, (k) => [...new Set(k.sites.map((s) => s.domain))]),
    group("Сколько сайтов делили ключ", "Один ключ на нескольких сайтах или на одном.", pop, (k) => { const n = new Set(k.sites.map((s) => s.domain)).size; return n === 0 ? "0) не стоял на сайтах" : n === 1 ? "1) один сайт" : "2) два сайта и больше"; }, true),
    group("Расход символов", "Сколько символов ключ успел перевести (по данным DeepL).", pop, (k) => usedBand(k.charUsed), true),
  ].filter((d) => d.groups.length > 0);

  const blocked = pop.filter(isBlocked);
  const share = pop.length ? blocked.length / pop.length : 0;
  const lives = exact.filter((k) => isBlocked(k) && k.deadExact).map(life);
  const findings: string[] = [];
  for (const d of dims) {
    for (const g of d.groups) {
      if (g.total < 3) continue;
      const diff = g.share - share;
      if (Math.abs(diff) < 0.25) continue;
      findings.push(`${d.title} «${g.value.replace(/^\d\) /, "")}»: заблокировано ${g.blocked} из ${g.total} (${Math.round(g.share * 100)}%) при общих ${Math.round(share * 100)}% — ${diff > 0 ? "хуже" : "лучше"} среднего${g.medianLife != null ? `, прожили в середине ${fmtLife(g.medianLife)}` : ""}.`);
    }
  }
  return {
    total: pop.length, blocked: blocked.length, share,
    exactTotal: exact.length, exactBlocked: lives.length, medianLife: median(lives),
    life: LIFE_BUCKETS.map(([label, max], i) => ({ label, count: lives.filter((d) => d < max && d >= (i ? LIFE_BUCKETS[i - 1]![1] : -Infinity)).length })),
    dims, findings, legacy, matrix, blockDays,
  };
}

/** 0,2 дн → «5 ч», 3,24 → «3,2 дн» */
export function fmtLife(d: number | null): string {
  if (d == null) return "—";
  if (d < 1) return `${Math.max(1, Math.round(d * 24))} ч`;
  return `${d.toLocaleString("ru-RU", { maximumFractionDigits: 1 })} дн`;
}
