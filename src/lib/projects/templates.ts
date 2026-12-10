/**
 * «Аналитика → Шаблоны пинов» (/pinterest/analytics, просьба владельца 10.12.2026): какие шаблоны пинов попадают в топ-50 аккаунтов
 * Pinterest и сколько приносят — в целом и по каждому сайту.
 *
 * Данные: PrjTopPin — топ-50 пинов аккаунта по выбранной метрике и срезу (последний сбор сайта), уже сверенные с нашими пинами
 * (matchTopPins: поля our*). «Сделано» — наши пины сайта с датой публикации до сегодня (PinRunItem: расписание или отметка заливки);
 * для среза «новые за 30 дней» — только опубликованные за последние 30 дней.
 * Шаблон = тип пина (ИИ / Canvas / Фото / PinOra) + styleId; у фото шаблона нет — одна строка «Фото».
 * Pinterest отдаёт только топ-50, поэтому «на 100 сделанных» — нижняя оценка: трафик пинов вне топ-50 в неё не входит.
 */
import { prisma } from "@/lib/db";

export const TPL_VARIANTS: Array<[string, string]> = [["30d", "30 дней"], ["7d", "7 дней"], ["90d", "90 дней"], ["30d-new", "Новые пины за 30 дней"]];
export const TPL_METRICS: Array<[string, string, string]> = [["outboundClick", "Переходы на сайт", "переходов"], ["impression", "Показы", "показов"], ["save", "Сохранения", "сохранений"], ["pinClick", "Клики по пину", "кликов"]];
export const ENGINE_LABEL: Record<string, string> = { OPENAI: "ИИ", CANVAS: "Canvas", PHOTO: "Фото", PINORA: "PinOra" };

export type TplPin = { image: string; title: string; pinId: string; site: string; value: number; link: string; repin: boolean };
export type TplSite = { site: string; made: number; top: number; value: number; best: TplPin | null };
export type TplRow = {
  key: string; engine: string; type: string; style: string;
  made: number; sitesMade: number; top: number; sitesTop: number; repins: number;
  value: number; impressions: number; saves: number;
  best: TplPin | null; pins: TplPin[]; sites: TplSite[];
};
export type TplStats = {
  variant: string; metric: string; withRepins: boolean;
  sites: Array<{ site: string; day: string; slots: number; ours: number; value: number; oursValue: number }>;
  rows: TplRow[];
  totals: { slots: number; ours: number; value: number; oursValue: number; made: number };
};

const DAY = 86_400_000;
const keyOf = (engine: string, style: string | null) => `${engine}|${engine === "PHOTO" ? "" : style || ""}`;

/** teamIds = null — все команды. */
export async function templateStats(teamIds: string[] | null, variant: string, metric: string, withRepins: boolean): Promise<TplStats> {
  const teamWhere = teamIds ? { teamId: { in: teamIds } } : {};
  // Последний сбор каждого сайта в этом срезе.
  const last = await prisma.prjTopPin.groupBy({ by: ["pinSiteId", "site"], where: { ...teamWhere, variant, metric }, _max: { day: true } });
  const out: TplStats = { variant, metric, withRepins, sites: [], rows: [], totals: { slots: 0, ours: 0, value: 0, oursValue: 0, made: 0 } };
  if (!last.length) return out;
  const rows = new Map<string, TplRow>();
  const row = (engine: string, style: string | null) => {
    const k = keyOf(engine, style);
    let r = rows.get(k);
    if (!r) { r = { key: k, engine, type: ENGINE_LABEL[engine] ?? engine, style: engine === "PHOTO" ? "" : style || "", made: 0, sitesMade: 0, top: 0, sitesTop: 0, repins: 0, value: 0, impressions: 0, saves: 0, best: null, pins: [], sites: [] }; rows.set(k, r); }
    return r;
  };
  const siteRow = (r: TplRow, site: string) => { let s = r.sites.find((x) => x.site === site); if (!s) { s = { site, made: 0, top: 0, value: 0, best: null }; r.sites.push(s); } return s; };

  // Сколько пинов каждого шаблона сделано на сайте.
  const ids = last.map((l) => l.pinSiteId), siteName = new Map(last.map((l) => [l.pinSiteId, l.site]));
  const now = new Date(), from = variant === "30d-new" ? new Date(now.getTime() - 30 * DAY) : null;
  const published = from
    ? { OR: [{ scheduledAt: { gte: from, lte: now } }, { uploadedAt: { gte: from } }] }
    : { OR: [{ scheduledAt: { lte: now } }, { uploadedAt: { not: null } }] };
  for (let i = 0; i < ids.length; i += 10) {
    const part = await prisma.pinRunItem.groupBy({ by: ["siteId", "engine", "styleId", "pinType"], where: { siteId: { in: ids.slice(i, i + 10) }, ...published }, _count: { _all: true } });
    for (const p of part) {
      if (!p.siteId) continue;
      const r = row(p.engine, p.styleId || p.pinType), site = siteName.get(p.siteId)!;
      r.made += p._count._all; siteRow(r, site).made += p._count._all; out.totals.made += p._count._all;
    }
  }

  // Топ-50 каждого сайта.
  for (const l of last) {
    const list = await prisma.prjTopPin.findMany({ where: { pinSiteId: l.pinSiteId, variant, metric, day: l._max.day! }, orderBy: { rank: "asc" }, select: { pinId: true, title: true, image: true, value: true, impressions: true, saves: true, ourCheck: true, ourEngine: true, ourStyle: true, ourLink: true } });
    const s = { site: l.site, day: l._max.day!, slots: list.length, ours: 0, value: 0, oursValue: 0 };
    for (const p of list) {
      s.value += p.value;
      const ok = p.ourEngine && (p.ourCheck === "exact" || (withRepins && p.ourCheck === "repin"));
      if (!ok) continue;
      s.ours++; s.oursValue += p.value;
      const r = row(p.ourEngine!, p.ourStyle), sr = siteRow(r, l.site);
      const pin: TplPin = { image: p.image, title: p.title, pinId: p.pinId, site: l.site, value: p.value, link: p.ourLink ?? "", repin: p.ourCheck === "repin" };
      r.top++; r.value += p.value; r.impressions += p.impressions ?? 0; r.saves += p.saves ?? 0; if (pin.repin) r.repins++;
      r.pins.push(pin);
      if (!r.best || pin.value > r.best.value) r.best = pin;
      sr.top++; sr.value += p.value;
      if (!sr.best || pin.value > sr.best.value) sr.best = pin;
    }
    out.sites.push(s);
    out.totals.slots += s.slots; out.totals.ours += s.ours; out.totals.value += s.value; out.totals.oursValue += s.oursValue;
  }
  for (const r of rows.values()) {
    r.sitesMade = r.sites.filter((x) => x.made > 0).length;
    r.sitesTop = r.sites.filter((x) => x.top > 0).length;
    r.sites.sort((a, b) => b.value - a.value || b.top - a.top || b.made - a.made);
    r.pins.sort((a, b) => b.value - a.value);
    r.pins = r.pins.slice(0, 12);
  }
  out.rows = [...rows.values()].sort((a, b) => b.value - a.value || b.top - a.top || b.made - a.made);
  out.sites.sort((a, b) => b.value - a.value);
  return out;
}
