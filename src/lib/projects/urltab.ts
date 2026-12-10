/**
 * «Проекты» → вкладки «URL» и «Возраст» в таблицах CRM команд (те же цели, что у сетки, grid.ts TARGETS). Просьба владельца 10.12.2026:
 * «на одной вкладке все урлы и фильтры… где начинаем проседать, но трафик до этого был хороший, больше 10, — рекомендовать обновить пины».
 *
 * «URL»: строка = страница сайта команды, у которой были визиты за последние 7 дней или предыдущие 7 (Яндекс Метрика, PrjUrlWeek).
 * Одна вкладка на все сайты, разбивка — фильтром в шапке (строка 2). Строка 1 — итоги. Колонки: сайт, URL, тип и ключ статьи
 * (как в учёте URL, urlsheet.ts), дата публикации, возраст, визиты 7 дней / предыдущие 7 / изменение, последний день и тот же день
 * неделей раньше, сколько пинов залито на страницу и когда последний, рекомендация.
 * Рекомендация: «обновить пины» — было ≥ DROP_MIN визитов за предыдущие 7 дней и стало ≤ 70% от них; «растёт» — ≥ DROP_MIN и ≥ 150%.
 * «Возраст»: статьи портала по возрасту (дней от первой заливки пина, нет пинов — от публикации): сколько страниц, доля с трафиком,
 * визитов на страницу — через сколько дней статья начинает собирать трафик.
 * Команды без трафика страниц (нет токена Метрики) пропускаются. Пишем, только если данные изменились.
 * Воркер: urlTabTick раз в 30 минут; вручную — `npx tsx scripts/projects/urltab.ts`.
 */
import { createHash } from "node:crypto";
import { prisma } from "@/lib/db";
import { sheetsFetch, quoteTab, rangePath } from "@/lib/articles/sheets";
import { GRID_TARGETS } from "./grid";
import { urlPath, urlWeeks } from "./stats";
import { collectTeamUrls } from "./urlsheet";

export const URL_TAB = "URL";
export const AGE_TAB = "Возраст";
/** Порог «трафик был хороший» (визитов за предыдущие 7 дней) и доли изменения для рекомендаций. */
const DROP_MIN = 10, DROP_TO = 0.7, GROW_TO = 1.5;
const TZ = process.env.SHEETS_TZ || "Europe/Kyiv";
const HEADER = ["Сайт", "URL", "Тип", "Ключ", "Опубликована", "Возраст, дн", "Визиты 7 дн", "Пред. 7 дн", "Изменение", "Изменение, %", "День", "Тот же день нед. назад", "Пинов залито", "Последний пин", "Рекомендация"];
const WIDTHS = [170, 430, 90, 260, 105, 80, 85, 85, 85, 90, 70, 100, 85, 105, 230];
const AGE_BUCKETS: Array<[string, number, number]> = [["0–7 дней", 0, 7], ["8–14", 8, 14], ["15–21", 15, 21], ["22–30", 22, 30], ["31–45", 31, 45], ["46–60", 46, 60], ["61–90", 61, 90], ["91 и больше", 91, 100000]];

const dom = (s: string | null | undefined) => (s || "").toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/.*$/, "").trim();
const dayOf = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: TZ });
const ddmm = (d: string) => `${d.slice(8, 10)}.${d.slice(5, 7)}`;
const rgb = (r: number, g: number, b: number) => ({ red: r / 255, green: g / 255, blue: b / 255 });

export type Cell = string | number;
type Built = { url: Cell[][]; age: Cell[][]; refresh: number; asOf: string | null };
type Meta = { sheets?: Array<{ properties?: { sheetId?: number; title?: string }; conditionalFormats?: unknown[]; basicFilter?: unknown }> };

/** Строки обеих вкладок для команды; null — у команды нет трафика страниц. */
export async function buildUrlTabs(teamSlug: string): Promise<Built | null> {
  const team = await prisma.team.findUnique({ where: { slug: teamSlug }, select: { id: true } });
  if (!team) return null;
  const weeks = await urlWeeks(teamSlug);
  if (!weeks.size) return null;
  const today = dayOf(new Date());
  const days = (from: string) => Math.max(0, Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000));

  // Статьи портала: домен|путь → тип, ключ, дата публикации.
  const info = new Map<string, { type: string; keyword: string; at: string }>();
  for (const [d, rows] of await collectTeamUrls(teamSlug)) for (const r of rows) info.set(`${d}|${urlPath(r.url)}`, { type: r.type, keyword: r.keyword, at: dayOf(r.at) });

  // Залитые пины по страницам: сколько, первый и последний.
  const pinSites = await prisma.pinSite.findMany({ where: { teamId: team.id }, select: { id: true } });
  const pins = new Map<string, { n: number; first: string; last: string }>();
  for (let i = 0; i < pinSites.length; i += 40) {
    const part = await prisma.pinRunItem.groupBy({ by: ["targetLink"], where: { siteId: { in: pinSites.slice(i, i + 40).map((s) => s.id) }, uploadedAt: { not: null } }, _count: { _all: true }, _min: { uploadedAt: true }, _max: { uploadedAt: true } });
    for (const p of part) {
      if (!p.targetLink || !p._min.uploadedAt || !p._max.uploadedAt) continue;
      const k = `${dom(p.targetLink)}|${urlPath(p.targetLink)}`;
      const first = dayOf(p._min.uploadedAt), last = dayOf(p._max.uploadedAt), cur = pins.get(k);
      pins.set(k, cur ? { n: cur.n + p._count._all, first: first < cur.first ? first : cur.first, last: last > cur.last ? last : cur.last } : { n: p._count._all, first, last });
    }
  }

  let asOf: string | null = null;
  type Row = { cells: Cell[]; rank: number; lost: number; v7: number };
  const rows: Row[] = [];
  let sv = 0, sp = 0, sd = 0, spd = 0, refresh = 0;
  for (const [site, m] of weeks) {
    for (const [path, w] of m) {
      if (!asOf || w.asOf > asOf) asOf = w.asOf;
      if (!w.visits7 && !w.prev7) continue;
      const k = `${site}|${path}`, a = info.get(k), p = pins.get(k);
      const drop = w.prev7 >= DROP_MIN && w.visits7 <= w.prev7 * DROP_TO;
      const grow = !drop && w.visits7 >= DROP_MIN && w.visits7 >= w.prev7 * GROW_TO;
      const stale = p ? days(p.last) : null;
      // Главная, рубрики, страницы списков — не статьи: пины на них не льём, рекомендацию «обновить пины» не даём.
      const service = !a && !p && (path === "/" || /^\/(category|tag|page|author)(\/|$)/.test(path) || /\/page\/\d+$/.test(path));
      const rec = drop ? (service ? "упал · не статья" : `обновить пины${p ? (stale != null && stale >= 14 ? ` · последний ${stale} дн назад` : "") : " · наших пинов нет"}`) : grow ? "растёт" : "";
      if (drop && !service) refresh++;
      sv += w.visits7; sp += w.prev7; sd += w.day1; spd += w.prevDay;
      rows.push({
        cells: [site, `https://${site}${path === "/" ? "/" : `${path}/`}`, a?.type ?? "", a?.keyword ?? "", a?.at ?? "", a ? days(a.at) : "", w.visits7, w.prev7, w.visits7 - w.prev7, w.prev7 ? Math.round(((w.visits7 - w.prev7) / w.prev7) * 1000) / 1000 : "", w.day1, w.prevDay, p?.n ?? 0, p?.last ?? "", rec],
        rank: drop && !service ? 0 : 1, lost: w.prev7 - w.visits7, v7: w.visits7,
      });
    }
  }
  if (!rows.length) return null;
  rows.sort((a, b) => a.rank - b.rank || (a.rank === 0 ? b.lost - a.lost : b.v7 - a.v7));
  const top: Cell[] = [`ИТОГО · ${rows.length} стр. · Метрика до ${asOf ? ddmm(asOf) : "—"}`, "Фильтры — в строке шапки ниже (сайт, тип, рекомендация)", "", "", "", "", sv, sp, sv - sp, sp ? Math.round(((sv - sp) / sp) * 1000) / 1000 : "", sd, spd, "", "", `обновить пины: ${refresh} стр.`];
  const head = [...HEADER]; if (asOf) { head[10] = `День ${ddmm(asOf)}`; }

  // «Возраст»: все статьи портала на сайтах с Метрикой, включая страницы без визитов.
  const byType = new Map<string, Array<{ age: number; v7: number; p7: number }>>();
  for (const [k, a] of info) {
    const [site, path] = [k.slice(0, k.indexOf("|")), k.slice(k.indexOf("|") + 1)];
    const m = weeks.get(site);
    if (!m) continue;
    const w = m.get(path), p = pins.get(k);
    const item = { age: days(p?.first ?? a.at), v7: w?.visits7 ?? 0, p7: w?.prev7 ?? 0 };
    for (const t of ["Все статьи", a.type || "без типа"]) (byType.get(t) ?? byType.set(t, []).get(t)!).push(item);
  }
  const age: Cell[][] = [[`Через сколько дней статья собирает трафик · возраст = дней от первой заливки пина (нет пинов — от публикации) · Метрика до ${asOf ? ddmm(asOf) : "—"}`], ["Тип", "Возраст", "Статей", "С трафиком", "Доля с трафиком", "Визиты 7 дн", "Визитов на статью", "Пред. 7 дн", "Изменение, %"]];
  for (const [t, list] of [...byType].sort((a, b) => (a[0] === "Все статьи" ? -1 : b[0] === "Все статьи" ? 1 : b[1].length - a[1].length))) {
    for (const [label, lo, hi] of AGE_BUCKETS) {
      const part = list.filter((x) => x.age >= lo && x.age <= hi);
      if (!part.length) continue;
      const v = part.reduce((s, x) => s + x.v7, 0), pv = part.reduce((s, x) => s + x.p7, 0), live = part.filter((x) => x.v7 > 0).length;
      age.push([t, label, part.length, live, Math.round((live / part.length) * 1000) / 1000, v, Math.round((v / part.length) * 100) / 100, pv, pv ? Math.round(((v - pv) / pv) * 1000) / 1000 : ""]);
    }
  }
  return { url: [top, head, ...rows.map((r) => r.cells)], age, refresh, asOf };
}

const lastHash = new Map<string, string>();
let running = false;

/**
 * Запись вкладки-списка: строка 1 — итоги, строка 2 — шапка с фильтром, обе закреплены. signPct — колонки «изменение, %» (+0%),
 * sharePct — доли (0%), signCols — красим минус красным и плюс зелёным, recCol — колонка рекомендаций. Используется и в toppins.ts.
 */
export async function writeTab(sheetId: string, title: string, values: Cell[][], opts: { widths: number[]; signPct?: number[]; sharePct?: number[]; signCols?: number[]; recCol?: number | null; frozenCols: number }): Promise<void> {
  const batch = (requests: unknown[]) => (requests.length ? sheetsFetch(`/spreadsheets/${sheetId}:batchUpdate`, { method: "POST", body: { requests } }) : Promise.resolve(null));
  const meta = () => sheetsFetch<Meta>(`/spreadsheets/${sheetId}?fields=sheets(properties(sheetId,title),conditionalFormats,basicFilter)`);
  let m = await meta();
  let sh = (m.sheets ?? []).find((s) => s.properties?.title === title);
  if (!sh) { await batch([{ addSheet: { properties: { title } } }]); m = await meta(); sh = (m.sheets ?? []).find((s) => s.properties?.title === title); }
  const id = sh!.properties!.sheetId!;
  const rows = values.length, cols = opts.widths.length;
  const pre: unknown[] = [];
  if (sh!.basicFilter) pre.push({ clearBasicFilter: { sheetId: id } });
  for (let i = (sh!.conditionalFormats ?? []).length - 1; i >= 0; i--) pre.push({ deleteConditionalFormatRule: { sheetId: id, index: i } });
  pre.push({ updateSheetProperties: { properties: { sheetId: id, gridProperties: { rowCount: rows + 20, columnCount: cols, frozenRowCount: 2, frozenColumnCount: opts.frozenCols } }, fields: "gridProperties(rowCount,columnCount,frozenRowCount,frozenColumnCount)" } });
  await batch(pre);
  await sheetsFetch(`${rangePath(sheetId, quoteTab(title))}:clear`, { method: "POST", body: {} });
  for (let i = 0; i < rows; i += 4000) {
    await sheetsFetch(`${rangePath(sheetId, `${quoteTab(title)}!A${i + 1}`)}?valueInputOption=RAW`, { method: "PUT", body: { values: values.slice(i, i + 4000) } });
  }
  const cell = (r0: number, r1: number, c0: number, c1: number) => ({ sheetId: id, startRowIndex: r0, endRowIndex: r1, startColumnIndex: c0, endColumnIndex: c1 });
  const req: unknown[] = [];
  req.push({ repeatCell: { range: cell(0, rows + 20, 0, cols), cell: { userEnteredFormat: { verticalAlignment: "MIDDLE" } }, fields: "userEnteredFormat" } });
  req.push({ repeatCell: { range: cell(0, 1, 0, cols), cell: { userEnteredFormat: { backgroundColor: rgb(207, 216, 220), textFormat: { bold: true }, verticalAlignment: "MIDDLE" } }, fields: "userEnteredFormat" } });
  req.push({ repeatCell: { range: cell(1, 2, 0, cols), cell: { userEnteredFormat: { backgroundColor: rgb(38, 50, 56), textFormat: { bold: true, foregroundColor: rgb(255, 255, 255) }, horizontalAlignment: "CENTER", verticalAlignment: "MIDDLE", wrapStrategy: "WRAP" } }, fields: "userEnteredFormat" } });
  req.push({ updateDimensionProperties: { range: { sheetId: id, dimension: "ROWS", startIndex: 0, endIndex: 2 }, properties: { pixelSize: 38 }, fields: "pixelSize" } });
  opts.widths.forEach((px, i) => req.push({ updateDimensionProperties: { range: { sheetId: id, dimension: "COLUMNS", startIndex: i, endIndex: i + 1 }, properties: { pixelSize: px }, fields: "pixelSize" } }));
  for (const c of opts.signPct ?? []) req.push({ repeatCell: { range: cell(0, rows, c, c + 1), cell: { userEnteredFormat: { numberFormat: { type: "PERCENT", pattern: "+0%;-0%;0%" } } }, fields: "userEnteredFormat.numberFormat" } });
  for (const c of opts.sharePct ?? []) req.push({ repeatCell: { range: cell(0, rows, c, c + 1), cell: { userEnteredFormat: { numberFormat: { type: "PERCENT", pattern: "0%" } } }, fields: "userEnteredFormat.numberFormat" } });
  req.push({ setBasicFilter: { filter: { range: cell(1, rows, 0, cols) } } });
  const rule = (range: unknown, condition: unknown, bg: ReturnType<typeof rgb>) => ({ addConditionalFormatRule: { index: 0, rule: { ranges: [range], booleanRule: { condition, format: { backgroundColor: bg } } } } });
  const red = rgb(255, 205, 210), green = rgb(200, 230, 201);
  for (const c of opts.signCols ?? []) {
    req.push(rule(cell(0, rows, c, c + 1), { type: "NUMBER_LESS", values: [{ userEnteredValue: "0" }] }, red));
    req.push(rule(cell(0, rows, c, c + 1), { type: "NUMBER_GREATER", values: [{ userEnteredValue: "0" }] }, green));
  }
  if (opts.recCol != null) {
    req.push(rule(cell(2, rows, opts.recCol, opts.recCol + 1), { type: "TEXT_CONTAINS", values: [{ userEnteredValue: "обновить" }] }, rgb(255, 224, 178)));
    req.push(rule(cell(2, rows, opts.recCol, opts.recCol + 1), { type: "TEXT_CONTAINS", values: [{ userEnteredValue: "растёт" }] }, green));
  }
  await batch(req);
}

export async function urlTabTick(force = false): Promise<{ written: string[]; errors: string[] }> {
  if (running) return { written: [], errors: [] };
  running = true;
  const written: string[] = [], errors: string[] = [];
  try {
    for (const t of GRID_TARGETS) {
      try {
        const b = await buildUrlTabs(t.team);
        if (!b) continue;
        const key = `${t.sheet}|${t.team}`;
        const hash = createHash("sha1").update(JSON.stringify([b.url, b.age])).digest("hex");
        if (!force && lastHash.get(key) === hash) continue;
        const suf = t.suffix ?? "";
        await writeTab(t.sheet, URL_TAB + suf, b.url, { widths: WIDTHS, signPct: [9], signCols: [8, 9], recCol: 14, frozenCols: 2 });
        await writeTab(t.sheet, AGE_TAB + suf, b.age, { widths: [150, 120, 80, 100, 120, 100, 130, 100, 110], sharePct: [4], signPct: [8], signCols: [8], frozenCols: 2 });
        lastHash.set(key, hash);
        written.push(`${t.team}${suf}: ${b.url.length - 2} стр., обновить пины ${b.refresh}`);
      } catch (e) {
        errors.push(`${t.team}: ${e instanceof Error ? e.message.slice(0, 200) : String(e)}`);
      }
    }
  } finally {
    running = false;
  }
  return { written, errors };
}
