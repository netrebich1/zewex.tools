/**
 * Fashion генератор: пересчёт банка тем (FashionTopic, FashionSummary) из таблиц сервиса «Статьи». Статьи только читаются.
 * В банк идут только фото, прошедшие проверку при написании и опубликованные на сайтах: статья с publishedAt и wpUrl,
 * фото не исключено и имеет адрес в WordPress (в том числе добор мешапа). Сырой банк кандидатов (ArtPhotoCandidate) не читается.
 * «Строгое» фото — стояло хотя бы в одной обычной (не мешап) опубликованной статье женских сценариев, то есть прошло модерацию фото.
 * Запускает воркер: по кнопке «Пересчитать» (FashionState.requestedAt) и раз в сутки (fashionTick из worker/cron.ts);
 * вручную — scripts/fashion/rebuild.ts. Фото читаются порциями по статьям, с паузой, чтобы не занимать базу.
 */
import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { isSkipped, splitKeyword } from "@/lib/copy/keys";
import { SCENARIO_NUMBERS, VERTICALS, verticalOf, type Vertical } from "./vertical";

export const PHOTOS_PER_ARTICLE = 20;
export const BIG_WIDTH = 700;
/** teamId строк «все команды вместе». */
export const ALL_TEAMS = "all";
const ARTICLES_PER_QUERY = 1500;
const PAUSE_MS = 40;
const REBUILD_EVERY_MS = 24 * 60 * 60_000;
let running = false;

export type FashionStats = { articles: number; placements: number; photos: number; skippedArticles: Record<string, number>; queries: number };

export async function fashionState() {
  return prisma.fashionState.upsert({ where: { id: "main" }, update: {}, create: { id: "main" } });
}

type Agg = { articles: number; mashups: number; photos: Set<number>; examples: Map<string, number> };
const newAgg = (): Agg => ({ articles: 0, mashups: 0, photos: new Set(), examples: new Map() });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function rebuildFashionBank(): Promise<{ topics: number; ms: number; stats: FashionStats }> {
  const started = Date.now();
  let queries = 1;
  // Опубликованные статьи женских сценариев (обычные и мешап). mashup = есть строка CopyArticle или сценарий мешапа.
  const arts = await prisma.$queryRaw<Array<{ id: string; teamId: string; keyword: string; number: number | null; mashup: bigint | number }>>(Prisma.sql`
    SELECT a.id, a.teamId, a.keyword, r.number, (c.articleId IS NOT NULL OR r.forCopy = 1) AS mashup
    FROM Article a
    JOIN ArtRecipe r ON r.id = a.recipeId
    LEFT JOIN CopyArticle c ON c.articleId = a.id
    WHERE a.publishedAt IS NOT NULL AND a.wpUrl IS NOT NULL AND r.number IN (${Prisma.join(SCENARIO_NUMBERS)})`);

  // Фото получают короткий номер: множества чисел занимают в разы меньше памяти, чем множества отпечатков.
  const shaNo = new Map<string, number>();
  const big: boolean[] = [];
  const strict: boolean[] = [];
  const topics = new Map<string, Agg & { teamId: string; vertical: Vertical; core: string }>();
  const totals = new Map<string, Agg>();
  const skippedArticles: Record<string, number> = {};
  type Target = { mashup: boolean; aggs: Agg[] };
  const targets = new Map<string, Target>();

  for (const a of arts) {
    const mashup = Number(a.mashup) === 1;
    const v = verticalOf(a.number, a.keyword);
    const aggs: Agg[] = [];
    if (v.vertical) {
      const { core } = splitKeyword(a.keyword);
      for (const teamId of [a.teamId, ALL_TEAMS]) {
        const tk = `${teamId}|${v.vertical}`;
        let total = totals.get(tk);
        if (!total) totals.set(tk, (total = newAgg()));
        total.articles++;
        if (mashup) total.mashups++;
        aggs.push(total);
        if (!core) continue;
        const key = `${tk}|${core}`;
        let t = topics.get(key);
        if (!t) topics.set(key, (t = { ...newAgg(), teamId, vertical: v.vertical, core }));
        t.articles++;
        t.examples.set(a.keyword, (t.examples.get(a.keyword) ?? 0) + 1);
        aggs.push(t);
      }
    } else {
      skippedArticles[v.reason] = (skippedArticles[v.reason] ?? 0) + 1;
    }
    // Статьи, снятые по словам (свадьба и т. п.), в банк не идут, но их обычные публикации тоже подтверждают, что фото прошло модерацию.
    if (aggs.length || !mashup) targets.set(a.id, { mashup, aggs });
  }

  let placements = 0;
  const ids = [...targets.keys()];
  for (let i = 0; i < ids.length; i += ARTICLES_PER_QUERY) {
    const part = ids.slice(i, i + ARTICLES_PER_QUERY);
    const rows = await prisma.$queryRaw<Array<{ a: string; s: string; w: number | null }>>(Prisma.sql`
      SELECT articleId a, LEFT(sha256, 16) s, width w FROM ArtPhoto
      WHERE articleId IN (${Prisma.join(part)}) AND excluded = 0 AND wpUrl IS NOT NULL AND wpUrl <> '' AND sha256 IS NOT NULL`);
    queries++;
    for (const p of rows) {
      const t = targets.get(p.a);
      if (!t) continue;
      let n = shaNo.get(p.s);
      if (n === undefined) {
        n = shaNo.size;
        shaNo.set(p.s, n);
        big.push(false);
        strict.push(false);
      }
      if ((p.w ?? 0) >= BIG_WIDTH) big[n] = true;
      if (!t.mashup) strict[n] = true;
      if (t.aggs.length) placements++;
      for (const g of t.aggs) g.photos.add(n);
    }
    await sleep(PAUSE_MS);
  }

  const count = (set: Set<number>) => {
    let s = 0, b = 0;
    for (const n of set) if (strict[n]) { s++; if (big[n]) b++; }
    return { all: set.size, strict: s, big: b };
  };

  // «Уже написано»: готовые статьи генератора по теме — у команды и у всех команд вместе (строки банка пересоздаются, счётчик берётся заново).
  const written = new Map<string, number>();
  for (const g of await prisma.fashionArticle.groupBy({ by: ["teamId", "vertical", "core"], where: { status: "done" }, _count: { _all: true } })) {
    for (const teamId of [g.teamId, ALL_TEAMS]) {
      const k = `${teamId}|${g.vertical}|${g.core}`;
      written.set(k, (written.get(k) ?? 0) + g._count._all);
    }
  }
  const topicRows: Prisma.FashionTopicCreateManyInput[] = [];
  const byTotal = new Map<string, Array<{ strictCount: number; photos: Set<number> }>>();
  const ready = new Map<string, number>();
  for (const t of topics.values()) {
    const c = count(t.photos);
    const capacity = Math.floor(c.strict / PHOTOS_PER_ARTICLE);
    const tk = `${t.teamId}|${t.vertical}`;
    if (capacity > 0) ready.set(tk, (ready.get(tk) ?? 0) + 1);
    let list = byTotal.get(tk);
    if (!list) byTotal.set(tk, (list = []));
    list.push({ strictCount: c.strict, photos: t.photos });
    topicRows.push({
      id: randomUUID(), teamId: t.teamId, vertical: t.vertical, core: t.core,
      examples: [...t.examples.entries()].sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0])).slice(0, 3).map((e) => e[0]),
      skipped: isSkipped(t.core), articles: t.articles, photosAll: c.all, photosStrict: c.strict, photosBig: c.big, capacity,
      written: written.get(`${tk}|${t.core}`) ?? 0,
    });
  }

  const summaryRows: Prisma.FashionSummaryCreateManyInput[] = [];
  const photosInBank = new Set<number>();
  for (const [tk, total] of totals) {
    const [teamId, vertical] = tk.split("|");
    const c = count(total.photos);
    // Без повторов на всю тематику: темы от малых к большим, фото достаётся первой теме, которая его взяла.
    const taken = new Set<number>();
    let capacityTopics = 0;
    for (const t of (byTotal.get(tk) ?? []).sort((x, y) => x.strictCount - y.strictCount)) {
      let free = 0;
      for (const n of t.photos) if (strict[n] && !taken.has(n)) { taken.add(n); free++; }
      capacityTopics += Math.floor(free / PHOTOS_PER_ARTICLE);
    }
    if (teamId === ALL_TEAMS) for (const n of total.photos) photosInBank.add(n);
    summaryRows.push({
      teamId, vertical, topics: byTotal.get(tk)?.length ?? 0, topicsReady: ready.get(tk) ?? 0, articles: total.articles, mashups: total.mashups,
      photosAll: c.all, photosStrict: c.strict, photosBig: c.big, capacity: Math.floor(c.strict / PHOTOS_PER_ARTICLE), capacityTopics,
    });
  }
  for (const v of VERTICALS) if (!totals.has(`${ALL_TEAMS}|${v}`)) summaryRows.push({ teamId: ALL_TEAMS, vertical: v });

  const ops: Prisma.PrismaPromise<unknown>[] = [prisma.fashionTopic.deleteMany({}), prisma.fashionSummary.deleteMany({})];
  for (let i = 0; i < topicRows.length; i += 500) ops.push(prisma.fashionTopic.createMany({ data: topicRows.slice(i, i + 500) }));
  ops.push(prisma.fashionSummary.createMany({ data: summaryRows }));
  await prisma.$transaction(ops);

  const ms = Date.now() - started;
  const stats: FashionStats = { articles: arts.length, placements, photos: photosInBank.size, skippedArticles, queries };
  await fashionState();
  await prisma.fashionState.update({ where: { id: "main" }, data: { builtAt: new Date(), buildMs: ms, error: null, stats: stats as unknown as Prisma.InputJsonValue } });
  return { topics: topicRows.length, ms, stats };
}

/** Тик воркера: пересчёт по кнопке с экрана или если банк старше суток. */
export async function fashionTick(): Promise<{ rebuilt: boolean; topics?: number; ms?: number }> {
  if (running) return { rebuilt: false };
  const st = await fashionState();
  const due = !st.builtAt || (st.requestedAt && st.requestedAt > st.builtAt) || Date.now() - st.builtAt.getTime() > REBUILD_EVERY_MS;
  if (!due) return { rebuilt: false };
  running = true;
  try {
    const r = await rebuildFashionBank();
    return { rebuilt: true, topics: r.topics, ms: r.ms };
  } catch (e) {
    await prisma.fashionState.update({ where: { id: "main" }, data: { error: (e instanceof Error ? e.message : String(e)).slice(0, 2000), builtAt: new Date() } }).catch(() => {});
    throw e;
  } finally {
    running = false;
  }
}
