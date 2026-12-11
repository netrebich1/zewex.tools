/**
 * «Аналитика Pinterest → Результат» (/pinterest/analytics/result, просьба владельца 11.12.2026): какие шаблоны пинов на самом деле
 * работают лучше — с поправкой на то, сколько пинов сделано, на каком сайте, в какой нише, на какой топик и как давно.
 *
 * Почему не «доля в топ-50»: на слабых аккаунтах в топ-50 попадают пины с 0–5 переходами, а шаблон, которым сделали 1000 пинов,
 * всегда наберёт больше мест, чем шаблон с 50 пинами. Поэтому:
 *   • «рабочий пин» — наш пин (дата совпала, заливка отмечена) с ≥ RES_MIN_CLICKS переходов на сайт за 30 или 90 дней;
 *   • сравниваем только пины, залитые 7–90 дней назад от дня сбора (моложе — не успели, старше — заливка в базе не отмечалась);
 *   • для каждого шаблона считаем, сколько рабочих пинов он ДОЛЖЕН был дать, если бы работал как средний пин того же типа на тех же
 *     сайтах, в тех же нишах и топиках, того же возраста («ожидалось»), и делим факт на ожидание — «индекс»: 1 — как все, 2 — вдвое лучше;
 *   • на малых числах индекс скачет, поэтому вердикт ставится по границам 90%-интервала Пуассона (5 из 5 — «похоже сильный», пока не доказано).
 * Шаблоны ИИ сведены в семейства (big-type-minimal-1…5 → big-type-minimal), варианты — внутри.
 * Считает refreshTplData (lib/projects/tplmade.ts) раз в 3 часа, готовый результат лежит в PrjTplResult (scope: all или id команды).
 */
import { prisma } from "@/lib/db";

const DAY = 86_400_000;
export const RES_MIN_CLICKS = 10, RES_STRONG_CLICKS = 50, RES_FROM_DAYS = 7, RES_SPLIT_DAYS = 30, RES_TO_DAYS = 90;
const TYPE: Record<string, string> = { OPENAI: "ИИ", CANVAS: "Canvas", PHOTO: "Фото", PINORA: "PinOra" };
const EVERGREEN = /^(Подборки|Старые статьи|Блог|Мешап|Детские|Мужские)/;

export type Verdict = "strong" | "maybe" | "avg" | "maybeweak" | "weak" | "few" | "alone";
export const VERDICT_TEXT: Record<Verdict, string> = { strong: "Сильный, доказано", maybe: "Похоже сильный, мало данных", avg: "Средний", maybeweak: "Похоже слабый", weak: "Слабый, доказано", few: "Мало данных", alone: "Не с чем сравнить" };
export type ResPin = { image: string; title: string; pinId: string; site: string; clicks: number; link: string; style: string; group: string };
export type ResStat = { live: number; hits: number; strong: number; exp: number; lift: number | null; lo: number | null; hi: number | null; clicks: number; expClicks: number; verdict: Verdict };
export type ResRow = ResStat & {
  key: string; engine: string; type: string; family: string; variants: Array<ResStat & { style: string }>;
  sites: number; sitesHit: number; seasonal: string; bestShare: number; where: string;
  groups: Array<ResStat & { group: string }>; pins: ResPin[];
};
export type TplResult = {
  at: string; days: string; sites: number; live: number; hits: number; strong: number; clicks: number;
  types: Array<ResStat & { engine: string; type: string; sites: number }>;
  rows: ResRow[];
  groups: Array<[string, number, number]>;
};

type Cell = { teamId: string; site: string; topic: string; niche: string; bucket: string; engine: string; style: string; live: number; hits: number; strong: number; clicks: number; pins: ResPin[] };
export type ResAcc = { cells: Cell[]; days: string[] };
export const newResAcc = (): ResAcc => ({ cells: [], days: [] });

/** Группа ниши статьи для вкладок «Результата». */
export const groupOf = (niche: string, topic: string): string =>
  /^mens-/.test(niche) || topic === "Мужские" ? "Мужские" : /^kids-/.test(niche) || topic === "Детские" ? "Детские" : /hair/.test(niche) ? "Hair" : /outfit/.test(niche) ? "Outfits" : /nail/.test(niche) ? "Nails"
    : /interior|decor|home|garden/.test(niche) ? "Декор" : /cook|food|recipe/.test(niche) ? "Кулинария" : niche === "blog" || topic === "Блог" ? "Блог" : topic === "Старые статьи" ? "Старые статьи" : niche || "Без ниши";
export const familyOf = (engine: string, style: string): string => (engine === "PHOTO" ? "Фото" : engine === "OPENAI" ? style.replace(/-\d+$/, "") : style);

/** Один сайт: сколько пинов залито 7–90 дней назад по (топик, ниша, возраст, тип, шаблон) и какие из них рабочие. */
export async function collectResultSite(acc: ResAcc, s: { pinSiteId: string; site: string; teamId: string }, info: (link: string | null) => { topic: string; niche: string }): Promise<void> {
  const last = await prisma.prjTopPin.groupBy({ by: ["variant"], where: { pinSiteId: s.pinSiteId, metric: "outboundClick", variant: { in: ["30d", "90d"] } }, _max: { day: true } });
  const day30 = last.find((l) => l.variant === "30d")?._max.day ?? last[0]?._max.day;
  if (!day30) return;
  acc.days.push(day30);
  const ref = Date.parse(`${day30}T12:00:00Z`);
  const cells = new Map<string, Cell>();
  const cell = (link: string | null, bucket: string, engine: string, style: string) => {
    const i = info(link), st = engine === "PHOTO" ? "" : style, k = `${i.topic}|${i.niche}|${bucket}|${engine}|${st}`;
    return cells.get(k) ?? cells.set(k, { teamId: s.teamId, site: s.site, topic: i.topic, niche: i.niche, bucket, engine, style: st, live: 0, hits: 0, strong: 0, clicks: 0, pins: [] }).get(k)!;
  };
  const ranges: Array<[string, Date, Date]> = [["n", new Date(ref - RES_SPLIT_DAYS * DAY), new Date(ref - RES_FROM_DAYS * DAY)], ["o", new Date(ref - RES_TO_DAYS * DAY), new Date(ref - RES_SPLIT_DAYS * DAY)]];
  for (const [bucket, gte, lt] of ranges) {
    const made = await prisma.pinRunItem.groupBy({
      by: ["engine", "styleId", "pinType", "targetLink"],
      where: { siteId: s.pinSiteId, uploadedAt: { not: null }, OR: [{ scheduledAt: { gte, lt } }, { scheduledAt: null, uploadedAt: { gte, lt } }] },
      _count: { _all: true },
    });
    for (const p of made) cell(p.targetLink, bucket, p.engine, (p.styleId || p.pinType || "").slice(0, 120)).live += p._count._all;
  }
  const dayOf = new Map(last.map((l) => [l.variant, l._max.day]));
  const top = await prisma.prjTopPin.findMany({
    where: { pinSiteId: s.pinSiteId, metric: "outboundClick", ourCheck: "exact", ourUp: true, OR: last.map((l) => ({ variant: l.variant, day: l._max.day ?? "" })) },
    select: { variant: true, day: true, pinId: true, title: true, image: true, value: true, ourEngine: true, ourStyle: true, ourLink: true, ourAt: true },
  });
  const pins = new Map<string, (typeof top)[number]>();
  for (const t of top) { if (dayOf.get(t.variant) !== t.day) continue; const was = pins.get(t.pinId); if (!was || t.value > was.value) pins.set(t.pinId, t); }
  for (const t of pins.values()) {
    if (!t.ourAt || !t.ourEngine) continue;
    const age = (ref - t.ourAt.getTime()) / DAY;
    if (age < RES_FROM_DAYS || age >= RES_TO_DAYS) continue;
    const c = cell(t.ourLink, age < RES_SPLIT_DAYS ? "n" : "o", t.ourEngine, t.ourStyle || "");
    c.clicks += t.value;
    if (t.value < RES_MIN_CLICKS) continue;
    c.hits++;
    if (t.value >= RES_STRONG_CLICKS) c.strong++;
    c.pins.push({ image: t.image, title: t.title, pinId: t.pinId, site: s.site, clicks: t.value, link: t.ourLink || "", style: c.style, group: groupOf(c.niche, c.topic) });
  }
  for (const c of cells.values()) { if (c.live < c.hits) c.live = c.hits; c.pins = c.pins.sort((a, b) => b.clicks - a.clicks).slice(0, 4); acc.cells.push(c); }
}

// 90%-интервал Пуассона (приближение Уилсона — Хилферти).
const Z = 1.645;
const pLow = (o: number) => (o <= 0 ? 0 : o * Math.pow(1 - 1 / (9 * o) - Z / (3 * Math.sqrt(o)), 3));
const pHigh = (o: number) => (o + 1) * Math.pow(1 - 1 / (9 * (o + 1)) + Z / (3 * Math.sqrt(o + 1)), 3);
const r2 = (n: number) => Math.round(n * 100) / 100;

type Sum = { live: number; hits: number; strong: number; exp: number; clicks: number; expClicks: number; cmp: number };
const zero = (): Sum => ({ live: 0, hits: 0, strong: 0, exp: 0, clicks: 0, expClicks: 0, cmp: 0 });
function stat(s: Sum): ResStat {
  const lift = s.exp > 0.05 ? s.hits / s.exp : null, lo = s.exp > 0.05 ? pLow(s.hits) / s.exp : null, hi = s.exp > 0.05 ? pHigh(s.hits) / s.exp : null;
  let verdict: Verdict = "few";
  if (s.live >= 20 && s.cmp / Math.max(1, s.live) < 0.3) verdict = "alone";
  else if (lift == null) verdict = "few";
  else if (s.hits >= 4 && lo! >= 1.1) verdict = "strong";
  else if (s.hits >= 2 && lift >= 1.5) verdict = "maybe";
  else if (s.exp >= 3 && hi! <= 0.75) verdict = "weak";
  else if (s.exp >= 2 && lift <= 0.5) verdict = "maybeweak";
  else if (s.exp >= 3) verdict = "avg";
  return { live: s.live, hits: s.hits, strong: s.strong, exp: r2(s.exp), lift: lift == null ? null : r2(lift), lo: lo == null ? null : r2(lo), hi: hi == null ? null : r2(hi), clicks: s.clicks, expClicks: Math.round(s.expClicks), verdict };
}

/** Сводит ячейки сайтов в результат. Ожидание — по пинам того же типа на том же сайте, топике, нише и возрасте. */
export function buildResult(cells: Cell[], days: string[]): TplResult {
  const strata = (withEngine: boolean) => {
    const m = new Map<string, { live: number; hits: number; clicks: number }>();
    for (const c of cells) { const k = `${c.site}|${c.topic}|${c.niche}|${c.bucket}${withEngine ? `|${c.engine}` : ""}`; const s = m.get(k) ?? m.set(k, { live: 0, hits: 0, clicks: 0 }).get(k)!; s.live += c.live; s.hits += c.hits; s.clicks += c.clicks; }
    return m;
  };
  const sIn = strata(true), sAll = strata(false);
  const add = (t: Sum, c: Cell, s: { live: number; hits: number; clicks: number }, own: number) => {
    t.live += c.live; t.hits += c.hits; t.strong += c.strong; t.clicks += c.clicks;
    if (s.live > 0) { t.exp += (c.live * s.hits) / s.live; t.expClicks += (c.live * s.clicks) / s.live; }
    if (s.live > own) t.cmp += c.live;
  };

  // Типы пинов: против всех наших пинов в той же ячейке (сайт, топик, ниша, возраст).
  const types = new Map<string, { sum: Sum; sites: Set<string>; own: Map<string, number> }>();
  for (const c of cells) { const t = types.get(c.engine) ?? types.set(c.engine, { sum: zero(), sites: new Set(), own: new Map() }).get(c.engine)!; const k = `${c.site}|${c.topic}|${c.niche}|${c.bucket}`; t.own.set(k, (t.own.get(k) ?? 0) + c.live); t.sites.add(c.site); }
  for (const c of cells) { const t = types.get(c.engine)!, k = `${c.site}|${c.topic}|${c.niche}|${c.bucket}`; add(t.sum, c, sAll.get(k)!, t.own.get(k)!); }

  // Семейства шаблонов: против пинов того же типа в той же ячейке.
  type Fam = { engine: string; family: string; sum: Sum; byGroup: Map<string, Sum>; byStyle: Map<string, Sum>; sites: Set<string>; sitesHit: Set<string>; topics: Map<string, number>; pins: ResPin[]; own: Map<string, number>; ownStyle: Map<string, number> };
  const fams = new Map<string, Fam>();
  const famOf = (c: Cell) => { const family = familyOf(c.engine, c.style), k = `${c.engine}|${family}`; return fams.get(k) ?? fams.set(k, { engine: c.engine, family, sum: zero(), byGroup: new Map(), byStyle: new Map(), sites: new Set(), sitesHit: new Set(), topics: new Map(), pins: [], own: new Map(), ownStyle: new Map() }).get(k)!; };
  const sk = (c: Cell) => `${c.site}|${c.topic}|${c.niche}|${c.bucket}|${c.engine}`;
  for (const c of cells) { const f = famOf(c), k = sk(c); f.own.set(k, (f.own.get(k) ?? 0) + c.live); f.ownStyle.set(`${k}|${c.style}`, (f.ownStyle.get(`${k}|${c.style}`) ?? 0) + c.live); }
  const groupHits = new Map<string, [number, number]>();
  for (const c of cells) {
    const f = famOf(c), k = sk(c), s = sIn.get(k)!, g = groupOf(c.niche, c.topic);
    add(f.sum, c, s, f.own.get(k)!);
    add(f.byGroup.get(g) ?? f.byGroup.set(g, zero()).get(g)!, c, s, f.own.get(k)!);
    add(f.byStyle.get(c.style) ?? f.byStyle.set(c.style, zero()).get(c.style)!, c, s, f.ownStyle.get(`${k}|${c.style}`)!);
    if (c.live) f.sites.add(c.site);
    if (c.hits) f.sitesHit.add(c.site);
    f.topics.set(c.topic, (f.topics.get(c.topic) ?? 0) + c.live);
    f.pins.push(...c.pins);
    const gh = groupHits.get(g) ?? groupHits.set(g, [0, 0]).get(g)!; gh[0] += c.hits; gh[1] += c.live;
  }
  const good = (v: Verdict) => v === "strong" || v === "maybe";
  const rows: ResRow[] = [...fams.values()].filter((f) => f.sum.live > 0).map((f) => {
    const st = stat(f.sum);
    const groups = [...f.byGroup].map(([group, s]) => ({ group, ...stat(s) })).sort((a, b) => b.live - a.live);
    const strongIn = groups.filter((g) => good(g.verdict) && g.group !== "Без ниши").map((g) => g.group), judged = groups.filter((g) => g.exp >= 2);
    const where = strongIn.length >= 2 ? `несколько ниш: ${strongIn.join(", ")}` : strongIn.length === 1 ? (judged.length > 1 ? `только ${strongIn[0]}` : strongIn[0]) : "";
    const topTopic = [...f.topics].sort((a, b) => b[1] - a[1])[0];
    const pins = f.pins.sort((a, b) => b.clicks - a.clicks).slice(0, 8);
    return {
      ...st, key: `${f.engine}|${f.family}`, engine: f.engine, type: TYPE[f.engine] ?? f.engine, family: f.family,
      variants: [...f.byStyle].map(([style, s]) => ({ style, ...stat(s) })).sort((a, b) => b.hits - a.hits || b.live - a.live),
      sites: f.sites.size, sitesHit: f.sitesHit.size,
      seasonal: topTopic && !EVERGREEN.test(topTopic[0]) && topTopic[1] / f.sum.live > 0.6 ? topTopic[0] : "",
      bestShare: f.sum.clicks && pins[0] ? Math.round((pins[0].clicks / f.sum.clicks) * 100) : 0, where, groups, pins,
    };
  }).sort((a, b) => (b.lo ?? -1) - (a.lo ?? -1) || b.hits - a.hits);
  const tot = cells.reduce((a, c) => ({ live: a.live + c.live, hits: a.hits + c.hits, strong: a.strong + c.strong, clicks: a.clicks + c.clicks }), { live: 0, hits: 0, strong: 0, clicks: 0 });
  const ds = [...days].sort();
  return {
    at: new Date().toISOString(), days: ds.length ? (ds[0] === ds[ds.length - 1] ? ds[0] : `${ds[0]} — ${ds[ds.length - 1]}`) : "", sites: new Set(cells.map((c) => c.site)).size, ...tot,
    types: [...types].map(([engine, t]) => ({ engine, type: TYPE[engine] ?? engine, sites: t.sites.size, ...stat(t.sum) })).sort((a, b) => b.live - a.live),
    rows, groups: [...groupHits].map(([g, [h, l]]) => [g, h, l] as [string, number, number]).sort((a, b) => b[1] - a[1]),
  };
}

/** Сохраняет результат по всем сайтам (scope «all») и по каждой команде. */
export async function saveResult(acc: ResAcc): Promise<void> {
  const scopes = new Map<string, Cell[]>([["all", acc.cells]]);
  for (const c of acc.cells) (scopes.get(c.teamId) ?? scopes.set(c.teamId, []).get(c.teamId)!).push(c);
  for (const [scope, cells] of scopes) {
    const json = JSON.stringify(buildResult(cells, acc.days));
    await prisma.prjTplResult.upsert({ where: { scope }, create: { scope, json }, update: { json } });
  }
}

export async function loadResult(scope: string): Promise<TplResult | null> {
  const r = await prisma.prjTplResult.findUnique({ where: { scope } });
  return r ? (JSON.parse(r.json) as TplResult) : null;
}
