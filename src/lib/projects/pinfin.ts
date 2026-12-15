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
 * Чего здесь нет: расходы вне ключей API (люди, прокси, серверы, домены) — они в разделе «Финансы» и к сайтам не привязаны.
 */
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";

export const PINFIN_SCOPE = "pinfin";
const FIRST_MONTH = "2026-09";

/** Расход: месяц, команда (id), сайт (домен или ""), инструмент (slug проекта), вид работ, провайдер, сумма, вызовов, вызовов без цены, штук (статей/прогонов). */
export type FinCost = { m: string; team: string; site: string; tool: string; kind: string; prov: string; usd: number; calls: number; noPrice: number; items: number };
export type FinRev = { m: string; team: string; site: string; src: string; usd: number; visits: number };
export type PinFin = { at: string; months: string[]; teams: { id: string; name: string }[]; costs: FinCost[]; revs: FinRev[] };

const dom = (s: string) => s.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/.*$/, "");
const monthOf = (d: Date) => d.toISOString().slice(0, 7);
const nextMonth = (m: string) => { const [y, mo] = m.split("-").map(Number); return mo === 12 ? `${y + 1}-01` : `${y}-${String(mo + 1).padStart(2, "0")}`; };
const r4 = (n: number) => Math.round(n * 10_000) / 10_000;

type UseRow = { teamId: string | null; projectId: string | null; providerId: string; refId: string | null; usd: number | null; calls: bigint | number; noPrice: bigint | number | null };

async function monthCosts(m: string): Promise<FinCost[]> {
  const from = new Date(`${m}-01T00:00:00Z`), to = new Date(`${nextMonth(m)}-01T00:00:00Z`);
  const projects = await prisma.project.findMany({ select: { id: true, slug: true } });
  const slugOf = new Map(projects.map((p) => [p.id, p.slug]));
  const linked = projects.filter((p) => ["articles", "blog", "pins"].includes(p.slug)).map((p) => p.id);
  const rows = await prisma.$queryRaw<UseRow[]>`
    SELECT teamId, projectId, providerId, ${linked.length ? Prisma.sql`IF(projectId IN (${Prisma.join(linked)}), refId, NULL)` : Prisma.sql`NULL`} AS refId,
           SUM(costUsd) AS usd, COUNT(*) AS calls, SUM(costUsd IS NULL) AS noPrice
    FROM UsageLog WHERE createdAt >= ${from} AND createdAt < ${to}
    GROUP BY 1, 2, 3, 4`;
  const ids = (slug: string) => [...new Set(rows.filter((r) => r.refId && slugOf.get(r.projectId ?? "") === slug).map((r) => r.refId!))];
  const chunked = async <T,>(all: string[], load: (part: string[]) => Promise<T[]>) => { const out: T[] = []; for (let i = 0; i < all.length; i += 5000) out.push(...(await load(all.slice(i, i + 5000)))); return out; };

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

  const agg = new Map<string, FinCost & { refs: Set<string> }>();
  for (const r of rows) {
    const tool = slugOf.get(r.projectId ?? "") ?? "прочее";
    let site = "", kind = "";
    if (tool === "articles") {
      const a = r.refId ? artOf.get(r.refId) : undefined;
      site = a ? siteName.get(a.siteId) ?? "" : "";
      kind = !a ? "Статьи: без привязки" : mash.has(a.id) ? "Мешап" : `Статьи: ${recipeName.get(a.recipeId ?? "") ?? "без рецепта"}`;
    } else if (tool === "blog") {
      const p = r.refId ? postOf.get(r.refId) : undefined;
      site = p ? siteName.get(p.siteId) ?? "" : ""; kind = "Блог";
    } else if (tool === "pins") {
      const p = r.refId ? runOf.get(r.refId) : undefined;
      site = p?.siteId ? siteName.get(p.siteId) ?? "" : ""; kind = "Пины";
    } else kind = tool;
    const prov = provName.get(r.providerId) ?? "?";
    const key = [r.teamId ?? "", site, tool, kind, prov].join("|");
    const c = agg.get(key) ?? agg.set(key, { m, team: r.teamId ?? "", site, tool, kind, prov, usd: 0, calls: 0, noPrice: 0, items: 0, refs: new Set() }).get(key)!;
    c.usd += Number(r.usd ?? 0); c.calls += Number(r.calls); c.noPrice += Number(r.noPrice ?? 0);
    if (r.refId) c.refs.add(r.refId);
  }
  return [...agg.values()].map(({ refs, ...c }) => ({ ...c, usd: r4(c.usd), items: refs.size })).filter((c) => c.usd > 0 || c.noPrice > 0);
}

async function revenues(): Promise<FinRev[]> {
  const rows = await prisma.$queryRaw<Array<{ m: string; teamId: string; site: string; source: string; usd: number | null; visits: bigint | number | null }>>`
    SELECT LEFT(day, 7) AS m, teamId, site, source, SUM(revenue) AS usd, SUM(visits) AS visits FROM PrjRevStat WHERE day >= ${`${FIRST_MONTH}-01`} GROUP BY 1, 2, 3, 4`;
  return rows.map((r) => ({ m: r.m, team: r.teamId, site: dom(r.site), src: r.source, usd: r4(Number(r.usd ?? 0)), visits: Number(r.visits ?? 0) })).filter((r) => r.usd > 0);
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
  const prev = full ? null : await loadPinFin();
  const fresh = new Set(months.slice(-2));
  const costs: FinCost[] = [];
  for (const m of months) {
    const old = prev?.costs.filter((c) => c.m === m) ?? [];
    costs.push(...(!fresh.has(m) && prev?.months.includes(m) ? old : await monthCosts(m)));
  }
  const revs = await revenues();
  const teams = await prisma.team.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } });
  const data: PinFin = { at: new Date().toISOString(), months, teams, costs, revs };
  const json = JSON.stringify(data);
  await prisma.prjTplResult.upsert({ where: { scope: PINFIN_SCOPE }, create: { scope: PINFIN_SCOPE, json }, update: { json } });
  return { months: months.length, costs: costs.length, revs: revs.length };
}
