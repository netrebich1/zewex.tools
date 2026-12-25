/**
 * PinFin: деньги Pinterest-направления по месяцам — доход рекламных сетей против расхода на ключи API,
 * по командам, сайтам и видам работ (новые статьи по рецептам, мешап, блог, пины).
 *
 * Источники:
 *  - расход: UsageLog (каждый платный вызов с ценой). У статей refId = Article.id, у блога = BlogPost.id, у пинов = PinRun.id —
 *    через них расход относится к сайту и виду работ. Остальные инструменты (новости, домены, перевод…) — строкой на команду.
 *  - доход: PrjRevStat (Ezoic, AdSense, Mediavine) по сайту и дню; команда — владелец сайта.
 * Месяцы — по времени UTC. Закрытые месяцы (старше прошлого) берутся из прошлого снимка, пересчитываются два последних.
 * Снимок лежит в PrjTplResult (scope "pinfin"), пересобирает воркер раз в час.
 * Группы страниц (кластеры — те же, что в сетке и в CRM: ПОДБОРКИ 2027, CHRISTMAS 2026, МЕШАП, БЛОГ, ДЕТСКИЕ…):
 *  - расход кластера точный: статья → кластер по collectGrid (GridTags), сумма её запросов;
 *  - доход кластера расчётный: доход сайта за день × доля визитов страниц кластера в визитах сайта за ту же неделю
 *    (PrjUrlHist, недели с понедельника, строка path="*" — весь сайт). Допущение: RPM у всех страниц сайта одинаковый.
 * Серверы: цена из раздела «Серверы» (Server.costMonth) за каждый месяц, по сайтам пропорционально месту на диске (serverCosts).
 * Чего здесь нет: люди, прокси, домены — они в разделе «Финансы» и к сайтам не привязаны.
 */
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { clusterTitle, collectGrid, type GridTags } from "./grid";
import { urlPath } from "./stats";

export const PINFIN_SCOPE = "pinfin";
const FIRST_MONTH = "2026-09";

/** Расход: месяц, команда (id), сайт (домен или ""), инструмент (slug проекта), вид работ, провайдер, сумма, вызовов, вызовов без цены, штук (статей/прогонов). */
export type FinCost = { m: string; team: string; site: string; tool: string; kind: string; prov: string; usd: number; calls: number; noPrice: number; items: number; cl?: string };
/** Расчётный доход группы страниц: месяц, команда, сайт, ключ кластера ("rest" — страницы вне кластеров, "?" — нет данных о страницах), доход, визиты. */
export type FinCl = { m: string; team: string; site: string; cl: string; usd: number; visits: number; /** часть usd, посчитанная по факту — по отчёту страниц сети */ fact?: number };
/** acc — команда, на чьём аккаунте сети пришли деньги (PrjRevAccount.teamId): сайт WexOra может быть на аккаунте Zewex (Ярослав). */
export type FinRev = { m: string; team: string; site: string; src: string; usd: number; visits: number; acc?: string };
/** Факт по темам статей (только сайты с отчётом страниц — Mediavine): месяц начала недели, команда, сайт, тема, кластер, доход, просмотры, страниц. */
export type FinNiche = { m: string; team: string; site: string; niche: string; cl: string; usd: number; pv: number; pages: number };
export type PinFin = { v?: number; niches?: FinNiche[]; at: string; months: string[]; teams: { id: string; name: string }[]; costs: FinCost[]; revs: FinRev[]; cls?: FinCl[]; clTitles?: Record<string, string>; histFrom?: string };
const TEAM_SLUGS = ["zewex", "pinora", "wexora"];
const CL_FIXED: Record<string, string> = { old: "СТАРЫЕ СТАТЬИ", rest: "Прочие страницы сайта", "?": "Нет данных о страницах", "": "Вне кластеров" };

const dom = (s: string) => s.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/.*$/, "");
const monthOf = (d: Date) => d.toISOString().slice(0, 7);
const nextMonth = (m: string) => { const [y, mo] = m.split("-").map(Number); return mo === 12 ? `${y + 1}-01` : `${y}-${String(mo + 1).padStart(2, "0")}`; };
const r4 = (n: number) => Math.round(n * 10_000) / 10_000;

type UseRow = { teamId: string | null; projectId: string | null; providerId: string; refId: string | null; usd: number | null; calls: bigint | number; noPrice: bigint | number | null };

async function monthCosts(m: string, tags: GridTags): Promise<FinCost[]> {
  const from = new Date(`${m}-01T00:00:00Z`), to = new Date(`${nextMonth(m)}-01T00:00:00Z`);
  const projects = await prisma.project.findMany({ select: { id: true, slug: true } });
  const slugOf = new Map(projects.map((p) => [p.id, p.slug]));
  const linked = projects.filter((p) => ["articles", "blog", "pins", "fashion"].includes(p.slug)).map((p) => p.id);
  const rows = await prisma.$queryRaw<UseRow[]>`
    SELECT teamId, projectId, providerId, ${linked.length ? Prisma.sql`IF(projectId IN (${Prisma.join(linked)}), refId, NULL)` : Prisma.sql`NULL`} AS refId,
           SUM(costUsd) AS usd, COUNT(*) AS calls, SUM(costUsd IS NULL) AS noPrice
    FROM UsageLog WHERE createdAt >= ${from} AND createdAt < ${to}
    GROUP BY 1, 2, 3, 4`;
  const ids = (slug: string) => [...new Set(rows.filter((r) => r.refId && slugOf.get(r.projectId ?? "") === slug).map((r) => r.refId!))];
  const chunked = async <T,>(all: string[], load: (part: string[]) => Promise<T[]>) => { const out: T[] = []; for (let i = 0; i < all.length; i += 5000) out.push(...(await load(all.slice(i, i + 5000)))); return out; };

  // Fashion генератор (статьи под Google): refId = статья (сайт — у её прогона) или настройка темы (разовый расход темы, без сайта).
  const fashArts = await chunked(ids("fashion"), (part) => prisma.fashionArticle.findMany({ where: { id: { in: part } }, select: { id: true, siteId: true } }));
  const fashSiteIds = [...new Set(fashArts.map((a) => a.siteId).filter((x): x is string => !!x))];
  const fashSites = fashSiteIds.length ? await prisma.siteAccess.findMany({ where: { id: { in: fashSiteIds } }, select: { id: true, name: true } }) : [];
  const fashSiteName = new Map(fashSites.map((s) => [s.id, dom(s.name)]));
  const fashOf = new Map(fashArts.map((a) => [a.id, a]));
  const [arts, posts, runs, provs, recipes, artSites, blogSites, pinSites] = await Promise.all([
    chunked(ids("articles"), (part) => prisma.article.findMany({ where: { id: { in: part } }, select: { id: true, siteId: true, recipeId: true } })),
    chunked(ids("blog"), (part) => prisma.blogPost.findMany({ where: { id: { in: part } }, select: { id: true, siteId: true } })),
    chunked(ids("pins"), (part) => prisma.pinRun.findMany({ where: { id: { in: part } }, select: { id: true, siteId: true } })),
    prisma.provider.findMany({ select: { id: true, name: true } }),
    prisma.artRecipe.findMany({ select: { id: true, name: true } }),
    prisma.artSite.findMany({ select: { id: true, name: true } }),
    prisma.blogSite.findMany({ select: { id: true, name: true } }),
    prisma.pinSite.findMany({ select: { id: true, name: true } }),
  ]);
  const mash = new Set((await chunked(arts.map((a) => a.id), (part) => prisma.copyBatchItem.findMany({ where: { articleId: { in: part } }, select: { articleId: true } }))).map((c) => c.articleId));
  const artOf = new Map(arts.map((a) => [a.id, a])), postOf = new Map(posts.map((p) => [p.id, p])), runOf = new Map(runs.map((r) => [r.id, r]));
  const provName = new Map(provs.map((p) => [p.id, p.name])), recipeName = new Map(recipes.map((r) => [r.id, r.name]));
  const siteName = new Map([...artSites, ...blogSites, ...pinSites].map((s) => [s.id, dom(s.name)]));

  // Пины: расход прогона делим между группами страниц поровну на страницу прогона.
  const runParts = new Map<string, [string, number][]>();
  {
    const pages = await chunked(runs.map((r) => r.id), (part) => prisma.pinRunPage.findMany({ where: { runId: { in: part } }, select: { runId: true, url: true, finalUrl: true } }));
    const cnt = new Map<string, Map<string, number>>();
    for (const p of pages) {
      const run = runOf.get(p.runId); const site = run?.siteId ? siteName.get(run.siteId) ?? "" : "";
      const cl = tags.path.get(site)?.get(urlPath(p.finalUrl || p.url)) ?? "rest";
      const m = cnt.get(p.runId) ?? cnt.set(p.runId, new Map()).get(p.runId)!; m.set(cl, (m.get(cl) ?? 0) + 1);
    }
    for (const [id, m] of cnt) { const n = [...m.values()].reduce((a, b) => a + b, 0); runParts.set(id, [...m].map(([cl, v]) => [cl, v / n])); }
  }
  const agg = new Map<string, FinCost & { refs: Set<string> }>();
  for (const r of rows) {
    const tool = slugOf.get(r.projectId ?? "") ?? "прочее";
    let site = "", kind = "", cl = "";
    if (tool === "articles") {
      const a = r.refId ? artOf.get(r.refId) : undefined;
      site = a ? siteName.get(a.siteId) ?? "" : "";
      kind = !a ? "Статьи: без привязки" : mash.has(a.id) ? "Мешап" : `Статьи: ${recipeName.get(a.recipeId ?? "") ?? "без рецепта"}`;
      cl = a ? tags.art.get(a.id) ?? (mash.has(a.id) ? "copy" : "") : "";
    } else if (tool === "blog") {
      const p = r.refId ? postOf.get(r.refId) : undefined;
      site = p ? siteName.get(p.siteId) ?? "" : ""; kind = "Блог"; cl = "blog";
    } else if (tool === "pins") {
      const p = r.refId ? runOf.get(r.refId) : undefined;
      site = p?.siteId ? siteName.get(p.siteId) ?? "" : ""; kind = "Пины";
    } else if (tool === "fashion") {
      const a = r.refId ? fashOf.get(r.refId) : undefined;
      site = a?.siteId ? fashSiteName.get(a.siteId) ?? "" : "";
      kind = a ? "Статьи под Google" : "Статьи под Google: настройка тем";
    } else kind = tool;
    const prov = provName.get(r.providerId) ?? "?";
    const parts: [string, number][] = (tool === "pins" && r.refId && runParts.get(r.refId)) || [[cl, 1]];
    for (const [pcl, frac] of parts) {
      const key = [r.teamId ?? "", site, tool, kind, prov, pcl].join("|");
      const c = agg.get(key) ?? agg.set(key, { m, team: r.teamId ?? "", site, tool, kind, prov, cl: pcl, usd: 0, calls: 0, noPrice: 0, items: 0, refs: new Set() }).get(key)!;
      c.usd += Number(r.usd ?? 0) * frac; c.calls += Math.round(Number(r.calls) * frac); c.noPrice += Math.round(Number(r.noPrice ?? 0) * frac);
      if (r.refId) c.refs.add(r.refId);
    }
  }
  return [...agg.values()].map(({ refs, ...c }) => ({ ...c, usd: r4(c.usd), items: refs.size })).filter((c) => c.usd > 0 || c.noPrice > 0);
}

async function revenues(): Promise<FinRev[]> {
  const rows = await prisma.$queryRaw<Array<{ m: string; teamId: string; site: string; source: string; acc: string | null; usd: number | null; visits: bigint | number | null }>>`
    SELECT LEFT(s.day, 7) AS m, s.teamId, s.site, s.source, a.teamId AS acc, SUM(s.revenue) AS usd, SUM(s.visits) AS visits
    FROM PrjRevStat s LEFT JOIN PrjRevAccount a ON a.id = s.accountId WHERE s.day >= ${`${FIRST_MONTH}-01`} GROUP BY 1, 2, 3, 4, 5`;
  return rows.map((r) => ({ m: r.m, team: r.teamId, site: dom(r.site), src: r.source, acc: r.acc ?? "", usd: r4(Number(r.usd ?? 0)), visits: Number(r.visits ?? 0) })).filter((r) => r.usd > 0);
}

/**
 * Хостинг: цена сервера в месяц (Server.costMonth, $) за каждый месяц PinFin, разложенная по его сайтам пропорционально
 * месту на диске (Server.sites[].gb). Команда — та, что получает доход сайта; нет дохода — команда сервера.
 * Серверы без цены в расход не попадают (их вписывают в разделе «Серверы»).
 */
async function serverCosts(months: string[], revs: FinRev[]): Promise<FinCost[]> {
  const servers = await prisma.server.findMany({ where: { costMonth: { gt: 0 } }, select: { teamId: true, name: true, host: true, costMonth: true, sites: true } });
  const teamOf = new Map(revs.map((r) => [r.site, r.team]));
  const out: FinCost[] = [];
  for (const s of servers) {
    const list = (Array.isArray(s.sites) ? (s.sites as Array<{ domain?: string; gb?: number }>) : []).map((x) => ({ site: dom(x.domain ?? ""), gb: Math.max(0, Number(x.gb) || 0) })).filter((x) => x.site);
    const total = list.reduce((a, x) => a + x.gb, 0);
    const parts = total > 0 ? list.filter((x) => x.gb > 0).map((x) => ({ site: x.site, frac: x.gb / total })) : list.length ? list.map((x) => ({ site: x.site, frac: 1 / list.length })) : [{ site: "", frac: 1 }];
    for (const m of months) for (const p of parts)
      out.push({ m, team: teamOf.get(p.site) ?? s.teamId, site: p.site, tool: "servers", kind: "Серверы", prov: `${s.name} (${s.host})`, cl: "", usd: r4((s.costMonth ?? 0) * p.frac), calls: 0, noPrice: 0, items: 0 });
  }
  return out;
}

const monday = (day: string) => { const d = new Date(`${day}T00:00:00Z`); d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7)); return d.toISOString().slice(0, 10); };

const plus6 = (day: string) => new Date(Date.parse(`${day}T00:00:00Z`) + 6 * 86_400_000).toISOString().slice(0, 10);

/**
 * Расчётный доход групп страниц: дневной доход сайта делится между кластерами по доле визитов их страниц за ту же неделю.
 * Визиты недели: страницы с 10+ визитами — из PrjUrlHist (Метрика с фильтром «без роботов» хвост не отдаёт); весь сайт — сумма
 * визитов Метрики за неделю (PrjStatDay). Разница — «хвост» мелких страниц: его делим между кластерами так же, как сейчас делятся
 * визиты мелких страниц в PrjUrlWeek (там хвост есть), беря только страницы, уже опубликованные к той неделе.
 */
async function clusterRevs(tags: GridTags): Promise<{ cls: FinCl[]; histFrom: string; niches: FinNiche[] }> {
  const [hist, days, stat, cur, pages] = await Promise.all([
    prisma.prjUrlHist.findMany({ where: { NOT: { path: "*" } }, select: { site: true, path: true, week: true, visits: true } }),
    prisma.$queryRaw<Array<{ day: string; teamId: string; site: string; usd: number | null }>>`SELECT day, teamId, site, SUM(revenue) AS usd FROM PrjRevStat WHERE day >= ${`${FIRST_MONTH}-01`} GROUP BY 1, 2, 3`,
    prisma.prjStatDay.findMany({ where: { source: "metrika", day: { gte: `${FIRST_MONTH}-01` }, visits: { not: null } }, select: { site: true, day: true, visits: true } }),
    prisma.prjUrlWeek.findMany({ where: { visits7: { gt: 0 } }, select: { site: true, path: true, visits7: true } }),
    prisma.prjRevPage.findMany({ select: { site: true, teamId: true, path: true, week: true, revenue: true, pageviews: true } }),
  ]);
  // Факт: доход страниц из отчёта сети (Mediavine) — сайт → неделя → кластер → доход. Где он есть, делим доход дня по нему.
  const factW = new Map<string, Map<string, number>>();
  const nAgg = new Map<string, FinNiche & { set: Set<string> }>();
  for (const p of pages) {
    const site = dom(p.site), k = `${site}|${p.week}`, path = urlPath(`https://${site}${p.path}`);
    const cl = tags.path.get(site)?.get(path) ?? "rest";
    const niche = tags.niche?.get(site)?.get(path) ?? (cl === "old" ? "старые статьи" : cl === "rest" ? "прочие страницы" : "без темы");
    const nk = [p.week.slice(0, 7), site, niche, cl].join("|");
    const nx = nAgg.get(nk) ?? nAgg.set(nk, { m: p.week.slice(0, 7), team: p.teamId, site, niche, cl, usd: 0, pv: 0, pages: 0, set: new Set() }).get(nk)!;
    nx.usd += p.revenue; nx.pv += p.pageviews; nx.set.add(path);
    if (p.revenue <= 0) continue;
    const m = factW.get(k) ?? factW.set(k, new Map()).get(k)!; m.set(cl, (m.get(cl) ?? 0) + p.revenue);
  }
  type Week = { listed: number; by: Map<string, number>; paths: Set<string>; total: number };
  const weeks = new Map<string, Map<string, Week>>();
  const wk = (site: string, week: string) => { const w = weeks.get(site) ?? weeks.set(site, new Map()).get(site)!; return w.get(week) ?? w.set(week, { listed: 0, by: new Map(), paths: new Set(), total: 0 }).get(week)!; };
  let histFrom = "";
  for (const h of hist) {
    const site = dom(h.site), x = wk(site, h.week);
    if (!histFrom || h.week < histFrom) histFrom = h.week;
    const cl = tags.path.get(site)?.get(h.path) ?? "rest";
    x.listed += h.visits; x.paths.add(h.path); x.by.set(cl, (x.by.get(cl) ?? 0) + h.visits);
  }
  for (const s of stat) { const site = dom(s.site), w = monday(s.day); if (weeks.get(site)?.has(w)) wk(site, w).total += s.visits ?? 0; }
  // хвост: страницы текущей недели (с мелкими) по сайтам
  const curBy = new Map<string, Array<{ path: string; v: number; cl: string; at: string }>>();
  for (const c of cur) { const site = dom(c.site); (curBy.get(site) ?? curBy.set(site, []).get(site)!).push({ path: c.path, v: c.visits7, cl: tags.path.get(site)?.get(c.path) ?? "rest", at: tags.at?.get(site)?.get(c.path) ?? "" }); }
  for (const [site, w] of weeks) {
    const pages = curBy.get(site) ?? [];
    for (const [week, x] of w) {
      const tail = Math.max(x.total, x.listed) - x.listed; if (tail <= 0) continue;
      const end = plus6(week), wgt = new Map<string, number>(); let sumW = 0;
      for (const p of pages) { if (x.paths.has(p.path) || (p.at && p.at > end)) continue; wgt.set(p.cl, (wgt.get(p.cl) ?? 0) + p.v); sumW += p.v; }
      if (sumW <= 0) { x.by.set("rest", (x.by.get("rest") ?? 0) + tail); continue; }
      for (const [cl, v] of wgt) x.by.set(cl, (x.by.get(cl) ?? 0) + (tail * v) / sumW);
    }
  }
  const agg = new Map<string, FinCl>();
  const put = (m: string, team: string, site: string, cl: string, usd: number, visits: number, fact = false) => {
    const k = [m, team, site, cl].join("|");
    const c = agg.get(k) ?? agg.set(k, { m, team, site, cl, usd: 0, visits: 0, fact: 0 }).get(k)!;
    c.usd += usd; c.visits += visits; if (fact) c.fact = (c.fact ?? 0) + usd;
  };
  const teamOf = new Map<string, string>();
  for (const d of days) {
    const site = dom(d.site), usd = Number(d.usd ?? 0); teamOf.set(site, d.teamId);
    if (usd <= 0) continue;
    const w = weeks.get(site), m = d.day.slice(0, 7);
    const keys = w ? [...w.keys()].sort() : [];
    const week = monday(d.day);
    const fw = factW.get(`${site}|${week}`), fsum = fw ? [...fw.values()].reduce((a, b) => a + b, 0) : 0;
    if (fw && fsum > 0) { for (const [cl, v] of fw) put(m, d.teamId, site, cl, (usd * v) / fsum, 0, true); continue; }
    // до начала истории страниц долю не выдумываем; после последней недели берём последнюю
    if (!keys.length || week < keys[0]) { put(m, d.teamId, site, "?", usd, 0); continue; }
    const x = w!.get(week) ?? w!.get([...keys].reverse().find((k) => k <= week) ?? keys[0])!;
    const all = [...x.by.values()].reduce((a, b) => a + b, 0);
    if (all <= 0) { put(m, d.teamId, site, "?", usd, 0); continue; }
    for (const [cl, v] of x.by) put(m, d.teamId, site, cl, (usd * v) / all, 0);
  }
  for (const [site, w] of weeks) {
    const team = teamOf.get(site); if (!team) continue;
    for (const [week, x] of w) for (const [cl, v] of x.by) put(week.slice(0, 7), team, site, cl, 0, v);
  }
  return { cls: [...agg.values()].map((c) => ({ ...c, usd: r4(c.usd), visits: Math.round(c.visits), fact: r4(c.fact ?? 0) })).filter((c) => c.usd > 0 || c.visits > 0), histFrom, niches: [...nAgg.values()].map(({ set, ...n }) => ({ ...n, usd: r4(n.usd), pages: set.size })) };
}

export async function loadPinFin(): Promise<PinFin | null> {
  const r = await prisma.prjTplResult.findUnique({ where: { scope: PINFIN_SCOPE } });
  if (!r) return null;
  try { return JSON.parse(r.json) as PinFin; } catch { return null; }
}

/** Пересобрать снимок. full — пересчитать и закрытые месяцы (после правок логики). */
export async function pinfinTick(full = false): Promise<{ months: number; costs: number; revs: number }> {
  const now = monthOf(new Date());
  const months: string[] = []; for (let m = FIRST_MONTH; m <= now; m = nextMonth(m)) months.push(m);
  const prev0 = full ? null : await loadPinFin();
  const prev = prev0?.v === 2 ? prev0 : null; // снимок прежнего формата пересчитываем целиком
  const tags: GridTags = { art: new Map(), path: new Map(), at: new Map(), niche: new Map() };
  for (const slug of TEAM_SLUGS) await collectGrid(slug, undefined, new Map(), tags);
  const fresh = new Set(months.slice(-2));
  const costs: FinCost[] = [];
  for (const m of months) {
    const old = prev?.costs.filter((c) => c.m === m) ?? [];
    costs.push(...(!fresh.has(m) && prev?.months.includes(m) ? old : await monthCosts(m, tags)).filter((c) => c.tool !== "servers"));
  }
  const revs = await revenues();
  costs.push(...(await serverCosts(months, revs)));
  const teams = await prisma.team.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } });
  const { cls, histFrom, niches } = await clusterRevs(tags);
  const clTitles: Record<string, string> = { ...CL_FIXED };
  for (const k of new Set([...cls.map((c) => c.cl), ...costs.map((c) => c.cl ?? "")])) if (!(k in clTitles)) clTitles[k] = k === "copy" ? "МЕШАП" : clusterTitle(k);
  const data: PinFin = { v: 2, niches, at: new Date().toISOString(), months, teams, costs, revs, cls, clTitles, histFrom };
  const json = JSON.stringify(data);
  await prisma.prjTplResult.upsert({ where: { scope: PINFIN_SCOPE }, create: { scope: PINFIN_SCOPE, json }, update: { json } });
  return { months: months.length, costs: costs.length, revs: revs.length };
}
