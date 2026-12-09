/**
 * «Проекты» → учёт всех URL статей команды в её Google-таблице CRM: вкладка на каждый сайт (вкладка = домен),
 * строка = опубликованная статья. Колонки: URL | Ключ | Тип | Ниша | Прогон | Дата публикации | Фото.
 * Тип — как кластеры сетки (grid.ts): Мешап (Article Copy), Блог (BlogPost), Детские / Мужские (по сценарию прогона kids-* / mens-*),
 * иначе по нише сценария — Женские / Декор / Кулинария. Источники: Article и BlogPost команды (COMPLETED + wpUrl).
 * Строки только дописываются; что уже есть, определяется по URL в самой вкладке (ручные строки и правки не трогаются).
 * Вкладки сетки («Женские», «Заливка», «Трафик»…) этот код не трогает. Просьба владельца 09.12.2026 — PinOra, таблица PinOraReport.
 * Воркер: teamUrlSheetTick раз в 5 минут (worker/cron.ts); вручную — `npx tsx scripts/projects/urlsheet.ts`.
 */
import { prisma } from "@/lib/db";
import { sheetsFetch, quoteTab, rangePath } from "@/lib/articles/sheets";

/** slug команды → таблица, куда пишутся вкладки сайтов. */
const TEAM_URL_SHEETS: Record<string, string> = {
  pinora: "1jM5YH8tK4tmTzwagPCYNvH2eaXFa_o2Y1GZpnE73sT8",
};
const HEADER = ["URL", "Ключ", "Тип", "Ниша", "Прогон", "Дата публикации", "Фото"];
const WIDTHS = [520, 320, 110, 130, 260, 140, 60];
const TZ = process.env.SHEETS_TZ || "Europe/Kyiv";
const KIND_LABEL: Record<string, string> = { outfits: "Женские", outfit: "Женские", hair: "Женские", nails: "Женские", interior: "Декор", decor: "Декор", cooking: "Кулинария", food: "Кулинария", recipes: "Кулинария", recipe: "Кулинария" };

const dom = (s: string | null | undefined) => (s || "").toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/.*$/, "").trim();
const normUrl = (u: string) => u.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/[?#].*$/, "").replace(/\/+$/, "");
const isoStamp = (d: Date) => {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(d).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}`;
};
const groupOf = (sub: string | null | undefined) => (sub?.startsWith("kids-") ? "Детские" : sub?.startsWith("mens-") ? "Мужские" : null);

type Row = { url: string; keyword: string; type: string; niche: string; run: string; at: Date; photos: number };
type Meta = { sheets?: Array<{ properties?: { sheetId?: number; title?: string } }> };

/** Все опубликованные статьи и блог-посты команды по доменам, от старых к новым. */
export async function collectTeamUrls(teamSlug: string): Promise<Map<string, Row[]>> {
  const out = new Map<string, Row[]>();
  const team = await prisma.team.findUnique({ where: { slug: teamSlug }, select: { id: true } });
  if (!team) return out;
  const teamId = team.id;
  const [access, artSites, blogSites, recipes] = await Promise.all([
    prisma.siteAccess.findMany({ where: { teamId }, select: { id: true, name: true, baseUrl: true } }),
    prisma.artSite.findMany({ where: { teamId }, select: { id: true, name: true, accessId: true } }),
    prisma.blogSite.findMany({ where: { teamId }, select: { id: true, name: true, accessId: true } }),
    prisma.artRecipe.findMany({ select: { id: true, nicheCode: true, subnicheCode: true } }),
  ]);
  const accDom = new Map(access.map((a) => [a.id, dom(a.baseUrl) || dom(a.name)]));
  const artDom = new Map(artSites.map((s) => [s.id, (s.accessId && accDom.get(s.accessId)) || dom(s.name)]));
  const blogDom = new Map(blogSites.map((s) => [s.id, (s.accessId && accDom.get(s.accessId)) || dom(s.name)]));
  const rec = new Map(recipes.map((r) => [r.id, r]));
  const [arts, posts] = await Promise.all([
    prisma.article.findMany({
      where: { teamId, status: "COMPLETED", wpUrl: { not: null } },
      select: { id: true, siteId: true, runId: true, recipeId: true, keyword: true, wpUrl: true, photoCount: true, publishedAt: true, finishedAt: true, createdAt: true, _count: { select: { photos: true } } },
    }),
    prisma.blogPost.findMany({
      where: { teamId, status: "COMPLETED", wpUrl: { not: null } },
      select: { siteId: true, runId: true, keyword: true, topic: true, wpUrl: true, publishedAt: true, finishedAt: true, createdAt: true, _count: { select: { photos: true } } },
    }),
  ]);
  const ids = arts.map((a) => a.id);
  const copySet = new Set<string>();
  for (let i = 0; i < ids.length; i += 2000) {
    const part = await prisma.copyArticle.findMany({ where: { articleId: { in: ids.slice(i, i + 2000) } }, select: { articleId: true } });
    for (const c of part) copySet.add(c.articleId);
  }
  const artRunIds = [...new Set(arts.map((a) => a.runId).filter((x): x is string => !!x))];
  const blogRunIds = [...new Set(posts.map((p) => p.runId).filter((x): x is string => !!x))];
  const [artRuns, blogRuns, runRecipes] = await Promise.all([
    artRunIds.length ? prisma.artRun.findMany({ where: { id: { in: artRunIds } }, select: { id: true, name: true } }) : [],
    blogRunIds.length ? prisma.blogRun.findMany({ where: { id: { in: blogRunIds } }, select: { id: true, name: true } }) : [],
    // Детский (мужской) прогон целиком — свой тип, даже если часть его статей на общих сценариях (как runGroup в grid.ts).
    artRunIds.length ? prisma.article.findMany({ where: { runId: { in: artRunIds }, recipeId: { not: null } }, select: { runId: true, recipeId: true }, distinct: ["runId", "recipeId"] }) : [],
  ]);
  const runName = new Map([...artRuns, ...blogRuns].map((r) => [r.id, r.name]));
  const runGroup = new Map<string, string>();
  for (const x of runRecipes) { const g = groupOf(x.recipeId ? rec.get(x.recipeId)?.subnicheCode : null); if (g && x.runId && !runGroup.has(x.runId)) runGroup.set(x.runId, g); }

  const push = (d: string | undefined, r: Row) => { if (d) (out.get(d) ?? out.set(d, []).get(d)!).push(r); };
  for (const a of arts) {
    const r = a.recipeId ? rec.get(a.recipeId) : null;
    const isCopy = copySet.has(a.id);
    const type = isCopy ? "Мешап" : (a.runId && runGroup.get(a.runId)) || groupOf(r?.subnicheCode) || (r ? KIND_LABEL[r.nicheCode] ?? r.nicheCode : "");
    push(artDom.get(a.siteId), { url: a.wpUrl!, keyword: a.keyword, type, niche: r?.subnicheCode || r?.nicheCode || "", run: a.runId ? runName.get(a.runId) ?? "" : "", at: a.publishedAt ?? a.finishedAt ?? a.createdAt, photos: a._count.photos || a.photoCount });
  }
  for (const p of posts) push(blogDom.get(p.siteId), { url: p.wpUrl!, keyword: p.topic || p.keyword, type: "Блог", niche: "blog", run: p.runId ? runName.get(p.runId) ?? "" : "", at: p.publishedAt ?? p.finishedAt ?? p.createdAt, photos: p._count.photos });
  for (const list of out.values()) list.sort((a, b) => a.at.getTime() - b.at.getTime());
  return out;
}

let running = false;
/** Сколько опубликованных URL сайта было при последней успешной сверке: пока число то же, вкладку не читаем. */
const lastCount = new Map<string, number>();

export async function teamUrlSheetTick(force = false): Promise<{ written: number; tabs: number; errors: string[] }> {
  if (running) return { written: 0, tabs: 0, errors: [] };
  running = true;
  const errors: string[] = [];
  let written = 0, tabs = 0;
  try {
    for (const [slug, sheetId] of Object.entries(TEAM_URL_SHEETS)) {
      const bySite = await collectTeamUrls(slug);
      const todo = [...bySite].filter(([d, rows]) => force || lastCount.get(`${sheetId}|${d}`) !== rows.length).sort((a, b) => a[0].localeCompare(b[0]));
      if (!todo.length) continue;
      const meta = await sheetsFetch<Meta>(`/spreadsheets/${sheetId}?fields=sheets.properties(sheetId,title)`);
      const titles = (meta?.sheets ?? []).map((s) => s.properties?.title ?? "");
      for (const [domain, rows] of todo) {
        try {
          let tab = titles.find((t) => dom(t) === domain);
          let have = new Set<string>();
          if (!tab) {
            const res = await sheetsFetch<{ replies?: Array<{ addSheet?: { properties?: { sheetId?: number } } }> }>(`/spreadsheets/${sheetId}:batchUpdate`, { method: "POST", body: { requests: [{ addSheet: { properties: { title: domain, gridProperties: { frozenRowCount: 1 } } } }] } });
            const id = res?.replies?.[0]?.addSheet?.properties?.sheetId;
            await sheetsFetch(`${rangePath(sheetId, `${quoteTab(domain)}!A1`)}?valueInputOption=RAW`, { method: "PUT", body: { values: [HEADER] } });
            if (id != null) {
              await sheetsFetch(`/spreadsheets/${sheetId}:batchUpdate`, { method: "POST", body: { requests: [
                { repeatCell: { range: { sheetId: id, startRowIndex: 0, endRowIndex: 1 }, cell: { userEnteredFormat: { textFormat: { bold: true }, backgroundColor: { red: 0.85, green: 0.9, blue: 0.93 } } }, fields: "userEnteredFormat(textFormat,backgroundColor)" } },
                ...WIDTHS.map((px, i) => ({ updateDimensionProperties: { range: { sheetId: id, dimension: "COLUMNS", startIndex: i, endIndex: i + 1 }, properties: { pixelSize: px }, fields: "pixelSize" } })),
              ] } });
            }
            titles.push(domain);
            tab = domain;
            tabs++;
          } else {
            const cur = await sheetsFetch<{ values?: string[][] }>(rangePath(sheetId, `${quoteTab(tab)}!A1:J`));
            const head = (cur.values?.[0] ?? HEADER).map((h) => String(h ?? "").trim().toLowerCase());
            const urlCol = Math.max(0, head.findIndex((h) => h.includes("url")));
            have = new Set((cur.values ?? []).slice(1).map((r) => normUrl(String(r[urlCol] ?? ""))).filter(Boolean));
          }
          const values: (string | number)[][] = [];
          for (const r of rows) {
            const k = normUrl(r.url);
            if (!k || have.has(k)) continue;
            have.add(k);
            values.push([r.url, r.keyword, r.type, r.niche, r.run, isoStamp(r.at), r.photos]);
          }
          for (let i = 0; i < values.length; i += 1000) {
            await sheetsFetch(`${rangePath(sheetId, `${quoteTab(tab)}!A1`)}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`, { method: "POST", body: { values: values.slice(i, i + 1000) } });
          }
          written += values.length;
          lastCount.set(`${sheetId}|${domain}`, rows.length);
        } catch (e) {
          errors.push(`${domain}: ${e instanceof Error ? e.message.slice(0, 200) : String(e)}`);
        }
      }
    }
  } catch (e) {
    errors.push(e instanceof Error ? e.message.slice(0, 200) : String(e));
  } finally {
    running = false;
  }
  return { written, tabs, errors };
}
