/**
 * «Проекты» → вкладки-списки страниц в таблицах CRM команд (те же цели, что у сетки, grid.ts GRID_TARGETS). Просьбы владельца 10.12.2026:
 * «на одной вкладке все урлы и фильтры… где проседаем, но трафик был хороший, — рекомендовать обновить пины»; «не тянуть все урлы —
 * хотя бы 40 трафика за 7 дней»; «отдельно те, которые выросли, отдельно те, которые упали»; «в просадку не брать праздники и сезоны»;
 * «видеть все статьи за 60–90 дней и все 90+».
 *
 * Вкладки (строка 1 — итоги, строка 2 — шапка с фильтром):
 *   «URL»              — страницы, у которых ≥ MIN_VISITS (35) визитов за последние 7 дней или за предыдущие 7 (Яндекс Метрика, PrjUrlWeek);
 *                        статьи моложе YOUNG_DAYS (7) дней не берём — на них ходит наш бот; эти же строки пишутся в PrjUrlRow для портала;
 *                        страницы вне сезона (праздник прошёл / сезон кончается / не сезон), которые не растут, не выводятся вовсе;
 *   «Упали»            — было ≥ MIN_VISITS и стало ≤ 70%, без сезонных спадов и служебных страниц — их берём в работу (обновить пины);
 *   «Выросли»          — стало ≥ MIN_VISITS и ≥ 130% от предыдущих 7 дней — в работу в первую очередь;
 *   «Статьи 60–90 дн», «Статьи 90+» — все статьи этого возраста (по дате публикации), с трафиком и без;
 *   «Возраст»          — сводка: доля статей с трафиком и визитов на статью по возрасту.
 * Сезонность — season.ts: праздник или время года по словам в адресе и ключе; спад, когда праздник прошёл / сезон кончается / не сезон,
 * помечается «сезонный спад» и в «Упали» не попадает.
 * Дата публикации: статья портала (collectTeamUrls) или запись WordPress (PrjPostDate; полный список записей сайта подтягивает
 * syncPostDates через открытый REST — первый раз целиком, дальше только новые).
 * Команды без трафика страниц (нет токена Метрики) пропускаются. Пишем, только если данные изменились.
 * Воркер: urlTabTick раз в 30 минут; вручную — `npx tsx scripts/projects/urltab.ts`.
 */
import { createHash } from "node:crypto";
import { prisma } from "@/lib/db";
import { sheetsFetch, quoteTab, rangePath } from "@/lib/articles/sheets";
import { GRID_TARGETS } from "./grid";
import { seasonOf } from "./season";
import { urlPath, urlWeeks } from "./stats";
import { collectTeamUrls } from "./urlsheet";
import { kindOfNiche, pathTopic, topicOf } from "./tplmade";

export const URL_TAB = "URL";
export const DOWN_TAB = "Упали";
export const UP_TAB = "Выросли";
export const AGE60_TAB = "Статьи 60–90 дн";
export const AGE90_TAB = "Статьи 90+";
export const AGE_TAB = "Возраст";
/** Порог «с этой страницей стоит работать» (визитов за 7 дней) и доли изменения. */
const MIN_VISITS = 35, DROP_TO = 0.7, GROW_TO = 1.3;
/** Статьи моложе стольких дней не берём: первые дни на них ходит наш же бот и прямые заходы (владелец 10.12.2026). */
const YOUNG_DAYS = 7;
const TZ = process.env.SHEETS_TZ || "Europe/Kyiv";
const HEADER = ["Сайт", "URL", "Тип", "Ключ", "Опубликована", "Возраст, дн", "Визиты 7 дн", "Пред. 7 дн", "Изменение", "Изменение, %", "День", "Тот же день нед. назад", "Пинов залито", "Последний пин", "Сезон / праздник", "Рекомендация"];
const WIDTHS = [170, 430, 90, 260, 105, 80, 85, 85, 85, 90, 70, 100, 85, 105, 250, 250];
const AGE_BUCKETS: Array<[string, number, number]> = [["0–7 дней", 0, 7], ["8–14", 8, 14], ["15–21", 15, 21], ["22–30", 22, 30], ["31–45", 31, 45], ["46–60", 46, 60], ["61–90", 61, 90], ["91–180", 91, 180], ["181–365", 181, 365], ["больше года", 366, 100000]];
const SERVICE = /^\/?$|^\/(category|tag|author|page|search|feed|wp-|cdn-cgi|privacy|disclaimer|contact|about|terms|cookie|sitemap)|\/page\/\d+$|\/feed$|\/amp$/i;

const dom = (s: string | null | undefined) => (s || "").toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/.*$/, "").trim();
const dayOf = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: TZ });
const ddmm = (d: string) => `${d.slice(8, 10)}.${d.slice(5, 7)}`;
const rgb = (r: number, g: number, b: number) => ({ red: r / 255, green: g / 255, blue: b / 255 });
const share = (a: number, b: number) => (b ? Math.round((a / b) * 1000) / 1000 : "");

export type Cell = string | number;
export type UrlDbRow = { site: string; kind: string; url: string; type: string; keyword: string; topic: string; niche: string; published: string; age: number | null; v7: number; p7: number; d1: number; pd: number; pins: number; lastPin: string; season: string; state: string; rec: string; asOf: string };
type Built = { tabs: Array<{ title: string; values: Cell[][] }>; age: Cell[][]; down: number; up: number; asOf: string | null; rows: UrlDbRow[] };
type Meta = { sheets?: Array<{ properties?: { sheetId?: number; title?: string }; conditionalFormats?: unknown[]; basicFilter?: unknown }> };

/**
 * Даты публикации всех записей WordPress сайтов → PrjPostDate (открытый REST `/wp-json/wp/v2/posts`, от новых к старым).
 * Первый раз сайт проходится целиком (отметка — строка с path "*"), дальше — до первой страницы без новых записей. Не чаще раза в сутки на сайт.
 */
const postSyncDay = new Map<string, string>();
export async function syncPostDates(sites: string[], today: string): Promise<number> {
  let added = 0;
  for (const site of sites) {
    if (postSyncDay.get(site) === today) continue;
    postSyncDay.set(site, today);
    const known = new Set<string>();
    let full = false;
    for (const r of await prisma.prjPostDate.findMany({ where: { site }, select: { path: true, published: true } })) { if (r.path === "*") full = true; else if (r.published) known.add(r.path); }
    let done = false;
    for (let page = 1; page <= 400; page++) {
      try {
        const r = await fetch(`https://${site}/wp-json/wp/v2/posts?per_page=100&page=${page}&orderby=date&order=desc&_fields=date,link`, { headers: { "User-Agent": "Mozilla/5.0 (compatible; zewex-tools)" }, signal: AbortSignal.timeout(30_000) });
        if (!r.ok) { done = r.status === 400; break; }
        const list = (await r.json()) as Array<{ date?: string; link?: string }>;
        if (!Array.isArray(list) || !list.length) { done = true; break; }
        const data = list.filter((x) => x.link && x.date).map((x) => ({ site, path: urlPath(x.link!).slice(0, 700), published: x.date!.slice(0, 10) })).filter((x) => !known.has(x.path));
        if (data.length) { await prisma.prjPostDate.createMany({ data }); for (const x of data) known.add(x.path); added += data.length; }
        if (list.length < 100) { done = true; break; }
        if (full && !data.length) break;
      } catch { break; }
      await new Promise((res) => setTimeout(res, 200));
    }
    if (done && !full) await prisma.prjPostDate.create({ data: { site, path: "*", published: today } });
  }
  return added;
}

/** Строки всех вкладок для команды; null — у команды нет трафика страниц. */
export async function buildUrlTabs(teamSlug: string, sync = true): Promise<Built | null> {
  const team = await prisma.team.findUnique({ where: { slug: teamSlug }, select: { id: true } });
  if (!team) return null;
  const weeks = await urlWeeks(teamSlug);
  if (!weeks.size) return null;
  const today = dayOf(new Date());
  const days = (from: string) => Math.max(0, Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000));
  const sites = [...weeks.keys()];
  if (sync) await syncPostDates(sites, today).catch((e) => console.error("[urltab] даты записей", e));

  // Статьи портала: домен|путь → тип, ключ, дата публикации.
  const info = new Map<string, { type: string; keyword: string; niche: string; at: string }>();
  const siteKinds = new Map<string, Map<string, number>>();
  for (const [d, rows] of await collectTeamUrls(teamSlug)) for (const r of rows) {
    info.set(`${d}|${urlPath(r.url)}`, { type: r.type, keyword: r.keyword, niche: r.niche || "", at: dayOf(r.at) });
    const k = kindOfNiche(r.niche || "");
    if (k && k !== "Мужские") { const m = siteKinds.get(d) ?? siteKinds.set(d, new Map()).get(d)!; m.set(k, (m.get(k) ?? 0) + 1); }
  }
  // Ниша сайта: по нишам его статей, иначе как посчитано для «Шаблонов пинов» (PrjTplMade), иначе «Другое».
  const madeKind = new Map((await prisma.prjTplMade.groupBy({ by: ["site", "kind"] })).map((x) => [x.site, x.kind]));
  const kindOfSite = (d: string) => [...(siteKinds.get(d) ?? [])].sort((a, b) => b[1] - a[1])[0]?.[0] ?? madeKind.get(d) ?? "Другое";
  // Даты записей WordPress (все статьи сайта, в том числе написанные до портала).
  const wpDate = new Map<string, string>();
  for (let i = 0; i < sites.length; i += 20) {
    for (const r of await prisma.prjPostDate.findMany({ where: { site: { in: sites.slice(i, i + 20) }, published: { not: "" }, path: { not: "*" } }, select: { site: true, path: true, published: true } })) wpDate.set(`${r.site}|${r.path}`, r.published);
  }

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
  for (const m of weeks.values()) for (const w of m.values()) { if (!asOf || w.asOf > asOf) asOf = w.asOf; break; }
  type Row = { cells: Cell[]; v7: number; p7: number; d1: number; pd: number; age: number | null; drop: boolean; grow: boolean; work: boolean; hidden: boolean; db: UrlDbRow };
  const all: Row[] = [];
  const keys = new Set<string>();
  for (const [site, m] of weeks) for (const path of m.keys()) keys.add(`${site}|${path}`);
  for (const k of [...info.keys(), ...wpDate.keys()]) if (weeks.has(k.slice(0, k.indexOf("|")))) keys.add(k);
  const ageItems: Array<{ type: string; age: number; v7: number; p7: number }> = [];
  for (const k of keys) {
    const i = k.indexOf("|"), site = k.slice(0, i), path = k.slice(i + 1);
    const w = weeks.get(site)?.get(path), a = info.get(k), p = pins.get(k);
    const v7 = w?.visits7 ?? 0, p7 = w?.prev7 ?? 0;
    const pub = a?.at ?? wpDate.get(k) ?? "";
    const age = pub ? days(pub) : null;
    if (age != null) ageItems.push({ type: a?.type || "не из портала", age: p && a ? days(p.first) : age, v7, p7 });
    if (!v7 && !p7 && (age == null || age < 60)) continue;
    const service = !a && !p && SERVICE.test(path);
    const season = seasonOf(`${path} ${a?.keyword ?? ""}`, today);
    const young = age != null && age < YOUNG_DAYS;
    const drop = !young && p7 >= MIN_VISITS && v7 <= p7 * DROP_TO;
    const grow = !young && !drop && !service && v7 >= MIN_VISITS && v7 >= p7 * GROW_TO;
    const seasonal = !!season && season.state !== "in";
    const stale = p ? days(p.last) : null;
    const work = drop && !service && !seasonal;
    const rec = drop
      ? (service ? "упал · не статья" : seasonal ? "сезонный спад — не трогаем" : `обновить пины${p ? (stale != null && stale >= 14 ? ` · последний ${stale} дн назад` : "") : " · наших пинов нет"}`)
      : grow ? (season?.state === "in" ? "растёт (сезон) — в работу первым" : seasonal ? "растёт вне сезона" : "растёт — в работу первым") : "";
    all.push({
      cells: [site, `https://${site}${path === "/" ? "/" : `${path}/`}`, a?.type ?? "", a?.keyword ?? "", pub, age ?? "", v7, p7, v7 - p7, share(v7 - p7, p7), w?.day1 ?? 0, w?.prevDay ?? 0, p?.n ?? 0, p?.last ?? "", season?.note ?? "", rec],
      v7, p7, d1: w?.day1 ?? 0, pd: w?.prevDay ?? 0, age, drop, grow, work,
      // Владелец 10.12.2026: страницы вне сезона, которые не растут, в выгрузку не брать вовсе — «пины туда ничего не поменяют».
      hidden: young || service || (seasonal && !grow),
      db: { site, kind: kindOfSite(site), url: `https://${site}${path === "/" ? "/" : `${path}/`}`.slice(0, 900), type: a?.type ?? "", keyword: (a?.keyword ?? "").slice(0, 255), topic: a ? topicOf(a.type, a.keyword) : pathTopic(path), niche: (a?.niche ?? "").slice(0, 40), published: pub, age, v7, p7, d1: w?.day1 ?? 0, pd: w?.prevDay ?? 0, pins: p?.n ?? 0, lastPin: p?.last ?? "", season: (season?.note ?? "").slice(0, 160), state: work ? "down" : grow ? "up" : "", rec: rec.slice(0, 160), asOf: asOf ?? "" },
    });
  }
  if (!all.length) return null;
  const head = [...HEADER]; if (asOf) head[10] = `День ${ddmm(asOf)}`;
  const tab = (title: string, rows: Row[], what: string, sort: (a: Row, b: Row) => number, tail: string) => {
    const list = [...rows].sort(sort);
    const sv = list.reduce((s, r) => s + r.v7, 0), sp = list.reduce((s, r) => s + r.p7, 0);
    const top: Cell[] = [`ИТОГО · ${list.length} стр. · Метрика до ${asOf ? ddmm(asOf) : "—"}`, what, "", "", "", "", sv, sp, sv - sp, share(sv - sp, sp), list.reduce((s, r) => s + r.d1, 0), list.reduce((s, r) => s + r.pd, 0), "", "", "", tail];
    return { title, values: [top, head, ...list.map((r) => r.cells)] };
  };
  const big = all.filter((r) => r.v7 >= MIN_VISITS || r.p7 >= MIN_VISITS);
  const active = big.filter((r) => !r.hidden);
  const hiddenN = big.length - active.length;
  const down = all.filter((r) => r.work), up = all.filter((r) => r.grow);
  const byV = (a: Row, b: Row) => b.v7 - a.v7 || b.p7 - a.p7;
  const tabs = [
    tab(URL_TAB, active, `Страницы от ${MIN_VISITS} визитов за 7 дней (сейчас или неделей раньше), без статей моложе ${YOUNG_DAYS} дней и страниц вне сезона. Фильтры — в шапке ниже`, byV, `упали: ${down.length} · выросли: ${up.length} · скрыто вне сезона: ${hiddenN}`),
    tab(DOWN_TAB, down, `Было от ${MIN_VISITS} визитов и упало на 30% и больше. Сезонные спады и служебные страницы сюда не попадают`, (a, b) => (b.p7 - b.v7) - (a.p7 - a.v7), "обновить пины"),
    tab(UP_TAB, up, `Стало от ${MIN_VISITS} визитов и выросло на 30% и больше — в работу в первую очередь`, (a, b) => (b.v7 - b.p7) - (a.v7 - a.p7), "добавить пинов / похожие статьи"),
    tab(AGE60_TAB, all.filter((r) => r.age != null && r.age >= 60 && r.age <= 90), "Все статьи возрастом 60–90 дней (по дате публикации), с трафиком и без", byV, ""),
    tab(AGE90_TAB, all.filter((r) => r.age != null && r.age > 90), "Все статьи старше 90 дней (по дате публикации), с трафиком и без", byV, ""),
  ];

  // «Возраст»: все статьи с известной датой на сайтах с Метрикой, включая страницы без визитов.
  const byType = new Map<string, typeof ageItems>();
  for (const it of ageItems) for (const t of ["Все статьи", it.type]) (byType.get(t) ?? byType.set(t, []).get(t)!).push(it);
  const age: Cell[][] = [[`Через сколько дней статья собирает трафик · возраст = дней от первой заливки пина (нет наших пинов — от публикации) · Метрика до ${asOf ? ddmm(asOf) : "—"}`], ["Тип", "Возраст", "Статей", "С трафиком", "Доля с трафиком", "Визиты 7 дн", "Визитов на статью", "Пред. 7 дн", "Изменение, %"]];
  for (const [t, list] of [...byType].sort((a, b) => (a[0] === "Все статьи" ? -1 : b[0] === "Все статьи" ? 1 : b[1].length - a[1].length))) {
    for (const [label, lo, hi] of AGE_BUCKETS) {
      const part = list.filter((x) => x.age >= lo && x.age <= hi);
      if (!part.length) continue;
      const v = part.reduce((s, x) => s + x.v7, 0), pv = part.reduce((s, x) => s + x.p7, 0), live = part.filter((x) => x.v7 > 0).length;
      age.push([t, label, part.length, live, share(live, part.length), v, Math.round((v / part.length) * 100) / 100, pv, share(v - pv, pv)]);
    }
  }
  return { tabs, age, down: down.length, up: up.length, asOf, rows: active.map((r) => r.db) };
}

/** Строки вкладки «URL» → PrjUrlRow (страница /pinterest/analytics/urls читает их оттуда). Команда переписывается целиком. */
async function saveUrlRows(teamSlug: string, rows: UrlDbRow[]): Promise<void> {
  const team = await prisma.team.findUnique({ where: { slug: teamSlug }, select: { id: true } });
  if (!team) return;
  await prisma.prjUrlRow.deleteMany({ where: { teamId: team.id } });
  for (let i = 0; i < rows.length; i += 500) await prisma.prjUrlRow.createMany({ data: rows.slice(i, i + 500).map((r) => ({ teamId: team.id, ...r })) });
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
        await saveUrlRows(t.team, b.rows).catch((e) => console.error("[urltab] строки для портала", e));
        const key = `${t.sheet}|${t.team}`;
        const hash = createHash("sha1").update(JSON.stringify([b.tabs, b.age])).digest("hex");
        if (!force && lastHash.get(key) === hash) continue;
        const suf = t.suffix ?? "";
        for (const x of b.tabs) await writeTab(t.sheet, x.title + suf, x.values, { widths: WIDTHS, signPct: [9], signCols: [8, 9], recCol: 15, frozenCols: 2 });
        await writeTab(t.sheet, AGE_TAB + suf, b.age, { widths: [150, 120, 80, 100, 120, 100, 130, 100, 110], sharePct: [4], signPct: [8], signCols: [8], frozenCols: 2 });
        lastHash.set(key, hash);
        written.push(`${t.team}${suf}: ${b.tabs.map((x) => `${x.title} ${x.values.length - 2}`).join(", ")}`);
      } catch (e) {
        errors.push(`${t.team}: ${e instanceof Error ? e.message.slice(0, 200) : String(e)}`);
      }
    }
  } finally {
    running = false;
  }
  return { written, errors };
}
