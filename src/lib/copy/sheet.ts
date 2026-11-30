/**
 * Article Copy → Google-таблица публикаций: каждая опубликованная мешап-статья дописывается строкой на вкладку
 * своего сайта (вкладка = домен; создаётся, если нет). Таблица — CopySettings.sheetUrl, доступ «Редактор» выдаётся
 * сервисному аккаунту «Статей» (ArtSettings.sheetsEmail). Колонки: Keyword | Niche | Class | Volume | Publish URL |
 * Data Publish | Photos | Batch | Site. Нужна для работы с пинами. Запускает воркер раз в 5 минут (copySheetTick).
 */
import { prisma } from "@/lib/db";
import { sheetsFetch, quoteTab, rangePath } from "@/lib/articles/sheets";
import { copySettings } from "./build";
import { VOL_LABEL, nicheLabel } from "./keys";

const HEADER = ["Keyword", "Niche", "Class", "Volume", "Publish URL", "Data Publish", "Photos", "Batch", "Site"];
const STAMP_TZ = process.env.SHEETS_TZ || "Europe/Kyiv";
let running = false;

export const spreadsheetIdOf = (url: string) => /\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/.exec(url)?.[1] ?? null;
const domainOf = (s: string) => s.toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/.*$/, "");
const stamp = (d: Date) => d.toLocaleString("ru-RU", { timeZone: STAMP_TZ, dateStyle: "short", timeStyle: "short" });

/** Вкладка сайта; создаётся с заголовком, если её нет. */
async function ensureTab(spreadsheetId: string, title: string): Promise<string> {
  const meta = await sheetsFetch<{ sheets?: Array<{ properties?: { title?: string } }> }>(`/spreadsheets/${spreadsheetId}?fields=sheets.properties.title`);
  const titles = (meta?.sheets ?? []).map((s) => s.properties?.title ?? "");
  const hit = titles.find((t) => domainOf(t) === title);
  if (hit) return hit;
  await sheetsFetch(`/spreadsheets/${spreadsheetId}:batchUpdate`, { method: "POST", body: { requests: [{ addSheet: { properties: { title } } }] } });
  await sheetsFetch(`${rangePath(spreadsheetId, `${quoteTab(title)}!A1`)}?valueInputOption=USER_ENTERED`, { method: "PUT", body: { values: [HEADER] } });
  return title;
}

/** Дописать опубликованные, ещё не выгруженные статьи. */
export async function copySheetTick(limit = 100): Promise<{ written: number; error?: string }> {
  if (running) return { written: 0 };
  const st = await copySettings();
  const spreadsheetId = st.sheetUrl ? spreadsheetIdOf(st.sheetUrl) : null;
  if (!spreadsheetId) return { written: 0 };
  running = true;
  try {
    const rows = await prisma.copyArticle.findMany({ where: { sheetAt: null }, orderBy: { createdAt: "asc" }, take: limit * 2 });
    if (!rows.length) return { written: 0 };
    const arts = await prisma.article.findMany({ where: { id: { in: rows.map((r) => r.articleId) }, status: "COMPLETED", wpUrl: { not: null } }, select: { id: true, wpUrl: true, publishedAt: true } });
    const art = new Map(arts.map((a) => [a.id, a]));
    const ready = rows.filter((r) => art.has(r.articleId)).slice(0, limit);
    if (!ready.length) return { written: 0 };
    const [sites, cores, batches] = await Promise.all([
      prisma.artSite.findMany({ where: { id: { in: [...new Set(ready.map((r) => r.siteId))] } }, select: { id: true, name: true } }),
      prisma.copyCore.findMany({ where: { OR: ready.map((r) => ({ niche: r.niche, core: r.core })) }, select: { niche: true, core: true, volume: true, volClass: true } }),
      prisma.copyBatch.findMany({ where: { id: { in: ready.map((r) => r.batchId).filter((x): x is string => !!x) } }, select: { id: true, name: true } }),
    ]);
    const siteName = new Map(sites.map((s) => [s.id, s.name]));
    const vol = new Map(cores.map((c) => [`${c.niche}|${c.core}`, c]));
    const batchName = new Map(batches.map((b) => [b.id, b.name]));
    let written = 0;
    const bySite = new Map<string, typeof ready>();
    for (const r of ready) { const k = r.siteId; (bySite.get(k) ?? bySite.set(k, []).get(k)!).push(r); }
    for (const [siteId, list] of bySite) {
      const title = domainOf(siteName.get(siteId) ?? siteId);
      const tab = await ensureTab(spreadsheetId, title);
      const values = list.map((r) => {
        const a = art.get(r.articleId)!;
        const c = vol.get(`${r.niche}|${r.core}`);
        return [r.keyword, nicheLabel(r.niche), c?.volClass ? VOL_LABEL[c.volClass] : "", c?.volume != null ? String(c.volume) : "", a.wpUrl ?? "", stamp(a.publishedAt ?? new Date()), String(r.photos), r.batchId ? batchName.get(r.batchId) ?? "" : "автосборка", title];
      });
      await sheetsFetch(`${rangePath(spreadsheetId, `${quoteTab(tab)}!A1`)}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`, { method: "POST", body: { values } });
      await prisma.copyArticle.updateMany({ where: { id: { in: list.map((r) => r.id) } }, data: { sheetAt: new Date() } });
      written += list.length;
    }
    return { written };
  } catch (e) {
    return { written: 0, error: e instanceof Error ? e.message : String(e) };
  } finally {
    running = false;
  }
}

/**
 * Таблицы команд: все опубликованные мешап-статьи сайтов команды дописываются в её таблицу (вкладка = домен) в формате,
 * которым команда ведёт статьи: Keyword | SEO Keyword | Focus Keyword | Сценарий | Режим | Pulish URL | Data Pulish | Geo | Lang | Статус.
 * Что уже есть, определяется по URL в самой вкладке (строки, внесённые руками, не дублируются). WexOra → WexOra Articles.
 */
const TEAM_SHEETS: Record<string, string> = {
  cmuzrhm6t0002wpl4xrznna9r: "1oJDW229m380svuFI8UY8vg7cfUdhNlWw7_GNiLeCCpc",
};
const TEAM_HEADER = ["Keyword", "SEO Keyword", "Focus Keyword", "Сценарий", "Режим", "Pulish URL", "Data Pulish", "Geo", "Lang", "Статус"];
const normUrl = (u: string) => u.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/+$/, "");
const titleCase = (s: string) => s.replace(/\b[a-z]/g, (m) => m.toUpperCase());
const isoStamp = (d: Date) => {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: STAMP_TZ, year: "numeric", month: "2-digit", day: "2-digit", hour: "numeric", minute: "2-digit", hourCycle: "h23" }).formatToParts(d).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}`;
};
let teamRunning = false;

export async function copyTeamSheetTick(perSite = 200): Promise<{ written: number; errors: string[] }> {
  if (teamRunning) return { written: 0, errors: [] };
  teamRunning = true;
  const errors: string[] = [];
  let written = 0;
  try {
    for (const [teamId, spreadsheetId] of Object.entries(TEAM_SHEETS)) {
      const sites = await prisma.artSite.findMany({ where: { teamId }, select: { id: true, name: true } });
      const rows = await prisma.copyArticle.findMany({ where: { siteId: { in: sites.map((s) => s.id) } }, orderBy: { createdAt: "asc" }, select: { siteId: true, articleId: true, keyword: true, core: true } });
      if (!rows.length) continue;
      const arts = await prisma.article.findMany({ where: { id: { in: rows.map((r) => r.articleId) }, status: "COMPLETED", wpUrl: { not: null } }, select: { id: true, wpUrl: true, publishedAt: true } });
      const art = new Map(arts.map((a) => [a.id, a]));
      const meta = await sheetsFetch<{ sheets?: Array<{ properties?: { title?: string } }> }>(`/spreadsheets/${spreadsheetId}?fields=sheets.properties.title`);
      const titles = (meta?.sheets ?? []).map((s) => s.properties?.title ?? "");
      for (const site of sites) {
        const mine = rows.filter((r) => r.siteId === site.id && art.has(r.articleId));
        if (!mine.length) continue;
        const domain = domainOf(site.name);
        try {
          let tab = titles.find((t) => domainOf(t) === domain);
          if (!tab) {
            await sheetsFetch(`/spreadsheets/${spreadsheetId}:batchUpdate`, { method: "POST", body: { requests: [{ addSheet: { properties: { title: domain } } }] } });
            await sheetsFetch(`${rangePath(spreadsheetId, `${quoteTab(domain)}!A1`)}?valueInputOption=RAW`, { method: "PUT", body: { values: [TEAM_HEADER] } });
            titles.push(domain);
            tab = domain;
          }
          const cur = await sheetsFetch<{ values?: string[][] }>(rangePath(spreadsheetId, `${quoteTab(tab)}!A1:Z`));
          const head = (cur.values?.[0] ?? TEAM_HEADER).map((h) => h.trim().toLowerCase());
          const urlCol = Math.max(0, head.findIndex((h) => h.includes("url")));
          const have = new Set((cur.values ?? []).slice(1).map((r) => normUrl(r[urlCol] ?? "")).filter(Boolean));
          const values: string[][] = [];
          for (const r of mine) {
            const a = art.get(r.articleId)!;
            if (have.has(normUrl(a.wpUrl!))) continue;
            have.add(normUrl(a.wpUrl!));
            values.push([r.keyword, r.keyword, titleCase(r.core), "мешап", "copy", a.wpUrl!, isoStamp(a.publishedAt ?? new Date()), "us", "en", "опубликовано"]);
            if (values.length >= perSite) break;
          }
          if (!values.length) continue;
          await sheetsFetch(`${rangePath(spreadsheetId, `${quoteTab(tab)}!A1`)}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`, { method: "POST", body: { values } });
          written += values.length;
        } catch (e) {
          errors.push(`${domain}: ${e instanceof Error ? e.message : String(e)}`);
        }
      }
    }
  } catch (e) {
    errors.push(e instanceof Error ? e.message : String(e));
  } finally {
    teamRunning = false;
  }
  return { written, errors };
}
