/**
 * «Проекты» → вкладка «Доходы» в Google-таблице команды: доход сайтов по данным рекламных сетей, RPM и динамика.
 * Ezoic: Big Data Analytics API v2 (https://api-gateway.ezoic.com/gateway/bdaservices/v2/docs) — ключ команды `PrjRevKey`
 *   (вводит главный админ в «Заливка в Pinterest → Настройки»), заголовок `X-API-Key`. `ezoicTick` раз в 6 часов забирает
 *   по каждому сайту аккаунта доход, визиты и просмотры по дням за 75 дней (цифры последних дней сеть уточняет — поэтому
 *   каждый раз перезаписывается весь период). Дни у Ezoic — по America/Chicago: «вчера» закрывается около 08:00 по Киеву.
 * Данные — `PrjRevDay` (сайт = домен). Сравнения: день к тому же дню недели неделей раньше, 7 дней к предыдущим 7,
 * 30 дней к предыдущим 30; рост от 5% зелёным, падение от 5% красным.
 * Деньги: таблицу видят все, у кого есть ссылка на неё, — вкладка пишется только в собственную таблицу команды с ключом.
 */
import { prisma } from "@/lib/db";
import { decryptSecret } from "@/lib/crypto";
import type { Tab } from "./grid";

export const REVENUE_TAB = "Доходы";
const TZ = process.env.SHEETS_TZ || "Europe/Kyiv";
const EZOIC = "https://api-gateway.ezoic.com/gateway/bdaservices/v2";
const EZOIC_TZ = "America/Chicago";
const KEEP_DAYS = 75;
const SYNC_EVERY_MS = 6 * 60 * 60_000;
const SOURCE_LABEL: Record<string, string> = { ezoic: "Ezoic", adsense: "AdSense", mediavine: "Mediavine" };

const dom = (s: string | null | undefined) => (s || "").toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/.*$/, "").trim();
const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const dm = (s: string) => `${s.slice(8, 10)}.${s.slice(5, 7)}`;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ───────────────────────────── Ezoic ─────────────────────────────

type EzError = Error & { status?: number; code?: string };

async function ez<T>(key: string, path: string, body?: unknown, attempt = 0): Promise<T> {
  const res = await fetch(`${EZOIC}${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: { "X-API-Key": key, ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(90_000),
  });
  const j = (await res.json().catch(() => ({}))) as { error?: { code?: string; message?: string; details?: Array<{ field?: string; message?: string }> } };
  // Лимиты запросов у Ezoic не опубликованы: на 429 ждём и повторяем, на сбой сервера — тоже.
  if (res.status === 429 && attempt < 4) { await sleep(30_000 * (attempt + 1)); return ez<T>(key, path, body, attempt + 1); }
  if (res.status >= 500 && attempt < 2) { await sleep(5000 * (attempt + 1)); return ez<T>(key, path, body, attempt + 1); }
  if (!res.ok) {
    const d = j.error?.details?.[0];
    const e = new Error(`Ezoic ${res.status}${j.error?.code ? ` ${j.error.code}` : ""}: ${j.error?.message ?? res.statusText}${d?.message ? ` (${d.field ?? ""} ${d.message})` : ""}`) as EzError;
    e.status = res.status; e.code = j.error?.code;
    throw e;
  }
  return j as T;
}

/** Сайты аккаунта Ezoic — заодно проверка ключа. */
export async function ezoicDomains(key: string): Promise<Array<{ id: number; domain: string }>> {
  const j = await ez<{ domains?: Array<{ domain_id?: number; domain_name?: string }> }>(key, "/domains");
  return (j.domains ?? []).map((d) => ({ id: Number(d.domain_id), domain: dom(d.domain_name) })).filter((d) => d.id > 0 && d.domain);
}

/** Какие из нужных метрик есть в наборе pageview (имена берём из справочника колонок, а не на веру). */
async function ezoicMetrics(key: string): Promise<string[]> {
  const j = await ez<{ columns?: Array<{ name?: string }> }>(key, "/columns?data_set=pageview&column_type=metric");
  const have = new Set((j.columns ?? []).map((c) => c.name));
  if (!have.has("revenue")) throw new Error("Ezoic: в наборе pageview нет метрики revenue — API изменился");
  return ["revenue", "visits", "pageviews"].filter((m) => have.has(m));
}

export type RevSync = { domains: number; withData: number; days: number; failed: string[] };

/** Сбор Ezoic команды: по каждому сайту аккаунта — доход, визиты и просмотры по дням за KEEP_DAYS до вчера (по Чикаго). */
export async function ezoicSync(teamId: string): Promise<RevSync> {
  const where = { teamId_source: { teamId, source: "ezoic" } };
  const row = await prisma.prjRevKey.findUnique({ where });
  if (!row) throw new Error("ключ Ezoic не задан");
  await prisma.prjRevKey.update({ where, data: { lastTryAt: new Date() } });
  try {
    const key = decryptSecret(row.keyEnc);
    const [domains, metrics] = [await ezoicDomains(key), await ezoicMetrics(key)];
    const date2 = addDays(new Date().toLocaleDateString("en-CA", { timeZone: EZOIC_TZ }), -1), date1 = addDays(date2, -(KEEP_DAYS - 1));
    const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : Number(v) || 0);
    let total = 0, withData = 0; const failed: string[] = [], firstErr: string[] = [];
    const sites: Array<{ id: number; site: string; days: number; failed?: boolean }> = [];
    for (const d of domains) {
      try {
        const j = await ez<{ rows?: Array<Record<string, unknown>> }>(key, "/query", {
          data_set: "pageview", date_range: { start_date: date1, end_date: date2 }, dimensions: ["report_day"], metrics,
          sort: [{ column: "report_day", direction: "asc" }], limit: 1000, domain_id: d.id,
        });
        const rows = (j.rows ?? [])
          .map((r) => ({ day: String(r.report_day ?? "").slice(0, 10), revenue: num(r.revenue), visits: metrics.includes("visits") ? Math.round(num(r.visits)) : null, pageviews: metrics.includes("pageviews") ? Math.round(num(r.pageviews)) : null }))
          .filter((r) => /^\d{4}-\d{2}-\d{2}$/.test(r.day) && r.day >= date1 && r.day <= date2);
        const uniq = [...new Map(rows.map((r) => [r.day, r])).values()];
        await prisma.$transaction([
          prisma.prjRevDay.deleteMany({ where: { source: "ezoic", site: d.domain, day: { gte: date1 } } }),
          ...(uniq.length ? [prisma.prjRevDay.createMany({ data: uniq.map((r) => ({ ...r, source: "ezoic", site: d.domain, teamId })) })] : []),
        ]);
        total += uniq.length; if (uniq.length) withData++;
        sites.push({ id: d.id, site: d.domain, days: uniq.length });
      } catch (e) {
        const st = (e as EzError).status; if (st === 401 || st === 403) throw e;
        failed.push(d.domain); firstErr.push(e instanceof Error ? e.message.slice(0, 120) : String(e));
        sites.push({ id: d.id, site: d.domain, days: 0, failed: true });
        console.warn(`[revenue] ezoic ${d.domain}: не собран: ${firstErr[firstErr.length - 1]}`);
      }
      await sleep(400);
    }
    if (domains.length && failed.length === domains.length) throw new Error(firstErr[0] ?? "Ezoic: ни один сайт не собран");
    await prisma.prjRevKey.update({ where, data: { lastSyncAt: new Date(), sites: sites.slice(0, 500), lastError: failed.length ? `не собраны (${failed.length}): ${failed.join(", ")} — ${firstErr[0]}`.slice(0, 250) : null } });
    return { domains: domains.length, withData, days: total, failed };
  } catch (e) {
    await prisma.prjRevKey.update({ where, data: { lastError: (e instanceof Error ? e.message : String(e)).slice(0, 250) } }).catch(() => null);
    throw e;
  }
}

let busy = false;
/** Тик воркера (раз в 10 мин): новый ключ — сразу, дальше раз в 6 часов; после сбоя повтор не чаще раза в час. */
export async function revenueTick(now = new Date()): Promise<{ synced: string[]; errors: string[] }> {
  if (busy) return { synced: [], errors: [] };
  busy = true;
  const synced: string[] = [], errors: string[] = [];
  try {
    for (const k of await prisma.prjRevKey.findMany({ where: { source: "ezoic" }, select: { teamId: true, lastSyncAt: true, lastTryAt: true } })) {
      const due = !k.lastSyncAt || now.getTime() - k.lastSyncAt.getTime() >= SYNC_EVERY_MS;
      if (!due || (k.lastTryAt && now.getTime() - k.lastTryAt.getTime() < 60 * 60_000)) continue;
      try { const r = await ezoicSync(k.teamId); synced.push(`ezoic ${k.teamId}: сайтов с данными ${r.withData}/${r.domains}, строк ${r.days}${r.failed.length ? `, не собраны ${r.failed.length}` : ""}`); }
      catch (e) { errors.push(`ezoic ${k.teamId}: ${e instanceof Error ? e.message : String(e)}`); }
    }
  } finally {
    busy = false;
  }
  return { synced, errors };
}

// ───────────────────────────── Вкладка «Доходы» ─────────────────────────────

type Color = "g" | "r" | "y" | "x" | "b";
type Cell = { text: string; color: Color | null };
type Series = Map<string, number>;
const sum = (m: Series, end: string, n: number) => { let s = 0; for (let i = 0; i < n; i++) s += m.get(addDays(end, -i)) ?? 0; return s; };
const int = (n: number) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, " ");
const usd = (n: number) => (n >= 100 ? `$${int(n)}` : `$${n.toFixed(2)}`);

/** Клетка «значение ▲/▼ процент»: рост от 5% — зелёный, падение от 5% — красный. */
function cmp(cur: number, prev: number, f: (n: number) => string): Cell {
  if (cur === 0 && prev === 0) return { text: f(0), color: "x" };
  if (prev === 0) return { text: `${f(cur)} ▲ с нуля`, color: "g" };
  const d = Math.round(((cur - prev) / prev) * 100);
  if (d >= 5) return { text: `${f(cur)} ▲${d}%`, color: "g" };
  if (d <= -5) return { text: `${f(cur)} ▼${-d}%`, color: "r" };
  return { text: `${f(cur)} ≈`, color: null };
}

/**
 * Вкладка «Доходы»: первая строка — итог по всем сайтам, дальше сайты по убыванию дохода за 30 дней.
 * kinds — ниша сайта из сетки (домен → «женские» / «декор» / …); сайт сети, которого нет в портале, тоже показывается.
 * null — у команды нет ни ключа, ни данных (вкладку не создаём).
 */
export async function buildRevenueTab(teamSlug: string, kinds: Map<string, string>, today: string): Promise<Tab | null> {
  const team = await prisma.team.findUnique({ where: { slug: teamSlug }, select: { id: true } });
  if (!team) return null;
  const [keys, rows] = await Promise.all([
    prisma.prjRevKey.findMany({ where: { teamId: team.id }, select: { source: true, lastSyncAt: true, lastError: true } }),
    prisma.prjRevDay.findMany({ where: { teamId: team.id, day: { gte: addDays(today, -(KEEP_DAYS + 2)) } }, select: { source: true, site: true, day: true, revenue: true, visits: true, pageviews: true } }),
  ]);
  if (!keys.length && !rows.length) return null;

  type S = { site: string; source: string; rev: Series; vis: Series; pv: Series; last: string; hasVis: boolean; hasPv: boolean };
  const by = new Map<string, S>();
  for (const r of rows) {
    const k = `${r.source}|${r.site}`;
    const s = by.get(k) ?? by.set(k, { site: r.site, source: r.source, rev: new Map(), vis: new Map(), pv: new Map(), last: r.day, hasVis: false, hasPv: false }).get(k)!;
    s.rev.set(r.day, r.revenue);
    if (r.visits != null) { s.vis.set(r.day, r.visits); s.hasVis = true; }
    if (r.pageviews != null) { s.pv.set(r.day, r.pageviews); s.hasPv = true; }
    if (r.day > s.last) s.last = r.day;
  }
  const list = [...by.values()];
  const end = list.reduce((m, s) => (s.last > m ? s.last : m), "");
  list.sort((a, b) => sum(b.rev, end, 30) - sum(a.rev, end, 30) || a.site.localeCompare(b.site));
  // Итог: сумма рядов всех сайтов, все периоды — до общего последнего дня.
  const total: S = { site: "ИТОГО", source: "", rev: new Map(), vis: new Map(), pv: new Map(), last: end, hasVis: list.some((s) => s.hasVis), hasPv: list.some((s) => s.hasPv) };
  for (const s of list) for (const [m, t] of [[s.rev, total.rev], [s.vis, total.vis], [s.pv, total.pv]] as const) for (const [d, v] of m) t.set(d, (t.get(d) ?? 0) + v);

  const h1 = ["САЙТ", "НИША", "СЕТЬ", "ДОХОД", "", "", "RPM · ДОХОД НА 1000 ВИЗИТОВ", "", "", "ВИЗИТЫ ПО ДАННЫМ СЕТИ", "", "", "RPM СТРАНИЦЫ", "ДАННЫЕ НА", "ПРИМЕЧАНИЕ"];
  const h2 = ["", "", "", "день", "7 дней", "30 дней", "день", "7 дней", "30 дней", "день", "7 дней", "30 дней", "30 дней · на 1000 просмотров", "", ""];
  const values: (string | number)[][] = [h1, h2];
  const colors: [number, number, Color][] = [];
  const rpm = (rev: number, n: number) => (n > 0 ? (rev / n) * 1000 : 0);
  const state = keys.map((k) => `${SOURCE_LABEL[k.source] ?? k.source}: ${k.lastError ? `ошибка — ${k.lastError}` : k.lastSyncAt ? `собрано ${k.lastSyncAt.toLocaleString("ru-RU", { timeZone: TZ, dateStyle: "short", timeStyle: "short" })}` : "первый сбор в течение 10 минут"}`).join("; ");

  const line = (s: S, isTotal: boolean) => {
    const r = values.length; const row: (string | number)[] = [s.site, isTotal ? "" : kinds.get(s.site) ?? "—", isTotal ? [...new Set(list.map((x) => SOURCE_LABEL[x.source] ?? x.source))].join(" + ") : SOURCE_LABEL[s.source] ?? s.source];
    const put = (c: Cell) => { if (c.color) colors.push([r, row.length, c.color]); row.push(c.text); };
    const none = (n: number) => { for (let i = 0; i < n; i++) { colors.push([r, row.length, "x"]); row.push("—"); } };
    const e = s.last;
    // Три окна: день к тому же дню недели неделей раньше, 7 дней к предыдущим 7, 30 к предыдущим 30.
    const win: Array<[number, number]> = [[1, 7], [7, 7], [30, 30]];
    for (const [n, back] of win) put(cmp(sum(s.rev, e, n), sum(s.rev, addDays(e, -back), n), usd));
    if (s.hasVis) {
      for (const [n, back] of win) put(cmp(rpm(sum(s.rev, e, n), sum(s.vis, e, n)), rpm(sum(s.rev, addDays(e, -back), n), sum(s.vis, addDays(e, -back), n)), usd));
      for (const [n, back] of win) put(cmp(sum(s.vis, e, n), sum(s.vis, addDays(e, -back), n), int));
    } else none(6);
    if (s.hasPv) put(cmp(rpm(sum(s.rev, e, 30), sum(s.pv, e, 30)), rpm(sum(s.rev, addDays(e, -30), 30), sum(s.pv, addDays(e, -30), 30)), usd)); else none(1);
    const notes: string[] = [];
    if (isTotal) { if (state) notes.push(state); }
    else {
      if (!kinds.has(s.site)) notes.push("сайта нет в сетке портала");
      if (e < end) notes.push(`сеть не отдала данные после ${dm(e)}`);
    }
    row.push(dm(e), notes.join("; "));
    if (isTotal) colors.push([r, 0, "y"]);
    values.push(row);
  };
  if (list.length) { line(total, true); for (const s of list) line(s, false); }
  else values.push(["нет данных", "", "", "—", "—", "—", "—", "—", "—", "—", "—", "—", "—", "—", state]);

  const widths: Record<number, number> = { 0: 200, 1: 85, 2: 80, 12: 130, 13: 80, 14: 420 };
  for (let c = 3; c <= 11; c++) widths[c] = 120;
  return {
    title: REVENUE_TAB, values, colors,
    merges: [[0, 2, 0, 1], [0, 2, 1, 2], [0, 2, 2, 3], [0, 1, 3, 6], [0, 1, 6, 9], [0, 1, 9, 12], [0, 2, 13, 14], [0, 2, 14, 15]],
    widths, dates: [], groups: [3, 6, 9, 12, 13], cols: h1.length, noteCol: -1, frozenCols: 1,
  };
}
