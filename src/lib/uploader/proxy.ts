/**
 * Починка прокси профилей Dolphin при сбое заливки (владелец 15.12.2026). Сигнал — сбой задания `proxy_failed`
 * (Dolphin не запустил профиль: «Operation timed out» / E_PROXY_CHECK_ERROR). Порядок:
 *   1. check   — прокси профиля из Dolphin (облачный API по токену команды профиля) ищем по IP в Proxyline команды сайта,
 *                затем команды профиля. Срок вышел (или выйдет в течение часа) → renew. Срок в порядке: проверяем прокси
 *                с сервера (до 3 раз через 10 мин); ожил → «временный глюк», повтор заливки через час; второй глюк за сутки
 *                или мёртв все 3 раза → replace. Прокси не из Proxyline (18.12.2026): первый сбой → повтор заливки через час,
 *                второй за трое суток → replace ключом команды сайта (нет своего ключа → manual).
 *   2. renew   — продление на срок из настроек команды; не вышло — ещё раз через 15 мин, всего 3 попытки → replace.
 *   3. replace — покупка нового прокси в США (тип как у старого; ключом команды сайта) и замена в профиле Dolphin;
 *                не вышло — ещё 2 попытки через 15 мин → manual. Новый прокси куплен, а Dolphin не обновился — второй раз не покупаем.
 *   4. retry   — новый запуск заливки сайта за тот же день (если ещё не залит и день не прошёл).
 * Пределы трат на команду в сутки: продлений RENEW_PER_DAY, покупок BUY_PER_DAY. Без ключа Proxyline или с выключенной
 * автопочинкой — только запись в журнал (stage manual). Тик — proxyTick из worker/cron.ts раз в минуту.
 */
import { Prisma, type UplProxyCase } from "@prisma/client";
import { prisma } from "@/lib/db";
import { TZ } from "@/lib/pins/runs/stats";
import { todayKey } from "@/lib/pins/schedule/math";
import { teamDolphinToken } from "./teams";
import { userAsCurrent } from "./sites";
import { createRun } from "./runs";
import {
  ProxylineError, forgetTeamBalance, forgetTeamProxies, plAlive, plNewOrder, plOrderAmount, plOrderType, plRenew, proxyTeamIds, teamProxies, teamProxyBalance, teamProxyKey, type PlProxy,
} from "./proxyline";

const CLOUD = "https://dolphin-anty-api.com";
export const RENEW_PER_DAY = 10;
export const BUY_PER_DAY = 5;
/** Страна новых прокси: всегда США (владелец 15.12.2026). */
export const BUY_COUNTRY = "us";
const RENEW_TRIES = 3;
const BUY_TRIES = 3;
const CHECK_TRIES = 3;
const GLITCH_RETRY_MIN = 60;
const RETRY_AFTER_FIX_MIN = 5;
const OPEN = ["check", "renew", "replace", "retry"];
/** Итоги случаев с прокси не из Proxyline: старый («замените руками») и первый сбой с повтором заливки. */
const FOREIGN = "прокси не из Proxyline";
const FOREIGN_FIRST = "чужой прокси: первый сбой";

export const STAGE_LABEL: Record<string, string> = {
  check: "проверка", renew: "продление", replace: "замена", retry: "ждёт повтора заливки", done: "готово", manual: "нужны руки",
};

type LogLine = { at: string; text: string };
type DolphinProxy = { id: number | null; type: string; host: string; port: number | null; login: string | null };

// ───────── Dolphin (облачный API, токен команды профиля) ─────────

async function dolphin<T>(token: string, method: "GET" | "PATCH", path: string, body?: unknown): Promise<{ status: number; json: T }> {
  const res = await fetch(`${CLOUD}${path}`, {
    method, headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", Accept: "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(30_000), cache: "no-store",
  });
  return { status: res.status, json: (await res.json().catch(() => ({}))) as T };
}

function parseProxy(p: unknown): DolphinProxy | null {
  if (!p || typeof p !== "object") return null;
  const r = p as Record<string, unknown>;
  const host = typeof r.host === "string" ? r.host.trim() : "";
  const id = typeof r.id === "number" ? r.id : typeof r.id === "string" && /^\d+$/.test(r.id) ? Number(r.id) : null;
  if (!host && id == null) return null;
  const port = typeof r.port === "number" ? r.port : typeof r.port === "string" && /^\d+$/.test(r.port) ? Number(r.port) : null;
  return { id, type: typeof r.type === "string" ? r.type : "http", host, port, login: typeof r.login === "string" ? r.login : null };
}

/** Прокси профиля Dolphin: host/порт/тип/логин (пароль не читаем). null — у профиля нет прокси. */
async function profileProxy(token: string, profileId: string): Promise<DolphinProxy | null> {
  const r = await dolphin<{ data?: Record<string, unknown> } & Record<string, unknown>>(token, "GET", `/browser_profiles/${profileId}`);
  if (r.status === 401 || r.status === 403) throw new Error(`Dolphin не принял токен команды (HTTP ${r.status})`);
  if (r.status === 404) throw new Error(`профиль ${profileId} не найден в Dolphin`);
  if (r.status >= 400) throw new Error(`Dolphin: HTTP ${r.status} при чтении профиля`);
  const d = (r.json.data && typeof r.json.data === "object" ? r.json.data : r.json) as Record<string, unknown>;
  let p = parseProxy(d.proxy);
  if (p && !p.host && p.id != null) {
    const pr = await dolphin<{ data?: unknown }>(token, "GET", `/proxy/${p.id}`);
    p = parseProxy(pr.json.data ?? pr.json) ?? p;
  }
  return p?.host ? p : null;
}

/**
 * Новый прокси в профиль Dolphin. Сначала правим сам профиль (proxy с полями), проверяем чтением; не сменился, а прокси
 * профиля — сохранённая запись Dolphin, — правим эту запись (/proxy/{id}). Тип (http/socks5) оставляем прежним.
 */
async function setProfileProxy(token: string, profileId: string, old: DolphinProxy, np: PlProxy): Promise<string> {
  const socks = /socks/i.test(old.type);
  const fields = { type: socks ? "socks5" : "http", host: np.ip, port: socks ? np.port_socks5 : np.port_http, login: np.username, password: np.password, name: `${np.ip} proxyline ${np.country}` };
  const changed = async () => (await profileProxy(token, profileId))?.host === np.ip;
  const a = await dolphin<unknown>(token, "PATCH", `/browser_profiles/${profileId}`, { proxy: fields });
  if (a.status < 400 && (await changed())) return "профиль Dolphin обновлён";
  if (old.id != null) {
    const b = await dolphin<unknown>(token, "PATCH", `/proxy/${old.id}`, fields);
    if (b.status < 400 && (await changed())) return `запись прокси Dolphin ${old.id} обновлена`;
    throw new Error(`Dolphin не принял новый прокси (профиль HTTP ${a.status}, запись прокси HTTP ${b.status})`);
  }
  throw new Error(`Dolphin не принял новый прокси (HTTP ${a.status})`);
}

// ───────── случаи ─────────

const fmtEnd = (iso: string) => new Date(iso).toLocaleString("ru-RU", { timeZone: "Europe/Kyiv", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });

async function note(c: UplProxyCase, text: string, data: Prisma.UplProxyCaseUpdateInput = {}): Promise<UplProxyCase> {
  const log = [...((c.log as LogLine[] | null) ?? []), { at: new Date().toISOString(), text: text.slice(0, 400) }].slice(-40);
  const next = await prisma.uplProxyCase.update({ where: { id: c.id }, data: { ...data, log: log as unknown as Prisma.InputJsonValue } });
  await prisma.uplEvent.create({ data: { pinSiteId: c.pinSiteId, taskId: c.taskId, kind: "proxy", result: data.stage === "manual" ? "error" : "ok", summary: `прокси: ${text}`.slice(0, 255) } }).catch(() => null);
  return next;
}

const inMin = (m: number) => new Date(Date.now() + m * 60_000);

/**
 * Сбой proxy_failed у задания → случай починки прокси профиля (один открытый на профиль: повторные сбои его же
 * только обновляют задание и день, чтобы повтор заливки был за свежий день).
 */
export async function openProxyCase(t: { id: string; pinSiteId: string; profileId: string; day: string; runId: string }, msg: string): Promise<void> {
  const open = await prisma.uplProxyCase.findFirst({ where: { profileId: t.profileId, stage: { in: OPEN } }, orderBy: { createdAt: "desc" } });
  const run = await prisma.uplRun.findUnique({ where: { id: t.runId }, select: { agentId: true } });
  if (open) {
    await prisma.uplProxyCase.update({ where: { id: open.id }, data: { taskId: t.id, day: t.day, agentId: run?.agentId ?? open.agentId, ...(open.pinSiteId !== t.pinSiteId ? { pinSiteId: t.pinSiteId } : {}) } });
    return;
  }
  const [site, prof] = await Promise.all([
    prisma.pinSite.findUnique({ where: { id: t.pinSiteId }, select: { teamId: true } }),
    prisma.uplProfile.findUnique({ where: { id: t.profileId }, select: { teamId: true } }),
  ]);
  const c = await prisma.uplProxyCase.create({ data: { pinSiteId: t.pinSiteId, profileId: t.profileId, taskId: t.id, agentId: run?.agentId ?? null, day: t.day, siteTeamId: site?.teamId ?? null, profileTeamId: prof?.teamId ?? null, stage: "check", nextAt: new Date() } });
  await note(c, `Dolphin не открыл профиль ${t.profileId}: ${msg.slice(0, 160)} — начинаю проверку прокси`);
}

/** Может ли портал сам починить прокси профиля: есть ключ Proxyline у команды сайта или профиля и автопочинка не выключена. */
export async function canFixProxy(pinSiteId: string, profileId: string): Promise<boolean> {
  const [site, prof] = await Promise.all([
    prisma.pinSite.findUnique({ where: { id: pinSiteId }, select: { teamId: true } }),
    prisma.uplProfile.findUnique({ where: { id: profileId }, select: { teamId: true } }),
  ]);
  const withKey = await proxyTeamIds([site?.teamId, prof?.teamId].filter((x): x is string => !!x));
  if (!withKey.length) return false;
  const off = await prisma.uplProxyKey.count({ where: { teamId: { in: withKey }, auto: false } });
  return off < withKey.length;
}

/** Ключи Proxyline, где искать прокси: команда сайта, потом команда профиля (у WexOra профили лежат в Dolphin Zewex). */
const keyTeams = (c: UplProxyCase) => [...new Set([c.siteTeamId, c.profileTeamId].filter((x): x is string => !!x))];

async function findProxy(c: UplProxyCase, ip: string, force = false): Promise<{ teamId: string; p: PlProxy } | null> {
  for (const teamId of keyTeams(c)) {
    const list = await teamProxies(teamId, force);
    const p = list?.find((x) => x.ip === ip);
    if (p) return { teamId, p };
  }
  return null;
}

const startOfDay = () => { const d = new Date(); d.setUTCHours(0, 0, 0, 0); return d; };

async function stepCheck(c: UplProxyCase, token: string): Promise<void> {
  const dp = await profileProxy(token, c.profileId);
  if (!dp) { await note(c, "у профиля в Dolphin нет прокси — назначьте прокси руками", { stage: "manual", result: "у профиля нет прокси" }); return; }
  const found = await findProxy(c, dp.host, c.checks > 0);
  if (!found) {
    const keys = keyTeams(c);
    const withKey = (await Promise.all(keys.map((t) => teamProxyKey(t)))).filter(Boolean).length;
    if (!withKey) { await note(c, "у команды не задан ключ Proxyline — прокси не проверить и не продлить", { stage: "manual", ip: dp.host, result: "нет ключа Proxyline" }); return; }
    // Прокси куплен не в Proxyline (владелец 18.12.2026): срок и «живость» не проверить, продлить нельзя. Покупаем новый
    // ключом команды сайта, но только со второго сбоя профиля за трое суток — первый считаем разовым и повторяем заливку.
    const siteKey = c.siteTeamId ? await teamProxyKey(c.siteTeamId) : null;
    if (!siteKey) { await note(c, `прокси ${dp.host} куплен не в Proxyline, а у команды сайта нет своего ключа Proxyline — добавьте командный ключ на странице «Ключи», и портал купит новый; пока замените руками`, { stage: "manual", ip: dp.host, result: "прокси не из Proxyline" }); return; }
    const before = await prisma.uplProxyCase.count({ where: { profileId: c.profileId, id: { not: c.id }, result: { in: [FOREIGN, FOREIGN_FIRST] }, createdAt: { gte: new Date(Date.now() - 3 * 86400_000) } } });
    if (before >= 1) { await note(c, `прокси ${dp.host} куплен не в Proxyline, и профиль не открывается уже не первый раз за трое суток — покупаю новый`, { ip: dp.host, stage: "replace", tries: 0, nextAt: new Date() }); return; }
    await note(c, `прокси ${dp.host} куплен не в Proxyline — проверить его нечем; первый сбой считаю разовым, повтор заливки через ${GLITCH_RETRY_MIN} мин (повторится — куплю новый)`, { ip: dp.host, stage: "retry", result: FOREIGN_FIRST, retryAt: inMin(GLITCH_RETRY_MIN), nextAt: inMin(GLITCH_RETRY_MIN) });
    return;
  }
  const { p, teamId } = found;
  const base = { ip: p.ip, plProxyId: p.id, plTeamId: teamId };
  if (new Date(p.date_end).getTime() < Date.now() + 3600_000) {
    await note(c, `прокси ${p.ip} (${p.country}) оплачен до ${fmtEnd(p.date_end)} — срок вышел, продлеваю`, { ...base, stage: "renew", tries: 0, nextAt: new Date() });
    return;
  }
  // Dolphin держит другой логин, чем выдан Proxyline, — данные в профиле устарели: прописываем верные.
  if (dp.login && p.username && dp.login !== p.username) {
    const how = await setProfileProxy(token, c.profileId, dp, p);
    await note(c, `в Dolphin у прокси ${p.ip} был старый логин — ${how}; повтор заливки через ${RETRY_AFTER_FIX_MIN} мин`, { ...base, stage: "retry", retryAt: inMin(RETRY_AFTER_FIX_MIN), nextAt: inMin(RETRY_AFTER_FIX_MIN) });
    return;
  }
  const live = await plAlive(p);
  const checks = c.checks + 1;
  if (live.ok) {
    const glitches = await prisma.uplProxyCase.count({ where: { profileId: c.profileId, id: { not: c.id }, result: { startsWith: "временный глюк" }, createdAt: { gte: new Date(Date.now() - 86400_000) } } });
    if (glitches >= 1) {
      await note(c, `прокси ${p.ip} оплачен до ${fmtEnd(p.date_end)} и с сервера отвечает, но Dolphin не открывает профиль второй раз за сутки — меняю прокси`, { ...base, checks, stage: "replace", tries: 0, nextAt: new Date() });
      return;
    }
    await note(c, `прокси ${p.ip} оплачен до ${fmtEnd(p.date_end)}, с сервера ${live.note} — временный глюк, повтор заливки через ${GLITCH_RETRY_MIN} мин`, { ...base, checks, stage: "retry", result: "временный глюк", retryAt: inMin(GLITCH_RETRY_MIN), nextAt: inMin(GLITCH_RETRY_MIN) });
    return;
  }
  if (checks < CHECK_TRIES) {
    await note(c, `прокси ${p.ip} оплачен до ${fmtEnd(p.date_end)}, но не отвечает (${live.note}) — проверю ещё раз через 10 мин (${checks} из ${CHECK_TRIES})`, { ...base, checks, nextAt: inMin(10) });
    return;
  }
  await note(c, `прокси ${p.ip} не отвечает ${CHECK_TRIES} проверки подряд (${live.note}), хотя оплачен до ${fmtEnd(p.date_end)} — меняю`, { ...base, checks, stage: "replace", tries: 0, nextAt: new Date() });
}

async function period(teamId: string): Promise<number> {
  return (await prisma.uplProxyKey.findUnique({ where: { teamId }, select: { period: true } }))?.period ?? 30;
}

async function stepRenew(c: UplProxyCase): Promise<void> {
  const teamId = c.plTeamId!;
  const key = await teamProxyKey(teamId);
  if (!key || c.plProxyId == null) { await note(c, "ключ Proxyline команды пропал — продлить нечем", { stage: "manual", result: "нет ключа Proxyline" }); return; }
  const used = await prisma.uplProxyCase.count({ where: { plTeamId: teamId, renewedAt: { gte: startOfDay() } } });
  if (used >= RENEW_PER_DAY) { await note(c, `за сутки уже ${used} продлений по команде — предел ${RENEW_PER_DAY}, продлите руками`, { stage: "manual", result: "предел продлений за сутки" }); return; }
  const days = await period(teamId);
  const tries = c.tries + 1;
  try {
    // Proxyline не сообщает цену продления заранее — считаем по балансу до и после.
    const before = (await teamProxyBalance(teamId, true))?.balance ?? null;
    const out = await plRenew(key, c.plProxyId, days);
    const p = out.find((x) => x.id === c.plProxyId) ?? out[0];
    forgetTeamProxies(teamId); forgetTeamBalance(teamId);
    const after = before != null ? (await teamProxyBalance(teamId, true))?.balance ?? null : null;
    const cost = before != null && after != null && before > after ? Math.round((before - after) * 100) / 100 : null;
    await note(c, `продлён на ${days} дн.${p?.date_end ? `, теперь до ${fmtEnd(p.date_end)}` : ""}${cost != null ? `, списано ${cost}` : ""} — повтор заливки, как только прокси ответит`, { tries, renewedAt: new Date(), spent: cost, stage: "retry", result: `продлён на ${days} дн.`, retryAt: inMin(RETRY_AFTER_FIX_MIN), nextAt: inMin(RETRY_AFTER_FIX_MIN) });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (tries < RENEW_TRIES) await note(c, `продление не прошло (${msg}) — ещё раз через 15 мин (${tries} из ${RENEW_TRIES})`, { tries, nextAt: inMin(15) });
    else await note(c, `продление не прошло ${RENEW_TRIES} раза (${msg}) — меняю прокси`, { tries: 0, stage: "replace", nextAt: new Date() });
  }
}

async function stepReplace(c: UplProxyCase, token: string): Promise<void> {
  const dp = await profileProxy(token, c.profileId);
  // Новый уже куплен в прошлой попытке, но Dolphin не обновился — второй раз не покупаем, только пробуем вписать.
  let np = (c.newProxy as PlProxy | null) ?? null;
  const buyTeam = c.buyTeamId ?? (c.siteTeamId && (await teamProxyKey(c.siteTeamId)) ? c.siteTeamId : c.plTeamId);
  if (!buyTeam) { await note(c, "нет ключа Proxyline, чтобы купить новый прокси", { stage: "manual", result: "нет ключа Proxyline" }); return; }
  if (!dp) { await note(c, "у профиля в Dolphin нет прокси — назначьте прокси руками", { stage: "manual", result: "у профиля нет прокси" }); return; }
  const tries = c.tries + 1;
  try {
    if (!np) {
      const key = await teamProxyKey(buyTeam);
      if (!key) throw new ProxylineError("ключ Proxyline команды пропал");
      const bought = await prisma.uplProxyCase.count({ where: { buyTeamId: buyTeam, boughtAt: { gte: startOfDay() } } });
      if (bought >= BUY_PER_DAY) { await note(c, `за сутки уже куплено ${bought} прокси по команде — предел ${BUY_PER_DAY}, замените руками`, { stage: "manual", result: "предел покупок за сутки" }); return; }
      // Страна новой покупки — всегда США (владелец 15.12.2026), тип — как у старого (обычно выделенный IPv4).
      const old = c.plTeamId && c.ip ? (await teamProxies(c.plTeamId))?.find((x) => x.ip === c.ip) : undefined;
      const country = BUY_COUNTRY;
      const type = old ? plOrderType(old) : "dedicated_ipv4";
      const days = await period(buyTeam);
      const amount = await plOrderAmount(key, type, country, days).catch(() => null);
      const bal = await teamProxyBalance(buyTeam, true);
      if (amount != null && bal?.balance != null && bal.balance < amount) {
        await note(c, `на балансе Proxyline ${bal.balance} — не хватает на новый прокси (${amount}); пополните баланс, попробую через час`, { tries, nextAt: inMin(60), ...(tries >= BUY_TRIES ? { stage: "manual", result: "мало денег на Proxyline" } : {}) });
        return;
      }
      np = await plNewOrder(key, type, country, days);
      forgetTeamProxies(buyTeam); forgetTeamBalance(buyTeam);
      c = await note(c, `куплен новый прокси ${np.ip} (${country}, ${type}, ${days} дн.${amount != null ? `, ${amount}` : ""}) до ${fmtEnd(np.date_end)}`, { newProxy: np as unknown as Prisma.InputJsonValue, buyTeamId: buyTeam, boughtAt: new Date(), spent: amount });
    }
    const how = await setProfileProxy(token, c.profileId, dp, np);
    await note(c, `прокси профиля заменён: ${dp.host} → ${np.ip} (${how}); повтор заливки, как только новый прокси ответит`, { tries, ip: np.ip, plProxyId: np.id, plTeamId: buyTeam, stage: "retry", result: `заменён на ${np.ip}`, retryAt: inMin(RETRY_AFTER_FIX_MIN), nextAt: inMin(RETRY_AFTER_FIX_MIN) });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (tries < BUY_TRIES) await note(c, `замена не прошла (${msg}) — ещё раз через 15 мин (${tries} из ${BUY_TRIES})`, { tries, nextAt: inMin(15) });
    else await note(c, `замена не прошла ${BUY_TRIES} раза (${msg})${np ? ` — новый прокси ${np.ip} куплен, впишите его в профиль Dolphin руками` : ""}`, { tries, stage: "manual", result: np ? `куплен ${np.ip}, Dolphin не обновлён` : "замена не прошла" });
  }
}

/** Повтор заливки: сайт за день ещё не залит, день не прошёл, в очереди его нет → новый запуск тем же агентом. */
/**
 * После продления или покупки прокси включается не сразу (15.12.2026: купленный 45.147.15.20 через 5 мин отвечал ECONNREFUSED).
 * Повтор заливки на неживом прокси снова упадёт и откроет новый случай — с покупкой ещё одного. Поэтому ждём, пока прокси
 * ответит с сервера (проверка раз в 5 мин, до READY_WAIT_MIN); не ожил — «нужны руки», повтор не создаём.
 */
const READY_WAIT_MIN = 60;
async function proxyReady(c: UplProxyCase): Promise<"ok" | "wait" | "dead"> {
  const fixedAt = c.boughtAt ?? c.renewedAt;
  if (!fixedAt || !c.ip || !c.plTeamId) return "ok";
  const p = (await teamProxies(c.plTeamId, true))?.find((x) => x.ip === c.ip);
  if (!p) return "ok";
  if ((await plAlive(p)).ok) return "ok";
  return Date.now() - fixedAt.getTime() < READY_WAIT_MIN * 60_000 ? "wait" : "dead";
}

async function stepRetry(c: UplProxyCase): Promise<void> {
  const ready = await proxyReady(c);
  if (ready === "wait") {
    const log = (c.log as LogLine[] | null) ?? [];
    if (!log.at(-1)?.text.startsWith("жду, пока")) c = await note(c, `жду, пока прокси ${c.ip} начнёт отвечать (Proxyline включает его не сразу) — проверяю раз в 5 мин, до ${READY_WAIT_MIN} мин`);
    await prisma.uplProxyCase.update({ where: { id: c.id }, data: { nextAt: inMin(5) } });
    return;
  }
  if (ready === "dead") { await note(c, `прокси ${c.ip} не ответил за ${READY_WAIT_MIN} мин после ${c.boughtAt ? "покупки" : "продления"} — проверьте его в кабинете Proxyline, повтор заливки не создаю`, { stage: "manual", result: "прокси не включился" }); return; }
  // Сбой был в визите за аналитикой/проверкой, а не в заливке — прокси исправлен, заливку не трогаем.
  const task = c.taskId ? await prisma.uplTask.findUnique({ where: { id: c.taskId }, select: { phase: true } }) : null;
  if (task && task.phase !== "upload") { await note(c, "сбой был не в заливке — повтор заливки не нужен", { stage: "done", retryAt: null }); return; }
  const [uploaded, queued] = await Promise.all([
    prisma.prjUpload.findUnique({ where: { pinSiteId_day: { pinSiteId: c.pinSiteId, day: c.day } }, select: { id: true } }),
    prisma.uplTask.findFirst({ where: { pinSiteId: c.pinSiteId, day: c.day, phase: "upload", status: { in: ["QUEUED", "LEASED"] } }, select: { id: true } }),
  ]);
  const done = (why: string) => note(c, why, { stage: "done", retryAt: null });
  if (uploaded) return void (await done("сайт за этот день уже залит — повтор не нужен"));
  if (queued) return void (await done("сайт уже в очереди заливки — повтор не нужен"));
  if (c.day !== todayKey(new Date(), TZ)) return void (await done(`день ${c.day} прошёл — повтор не создаю, сайт зальётся в следующем запуске`));
  const agent = c.agentId ? await prisma.uplAgent.findUnique({ where: { id: c.agentId }, select: { id: true, userId: true, revokedAt: true } }) : null;
  const me = agent && !agent.revokedAt ? await userAsCurrent(agent.userId) : null;
  if (!agent || !me) return void (await note(c, "агент, который заливал, недоступен — запустите сайт руками", { stage: "manual", result: "нет агента для повтора" }));
  const r = await createRun(me, { agentId: agent.id, day: c.day, siteIds: [c.pinSiteId], source: "retry", userId: null });
  if (r.runId) await note(c, "повтор заливки поставлен в очередь агента", { stage: "done", retryRunId: r.runId, retryAt: null });
  else await done(`повтор не создан: ${r.skipped.map((s) => s.reason).join("; ") || "нечего заливать"}`);
}

/** Тик (раз в минуту): берём созревшие случаи по одному, «бронируя» их на 5 минут, чтобы два тика не взяли один. */
export async function proxyTick(): Promise<number> {
  const due = await prisma.uplProxyCase.findMany({ where: { stage: { in: OPEN }, nextAt: { lte: new Date() } }, orderBy: { nextAt: "asc" }, take: 10 });
  let n = 0;
  for (const d of due) {
    const won = await prisma.uplProxyCase.updateMany({ where: { id: d.id, nextAt: d.nextAt, stage: d.stage }, data: { nextAt: inMin(5) } });
    if (!won.count) continue;
    const c = (await prisma.uplProxyCase.findUnique({ where: { id: d.id } }))!;
    n++;
    try {
      if (c.stage === "retry") { await stepRetry(c); continue; }
      // Без ключа Proxyline ни у одной команды и с выключенной автопочинкой — только запись.
      const withKey = await proxyTeamIds(keyTeams(c));
      if (!withKey.length) { await note(c, "у команды нет ключа Proxyline — прокси не проверить и не продлить; добавьте командный ключ Proxyline на странице «Ключи»", { stage: "manual", result: "нет ключа Proxyline" }); continue; }
      // Автопочинка включена по умолчанию; выключают галочкой в «Настройках» заливки.
      const off = new Set((await prisma.uplProxyKey.findMany({ where: { teamId: { in: withKey }, auto: false }, select: { teamId: true } })).map((k) => k.teamId));
      if (withKey.every((t) => off.has(t))) { await note(c, "автопочинка прокси у команды выключена — смените прокси руками", { stage: "manual", result: "автопочинка выключена" }); continue; }
      const token = await teamDolphinToken(c.profileTeamId);
      if (!token) { await note(c, "нет токена Dolphin команды профиля — прокси профиля не прочитать", { stage: "manual", result: "нет токена Dolphin" }); continue; }
      if (c.stage === "check") await stepCheck(c, token);
      else if (c.stage === "renew") await stepRenew(c);
      else if (c.stage === "replace") await stepReplace(c, token);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      // Сбой самого шага (Dolphin/Proxyline не ответили) — повтор через 10 минут, после 6 подряд — руками.
      const fails = c.errors + 1;
      await note(c, `шаг «${STAGE_LABEL[c.stage] ?? c.stage}» не выполнен: ${msg}${fails >= 6 ? " — сдаюсь, нужны руки" : " — повтор через 10 мин"}`, fails >= 6 ? { errors: fails, stage: "manual", result: msg.slice(0, 190) } : { errors: fails, nextAt: inMin(10) });
    }
  }
  return n;
}

export type ProxyCaseRow = { id: string; site: string; profileId: string; ip: string | null; stage: string; result: string | null; createdAt: Date; updatedAt: Date; log: LogLine[]; spent: number | null };

/** Журнал для «Настроек»: последние случаи по командам, которые видит человек. */
export async function proxyCaseRows(teamIds: string[] | "all", take = 30): Promise<ProxyCaseRow[]> {
  const where: Prisma.UplProxyCaseWhereInput = teamIds === "all" ? {} : { OR: [{ siteTeamId: { in: teamIds } }, { profileTeamId: { in: teamIds } }] };
  const rows = await prisma.uplProxyCase.findMany({ where, orderBy: { createdAt: "desc" }, take });
  const sites = new Map((await prisma.pinSite.findMany({ where: { id: { in: rows.map((r) => r.pinSiteId) } }, select: { id: true, name: true } })).map((s) => [s.id, s.name]));
  return rows.map((r) => ({ id: r.id, site: sites.get(r.pinSiteId) ?? "сайт", profileId: r.profileId, ip: r.ip, stage: r.stage, result: r.result, createdAt: r.createdAt, updatedAt: r.updatedAt, log: (r.log as LogLine[] | null) ?? [], spent: r.spent }));
}
