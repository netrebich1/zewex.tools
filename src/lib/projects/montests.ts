/**
 * «CRM Pinterest → Тесты»: журнал тестов по монетизации (PrjMonTest) с цифрами «до» и «после».
 * Группа = сайт + день правки: если в один день на сайте несколько правок, результат у них общий (разделить их нельзя).
 * «До» — 30 дней перед днём правки, «после» — первые 14 дней после него (день правки не считается). Берутся только дни,
 * за которые Ezoic уже отдал визиты. Все «$ на 1000» — доход на 1000 визитов по счёту Ezoic; AdSense — весь доход сайта в AdSense.
 * Контрольные сайты (network = control) рекламу не меняли: их изменение показывает сезон, с ним и сравниваем.
 */
import { prisma } from "@/lib/db";

export const MON_BASE_DAYS = 30;
export const MON_AFTER_DAYS = 14;

export type MonSum = { days: number; visits: number; ez: number; ads: number };
export type MonRate = { days: number; visits: number; ez: number; ads: number; total: number };
export type MonTest = { num: number; day: string; network: string; title: string; before: string | null; after: string | null; verify: string | null; rollback: string | null; checkDay: string | null; result: string | null };
export type MonGroup = { site: string; day: string; control: boolean; tests: MonTest[]; base: MonRate | null; aft: MonRate | null; frozen: boolean; pct: number | null; net: number | null; checkDay: string | null };
export type MonData = { groups: MonGroup[]; controls: MonGroup[]; controlPct: number | null; lastDay: string };

export const monAddDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const dom = (s: string) => s.toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/.*$/, "");
const rate = (s: MonSum | null): MonRate | null => {
  if (!s || s.visits <= 0 || s.days <= 0) return null;
  const ez = (s.ez / s.visits) * 1000, ads = (s.ads / s.visits) * 1000;
  return { days: s.days, visits: s.visits, ez, ads, total: ez + ads };
};

/** Суммы по дням сайта за окно [from, to]: считаются только дни, где Ezoic отдал визиты. */
export async function monWindow(site: string, from: string, to: string): Promise<MonSum> {
  const rows = await prisma.prjRevStat.findMany({ where: { site: { in: [site, `www.${site}`] }, day: { gte: from, lte: to } }, select: { source: true, day: true, revenue: true, visits: true } });
  const vis = new Map<string, number>(), ez = new Map<string, number>(), ads = new Map<string, number>();
  for (const r of rows) {
    if (r.source === "ezoic") { vis.set(r.day, (vis.get(r.day) ?? 0) + (r.visits ?? 0)); ez.set(r.day, (ez.get(r.day) ?? 0) + r.revenue); }
    else if (r.source === "adsense") ads.set(r.day, (ads.get(r.day) ?? 0) + r.revenue);
  }
  const out: MonSum = { days: 0, visits: 0, ez: 0, ads: 0 };
  for (const [day, v] of vis) { if (v <= 0) continue; out.days++; out.visits += v; out.ez += ez.get(day) ?? 0; out.ads += ads.get(day) ?? 0; }
  return out;
}
export const monBase = (site: string, day: string) => monWindow(site, monAddDays(day, -MON_BASE_DAYS), monAddDays(day, -1));
export const monAfter = (site: string, day: string) => monWindow(site, monAddDays(day, 1), monAddDays(day, MON_AFTER_DAYS));

export async function loadMonTests(): Promise<MonData> {
  const rows = await prisma.prjMonTest.findMany({ orderBy: { num: "asc" } });
  const map = new Map<string, typeof rows>();
  for (const r of rows) { const k = `${dom(r.site)}|${r.day}|${r.network === "control" ? "c" : "t"}`; map.set(k, [...(map.get(k) ?? []), r]); }
  const all: MonGroup[] = [];
  for (const list of map.values()) {
    const f = list[0], site = dom(f.site);
    const b = list.find((x) => x.baseVisits != null);
    const base = rate(b ? { days: b.baseDays ?? MON_BASE_DAYS, visits: b.baseVisits ?? 0, ez: b.baseEz ?? 0, ads: b.baseAds ?? 0 } : await monBase(site, f.day));
    const a = list.find((x) => x.aftVisits != null);
    const aft = rate(a ? { days: a.aftDays ?? MON_AFTER_DAYS, visits: a.aftVisits ?? 0, ez: a.aftEz ?? 0, ads: a.aftAds ?? 0 } : await monAfter(site, f.day));
    all.push({
      site, day: f.day, control: f.network === "control", frozen: !!a, base, aft,
      tests: list.map((x) => ({ num: x.num, day: x.day, network: x.network, title: x.title, before: x.before, after: x.after, verify: x.verify, rollback: x.rollback, checkDay: x.checkDay, result: x.result })),
      pct: base && aft ? (aft.total / base.total - 1) * 100 : null, net: null,
      checkDay: list.map((x) => x.checkDay).filter(Boolean).sort()[0] ?? null,
    });
  }
  const controls = all.filter((g) => g.control), cp = controls.map((g) => g.pct).filter((x): x is number => x != null);
  const controlPct = cp.length ? cp.reduce((s, x) => s + x, 0) / cp.length : null;
  const groups = all.filter((g) => !g.control).sort((x, y) => y.day.localeCompare(x.day) || x.tests[0].num - y.tests[0].num);
  for (const g of groups) g.net = g.pct != null && controlPct != null ? g.pct - controlPct : null;
  const last = await prisma.prjRevStat.aggregate({ where: { source: "ezoic", visits: { gt: 0 } }, _max: { day: true } });
  return { groups, controls, controlPct, lastDay: last._max.day ?? "" };
}
