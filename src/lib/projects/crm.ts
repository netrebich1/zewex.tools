/**
 * «CRM Pinterest» в веб-интерфейсе (/pinterest/analytics, просьба владельца 15.12.2026): то же, что уходит в Google-таблицы команд,
 * одной сводкой по всем командам — экран «Сегодня» (последний день против того же дня недели неделей раньше и сигналы) и «Сайты»
 * (одна строка = сайт; виды Трафик / Доход / Заливка / Пины — это наборы колонок, а не отдельные вкладки).
 * Источники те же, что у таблиц: PrjStatDay (Метрика и Pinterest по дням), PrjRevStat (Ezoic, AdSense), заливка (PrjUpload, UplTask,
 * PinRunItem), сетка (collectGrid: ниша сайта, «пины расписаны до»).
 * Считает воркер (crmTick, раз в 15 минут) и кладёт готовый JSON в PrjTplResult со scope «crm» — страницы только читают.
 * Сравнения: «день» — последний собранный день против того же дня недели неделей раньше; 7 дней против предыдущих 7; 30 против 30.
 * RPM — как на вкладке «Доходы»: весь доход сайта на 1000 визитов по счёту Ezoic, у сайта без Ezoic — на 1000 просмотров AdSense.
 * Доступ к экранам — только главные админы (`CurrentUser.superAdmin`): там деньги.
 */
import { prisma } from "@/lib/db";
import { TZ, dayKey } from "@/lib/pins/runs/stats";
import { clusterTitle, collectGrid, isHiddenCluster } from "./grid";
import { urlWeeks } from "./stats";
import { UPLOAD_ERR_SHORT } from "./uploads";
import { dayFact, factShort } from "@/lib/uploader/fact";

export const CRM_SCOPE = "crm";
export const CRM_TEAMS = ["zewex", "pinora", "wexora"];
/** Пороги сигналов (владелец может поменять — всё в одном месте). */
export const CRM_RULES = { dayPct: 30, dayMin: 150, weekPct: 30, weekMin: 700, revPct: 20, revMin: 5, rpmPct: 20, flatPct: 15, stockDays: 7, pinLagDays: 4, impPct: 30, impMin: 10_000, newDays: 60 };
/** Типы сигналов: по ним табы на «Сегодня» и ключ записи (один сигнал типа на сайт). Порядок — порядок табов. */
export const SIGNAL_TYPES: [string, string][] = [
  ["traffic_down", "Трафик упал"], ["traffic_up", "Трафик вырос"], ["imp_down", "Показы упали"], ["imp_up", "Показы выросли"],
  ["rev_down", "Доход упал"], ["rpm_down", "RPM упал"], ["rev_up", "Доход вырос"],
  ["pins_out", "Пины кончились"], ["pins_soon", "Пины скоро кончатся"], ["upload", "Заливка"], ["data", "Данные"], ["manual", "Своя задача"],
];

const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const dom = (s: string | null | undefined) => (s || "").toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/.*$/, "").trim();
const dm = (s: string) => `${s.slice(8, 10)}.${s.slice(5, 7)}`;
const round2 = (n: number) => Math.round(n * 100) / 100;

/** d — последний день, dp — тот же день недели неделей раньше; w / wp — 7 дней и предыдущие 7; m / mp — 30 дней и предыдущие 30. null — данных нет. */
export type Cmp = { d: number | null; dp: number | null; w: number | null; wp: number | null; m: number | null; mp: number | null };
/** fact — сколько пинов реально вышло в Pinterest (null — ещё не сверено), short — потеря больше 10% (итоговая сверка). */
export type UpDay = { day: string; state: "ok" | "fail" | "wait" | "skip" | "none"; pins: number; text: string; fact?: number | null; factFinal?: boolean; short?: boolean };
export type CrmSite = {
  site: string; team: string; kind: string;
  visits: Cmp; pinVisits: Cmp; clicks: Cmp; impressions: Cmp; revenue: Cmp; rpm: Cmp;
  /** Знаменатель RPM (визиты Ezoic или просмотры AdSense) — чтобы считать общий RPM по нескольким сайтам. */
  den: Cmp;
  /** Последние дни каждого источника у этого сайта ("" — источника нет). */
  mDay: string; pDay: string; rDay: string;
  /** Знаменатель RPM: v — визиты Ezoic, p — просмотры AdSense, "" — нет. */
  rpmBy: "v" | "p" | "";
  up: UpDay[]; upLast: string; profile: boolean; inPins: boolean;
  until: string; stock: number | null;
  /** Первый день, когда по сайту появились показы Pinterest или визиты ("" — данных нет); fresh — это было не раньше 60 дней назад. */
  since: string; fresh: boolean;
  /** Сайт заморожен в «Проектах»: данные собираются, сигналов и уведомлений по нему нет. */
  frozen?: boolean;
  /** Визиты (Метрика) и доход по дням за 30 дней до последнего дня Метрики команды — для графика. */
  sVisits: number[]; sRevenue: number[];
  /** Для графиков карточки: клики Pinterest за 30 дней до pDay сайта; доход по сетям (ezoic / adsense / mediavine) за 30 дней до дня дохода команды; vEnd / rEnd — последние дни рядов визитов и дохода. */
  sClicks: number[]; sRevBy: Record<string, number[]>; vEnd: string; rEnd: string;
  /** Все показатели по дням на одной оси — для панели в карточке сайта. */
  dash?: CrmDash;
};
/**
 * Ряды по дням на общей оси: n дней, последний — end (самый свежий день любого источника у сайта). null — за этот день данных нет.
 * Ключи: v визиты, pv визиты с Pinterest (Метрика); im показы, oc клики на сайт, pc клики по пину, sv сохранения, en вовлечения (Pinterest);
 * rev доход всего, rev_<сеть> доход сети.
 */
export type CrmDash = { end: string; n: number; m: Record<string, (number | null)[]> };
const DASH_DAYS = 60;
export type CrmSignal = { sev: "bad" | "warn" | "good"; group: "traffic" | "revenue" | "upload" | "pins" | "data"; type: string; site: string; team: string; text: string; score: number };
export type CrmTeam = { slug: string; name: string; sites: number; mDay: string; rDay: string; pDay: string; hasMetrika: boolean; hasRevenue: boolean };
/** Общий трафик кластера статей на сайте (Метрика, страницы входа): все статьи кластера старше 3 дней, без порога по визитам. */
export type CrmCluster = { team: string; site: string; kind: string; key: string; title: string; total: number; pages: number; young: number; v7: number; p7: number; d1: number; pd1: number;
  /** pub — опубликовано статей, pinned — из них с пинами; last — дата последней статьи; traffic — есть ли данные Метрики по страницам сайта. */
  pub: number; pinned: number; last: string; traffic: boolean;
  /** copy — сколько из pub пришли из мешапа (показывается «(М)»); у старых снимков поля нет. */
  copy?: number };
export type CrmData = { at: string; today: string; teams: CrmTeam[]; sites: CrmSite[]; signals: CrmSignal[]; clusters: CrmCluster[] };

const KIND: Record<string, string> = { women: "женские", decor: "декор", food: "кулинария" };
type Series = Map<string, number>;
const sum = (s: Series | undefined, end: string, n: number): number | null => {
  if (!s || !s.size || !end) return null;
  let t = 0; for (let i = 0; i < n; i++) t += s.get(addDays(end, -i)) ?? 0; return t;
};
const NONE: Cmp = { d: null, dp: null, w: null, wp: null, m: null, mp: null };
const cmpOf = (s: Series | undefined, end: string): Cmp => (!s?.size || !end ? NONE : {
  d: s.get(end) ?? 0, dp: s.get(addDays(end, -7)) ?? 0,
  w: sum(s, end, 7), wp: sum(s, addDays(end, -7), 7), m: sum(s, end, 30), mp: sum(s, addDays(end, -30), 30),
});
/** Изменение в процентах; null — сравнивать не с чем. */
export const pct = (cur: number | null, prev: number | null): number | null => (cur == null || prev == null || prev <= 0 ? null : Math.round(((cur - prev) / prev) * 100));

async function buildTeam(slug: string, today: string): Promise<{ team: CrmTeam; sites: CrmSite[]; clusters: CrmCluster[] } | null> {
  const team = await prisma.team.findUnique({ where: { slug }, select: { id: true, name: true } });
  if (!team) return null;
  const from = addDays(today, -70);
  const weeks = await urlWeeks(slug);
  const first = new Map((await prisma.prjStatDay.groupBy({ by: ["site"], where: { teamId: team.id, OR: [{ visits: { gt: 0 } }, { impressions: { gt: 0 } }] }, _min: { day: true } })).map((r) => [r.site, r._min.day ?? ""]));
  const [grid, stat, rev, pinSites, access] = await Promise.all([
    collectGrid(slug, today, weeks),
    prisma.prjStatDay.findMany({ where: { teamId: team.id, day: { gte: from } }, select: { source: true, site: true, day: true, estimate: true, visits: true, pinVisits: true, outboundClicks: true, impressions: true, pinClicks: true, saves: true, engagements: true } }),
    prisma.prjRevStat.findMany({ where: { teamId: team.id, day: { gte: from } }, select: { source: true, site: true, day: true, revenue: true, visits: true, pageviews: true } }),
    prisma.pinSite.findMany({ where: { teamId: team.id }, select: { id: true, name: true, wpConnectionId: true } }),
    prisma.siteAccess.findMany({ where: { teamId: team.id }, select: { id: true, baseUrl: true, name: true } }),
  ]);
  // Ряды по сайтам.
  type S = { pcl: Series; sv: Series; en: Series; v: Series; pv: Series; c: Series; im: Series; r: Series; ez: Series; ad: Series; rs: Map<string, Series>; mDay: string; pDay: string; rDay: string };
  const by = new Map<string, S>();
  const get = (site: string) => by.get(site) ?? by.set(site, { pcl: new Map(), sv: new Map(), en: new Map(), v: new Map(), pv: new Map(), c: new Map(), im: new Map(), r: new Map(), ez: new Map(), ad: new Map(), rs: new Map(), mDay: "", pDay: "", rDay: "" }).get(site)!;
  const add = (s: Series, day: string, n: number) => s.set(day, (s.get(day) ?? 0) + n);
  for (const r of stat) {
    const s = get(dom(r.site));
    if (r.source === "metrika") { if (r.visits != null) s.v.set(r.day, r.visits); if (r.pinVisits != null) s.pv.set(r.day, r.pinVisits); if (r.day > s.mDay) s.mDay = r.day; }
    else if (!r.estimate) { if (r.outboundClicks != null) s.c.set(r.day, r.outboundClicks); if (r.impressions != null) s.im.set(r.day, r.impressions); if (r.pinClicks != null) s.pcl.set(r.day, r.pinClicks); if (r.saves != null) s.sv.set(r.day, r.saves); if (r.engagements != null) s.en.set(r.day, r.engagements); if (r.day > s.pDay) s.pDay = r.day; }
  }
  const lastBySource = new Map<string, string>();
  for (const r of rev) {
    const s = get(dom(r.site));
    add(s.r, r.day, r.revenue);
    add(s.rs.get(r.source) ?? s.rs.set(r.source, new Map()).get(r.source)!, r.day, r.revenue);
    if (r.source === "ezoic" || r.source === "mediavine") { if (r.visits != null) add(s.ez, r.day, r.visits); } else if (r.source !== "idealmedia" && r.pageviews != null) add(s.ad, r.day, r.pageviews);
    if (r.day > s.rDay) s.rDay = r.day;
    if (r.day > (lastBySource.get(r.source) ?? "")) lastBySource.set(r.source, r.day);
  }
  const dashOf = (s: S, end: string): CrmDash | undefined => {
    if (!end) return undefined;
    const days = Array.from({ length: DASH_DAYS }, (_, i) => addDays(end, i - (DASH_DAYS - 1)));
    const row = (x: Series, money = false) => days.map((d) => { const v = x.get(d); return v == null ? null : money ? round2(v) : v; });
    const m: CrmDash["m"] = {};
    const put = (k: string, x: Series, money = false) => { if (x.size) m[k] = row(x, money); };
    put("v", s.v); put("pv", s.pv); put("im", s.im); put("oc", s.c); put("pc", s.pcl); put("sv", s.sv); put("en", s.en); put("rev", s.r, true);
    for (const [src, x] of s.rs) put(`rev_${src}`, x, true);
    return Object.keys(m).length ? { end, n: DASH_DAYS, m } : undefined;
  };
  // Общие дни команды: Метрика — самый свежий; доход — день, до которого дошли все сети (Ezoic закрывает день позже AdSense).
  // Метрика собирается по аккаунтам по очереди: пока самый свежий день есть не у всех сайтов, у кого был предыдущий,
  // день считается недособранным и берётся предыдущий — иначе у недособранных сайтов выходит «0 визитов» и ложное «трафик упал».
  const mTop = [...by.values()].reduce((m, s) => (s.mDay > m ? s.mDay : m), "");
  const mHave = (d: string) => [...by.values()].filter((s) => s.v.has(d)).length;
  const mDay = mTop && mHave(mTop) < mHave(addDays(mTop, -1)) ? addDays(mTop, -1) : mTop;
  const rDay = [...lastBySource.values()].sort()[0] ?? "";
  const pDay = [...by.values()].reduce((m, s) => (s.pDay > m ? s.pDay : m), "");

  // Заливка: 7 дней до сегодня по доменам.
  const days = Array.from({ length: 7 }, (_, i) => addDays(today, i - 6));
  const accDom = new Map(access.map((a) => [a.id, dom(a.baseUrl) || dom(a.name)]));
  const siteDom = new Map(pinSites.map((p) => [p.id, (p.wpConnectionId && accDom.get(p.wpConnectionId)) || dom(p.name)]));
  const ids = pinSites.map((p) => p.id);
  const [accounts, uploads, tasks, items] = await Promise.all([
    prisma.uplAccount.findMany({ where: { pinSiteId: { in: ids } }, select: { pinSiteId: true, profileId: true } }),
    prisma.prjUpload.findMany({ where: { pinSiteId: { in: ids }, day: { gte: days[0] } }, select: { pinSiteId: true, day: true } }),
    prisma.uplTask.findMany({ where: { pinSiteId: { in: ids }, phase: "upload", day: { gte: days[0] } }, select: { pinSiteId: true, day: true, status: true, errorKind: true, error: true, rows: true, createdAt: true, finishedAt: true, result: true } }),
    prisma.pinRunItem.findMany({ where: { siteId: { in: ids }, scheduledAt: { gte: new Date(Date.parse(`${days[0]}T00:00:00Z`) - 2 * 86_400_000) }, status: "READY", moderation: "APPROVED" }, select: { siteId: true, scheduledAt: true, uploadedAt: true } }),
  ]);
  const profile = new Set(accounts.filter((a) => a.profileId).map((a) => siteDom.get(a.pinSiteId)!));
  const inPins = new Set(siteDom.values());
  const frozen = new Set((await prisma.prjCard.findMany({ where: { accessId: { in: access.map((a) => a.id) }, status: "PAUSED" }, select: { accessId: true } })).map((c) => accDom.get(c.accessId) ?? "").filter(Boolean));
  const upSet = new Set(uploads.map((u) => `${siteDom.get(u.pinSiteId)}|${u.day}`));
  type T = (typeof tasks)[number];
  const taskBy = new Map<string, T>();
  const at = (x: T) => (x.finishedAt ?? x.createdAt).getTime();
  const allBy = new Map<string, T[]>();
  for (const t of tasks) { const k = `${siteDom.get(t.pinSiteId)}|${t.day}`; (allBy.get(k) ?? allBy.set(k, []).get(k)!).push(t); const cur = taskBy.get(k); if (!cur || t.status === "DONE" || (cur.status !== "DONE" && at(t) >= at(cur))) taskBy.set(k, t); }
  const pinsBy = new Map<string, { total: number; done: number }>();
  for (const it of items) {
    if (!it.siteId || !it.scheduledAt) continue;
    const k = `${siteDom.get(it.siteId)}|${dayKey(it.scheduledAt, TZ)}`;
    const c = pinsBy.get(k) ?? pinsBy.set(k, { total: 0, done: 0 }).get(k)!;
    c.total++; if (it.uploadedAt) c.done++;
  }
  const upDays = (site: string): UpDay[] => days.map((day) => {
    const k = `${site}|${day}`; const t = taskBy.get(k); const p = pinsBy.get(k);
    if (upSet.has(k)) {
      const n = t?.status === "DONE" && t.rows ? t.rows : (p?.done ?? 0); const f = dayFact(allBy.get(k) ?? []);
      if (f && f.fact != null) return { day, state: "ok", pins: f.plan || n, text: `${f.fact}/${f.plan || n}`, fact: f.fact, factFinal: f.final, short: factShort(f) };
      return { day, state: "ok", pins: n, text: n ? `${n}` : "залито" };
    }
    if (!inPins.has(site)) return { day, state: "none", pins: 0, text: "—" };
    if (t && (t.status === "QUEUED" || t.status === "LEASED")) return { day, state: "wait", pins: 0, text: t.status === "LEASED" ? "заливается" : "в очереди" };
    if (t && t.status === "FAILED") return { day, state: "fail", pins: 0, text: UPLOAD_ERR_SHORT[(t.errorKind ?? "unknown") as keyof typeof UPLOAD_ERR_SHORT] ?? "ошибка" };
    if (t && t.status === "SKIPPED") {
      if (t.errorKind === "no_file" && /все пины дня уже залиты/.test(t.error ?? "")) return { day, state: "none", pins: 0, text: "уже залиты" };
      const bad = t.errorKind === "not_logged_in" || t.errorKind === "rate_limited";
      return { day, state: bad ? "fail" : "skip", pins: 0, text: UPLOAD_ERR_SHORT[(t.errorKind ?? "unknown") as keyof typeof UPLOAD_ERR_SHORT] ?? "пропуск" };
    }
    if (!p?.total) return { day, state: "none", pins: 0, text: "пинов нет" };
    if (!profile.has(site)) return { day, state: "skip", pins: 0, text: "нет профиля" };
    if (p.done >= p.total) return { day, state: "none", pins: 0, text: "уже залиты" };
    return day === today ? { day, state: "wait", pins: 0, text: "ещё не было" } : { day, state: "fail", pins: 0, text: "не запускалось" };
  });

  const gridBy = new Map(grid.map((g) => [g.domain, g]));
  const names = new Set<string>([...gridBy.keys(), ...by.keys(), ...inPins].filter(Boolean));
  const sites: CrmSite[] = [];
  for (const site of [...names].sort()) {
    const s = by.get(site); const g = gridBy.get(site);
    // Чужие адреса из AdSense: сайта нет в портале и дохода почти нет — не показываем (как на вкладке «Доходы»).
    if (!g && !inPins.has(site) && !(s && (s.v.size || s.c.size)) && (sum(s?.r, rDay, 60) ?? 0) < 1) continue;
    const den = s?.ez.size ? s.ez : s?.ad;
    const rv = cmpOf(s?.r, rDay), dn = cmpOf(den, rDay);
    const rpmOf = (r: number | null, d: number | null) => (r == null || !d ? null : round2((r / d) * 1000));
    const up = upDays(site);
    const until = g?.until ?? "";
    sites.push({
      site, team: slug, kind: g ? (KIND[g.kind] ?? g.kind) : "",
      visits: s?.v.size ? cmpOf(s.v, mDay) : NONE, pinVisits: s?.pv.size ? cmpOf(s.pv, mDay) : NONE,
      clicks: s?.c.size ? cmpOf(s.c, s.pDay) : NONE, impressions: s?.im.size ? cmpOf(s.im, s.pDay) : NONE,
      revenue: s?.r.size ? { d: rv.d == null ? null : round2(rv.d), dp: rv.dp == null ? null : round2(rv.dp), w: rv.w == null ? null : round2(rv.w), wp: rv.wp == null ? null : round2(rv.wp), m: rv.m == null ? null : round2(rv.m), mp: rv.mp == null ? null : round2(rv.mp) } : NONE,
      rpm: s?.r.size && den?.size ? { d: rpmOf(rv.d, dn.d), dp: rpmOf(rv.dp, dn.dp), w: rpmOf(rv.w, dn.w), wp: rpmOf(rv.wp, dn.wp), m: rpmOf(rv.m, dn.m), mp: rpmOf(rv.mp, dn.mp) } : NONE,
      den: s?.r.size && den?.size ? dn : NONE,
      mDay: s?.mDay ?? "", pDay: s?.pDay ?? "", rDay: s?.rDay ?? "", rpmBy: s?.ez.size ? "v" : s?.ad.size ? "p" : "",
      up, upLast: g?.uploadLast ?? [...up].reverse().find((u) => u.state === "ok")?.day ?? "", profile: profile.has(site), inPins: inPins.has(site),
      until, stock: until ? Math.round((Date.parse(`${until}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000) : null,
      since: first.get(site) ?? "", fresh: !!first.get(site) && first.get(site)! >= addDays(today, -CRM_RULES.newDays), frozen: frozen.has(site),
      sVisits: mDay && s?.v.size ? Array.from({ length: 30 }, (_, i) => s.v.get(addDays(mDay, i - 29)) ?? 0) : [],
      sRevenue: rDay && s?.r.size ? Array.from({ length: 30 }, (_, i) => round2(s.r.get(addDays(rDay, i - 29)) ?? 0)) : [],
      sClicks: s?.pDay && s.c.size ? Array.from({ length: 30 }, (_, i) => s.c.get(addDays(s.pDay, i - 29)) ?? 0) : [],
      sRevBy: rDay && s?.rs.size ? Object.fromEntries([...s.rs].map(([src, m]) => [src, Array.from({ length: 30 }, (_, i) => round2(m.get(addDays(rDay, i - 29)) ?? 0))])) : {},
      vEnd: mDay, rEnd: rDay,
      dash: s ? dashOf(s, [s.mDay, s.pDay, s.rDay].sort().pop() ?? "") : undefined,
    });
  }
  const clusters: CrmCluster[] = [];
  for (const g of grid) {
    const kind = KIND[g.kind] ?? g.kind;
    for (const [key, c] of Object.entries(g.clusters)) {
      if (!c || isHiddenCluster(key)) continue; const t = c.traffic;
      clusters.push({ team: slug, site: g.domain, kind, key, title: clusterTitle(key), total: c.total, pub: c.pub, copy: c.copy ?? 0, pinned: c.pinned, last: c.lastAt ?? "", traffic: !!t, pages: t?.n ?? 0, young: t?.young ?? 0, v7: t?.v7 ?? 0, p7: t?.p7 ?? 0, d1: t?.d1 ?? 0, pd1: t?.pd1 ?? 0 });
    }
    if (g.old?.traffic) clusters.push({ team: slug, site: g.domain, kind, key: "old", title: "СТАРЫЕ СТАТЬИ", total: g.old.pages, pub: g.old.pages, pinned: g.old.pages, last: "", traffic: true, pages: g.old.traffic.n, young: g.old.traffic.young, v7: g.old.traffic.v7, p7: g.old.traffic.p7, d1: g.old.traffic.d1, pd1: g.old.traffic.pd1 });
  }
  return { team: { slug, name: team.name, sites: sites.length, mDay, rDay, pDay, hasMetrika: !!mDay, hasRevenue: !!rDay }, sites, clusters };
}

/** Сигналы: что требует внимания. score — для сортировки внутри важности (больше — выше). */
export function crmSignals(sites: CrmSite[], teams: CrmTeam[], today: string): CrmSignal[] {
  const R = CRM_RULES; const out: CrmSignal[] = [];
  const tm = new Map(teams.map((t) => [t.slug, t]));
  const yesterday = addDays(today, -1);
  const fmt = (n: number) => n.toLocaleString("ru-RU");
  const usd = (n: number) => `$${n.toFixed(2)}`;
  const sign = (p: number) => `${p > 0 ? "+" : "−"}${Math.abs(p)}%`;
  for (const s of sites) {
    if (s.frozen) continue;
    const push = (sev: CrmSignal["sev"], group: CrmSignal["group"], type: string, text: string, score: number) => out.push({ sev, group, type, site: s.site, team: s.team, text, score });
    // Трафик: день к тому же дню недели и 7 дней к предыдущим 7 — одним сигналом на сайт.
    const dv = pct(s.visits.d, s.visits.dp), wv = pct(s.visits.w, s.visits.wp);
    const dayHit = dv != null && (s.visits.dp ?? 0) >= R.dayMin && Math.abs(dv) >= R.dayPct;
    const weekHit = wv != null && (s.visits.wp ?? 0) >= R.weekMin && Math.abs(wv) >= R.weekPct;
    if (dayHit || weekHit) {
      const day = tm.get(s.team)?.mDay ?? "";
      const lead = dayHit ? dv! : wv!;
      const parts = [
        dv != null ? `за ${dm(day)}: ${fmt(s.visits.d!)} против ${fmt(s.visits.dp!)} неделей раньше (${sign(dv)})` : "",
        wv != null ? `за 7 дней: ${fmt(s.visits.w!)} против ${fmt(s.visits.wp!)} (${sign(wv)})` : "",
      ].filter(Boolean);
      push(lead < 0 ? "bad" : "good", "traffic", lead < 0 ? "traffic_down" : "traffic_up", `визиты ${parts.join("; ")}`, Math.max(Math.abs((s.visits.d ?? 0) - (s.visits.dp ?? 0)), Math.abs((s.visits.w ?? 0) - (s.visits.wp ?? 0)) / 7));
    }
    // Показы Pinterest: 7 закрытых дней к предыдущим 7 (ранний признак: показы меняются раньше визитов).
    const di = pct(s.impressions.w, s.impressions.wp);
    if (di != null && (s.impressions.wp ?? 0) >= R.impMin && Math.abs(di) >= R.impPct) {
      const dc = pct(s.clicks.w, s.clicks.wp);
      push(di < 0 ? "warn" : "good", "traffic", di < 0 ? "imp_down" : "imp_up", `показы Pinterest за 7 дней по ${dm(s.pDay)}: ${fmt(s.impressions.w!)} против ${fmt(s.impressions.wp!)} (${sign(di)})${dc == null ? "" : `; клики на сайт ${fmt(s.clicks.w!)} против ${fmt(s.clicks.wp!)} (${sign(dc)})`}`, Math.abs((s.impressions.w ?? 0) - (s.impressions.wp ?? 0)) / 1000);
    }
    // Доход и RPM за 7 дней: что именно просело.
    const dr = pct(s.revenue.w, s.revenue.wp), drpm = pct(s.rpm.w, s.rpm.wp);
    if (dr != null && (s.revenue.wp ?? 0) >= R.revMin) {
      const lost = (s.revenue.wp ?? 0) - (s.revenue.w ?? 0);
      // В каждом сигнале по доходу — обе причины с числами: трафик (визиты по счёту рекламной сети) и RPM.
      const dd = pct(s.den.w, s.den.wp);
      const word = (p: number | null, f: string) => (p == null ? "нет данных" : Math.abs(p) < 5 ? `без изменений${f}` : p > 0 ? `вырос${f}` : `упал${f}`);
      const revLine = `доход за 7 дней ${usd(s.revenue.w!)} против ${usd(s.revenue.wp!)} (${sign(dr)})`;
      const trafLine = `трафик ${word(dd, "")}: ${s.den.w == null ? "—" : fmt(s.den.w)} против ${s.den.wp == null ? "—" : fmt(s.den.wp)}${dd == null ? "" : ` (${sign(dd)})`}`;
      const rpmLine = `RPM ${word(drpm, "")}: ${s.rpm.w == null ? "—" : usd(s.rpm.w)} против ${s.rpm.wp == null ? "—" : usd(s.rpm.wp)}${drpm == null ? "" : ` (${sign(drpm)})`}`;
      const full = `${revLine}; ${trafLine}; ${rpmLine}`;
      const flat = dd == null ? (wv == null || Math.abs(wv) <= R.flatPct) : Math.abs(dd) <= R.flatPct;
      if (drpm != null && drpm <= -R.rpmPct && flat) push("bad", "revenue", "rpm_down", `трафик держится, а RPM упал. ${full}`, lost * 3);
      else if (dr <= -R.revPct) push("bad", "revenue", "rev_down", full, lost);
      else if (drpm != null && drpm <= -R.rpmPct) push("warn", "revenue", "rpm_down", `RPM упал, доход вытянул трафик. ${full}`, lost);
      else if (dr >= R.revPct) push("good", "revenue", "rev_up", full, -lost);
    }
    // Заливка: вчера и позавчера.
    const y = s.up.find((u) => u.day === yesterday), y2 = s.up.find((u) => u.day === addDays(today, -2));
    if (y?.state === "fail") push(y2?.state === "fail" ? "bad" : "warn", "upload", "upload", `${y2?.state === "fail" ? "заливки нет 2 дня" : "вчера не залито"}: ${y.text}`, y2?.state === "fail" ? 2 : 1);
    else if (y?.state === "skip" && y.text === "нет профиля") push("warn", "upload", "upload", "пины есть, а профиля Dolphin нет — заливать некуда", 0.5);
    // План/факт: Pinterest принял файл, но создал заметно меньше пинов (lib/uploader/fact.ts).
    const sh = [y, y2].find((u) => u?.short);
    if (sh) push("warn", "upload", "upload", `Pinterest создал ${sh.fact} из ${sh.pins} пинов (${dm(sh.day)}) — остальные не вышли; заливать ночью`, 1);
    // Запас пинов: кончились и скоро кончатся — разные типы.
    if (s.stock != null && s.stock < R.stockDays && s.inPins && s.up.some((u) => u.state === "ok")) {
      if (s.stock < 0) push("bad", "pins", "pins_out", `пины закончились ${dm(s.until)}`, R.stockDays - s.stock);
      else push(s.stock <= 2 ? "bad" : "warn", "pins", "pins_soon", `пины расписаны до ${dm(s.until)} — запас ${s.stock} дн.`, R.stockDays - s.stock);
    }
  }
  // Данные: источник отстал.
  for (const t of teams) {
    if (t.hasMetrika && t.mDay < yesterday) out.push({ sev: "warn", group: "data", type: "data", site: "metrika", team: t.slug, text: `Метрика ${t.name} собрана только до ${dm(t.mDay)}`, score: 1 });
    if (t.pDay && t.pDay < addDays(today, -R.pinLagDays)) out.push({ sev: "warn", group: "data", type: "data", site: "pinterest", team: t.slug, text: `Pinterest ${t.name} отдал данные только до ${dm(t.pDay)}`, score: 1 });
  }
  const sevN = { bad: 0, warn: 1, good: 2 };
  return out.sort((a, b) => sevN[a.sev] - sevN[b.sev] || b.score - a.score);
}

export async function buildCrm(): Promise<CrmData> {
  const today = new Date().toLocaleDateString("en-CA", { timeZone: process.env.SHEETS_TZ || "Europe/Kyiv" });
  const teams: CrmTeam[] = []; const sites: CrmSite[] = []; const clusters: CrmCluster[] = [];
  for (const slug of CRM_TEAMS) { const r = await buildTeam(slug, today); if (r) { teams.push(r.team); sites.push(...r.sites); clusters.push(...r.clusters); } }
  const signals = crmSignals(sites, teams, today);
  const slugOf = new Map((await prisma.team.findMany({ select: { id: true, slug: true } })).map((t) => [t.id, t.slug]));
  for (const a of await prisma.prjRevAccount.findMany({ where: { lastError: { not: null } }, select: { source: true, label: true, teamId: true, lastError: true } })) {
    if (/не собраны/.test(a.lastError ?? "")) continue;
    signals.unshift({ sev: "bad", group: "data", type: "data", site: `${a.source}:${a.label}`.slice(0, 150), team: slugOf.get(a.teamId) ?? "", text: `доходы «${a.label}» не собираются: ${a.lastError}`, score: 50 });
  }
  return { at: new Date().toISOString(), today, teams, sites, signals, clusters };
}

export async function crmTick(): Promise<{ sites: number; signals: number }> {
  const data = await buildCrm();
  const json = JSON.stringify(data);
  await prisma.prjTplResult.upsert({ where: { scope: CRM_SCOPE }, create: { scope: CRM_SCOPE, json }, update: { json } });
  await syncSignals(data.signals, data.today);
  return { sites: data.sites.length, signals: data.signals.length };
}

export async function loadCrm(): Promise<CrmData | null> {
  const r = await prisma.prjTplResult.findUnique({ where: { scope: CRM_SCOPE } });
  return r ? (JSON.parse(r.json) as CrmData) : null;
}

/** Запись уведомления для экранов. site у сигналов типа «data» — имя источника, а не сайт. */
export type CrmNote = { id: string; team: string; site: string; type: string; sev: string; text: string; active: boolean; state: string; until: string; note: string; kind: string; steps: string[]; firstAt: string; lastAt: string; stateAt: string };

/**
 * Свежие сигналы → таблица уведомлений. Уведомление не исчезает само: «новое» и «в задаче» лежат, пока владелец не решит (даже если причина прошла —
 * тогда active = false и текст остаётся последним). «Пропущенное» скрыто, пока горит; когда причина прошла — запись удаляется, и при повторе придёт заново.
 * «Позже» возвращается в новые в свой день, если ещё горит.
 */
export async function syncSignals(signals: CrmSignal[], today: string): Promise<void> {
  const rows = await prisma.prjCrmSignal.findMany({ where: { type: { not: "manual" } }, select: { id: true, key: true, state: true, until: true, active: true, firstAt: true } });
  const byKey = new Map(rows.map((r) => [r.key, r]));
  const now = new Date(); const seen = new Set<string>();
  for (const s of signals) {
    const key = `${s.team}|${s.site}|${s.type}`.slice(0, 255); seen.add(key);
    const old = byKey.get(key);
    if (!old) { await prisma.prjCrmSignal.create({ data: { key, team: s.team, site: s.site, type: s.type, sev: s.sev, text: s.text, score: s.score } }); continue; }
    if (old.state === "done") continue;
    const wake = old.state === "later" && (old.until ?? "") <= today;
    await prisma.prjCrmSignal.update({ where: { id: old.id }, data: { sev: s.sev, text: s.text, score: s.score, active: true, lastAt: now, ...(wake ? { state: "new", until: null } : {}) } });
  }
  for (const r of rows) {
    if (seen.has(r.key)) continue;
    // Уведомление, к которому не прикасались и чья причина исчезла меньше чем за 3 часа, — всплеск недособранных данных: убираем совсем.
    const blip = r.state === "new" && now.getTime() - r.firstAt.getTime() < 3 * 3_600_000;
    if (r.state === "skipped" || r.state === "later" || blip) await prisma.prjCrmSignal.delete({ where: { id: r.id } });
    else if (r.active && r.state !== "done") await prisma.prjCrmSignal.update({ where: { id: r.id }, data: { active: false } });
  }
}

export async function loadNotes(states: string[]): Promise<CrmNote[]> {
  const rows = await prisma.prjCrmSignal.findMany({ where: { state: { in: states } }, orderBy: [{ score: "desc" }] });
  const iso = (d: Date | null) => (d ? d.toISOString() : "");
  return rows.map((r) => ({ id: r.id, team: r.team, site: r.site, type: r.type, sev: r.sev, text: r.text, active: r.active, state: r.state, until: r.until ?? "", note: r.note ?? "", kind: r.kind ?? (r.type.startsWith("rev_") || r.type.startsWith("rpm_") ? "revenue" : "traffic"), steps: (r.steps ?? "").split(",").filter(Boolean), firstAt: iso(r.firstAt), lastAt: iso(r.lastAt), stateAt: iso(r.stateAt) }));
}
