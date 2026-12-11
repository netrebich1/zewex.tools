/**
 * «Аналитика Pinterest → Шаблоны пинов» (/pinterest/analytics, просьба владельца 10.12.2026): какие шаблоны пинов попадают в топ-50 аккаунтов
 * Pinterest и сколько приносят — в целом и по каждому сайту, с фильтрами по нише сайта, топику и нише статьи.
 *
 * Данные: PrjTopPin — топ-50 пинов аккаунта по выбранной метрике и срезу (последний сбор сайта), сверенные с нашими пинами
 * (matchTopPins: our*; топик и ниша статьи — refreshTplData). «Сделано» — PrjTplMade: наши пины сайта с датой публикации до сегодня;
 * для среза «новые за 30 дней» — опубликованные за последние 30 дней (made30).
 * Шаблон = тип пина (ИИ / Canvas / Фото / PinOra) + styleId (у PinOra — pinType); у фото шаблона нет — одна строка «Фото».
 * Pinterest отдаёт только топ-50, поэтому «на 100 сделанных» — нижняя оценка: трафик пинов вне топ-50 в неё не входит.
 */
import { prisma } from "@/lib/db";

export const TPL_VARIANTS: Array<[string, string]> = [["30d", "30 дней"], ["7d", "7 дней"], ["90d", "90 дней"], ["30d-new", "Новые пины за 30 дней"]];
export const TPL_METRICS: Array<[string, string, string]> = [["outboundClick", "Переходы на сайт", "переходов"], ["impression", "Показы", "показов"], ["save", "Сохранения", "сохранений"], ["pinClick", "Клики по пину", "кликов"]];
export const ENGINE_LABEL: Record<string, string> = { OPENAI: "ИИ", CANVAS: "Canvas", PHOTO: "Фото", PINORA: "PinOra" };

export type TplPin = { image: string; title: string; pinId: string; site: string; value: number; link: string; repin: boolean; topic: string };
export type TplSite = { site: string; kind: string; made: number; top: number; value: number; best: TplPin | null };
export type TplRow = {
  key: string; engine: string; type: string; style: string;
  made: number; sitesMade: number; top: number; sitesTop: number; repins: number;
  value: number; impressions: number; saves: number;
  best: TplPin | null; pins: TplPin[]; sites: TplSite[];
};
/** min — пины топа с меньшим значением метрики не считаем вовсе (владелец 11.12.2026: на слабых аккаунтах в топ-50 стоят пины с 0–5 переходами). */
export type TplFilter = { variant: string; metric: string; withRepins: boolean; kind: string; topic: string; niche: string; min?: number };
export const TPL_MIN_CLICKS = [0, 5, 10, 30, 50], TPL_MIN_DEFAULT = 10;
export type TplStats = {
  sites: Array<{ site: string; kind: string; day: string; slots: number; ours: number; value: number; oursValue: number }>;
  rows: TplRow[];
  totals: { slots: number; ours: number; value: number; oursValue: number; made: number };
  /** Варианты фильтров для вкладок: ниши сайтов — с числом сайтов, топики и ниши статей — с числом наших пинов в топе. */
  kinds: Array<[string, number]>; topics: Array<[string, number]>; niches: Array<[string, number]>;
  /** Всего сайтов со сбором по этому срезу (до фильтра по нише сайта). */
  sitesAll: number;
};

const keyOf = (engine: string, style: string | null) => `${engine}|${engine === "PHOTO" ? "" : style || ""}`;

/** teamIds = null — все команды. Пустые kind / topic / niche — без фильтра. */
export async function templateStats(teamIds: string[] | null, f: TplFilter): Promise<TplStats> {
  const teamWhere = teamIds ? { teamId: { in: teamIds } } : {};
  const out: TplStats = { sites: [], rows: [], totals: { slots: 0, ours: 0, value: 0, oursValue: 0, made: 0 }, kinds: [], topics: [], niches: [], sitesAll: 0 };
  const last = await prisma.prjTopPin.groupBy({ by: ["pinSiteId", "site"], where: { ...teamWhere, variant: f.variant, metric: f.metric }, _max: { day: true } });
  if (!last.length) return out;
  out.sitesAll = last.length;
  const madeRows = await prisma.prjTplMade.findMany({ where: { pinSiteId: { in: last.map((l) => l.pinSiteId) } }, select: { pinSiteId: true, kind: true, topic: true, niche: true, engine: true, style: true, made: true, made30: true } });
  const kindOf = new Map<string, string>();
  for (const m of madeRows) if (!kindOf.has(m.pinSiteId)) kindOf.set(m.pinSiteId, m.kind);
  const kindN = new Map<string, number>();
  for (const l of last) { const k = kindOf.get(l.pinSiteId) ?? "Другое"; kindN.set(k, (kindN.get(k) ?? 0) + 1); }
  out.kinds = [...kindN].sort((a, b) => b[1] - a[1]);
  const use = last.filter((l) => !f.kind || (kindOf.get(l.pinSiteId) ?? "Другое") === f.kind);
  const siteName = new Map(use.map((l) => [l.pinSiteId, l.site]));

  const rows = new Map<string, TplRow>();
  const row = (engine: string, style: string | null) => {
    const k = keyOf(engine, style);
    let r = rows.get(k);
    if (!r) { r = { key: k, engine, type: ENGINE_LABEL[engine] ?? engine, style: engine === "PHOTO" ? "" : style || "", made: 0, sitesMade: 0, top: 0, sitesTop: 0, repins: 0, value: 0, impressions: 0, saves: 0, best: null, pins: [], sites: [] }; rows.set(k, r); }
    return r;
  };
  const siteRow = (r: TplRow, pinSiteId: string) => {
    const site = siteName.get(pinSiteId)!;
    let s = r.sites.find((x) => x.site === site);
    if (!s) { s = { site, kind: kindOf.get(pinSiteId) ?? "Другое", made: 0, top: 0, value: 0, best: null }; r.sites.push(s); }
    return s;
  };
  const fits = (topic: string | null, niche: string | null) => (!f.topic || topic === f.topic) && (!f.niche || niche === f.niche);

  for (const m of madeRows) {
    if (!siteName.has(m.pinSiteId) || !fits(m.topic, m.niche)) continue;
    const cnt = f.variant === "30d-new" ? m.made30 : m.made;
    if (!cnt) continue;
    const r = row(m.engine, m.style);
    r.made += cnt; siteRow(r, m.pinSiteId).made += cnt; out.totals.made += cnt;
  }

  const topicN = new Map<string, number>(), nicheN = new Map<string, number>();
  for (const l of use) {
    const list = await prisma.prjTopPin.findMany({ where: { pinSiteId: l.pinSiteId, variant: f.variant, metric: f.metric, day: l._max.day! }, orderBy: { rank: "asc" }, select: { pinId: true, title: true, image: true, value: true, impressions: true, saves: true, ourCheck: true, ourEngine: true, ourStyle: true, ourLink: true, ourTopic: true, ourNiche: true } });
    const s = { site: l.site, kind: kindOf.get(l.pinSiteId) ?? "Другое", day: l._max.day!, slots: 0, ours: 0, value: 0, oursValue: 0 };
    for (const p of list) {
      if (p.value < (f.min ?? 0)) continue;
      s.slots++; s.value += p.value;
      const ok = p.ourEngine && (p.ourCheck === "exact" || (f.withRepins && p.ourCheck === "repin"));
      if (!ok) continue;
      // Счётчики вариантов фильтра — без учёта самого этого фильтра, чтобы вкладки не пустели.
      if (p.ourTopic && (!f.niche || p.ourNiche === f.niche)) topicN.set(p.ourTopic, (topicN.get(p.ourTopic) ?? 0) + 1);
      if (p.ourNiche && (!f.topic || p.ourTopic === f.topic)) nicheN.set(p.ourNiche, (nicheN.get(p.ourNiche) ?? 0) + 1);
      if (!fits(p.ourTopic, p.ourNiche)) continue;
      s.ours++; s.oursValue += p.value;
      const r = row(p.ourEngine!, p.ourStyle), sr = siteRow(r, l.pinSiteId);
      const pin: TplPin = { image: p.image, title: p.title, pinId: p.pinId, site: l.site, value: p.value, link: p.ourLink ?? "", repin: p.ourCheck === "repin", topic: p.ourTopic ?? "" };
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
  out.topics = [...topicN].sort((a, b) => b[1] - a[1]);
  out.niches = [...nicheN].sort((a, b) => b[1] - a[1]);
  return out;
}
