"use server";
/** Заливка в Pinterest (Pin Uploader): агенты и токены, сопоставление сайт ↔ профиль Dolphin, запуски, настройки. */
import { revalidatePath } from "next/cache";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { encryptSecret, secretHint } from "@/lib/crypto";
import { TZ } from "@/lib/pins/runs/stats";
import { todayKey } from "@/lib/pins/schedule/math";
import { agentFor, isAdmin, requireUploader, runFor, visiblePinSites } from "@/lib/uploader/access";
import type { CurrentUser } from "@/lib/auth";
import { issueAgentToken } from "@/lib/uploader/agent";
import { publishAgentBuild } from "@/lib/uploader/release";
import { createRun, retryFailed, stopRun, uplSettings } from "@/lib/uploader/runs";
import { ACCOUNT_STATUS_LABELS, DEFAULT_HUMANIZE, HUMANIZE_FIELDS, isDay, parseHumanize, parseSchedule, type UplHumanize } from "@/lib/uploader/types";
import { suggestProfiles } from "@/lib/uploader/match";
import { setFor } from "@/lib/uploader/sets";
import { agentTeamId, agentTeamOptions, profileAllowed, profileScope, teamTokenRows } from "@/lib/uploader/teams";
import { metrikaCounters } from "@/lib/projects/stats";
import { ezoicDomains, mediavineKeyInfo, mediavineSites, siteTeams } from "@/lib/projects/revenue";
import { PL_PERIODS, proxyTeamIds } from "@/lib/uploader/proxyline";

export type FormState = { error?: string; ok?: string };
export type TokenState = FormState & { token?: string };
export type StartState = FormState & { runId?: string; skipped?: Array<{ siteName: string; reason: string }> };

const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const fail = (e: unknown): FormState => ({ error: e instanceof Error ? e.message : String(e) });
const BASE = "/pinterest/uploader";
const refresh = (...paths: string[]) => { revalidatePath(BASE); for (const p of paths) revalidatePath(p); };

// ───────────── агенты ─────────────

export async function issueAgentAction(_p: TokenState, f: FormData): Promise<TokenState> {
  const me = await requireUploader();
  try {
    const teams = await agentTeamOptions(me);
    const teamId = str(f, "teamId") || me.activeTeamId || (teams.length === 1 ? teams[0].id : "");
    if (!teams.some((t) => t.id === teamId)) throw new Error("Выберите команду агента: он получит токен Dolphin этой команды");
    const { token } = await issueAgentToken(me.id, str(f, "name") || `Агент ${me.name}`, teamId);
    refresh(`${BASE}/agents`);
    return { ok: "Токен выдан. Скопируйте его сейчас — второй раз он не показывается.", token };
  } catch (e) { return fail(e); }
}

export async function revokeAgentAction(agentId: string): Promise<FormState> {
  const me = await requireUploader();
  try {
    const a = await agentFor(me, agentId);
    await prisma.uplAgent.update({ where: { id: a.id }, data: { revokedAt: new Date(), status: "offline" } });
    await prisma.uplRun.updateMany({ where: { agentId: a.id, status: { in: ["QUEUED", "RUNNING", "VERIFY_WAIT", "VERIFYING"] } }, data: { status: "STOPPED", stopRequested: true, finishedAt: new Date(), error: "агент отозван" } });
    refresh(`${BASE}/agents`);
    return { ok: "Агент отозван" };
  } catch (e) { return fail(e); }
}

/** Настройки агента: параллельность и расписание (сохраняется при смене любого поля). */
export async function saveAgentAction(_p: FormState, f: FormData): Promise<FormState> {
  const me = await requireUploader();
  try {
    const a = await agentFor(me, str(f, "agentId"));
    const parallel = Math.max(1, Math.min(5, Number(str(f, "parallel")) || 1));
    const time = str(f, "time");
    const setId = str(f, "setId");
    if (setId && !(await setFor(me, setId))) throw new Error("Набор не найден");
    const schedule = { enabled: str(f, "enabled") === "on", time: /^\d{2}:\d{2}$/.test(time) ? time : parseSchedule(a.schedule).time, tz: str(f, "tz") || parseSchedule(a.schedule).tz, setId: setId || null };
    const name = str(f, "name").slice(0, 120) || a.name;
    const teamId = str(f, "teamId");
    if (teamId && !(await agentTeamOptions(me)).some((t) => t.id === teamId)) throw new Error("Нет доступа к этой команде");
    await prisma.uplAgent.update({ where: { id: a.id }, data: { name, settings: { parallel }, schedule, ...(teamId ? { teamId } : {}) } });
    refresh(`${BASE}/agents`);
    return { ok: "Сохранено" };
  } catch (e) { return fail(e); }
}

/** Загрузка сборки агента (ZIP) — только админ. */
export async function uploadAgentBuildAction(_p: FormState, f: FormData): Promise<FormState> {
  const me = await requireUploader();
  if (!isAdmin(me)) return { error: "Только администратор" };
  const file = f.get("zip");
  const version = str(f, "version");
  if (!(file instanceof File) || !file.size) return { error: "Выберите ZIP со сборкой" };
  if (file.size > 150 * 1024 * 1024) return { error: "ZIP больше 150 МБ" };
  try {
    await publishAgentBuild(version, Buffer.from(await file.arrayBuffer()));
    refresh(`${BASE}/agents`);
    return { ok: `Сборка ${version} опубликована` };
  } catch (e) { return fail(e); }
}

// ───────────── сопоставление ─────────────

/** Привязка профиля к сайту с проверками (1 сайт = 1 профиль). Пустой profileId — снять. */
async function bindProfile(me: CurrentUser, pinSiteId: string, profileId: string): Promise<string> {
    const site = (await visiblePinSites(me)).find((s) => s.id === pinSiteId);
    if (!site) throw new Error("Сайт не найден или закрыт для вас");
    const profile = profileId ? await prisma.uplProfile.findUnique({ where: { id: profileId } }) : null;
    if (profileId && !profile) throw new Error("Профиль не найден в списке агентов");
    if (profile && !profileAllowed(await profileScope(me), site, profile)) throw new Error(`Профиль «${profile.name}» из Dolphin другой команды — сайту можно привязать только профиль своей команды (или из Dolphin вашего агента, если у команды сайта своего Dolphin нет)`);
    const taken = profileId ? await prisma.uplAccount.findFirst({ where: { profileId, pinSiteId: { not: pinSiteId } }, select: { pinSiteId: true } }) : null;
    if (taken) {
      const other = await prisma.pinSite.findUnique({ where: { id: taken.pinSiteId }, select: { name: true } });
      throw new Error(`Профиль «${profile!.name}» уже привязан к сайту «${other?.name ?? "?"}» (1 сайт = 1 профиль)`);
    }
    await prisma.uplAccount.upsert({
      where: { pinSiteId },
      update: { profileId: profile?.id ?? null, profileName: profile?.name ?? null, ...(profile ? {} : { pinUsername: null }) },
      create: { pinSiteId, profileId: profile?.id ?? null, profileName: profile?.name ?? null },
    });
    return profile ? `Привязан профиль «${profile.name}»` : "Сопоставление снято";
}

/** Сайт ↔ профиль Dolphin (селект отправляется сам). Пустое значение — снять сопоставление. */
export async function setProfileAction(_p: FormState, f: FormData): Promise<FormState> {
  const me = await requireUploader();
  try {
    const ok = await bindProfile(me, str(f, "pinSiteId"), str(f, "profileId"));
    refresh(`${BASE}/mapping`);
    return { ok };
  } catch (e) { return fail(e); }
}

/** Принять одно предложение автосопоставления. */
export async function acceptSuggestionAction(pinSiteId: string, profileId: string): Promise<FormState> {
  const me = await requireUploader();
  try {
    const ok = await bindProfile(me, pinSiteId, profileId);
    refresh(`${BASE}/mapping`);
    return { ok };
  } catch (e) { return fail(e); }
}

/** Принять все однозначные предложения (домен сайта найден ровно в одном свободном профиле). */
export async function acceptAllSureAction(): Promise<FormState> {
  const me = await requireUploader();
  try {
    const sites = await visiblePinSites(me);
    const [profiles, accounts] = await Promise.all([prisma.uplProfile.findMany({ select: { id: true, name: true, tags: true, teamId: true } }), prisma.uplAccount.findMany({ where: { profileId: { not: null } }, select: { pinSiteId: true, profileId: true } })]);
    const scope = await profileScope(me);
    const sug = suggestProfiles(sites, profiles, accounts, (s, p) => profileAllowed(scope, s, p));
    let n = 0;
    for (const [siteId, list] of sug) {
      if (!list[0]?.sure) continue;
      try { await bindProfile(me, siteId, list[0].profileId); n++; } catch { /* занято между запросами — пропускаем */ }
    }
    refresh(`${BASE}/mapping`);
    return n ? { ok: `Сопоставлено: ${n}` } : { error: "Однозначных предложений нет" };
  } catch (e) { return fail(e); }
}

// ───────────── наборы сайтов ─────────────

export async function saveSetAction(_p: FormState, f: FormData): Promise<FormState> {
  const me = await requireUploader();
  const id = str(f, "id"), name = str(f, "name").slice(0, 120);
  if (!name) return { error: "Введите название набора" };
  try {
    const visible = new Set((await visiblePinSites(me)).map((s) => s.id));
    const siteIds = [...new Set(f.getAll("site").map(String).filter((x) => visible.has(x)))];
    if (id) {
      if (!(await setFor(me, id))) throw new Error("Набор не найден");
      await prisma.uplSet.update({ where: { id }, data: { name, siteIds } });
    } else {
      await prisma.uplSet.create({ data: { userId: me.id, name, siteIds } });
    }
    refresh(`${BASE}/sets`, `${BASE}/agents`);
    return { ok: `Набор «${name}»: ${siteIds.length} сайт(ов)` };
  } catch (e) { return fail(e); }
}

export async function deleteSetAction(_p: FormState, f: FormData): Promise<FormState> {
  const me = await requireUploader();
  const id = str(f, "id");
  try {
    if (!(await setFor(me, id))) throw new Error("Набор не найден");
    await prisma.uplSet.delete({ where: { id } });
    refresh(`${BASE}/sets`, `${BASE}/agents`);
    return { ok: "Набор удалён" };
  } catch (e) { return fail(e); }
}

/** Состояние аккаунта вручную: снять паузу / «нужен вход» / выключить. */
export async function setAccountStatusAction(_p: FormState, f: FormData): Promise<FormState> {
  const me = await requireUploader();
  const pinSiteId = str(f, "pinSiteId"), status = str(f, "status");
  if (!(status in ACCOUNT_STATUS_LABELS)) return { error: "Неизвестный статус" };
  try {
    if (!(await visiblePinSites(me)).some((s) => s.id === pinSiteId)) throw new Error("Сайт не найден или закрыт для вас");
    await prisma.uplAccount.upsert({
      where: { pinSiteId },
      update: { status, ...(status === "ok" ? { pausedUntil: null, blockStep: 0, lastError: null } : {}) },
      create: { pinSiteId, status },
    });
    await prisma.uplEvent.create({ data: { pinSiteId, kind: "manual", result: "ok", summary: `${me.name}: статус → ${ACCOUNT_STATUS_LABELS[status as keyof typeof ACCOUNT_STATUS_LABELS]}` } });
    refresh(`${BASE}/mapping`);
    return { ok: "Сохранено" };
  } catch (e) { return fail(e); }
}

// ───────────── запуски ─────────────

/** «Запустить»: выбранные сайты (или все с файлом на день) → запуск на агенте. */
/**
 * Сайты запуска по агентам (01.12.2026): профиль Dolphin сайта открывает только агент команды этого профиля. Раньше сайты
 * с профилем другой команды пропускались («запускайте агентом этой команды») — владелец выбрал агента Никиты, и 11 сайтов
 * с профилями из Dolphin Zewex не залились. Теперь такой сайт уходит отдельным запуском агенту команды профиля:
 * сначала своему агенту человека (на связи — первым), иначе любому агенту этой команды. Нет такого агента — остаётся
 * у выбранного (createRun пропустит его с причиной).
 */
async function splitByAgent(me: CurrentUser, agentId: string, siteIds: string[]): Promise<Array<{ agentId: string; agentName: string; siteIds: string[] }>> {
  const chosen = await agentFor(me, agentId);
  const chosenTeam = await agentTeamId(chosen);
  const accounts = await prisma.uplAccount.findMany({ where: { pinSiteId: { in: siteIds }, profileId: { not: null } }, select: { pinSiteId: true, profileId: true } });
  const profTeam = new Map((await prisma.uplProfile.findMany({ where: { id: { in: accounts.map((a) => a.profileId!) } }, select: { id: true, teamId: true } })).map((p) => [p.id, p.teamId]));
  const siteTeam = new Map(accounts.map((a) => [a.pinSiteId, profTeam.get(a.profileId!) ?? null]));
  const agents = await prisma.uplAgent.findMany({ where: { revokedAt: null }, select: { id: true, name: true, userId: true, teamId: true, status: true } });
  const withTeam = await Promise.all(agents.map(async (a) => ({ ...a, team: await agentTeamId(a) })));
  const pick = (team: string) => withTeam
    .filter((a) => a.team === team && (isAdmin(me) || a.userId === me.id))
    .sort((a, b) => Number(b.userId === me.id) - Number(a.userId === me.id) || Number(b.status !== "offline") - Number(a.status !== "offline"))[0];
  const out = new Map<string, { agentId: string; agentName: string; siteIds: string[] }>();
  const add = (id: string, name: string, site: string) => (out.get(id) ?? out.set(id, { agentId: id, agentName: name, siteIds: [] }).get(id)!).siteIds.push(site);
  for (const id of siteIds) {
    const team = siteTeam.get(id);
    const a = team && team !== chosenTeam ? pick(team) : null;
    if (a) add(a.id, a.name, id); else add(chosen.id, chosen.name, id);
  }
  return [...out.values()].sort((a, b) => Number(b.agentId === chosen.id) - Number(a.agentId === chosen.id));
}

export async function startRunAction(_p: StartState, f: FormData): Promise<StartState> {
  const me = await requireUploader();
  const agentId = str(f, "agentId");
  const day = str(f, "day") || todayKey(new Date(), TZ);
  if (!isDay(day)) return { error: "Неверный день" };
  const siteIds = f.getAll("site").map(String).filter(Boolean);
  const parallelRaw = Number(str(f, "parallel"));
  const force = str(f, "force") === "on";
  if (!agentId) return { error: "Выберите агента (он должен быть запущен на ПК)" };
  if (!siteIds.length) return { error: "Отметьте хотя бы один сайт" };
  try {
    const parallel = Number.isFinite(parallelRaw) && parallelRaw >= 1 ? parallelRaw : undefined;
    const groups = await splitByAgent(me, agentId, siteIds);
    const runs: Array<{ agent: string; runId: string; queued: number }> = [];
    const skipped: Array<{ siteName: string; reason: string }> = [];
    for (const g of groups) {
      const r = await createRun(me, { agentId: g.agentId, day, siteIds: g.siteIds, parallel: g.agentId === agentId ? parallel : undefined, force });
      skipped.push(...r.skipped);
      if (r.runId) runs.push({ agent: g.agentName, runId: r.runId, queued: r.queued });
    }
    refresh(`${BASE}/runs`);
    if (!runs.length) return { error: `Нечего запускать: ${skipped.map((s) => `${s.siteName} — ${s.reason}`).join("; ")}`, skipped };
    const main = runs.find((r) => r.runId) ?? runs[0];
    const parts = runs.length > 1 ? `; по агентам: ${runs.map((r) => `«${r.agent}» — ${r.queued}`).join(", ")} (сайты ушли агенту команды своего профиля Dolphin)` : "";
    return { ok: `Запуск создан: ${runs.reduce((n, r) => n + r.queued, 0)} сайт(ов)${skipped.length ? `, пропущено ${skipped.length}` : ""}${parts}`, runId: main.runId, skipped };
  } catch (e) { return fail(e); }
}

export async function stopRunAction(_p: FormState, f: FormData): Promise<FormState> {
  const me = await requireUploader();
  const id = str(f, "id");
  try {
    if (!(await runFor(me, id))) throw new Error("Запуск не найден");
    await stopRun(id);
    refresh(`${BASE}/runs`, `${BASE}/runs/${id}`);
    return { ok: "Остановка: ждущие задания сняты, текущее агент завершит" };
  } catch (e) { return fail(e); }
}

export async function retryRunAction(_p: FormState, f: FormData): Promise<FormState> {
  const me = await requireUploader();
  const id = str(f, "id");
  try {
    if (!(await runFor(me, id))) throw new Error("Запуск не найден");
    const n = await retryFailed(id);
    refresh(`${BASE}/runs`, `${BASE}/runs/${id}`);
    return n ? { ok: `В очередь снова: ${n}` } : { error: "Нечего повторять" };
  } catch (e) { return fail(e); }
}

export async function deleteRunAction(_p: FormState, f: FormData): Promise<FormState> {
  const me = await requireUploader();
  const id = str(f, "id");
  try {
    const run = await runFor(me, id);
    if (!run) throw new Error("Запуск не найден");
    if (["RUNNING", "VERIFYING"].includes(run.status)) throw new Error("Сначала остановите запуск");
    await prisma.uplRun.delete({ where: { id } });
    refresh(`${BASE}/runs`);
    return { ok: "Запуск удалён" };
  } catch (e) { return fail(e); }
}

// ───────────── настройки ─────────────

/** Токен Dolphin API команды: админ — любой команды, лид — своей. Агенты команды получат его при следующем выходе на связь. */
export async function saveDolphinTokenAction(_p: FormState, f: FormData): Promise<FormState> {
  const me = await requireUploader();
  const teamId = str(f, "teamId");
  const row = (await teamTokenRows(me)).find((t) => t.teamId === teamId);
  if (!row?.canEdit) return { error: "Токен команды меняет администратор или лид этой команды" };
  const token = str(f, "token");
  if (!token) return { error: "Вставьте токен Dolphin API" };
  try {
    const data = { tokenEnc: encryptSecret(token), hint: secretHint(token), updatedById: me.id };
    await prisma.uplTeamToken.upsert({ where: { teamId }, update: data, create: { teamId, ...data } });
    refresh(`${BASE}/settings`, `${BASE}/agents`);
    return { ok: `Токен Dolphin команды «${row.teamName}» сохранён; её агенты получат его при следующем выходе на связь` };
  } catch (e) { return fail(e); }
}

/** Автопочинка прокси команды вкл/выкл и срок продления/покупки. */
export async function saveProxyOptionsAction(_p: FormState, f: FormData): Promise<FormState> {
  const me = await requireUploader();
  const teamId = str(f, "teamId");
  const row = (await teamTokenRows(me)).find((t) => t.teamId === teamId);
  if (!row?.canEdit) return { error: "Настройки команды меняет администратор или лид этой команды" };
  const period = Number(str(f, "period"));
  if (!(PL_PERIODS as readonly number[]).includes(period)) return { error: "Срок — одно из значений Proxyline: 5, 10, 20, 30, 60, 90… 360 дней" };
  try {
    if (!(await proxyTeamIds([teamId])).length) return { error: "Сначала добавьте командный ключ Proxyline на странице «Ключи»" };
    const data = { auto: f.get("auto") === "on", period, updatedById: me.id };
    await prisma.uplProxyKey.upsert({ where: { teamId }, update: data, create: { teamId, ...data } });
    refresh(`${BASE}/settings`);
    return { ok: `Сохранено: автопочинка ${f.get("auto") === "on" ? "включена" : "выключена"}, срок ${period} дн.` };
  } catch (e) { return fail(e); }
}

/** «Обновить профили»: агенты команды пришлют список профилей Dolphin при следующем опросе (раз в 20 с), а не через час. */
export async function askProfilesAction(_p: FormState, f: FormData): Promise<FormState> {
  const me = await requireUploader();
  const teamId = str(f, "teamId");
  if (me.role !== "ADMIN" && !me.teams.some((t) => t.id === teamId)) return { error: "Это не ваша команда" };
  try {
    const agents = await prisma.uplAgent.findMany({ where: { teamId, revokedAt: null }, select: { id: true, status: true, version: true } });
    if (!agents.length) return { error: "У команды нет агента — добавьте его на странице «Агенты»" };
    await prisma.uplAgent.updateMany({ where: { id: { in: agents.map((a) => a.id) } }, data: { profilesAsked: new Date() } });
    refresh(`${BASE}/mapping`, `${BASE}/agents`);
    const online = agents.filter((a) => a.status !== "offline").length;
    return online
      ? { ok: "Запросил у агента свежий список профилей Dolphin — появится в течение минуты, обновите страницу" }
      : { ok: "Запрос сохранён, но агент команды не на связи: профили придут, когда он запустится (окно Zewex Uploader на ПК)" };
  } catch (e) { return fail(e); }
}

/** Токен Яндекс Метрики команды: проверяем запросом списка счётчиков, храним зашифрованным; первый сбор — в течение 10 минут. */
export async function saveMetrikaTokenAction(_p: FormState, f: FormData): Promise<FormState> {
  const me = await requireUploader();
  const teamId = str(f, "teamId");
  const row = (await teamTokenRows(me)).find((t) => t.teamId === teamId);
  if (!row?.canEdit) return { error: "Токен команды меняет администратор или лид этой команды" };
  const token = str(f, "token").replace(/^OAuth\s+/i, "");
  if (!token) return { error: "Вставьте токен Яндекс Метрики" };
  try {
    const counters = await metrikaCounters(token);
    const data = { tokenEnc: encryptSecret(token), hint: secretHint(token), updatedById: me.id, lastSyncAt: null, lastTryAt: null, lastError: null };
    await prisma.prjMetrikaToken.upsert({ where: { teamId }, update: data, create: { teamId, ...data } });
    refresh(`${BASE}/settings`);
    return { ok: `Токен принят: Метрика отдала ${counters.length} счётчиков. Первый сбор начнётся в течение 10 минут, дальше — каждую ночь; цифры появятся на вкладке «Трафик» таблицы команды.` };
  } catch (e) { return fail(e); }
}

/** Аккаунт Ezoic команды (доходы — только главный админ): ключ проверяем запросом списка сайтов, храним зашифрованным; у команды может быть несколько аккаунтов. */
export async function addEzoicAccountAction(_p: FormState, f: FormData): Promise<FormState> {
  const me = await requireUploader();
  if (!me.superAdmin) return { error: "Аккаунты рекламных сетей подключает только главный администратор" };
  const teamId = str(f, "teamId");
  const team = await prisma.team.findUnique({ where: { id: teamId }, select: { name: true } });
  if (!team) return { error: "Команда не найдена" };
  const key = str(f, "key");
  if (!key) return { error: "Вставьте ключ API Ezoic" };
  // Не отправляем в Ezoic то, что на ключ не похоже: браузер подставлял в поле сохранённый пароль (03.12.2026).
  if (key.length < 24 || !/^[A-Za-z0-9_-]+$/.test(key)) return { error: "Это не похоже на ключ API Ezoic: ключ — длинная строка из букв и цифр со страницы pubdash.ezoic.com/settings/api. Если поле заполнилось само — сотрите и вставьте ключ." };
  try {
    const domains = await ezoicDomains(key);
    const hint = secretHint(key);
    const label = (str(f, "label") || `Ezoic ${domains[0]?.domain ?? hint}`).slice(0, 120);
    // Тот же ключ у той же команды — обновляем запись, а не плодим второй аккаунт с теми же сайтами.
    const same = await prisma.prjRevAccount.findFirst({ where: { teamId, source: "ezoic", hint }, select: { id: true } });
    const data = { secretEnc: encryptSecret(key), hint, label, updatedById: me.id, lastSyncAt: null, lastTryAt: null, lastError: null };
    if (same) await prisma.prjRevAccount.update({ where: { id: same.id }, data });
    else await prisma.prjRevAccount.create({ data: { teamId, source: "ezoic", ...data } });
    refresh(`${BASE}/settings`);
    return { ok: `Ключ принят: в аккаунте Ezoic сайтов — ${domains.length}. Первый сбор начнётся в течение 10 минут, дальше — каждые 6 часов; цифры появятся на вкладке «Доходы» в таблицах команд, чьи это сайты.` };
  } catch (e) { return fail(e); }
}

export type MvKeyResult = { ok?: string; error?: string; needTeam?: boolean };

/**
 * Аккаунт Mediavine: ключ — JWT из браузера (localStorage кабинета), проверяем запросом списка сайтов, храним зашифрованным.
 * Новый ключ того же пользователя Mediavine заменяет старый (ключ живёт 7 дней), собранные дни остаются.
 * Без teamId годится только для замены ключа уже подключённого аккаунта — иначе needTeam.
 */
async function saveMediavineKey(me: CurrentUser, raw: string, teamId: string, labelIn: string): Promise<MvKeyResult> {
  if (!me.superAdmin) return { error: "Аккаунты рекламных сетей подключает только главный администратор" };
  const key = raw.trim().replace(/^"+|"+$/g, "").replace(/^Bearer\s+/i, "").trim();
  const info = mediavineKeyInfo(key);
  if (!info) return { error: "Это не похоже на ключ Mediavine. Нужна строка jwt: около 270 символов, начинается с «eyJ», внутри две точки." };
  const till = new Date(info.exp).toLocaleDateString("ru-RU", { day: "2-digit", month: "2-digit" });
  if (Date.parse(info.exp) < Date.now()) return { error: `Этот ключ уже истёк ${till}. В кабинете Mediavine нажмите Sign out, войдите снова и нажмите закладку ещё раз.` };
  const hint = `id ${info.userId}`;
  const same = await prisma.prjRevAccount.findFirst({ where: { source: "mediavine", hint }, select: { id: true, label: true } });
  if (!same) {
    if (!teamId) return { needTeam: true };
    if (!(await prisma.team.findUnique({ where: { id: teamId }, select: { id: true } }))) return { error: "Команда не найдена" };
  }
  try {
    const sites = await mediavineSites(key);
    const label = (labelIn || same?.label || `Mediavine ${sites[0]?.domain ?? hint}`).slice(0, 120);
    const data = { secretEnc: encryptSecret(key), hint, label, updatedById: me.id, lastSyncAt: null, lastTryAt: null, lastError: null };
    if (same) await prisma.prjRevAccount.update({ where: { id: same.id }, data });
    else await prisma.prjRevAccount.create({ data: { teamId, source: "mediavine", ...data } });
    refresh(`${BASE}/settings`); refresh(`${BASE}/mediavine`);
    return { ok: `Ключ принят и действует до ${till}. Сайтов в аккаунте Mediavine: ${sites.length}. Сбор доходов начнётся в течение 10 минут, дальше — каждые 6 часов.` };
  } catch (e) { return { error: e instanceof Error ? e.message : String(e) }; }
}

/** Форма в настройках: ключ вставлен руками. */
export async function addMediavineAccountAction(_p: FormState, f: FormData): Promise<FormState> {
  const r = await saveMediavineKey(await requireUploader(), str(f, "key"), str(f, "teamId"), str(f, "label"));
  return r.ok ? { ok: r.ok } : { error: r.error ?? "Выберите команду" };
}

/** Закладка «Ключ Mediavine → портал»: ключ пришёл со страницы кабинета; команда нужна только для нового аккаунта. */
export async function saveMediavineKeyAction(key: string, teamId = ""): Promise<MvKeyResult> {
  return saveMediavineKey(await requireUploader(), String(key ?? "").slice(0, 2000), String(teamId ?? ""), "");
}

export type ImResult = { ok?: string; error?: string; needTeam?: boolean };

/**
 * Закладка «IdealMedia → портал»: в кабинете IdealMedia закладка читает заработок и просмотры по сайтам за каждый день
 * (последние ~95 дней) и передаёт сюда. Аккаунт IdealMedia один на клиента кабинета; новый — спрашиваем команду (как у Mediavine).
 * Присланные дни перезаписываются целиком. payload: { c: id клиента или "", d: { "YYYY-MM-DD": [[домен, заработок, просмотры], …] } }.
 */
export async function saveIdealmediaAction(payload: string, teamId = ""): Promise<ImResult> {
  const me = await requireUploader();
  if (!me.superAdmin) return { error: "Доходы сетей передаёт только главный администратор" };
  let p: { c?: unknown; d?: unknown };
  try { p = JSON.parse(String(payload ?? "")); } catch { return { error: "Данные от закладки повреждены. Нажмите закладку в кабинете IdealMedia ещё раз." }; }
  const client = /^\d{1,12}$/.test(String(p.c ?? "")) ? String(p.c) : "";
  const rows: Array<{ day: string; site: string; revenue: number; pageviews: number }> = [];
  const days: string[] = [];
  for (const [day, list] of Object.entries((p.d ?? {}) as Record<string, unknown>)) {
    if (!/^20\d\d-\d\d-\d\d$/.test(day) || !Array.isArray(list)) continue;
    days.push(day);
    for (const x of list) {
      if (!Array.isArray(x)) continue;
      const site = String(x[0] ?? "").trim().toLowerCase().replace(/^www\./, "");
      const revenue = Number(x[1]), pageviews = Math.round(Number(x[2]));
      if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(site) || !Number.isFinite(revenue) || !Number.isFinite(pageviews)) continue;
      if (revenue > 0 || pageviews > 0) rows.push({ day, site, revenue: Math.round(revenue * 10_000) / 10_000, pageviews });
    }
  }
  if (!days.length) return { error: "Закладка не прислала ни одного дня. Войдите в кабинет IdealMedia и нажмите закладку ещё раз." };
  const hint = client ? `клиент ${client}` : "idealmedia";
  const same = await prisma.prjRevAccount.findFirst({ where: { source: "idealmedia", ...(client ? { hint } : {}) }, select: { id: true, teamId: true } });
  if (!same) {
    if (!teamId) return { needTeam: true };
    if (!(await prisma.team.findUnique({ where: { id: teamId }, select: { id: true } }))) return { error: "Команда не найдена" };
  }
  try {
    const acc = same ?? await prisma.prjRevAccount.create({ data: { teamId, source: "idealmedia", label: `IdealMedia ${client || ""}`.trim(), hint, secretEnc: encryptSecret("bookmark"), updatedById: me.id }, select: { id: true, teamId: true } });
    const teams = await siteTeams();
    const teamOf = (site: string) => teams.get(site) ?? acc.teamId;
    const data = [...new Map(rows.map((r) => [`${r.site}|${r.day}`, r])).values()].map((r) => ({ ...r, accountId: acc.id, source: "idealmedia", teamId: teamOf(r.site) }));
    await prisma.$transaction(async (tx) => {
      await tx.prjRevStat.deleteMany({ where: { accountId: acc.id, day: { in: days } } });
      for (let i = 0; i < data.length; i += 2000) await tx.prjRevStat.createMany({ data: data.slice(i, i + 2000) });
    }, { timeout: 60_000 });
    const names = new Map((await prisma.team.findMany({ select: { id: true, name: true } })).map((t) => [t.id, t.name]));
    const perSite = new Map<string, number>(); for (const r of data) perSite.set(r.site, (perSite.get(r.site) ?? 0) + 1);
    const sites = [...perSite].map(([site, n]) => ({ site, days: n, team: names.get(teamOf(site)) ?? "", ...(teams.has(site) ? {} : { unknown: true }) })).slice(0, 500);
    await prisma.prjRevAccount.update({ where: { id: acc.id }, data: { lastSyncAt: new Date(), lastTryAt: new Date(), lastError: null, sites, updatedById: me.id } });
    refresh(`${BASE}/idealmedia`, "/pinterest/analytics/connect");
    const total = data.reduce((s, r) => s + r.revenue, 0);
    const sorted = [...days].sort();
    return { ok: `Принято: ${days.length} дн. (${sorted[0]} — ${sorted[sorted.length - 1]}), сайтов с данными ${perSite.size}, заработок за эти дни $${total.toFixed(2)}.` };
  } catch (e) { return { error: e instanceof Error ? e.message : String(e) }; }
}

/** Отключить аккаунт рекламной сети: удаляется запись и все собранные по нему дни. */
export async function deleteRevAccountAction(_p: FormState, f: FormData): Promise<FormState> {
  const me = await requireUploader();
  if (!me.superAdmin) return { error: "Только главный администратор" };
  const id = str(f, "id");
  try {
    const acc = await prisma.prjRevAccount.findUnique({ where: { id }, select: { label: true } });
    if (!acc) return { error: "Аккаунт не найден" };
    await prisma.$transaction([prisma.prjRevStat.deleteMany({ where: { accountId: id } }), prisma.prjRevAccount.delete({ where: { id } })]);
    refresh(`${BASE}/settings`, "/pinterest/analytics/connect");
    return { ok: `Аккаунт «${acc.label}» отключён, его цифры убраны из «Доходов»` };
  } catch (e) { return fail(e); }
}

/** OAuth-клиент Google Cloud для подключения AdSense (Client ID + Client secret): вводит главный админ, секрет хранится зашифрованным. */
export async function saveGoogleClientAction(_p: FormState, f: FormData): Promise<FormState> {
  const me = await requireUploader();
  if (!me.superAdmin) return { error: "Только главный администратор" };
  const clientId = str(f, "clientId"), secret = str(f, "clientSecret");
  if (!/\.apps\.googleusercontent\.com$/.test(clientId)) return { error: "Client ID должен заканчиваться на .apps.googleusercontent.com — скопируйте его целиком" };
  if (!secret) return { error: "Вставьте Client secret" };
  try {
    const data = { clientId, secretEnc: encryptSecret(secret), updatedById: me.id };
    await prisma.prjGoogleClient.upsert({ where: { id: 1 }, update: data, create: { id: 1, ...data } });
    refresh(`${BASE}/settings`);
    return { ok: "Клиент Google сохранён. Теперь нажмите «Подключить AdSense» у нужной команды." };
  } catch (e) { return fail(e); }
}

export async function saveSettingsAction(_p: FormState, f: FormData): Promise<FormState> {
  const me = await requireUploader();
  if (!isAdmin(me)) return { error: "Только администратор" };
  try {
    const cur = parseHumanize((await uplSettings()).humanize);
    const h: UplHumanize = { ...cur, browseFeed: str(f, "browseFeed") === "on" };
    for (const { key } of HUMANIZE_FIELDS) {
      const a = Number(str(f, `${key}_min`)), b = Number(str(f, `${key}_max`));
      if (Number.isFinite(a) && Number.isFinite(b) && a >= 0 && b >= a) h[key] = [a, b];
      else h[key] = DEFAULT_HUMANIZE[key];
    }
    const int = (k: string, d: number, min: number, max: number) => { const v = Number(str(f, k)); return Number.isFinite(v) ? Math.max(min, Math.min(max, Math.round(v))) : d; };
    const bulkUrl = str(f, "bulkUrl").slice(0, 255) || null;
    if (bulkUrl && !/^https:\/\/([a-z0-9-]+\.)*pinterest\.com\//i.test(bulkUrl)) return { error: "Адрес массовой загрузки должен быть на pinterest.com" };
    await prisma.uplSettings.upsert({
      where: { id: "main" },
      update: { humanize: h as unknown as Prisma.InputJsonValue, verifyDelayMin: int("verifyDelayMin", 10, 1, 240), verifyRetryMin: int("verifyRetryMin", 30, 5, 720), verifyRetries: int("verifyRetries", 3, 0, 10), bulkUrl },
      create: { id: "main", humanize: h as unknown as Prisma.InputJsonValue, verifyDelayMin: int("verifyDelayMin", 10, 1, 240), verifyRetryMin: int("verifyRetryMin", 30, 5, 720), verifyRetries: int("verifyRetries", 3, 0, 10), bulkUrl },
    });
    refresh(`${BASE}/settings`);
    return { ok: "Настройки сохранены" };
  } catch (e) { return fail(e); }
}
