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

export async function logEvent(type: string, e: { keyId?: string | null; accessId?: string | null; domain?: string | null; note?: string | null; at?: Date } = {}): Promise<void> {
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
  const k = await prisma.deeplKey.findUnique({ where: { id: keyId }, select: { deadAt: true, deadReason: true, isActive: true } });
  if (!k) return;
  const usage = { ...(typeof info.count === "number" ? { charUsed: info.count } : {}), ...(typeof info.limit === "number" && info.limit > 0 ? { charLimit: info.limit } : {}) };
  const base = { lastCheckedAt: now(), usageAt: now() };
  const where = { domain: info.domain ?? null, accessId: info.accessId ?? null };
  if (status === "invalid") {
    const first = k.deadReason !== "rejected";
    await prisma.deeplKey.update({
      where: { id: keyId },
      data: { ...base, isActive: false, lastCheckOk: false, lastCheckNote: `DeepL отклонил ключ (403)${info.note && info.note !== "HTTP 403" ? `: ${info.note}` : ""}`.slice(0, 500), ...(first ? { deadAt: at, deadReason: "rejected" } : {}) },
    });
    if (first) await logEvent("blocked", { keyId, ...where, at, note: "DeepL отклонил ключ (403)" });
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
      data: { ...(status === "ok" ? base : {}), ...usage, isActive: true, lastError: null, ...(status === "ok" ? { lastCheckOk: true, lastCheckNote: "ключ работает" } : {}), ...(revived ? { deadAt: null, deadReason: null } : {}) },
    });
    if (revived) await logEvent("revived", { keyId, ...where, note: k.deadReason === "rejected" ? "DeepL снова принимает ключ" : "лимит обновился, ключ снова работает" });
  } else {
    await prisma.deeplKey.update({ where: { id: keyId }, data: { lastCheckedAt: now(), lastCheckOk: false, lastCheckNote: `не удалось проверить: ${info.note || status}`.slice(0, 500) } });
  }
}

/** Резерв: рабочие ключи, которые не стоят ни на одном сайте. Самые старые — первыми. */
export async function reserveKeys(take?: number): Promise<{ id: string; secretEnc: string; hint: string }[]> {
  return prisma.deeplKey.findMany({
    where: { deletedAt: null, isActive: true, deadAt: null, sites: { none: { removedAt: null } } },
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

/** Отразить ответ сайта в реестре: связи «ключ стоит на сайте», состояние ключей. */
async function absorb(site: { accessId: string; domain: string }, st: StatePayload, installedByPortal: Set<string>): Promise<Map<string, string>> {
  const ids = new Map<string, string>();
  const open = await prisma.deeplKeySite.findMany({ where: { accessId: site.accessId, removedAt: null }, select: { id: true, keyId: true } });
  const openByKey = new Map(open.map((l) => [l.keyId, l.id]));
  for (const row of st.keys) {
    const { id: keyId } = await ensureKey(row.key, site.domain, site.accessId);
    ids.set(row.key, keyId);
    const data = { status: row.status, charUsed: row.count ?? undefined, charLimit: row.limit ?? undefined, checkedAt: row.checked ? new Date(row.checked * 1000) : undefined };
    const linkId = openByKey.get(keyId);
    if (linkId) {
      await prisma.deeplKeySite.update({ where: { id: linkId }, data });
      openByKey.delete(keyId);
    } else {
      const byPortal = installedByPortal.has(row.key);
      await prisma.deeplKeySite.create({ data: { keyId, accessId: site.accessId, domain: site.domain, installedBy: byPortal ? "portal" : "found", ...data } });
      if (byPortal) await logEvent("installed", { keyId, ...site, note: "поставлен порталом из резерва" });
    }
    // Момент блокировки: плагин ставит отметку в ту секунду, когда DeepL ответил 403 на перевод или проверку.
    const at = row.status === "invalid" || row.status === "quota" ? (row.checked ? new Date(row.checked * 1000) : now()) : now();
    await applyStatus(keyId, row.status, at, { count: row.count, limit: row.limit, note: row.note, ...site });
  }
  // Связи, которых на сайте больше нет: ключ убрали (портал — пометит сам ниже, иначе — руками на сайте).
  for (const [keyId, linkId] of openByKey) {
    await prisma.deeplKeySite.update({ where: { id: linkId }, data: { removedAt: now(), removeReason: "gone" } });
    await logEvent("removed", { keyId, ...site, note: "ключа больше нет в списке на сайте (убран не порталом)" });
  }
  return ids;
}

/**
 * Обойти один сайт: попросить плагин проверить ключи в DeepL, записать состояние, при replace — заменить
 * заблокированные ключи ключами из резерва. Сайты обходятся по одному, чтобы один ключ резерва не ушёл на два сайта.
 */
export async function syncSite(accessId: string, opts: { replace: boolean }): Promise<SyncResult> {
  const site = await prisma.deeplSite.findUnique({ where: { accessId } });
  if (!site) throw new Error("Сайт не найден в списке DeepL Keys");
  const ref = { accessId, domain: site.domain };
  const res: SyncResult = { domain: site.domain, ok: true, note: "", replaced: 0, noReserve: 0 };
  try {
    const c = await creds(accessId);
    let st = await plugin<StatePayload>(c, "/state?check=1", undefined, 150_000);
    await absorb(ref, st, new Set());

    const invalid = st.keys.filter((k) => k.status === "invalid");
    const working = st.keys.filter((k) => k.status === "ok" || k.status === "new");
    // Сколько ключей нужно из резерва: по одному на каждый заблокированный; все исчерпаны и рабочих нет — один, чтобы перевод не стоял.
    let need = invalid.length + (invalid.length === 0 && working.length === 0 && st.keys.length > 0 ? 1 : 0);
    if (need > 0 && opts.replace) {
      for (let round = 0; round < 3 && need > 0; round++) {
        const fresh = await reserveKeys(need);
        if (!fresh.length) break;
        const freshSecrets = fresh.map((k) => decryptSecret(k.secretEnc).trim());
        const stay = st.keys.filter((k) => k.status !== "invalid");
        // Рабочие первыми (плагин берёт первый рабочий по списку), затем новые из резерва, исчерпанные — в конце.
        const list = [...stay.filter((k) => k.status !== "quota").map((k) => k.key), ...freshSecrets, ...stay.filter((k) => k.status === "quota").map((k) => k.key)];
        let next: StatePayload;
        try {
          next = await plugin<StatePayload>(c, "/keys", { keys: list }, 150_000);
        } catch (e) {
          const err = e as { code?: string; data?: { rejected?: string[] } };
          if (err.code !== "zfx_all_rejected") throw e;
          // DeepL отклонил все новые ключи, а других в списке не было: список на сайте не изменился.
          next = { ...st, rejected: err.data?.rejected ?? freshSecrets };
        }
        const rejected = new Set(next.rejected ?? []);
        for (const [i, k] of fresh.entries()) {
          if (rejected.has(freshSecrets[i]!)) await applyStatus(k.id, "invalid", now(), { note: "отклонён при постановке на сайт", ...ref });
        }
        const placed = freshSecrets.filter((s) => next.keys.some((k) => k.key === s));
        const before = new Set(st.keys.map((k) => k.key));
        const after = new Set(next.keys.map((k) => k.key));
        // Снятые порталом ключи: закрываем связь как «заменён», чтобы absorb не записал их как убранные руками.
        for (const old of st.keys.filter((k) => before.has(k.key) && !after.has(k.key))) {
          const key = await prisma.deeplKey.findFirst({ where: { secretHash: keyHash(old.key) }, select: { id: true } });
          if (!key) continue;
          await prisma.deeplKeySite.updateMany({ where: { keyId: key.id, accessId, removedAt: null }, data: { removedAt: now(), removeReason: "replaced" } });
          await logEvent("removed", { keyId: key.id, ...ref, note: "заблокированный ключ снят с сайта порталом" });
        }
        await absorb(ref, next, new Set(placed));
        res.replaced += placed.length;
        need -= placed.length;
        st = next;
        if (!rejected.size) break;
      }
      if (need > 0) {
        res.noReserve = need;
        await logEvent("no_reserve", { ...ref, note: `нужно ключей: ${need}, в резерве рабочих нет` });
      }
    } else if (need > 0) {
      res.noReserve = need;
    }
    const c2 = { ok: st.keys.filter((k) => k.status === "ok" || k.status === "new").length, quota: st.keys.filter((k) => k.status === "quota").length, invalid: st.keys.filter((k) => k.status === "invalid").length };
    res.note = `ключей ${st.keys.length}: рабочих ${c2.ok}, исчерпано ${c2.quota}, заблокировано ${c2.invalid}${res.replaced ? ` · заменено ${res.replaced}` : ""}${res.noReserve ? ` · не хватило резерва: ${res.noReserve}` : ""}`;
    await prisma.deeplSite.update({ where: { accessId }, data: { lastSyncAt: now(), lastSyncOk: true, lastSyncNote: res.note, plugin: st.version } });
  } catch (e) {
    res.ok = false;
    res.note = e instanceof Error ? e.message : String(e);
    await prisma.deeplSite.update({ where: { accessId }, data: { lastSyncAt: now(), lastSyncOk: false, lastSyncNote: res.note.slice(0, 500) } });
    await logEvent("sync_error", { ...ref, note: res.note });
  }
  return res;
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

/** Полный обход: новые сайты, резерв, затем каждый сайт по очереди. */
export async function runAll(opts: { replace?: boolean; by: string }): Promise<{ sites: SyncResult[]; added: string[]; note: string }> {
  if (running) throw new Error("Обход уже идёт — дождитесь окончания");
  running = true;
  try {
    const settings = await getSettings();
    const replace = opts.replace ?? settings.autoReplace;
    await backfillHashes();
    const { added } = await discoverSites().catch(() => ({ added: [] as string[] }));
    await checkReserve();
    const sites = await prisma.deeplSite.findMany({ where: { enabled: true }, orderBy: { domain: "asc" }, select: { accessId: true } });
    const out: SyncResult[] = [];
    for (const s of sites) out.push(await syncSite(s.accessId, { replace }));
    // Резерв проверяется ещё раз после замен не нужно: поставленные ключи плагин проверил сам.
    const reserve = (await reserveKeys()).length;
    const failed = out.filter((r) => !r.ok);
    const note = `сайтов ${out.length}${failed.length ? ` (не ответили: ${failed.map((f) => f.domain).join(", ")})` : ""} · заменено ключей ${out.reduce((a, r) => a + r.replaced, 0)} · не хватило резерва ${out.reduce((a, r) => a + r.noReserve, 0)} · в резерве ${reserve}${added.length ? ` · новые сайты: ${added.join(", ")}` : ""}`;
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
      id: true, label: true, hint: true, email: true, tag1: true, tag2: true, tag3: true, source: true, createdAt: true, deletedAt: true, isActive: true,
      deadAt: true, deadReason: true, charUsed: true, charLimit: true, lastCheckedAt: true, lastCheckNote: true,
      sites: { orderBy: { installedAt: "asc" }, select: { domain: true, installedAt: true, installedBy: true, removedAt: true, status: true } },
    },
  });
  return keys.map((k) => {
    const on = k.sites.filter((s) => !s.removedAt);
    const state: "blocked" | "quota" | "site" | "reserve" | "deleted" = k.deadReason === "rejected" ? "blocked" : k.deletedAt ? "deleted" : k.deadReason === "exhausted" ? "quota" : on.length ? "site" : "reserve";
    return { ...k, on, state, lifeDays: k.deadAt ? (k.deadAt.getTime() - k.createdAt.getTime()) / DAY : null };
  });
}

export type PatternGroup = { value: string; total: number; blocked: number; share: number; medianLife: number | null; alive: number; medianAliveAge: number | null };
export type Pattern = { title: string; hint: string; groups: PatternGroup[] };
export type Patterns = { total: number; blocked: number; share: number; exactTotal: number; exactBlocked: number; medianLife: number | null; life: { label: string; count: number }[]; dims: Pattern[]; findings: string[]; legacy: string[] };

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
    select: { id: true, email: true, tag1: true, tag2: true, tag3: true, source: true, createdAt: true, deadAt: true, deadReason: true, deletedAt: true, charUsed: true, sites: { select: { domain: true, installedAt: true } } },
  });
  // Удалённые рабочими (не дожили до блокировки под наблюдением) в расчёт не идут: их судьба неизвестна.
  const isLegacy = (k: (typeof keys)[number]) => k.source === "manual" && k.createdAt < LAUNCH;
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
        medianLife: median(b.filter((k) => k.source === "manual").map(life)),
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
  const dims: Pattern[] = [
    group("Почта регистрации", "По метке «почта» у ключа.", pop, (k) => k.email?.toLowerCase() ?? null),
    group("Почтовый сервис", "Часть адреса после @.", pop, (k) => (k.email?.includes("@") ? k.email.split("@")[1]!.toLowerCase() : null)),
    group("Метка 1", "Первая произвольная метка.", pop, (k) => k.tag1),
    group("Метка 2", "Вторая произвольная метка.", pop, (k) => k.tag2),
    group("Метка 3", "Третья произвольная метка.", pop, (k) => k.tag3),
    group("Время суток добавления", "По киевскому времени; только ключи, добавленные в портале.", exact, (k) => hourBand(k.createdAt), true),
    group("День недели добавления", "Только ключи, добавленные в портале.", exact, (k) => `${(kyiv(k.createdAt).getDay() + 6) % 7 + 1}) ${WEEKDAYS[kyiv(k.createdAt).getDay()]}`, true),
    group("День добавления", "Ключи, добавленные одной пачкой в один день.", exact, (k) => kyiv(k.createdAt).toLocaleDateString("ru-RU"), false),
    group("Сайт, где стоял ключ", "Ключ считается за каждый сайт, на котором стоял.", pop, (k) => [...new Set(k.sites.map((s) => s.domain))]),
    group("Сколько сайтов делили ключ", "Один ключ на нескольких сайтах или на одном.", pop, (k) => { const n = new Set(k.sites.map((s) => s.domain)).size; return n === 0 ? "0) не стоял на сайтах" : n === 1 ? "1) один сайт" : "2) два сайта и больше"; }, true),
    group("Расход символов", "Сколько символов ключ успел перевести (по данным DeepL).", pop, (k) => usedBand(k.charUsed), true),
  ].filter((d) => d.groups.length > 0);

  const blocked = pop.filter(isBlocked);
  const share = pop.length ? blocked.length / pop.length : 0;
  const lives = exact.filter(isBlocked).map(life);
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
    dims, findings, legacy,
  };
}

/** 0,2 дн → «5 ч», 3,24 → «3,2 дн» */
export function fmtLife(d: number | null): string {
  if (d == null) return "—";
  if (d < 1) return `${Math.max(1, Math.round(d * 24))} ч`;
  return `${d.toLocaleString("ru-RU", { maximumFractionDigits: 1 })} дн`;
}
