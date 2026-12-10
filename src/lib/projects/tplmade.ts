/**
 * Подготовка данных для «Аналитика Pinterest → Шаблоны пинов» с разбивкой по нише сайта, топику и нише статьи (просьба владельца 10.12.2026:
 * «на уровне сайтов — женские, декор…; на уровне топиков — подборки 2027, Christmas, блог…»).
 *
 * refreshTplData: для каждого сайта со сбором топ-пинов
 *   1) PrjTplMade — сколько наших пинов опубликовано по (топик, ниша статьи, тип, шаблон), всего и за 30 дней;
 *   2) PrjTopPin.ourTopic / ourNiche — топик и ниша статьи, на которую ведёт опознанный наш пин.
 * Топик статьи: Блог, Мешап, Детские, Мужские (как «Тип» во вкладке URL, collectTeamUrls), иначе праздник или сезон по слову в ключе
 * (Christmas, Winter…), иначе «Подборки <год из ключа>». Пин ведёт на страницу, которой нет среди статей портала, — «Старые статьи».
 * Ниша сайта — самый частый тип его статей (Женские / Декор / Кулинария / Мужские…); статей портала нет — «Другое».
 * Воркер: вместе с topPinsTabTick, не чаще раза в 3 часа; вручную — `scripts/projects/toppins.ts made`.
 */
import { prisma } from "@/lib/db";
import { urlPath } from "./stats";
import { collectTeamUrls } from "./urlsheet";

const DAY = 86_400_000;
const dom = (s: string | null | undefined) => (s || "").toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/.*$/, "").trim();
const HOLIDAYS: Array<[string, RegExp]> = [
  ["Christmas", /christmas|xmas|new year|advent|grinch/i], ["Halloween", /halloween/i], ["Thanksgiving", /thanksgiving/i], ["Valentine", /valentine/i],
  ["Easter", /\beaster\b/i], ["St Patrick", /patrick/i], ["Mother's Day", /mother'?s day/i], ["4th of July", /4th of july|fourth of july|independence day/i],
  ["Back to School", /back to school/i], ["Winter", /\bwinter\b/i], ["Spring", /\bspring\b/i], ["Summer", /\bsummer\b/i], ["Fall", /\b(fall|autumn)\b/i],
];
export const OLD_TOPIC = "Старые статьи";
const SITE_KINDS = new Set(["Женские", "Декор", "Кулинария", "Мужские", "Детские"]);

export function topicOf(type: string, keyword: string): string {
  if (type === "Блог" || type === "Мешап" || type === "Детские" || type === "Мужские") return type;
  const h = HOLIDAYS.find(([, re]) => re.test(keyword));
  if (h) return h[0];
  const year = Math.max(0, ...(keyword.match(/20\d\d/g) ?? []).map(Number));
  return year ? `Подборки ${year}` : "Подборки";
}

let lastRun = 0;
/** Пересчёт; `force` — не смотреть на «раз в 3 часа». Возвращает число сайтов. */
export async function refreshTplData(force = false): Promise<number> {
  if (!force && Date.now() - lastRun < 3 * 3600_000) return 0;
  lastRun = Date.now();
  const sites = await prisma.prjTopPin.groupBy({ by: ["pinSiteId", "site", "teamId"] });
  const teams = new Map((await prisma.team.findMany({ where: { id: { in: [...new Set(sites.map((s) => s.teamId))] } }, select: { id: true, slug: true } })).map((t) => [t.id, t.slug]));
  const index = new Map<string, Map<string, Map<string, { topic: string; niche: string; type: string }>>>();
  const now = new Date(), from = new Date(now.getTime() - 30 * DAY);
  let n = 0;
  for (const s of sites) {
    const slug = teams.get(s.teamId);
    if (!slug) continue;
    let team = index.get(slug);
    if (!team) {
      team = new Map();
      for (const [d, rows] of await collectTeamUrls(slug)) {
        const m = new Map<string, { topic: string; niche: string; type: string }>();
        for (const r of rows) m.set(urlPath(r.url), { topic: topicOf(r.type, r.keyword), niche: r.niche || "", type: r.type });
        team.set(d, m);
      }
      index.set(slug, team);
    }
    const pages = team.get(s.site) ?? new Map<string, { topic: string; niche: string; type: string }>();
    const kinds = new Map<string, number>();
    for (const p of pages.values()) if (SITE_KINDS.has(p.type)) kinds.set(p.type, (kinds.get(p.type) ?? 0) + 1);
    const kind = [...kinds].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "Другое";
    const info = (link: string | null) => (link && dom(link) === s.site ? pages.get(urlPath(link)) : undefined) ?? { topic: OLD_TOPIC, niche: "", type: "" };

    const acc = new Map<string, { topic: string; niche: string; engine: string; style: string; made: number; made30: number }>();
    const add = (link: string | null, engine: string, style: string, cnt: number, recent: boolean) => {
      const i = info(link), k = `${i.topic}|${i.niche}|${engine}|${style}`;
      const a = acc.get(k) ?? acc.set(k, { topic: i.topic, niche: i.niche, engine, style, made: 0, made30: 0 }).get(k)!;
      if (recent) a.made30 += cnt; else a.made += cnt;
    };
    const by = ["engine", "styleId", "pinType", "targetLink"] as const;
    const all = await prisma.pinRunItem.groupBy({ by: [...by], where: { siteId: s.pinSiteId, OR: [{ scheduledAt: { lte: now } }, { uploadedAt: { not: null } }] }, _count: { _all: true } });
    for (const p of all) add(p.targetLink, p.engine, p.engine === "PHOTO" ? "" : (p.styleId || p.pinType || "").slice(0, 120), p._count._all, false);
    const recent = await prisma.pinRunItem.groupBy({ by: [...by], where: { siteId: s.pinSiteId, OR: [{ scheduledAt: { gte: from, lte: now } }, { uploadedAt: { gte: from } }] }, _count: { _all: true } });
    for (const p of recent) add(p.targetLink, p.engine, p.engine === "PHOTO" ? "" : (p.styleId || p.pinType || "").slice(0, 120), p._count._all, true);
    const data = [...acc.values()].map((a) => ({ teamId: s.teamId, pinSiteId: s.pinSiteId, site: s.site, kind, ...a }));
    await prisma.prjTplMade.deleteMany({ where: { pinSiteId: s.pinSiteId } });
    for (let i = 0; i < data.length; i += 1000) await prisma.prjTplMade.createMany({ data: data.slice(i, i + 1000) });

    // Топик и ниша статьи у опознанных топ-пинов.
    const links = await prisma.prjTopPin.findMany({ where: { pinSiteId: s.pinSiteId, ourLink: { not: null } }, select: { ourLink: true }, distinct: ["ourLink"] });
    const groups = new Map<string, { topic: string; niche: string; links: string[] }>();
    for (const l of links) { const i = info(l.ourLink), k = `${i.topic}|${i.niche}`; (groups.get(k) ?? groups.set(k, { topic: i.topic, niche: i.niche, links: [] }).get(k)!).links.push(l.ourLink!); }
    for (const g of groups.values()) for (let i = 0; i < g.links.length; i += 300) await prisma.prjTopPin.updateMany({ where: { pinSiteId: s.pinSiteId, ourLink: { in: g.links.slice(i, i + 300) } }, data: { ourTopic: g.topic, ourNiche: g.niche } });
    n++;
  }
  return n;
}
