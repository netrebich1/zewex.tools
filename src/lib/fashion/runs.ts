/**
 * Fashion генератор: прогоны. Прогон = пачка статей для одного сайта (как запуск в «Статьях» Pinterest): команда → сайт → прогон → статьи.
 * Сайт — общая сущность портала SiteAccess (раздел «Сайты», проект CRM). Язык пока один — украинский.
 * Защита расхода: оценка и потолок на прогон (по умолчанию оценка × 1,3) — при достижении прогон встаёт на паузу; кнопка «Остановить»;
 * пауза при отказе ключа (нет денег, ключ отклонён). Статьи пишутся воркером (worker/fashion.ts), до трёх одновременно.
 * Фото: один файл — один раз на команду в пределах языка (FashionPhotoUse), то есть не повторяется ни внутри сайта, ни между сайтами команды на одном языке.
 * Расход: статья = сумма её шагов; прогон = сумма статей + разовые расходы тем (знания темы и настройка украинского ключа).
 */
import { Prisma, type FashionRun } from "@prisma/client";
import { prisma } from "@/lib/db";
import type { CurrentUser } from "@/lib/auth";
import { canAccessSiteAccess, siteAccessWhere } from "@/lib/sites/access";
import { keyRemaining } from "@/lib/balances";
import { monthSpendForKey } from "@/lib/run";
import { PHOTOS_PER_ARTICLE } from "./bank";
import { resolveFashionSlot } from "./ai";
import { DEFAULT_PREP_MODE, ESTIMATE_KNOW_USD, ESTIMATE_META_USD, ESTIMATE_PREP_BY_MODE, ESTIMATE_TEXT_USD, type PrepMode } from "./article";
import { ensureSite } from "./site";
import { featureFree, featureLeft, featureTopicRows, isFeatureCore, unknownFeatures, featuresOf } from "./features";
import { ensureTopicConfig, hasEngine } from "./topic";
import type { Vertical } from "./vertical";
import { LANGS, langMissing, langReady } from "./lang";

export { RUN_STOP_NOTE, addRunKnowCost, pauseRun, refreshRun, resumeRun, runGate, stopRun, type Gate } from "./runState";

/** Языки прогона — из общего списка языков (lang.ts): язык доступен, когда готов весь его пакет (ключи, промпты, банки, проверка). */
export const RUN_LANGS = LANGS.map((l) => ({ code: l.code, label: langReady(l) ? l.label : `${l.label} — ${langMissing(l)}`, ready: langReady(l) }));
export const MAX_RUN_ARTICLES = 300;
export const MAX_RUN_TOPICS = 60;
/** Потолок расхода по умолчанию = оценка × 1,3. */
export const CAP_FACTOR = 1.3;
/** Сайты, в которые генератор не пишет и не выгружает (слово владельца). Переопределение: FASHION_BLOCKED_SITES="a.com,b.com". */
export const BLOCKED_SITES = (process.env.FASHION_BLOCKED_SITES ?? "mavinton.com").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);

export const RUN_STATUS_LABEL: Record<string, string> = { running: "Идёт", paused: "На паузе", stopped: "Остановлен", done: "Завершён" };
export const RUN_TONE: Record<string, "neutral" | "ok" | "warn" | "danger" | "brand"> = { running: "brand", paused: "warn", stopped: "danger", done: "ok" };

export type RunTopic = { core: string; ukKey: string; count: number };
export const readRunTopics = (v: Prisma.JsonValue | null | undefined): RunTopic[] =>
  (Array.isArray(v) ? (v as unknown as RunTopic[]) : []).filter((t) => t && typeof t.core === "string").map((t) => ({ core: t.core, ukKey: String(t.ukKey ?? ""), count: Number(t.count) || 0 }));

export const siteDomain = (s: string) => s.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/.*$/, "");
export const isBlockedSite = (name: string, baseUrl = "") => BLOCKED_SITES.includes(siteDomain(name)) || BLOCKED_SITES.includes(siteDomain(baseUrl));

export const canTeam = (me: CurrentUser, teamId: string) => me.role === "ADMIN" || me.teamIds.includes(teamId);

/* ---------- Сайты ---------- */

/** Слово владельца 25.12.2026: в Fashion генераторе только сайты, которым в карточке сайта явно отмечен этот инструмент. */
const inFashion = (projects: unknown) => Array.isArray(projects) && projects.includes("fashion");

export type TeamSite = { id: string; name: string; baseUrl: string; ready: boolean; blocked: boolean };

/** Сайты команды, которые видит пользователь (свои и открытые команде). */
export async function teamSites(me: CurrentUser, teamId: string): Promise<TeamSite[]> {
  const rows = await prisma.siteAccess.findMany({
    where: { AND: [await siteAccessWhere(me), { OR: [{ teamId }, { teams: { some: { teamId } } }] }] },
    select: { id: true, name: true, baseUrl: true, username: true, appPasswordEnc: true, projects: true },
    orderBy: { name: "asc" },
  });
  return rows.filter((r) => inFashion(r.projects)).map((r) => ({ id: r.id, name: siteDomain(r.name) || r.name, baseUrl: r.baseUrl, ready: !!r.username && !!r.appPasswordEnc, blocked: isBlockedSite(r.name, r.baseUrl) }));
}

export async function teamSite(me: CurrentUser, teamId: string, siteId: string): Promise<TeamSite | null> {
  if (!siteId || !(await canAccessSiteAccess(me, siteId))) return null;
  const r = await prisma.siteAccess.findFirst({ where: { id: siteId, OR: [{ teamId }, { teams: { some: { teamId } } }] }, select: { id: true, name: true, baseUrl: true, username: true, appPasswordEnc: true, projects: true } });
  return r && inFashion(r.projects) ? { id: r.id, name: siteDomain(r.name) || r.name, baseUrl: r.baseUrl, ready: !!r.username && !!r.appPasswordEnc, blocked: isBlockedSite(r.name, r.baseUrl) } : null;
}

export type SiteStat = { runs: number; active: number; articles: number; done: number; uploaded: number; published: number; costUsd: number };

/** По сайтам команды: прогоны, статьи, расход на статьи под Google. */
export async function siteStats(teamId: string): Promise<Map<string, SiteStat>> {
  const runs = await prisma.fashionRun.groupBy({ by: ["siteId", "status"], where: { teamId }, _count: { _all: true }, _sum: { costUsd: true, total: true, done: true, uploaded: true, published: true } });
  const out = new Map<string, SiteStat>();
  for (const r of runs) {
    const s = out.get(r.siteId) ?? out.set(r.siteId, { runs: 0, active: 0, articles: 0, done: 0, uploaded: 0, published: 0, costUsd: 0 }).get(r.siteId)!;
    s.runs += r._count._all;
    if (r.status === "running" || r.status === "paused") s.active += r._count._all;
    s.articles += r._sum.total ?? 0;
    s.done += r._sum.done ?? 0;
    s.uploaded += r._sum.uploaded ?? 0;
    s.published += r._sum.published ?? 0;
    s.costUsd += r._sum.costUsd ?? 0;
  }
  return out;
}

/** Расход команды на статьи под Google: статьи (с прогоном и без) + разовые расходы тем прогонов. */
export async function teamSpend(teamId: string): Promise<{ total: number; articles: number; topics: number; noSite: number; noSiteCount: number }> {
  const [arts, runs, loose] = await Promise.all([
    prisma.fashionArticle.aggregate({ where: { teamId }, _sum: { costUsd: true } }),
    prisma.fashionRun.aggregate({ where: { teamId }, _sum: { topicCostUsd: true } }),
    prisma.fashionArticle.aggregate({ where: { teamId, runId: null }, _sum: { costUsd: true }, _count: { _all: true } }),
  ]);
  const articles = arts._sum.costUsd ?? 0, topics = runs._sum.topicCostUsd ?? 0;
  return { total: articles + topics, articles, topics, noSite: loose._sum.costUsd ?? 0, noSiteCount: loose._count._all };
}

/* ---------- Темы: сколько написано и сколько ещё можно ---------- */

export type TopicUse = { team: number; site: number; siteBusy: number };

/**
 * По темам тематики у команды: `team` — сколько статей команды уже заняли фото темы (готовые, в работе и вставшие после подбора фото),
 * `site` — готовых статей темы для выбранного сайта, `siteBusy` — ещё пишутся для него.
 */
/** lang — язык: фото и «написано по теме» считаются отдельно для каждого языка. */
export async function topicUsage(teamId: string, vertical: string, siteId?: string, lang = "uk"): Promise<Map<string, TopicUse>> {
  const rows = await prisma.fashionArticle.findMany({ where: { teamId, vertical, lang }, select: { core: true, status: true, step: true, siteId: true } });
  const out = new Map<string, TopicUse>();
  for (const r of rows) {
    const u = out.get(r.core) ?? out.set(r.core, { team: 0, site: 0, siteBusy: 0 }).get(r.core)!;
    const holds = r.status === "done" || r.status === "pending" || r.status === "processing" || r.step !== "photos";
    if (holds) u.team++;
    if (siteId && r.siteId === siteId) {
      if (r.status === "done") u.site++;
      else if (r.status === "pending" || r.status === "processing") u.siteBusy++;
    }
  }
  return out;
}

/** Сколько статей темы ещё можно написать командой: крупные строгие фото / 20 минус уже занятое. Оценка сверху: фото темы могли уйти в соседнюю тему. */
export const topicLeft = (photosBig: number, use?: TopicUse) => Math.max(0, Math.floor(photosBig / PHOTOS_PER_ARTICLE) - (use?.team ?? 0));

/* ---------- Оценка и запуск ---------- */

export type RunEstimate = { articles: number; perArticle: number; articlesUsd: number; newTopics: number; knowUsd: number; total: number; cap: number };

/** Число идей в статье: границы прогона по умолчанию (слово владельца 25.12.2026: «от 15 до 25 случайно»). */
export const N_DEFAULT = { min: 15, max: 25 } as const;
export const N_LIMIT = { min: 10, max: 30 } as const;

/** avgN — среднее число идей в статье: цена текста и разбора фото растёт вместе с числом секций (замеры сделаны на 20). */
export function estimateOf(articles: number, newTopics: number, mode: PrepMode = DEFAULT_PREP_MODE, avgN: number = PHOTOS_PER_ARTICLE): RunEstimate {
  const perArticle = (ESTIMATE_TEXT_USD + ESTIMATE_PREP_BY_MODE[mode]) * (avgN / PHOTOS_PER_ARTICLE) + ESTIMATE_META_USD;
  const articlesUsd = articles * perArticle, knowUsd = newTopics * ESTIMATE_KNOW_USD;
  const total = articlesUsd + knowUsd;
  return { articles, perArticle, articlesUsd, newTopics, knowUsd, total, cap: Math.ceil(total * CAP_FACTOR * 100) / 100 };
}

/** Свой ключ команды для обоих слотов и запас денег на ключе под потолок прогона (вместе с уже идущими прогонами команды). */
async function preflight(me: CurrentUser, teamId: string, capUsd: number): Promise<void> {
  const ctx = { userId: me.id, teamId };
  const [text, vision] = await Promise.all([resolveFashionSlot(ctx, "text_main"), resolveFashionSlot(ctx, "vision")]);
  const active = await prisma.fashionRun.findMany({ where: { teamId, status: { in: ["running", "paused"] } }, select: { costCapUsd: true, costUsd: true } });
  const need = capUsd + active.reduce((s, r) => s + Math.max(0, r.costCapUsd - r.costUsd), 0);
  for (const keyId of new Set([text.binding.apiKey.id, vision.binding.apiKey.id])) {
    const key = await prisma.apiKey.findUnique({ where: { id: keyId }, select: { id: true, label: true, secretEnc: true, monthlyLimitUsd: true, provider: { select: { id: true, slug: true, baseUrl: true, balanceTokenEnc: true } } } });
    if (!key) continue;
    const remaining = await keyRemaining(key).catch(() => null);
    if (remaining != null && remaining < need) throw new Error(`На ключе «${key.label}» мало денег: остаток $${remaining.toFixed(2)}, а под этот прогон и уже идущие нужно $${need.toFixed(2)} (потолки расхода). Пополните OpenRouter или уменьшите прогон.`);
    if (key.monthlyLimitUsd != null) {
      const spent = await monthSpendForKey(key.id);
      if (spent + need > key.monthlyLimitUsd) throw new Error(`Месячный лимит ключа «${key.label}» $${key.monthlyLimitUsd}: уже потрачено $${spent.toFixed(2)}, под прогон нужно ещё $${need.toFixed(2)}.`);
    }
  }
}

export type CreateRunInput = {
  teamId: string; siteId: string; vertical: Vertical; lang: string; topics: RunTopic[]; costCapUsd?: number; confirmedUsd?: number; prepMode?: PrepMode;
  /** Число идей в статье — случайно в этих границах (по умолчанию 15–25); год в адресе; публиковать сразу; на сколько дней назад растянуть даты записей. */
  nMin?: number; nMax?: number; slugYear?: boolean; autoPublish?: boolean; spreadDays?: number;
};

/** Создаёт прогон и ставит его статьи в очередь. Бросает ошибку с понятным текстом, если запуск невозможен. */
export async function createRun(me: CurrentUser, p: CreateRunInput): Promise<FashionRun> {
  if (!canTeam(me, p.teamId)) throw new Error("Нет доступа к этой команде.");
  if (!RUN_LANGS.some((l) => l.code === p.lang && l.ready)) throw new Error("Пока статьи пишутся только на украинском: для других языков конвейер не готов.");
  if (!hasEngine(p.vertical)) throw new Error("Для этой тематики конвейер не перенесён.");
  const nMin = Math.round(p.nMin ?? N_DEFAULT.min), nMax = Math.round(p.nMax ?? N_DEFAULT.max);
  if (!(nMin >= N_LIMIT.min && nMax <= N_LIMIT.max && nMin <= nMax)) throw new Error(`Число идей в статье: от ${N_LIMIT.min} до ${N_LIMIT.max}, «от» не больше «до» (задано ${nMin}–${nMax}).`);
  const spreadDays = Math.max(0, Math.min(60, Math.round(p.spreadDays ?? 0)));
  const site = await teamSite(me, p.teamId, p.siteId);
  if (!site) throw new Error("Сайт не найден среди сайтов команды.");
  if (site.blocked) throw new Error(`Сайт ${site.name} закрыт для генератора (слово владельца).`);
  const topics = p.topics.filter((t) => t.count > 0);
  if (!topics.length) throw new Error("Отметьте хотя бы одну тему и число статей.");
  if (topics.length > MAX_RUN_TOPICS) throw new Error(`В одном прогоне — не больше ${MAX_RUN_TOPICS} тем.`);
  if (new Set(topics.map((t) => t.core)).size !== topics.length) throw new Error("Тема отмечена дважды.");
  const total = topics.reduce((s, t) => s + t.count, 0);
  if (total > MAX_RUN_ARTICLES) throw new Error(`В одном прогоне — не больше ${MAX_RUN_ARTICLES} статей (отмечено ${total}).`);

  const bank = await prisma.fashionTopic.findMany({ where: { teamId: p.teamId, vertical: p.vertical, core: { in: topics.map((t) => t.core) } } });
  const usage = await topicUsage(p.teamId, p.vertical, p.siteId, p.lang);
  // Темы по разбору фото (ядро «f:…»): строка темы на языке прогона и свободные фото с её признаками — на эту минуту.
  const fCores = topics.filter((t) => isFeatureCore(t.core)).map((t) => t.core);
  const fRows = fCores.length ? await featureTopicRows(p.teamId, p.lang, p.vertical, fCores) : [];
  const fFree = fCores.length ? await featureFree(p.teamId, p.lang, p.vertical, fCores) : new Map<string, number>();
  for (const t of topics) {
    if (!Number.isInteger(t.count) || t.count < 1) throw new Error(`Тема «${t.ukKey || t.core}»: число статей — целое от 1.`);
    let left: number;
    if (isFeatureCore(t.core)) {
      const f = fRows.find((r) => r.core === t.core);
      if (!f) throw new Error(`Темы по разбору фото «${t.ukKey || t.core}» нет в списке команды для этого языка: обновите страницу.`);
      const bad = unknownFeatures(p.vertical, featuresOf(t.core));
      if (bad.length) throw new Error(`Тема «${f.key}»: признаков ${bad.join(", ")} нет в словаре — темы нужно пересчитать.`);
      left = featureLeft(f.articles, usage.get(t.core)?.team ?? 0, fFree.get(t.core) ?? 0);
      if (t.count > left) throw new Error(`Тема «${f.key}»: сейчас можно написать ещё ${left} (на тему отведено ${f.articles}, свободных фото с её признаками ${fFree.get(t.core) ?? 0}), а отмечено ${t.count}.`);
    } else {
      const row = bank.find((b) => b.core === t.core);
      if (!row) throw new Error(`Темы «${t.core}» нет в банке команды: обновите страницу.`);
      left = topicLeft(row.photosBig, usage.get(t.core));
      if (t.count > left) throw new Error(`Тема «${t.core}»: по свободным крупным фото можно написать ещё ${left}, а отмечено ${t.count}.`);
    }
    const key = t.ukKey.replace(/\s+/g, " ").trim().toLowerCase();
    if (key.length < 2 || key.length > 150) throw new Error(`Тема «${t.core}»: впишите украинский ключ (от 2 до 150 знаков).`);
    t.ukKey = key;
  }

  // Настройка тем: ключ, поправленный в форме, пересобирает конфиг темы (короткий вызов модели); готовая настройка не трогается.
  const cfgs: Awaited<ReturnType<typeof ensureTopicConfig>>[] = [];
  for (const t of topics) {
    const row = bank.find((b) => b.core === t.core);
    const examples = (Array.isArray(row?.examples) ? row.examples : []).filter((e): e is string => typeof e === "string");
    const cfg = await ensureTopicConfig({ userId: me.id, teamId: p.teamId }, { vertical: p.vertical, core: t.core, examples, ukKey: t.ukKey });
    t.ukKey = cfg.ukKey;
    cfgs.push(cfg);
  }
  const mode = p.prepMode ?? DEFAULT_PREP_MODE;
  const newTopics = cfgs.filter((c) => !(((c.know as { items?: unknown[] } | null)?.items?.length ?? 0) >= 10)).length;
  const est = estimateOf(total, newTopics, mode, (nMin + nMax) / 2);
  if (p.confirmedUsd != null && est.total > p.confirmedUsd * 1.05 + 0.001) throw new Error(`Оценка изменилась: теперь $${est.total.toFixed(2)} вместо подтверждённых $${p.confirmedUsd.toFixed(2)}. Проверьте сумму и запустите ещё раз.`);
  // Потолок по умолчанию: оценка ×1,3, но не меньше цены прогона, в котором всем статьям выпало наибольшее число идей (+10 %) —
  // иначе маленький прогон с «длинными» статьями вставал бы на паузу, не дописав.
  const capAuto = Math.max(est.cap, Math.ceil(estimateOf(total, newTopics, mode, nMax).total * 1.1 * 100) / 100);
  const cap = p.costCapUsd != null && Number.isFinite(p.costCapUsd) ? p.costCapUsd : capAuto;
  if (cap < est.total * 0.5) throw new Error(`Потолок расхода $${cap.toFixed(2)} меньше половины оценки $${est.total.toFixed(2)}: прогон встанет на паузу, не дописав. Поднимите потолок.`);
  if (cap > est.total * 3 + 1) throw new Error(`Потолок расхода $${cap.toFixed(2)} больше трёх оценок ($${est.total.toFixed(2)}): проверьте сумму.`);
  await preflight(me, p.teamId, cap);
  // Рубрики и адреса сайта читаются при первом прогоне сайта (на сайте ничего не меняется); сбой чтения запуску не мешает.
  await ensureSite(site.id).catch(() => null);

  const now = Date.now();
  return prisma.$transaction(async (tx) => {
    // Разовые расходы тем, ещё не отнесённые на прогоны (настройка украинского ключа), ложатся на этот прогон.
    let setup = 0;
    for (const c of cfgs) {
      const fresh = await tx.fashionTopicConfig.findUniqueOrThrow({ where: { id: c.id }, select: { costUsd: true, billedUsd: true } });
      if (fresh.billedUsd != null) setup += Math.max(0, fresh.costUsd - fresh.billedUsd);
      await tx.fashionTopicConfig.update({ where: { id: c.id }, data: { billedUsd: fresh.costUsd } });
    }
    const run = await tx.fashionRun.create({
      data: {
        teamId: p.teamId, siteId: site.id, siteName: site.name, vertical: p.vertical, lang: p.lang, prepMode: mode,
        name: `${site.name} · ${topics.length === 1 ? topics[0].ukKey : `${topics.length} тем`} · ${total} ст.`.slice(0, 190),
        topics: topics as unknown as Prisma.InputJsonValue, estimateUsd: est.total, costCapUsd: cap, total,
        setupCostUsd: setup, topicCostUsd: setup, costUsd: setup, createdById: me.id,
        nMin, nMax, slugYear: !!p.slugYear, autoPublish: !!p.autoPublish, spreadDays,
      },
    });
    const seqs = new Map<string, number>();
    for (const t of topics) {
      const last = await tx.fashionArticle.aggregate({ where: { teamId: p.teamId, vertical: p.vertical, core: t.core }, _max: { seq: true } });
      seqs.set(t.core, last._max.seq ?? 0);
    }
    // Очередь по кругу: первая статья каждой темы, потом вторая… — так разные темы пишутся одновременно.
    const rows: Prisma.FashionArticleCreateManyInput[] = [];
    const most = Math.max(...topics.map((t) => t.count));
    for (let i = 1; i <= most; i++) {
      for (const t of topics) {
        if (i > t.count) continue;
        const n = nMin + Math.floor(Math.random() * (nMax - nMin + 1));
        rows.push({ teamId: p.teamId, lang: p.lang, vertical: p.vertical, core: t.core, ukKey: t.ukKey, seq: seqs.get(t.core)! + i, createdById: me.id, runId: run.id, siteId: site.id, data: { prepMode: mode, n, slugYear: !!p.slugYear }, createdAt: new Date(now + rows.length) });
      }
    }
    // Даты записей растянуты назад от запуска: первая статья — самая ранняя, последняя — почти «сейчас»; часы — дневные (6–19 по Гринвичу).
    if (spreadDays > 0) rows.forEach((r, i) => {
      const d = new Date(now - ((rows.length - 1 - i) / rows.length) * spreadDays * 86_400_000 - Math.random() * 3 * 3_600_000);
      if (d.getUTCHours() < 6 || d.getUTCHours() > 19) d.setUTCHours(6 + Math.floor(Math.random() * 13), Math.floor(Math.random() * 60));
      r.wpDate = d.getTime() < now ? d : new Date(now - 60_000);
    });
    await tx.fashionArticle.createMany({ data: rows });
    return run;
  }, { timeout: 30_000 });
}

/** Прогон, доступный пользователю (команда и видимость сайта). */
export async function runFor(me: CurrentUser, id: string): Promise<FashionRun | null> {
  const run = await prisma.fashionRun.findUnique({ where: { id } });
  if (!run || !canTeam(me, run.teamId)) return null;
  if (!(await canAccessSiteAccess(me, run.siteId))) return null;
  return run;
}
