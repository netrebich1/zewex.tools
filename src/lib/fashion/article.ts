/**
 * Fashion генератор: статья как задача очереди. Одна строка FashionArticle = одна статья; воркер (worker/fashion.ts)
 * берёт её и ведёт по шагам, после каждого шага сохраняет результат и расход — сбой модели повторяет только свой шаг.
 * Шаги: фото (подбор из базы + карточки) → признаки → знания темы → план → ключи (подсказки Google + раскладка) →
 * автор → проверка словарём → порады → вставки → проверка блоков → вёрстка и SEO-метрики.
 * Подготовка статьи — три режима (PrepMode, хранится в data.prepMode статьи):
 *  - "v1": карточки фото пишет модель зрения, план и ключи — два вызова gpt-6.1-terra (как в тестах 24.12.2026);
 *  - "db": карточки собираются кодом из разбора фото в базе (ArtPhoto.facts + description), план и ключи — один вызов gpt-6.1-terra;
 *  - "db-cheap": то же, но план и ключи пишет gpt-6-luna-pro (модель автора);
 *  - "db-lp2": карточки из базы, план и ключи — два отдельных вызова gpt-6-luna-pro с промптами "v1" без изменений;
 *  - "vis-cheap": карточки зрения, план и ключи — один вызов gpt-6-luna-pro;
 *  - "vis-lp2": карточки зрения, план и ключи — два отдельных вызова gpt-6-luna-pro с промптами "v1" без изменений.
 * Состав режима — таблица PREP (карточки, один или два вызова на план и ключи, модель).
 * С 25.12.2026 в режимах со слитым планом заголовки секций пишет отдельный короткий вызов (шаг «keys», engine: stepHeads):
 * раскладку хвостов по карточкам и конструкции заголовков назначает код. Шаг «check» кроме словаря ловит повторы бытовых
 * ситуаций, названия ходов в тексте и первое лицо; шаг «blocks» в конце доводит число упоминаний главного ключа до 4–8 (keyFix).
 * Защита расхода: потолок на статью (COST_CAP_USD) — при превышении статья останавливается со статусом «stopped».
 * Статьи одной темы у команды идут строго по очереди (по номеру): так они не делят фото, образцы вставок и факты.
 * Статьи ставит в очередь прогон (runs.ts: createRun): у статьи есть runId и siteId. Перед каждым шагом проверяется прогон
 * (runState.ts: runGate): остановлен кнопкой — статья снимается; пауза или потолок расхода прогона — статья ждёт в очереди.
 * Отказ ключа (нет денег, ключ отклонён) ставит прогон на паузу, статья не теряет попытку. Знания темы — разовый расход темы:
 * у статьи прогона он ложится на прогон, а не на статью. Выгрузка на сайт — отдельно, кнопкой (publish.ts).
 * Состав «q3» (27.12.2026, data.recipe = "q3"): статья нового качества со стенда — свои шаги (q3/data.ts: Q3_STEPS) и свой
 * формат (список блоков вместо 20 секций). Общие с прежним составом только подбор фото и очередь; движок — q3/engine.ts,
 * переходник — q3/steps.ts. Прежний состав не изменён: статьи без отметки идут по старым шагам.
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
import { Prisma, type FashionArticle } from "@prisma/client";
import { prisma } from "@/lib/db";
import { NCFG } from "./engine/cfg";
import { BLOCKS_SLIM, BLOCKS_V1, L6, LP, STRONG, TERRA26, blockCheck26, codeCheck, keyFix, nDraft, nIns, nLayout, nLayoutStr, nTips, stepHeads, stepKeys, stepKnow, stepPlan, stepPlanKeys, stepTag, type Art, type CallJson, type Engine, type Keys, type KeysRaw, type KnowItem, type NIns, type Ph20, type Plan20 } from "./engine/core";
import { FLEX_ON, FashionAiError, callJson, isParked, replayOf, spentOf, type AiCtx, type BatchCtx } from "./ai";
import { batchForget } from "./batch";
import { addRunKnowCost, pauseRun, refreshRun, runGate } from "./runState";
import { bankOf, bankProblem, factsOf, freqOf, gloss, liveOf } from "./bankFiles";
import { pickPhotos } from "./photos";
import { featureTopicRows, isFeatureCore } from "./features";
import { collectSuggestions } from "./suggest";
import { keyOf } from "./keys";
import { readTopicConfig, type TopicConfig } from "./topic";
import { TEXT_V2, stepKinds } from "./engine/v2";
const KINDS_ON = process.env.FASHION_KINDS === "on";
import { articleBody } from "./html";
import { ANGLES_ON, angleStats, faqPhrases, planAngles, stepFaq, type AnglePlan } from "./engine/angles";
import { KB_ON, dropPriceIns, kbAudit, kbNiche, planKb } from "./engine/kb";
import { EDITOR_MODEL, EDITOR_ON, nEdit } from "./engine/edit";
import { seoReport } from "./seo";
import { stepMeta, type ArtMeta } from "./meta";
import { readUrls } from "./site";
import type { InLink } from "./html";
import { ALL_TEAMS, PHOTOS_PER_ARTICLE } from "./bank";
import type { Vertical } from "./vertical";
import { Q3_PRESETS, Q3_STEPS, Q3_STEP_LABEL, isQ3, q3ArtOf, q3BatchOf, q3CapOf, q3SchemeOf, type Q3Cfg, type Q3Data, type Q3OwnStep } from "./q3/data";
import { q3Preview, q3Report } from "./q3/html";
import { q3KeysStep, runQ3Step } from "./q3/steps";

/** Жёсткий потолок расхода на одну статью, $ (вместе с подготовкой фото и темы). */
export const COST_CAP_USD = Number(process.env.FASHION_COST_CAP_USD || 0.15);
export const PREP_MODES = ["vis-cheap", "vis-lp2", "v1", "db", "db-cheap", "db-lp2"] as const;
export type PrepMode = (typeof PREP_MODES)[number];
export const isPrepMode = (v: unknown): v is PrepMode => (PREP_MODES as readonly string[]).includes(String(v));
export const PREP_LABEL: Record<PrepMode, string> = {
  v1: "зрение + план и ключи отдельно (Terra)", "vis-cheap": "зрение + план с ключами (luna-pro)", "vis-lp2": "зрение + план и ключи отдельно (luna-pro)",
  db: "карточки из базы + план с ключами (Terra) — текст хуже", "db-cheap": "карточки из базы + план с ключами (luna-pro) — текст хуже", "db-lp2": "карточки из базы + план и ключи отдельно (luna-pro) — текст хуже",
};
/** Из чего состоит режим: откуда карточки фото, план и ключи одним вызовом или двумя, какой моделью. */
export const PREP: Record<PrepMode, { cards: "vision" | "db"; merged: boolean; model: string }> = {
  v1: { cards: "vision", merged: false, model: STRONG }, "vis-lp2": { cards: "vision", merged: false, model: LP }, "vis-cheap": { cards: "vision", merged: true, model: LP },
  db: { cards: "db", merged: true, model: STRONG }, "db-cheap": { cards: "db", merged: true, model: LP }, "db-lp2": { cards: "db", merged: false, model: LP },
};
/**
 * Режим подготовки новых статей. Замер 24.12.2026 (4 темы × 2 статьи на режим, три судьи, одна пачка с эталоном, 24 оценки на режим;
 * язык / факты / живость / польза): v1 7,29 / 8,21 / 6,42 / 7,42; vis-cheap 7,08 / 7,71 / 6,17 / 7,12; vis-lp2 6,92 / 7,88 / 6,21 / 7,04;
 * db-cheap (карточки из базы) 6,21 / 5,62 / 4,92 / 6,08 — разбор фото в базе беднее карточки зрения, автор начинает додумывать.
 * По правилу владельца (язык, живость, польза не ниже v1 больше чем на 0,3; факты — на 0,5) проходит только vis-cheap, на границе.
 * Переменная окружения FASHION_PREP_MODE — рубильник без правки кода (например v1).
 */
export const DEFAULT_PREP_MODE: PrepMode = isPrepMode(process.env.FASHION_PREP_MODE) ? process.env.FASHION_PREP_MODE : "vis-cheap";
/**
 * Оценка для окна запуска, $: текст статьи (автор, проверки, порады, вставки) и подготовка по режимам (зрение — на 22 показанных фото).
 * Замер 25.12.2026 после правок заголовков, повторов, ярлыков ходов и главного ключа (4 темы × 2 статьи, те же фото и план, что у «до»):
 * статья $0,0490 → $0,0529. Прибавка: шаг заголовков +$0,0012 (в подготовке слитых режимов), проверки с адресной правкой и доводкой
 * ключа $0,0004 → $0,0027, автор $0,0093 → $0,0098 (длиннее задание). Судьи (три судьи, одна пачка с эталоном, 24 оценки на вариант;
 * язык / факты / живость / польза): до 6,79 / 7,50 / 6,00 / 7,08, после 6,79 / 7,83 / 6,04 / 7,08. Три первых варианта правок судьи
 * ставили ниже «до» (живость до −1,2): запрет повторов без меню сцен сушил текст, а заголовки уезжали к чужим карточкам.
 *
 * Замер «до 4 центов» 25.12.2026 (те же 4 темы × 2 статьи, те же фото и план): статья $0,0529 → $0,0250. Что дало: тариф OpenAI flex
 * (все вызовы вдвое дешевле, см. FLEX_ON в ai.ts) и «сжатые» порады и вставки (BLOCKS_SLIM в engine/core.ts: вход сильной модели
 * 14,9 → 11,5 тыс. токенов). По шагам: фото $0,0110 → $0,0055, план, ключи и заголовки $0,0055 → $0,0029, автор $0,0098 → $0,0049,
 * проверки $0,0027 → $0,0014, порады $0,0131 → $0,0053, вставки $0,0109 → $0,0051. Судьи (три судьи, одна пачка с эталоном, 24 оценки
 * на вариант; язык / факты / живость / польза): было 6,75 / 7,92 / 5,12 / 6,58, стало 6,67 / 7,54 / 5,50 / 6,96.
 * Отклонено судьями: порады и вставки дешёвой моделью (польза и факты −0,6…−2,0), разбор фото в низком разрешении (карточка хуже
 * в 8 случаях из 10 в трёх нишах из четырёх). Без flex (FASHION_FLEX=off) статья стоит около $0,049 — оценка ниже это учитывает.
 */
const FX = FLEX_ON ? 1 : 2;
/** Редактор языка (FASHION_EDITOR=on): замер теста 25.12.2026 — $0,030–0,031 на статью без flex, с flex вдвое меньше. */
export const ESTIMATE_EDIT_USD = EDITOR_ON ? 0.0215 * FX : 0; // замер 26.12.2026 на готовой статье (40 абзацев, flex): $0,0214
export const ESTIMATE_TEXT_USD = 0.0175 * FX + ESTIMATE_EDIT_USD;
export const ESTIMATE_PREP_BY_MODE: Record<PrepMode, number> = { v1: 0.0195 * FX, "vis-lp2": 0.0075 * FX, "vis-cheap": 0.0085 * FX, db: 0.01 * FX, "db-cheap": 0.0035 * FX, "db-lp2": 0.003 * FX };
export const ESTIMATE_PREP_USD = ESTIMATE_PREP_BY_MODE[DEFAULT_PREP_MODE];
/** Шаг «метатеги и адрес» и перелинковка при выгрузке — два коротких вызова модели автора, $. */
export const ESTIMATE_META_USD = 0.0008 * FX;
/**
 * Разовый расход новой темы, $: знания по теме (Terra) + настройка украинского ключа. Аудит 26.12.2026 по 35 темам боя (тариф flex):
 * знания в среднем $0,0039 (до $0,0068), с настройкой ключа $0,0047 на тему. Прежняя оценка $0,003 занижала маленькие прогоны
 * с новыми темами: прогон из двух статей вышел на 23 % дороже оценки и дошёл до 92 % потолка.
 */
export const ESTIMATE_KNOW_USD = 0.0047 * FX;
/**
 * Порады и вставки: сколько образцов банка и какой план статьи получает сильная модель. По умолчанию «сжато» (2 образца на блок,
 * уже написанные порады в плане статьи — началом); FASHION_BLOCKS=v1 — как до 25.12.2026 (4 образца, порады целиком).
 */
const BLOCKS = process.env.FASHION_BLOCKS === "v1" ? BLOCKS_V1 : BLOCKS_SLIM;
/** Отдельный шаг заголовков секций в режимах со слитым планом; FASHION_HEADS=off — вернуть заголовки плана (рубильник без правки кода). */
const HEADS_ON = process.env.FASHION_HEADS !== "off";
const LEASE_SECONDS = 15 * 60;
const MAX_ATTEMPTS = 3;

export const STEPS = ["photos", "tags", "know", "plan", "keys", "draft", "check", "tips", "ins", "blocks", "edit", "meta", "render"] as const;
export type StepKey = (typeof STEPS)[number] | Q3OwnStep;
/** Порядок шагов статьи: у состава «q3» он свой. */
export const stepsOf = (data: { recipe?: unknown }): readonly string[] => (isQ3(data) ? Q3_STEPS : STEPS);
/** Номер шага (с нуля) и число шагов для подписи «шаг N из M». Состав узнаётся по самому шагу или по уже пройденным шагам. */
export function stepPos(step: string, logged: string[] = []): { n: number; total: number } {
  const order: readonly string[] = [step, ...logged].some((s) => s in Q3_STEP_LABEL) ? Q3_STEPS : STEPS;
  return { n: order.indexOf(step), total: order.length };
}
/** Потолок расхода статьи не считает справку темы состава «q3»: это разовый расход темы (до $0,12 на тему), а не статьи. */
const Q3_BRIEF_ROOM_USD = 0.25;
export const STEP_LABEL: Record<StepKey, string> = {
  ...Q3_STEP_LABEL,
  photos: "Фото и карточки",
  tags: "Признаки фото",
  know: "Знания по теме",
  plan: "План и заголовки",
  keys: "Заголовки с хвостами",
  draft: "Автор",
  check: "Проверка словарём и повторов",
  tips: "Порады",
  ins: "Вставки",
  blocks: "Проверка блоков и главного ключа",
  edit: "Редактор языка",
  meta: "Метатеги и адрес",
  render: "Вёрстка",
};
export const STATUS_LABEL: Record<string, string> = { pending: "В очереди", processing: "Пишется", done: "Готова", error: "Ошибка", stopped: "Остановлена" };

export type StepLog = { step: StepKey; label: string; note: string; model: string; cost: number; sec: number };
type LayoutSaved = { tipIdx: number[]; refs: Record<number, any[]>; bt: Record<number, any>; plan: Record<number, NIns>; str: string };
/**
 * n — число идей (секций) статьи, задаётся прогоном (случайно в его границах); у статей до 25.12.2026 поля нет — 20.
 * flexWaitMin — сколько минут вызовы этой статьи ждут дешёвый тариф (flex), прежде чем уйти на обычный; поля нет — общая
 * настройка FASHION_FLEX_WAIT_MIN (30). 0 ставится пробным статьям: они не ждут, а платят обычную цену, когда flex занят.
 */
export type ArticleData = { /** состав статьи: "q3" — новый (q3/), нет — прежний */ recipe?: string; q3cfg?: Q3Cfg; q3?: Q3Data; flexWaitMin?: number; n?: number; slugYear?: boolean; meta?: ArtMeta; links?: InLink[]; prepMode?: PrepMode; topic?: TopicConfig; photos?: Ph20[]; tags?: any[]; plan?: Plan20; keys?: Keys; layout?: LayoutSaved; angles?: AnglePlan | null; art?: Art };

class CostCapError extends Error {
  readonly stop = true;
}

const json = (v: unknown) => v as Prisma.InputJsonValue;
export const readData = (v: Prisma.JsonValue | null | undefined): ArticleData => (v && typeof v === "object" && !Array.isArray(v) ? (v as unknown as ArticleData) : {});
/** Режим подготовки статьи; у статей, написанных до появления режимов, поля нет — они шли по "v1". */
/** Число идей статьи: из данных статьи, в границах 10–30; по умолчанию 20. */
export const nOf = (data: ArticleData): number => { const n = Math.round(Number(data.n)); return Number.isFinite(n) && n >= 10 && n <= 30 ? n : PHOTOS_PER_ARTICLE; };
/** Порад и вставок на статью: около 30 % секций (6 и 6 на 20). */
export const blocksOf = (n: number): number => Math.max(4, Math.round(n * 0.3));
export const prepModeOf = (data: ArticleData): PrepMode => (isPrepMode(data.prepMode) ? data.prepMode : "v1");
export const readSteps = (v: Prisma.JsonValue | null | undefined): StepLog[] => (Array.isArray(v) ? (v as unknown as StepLog[]) : []);

/* ---------- Очередь ---------- */

/** Следующая статья: самая ранняя в очереди, у которой нет незаконченной статьи той же темы с меньшим номером. */
export async function claimArticle(workerId: string): Promise<FashionArticle | null> {
  const rows = await prisma.$queryRaw<Array<{ id: string }>>`
    SELECT a.id FROM FashionArticle a
    WHERE a.status = 'pending' AND (a.retryAt IS NULL OR a.retryAt <= NOW(3))
      AND (a.runId IS NULL OR EXISTS (SELECT 1 FROM FashionRun r WHERE r.id = a.runId AND r.status = 'running'))
      AND NOT EXISTS (SELECT 1 FROM FashionArticle b WHERE b.teamId = a.teamId AND b.vertical = a.vertical AND b.core = a.core AND b.seq < a.seq AND b.status IN ('pending', 'processing')
        AND (b.status = 'processing' OR b.runId IS NULL OR EXISTS (SELECT 1 FROM FashionRun rb WHERE rb.id = b.runId AND rb.status = 'running')))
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

/* ---------- Шаги ---------- */

// Знания темы и подсказки Google — одни на тему: считаем по одному разу, даже если две статьи темы дошли до шага вместе.
const chains = new Map<string, Promise<unknown>>();
function exclusive<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const run = (chains.get(key) ?? Promise.resolve()).then(fn, fn);
  chains.set(key, run.catch(() => undefined));
  return run;
}

type Ctx = { a: FashionArticle; data: ArticleData; topic: TopicConfig; call: CallJson; cfgRowId: string };
/** topicCost — часть расхода шага, которая относится к теме, а не к статье (знания темы): у статьи прогона уходит в разовые расходы прогона. */
type StepOut = { data?: Partial<ArticleData>; note: string; model: string; extra?: Prisma.FashionArticleUpdateInput; topicCost?: number };

function engine(c: Ctx, know: KnowItem[]): Engine {
  const niche = c.a.vertical;
  return {
    niche, cfg: NCFG[niche], t: c.topic,
    ps: c.data.photos ?? [], tags: c.data.tags ?? [], know, plan: c.data.plan as Plan20, keys: c.data.keys ?? null,
    call: c.call,
    bank: (f) => bankOf(niche, f), facts: () => factsOf(niche), live: () => liveOf(niche),
    gloss, today: new Date().toISOString().slice(0, 10),
    // Слой углов (FASHION_ANGLES=on): раскладка сохранена шагом «draft»; у статей, написанных без неё, поля нет — движок работает по-старому.
    angles: ANGLES_ON || KB_ON ? c.data.angles ?? null : null,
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

/** Сырые подсказки Google по ключу темы: собираются один раз на тему (FashionTopicConfig.keysRaw), дальше берутся из запаса. */
function suggestionsOf(c: Ctx): Promise<KeysRaw> {
  return exclusive(`keys:${c.cfgRowId}`, async () => {
    const row = await prisma.fashionTopicConfig.findUnique({ where: { id: c.cfgRowId }, select: { keysRaw: true } });
    const have = row?.keysRaw as unknown as KeysRaw | null;
    if (have?.tails?.length) return have;
    const seeds = c.topic.seeds?.length ? c.topic.seeds : [c.topic.key];
    let got = await collectSuggestions(seeds);
    // Длинный ключ («образи з плісированою спідницею») Google почти не подсказывает — статья падала на плане (25.12.2026, 2 из 10 по
    // одежде). Добираем подсказки по хвосту ключа из двух-трёх последних слов.
    const words = c.topic.key.split(/\s+/).filter(Boolean);
    if (got.tails.length < 5 && words.length >= 3) got = await collectSuggestions([...new Set([...seeds, words.slice(-2).join(" "), words.slice(-3).join(" ")])]);
    // Ключи темы с частотами (таблица FashionKey, язык статьи — пока украинский). Аудит 26.12.2026: у 8 тем из 35 Google дал меньше
    // 20 подсказок, и хвост встал в 0–3 заголовках из 20. Тогда подсказки добираются по другим формам ключа с частотой, а хвосты
    // темы с частотой подмешиваются к запасу. Какой хвост какому фото подходит, по-прежнему решает шаг плана: только то, что
    // буквально видно на карточке фото.
    // У темы по разбору фото частоты лежат в её строке: другие запросы страны с тем же набором признаков идут в запас как хвосты.
    const known = isFeatureCore(c.a.core)
      ? await featureTopicRows(c.a.teamId, c.a.lang, c.a.vertical, [c.a.core]).then((r) => (r[0] ? { alts: [] as Array<[string, number, string]>, tails: r[0].alts } : null)).catch(() => null)
      : await keyOf("uk", c.a.vertical, c.a.core).catch(() => null);
    if (known && got.tails.length < 20) {
      const extra = known.alts.filter((x) => x[2] === "uk" && Number(x[1]) > 0).map((x) => String(x[0]).toLowerCase()).filter((q) => !seeds.includes(q)).slice(0, 2);
      if (extra.length) {
        const more = await collectSuggestions(extra);
        const have = new Set(got.tails.map((x) => x.q));
        got = { ...got, seeds: [...got.seeds, ...more.seeds], tails: [...got.tails, ...more.tails.filter((x) => !have.has(x.q))] };
      }
    }
    if (known?.tails.length) {
      const have = new Set(got.tails.map((x) => x.q));
      const add = known.tails.map(([q]) => String(q).trim().toLowerCase()).filter((q) => q && !have.has(q)).slice(0, 40).map((q) => ({ q, n: 1 }));
      got = { ...got, tails: [...got.tails, ...add] };
    }
    // FASHION_SHORT_OK=on (30.12.2026): у узкого ключа Google даёт 2–4 подсказки — статья пишется и с ними, а не падает.
    if (got.tails.length < (process.env.FASHION_SHORT_OK === "on" ? 2 : 5)) throw new Error(`подсказки Google: получено ${got.tails.length} — мало, повторю позже`);
    await prisma.fashionTopicConfig.update({ where: { id: c.cfgRowId }, data: { keysRaw: json(got) } });
    return got;
  });
}
const tailNote = (raw: KeysRaw, keys: Keys) => `подсказок ${raw.tails.length}, отобрано хвостов ${keys.clean?.length ?? 0}, фото с хвостом ${Object.values(keys.by ?? {}).filter((x) => Array.isArray(x) && x.length).length}`;

/**
 * Слой базы знаний (FASHION_KB=on, только темы, для которых база собрана): угол блока — часть плана статьи. Для каждого фото код назначает
 * вопрос читательницы и факт базы. Признаки фото берутся из готовых данных: карточка и теги генератора + распознавание Pinterest-статьи,
 * где это фото уже стоит (ArtPhoto.facts, brief секции). Нового вызова зрения нет.
 */
async function kbPlan(vertical: string, topic: TopicConfig, data: ArticleData, plan: Plan20, seq: number): Promise<{ data: Partial<ArticleData>; note: string }> {
  if (!KB_ON || !kbNiche(vertical, topic)) return { data: {}, note: "" };
  const src = data.photos ?? []; const ids = src.map((p) => p.id).filter(Boolean);
  const [ph, secs] = await Promise.all([
    prisma.artPhoto.findMany({ where: { id: { in: ids } }, select: { id: true, facts: true } }),
    prisma.artSection.findMany({ where: { photoId: { in: ids } }, select: { photoId: true, brief: true } }),
  ]);
  const pick = (b: unknown) => { const o = (b && typeof b === "object" ? b : {}) as Record<string, unknown>; return Object.fromEntries(["nail_shape", "nail_length", "art_technique", "hair_length"].filter((k) => o[k] != null).map((k) => [k, o[k]])); };
  const photos = src.map((p) => ({ ...p, kb: { facts: ph.find((x) => x.id === p.id)?.facts ?? null, brief: pick(secs.find((x) => x.photoId === p.id)?.brief) } }));
  const angles = planKb({ niche: vertical, t: topic, ps: photos, tags: data.tags ?? [], plan }, null, seq);
  return angles ? { data: { angles, photos }, note: `; ${angles.note}` } : { data: {}, note: "" };
}

async function runStep(step: StepKey, c: Ctx): Promise<StepOut> {
  const { a, data } = c;
  if (isQ3(data) && step !== "photos" && step !== "render") {
    if (!(step in Q3_STEP_LABEL)) throw Object.assign(new Error(`Шаг «${step}» не входит в состав статьи.`), { fatal: true });
    const s = step as Q3OwnStep;
    if (s === "q3keys") return q3KeysStep(c, await suggestionsOf(c));
    // Справка темы — одна на тему: пишется один раз, даже если две статьи темы дошли до шага вместе.
    if (s === "brief") return exclusive(`q3brief:${c.cfgRowId}`, () => runQ3Step("brief", c));
    return runQ3Step(s, c);
  }
  const vertical = a.vertical as Vertical;
  const cfg = NCFG[vertical];
  const mode = prepModeOf(data);
  const prep = PREP[mode];
  switch (step) {
    case "photos": {
      // Короткая подборка (FASHION_SHORT_OK): фото может быть меньше заказанного числа — подобранные второй раз не подбираем.
      if (data.photos?.length === nOf(data) || (process.env.FASHION_SHORT_OK === "on" && (data.photos?.length ?? 0) >= 5)) return { note: "фото уже подобраны", model: L6 };
      let saved: Ph20[] = [];
      const r = await pickPhotos({
        teamId: a.teamId, vertical, core: a.core, cfg, t: c.topic, seq: a.seq, lang: a.lang, call: c.call, cards: prep.cards, count: nOf(data), dedupe: isQ3(data),
        commit: async (photos) => {
          saved = photos;
          await prisma.$transaction([
            prisma.fashionPhotoUse.createMany({ data: photos.map((p) => ({ teamId: a.teamId, lang: a.lang, siteId: a.siteId, sha256: String(p.sha), articleId: a.id, artPhotoId: p.id, position: p.k })) }),
            prisma.fashionArticle.update({ where: { id: a.id }, data: { data: json({ ...data, topic: c.topic, photos }) } }),
          ]);
        },
      });
      if (prep.cards === "db") return { data: { topic: c.topic, photos: saved }, note: `карточки из базы (без зрения): свободных фото темы ${r.pool}, просмотрено ${r.checked}, без разбора ${r.noData}, адрес не открылся ${r.rejected}, взято ${saved.length}`, model: "" };
      return { data: { topic: c.topic, photos: saved }, note: `свободных фото темы ${r.pool}, показано модели ${r.checked}, отклонено ${r.rejected}${r.judged ? `, контролёр отклонил ${r.judged}` : ""}${r.softUsed ? `, из запаса «частично по теме» взято ${r.softUsed}` : ""}${r.dupes ? `, повторов кадра ${r.dupes}` : ""}, взято ${saved.length}`, model: L6 };
    }
    case "tags": {
      const r = await stepTag({ cfg, ps: data.photos ?? [], call: c.call });
      const want = data.photos?.length || nOf(data);
      if (r.photos.length < want / 2) throw new Error(`признаки: модель вернула ${r.photos.length} фото из ${want}`);
      return { data: { tags: r.photos }, note: `признаки для ${r.photos.length} фото`, model: L6 };
    }
    case "know": {
      return exclusive(`know:${c.cfgRowId}`, async () => {
        const have = await knowOf(c);
        if (have.length >= 10) return { note: `из запаса темы: ${have.length} наблюдений`, model: STRONG };
        const r = await stepKnow({ cfg, t: c.topic, call: c.call });
        if (r.items.length < 10) throw new Error(`знания: модель вернула ${r.items.length} наблюдений`);
        // У статьи прогона расход знаний сразу отнесён на прогон (billedUsd растёт вместе с costUsd); у настройки, созданной до прогонов, billedUsd пуст и остаётся пустым.
        await prisma.$executeRaw`UPDATE FashionTopicConfig SET know = ${JSON.stringify({ cost: r.cost, items: r.items })}, costUsd = costUsd + ${r.cost}, billedUsd = IF(${a.runId ? 1 : 0} = 1 AND billedUsd IS NOT NULL, billedUsd + ${r.cost}, billedUsd), updatedAt = NOW(3) WHERE id = ${c.cfgRowId}`;
        return { note: `${r.items.length} наблюдений (сохранены для следующих статей темы)${a.runId ? `; $${r.cost.toFixed(4)} — разовый расход темы, записан на прогон` : ""}`, model: STRONG, topicCost: r.cost };
      });
    }
    case "plan": {
      if (prep.merged) {
        // План и ключи одним вызовом: подсказки Google берутся из запаса темы, заголовки секций сразу пишутся с хвостами.
        const raw = await suggestionsOf(c);
        const model = prep.model;
        const r = await stepPlanKeys({ cfg, t: c.topic, ps: data.photos ?? [], know: await knowOf(c), call: c.call }, raw, model);
        if (!String(r.plan.h1_plain ?? "").trim()) throw new Error("план: нет заголовка статьи");
        if (!r.keys.main) r.keys.main = c.topic.key;
        const kbx = await kbPlan(vertical, c.topic, data, r.plan, a.seq);
        return { data: { plan: r.plan, keys: r.keys, ...kbx.data }, note: `заголовок: ${r.plan.h1_plain}; ${tailNote(raw, r.keys)}${kbx.note}`, model, extra: { title: String(r.plan.h1_plain).slice(0, 300) } };
      }
      const planModel = prep.model;
      const r = await stepPlan({ cfg, t: c.topic, ps: data.photos ?? [], know: await knowOf(c), call: c.call }, planModel);
      if (!String(r.plan.h1_plain ?? "").trim()) throw new Error("план: нет заголовка статьи");
      const kbx = await kbPlan(vertical, c.topic, data, r.plan, a.seq);
      return { data: { plan: r.plan, ...kbx.data }, note: `заголовок: ${r.plan.h1_plain}${kbx.note}`, model: planModel, extra: { title: String(r.plan.h1_plain).slice(0, 300) } };
    }
    case "keys": {
      if (prep.merged && data.keys) {
        // Ключи и хвосты уже получены вместе с планом; заголовки секций пишет отдельный короткий вызов по раскладке кода.
        if (!HEADS_ON) return { note: "ключи и хвосты получены вместе с планом", model: "" };
        const h = await stepHeads({ cfg, t: c.topic, ps: data.photos ?? [], plan: data.plan as Plan20, call: c.call }, data.keys, LP, a.seq, ANGLES_ON ? freqOf(String(data.keys.main || c.topic.key)) : null);
        return { data: { keys: { ...data.keys, h2: h.h2 } }, note: h.note, model: LP };
      }
      const keysModel = prep.model;
      const raw = await suggestionsOf(c);
      const r = await stepKeys({ t: c.topic, ps: data.photos ?? [], plan: data.plan as Plan20, call: c.call }, raw, keysModel);
      if (!String(r.keys.main ?? "").trim()) r.keys.main = c.topic.key;
      return { data: { keys: r.keys }, note: tailNote(raw, r.keys), model: keysModel };
    }
    case "draft": {
      if (KB_ON && data.angles?.kb) {
        // Слой базы знаний (FASHION_KB=on): вопрос читательницы и факт базы для каждого блока уже назначены на шаге плана;
        // здесь только раскладка порад и вставок (вставка с ценой из старого банка фактов убирается) и сам текст.
        const E0 = engine(c, await knowOf(c)); const nb = blocksOf(data.plan?.order?.length ?? nOf(data));
        const L = dropPriceIns(nLayout(E0, a.seq * 17 + 3, nb, await banOf(a), BLOCKS.refs, nb));
        const layout: LayoutSaved = { tipIdx: [...L.tipIdx], refs: L.refs, bt: L.bt, plan: L.plan, str: nLayoutStr(E0, L) };
        const art = await nDraft(E0, a.seq);
        return { data: { art, layout }, note: lastNote(art), model: LP };
      }
      if (ANGLES_ON) {
        // Слой углов: раскладка порад и вставок считается до автора (она зависит только от плана, признаков и банков), чтобы короткие
        // блоки стояли только над порадой или вставкой, а углы «чем заменить», «кому не подойдёт» не дублировали вставку под абзацем.
        const E0 = engine(c, await knowOf(c)); const nb = blocksOf(data.plan?.order?.length ?? nOf(data));
        const L = nLayout(E0, a.seq * 17 + 3, nb, await banOf(a), BLOCKS.refs, nb);
        const angles = planAngles(E0, L, a.seq);
        if (angles) {
          const layout: LayoutSaved = { tipIdx: [...L.tipIdx], refs: L.refs, bt: L.bt, plan: L.plan, str: nLayoutStr(E0, L) };
          const art = await nDraft({ ...E0, angles }, a.seq);
          return { data: { art, layout, angles }, note: lastNote(art), model: LP };
        }
      }
      const art = await nDraft(engine(c, await knowOf(c)), a.seq);
      return { data: { art }, note: lastNote(art), model: LP };
    }
    case "check": {
      const art = await codeCheck(engine(c, []), data.art as Art);
      return { data: { art }, note: lastNote(art), model: LP };
    }
    case "tips": {
      const E = engine(c, []);
      const nb = blocksOf((data.art as Art)?.w1?.sections?.length ?? nOf(data));
      // Слой углов: раскладка уже посчитана и сохранена шагом «draft» — берём её, чтобы блоки встали туда, куда рассчитывал автор.
      const saved = (ANGLES_ON || KB_ON) && data.angles && data.layout ? data.layout : null;
      const L = saved ? { tipIdx: new Set<number>(saved.tipIdx), refs: saved.refs, bt: saved.bt, plan: saved.plan } : nLayout(E, a.seq * 17 + 3, nb, await banOf(a), BLOCKS.refs, nb);
      const layout: LayoutSaved = saved ?? { tipIdx: [...L.tipIdx], refs: L.refs, bt: L.bt, plan: L.plan, str: nLayoutStr(E, L) };
      const used = { ex: Object.values(L.plan).flatMap((x) => x.ex.map((b) => String(b.id))), facts: Object.values(L.plan).filter((x) => !x.ex.length).map((x) => String(x.item.id)) };
      const art = await nTips(E, data.art as Art, L.bt, L.refs, BLOCKS);
      return { data: { art, layout }, note: lastNote(art), model: TERRA26, extra: { usedBank: json(used) } };
    }
    case "ins": {
      const art = await nIns(engine(c, []), data.art as Art, data.layout?.plan ?? {}, BLOCKS);
      return { data: { art }, note: lastNote(art), model: TERRA26 };
    }
    case "blocks": {
      const before = (data.art as Art).steps.length;
      const checked = await blockCheck26(engine(c, []), data.art as Art);
      const blocksNote = checked.steps.length > before ? lastNote(checked) : "блоков для проверки нет";
      const art = await keyFix(engine(c, []), checked);
      if ((ANGLES_ON || KB_ON) && data.angles) {
        // Слой углов: блок «Питання й відповіді» (вопросы — поисковые фразы темы, ответы — из знаний темы и текста статьи) и сводка проверок.
        const secs: Array<{ h2?: string; p?: string }> = art.w1?.sections ?? []; const main = String(data.keys?.main || c.topic.key);
        const fr = await stepFaq({ cfg, call: c.call }, LP, { main, phrases: faqPhrases(freqOf(main), data.keys?.clean ?? [], main), know: (await knowOf(c)).map((k) => k.text), intro: String(art.w1?.intro ?? ""), heads: secs.map((s) => String(s.h2 ?? "")), paras: secs.map((s) => String(s.p ?? "")) });
        if (fr.faq.length) art.w2.faq = fr.faq;
        art.cost += fr.cost; art.sec += fr.sec; const st = angleStats(data.angles, secs.map((s) => String(s.p ?? "")));
        const ka = data.angles.kb ? kbAudit(data.angles, art) : null;
        art.steps.push({ step: `${fr.note}${ka ? `; база знаний: блоков с фактом ${ka.withFact}, факт в тексте ${ka.factUsed}, чужих чисел ${ka.foreign}, цен вне абзацев ${ka.moneyOutside.length}` : ""}; углы: абзацев без действия ${st.noUse}, повторов зачина ${st.sameStart}, «я» вне назначенных блоков ${st.firstOut}, вопросов вне назначенных ${st.questionsOut}, слов в абзацах ${st.words}`, model: LP, cost: fr.cost, sec: fr.sec });
        return { data: { art }, note: `${blocksNote}; ${art.steps[art.steps.length - 2].step}; ${lastNote(art)}`, model: LP };
      }
      if (TEXT_V2) {
        // Текст v2: блок «види» после вступления и «Питання й відповіді» в конце. Фразы — подсказки Google темы (и частоты, если загружены);
        // текст обоих блоков — только из знаний темы и самой статьи. Не получилось — статья выходит без блока.
        const secs: Array<{ h2?: string; p?: string }> = art.w1?.sections ?? []; const main = String(data.keys?.main || c.topic.key);
        const know = (await knowOf(c)).map((k) => k.text); const heads = secs.map((s) => String(s.h2 ?? ""));
        const phrases = [...new Set([...(data.keys?.clean ?? []), ...(data.keys?.general ?? [])].map((x) => String(x).trim()).filter(Boolean))];
        const [kr, fr] = await Promise.all([
          // Блок «види» выключен 26.12.2026 (слово владельца: вредит SEO — повтор ключа и общий текст перед фото). Включается FASHION_KINDS=on.
          KINDS_ON ? stepKinds({ cfg, call: c.call }, LP, { main, phrases, know, heads }).catch(() => ({ kinds: null, cost: 0, sec: 0, note: "блок «види»: сбой вызова" })) : Promise.resolve({ kinds: null, cost: 0, sec: 0, note: "блок «види» выключен" }),
          // вопросы — из всего запаса подсказок темы (вопросительные фразы по числу повторов), а не только из хвостов, вставших в заголовки
          stepFaq({ cfg, call: c.call }, LP, { main, phrases: faqPhrases([...freqOf(main), ...(await suggestionsOf(c).then((r) => r.tails, () => []))], data.keys?.clean ?? [], main), know, intro: String(art.w1?.intro ?? ""), heads, paras: secs.map((s) => String(s.p ?? "")) }).catch(() => ({ faq: [], cost: 0, sec: 0, note: "вопросы и ответы: сбой вызова" })),
        ]);
        if (kr.kinds) art.w2.kinds = kr.kinds;
        if (fr.faq.length) art.w2.faq = fr.faq;
        art.cost += kr.cost + fr.cost; art.sec += kr.sec + fr.sec;
        art.steps.push({ step: `${kr.note}; ${fr.note}`, model: LP, cost: kr.cost + fr.cost, sec: kr.sec + fr.sec });
        return { data: { art }, note: `${blocksNote}; ${art.steps[art.steps.length - 2].step}; ${lastNote(art)}`, model: LP };
      }
      return { data: { art }, note: `${blocksNote}; ${lastNote(art)}`, model: LP };
    }
    case "edit": {
      if (!EDITOR_ON) return { note: "редактор языка выключен", model: "" };
      const art = await nEdit({ cfg, t: c.topic, keys: data.keys ?? null, call: c.call }, data.art as Art);
      return { data: { art }, note: lastNote(art), model: EDITOR_MODEL };
    }
    case "meta": {
      const art = data.art as Art;
      // Занятые адреса: записи сайта (список читается с сайта) и статьи генератора для этого сайта.
      const [others, fsite] = a.siteId
        ? await Promise.all([
            prisma.fashionArticle.findMany({ where: { siteId: a.siteId, id: { not: a.id }, wpSlug: { not: null } }, select: { wpSlug: true } }),
            prisma.fashionSite.findUnique({ where: { siteId: a.siteId }, select: { urls: true } }),
          ])
        : [[], null];
      const taken = new Set<string>([...others.map((x) => String(x.wpSlug)), ...readUrls(fsite?.urls).map((u) => u.slug)].filter(Boolean));
      const r = await stepMeta({ cfg, t: c.topic, call: c.call }, { art, keys: data.keys ?? null, h1: String(art.w2?.h1 || data.plan?.h1_plain || a.title), angle: String(data.plan?.angle ?? ""), year: !!data.slugYear, taken, freq: ANGLES_ON && data.angles ? freqOf(String(data.keys?.main || c.topic.key)) : null });
      return { data: { meta: r.meta }, note: r.note, model: LP, extra: a.wpSlug ? {} : { wpSlug: r.meta.slug } };
    }
    case "render":
      return { note: "", model: "" };
    default:
      throw Object.assign(new Error(`Шаг «${step}» не входит в состав статьи.`), { fatal: true });
  }
}

async function finalize(a: FashionArticle, data: ArticleData): Promise<void> {
  if (isQ3(data)) {
    // Состав «q3»: предпросмотр собирается из блоков; вместо SEO-отчёта — сводка состава и метатеги.
    const A = q3ArtOf(a.id, data);
    if (!A) {
      await prisma.fashionArticle.update({ where: { id: a.id }, data: { status: "error", error: "Вёрстка: текст статьи не найден в её данных.", finishedAt: new Date(), workerId: null, leaseUntil: null } });
      await refreshRun(a.runId).catch(() => undefined);
      return;
    }
    const fsite = a.siteId ? await prisma.fashionSite.findUnique({ where: { siteId: a.siteId }, select: { themeToc: true } }).catch(() => null) : null;
    const creditUrl = new Map((data.photos ?? []).map((p) => [Number(p.k), p.creditUrl]));
    const html = q3Preview(A, { cover: data.q3?.cover, themeToc: !!fsite?.themeToc, creditUrlOf: (k) => creditUrl.get(k) });
    await prisma.fashionArticle.update({
      where: { id: a.id },
      data: { scheme: q3SchemeOf(data), status: "done", step: "render", html, seo: json(q3Report(A)), title: String(A.h1 || a.title).slice(0, 300), finishedAt: new Date(), error: null, workerId: null, leaseUntil: null },
    });
  } else {
    const art = data.art as Art;
    const html = articleBody({ niche: a.vertical, art, photos: data.photos ?? [], plan: data.plan as Plan20 });
    const seo = seoReport(art, data.keys ?? null, a.ukKey);
    await prisma.fashionArticle.update({
      where: { id: a.id },
      data: { scheme: "old", status: "done", step: "render", html, seo: json(seo), title: String(art.w2?.h1 ?? a.title).slice(0, 300), finishedAt: new Date(), error: null, workerId: null, leaseUntil: null },
    });
  }
  // Прогон с отметкой «публиковать сразу»: готовая статья сама встаёт в очередь выгрузки (рубрика — по раскладке сайта).
  if (a.runId && a.siteId) {
    const run = await prisma.fashionRun.findUnique({ where: { id: a.runId }, select: { autoPublish: true } });
    if (run?.autoPublish) await prisma.fashionArticle.updateMany({ where: { id: a.id, pubState: null }, data: { pubState: "queued", pubTarget: "publish", pubError: null, pubAttempts: 0, pubRetryAt: null } });
  }
  await syncWritten(a.vertical, a.core, a.teamId).catch(() => undefined);
  await refreshRun(a.runId).catch(() => undefined);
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
    const data = readData(a.data);
    const order = stepsOf(data);
    const step = order.includes(a.step) ? (a.step as StepKey) : "photos";
    if (step === "render") {
      await finalize(a, data);
      return;
    }
    if (a.runId) {
      // Прогон остановлен кнопкой — статья снимается; пауза или потолок расхода — статья ждёт в очереди (её не возьмут, пока прогон не продолжат).
      const gate = await runGate(a.runId);
      if (!gate.go) {
        await prisma.fashionArticle.update({
          where: { id: a.id },
          data: gate.kind === "stop"
            ? { status: "stopped", error: gate.reason, workerId: null, leaseUntil: null, retryAt: null, finishedAt: new Date() }
            : { status: "pending", workerId: null, leaseUntil: null, attempts: 0, retryAt: null },
        });
        await refreshRun(a.runId).catch(() => undefined);
        return;
      }
    }
    const meter = { cost: 0, replay: 0 };
    // Пакетный режим Claude (настройка статьи q3cfg.batch или состав-смесь): вызовы шага на моделях Claude идут пакетами —
    // вдвое дешевле, ответ позже. Учёт пакетов (batch.ts) хранит номера и итоги, пока шаг не закончен.
    const bt: BatchCtx | null = isQ3(data) && q3BatchOf(data.q3cfg) ? { step, n: 0, stop: shouldStop } : null;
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
      await refreshRun(a.runId).catch(() => undefined);
    };
    try {
      const problem = bankProblem(a.vertical, NCFG[a.vertical]?.ins_pract ?? []);
      if (!NCFG[a.vertical] || problem) throw Object.assign(new Error(problem ?? "Для этой тематики конвейер ещё не перенесён."), { fatal: true });
      const cfgRow = await prisma.fashionTopicConfig.findUnique({ where: { teamId_vertical_core: { teamId: a.teamId, vertical: a.vertical, core: a.core } } });
      const topic = data.topic ?? readTopicConfig(cfgRow?.config);
      if (!cfgRow || !topic) throw Object.assign(new Error("У темы нет настройки (украинский ключ не подобран)."), { fatal: true });
      if (isQ3(data) && data.q3cfg?.preset && !Q3_PRESETS[data.q3cfg.preset]) throw Object.assign(new Error(`Состава «${data.q3cfg.preset}» в инструменте нет.`), { fatal: true });
      const ctx: AiCtx = { userId: a.createdById, teamId: a.teamId, refId: a.id, ...(bt ? { batch: bt } : {}) };
      // Справка темы состава «q3» в потолок статьи не входит: у статьи без прогона её расход лежит в шаге «brief».
      const briefPaid = isQ3(data) ? readSteps(a.steps).filter((s) => s.step === "brief").reduce((n, s) => n + (Number(s.cost) || 0), 0) : 0;
      const base = a.costUsd - briefPaid;
      // Свой потолок статьи (q3cfg.capUsd, не выше $10): статьи на моделях Claude стоят больше общего потолка.
      const capOwn = isQ3(data) ? q3CapOf(data.q3cfg) : null;
      const ownCap = capOwn ? Math.min(capOwn, 10) : COST_CAP_USD;
      const cap = ownCap + (step === "brief" ? Q3_BRIEF_ROOM_USD : 0);
      const flexWaitMin = typeof data.flexWaitMin === "number" && data.flexWaitMin >= 0 ? data.flexWaitMin : null;
      const call: CallJson = async (model, system, user, maxTokens, temperature, think, slot) => {
        if (base + meter.cost >= cap) throw new CostCapError(`Потолок расхода на статью $${cap.toFixed(2)}: потрачено $${(base + meter.cost).toFixed(4)}, шаг «${STEP_LABEL[step]}» остановлен.`);
        try {
          // think строкой — уровень рассуждений модели (справка темы, план и текст состава «q3»).
          const r = await callJson(ctx, model, system, user, maxTokens, temperature, slot ?? "text_main", { ...(typeof think === "string" ? { effort: think } : {}), ...(flexWaitMin == null ? {} : { flexWaitMin }) });
          meter.cost += r.cost;
          meter.replay += r.replay ?? 0;
          return r;
        } catch (e) {
          meter.cost += spentOf(e);
          meter.replay += replayOf(e);
          throw e;
        }
      };
      // Пока шаг идёт, аренда статьи продлевается раз в минуту. Без этого статья, которая дольше 15 минут ждала своей очереди на
      // подбор фото (он идёт по одной статье на команду) или ответа дешёвого тарифа, считалась зависшей и возвращалась в очередь,
      // хотя её шаг ещё выполнялся: её могли взять второй раз и оплатить шаги дважды (27.12.2026, вечерний отказ flex).
      const beat = setInterval(() => {
        void prisma.fashionArticle.updateMany({ where: { id: a.id, status: "processing" }, data: { leaseUntil: new Date(Date.now() + LEASE_SECONDS * 1000) } }).catch(() => undefined);
      }, 60_000);
      let out: Awaited<ReturnType<typeof runStep>>;
      try {
        out = await runStep(step, { a, data, topic, call, cfgRowId: cfgRow.id });
      } finally {
        clearInterval(beat);
      }
      // Статью за время шага вернули в очередь (аренда истекла при сбое базы) или остановили: результат шага сохраняем, но дальше
      // её ведёт тот, кто возьмёт её из очереди, — иначе одну статью вели бы двое.
      const mine = await prisma.fashionArticle.findUnique({ where: { id: a.id }, select: { status: true } });
      const next = order[order.indexOf(step) + 1] ?? "render";
      // Разовый расход темы (знания) у статьи прогона уходит на прогон: в шагах статьи остаётся только её собственный расход.
      const topicCost = a.runId ? Math.min(meter.cost, out.topicCost ?? 0) : 0;
      if (a.runId && topicCost > 0) await addRunKnowCost(a.runId, topicCost);
      meter.cost -= topicCost;
      // Шаг с пакетами Claude: в журнале видно, сколько вызовов прошло пакетом и сколько ждали их ответа.
      const note = bt?.sent ? `${out.note} · Claude пакетом (−50 %): вызовов ${bt.sent}, ответа ждали ${bt.waitSec ?? 0} с`.slice(0, 1700) : out.note;
      const log: StepLog = { step, label: STEP_LABEL[step], note, model: out.model, cost: meter.cost, sec: Math.round((Date.now() - started) / 1000) };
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
      // Шаг закончен и записан: ответы его пакетов больше не нужны (строки учёта остаются журналом).
      if (bt) await batchForget(a.id, step, "used").catch(() => undefined);
      await refreshRun(a.runId).catch(() => undefined);
      if (mine && mine.status !== "processing") return;
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      if (isParked(e)) {
        // Воркер останавливается, а шаг ждал ответ пакета Claude: это не сбой. Статья возвращается в очередь без потери попытки;
        // в следующий заход шаг заберёт ответ уже отправленного пакета (batch.ts) и второй раз запрос не оплатит. Расход вызовов
        // этого захода, которые повтор поднимет из учёта, сейчас не записывается — он запишется, когда шаг закончится.
        const own = Math.max(0, meter.cost - meter.replay);
        await prisma.fashionArticle.update({ where: { id: a.id }, data: { status: "pending", workerId: null, leaseUntil: null, retryAt: null, attempts: Math.max(0, a.attempts - 1), ...(own > 0 ? { costUsd: { increment: own } } : {}) } });
        return;
      }
      if (a.runId && e instanceof FashionAiError && e.fatal) {
        // Ключ отказал (нет денег, отклонён, нет правила): прогон встаёт на паузу, статья остаётся в очереди и попытку не теряет.
        await pauseRun(a.runId, `Ключ команды отказал: ${message.slice(0, 400)} Пополните или почините ключ и нажмите «Продолжить».`);
        await prisma.fashionArticle.update({ where: { id: a.id }, data: { status: "pending", error: `${STEP_LABEL[step]}: ${message}`.slice(0, 2000), costUsd: { increment: Math.max(0, meter.cost - meter.replay) }, workerId: null, leaseUntil: null, attempts: 0, retryAt: null } });
        await refreshRun(a.runId).catch(() => undefined);
        return;
      }
      // Шаг не удался по существу: следующая попытка спрашивает модель заново, ответы пакетов этого захода больше не поднимаются.
      if (bt) await batchForget(a.id, step, "used").catch(() => undefined);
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

/**
 * Освобождение фото статьи, которая не дописана (ошибка или остановлена): фото снова свободны для других статей команды, а сама
 * статья возвращается к шагу «фото» (при повторе подберёт фото заново; карточки зрения оплатятся ещё раз, около полцента).
 * До 26.12.2026 фото такой статьи оставались занятыми навсегда (аудит: 2 статьи держали 36 фото). Расход и журнал шагов сохраняются.
 */
export async function releaseArticlePhotos(id: string): Promise<number> {
  const a = await prisma.fashionArticle.findUnique({ where: { id }, select: { status: true, data: true, error: true, wpPostId: true } });
  if (!a || !["error", "stopped"].includes(a.status) || a.wpPostId) return 0;
  const d = readData(a.data);
  const keep: ArticleData = { n: d.n, slugYear: d.slugYear, prepMode: d.prepMode, ...(d.recipe ? { recipe: d.recipe, q3cfg: d.q3cfg } : {}), ...(typeof d.flexWaitMin === "number" ? { flexWaitMin: d.flexWaitMin } : {}) };
  const note = "Фото освобождены: при повторе статья подберёт фото заново.";
  const [gone] = await prisma.$transaction([
    prisma.fashionPhotoUse.deleteMany({ where: { articleId: id } }),
    prisma.fashionArticle.updateMany({ where: { id, status: { in: ["error", "stopped"] } }, data: { step: "photos", data: json(keep), usedBank: Prisma.DbNull, error: `${String(a.error ?? "").replace(` ${note}`, "")} ${note}`.trim().slice(0, 2000) } }),
  ]);
  return gone.count;
}

/** Раз в час: статьи, которые стоят с ошибкой или остановлены дольше суток и всё ещё держат фото, фото отдают. */
export async function releaseStalePhotos(hours = 24): Promise<{ articles: number; photos: number }> {
  const rows = await prisma.$queryRaw<Array<{ id: string }>>`
    SELECT a.id FROM FashionArticle a
    WHERE a.status IN ('error', 'stopped') AND a.wpPostId IS NULL AND a.finishedAt IS NOT NULL AND a.finishedAt < DATE_SUB(NOW(3), INTERVAL ${hours} HOUR)
      AND EXISTS (SELECT 1 FROM FashionPhotoUse u WHERE u.articleId = a.id) LIMIT 200`;
  let photos = 0;
  for (const r of rows) photos += await releaseArticlePhotos(r.id);
  return { articles: rows.length, photos };
}

/** Повтор статьи с ошибкой или остановленной: с того шага, где она встала. Потолок расхода остаётся прежним. */
export async function retryArticle(id: string): Promise<boolean> {
  const n = await prisma.fashionArticle.updateMany({ where: { id, status: { in: ["error", "stopped"] } }, data: { status: "pending", attempts: 0, retryAt: null, error: null, finishedAt: null } });
  if (n.count === 1) {
    // Завершённый прогон снова идёт, пока статья дописывается; остановленный кнопкой прогон остаётся остановленным (его продолжают кнопкой «Продолжить»).
    const a = await prisma.fashionArticle.findUnique({ where: { id }, select: { runId: true } });
    if (a?.runId) {
      await prisma.fashionRun.updateMany({ where: { id: a.runId, status: "done" }, data: { status: "running", finishedAt: null } });
      await refreshRun(a.runId).catch(() => undefined);
    }
  }
  return n.count === 1;
}
