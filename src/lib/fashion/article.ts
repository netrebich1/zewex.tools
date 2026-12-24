/**
 * Fashion генератор: статья как задача очереди. Одна строка FashionArticle = одна статья; воркер (worker/fashion.ts)
 * берёт её и ведёт по шагам, после каждого шага сохраняет результат и расход — сбой модели повторяет только свой шаг.
 * Шаги: фото (подбор из базы + карточки зрения) → признаки → знания темы → план → ключи (подсказки Google + раскладка) →
 * автор → проверка словарём → порады → вставки → проверка блоков → вёрстка и SEO-метрики.
 * Защита расхода: потолок на статью (COST_CAP_USD) — при превышении статья останавливается со статусом «stopped».
 * Статьи одной темы у команды идут строго по очереди (по номеру): так они не делят фото, образцы вставок и факты.
 * В WordPress ничего не публикуется: только хранение, предпросмотр и «Скопировать HTML».
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
import { Prisma, type FashionArticle } from "@prisma/client";
import { prisma } from "@/lib/db";
import { NCFG } from "./engine/cfg";
import { L6, LP, STRONG, TERRA26, blockCheck26, codeCheck, nDraft, nIns, nLayout, nLayoutStr, nTips, stepKeys, stepKnow, stepPlan, stepTag, type Art, type CallJson, type Engine, type Keys, type KeysRaw, type KnowItem, type NIns, type Ph20, type Plan20 } from "./engine/core";
import { callJson, spentOf, type AiCtx } from "./ai";
import { bankOf, bankProblem, factsOf, gloss, liveOf } from "./bankFiles";
import { pickPhotos } from "./photos";
import { collectSuggestions } from "./suggest";
import { readTopicConfig, type TopicConfig } from "./topic";
import { articleBody } from "./html";
import { seoReport } from "./seo";
import { ALL_TEAMS, PHOTOS_PER_ARTICLE } from "./bank";
import type { Vertical } from "./vertical";

/** Жёсткий потолок расхода на одну статью, $ (вместе с подготовкой фото и темы). */
export const COST_CAP_USD = Number(process.env.FASHION_COST_CAP_USD || 0.15);
/** Оценка для окна запуска, $: текст статьи и подготовка (зрение, признаки, знания, план, ключи) — по тестам 24.12.2026. */
export const ESTIMATE_TEXT_USD = 0.034;
export const ESTIMATE_PREP_USD = 0.04;
export const MAX_PER_LAUNCH = 3;
const LEASE_SECONDS = 15 * 60;
const MAX_ATTEMPTS = 3;

export const STEPS = ["photos", "tags", "know", "plan", "keys", "draft", "check", "tips", "ins", "blocks", "render"] as const;
export type StepKey = (typeof STEPS)[number];
export const STEP_LABEL: Record<StepKey, string> = {
  photos: "Фото и карточки (зрение)",
  tags: "Признаки фото",
  know: "Знания по теме",
  plan: "План и заголовки",
  keys: "Ключи и хвосты",
  draft: "Автор",
  check: "Проверка словарём",
  tips: "Порады",
  ins: "Вставки",
  blocks: "Проверка блоков",
  render: "Вёрстка",
};
export const STATUS_LABEL: Record<string, string> = { pending: "В очереди", processing: "Пишется", done: "Готова", error: "Ошибка", stopped: "Остановлена" };

export type StepLog = { step: StepKey; label: string; note: string; model: string; cost: number; sec: number };
type LayoutSaved = { tipIdx: number[]; refs: Record<number, any[]>; bt: Record<number, any>; plan: Record<number, NIns>; str: string };
export type ArticleData = { topic?: TopicConfig; photos?: Ph20[]; tags?: any[]; plan?: Plan20; keys?: Keys; layout?: LayoutSaved; art?: Art };

class CostCapError extends Error {
  readonly stop = true;
}

const json = (v: unknown) => v as Prisma.InputJsonValue;
export const readData = (v: Prisma.JsonValue | null | undefined): ArticleData => (v && typeof v === "object" && !Array.isArray(v) ? (v as unknown as ArticleData) : {});
export const readSteps = (v: Prisma.JsonValue | null | undefined): StepLog[] => (Array.isArray(v) ? (v as unknown as StepLog[]) : []);

/* ---------- Очередь ---------- */

/** Следующая статья: самая ранняя в очереди, у которой нет незаконченной статьи той же темы с меньшим номером. */
export async function claimArticle(workerId: string): Promise<FashionArticle | null> {
  const rows = await prisma.$queryRaw<Array<{ id: string }>>`
    SELECT a.id FROM FashionArticle a
    WHERE a.status = 'pending' AND (a.retryAt IS NULL OR a.retryAt <= NOW(3))
      AND NOT EXISTS (SELECT 1 FROM FashionArticle b WHERE b.teamId = a.teamId AND b.vertical = a.vertical AND b.core = a.core AND b.seq < a.seq AND b.status IN ('pending', 'processing'))
    ORDER BY a.createdAt ASC, a.seq ASC LIMIT 8`;
  for (const r of rows) {
    const n = await prisma.$executeRaw`UPDATE FashionArticle SET status = 'processing', workerId = ${workerId}, attempts = attempts + 1, startedAt = COALESCE(startedAt, NOW(3)),
      leaseUntil = DATE_ADD(NOW(3), INTERVAL ${LEASE_SECONDS} SECOND) WHERE id = ${r.id} AND status = 'pending'`;
    if (n === 1) return prisma.fashionArticle.findUniqueOrThrow({ where: { id: r.id } });
  }
  return null;
}

/** Статьи, чей воркер умер (аренда истекла) или остались от прошлого процесса этого хоста, — снова в очередь (с того же шага). */
export async function requeueStaleArticles(hostPrefix?: string): Promise<number> {
  return prisma.$executeRaw`UPDATE FashionArticle SET status = 'pending', workerId = NULL, leaseUntil = NULL
    WHERE status = 'processing' AND (leaseUntil < NOW(3) ${hostPrefix ? Prisma.sql`OR workerId LIKE ${hostPrefix + "-%"}` : Prisma.empty})`;
}

/** Ставит статьи темы в очередь. Настройка темы (FashionTopicConfig) к этому моменту уже есть. */
export async function enqueueArticles(p: { teamId: string; vertical: Vertical; core: string; ukKey: string; count: number; userId: string }): Promise<string[]> {
  const count = Math.max(1, Math.min(MAX_PER_LAUNCH, Math.floor(p.count)));
  const last = await prisma.fashionArticle.aggregate({ where: { teamId: p.teamId, vertical: p.vertical, core: p.core }, _max: { seq: true } });
  const ids: string[] = [];
  for (let i = 1; i <= count; i++) {
    const row = await prisma.fashionArticle.create({ data: { teamId: p.teamId, vertical: p.vertical, core: p.core, ukKey: p.ukKey, seq: (last._max.seq ?? 0) + i, createdById: p.userId } });
    ids.push(row.id);
  }
  return ids;
}

/* ---------- Шаги ---------- */

// Знания темы и подсказки Google — одни на тему: считаем по одному разу, даже если две статьи темы дошли до шага вместе.
const chains = new Map<string, Promise<unknown>>();
function exclusive<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const run = (chains.get(key) ?? Promise.resolve()).then(fn, fn);
  chains.set(key, run.catch(() => undefined));
  return run;
}

type Ctx = { a: FashionArticle; data: ArticleData; topic: TopicConfig; call: CallJson; cfgRowId: string };
type StepOut = { data?: Partial<ArticleData>; note: string; model: string; extra?: Prisma.FashionArticleUpdateInput };

function engine(c: Ctx, know: KnowItem[]): Engine {
  const niche = c.a.vertical;
  return {
    niche, cfg: NCFG[niche], t: c.topic,
    ps: c.data.photos ?? [], tags: c.data.tags ?? [], know, plan: c.data.plan as Plan20, keys: c.data.keys ?? null,
    call: c.call,
    bank: (f) => bankOf(niche, f), facts: () => factsOf(niche), live: () => liveOf(niche),
    gloss, today: new Date().toISOString().slice(0, 10),
  };
}

async function knowOf(c: Ctx): Promise<KnowItem[]> {
  const row = await prisma.fashionTopicConfig.findUnique({ where: { id: c.cfgRowId }, select: { know: true } });
  const items = (row?.know as { items?: KnowItem[] } | null)?.items;
  return Array.isArray(items) ? items : [];
}

/** Что уже занято из банков прошлыми статьями: образцы вставок — в пределах темы, факты — в пределах тематики команды. */
async function banOf(a: FashionArticle): Promise<Set<string>> {
  const rows = await prisma.fashionArticle.findMany({ where: { teamId: a.teamId, vertical: a.vertical, id: { not: a.id }, usedBank: { not: Prisma.DbNull } }, select: { core: true, usedBank: true } });
  const ban = new Set<string>();
  for (const r of rows) {
    const u = (r.usedBank ?? {}) as { ex?: string[]; facts?: string[] };
    for (const id of u.facts ?? []) ban.add(id);
    if (r.core === a.core) for (const id of u.ex ?? []) ban.add(id);
  }
  return ban;
}

const lastNote = (art: Art) => art.steps[art.steps.length - 1]?.step ?? "";

async function runStep(step: StepKey, c: Ctx): Promise<StepOut> {
  const { a, data } = c;
  const vertical = a.vertical as Vertical;
  const cfg = NCFG[vertical];
  switch (step) {
    case "photos": {
      if (data.photos?.length === PHOTOS_PER_ARTICLE) return { note: "фото уже подобраны", model: L6 };
      let saved: Ph20[] = [];
      const r = await pickPhotos({
        teamId: a.teamId, vertical, core: a.core, cfg, t: c.topic, seq: a.seq, call: c.call,
        commit: async (photos) => {
          saved = photos;
          await prisma.$transaction([
            prisma.fashionPhotoUse.createMany({ data: photos.map((p) => ({ teamId: a.teamId, sha256: String(p.sha), articleId: a.id, artPhotoId: p.id, position: p.k })) }),
            prisma.fashionArticle.update({ where: { id: a.id }, data: { data: json({ ...data, topic: c.topic, photos }) } }),
          ]);
        },
      });
      return { data: { topic: c.topic, photos: saved }, note: `свободных фото темы ${r.pool}, показано модели ${r.checked}, отклонено ${r.rejected}, взято ${saved.length}`, model: L6 };
    }
    case "tags": {
      const r = await stepTag({ cfg, ps: data.photos ?? [], call: c.call });
      if (r.photos.length < PHOTOS_PER_ARTICLE / 2) throw new Error(`признаки: модель вернула ${r.photos.length} фото из ${PHOTOS_PER_ARTICLE}`);
      return { data: { tags: r.photos }, note: `признаки для ${r.photos.length} фото`, model: L6 };
    }
    case "know": {
      return exclusive(`know:${c.cfgRowId}`, async () => {
        const have = await knowOf(c);
        if (have.length >= 10) return { note: `из запаса темы: ${have.length} наблюдений`, model: STRONG };
        const r = await stepKnow({ cfg, t: c.topic, call: c.call });
        if (r.items.length < 10) throw new Error(`знания: модель вернула ${r.items.length} наблюдений`);
        await prisma.fashionTopicConfig.update({ where: { id: c.cfgRowId }, data: { know: json({ cost: r.cost, items: r.items }), costUsd: { increment: r.cost } } });
        return { note: `${r.items.length} наблюдений (сохранены для следующих статей темы)`, model: STRONG };
      });
    }
    case "plan": {
      const r = await stepPlan({ cfg, t: c.topic, ps: data.photos ?? [], know: await knowOf(c), call: c.call });
      if (!String(r.plan.h1_plain ?? "").trim()) throw new Error("план: нет заголовка статьи");
      return { data: { plan: r.plan }, note: `заголовок: ${r.plan.h1_plain}`, model: STRONG, extra: { title: String(r.plan.h1_plain).slice(0, 300) } };
    }
    case "keys": {
      const raw = await exclusive(`keys:${c.cfgRowId}`, async () => {
        const row = await prisma.fashionTopicConfig.findUnique({ where: { id: c.cfgRowId }, select: { keysRaw: true } });
        const have = row?.keysRaw as unknown as KeysRaw | null;
        if (have?.tails?.length) return have;
        const got = await collectSuggestions(c.topic.seeds?.length ? c.topic.seeds : [c.topic.key]);
        if (got.tails.length < 5) throw new Error(`подсказки Google: получено ${got.tails.length} — мало, повторю позже`);
        await prisma.fashionTopicConfig.update({ where: { id: c.cfgRowId }, data: { keysRaw: json(got) } });
        return got;
      });
      const r = await stepKeys({ t: c.topic, ps: data.photos ?? [], plan: data.plan as Plan20, call: c.call }, raw);
      if (!String(r.keys.main ?? "").trim()) r.keys.main = c.topic.key;
      const withTail = Object.values(r.keys.by ?? {}).filter((x) => Array.isArray(x) && x.length).length;
      return { data: { keys: r.keys }, note: `подсказок ${raw.tails.length}, отобрано хвостов ${r.keys.clean?.length ?? 0}, фото с хвостом ${withTail}`, model: TERRA26 };
    }
    case "draft": {
      const art = await nDraft(engine(c, await knowOf(c)), a.seq);
      return { data: { art }, note: lastNote(art), model: LP };
    }
    case "check": {
      const art = await codeCheck(engine(c, []), data.art as Art);
      return { data: { art }, note: lastNote(art), model: LP };
    }
    case "tips": {
      const E = engine(c, []);
      const L = nLayout(E, a.seq * 17 + 3, 6, await banOf(a));
      const layout: LayoutSaved = { tipIdx: [...L.tipIdx], refs: L.refs, bt: L.bt, plan: L.plan, str: nLayoutStr(E, L) };
      const used = { ex: Object.values(L.plan).flatMap((x) => x.ex.map((b) => String(b.id))), facts: Object.values(L.plan).filter((x) => !x.ex.length).map((x) => String(x.item.id)) };
      const art = await nTips(E, data.art as Art, L.bt, L.refs);
      return { data: { art, layout }, note: lastNote(art), model: TERRA26, extra: { usedBank: json(used) } };
    }
    case "ins": {
      const art = await nIns(engine(c, []), data.art as Art, data.layout?.plan ?? {});
      return { data: { art }, note: lastNote(art), model: TERRA26 };
    }
    case "blocks": {
      const before = (data.art as Art).steps.length;
      const art = await blockCheck26(engine(c, []), data.art as Art);
      return { data: { art }, note: art.steps.length > before ? lastNote(art) : "блоков для проверки нет", model: LP };
    }
    case "render":
      return { note: "", model: "" };
  }
}

async function finalize(a: FashionArticle, data: ArticleData): Promise<void> {
  const art = data.art as Art;
  const html = articleBody({ niche: a.vertical, art, photos: data.photos ?? [], plan: data.plan as Plan20 });
  const seo = seoReport(art, data.keys ?? null, a.ukKey);
  await prisma.fashionArticle.update({
    where: { id: a.id },
    data: { status: "done", step: "render", html, seo: json(seo), title: String(art.w2?.h1 ?? a.title).slice(0, 300), finishedAt: new Date(), error: null, workerId: null, leaseUntil: null },
  });
  await syncWritten(a.vertical, a.core, a.teamId).catch(() => undefined);
}

/** Счётчик «уже написано» в банке тем: готовые статьи темы у команды и у всех команд вместе. */
export async function syncWritten(vertical: string, core: string, teamId: string): Promise<void> {
  const [mine, all] = await Promise.all([
    prisma.fashionArticle.count({ where: { teamId, vertical, core, status: "done" } }),
    prisma.fashionArticle.count({ where: { vertical, core, status: "done" } }),
  ]);
  await prisma.fashionTopic.updateMany({ where: { teamId, vertical, core }, data: { written: mine } });
  await prisma.fashionTopic.updateMany({ where: { teamId: ALL_TEAMS, vertical, core }, data: { written: all } });
}

/** Ведёт взятую статью по шагам до конца, до ошибки или до остановки воркера. */
export async function processArticle(first: FashionArticle, shouldStop: () => boolean): Promise<void> {
  let a = first;
  for (;;) {
    const step = (STEPS as readonly string[]).includes(a.step) ? (a.step as StepKey) : "photos";
    const data = readData(a.data);
    if (step === "render") {
      await finalize(a, data);
      return;
    }
    const meter = { cost: 0 };
    const started = Date.now();
    const fail = async (status: "error" | "stopped" | "pending", message: string) => {
      await prisma.fashionArticle.update({
        where: { id: a.id },
        data: {
          status, error: message.slice(0, 2000), costUsd: { increment: meter.cost }, workerId: null, leaseUntil: null,
          retryAt: status === "pending" ? new Date(Date.now() + 60_000 * a.attempts) : null,
          finishedAt: status === "pending" ? null : new Date(),
          ...(meter.cost > 0 ? { steps: json([...readSteps(a.steps), { step, label: STEP_LABEL[step], note: `не удалось: ${message.slice(0, 200)}`, model: "", cost: meter.cost, sec: Math.round((Date.now() - started) / 1000) }]) } : {}),
        },
      });
    };
    try {
      const problem = bankProblem(a.vertical, NCFG[a.vertical]?.ins_pract ?? []);
      if (!NCFG[a.vertical] || problem) throw Object.assign(new Error(problem ?? "Для этой тематики конвейер ещё не перенесён."), { fatal: true });
      const cfgRow = await prisma.fashionTopicConfig.findUnique({ where: { teamId_vertical_core: { teamId: a.teamId, vertical: a.vertical, core: a.core } } });
      const topic = data.topic ?? readTopicConfig(cfgRow?.config);
      if (!cfgRow || !topic) throw Object.assign(new Error("У темы нет настройки (украинский ключ не подобран)."), { fatal: true });
      const ctx: AiCtx = { userId: a.createdById, teamId: a.teamId, refId: a.id };
      const base = a.costUsd;
      const call: CallJson = async (model, system, user, maxTokens, temperature, _think, slot) => {
        if (base + meter.cost >= COST_CAP_USD) throw new CostCapError(`Потолок расхода на статью $${COST_CAP_USD.toFixed(2)}: потрачено $${(base + meter.cost).toFixed(4)}, шаг «${STEP_LABEL[step]}» остановлен.`);
        try {
          const r = await callJson(ctx, model, system, user, maxTokens, temperature, slot ?? "text_main");
          meter.cost += r.cost;
          return r;
        } catch (e) {
          meter.cost += spentOf(e);
          throw e;
        }
      };
      const out = await runStep(step, { a, data, topic, call, cfgRowId: cfgRow.id });
      const next = STEPS[STEPS.indexOf(step) + 1];
      const log: StepLog = { step, label: STEP_LABEL[step], note: out.note, model: out.model, cost: meter.cost, sec: Math.round((Date.now() - started) / 1000) };
      a = await prisma.fashionArticle.update({
        where: { id: a.id },
        data: {
          ...(out.extra ?? {}),
          data: json({ ...data, ...(out.data ?? {}) }),
          steps: json([...readSteps(a.steps), log]),
          costUsd: { increment: meter.cost },
          step: next, attempts: 1, error: null,
          leaseUntil: new Date(Date.now() + LEASE_SECONDS * 1000),
        },
      });
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      if (e instanceof CostCapError) await fail("stopped", message);
      else if ((e as { fatal?: boolean }).fatal || a.attempts >= MAX_ATTEMPTS) await fail("error", `${STEP_LABEL[step]}: ${message}`);
      else await fail("pending", `${STEP_LABEL[step]}: ${message} (попытка ${a.attempts} из ${MAX_ATTEMPTS}, повторю)`);
      return;
    }
    if (shouldStop()) {
      // Воркер останавливается (деплой): статья возвращается в очередь и продолжится со следующего шага.
      await prisma.fashionArticle.update({ where: { id: a.id }, data: { status: "pending", workerId: null, leaseUntil: null, attempts: 0 } });
      return;
    }
  }
}

/** Повтор статьи с ошибкой или остановленной: с того шага, где она встала. Потолок расхода остаётся прежним. */
export async function retryArticle(id: string): Promise<boolean> {
  const n = await prisma.fashionArticle.updateMany({ where: { id, status: { in: ["error", "stopped"] } }, data: { status: "pending", attempts: 0, retryAt: null, error: null, finishedAt: null } });
  return n.count === 1;
}
