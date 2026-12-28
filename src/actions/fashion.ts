"use server";
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { fashionState, ALL_TEAMS } from "@/lib/fashion/bank";
import { BANK_PATH, BASE_PATH, articlePath, runPath, sitePath } from "@/lib/fashion/query";
import { isVertical, type Vertical } from "@/lib/fashion/vertical";
import { ensureTopicConfig, hasEngine } from "@/lib/fashion/topic";
import { featureTopicRows, isFeatureCore } from "@/lib/fashion/features";
import { COST_CAP_USD, isPrepMode, releaseArticlePhotos, retryArticle, type PrepMode } from "@/lib/fashion/article";
import { MAX_RUN_TOPICS, canTeam, createRun, resumeRun, runFor, stopRun, teamSite, type RunTopic } from "@/lib/fashion/runs";
import { queuePublish, relinkSite, siteCategories } from "@/lib/fashion/publish";
import { allowTopic, disallowTopic } from "@/lib/fashion/gate";
import { ART_TYPES, refreshSite, saveCatMap, readCats, type CatMap } from "@/lib/fashion/site";

export type FormState = { error?: string; ok?: string; link?: { href: string; label: string } };
const fail = (e: unknown): FormState => ({ error: e instanceof Error ? e.message : String(e) });
const num = (v: FormDataEntryValue | null): number | undefined => { const n = Number(String(v ?? "").replace(",", ".")); return String(v ?? "").trim() && Number.isFinite(n) ? n : undefined; };

/** Кнопка «Пересчитать»: сам пересчёт делает воркер (fashionTick), проверка запроса — раз в минуту. */
export async function requestFashionRebuild(_p: FormState, _f: FormData): Promise<FormState> {
  await requireUser();
  try {
    await fashionState();
    await prisma.fashionState.update({ where: { id: "main" }, data: { requestedAt: new Date() } });
  } catch (e) {
    return fail(e);
  }
  revalidatePath(BANK_PATH);
  return { ok: "Пересчёт запрошен: банк обновится за 1–2 минуты, затем обновите страницу." };
}

export type KeyRow = { core: string; ukKey: string; hasKnow: boolean; costUsd: number };

/**
 * Шаг «украинские ключи» нового прогона: для отмеченных тем возвращает ключ из настройки темы, а где настройки ещё нет —
 * подбирает её (один короткий вызов модели на тему, меньше цента; расход ляжет на прогон как «настройка ключа»).
 */
export async function prepareRunKeys(p: { teamId: string; vertical: string; cores: string[]; lang?: string }): Promise<{ rows?: KeyRow[]; error?: string }> {
  const me = await requireUser();
  try {
    if (!p.teamId || p.teamId === ALL_TEAMS || !canTeam(me, p.teamId)) throw new Error("Нет доступа к этой команде.");
    if (!isVertical(p.vertical) || !hasEngine(p.vertical)) throw new Error("Для этой тематики написание ещё в работе.");
    const cores = [...new Set(p.cores.map((c) => String(c).trim()).filter(Boolean))];
    if (!cores.length) throw new Error("Отметьте хотя бы одну тему.");
    if (cores.length > MAX_RUN_TOPICS) throw new Error(`В одном прогоне — не больше ${MAX_RUN_TOPICS} тем.`);
    const bank = await prisma.fashionTopic.findMany({ where: { teamId: p.teamId, vertical: p.vertical, core: { in: cores } } });
    const rows: KeyRow[] = [];
    // По три темы одновременно: подбор ключа — один сетевой вызов на тему.
    for (let i = 0; i < cores.length; i += 3) {
      const part = await Promise.all(cores.slice(i, i + 3).map(async (core) => {
        const topic = bank.find((b) => b.core === core);
        // Тема по разбору фото: ключ — запрос страны из её строки (язык прогона), а не перевод английского ядра.
        const fKey = isFeatureCore(core) ? (await featureTopicRows(p.teamId, p.lang ?? "uk", p.vertical, [core]))[0]?.key : undefined;
        if (!topic && !fKey) throw new Error(`Темы «${core}» нет в банке команды: обновите страницу.`);
        const examples = (Array.isArray(topic?.examples) ? topic.examples : []).filter((e): e is string => typeof e === "string");
        const cfg = await ensureTopicConfig({ userId: me.id, teamId: p.teamId }, { vertical: p.vertical as Vertical, core, examples, ukKey: fKey });
        return { core, ukKey: cfg.ukKey, hasKnow: ((cfg.know as { items?: unknown[] } | null)?.items?.length ?? 0) >= 10, costUsd: cfg.billedUsd == null ? 0 : Math.max(0, cfg.costUsd - cfg.billedUsd) };
      }));
      rows.push(...part);
    }
    return { rows };
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
}

/** Запуск прогона: сайт, тематика, темы с числом статей и ключами, потолок расхода. Сумму пользователь подтверждает в окне. */
export async function launchFashionRun(_p: FormState, f: FormData): Promise<FormState> {
  const me = await requireUser();
  try {
    const teamId = String(f.get("team") ?? "");
    const vertical = String(f.get("v") ?? "");
    if (!teamId || teamId === ALL_TEAMS) throw new Error("Выберите команду: прогон пишется на фото и на ключе API одной команды.");
    if (!isVertical(vertical)) throw new Error("Неизвестная тематика.");
    let topics: RunTopic[] = [];
    try {
      const raw = JSON.parse(String(f.get("topics") ?? "[]")) as unknown;
      if (Array.isArray(raw)) topics = raw.map((t) => ({ core: String((t as RunTopic).core ?? ""), ukKey: String((t as RunTopic).ukKey ?? ""), count: Math.floor(Number((t as RunTopic).count) || 0) }));
    } catch {
      throw new Error("Список тем не прочитан: обновите страницу и отметьте темы заново.");
    }
    const cap = Number(String(f.get("cap") ?? "").replace(",", "."));
    const confirmed = Number(f.get("estimate"));
    const prepMode = me.role === "ADMIN" && isPrepMode(f.get("prepMode")) ? (String(f.get("prepMode")) as PrepMode) : undefined;
    const run = await createRun(me, { teamId, siteId: String(f.get("site") ?? ""), vertical, lang: String(f.get("lang") ?? "uk"), topics, costCapUsd: Number.isFinite(cap) && cap > 0 ? cap : undefined, confirmedUsd: Number.isFinite(confirmed) && confirmed > 0 ? confirmed : undefined, prepMode,
      nMin: num(f.get("nMin")), nMax: num(f.get("nMax")), slugYear: f.get("slugYear") === "on", autoPublish: f.get("autoPublish") === "on", spreadDays: num(f.get("spreadDays")),
    });
    revalidatePath(BASE_PATH);
    revalidatePath(sitePath(run.teamId, run.siteId));
    return { ok: `Прогон запущен: статей ${run.total}, оценка $${run.estimateUsd.toFixed(2)}, потолок $${run.costCapUsd.toFixed(2)}. Одна статья пишется 4–6 минут, до трёх одновременно.`, link: { href: runPath(run.id), label: "Открыть прогон" } };
  } catch (e) {
    return fail(e);
  }
}

export async function stopFashionRun(_p: FormState, f: FormData): Promise<FormState> {
  const me = await requireUser();
  const run = await runFor(me, String(f.get("id") ?? ""));
  if (!run) return { error: "Прогон не найден." };
  if (!["running", "paused"].includes(run.status)) return { error: "Прогон уже не идёт." };
  const n = await stopRun(run.id);
  revalidatePath(runPath(run.id));
  return { ok: `Прогон остановлен: из очереди снято статей ${n}. Статьи, которые пишутся прямо сейчас, остановятся после текущего шага (до минуты-двух). Готовые статьи остаются.` };
}

export async function resumeFashionRun(_p: FormState, f: FormData): Promise<FormState> {
  const me = await requireUser();
  const run = await runFor(me, String(f.get("id") ?? ""));
  if (!run) return { error: "Прогон не найден." };
  try {
    const cap = Number(String(f.get("cap") ?? "").replace(",", "."));
    if (Number.isFinite(cap) && cap > Math.max(run.estimateUsd * 3 + 1, run.costCapUsd)) throw new Error(`Потолок $${cap.toFixed(2)} больше трёх оценок прогона ($${run.estimateUsd.toFixed(2)}): проверьте сумму.`);
    const n = await resumeRun(run.id, Number.isFinite(cap) && cap > 0 ? cap : undefined);
    revalidatePath(runPath(run.id));
    return { ok: `Прогон продолжен: в очередь возвращено статей ${n}.` };
  } catch (e) {
    return fail(e);
  }
}

/** «Повторить» у статьи с ошибкой: продолжает с шага, на котором она встала. */
export async function retryFashionArticle(_p: FormState, f: FormData): Promise<FormState> {
  const me = await requireUser();
  const id = String(f.get("id") ?? "");
  const a = await prisma.fashionArticle.findUnique({ where: { id }, select: { teamId: true, status: true, runId: true, costUsd: true } });
  if (!a || !canTeam(me, a.teamId)) return { error: "Статья не найдена." };
  if (a.status !== "error" && a.status !== "stopped") return { error: "Повторить можно только статью с ошибкой или остановленную." };
  if (a.costUsd >= COST_CAP_USD) return { error: `Статья уже потратила $${a.costUsd.toFixed(4)} — это потолок на одну статью ($${COST_CAP_USD.toFixed(2)}). Повтор сразу остановится снова: освободите её фото и запустите тему новым прогоном.` };
  await retryArticle(id);
  const run = a.runId ? await prisma.fashionRun.findUnique({ where: { id: a.runId }, select: { status: true } }) : null;
  revalidatePath(articlePath(id));
  if (a.runId) revalidatePath(runPath(a.runId));
  return { ok: run && run.status !== "running" ? "Статья снова в очереди, но её прогон не идёт: нажмите «Продолжить» на странице прогона." : "Статья снова в очереди: продолжит с шага, на котором встала." };
}

/** «Освободить фото» у статьи с ошибкой или остановленной: её фото возвращаются в банк, статья при повторе подберёт новые. */
export async function releaseFashionPhotos(_p: FormState, f: FormData): Promise<FormState> {
  const me = await requireUser();
  const id = String(f.get("id") ?? "");
  const a = await prisma.fashionArticle.findUnique({ where: { id }, select: { teamId: true, status: true, runId: true, wpPostId: true } });
  if (!a || !canTeam(me, a.teamId)) return { error: "Статья не найдена." };
  if (a.status !== "error" && a.status !== "stopped") return { error: "Освободить фото можно только у статьи с ошибкой или остановленной." };
  if (a.wpPostId) return { error: "У статьи уже есть запись на сайте: её фото остаются за ней." };
  const n = await releaseArticlePhotos(id);
  revalidatePath(articlePath(id));
  if (a.runId) revalidatePath(runPath(a.runId));
  return { ok: n ? `Освобождено фото: ${n}. Они снова доступны другим статьям.` : "У статьи не было занятых фото." };
}

/** Рубрики сайта для выбора в прогоне (только чтение). `live` — спросить сайт заново, а не кэш. */
export async function loadRunCategories(_p: FormState, f: FormData): Promise<FormState> {
  const me = await requireUser();
  const run = await runFor(me, String(f.get("id") ?? ""));
  if (!run) return { error: "Прогон не найден." };
  const r = await siteCategories(run.siteId, { live: true });
  revalidatePath(runPath(run.id));
  return r.error ? { error: `Рубрики не прочитаны: ${r.error}` } : { ok: `Рубрик на сайте: ${r.list.length}. Список обновлён.` };
}

/**
 * Кнопки прогона «Выгрузить черновики» и «Опубликовать» (и те же кнопки у одной статьи: поле article).
 * Рубрика — только из существующих рубрик сайта; новые не создаются. Саму выгрузку делает воркер, по одной статье на сайт.
 */
export async function uploadFashionRun(_p: FormState, f: FormData): Promise<FormState> {
  const me = await requireUser();
  const run = await runFor(me, String(f.get("id") ?? ""));
  if (!run) return { error: "Прогон не найден." };
  try {
    const target = String(f.get("target") ?? "draft") === "publish" ? "publish" : "draft";
    const site = await teamSite(me, run.teamId, run.siteId);
    if (!site) throw new Error("Сайт прогона не найден в разделе «Сайты».");
    if (site.blocked) throw new Error(`Сайт ${site.name} закрыт для генератора (слово владельца).`);
    if (!site.ready) throw new Error(`У сайта ${site.name} не заполнены логин и Application Password (раздел «Сайты»).`);
    const cat = String(f.get("category") ?? "");
    if (cat) {
      const id = Number(cat);
      const { list, error } = await siteCategories(run.siteId);
      const hit = list.find((c) => c.id === id);
      if (!hit) throw new Error(error ? `Рубрики сайта не прочитаны: ${error}` : "Такой рубрики на сайте нет: обновите список рубрик.");
      await prisma.fashionRun.update({ where: { id: run.id }, data: { wpCategoryId: hit.id, wpCategoryName: hit.name.slice(0, 190) } });
    } else if (f.has("category")) {
      await prisma.fashionRun.update({ where: { id: run.id }, data: { wpCategoryId: null, wpCategoryName: null } });
    }
    const one = String(f.get("article") ?? "");
    const n = await queuePublish({ runId: run.id, ...(one ? { id: one } : {}) }, target);
    revalidatePath(runPath(run.id));
    if (!n) return { error: target === "draft" ? "Нет готовых статей без записи на сайте: все уже выгружены или ещё пишутся." : "Нет готовых статей для публикации: все уже опубликованы или ещё пишутся." };
    return { ok: target === "draft" ? `В очереди на выгрузку черновиками: ${n}. Одна статья — 21 файл и запись, 1–3 минуты; страница обновляется сама.` : `В очереди на публикацию: ${n}. Черновики на сайте станут опубликованными, остальные статьи сначала выгрузятся.` };
  } catch (e) {
    return fail(e);
  }
}

/** Кнопки «Допустить тему» и «Снять допуск» на листе фото прогона (gate.ts): допуск — один на тему у команды. */
export async function setFashionTopicGate(_p: FormState, f: FormData): Promise<FormState> {
  const me = await requireUser();
  const run = await runFor(me, String(f.get("id") ?? ""));
  if (!run) return { error: "Прогон не найден." };
  const core = String(f.get("core") ?? "");
  try {
    const cfg = await prisma.fashionTopicConfig.findUnique({ where: { teamId_vertical_core: { teamId: run.teamId, vertical: run.vertical, core } }, select: { ukKey: true } });
    if (!cfg) throw new Error("Настройка темы не найдена.");
    if (String(f.get("allow") ?? "") === "1") {
      const n = await allowTopic({ teamId: run.teamId, vertical: run.vertical, core, userId: me.id });
      revalidatePath(runPath(run.id));
      return { ok: `Тема «${cfg.ukKey}» допущена к публикации.${n ? ` Статей, ждавших допуска, отправлено на публикацию: ${n}.` : ""}` };
    }
    await disallowTopic({ teamId: run.teamId, vertical: run.vertical, core });
    revalidatePath(runPath(run.id));
    return { ok: `Допуск темы «${cfg.ukKey}» снят: новые статьи темы будут выходить только черновиками. Уже опубликованные не тронуты.` };
  } catch (e) {
    return fail(e);
  }
}

/** Кнопка «Обновить рубрики и адреса» на странице сайта: читает с сайта рубрики и список записей (на сайте ничего не меняется). */
export async function refreshFashionSite(_p: FormState, f: FormData): Promise<FormState> {
  const me = await requireUser();
  const teamId = String(f.get("team") ?? ""), siteId = String(f.get("site") ?? "");
  if (!canTeam(me, teamId) || !(await teamSite(me, teamId, siteId))) return { error: "Сайт не найден." };
  try {
    const r = await refreshSite(siteId);
    revalidatePath(sitePath(teamId, siteId));
    if (r.catsError) return { error: `Рубрики не прочитаны: ${r.catsError}` };
    return { ok: `Рубрик на сайте: ${readCats(r.categories).length}. Список обновлён${r.mapManual ? "; раскладка, поправленная руками, сохранена" : "; раскладка подобрана заново по названиям рубрик"}.` };
  } catch (e) {
    return fail(e);
  }
}

/** Сохранение раскладки «тип статьи → рубрика» и отметки «тема сама строит оглавление». Только существующие рубрики сайта. */
export async function saveFashionSiteMap(_p: FormState, f: FormData): Promise<FormState> {
  const me = await requireUser();
  const teamId = String(f.get("team") ?? ""), siteId = String(f.get("site") ?? "");
  if (!canTeam(me, teamId) || !(await teamSite(me, teamId, siteId))) return { error: "Сайт не найден." };
  try {
    const map: CatMap = {};
    for (const t of ART_TYPES) { const id = Number(f.get(`cat:${t.key}`)); if (Number.isInteger(id) && id > 0) map[t.key] = id; }
    await saveCatMap(siteId, map, f.get("themeToc") === "on");
    revalidatePath(sitePath(teamId, siteId));
    return { ok: "Раскладка рубрик сохранена: новые выгрузки пойдут по ней." };
  } catch (e) {
    return fail(e);
  }
}

/** Кнопка «Проставить ссылки»: второй проход перелинковки по опубликованным статьям сайта (обновляет записи на сайте). */
export async function relinkFashionSite(_p: FormState, f: FormData): Promise<FormState> {
  const me = await requireUser();
  const teamId = String(f.get("team") ?? ""), siteId = String(f.get("site") ?? "");
  if (!canTeam(me, teamId) || !(await teamSite(me, teamId, siteId))) return { error: "Сайт не найден." };
  try {
    const r = await relinkSite(siteId, AbortSignal.timeout(280_000));
    revalidatePath(sitePath(teamId, siteId));
    return { ok: `Проверено опубликованных статей: ${r.checked}, обновлено записей на сайте: ${r.updated}.` };
  } catch (e) {
    return fail(e);
  }
}
