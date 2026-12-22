import { analyticsUser } from "@/lib/analytics/access";
import { scContext } from "@/lib/gsc/page";
import { ctrOf, indexStats, posOf, scPerSite, topRows, type TopSort } from "@/lib/gsc/query";
import { listUrls, parseUrlFilter } from "@/lib/gsc/urls";
import { siteDates } from "@/lib/gsc/dates";
import { coverageLabel, TR_STATUS_LABELS, VERDICT_LABELS } from "@/lib/gsc/types";
import { listTranslationUrls, TR_FILTERS, type TrFilter } from "@/lib/gsc/translation";

export const dynamic = "force-dynamic";

const cell = (v: unknown) => {
  const s = v == null ? "" : v instanceof Date ? v.toISOString().slice(0, 10) : String(v);
  return /[";\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const csv = (rows: unknown[][]) => "\uFEFF" + rows.map((r) => r.map(cell).join(";")).join("\n");
const file = (rows: unknown[][], name: string) => new Response(csv(rows), { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${name}.csv"` } });
const round = (v: number | null, d = 2) => (v == null ? "" : Math.round(v * 10 ** d) / 10 ** d);

/**
 * GET /api/analytics/gsc/export?kind=sites|queries|pages|urls|deindexed|translation&<период и фильтры> → CSV («;», для Excel и Google Таблиц).
 * Доступ — как у экранов: только видимые пользователю сайты.
 */
export async function GET(req: Request) {
  const me = await analyticsUser();
  if (!me) return new Response("Нет доступа", { status: 401 });
  const params = Object.fromEntries(new URL(req.url).searchParams);
  const ctx = await scContext(me, params);
  const ids = params.site ? ctx.ids.filter((x) => x === params.site) : ctx.ids;
  const name = new Map(ctx.sites.map((s) => [s.id, s.name]));
  const r = ctx.range;

  if (params.kind === "sites") {
    const [stats, idx, dates] = await Promise.all([scPerSite(ids, r), indexStats(ids), siteDates(ids)]);
    const rows: unknown[][] = [["Сайт", "Ресурс", "Метки", "Страны", "Клики", "Клики (сравнение)", "Показы", "Показы (сравнение)", "CTR %", "Позиция", "Discover клики", "Google Новости клики", "В индексе", "Адресов в карте", "Последняя публикация", "Домен зарегистрирован", "Первая статья", "Первый день в Search Console"]];
    for (const s of ctx.list.filter((x) => ids.includes(x.id))) {
      const st = stats.get(s.id);
      const ix = idx.get(s.id);
      if (!st) continue;
      const ctr = ctrOf(st.cur);
      rows.push([s.name, s.siteUrl, s.tags.join(", "), s.countries.join(", "), st.cur.clicks, st.prev?.clicks ?? "", st.cur.impressions, st.prev?.impressions ?? "", ctr == null ? "" : round(ctr * 100), round(posOf(st.cur), 1), st.discover.clicks, st.news.clicks, ix?.indexed ?? "", ix?.total ?? "", ix?.lastPub ?? "", ...[dates.get(s.id)?.domain, dates.get(s.id)?.post, dates.get(s.id)?.sc].map((d) => d?.slice(0, 10) ?? "")]);
    }
    return file(rows, `search-console_sites_${r.from}_${r.to}`);
  }

  if (params.kind === "queries" || params.kind === "pages") {
    const kind = params.kind === "pages" ? "page" : "query";
    const { rows } = await topRows(ids, kind, { search: params.q || undefined, sort: (params.sort as TopSort) || "clicks", limit: 50_000, offset: 0 });
    const out: unknown[][] = [[kind === "page" ? "Страница" : "Запрос", "Сайт", "Клики 28 дн", "Клики пред. 28 дн", "Показы 28 дн", "Показы пред. 28 дн", "CTR %", "Позиция", "Позиция пред."]];
    for (const x of rows) out.push([x.key, name.get(x.siteId) ?? "", x.clicks, x.prevClicks, x.impressions, x.prevImpressions, x.impressions ? round((x.clicks / x.impressions) * 100) : "", round(x.position, 1), round(x.prevPosition, 1)]);
    return file(out, `search-console_${params.kind}`);
  }

  if (params.kind === "translation") {
    const st = (TR_FILTERS as string[]).includes(params.status ?? "") ? (params.status as TrFilter) : "problems";
    const list = await listTranslationUrls(ids, st, params.q || undefined, 50_000, 0);
    const out: unknown[][] = [["Страница", "Сайт", "Перевод", "Абзацев", "Не переведено", "Что не переведено", "Публикация", "Проверено"]];
    for (const u of list.rows) out.push([u.url, name.get(u.siteId) ?? "", u.trStatus ? TR_STATUS_LABELS[u.trStatus] ?? u.trStatus : "Не проверена", u.trBlocks ?? "", u.trBad ?? "", u.trError ?? u.trSample ?? "", u.lastmod, u.trCheckedAt]);
    return file(out, `perevod_${st}`);
  }

  if (params.kind === "urls" || params.kind === "deindexed") {
    const f = parseUrlFilter((k) => params[k] || undefined);
    if (params.kind === "deindexed") Object.assign(f, { status: "deindexed", http: "all", sort: "deindexed", dir: "desc" });
    const { rows } = await listUrls(ids, f, 50_000, 0);
    const out: unknown[][] = [["Сайт", "URL", "Статус", "Причина (Google)", "HTTP", "Финальный код", "Финальный URL", "Публикация", "Сканирование", "В индексе с", "Последний раз в индексе", "Выпал", "Проверен", "Ошибка проверки"]];
    for (const u of rows) out.push([name.get(u.siteId) ?? "", u.url, u.verdict ? VERDICT_LABELS[u.verdict] ?? u.verdict : u.checkError ? "ошибка" : "не проверен", u.coverage ? coverageLabel(u.coverage) : "", u.httpStatus ?? (u.httpError ? "нет ответа" : ""), u.httpFinalStatus ?? "", u.httpFinalUrl ?? "", u.lastmod, u.lastCrawlAt, u.firstIndexedAt, u.lastIndexedAt, u.lastDeindexedAt, u.checkedAt, u.checkError ?? ""]);
    return file(out, `search-console_${params.kind}`);
  }

  return new Response("kind: sites | queries | pages | urls | deindexed", { status: 400 });
}
