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
import { agentTeamOptions, profileAllowed, profileScope, teamTokenRows } from "@/lib/uploader/teams";
import { metrikaCounters } from "@/lib/projects/stats";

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
    const r = await createRun(me, { agentId, day, siteIds, parallel: Number.isFinite(parallelRaw) && parallelRaw >= 1 ? parallelRaw : undefined, force });
    refresh(`${BASE}/runs`);
    if (!r.runId) return { error: `Нечего запускать: ${r.skipped.map((s) => `${s.siteName} — ${s.reason}`).join("; ")}`, skipped: r.skipped };
    return { ok: `Запуск создан: ${r.queued} сайт(ов)${r.skipped.length ? `, пропущено ${r.skipped.length}` : ""}`, runId: r.runId, skipped: r.skipped };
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
