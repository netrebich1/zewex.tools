/**
 * Подготовка данных для «Аналитика Pinterest → Шаблоны пинов» с разбивкой по нише сайта, топику и нише статьи (просьба владельца 10.12.2026:
 * «на уровне сайтов — женские, декор…; на уровне топиков — подборки 2027, Christmas, блог…»).
 *
 * refreshTplData: для каждого сайта со сбором топ-пинов
 *   1) PrjTplMade — сколько наших пинов опубликовано по (топик, ниша статьи, тип, шаблон), всего и за 30 дней;
 *   2) PrjTopPin.ourTopic / ourNiche — топик и ниша статьи, на которую ведёт опознанный наш пин.
 * Топик статьи: Блог, Мешап, Детские, Мужские (как «Тип» во вкладке URL, collectTeamUrls), иначе праздник или сезон по слову в ключе
 * (Christmas, Winter…), иначе «Подборки <год из ключа>». Пин ведёт на страницу, которой нет среди статей портала, — «Старые статьи».
 * Ниша сайта — по нишам его статей во всех командах (Женские / Декор / Кулинария / Мужские; детские статьи нишу не определяют);
 * статей портала нет — по нишам страниц в прогонах пинов; иначе «Другое». Страница не из портала с праздником в адресе — топик праздника.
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
/** Ниша сайта по нише статьи (код сценария): детские статьи нишу сайта не определяют — они пишутся на женских сайтах. */
export const kindOfNiche = (n: string): string | null =>
  /^mens-/.test(n) ? "Мужские" : /^kids-/.test(n) ? null : /hair|nail|outfit|beauty|makeup|wedding|tattoo/.test(n) ? "Женские" : /interior|decor|home|garden/.test(n) ? "Декор" : /cook|food|recipe/.test(n) ? "Кулинария" : null;

export function topicOf(type: string, keyword: string): string {
  if (type === "Блог" || type === "Мешап" || type === "Детские" || type === "Мужские") return type;
  const h = HOLIDAYS.find(([, re]) => re.test(keyword));
  if (h) return h[0];
  const year = Math.max(0, ...(keyword.match(/20\d\d/g) ?? []).map(Number));
  return year ? `Подборки ${year}` : "Подборки";
}

/** Топик страницы, которой нет среди статей портала: праздник или сезон по адресу, иначе «Старые статьи». */
export const pathTopic = (path: string): string => HOLIDAYS.find(([, re]) => re.test(path.replace(/-/g, " ")))?.[0] ?? OLD_TOPIC;

let lastRun = 0;
/** Пересчёт; `force` — не смотреть на «раз в 3 часа». Возвращает число сайтов. */
export async function refreshTplData(force = false): Promise<number> {
  if (!force && Date.now() - lastRun < 3 * 3600_000) return 0;
  lastRun = Date.now();
  const sites = await prisma.prjTopPin.groupBy({ by: ["pinSiteId", "site", "teamId"] });
  // Статьи всех команд по доменам: сайт пинов и статьи на нём бывают у разных команд (статьи PinOra на сайтах Zewex).
  const index = new Map<string, Map<string, { topic: string; niche: string; type: string }>>();
  for (const t of await prisma.team.findMany({ select: { slug: true } })) {
    for (const [d, rows] of await collectTeamUrls(t.slug)) {
      const m = index.get(d) ?? index.set(d, new Map()).get(d)!;
      for (const r of rows) m.set(urlPath(r.url), { topic: topicOf(r.type, r.keyword), niche: r.niche || "", type: r.type });
    }
  }
  const now = new Date(), from = new Date(now.getTime() - 30 * DAY);
  let n = 0;
  for (const s of sites) {
    const pages = index.get(s.site) ?? new Map<string, { topic: string; niche: string; type: string }>();
    const kinds = new Map<string, number>();
    let mens = 0;
    for (const p of pages.values()) { const k = kindOfNiche(p.niche); if (k === "Мужские") mens++; else if (k) kinds.set(k, (kinds.get(k) ?? 0) + 1); }
    if (!kinds.size) {
      // Статей портала нет — по нишам страниц в прогонах пинов (как вкладки сетки CRM).
      for (const p of await prisma.pinRunPage.groupBy({ by: ["niche"], where: { run: { siteId: s.pinSiteId } }, _count: { _all: true } })) { const k = kindOfNiche(p.niche); if (k === "Мужские") mens += p._count._all; else if (k) kinds.set(k, (kinds.get(k) ?? 0) + p._count._all); }
    }
    // Мужские статьи пишутся и на женских сайтах: «Мужские» — только когда мужских статей больше, чем всех остальных вместе.
    if (mens > [...kinds.values()].reduce((a, b) => a + b, 0)) kinds.set("Мужские", mens * 1000);
    const kind = [...kinds].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "Другое";
    // Страница не из портала: праздник или сезон узнаём по адресу, иначе «Старые статьи».
    const info = (link: string | null) => {
      const hit = link && dom(link) === s.site ? pages.get(urlPath(link)) : undefined;
      if (hit) return hit;
      const h = link ? HOLIDAYS.find(([, re]) => re.test(urlPath(link).replace(/-/g, " "))) : undefined;
      return { topic: h ? h[0] : OLD_TOPIC, niche: "", type: "" };
    };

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
