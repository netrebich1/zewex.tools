/**
 * Выгрузка дневника «Здоровье» для разбора в сессии Claude на компьютере владельца.
 *   npx tsx scripts/health/export.ts [дней=14] [--history]
 * Печатает один JSON: дни (еда, вес, добавки, заметки, Whoop), цели, прошлые разборы.
 * --history добавляет сводку по месяцам за всё время и все взвешивания.
 */
import { prisma } from "@/lib/db";

const addDays = (d: string, n: number) => new Date(new Date(d + "T00:00:00Z").getTime() + n * 86_400_000).toISOString().slice(0, 10);
const r1 = (x: number | null | undefined) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 10) / 10);
const avg = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : NaN);
type Rec = Record<string, unknown>;
const obj = (v: unknown): Rec => (v && typeof v === "object" ? (v as Rec) : {});
const min = (ms: unknown) => (typeof ms === "number" ? Math.round(ms / 60_000) : null);

async function main() {
  const args = process.argv.slice(2);
  const days = Math.max(1, Math.min(400, Number(args.find((a) => /^\d+$/.test(a)) ?? 14)));
  const history = args.includes("--history");
  const s = await prisma.hlSettings.findUniqueOrThrow({ where: { id: "main" } });
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: s.tz || "Europe/Kyiv" }).format(new Date());
  const from = addDays(today, -(days - 1));

  const [entries, whoop, reports, body] = await Promise.all([
    prisma.hlEntry.findMany({ where: { day: { gte: from } }, orderBy: [{ day: "asc" }, { at: "asc" }] }),
    prisma.hlWhoop.findMany({ where: { day: { gte: from }, kind: { not: "body" } }, orderBy: { start: "asc" } }),
    prisma.hlReport.findMany({ orderBy: { createdAt: "desc" }, take: 8, select: { kind: true, day: true, title: true, body: true, goals: true, createdAt: true } }),
    prisma.hlWhoop.findFirst({ where: { kind: "body" }, orderBy: { day: "desc" }, select: { day: true, data: true } }),
  ]);

  const out: Rec[] = [];
  for (let d = from; d <= today; d = addDays(d, 1)) {
    const es = entries.filter((e) => e.day === d);
    const eats = es.filter((e) => e.kind === "food" || e.kind === "drink");
    const ws = whoop.filter((w) => w.day === d);
    const rec = ws.find((w) => w.kind === "recovery");
    const cyc = ws.find((w) => w.kind === "cycle");
    const sleeps = ws.filter((w) => w.kind === "sleep");
    const day: Rec = { day: d, weekday: new Date(d + "T12:00:00Z").toLocaleDateString("ru-RU", { weekday: "short", timeZone: "UTC" }) };
    if (eats.length) {
      day.food = {
        kcal: Math.round(eats.reduce((x, e) => x + (e.kcal ?? 0), 0)), protein: r1(eats.reduce((x, e) => x + (e.protein ?? 0), 0)),
        fat: r1(eats.reduce((x, e) => x + (e.fat ?? 0), 0)), carbs: r1(eats.reduce((x, e) => x + (e.carbs ?? 0), 0)),
        estimated: eats.filter((e) => e.estimate).length, imported: eats.some((e) => e.source === "import"),
        sugar: r1(eats.reduce((x, e) => x + (e.sugar ?? 0), 0)), fastCarbs: r1(eats.reduce((x, e) => x + (e.fastCarbs ?? 0), 0)), fiber: r1(eats.reduce((x, e) => x + (e.fiber ?? 0), 0)), satFat: r1(eats.reduce((x, e) => x + (e.satFat ?? 0), 0)), proteinFull: r1(eats.reduce((x, e) => x + (e.proteinFull ?? 0), 0)),
        kcalByQuality: { whole: Math.round(eats.filter((e) => e.quality === "whole").reduce((x, e) => x + (e.kcal ?? 0), 0)), processed: Math.round(eats.filter((e) => e.quality === "processed").reduce((x, e) => x + (e.kcal ?? 0), 0)), junk: Math.round(eats.filter((e) => e.quality === "junk").reduce((x, e) => x + (e.kcal ?? 0), 0)), notRated: Math.round(eats.filter((e) => !e.quality).reduce((x, e) => x + (e.kcal ?? 0), 0)) },
        items: eats.map((e) => ({ id: e.id, msgId: e.msgId, time: e.at.toISOString().slice(11, 16) + "Z", title: e.title, en: e.en, refName: e.refName, refKcal100: e.refKcal100, amount: e.amount, unit: e.unit, kcal: e.kcal, protein: e.protein, fat: e.fat, carbs: e.carbs, sugar: e.sugar, fastCarbs: e.fastCarbs, fiber: e.fiber, satFat: e.satFat, proteinFull: e.proteinFull, quality: e.quality, basis: e.basis, micro: e.micro, estimate: e.estimate, checked: e.checked, source: e.source, hasPhoto: !!e.photoId })),
      };
    }
    const weight = es.filter((e) => e.kind === "weight").pop();
    if (weight) day.weight = weight.amount;
    const sup = es.filter((e) => e.kind === "supplement").map((e) => [e.title, e.amount, e.unit].filter((x) => x != null).join(" "));
    if (sup.length) day.supplements = sup;
    const notes = es.filter((e) => e.kind === "note").map((e) => e.title);
    if (notes.length) day.notes = notes;
    const manual = es.filter((e) => e.kind === "workout").map((e) => ({ title: e.title, minutes: e.amount }));
    if (manual.length) day.workoutsManual = manual;
    if (rec) { const sc = obj(obj(rec.data).score); day.recovery = { percent: rec.recovery, hrv: r1(rec.hrv), rhr: rec.rhr, spo2: r1(sc.spo2_percentage as number), skinTemp: r1(sc.skin_temp_celsius as number) }; }
    if (cyc) day.cycle = { strain: r1(cyc.strain), kcal: cyc.kcal, avgHr: cyc.avgHr, maxHr: cyc.maxHr, finished: !!cyc.end };
    if (sleeps.length) {
      day.sleep = sleeps.map((sl) => {
        const sc = obj(obj(sl.data).score); const st = obj(sc.stage_summary); const need = obj(sc.sleep_needed);
        return {
          nap: sl.nap, start: sl.start.toISOString(), end: sl.end?.toISOString() ?? null, asleepMin: sl.sleepMin, performance: sl.sleepPerf,
          efficiency: r1(sc.sleep_efficiency_percentage as number), consistency: sc.sleep_consistency_percentage ?? null, respiratory: r1(sc.respiratory_rate as number),
          lightMin: min(st.total_light_sleep_time_milli), deepMin: min(st.total_slow_wave_sleep_time_milli), remMin: min(st.total_rem_sleep_time_milli), awakeMin: min(st.total_awake_time_milli),
          disturbances: st.disturbance_count ?? null, needMin: min((need.baseline_milli as number ?? 0) + (need.need_from_sleep_debt_milli as number ?? 0) + (need.need_from_recent_strain_milli as number ?? 0) + (need.need_from_recent_nap_milli as number ?? 0)),
        };
      });
    }
    const wo = ws.filter((w) => w.kind === "workout");
    if (wo.length) {
      day.workouts = wo.map((w) => {
        const z = obj(obj(obj(w.data).score).zone_durations);
        return { sport: w.sport, start: w.start.toISOString(), minutes: w.end ? Math.round((w.end.getTime() - w.start.getTime()) / 60_000) : null, strain: r1(w.strain), kcal: w.kcal, avgHr: w.avgHr, maxHr: w.maxHr, zonesMin: [z.zone_zero_milli, z.zone_one_milli, z.zone_two_milli, z.zone_three_milli, z.zone_four_milli, z.zone_five_milli].map(min) };
      });
    }
    out.push(day);
  }

  const result: Rec = {
    generatedAt: new Date().toISOString(), today, tz: s.tz, period: { from, to: today, days },
    goals: { kcal: s.kcalGoal, protein: s.proteinGoal, fat: s.fatGoal, carbs: s.carbsGoal, weight: s.weightGoal },
    whoop: { connected: !!s.whoopRefreshEnc, syncedAt: s.whoopSyncedAt, error: s.whoopError },
    body: body ? { day: body.day, ...obj(body.data) } : null,
    days: out,
    reports: reports.map((r) => ({ kind: r.kind, day: r.day, title: r.title, goals: r.goals, createdAt: r.createdAt, body: r.body.length > 2500 ? r.body.slice(0, 2500) + " …" : r.body })),
  };

  if (history) {
    const [allW, allE] = await Promise.all([
      prisma.hlWhoop.findMany({ where: { kind: { not: "body" } }, orderBy: { start: "asc" }, select: { kind: true, day: true, start: true, end: true, strain: true, recovery: true, hrv: true, rhr: true, sleepMin: true, sleepPerf: true, nap: true, sport: true, kcal: true, avgHr: true } }),
      prisma.hlEntry.findMany({ orderBy: [{ day: "asc" }, { at: "asc" }], select: { day: true, kind: true, title: true, amount: true, kcal: true, protein: true, fat: true, carbs: true, source: true } }),
    ]);
    const months = new Map<string, { rec: number[]; hrv: number[]; rhr: number[]; sleep: number[]; strain: number[]; kcal: number[]; days: Set<string>; sports: Map<string, { n: number; min: number; strain: number[]; kcal: number[] }> }>();
    const get = (m: string) => { let x = months.get(m); if (!x) { x = { rec: [], hrv: [], rhr: [], sleep: [], strain: [], kcal: [], days: new Set(), sports: new Map() }; months.set(m, x); } return x; };
    for (const w of allW) {
      const m = get(w.day.slice(0, 7));
      if (w.kind === "recovery" && w.recovery != null) { m.rec.push(w.recovery); if (w.hrv != null) m.hrv.push(w.hrv); if (w.rhr != null) m.rhr.push(w.rhr); }
      else if (w.kind === "sleep" && !w.nap && w.sleepMin != null) m.sleep.push(w.sleepMin);
      else if (w.kind === "cycle") { m.days.add(w.day); if (w.strain != null) m.strain.push(w.strain); if (w.kcal != null && w.end) m.kcal.push(w.kcal); }
      else if (w.kind === "workout") {
        const k = w.sport ?? "other"; let sp = m.sports.get(k); if (!sp) { sp = { n: 0, min: 0, strain: [], kcal: [] }; m.sports.set(k, sp); }
        sp.n++; if (w.end) sp.min += Math.round((w.end.getTime() - w.start.getTime()) / 60_000); if (w.strain != null) sp.strain.push(w.strain); if (w.kcal != null) sp.kcal.push(w.kcal);
      }
    }
    const eatDays = new Map<string, { kcal: number; protein: number; fat: number; carbs: number; imported: boolean; partial: boolean }>();
    for (const e of allE) {
      if (e.kind !== "food" && e.kind !== "drink") continue;
      let d = eatDays.get(e.day); if (!d) { d = { kcal: 0, protein: 0, fat: 0, carbs: 0, imported: false, partial: false }; eatDays.set(e.day, d); }
      d.kcal += e.kcal ?? 0; d.protein += e.protein ?? 0; d.fat += e.fat ?? 0; d.carbs += e.carbs ?? 0; if (e.source === "import") d.imported = true; if (/неполный/.test(e.title)) d.partial = true;
    }
    result.history = {
      whoopByMonth: [...months].sort().map(([month, m]) => ({
        month, daysWorn: m.days.size, recovery: r1(avg(m.rec)), hrv: r1(avg(m.hrv)), rhr: r1(avg(m.rhr)), sleepHours: r1(avg(m.sleep) / 60), dayStrain: r1(avg(m.strain)), dayKcal: Math.round(avg(m.kcal)) || null,
        sports: Object.fromEntries([...m.sports].map(([k, v]) => [k, { sessions: v.n, minutes: v.min, avgStrain: r1(avg(v.strain)), avgKcal: Math.round(avg(v.kcal)) || null }])),
      })),
      whoopDaily: allW.filter((w) => w.kind === "cycle").map((c) => {
        const rec = allW.find((w) => w.kind === "recovery" && w.day === c.day); const sl = allW.find((w) => w.kind === "sleep" && !w.nap && w.day === c.day);
        const sports = allW.filter((w) => w.kind === "workout" && w.day === c.day).map((w) => `${w.sport}:${w.end ? Math.round((w.end.getTime() - w.start.getTime()) / 60_000) : "?"}m/${r1(w.strain)}`);
        return [c.day, rec?.recovery ?? null, r1(rec?.hrv), rec?.rhr ?? null, sl?.sleepMin ?? null, r1(c.strain), c.end ? c.kcal : null, sports.join(",")];
      }),
      whoopDailyColumns: ["day", "recovery%", "hrv", "rhr", "sleepMin", "dayStrain", "dayKcal", "workouts sport:minutes/strain"],
      weights: allE.filter((e) => e.kind === "weight").map((e) => ({ day: e.day, kg: e.amount, source: e.source })),
      foodDays: [...eatDays].sort().map(([day, d]) => ({ day, kcal: Math.round(d.kcal), protein: r1(d.protein), fat: r1(d.fat), carbs: r1(d.carbs), imported: d.imported, partial: d.partial })),
    };
  }
  console.log(JSON.stringify(result));
}
main().catch((e) => { console.error(e); process.exit(1); }).finally(() => prisma.$disconnect());
