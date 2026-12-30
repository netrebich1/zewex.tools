import Link from "next/link";
import { prisma } from "@/lib/db";
import { requireHealth, hlSettings } from "@/lib/health/access";
import { addDays, isYmd, num, ymdIn } from "@/lib/health/day";
import { Card } from "@/components/ui";
import { Chart } from "@/components/health/Chart";
import { MICRO, MICRO_FOOD, QUALITY } from "@/lib/health/nutrients";

export const dynamic = "force-dynamic";

const PERIODS: [string, string, number][] = [["30", "30 дней", 30], ["90", "90 дней", 90], ["180", "Полгода", 180], ["all", "Всё время", 0]];
const SPORT: Record<string, string> = { tennis: "Теннис", walking: "Ходьба", "functional-fitness": "Силовая", powerlifting: "Силовая", weightlifting: "Силовая", elliptical: "Эллипс", running: "Бег", soccer: "Футбол", snowboarding: "Сноуборд", "hiking-rucking": "Поход", activity: "Активность" };
const GROUPS = ["Теннис", "Силовая", "Ходьба", "Другое"] as const;
const group = (sport: string | null) => { const n = SPORT[sport ?? ""]; return n === "Теннис" || n === "Силовая" || n === "Ходьба" ? n : "Другое"; };
// Цвета рядов: фиксированный порядок, одинаковый на всех графиках страницы.
const C = { blue: "#257de0", orange: "#f47230", aqua: "#00b894", yellow: "#f2a600", violet: "#6a4ce2", good: "#0aac23", warn: "#fbb315", crit: "#dc3c3d" };

type Rec = Record<string, unknown>;
const obj = (v: unknown): Rec => (v && typeof v === "object" ? (v as Rec) : {});
const n0 = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const avg = (a: (number | null | undefined)[]) => { const b = a.filter((x): x is number => x != null); return b.length ? b.reduce((x, y) => x + y, 0) / b.length : null; };
const sum = (a: (number | null | undefined)[]) => a.reduce<number>((x, y) => x + (y ?? 0), 0);
const dm = (d: string) => `${d.slice(8, 10)}.${d.slice(5, 7)}`;
const monday = (d: string) => { const t = new Date(d + "T00:00:00Z"); return addDays(d, -((t.getUTCDay() + 6) % 7)); };
const hm = (min: number | null) => (min == null ? "—" : `${Math.floor(min / 60)}:${String(Math.round(min % 60)).padStart(2, "0")}`);

type Day = {
  day: string; worn: boolean; recovery: number | null; hrv: number | null; rhr: number | null;
  sleepMin: number | null; deep: number | null; rem: number | null; light: number | null; needMin: number | null; perf: number | null;
  strain: number | null; out: number | null; workoutKcal: number; eaten: number | null; protein: number | null; partial: boolean; weight: number | null;
  minutes: Record<string, number>;
  /** Расход незавершённых суток на момент последнего сбора (сегодня) */
  outNow: number | null;
  wk: { name: string; min: number; kcal: number }[];
  /** Качество еды: есть ли оценка, граммы за день, калории по классам продуктов, микроэлементы (еда и добавки) */
  rated: boolean; sugar: number; fastC: number; fiber: number; satFat: number; protFull: number;
  q: Record<string, number>; micro: Record<string, number>;
  /** Откуда набралось: расход тренировок по видам, сахара и быстрые углеводы по продуктам, микроэлементы по продуктам и добавкам */
  kcalBy: Record<string, number>; sugarSrc: Record<string, number>; fastSrc: Record<string, number>; microSrc: Record<string, Record<string, number>>;
};
const add = (rec: Record<string, number>, k: string, v: number) => { if (v > 0) rec[k] = (rec[k] ?? 0) + v; };
const merge = (recs: Record<string, number>[]) => { const out: Record<string, number> = {}; for (const r of recs) for (const [k, v] of Object.entries(r)) add(out, k, v); return out; };
const top = (rec: Record<string, number>, n: number) => Object.entries(rec).sort((a, b) => b[1] - a[1]).slice(0, n);
const g1 = (v: number) => num(v, v < 10 ? 1 : 0);

/** Дашборд «Здоровья»: Whoop (восстановление, сон, нагрузка, расход), питание и вес за период. Только владелец раздела. */
export default async function HealthStats({ searchParams }: { searchParams: Promise<{ p?: string; mf?: string; mt?: string }> }) {
  await requireHealth();
  const s = await hlSettings();
  const sp = await searchParams;
  const period = PERIODS.find((x) => x[0] === sp.p) ?? PERIODS[1];
  const today = ymdIn(s.tz);
  const first = await prisma.hlWhoop.findFirst({ where: { kind: "cycle" }, orderBy: { day: "asc" }, select: { day: true } });
  const from = period[2] ? addDays(today, -(period[2] - 1)) : first?.day ?? addDays(today, -89);

  const [whoop, entries, allTime] = await Promise.all([
    prisma.hlWhoop.findMany({ where: { day: { gte: from }, kind: { not: "body" } }, orderBy: { start: "asc" } }),
    prisma.hlEntry.findMany({ where: { day: { gte: from }, kind: { in: ["food", "drink", "weight", "supplement"] } }, orderBy: { at: "asc" }, select: { day: true, kind: true, title: true, amount: true, kcal: true, protein: true, sugar: true, fastCarbs: true, fiber: true, satFat: true, proteinFull: true, quality: true, micro: true } }),
    // Вся история расхода: по ней считается личный уровень покоя.
    prisma.hlWhoop.findMany({ where: { kind: { in: ["cycle", "workout"] } }, select: { day: true, kind: true, kcal: true, end: true } }),
  ]);

  const days: Day[] = [];
  const map = new Map<string, Day>();
  for (let d = from; d <= today; d = addDays(d, 1)) {
    const x: Day = { day: d, worn: false, recovery: null, hrv: null, rhr: null, sleepMin: null, deep: null, rem: null, light: null, needMin: null, perf: null, strain: null, out: null, workoutKcal: 0, eaten: null, protein: null, partial: false, weight: null, minutes: {}, outNow: null, wk: [], rated: false, sugar: 0, fastC: 0, fiber: 0, satFat: 0, protFull: 0, q: {}, micro: {}, kcalBy: {}, sugarSrc: {}, fastSrc: {}, microSrc: {} };
    days.push(x); map.set(d, x);
  }
  for (const w of whoop) {
    const d = map.get(w.day);
    if (!d) continue;
    if (w.kind === "recovery") { d.recovery = w.recovery; d.hrv = w.hrv; d.rhr = w.rhr; }
    else if (w.kind === "cycle") { d.worn = true; d.strain = w.strain; if (w.end && (w.kcal ?? 0) > 0) d.out = w.kcal; else if (!w.end) d.outNow = w.kcal; }
    else if (w.kind === "sleep" && !w.nap && (w.sleepMin ?? 0) >= (d.sleepMin ?? 0)) {
      const sc = obj(obj(w.data).score), st = obj(sc.stage_summary), need = obj(sc.sleep_needed);
      const ms = (v: unknown) => { const x = n0(v); return x == null ? null : x / 60_000; };
      d.sleepMin = w.sleepMin; d.perf = w.sleepPerf;
      d.deep = ms(st.total_slow_wave_sleep_time_milli); d.rem = ms(st.total_rem_sleep_time_milli); d.light = ms(st.total_light_sleep_time_milli);
      d.needMin = ms((n0(need.baseline_milli) ?? 0) + (n0(need.need_from_sleep_debt_milli) ?? 0) + (n0(need.need_from_recent_strain_milli) ?? 0) + (n0(need.need_from_recent_nap_milli) ?? 0));
    } else if (w.kind === "workout") {
      const g = group(w.sport);
      d.minutes[g] = (d.minutes[g] ?? 0) + (w.end ? (w.end.getTime() - w.start.getTime()) / 60_000 : 0);
      d.workoutKcal += w.kcal ?? 0;
      add(d.kcalBy, g, w.kcal ?? 0);
      d.wk.push({ name: SPORT[w.sport ?? ""] ?? w.sport ?? "Тренировка", min: w.end ? Math.round((w.end.getTime() - w.start.getTime()) / 60_000) : 0, kcal: Math.round(w.kcal ?? 0) });
    }
  }
  const suppTitles = new Set<string>();
  for (const e of entries) {
    const d = map.get(e.day);
    if (!d) continue;
    const title = e.title.trim().toLowerCase();
    if (e.kind === "supplement") suppTitles.add(title);
    for (const [k, v] of Object.entries(obj(e.micro))) { const x = n0(v); if (x != null) { d.micro[k] = (d.micro[k] ?? 0) + x; add((d.microSrc[k] ??= {}), title, x); } }
    if (e.kind === "supplement") continue;
    if (e.kind !== "weight") {
      if (e.quality || e.sugar != null || e.fiber != null) d.rated = true;
      add(d.sugarSrc, title, e.sugar ?? 0); add(d.fastSrc, title, e.fastCarbs ?? 0);
      d.sugar += e.sugar ?? 0; d.fastC += e.fastCarbs ?? 0; d.fiber += e.fiber ?? 0; d.satFat += e.satFat ?? 0; d.protFull += e.proteinFull ?? 0;
      const qk = e.quality ?? "none"; d.q[qk] = (d.q[qk] ?? 0) + (e.kcal ?? 0);
    }
    if (e.kind === "weight") d.weight = e.amount;
    else { d.eaten = (d.eaten ?? 0) + (e.kcal ?? 0); d.protein = (d.protein ?? 0) + (e.protein ?? 0); if (/неполный/.test(e.title)) d.partial = true; }
  }

  // Уровень покоя: расход вне тренировок в самые спокойные 10 % завершённых суток за всю историю. Всё, что выше, считаем движением.
  const restAll = new Map<string, { out: number; wk: number }>();
  for (const w of allTime) {
    const x = restAll.get(w.day) ?? { out: 0, wk: 0 };
    if (w.kind === "cycle") { if (w.end && (w.kcal ?? 0) > 1200) x.out = w.kcal as number; } else x.wk += w.kcal ?? 0;
    restAll.set(w.day, x);
  }
  const restVals = [...restAll.values()].filter((x) => x.out > 0).map((x) => x.out - x.wk).sort((a, b) => a - b);
  const restBase = restVals.length >= 20 ? Math.round(restVals[Math.floor(restVals.length * 0.1)]) : null;
  const other = (d: Day) => (d.out == null ? null : Math.max(0, d.out - d.workoutKcal));
  const move = (d: Day) => { const o = other(d); return o == null || restBase == null ? null : Math.max(0, o - restBase); };
  const rest = (d: Day) => { const o = other(d); return o == null ? null : restBase == null ? o : Math.min(o, restBase); };
  const ratedDays = days.filter((d) => d.rated && d.day < today);
  // Микроэлементы за выбранные даты (mf–mt): тогда считаются все дни с оценкой в этих датах, включая сегодняшний.
  const mf = sp.mf && isYmd(sp.mf) ? sp.mf : null;
  const mt = sp.mt && isYmd(sp.mt) ? sp.mt : mf;
  const microPicked = mf != null && mt != null;
  const microDays = microPicked ? days.filter((d) => d.rated && d.day >= (mf as string) && d.day <= (mt as string)) : ratedDays;
  const microHref = (a?: string, b?: string) => `/health/stats?p=${period[0]}${a ? `&mf=${a}&mt=${b ?? a}` : ""}#micro`;
  const microQuick: [string, string | undefined, string | undefined][] = [["Весь период", undefined, undefined], ["Сегодня", today, today], ["Вчера", addDays(today, -1), addDays(today, -1)], ["Позавчера", addDays(today, -2), addDays(today, -2)], ["7 дней", addDays(today, -7), addDays(today, -1)]];
  const microLow = MICRO.filter((m) => !("limit" in m)).map((m) => { const v = microDays.length ? sum(microDays.map((d) => d.micro[m.key])) / microDays.length : 0; return { m, v, gap: m.norm - v }; }).filter((x) => microDays.length > 0 && x.v / x.m.norm < 0.9);
  // Подсказки графиков: откуда сахара и быстрые углеводы, сколько калорий ушло на тренировки.
  const srcNote = (name: string, rec: Record<string, number>) => { const t = top(rec, 5); const rest = Object.keys(rec).length - t.length; return t.length ? [`${name}:`, ...t.map(([k, v]) => `${k} — ${g1(v)} г`), ...(rest > 0 ? [`и ещё ${rest}`] : [])] : []; };
  const sugarAll = merge(days.filter((d) => d.rated).map((d) => d.sugarSrc)), fastAll = merge(days.filter((d) => d.rated).map((d) => d.fastSrc));
  const sugarTotal = sum(Object.values(sugarAll)), fastTotal = sum(Object.values(fastAll));
  const srcRows = top(merge([sugarAll, fastAll]), 100).map(([k]) => ({ title: k, sugar: sugarAll[k] ?? 0, fast: fastAll[k] ?? 0 })).sort((a, b) => b.fast + b.sugar - (a.fast + a.sugar)).slice(0, 10);

  // Короткий период — по дням, длинный — по неделям (средние; минуты тренировок — сумма).
  const weekly = days.length > 100;
  type Bucket = { label: string; items: Day[] };
  const buckets: Bucket[] = [];
  if (!weekly) for (const d of days) buckets.push({ label: dm(d.day), items: [d] });
  else for (const d of days) { const m = monday(d.day); const last = buckets[buckets.length - 1]; if (last && last.label === dm(m)) last.items.push(d); else buckets.push({ label: dm(m), items: [d] }); }
  const labels = buckets.map((b) => b.label);
  const pick = (f: (d: Day) => number | null) => buckets.map((b) => avg(b.items.map(f)));
  const recCol = (v: number | null) => (v == null ? null : v >= 67 ? C.good : v >= 34 ? C.warn : C.crit);
  const recs = pick((d) => d.recovery);
  // Сегодняшний день ещё не закончен: в средние и в баланс не идёт.
  const full = (d: Day) => (d.eaten != null && !d.partial && d.day < today ? d.eaten : null);

  const worn = days.filter((d) => d.worn);
  const tennisDays = days.filter((d) => d.minutes["Теннис"]);
  const lastWeight = [...days].reverse().find((d) => d.weight != null);
  const eatenAvg = avg(days.map(full));
  const outAvg = avg(days.map((d) => d.out));
  const workouts = whoop.filter((w) => w.kind === "workout").reverse().slice(0, 40);

  // Баланс по дням: последние 14 дней периода, свежие сверху.
  const balDays = days.slice(-14).reverse();
  const bal = (d: Day) => (full(d) != null && d.out != null ? (d.eaten as number) - d.out : null);
  const bal7 = days.slice(-8, -1).map(bal).filter((x): x is number => x != null);
  const verdict = (b: number) => (b > 100 ? "профицит" : b > -100 ? "около нуля" : b >= -300 ? "мягкий дефицит" : b >= -700 ? "рабочий дефицит" : "слишком большой дефицит");

  // Сводка по неделям — всегда, последние 12.
  const weeks = new Map<string, Day[]>();
  for (const d of days) { const m = monday(d.day); weeks.set(m, [...(weeks.get(m) ?? []), d]); }
  const weekRows = [...weeks].sort((a, b) => (a[0] < b[0] ? 1 : -1)).slice(0, 12);

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold">Здоровье: дашборд</h1>
          <p className="help">Whoop, питание и вес. {weekly ? "Длинный период показан по неделям (средние за неделю)." : "По дням."} Раздел виден только вам.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {PERIODS.map((p) => <Link key={p[0]} href={`/health/stats?p=${p[0]}`} className={p[0] === period[0] ? "btn-primary btn-sm" : "btn-ghost btn-sm"}>{p[1]}</Link>)}
          <Link href="/health" className="btn-ghost btn-sm">← Дневник</Link>
        </div>
      </div>

      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-8">
        <Tile label="Дней с браслетом" value={`${worn.length}`} sub={`из ${days.length}`} />
        <Tile label="Расход в день" value={outAvg == null ? "—" : num(outAvg)} sub="ккал, всего" />
        <Tile label="Съедено в день" value={eatenAvg == null ? "—" : num(eatenAvg)} sub={`ккал, ${days.filter((d) => full(d) != null).length} полн. дн.`} />
        <Tile label="Восстановление" value={avg(days.map((d) => d.recovery)) == null ? "—" : `${num(avg(days.map((d) => d.recovery)))}%`} sub="среднее" />
        <Tile label="Сон" value={hm(avg(days.map((d) => d.sleepMin)))} sub={`нужно ${hm(avg(days.map((d) => d.needMin)))}`} />
        <Tile label="Вариабельность" value={num(avg(days.map((d) => d.hrv)), 1)} sub={`мс · покой ${num(avg(days.map((d) => d.rhr)))}`} />
        <Tile label="Теннис" value={`${tennisDays.length}`} sub={`дн. · ${num(sum(tennisDays.map((d) => d.minutes["Теннис"])) / 60, 1)} ч`} />
        <Tile label="Вес" value={lastWeight ? `${num(lastWeight.weight, 1)}` : "—"} sub={lastWeight ? `кг, ${dm(lastWeight.day)}${s.weightGoal ? ` · цель ${num(s.weightGoal, 1)}` : ""}` : "нет записей"} />
      </div>

      <div className="mb-4">
        <Card title="Баланс по дням" description="Расход за сутки по Whoop против съеденного: тренировки, движение вне тренировок (расход сверх твоего уровня покоя) и покой. Минус — дефицит, плюс — профицит. Считается только для завершённых суток с полной записью еды.">
          {bal7.length > 0 && (
            <p className="mb-3 text-[13px]">За последние 7 завершённых дней посчитано дней: <b>{bal7.length}</b>. Сумма: <b className={sum(bal7) < 0 ? "text-ok" : "text-danger"}>{sum(bal7) > 0 ? "+" : "−"}{num(Math.abs(sum(bal7)))} ккал</b>, в среднем {sum(bal7) > 0 ? "+" : "−"}{num(Math.abs(sum(bal7) / bal7.length))} в день. По расчёту это около {num(Math.abs(sum(bal7)) / 7700, 2)} кг {sum(bal7) < 0 ? "жира в минус" : "в плюс"}.</p>
          )}
          <div className="overflow-x-auto">
            <table className="w-full text-[13px] tabular-nums">
              <thead><tr className="help text-left"><th className="py-1 pr-2 font-normal">День</th><th className="py-1 pr-2 text-right font-normal">Восст.</th><th className="py-1 pr-2 font-normal">Тренировки и активности</th><th className="py-1 pr-2 text-right font-normal">Тренировки</th><th className="py-1 pr-2 text-right font-normal">Движение</th><th className="py-1 pr-2 text-right font-normal">Покой</th><th className="py-1 pr-2 text-right font-normal">Расход всего</th><th className="py-1 pr-2 text-right font-normal">Съедено</th><th className="py-1 pr-2 text-right font-normal">Баланс</th><th className="py-1 font-normal">Оценка</th></tr></thead>
              <tbody>
                {balDays.map((d) => {
                  const b = bal(d);
                  const isToday = d.day === today;
                  const out = d.out ?? (isToday ? d.outNow : null);
                  return (
                    <tr key={d.day} className="border-t border-line/50 align-top">
                      <td className="py-1.5 pr-2 whitespace-nowrap"><Link href={`/health?d=${d.day}`} className="underline decoration-dotted">{dm(d.day)}</Link>{isToday ? " · сегодня" : ""}</td>
                      <td className={`py-1.5 pr-2 text-right ${d.recovery == null ? "" : d.recovery >= 67 ? "text-ok" : d.recovery >= 34 ? "text-warn" : "text-danger"}`}>{d.recovery == null ? "—" : `${num(d.recovery)}%`}</td>
                      <td className="py-1.5 pr-2">{d.wk.length ? d.wk.map((w) => `${w.name} ${w.min} мин · ${num(w.kcal)} ккал`).join("; ") : d.worn ? <span className="help">без тренировок</span> : <span className="help">браслет не носился</span>}</td>
                      <td className="py-1.5 pr-2 text-right">{out == null ? "—" : num(d.workoutKcal)}</td>
                      <td className="py-1.5 pr-2 text-right">{d.out == null ? "—" : num(move(d))}</td>
                      <td className="py-1.5 pr-2 text-right">{d.out == null ? "—" : num(rest(d))}</td>
                      <td className="py-1.5 pr-2 text-right font-medium">{out == null ? "—" : num(out)}{isToday && d.out == null && out != null ? <span className="help"> на сейчас</span> : null}</td>
                      <td className="py-1.5 pr-2 text-right">{d.eaten == null ? "—" : num(d.eaten)}</td>
                      <td className={`py-1.5 pr-2 text-right font-semibold ${b == null ? "" : b < -700 ? "text-danger" : b < -100 ? "text-ok" : b > 100 ? "text-danger" : ""}`}>{b == null ? "—" : `${b > 0 ? "+" : "−"}${num(Math.abs(b))}`}</td>
                      <td className="py-1.5">{b != null ? verdict(b) : <span className="help">{isToday ? "день ещё идёт" : d.eaten == null ? "еда не записана" : d.partial ? "еда записана не вся" : d.out == null ? "нет расхода Whoop" : ""}</span>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <Card title="Расход и съеденное, ккал" description={`Столбец — расход за сутки по Whoop: покой${restBase ? ` (твой уровень ${restBase} ккал)` : ""}, движение вне тренировок и тренировки. Линия — съедено по дневнику, только полные дни.`}>
          <Chart labels={labels} unit="ккал"
            bars={[{ name: "Покой", color: C.blue, values: pick(rest) }, { name: "Движение вне тренировок", color: C.aqua, values: pick(move) }, { name: "Тренировки", color: C.orange, values: pick((d) => (d.out == null ? null : d.workoutKcal)) }]}
            lines={[{ name: "Съедено", color: C.violet, values: pick(full) }]}
            refs={s.kcalGoal ? [{ value: s.kcalGoal, label: `цель ${s.kcalGoal}` }] : []} />
        </Card>
        <Card title="Восстановление, %" description="Зелёный — от 67 %, жёлтый — 34–66 %, красный — ниже 34 %.">
          <Chart labels={labels} unit="%" max={100} bars={[{ name: "Восстановление", color: C.good, values: recs }]} barColors={recs.map(recCol)} />
        </Card>
        <Card title="Сон по фазам, часы" description="Глубокий, быстрый и лёгкий сон. Пунктир — сколько сна Whoop считал нужным в среднем за период.">
          <Chart labels={labels} unit="ч" digits={1}
            bars={[{ name: "Глубокий", color: C.violet, values: pick((d) => (d.deep == null ? null : d.deep / 60)) }, { name: "Быстрый (REM)", color: C.blue, values: pick((d) => (d.rem == null ? null : d.rem / 60)) }, { name: "Лёгкий", color: C.aqua, values: pick((d) => (d.light == null ? null : d.light / 60)) }]}
            refs={avg(days.map((d) => d.needMin)) ? [{ value: (avg(days.map((d) => d.needMin)) as number) / 60, label: `нужно ${hm(avg(days.map((d) => d.needMin)))}` }] : []} />
        </Card>
        <Card title="Нагрузка за сутки" description="Шкала Whoop от 0 до 21: до 10 — лёгкая, 10–14 — средняя, от 14 — высокая.">
          <Chart labels={labels} max={21} digits={1} bars={[{ name: "Нагрузка", color: C.orange, values: pick((d) => d.strain) }]} />
        </Card>
        <Card title="Вариабельность пульса, мс" description="Чем выше относительно своей обычной, тем лучше восстановилась нервная система.">
          <Chart labels={labels} unit="мс" digits={1} min="auto" height={160} lines={[{ name: "Вариабельность", color: C.aqua, values: pick((d) => d.hrv) }]} />
        </Card>
        <Card title="Пульс покоя, уд/мин" description="Рост на несколько ударов подряд несколько дней — признак усталости, недосыпа или начала болезни.">
          <Chart labels={labels} unit="уд/мин" digits={0} min="auto" height={160} lines={[{ name: "Пульс покоя", color: C.crit, values: pick((d) => d.rhr) }]} />
        </Card>
        <Card title="Тренировки: минуты и расход" description={weekly ? "Сумма минут за неделю по видам. При наведении — сколько калорий ушло на каждый вид по Whoop." : "Минуты за день по видам. При наведении — сколько калорий ушло на каждый вид по Whoop."}>
          <Chart labels={labels} unit="мин" notes={buckets.map((b) => { const k = merge(b.items.map((d) => d.kcalBy)); const t = GROUPS.filter((g) => k[g]); return t.length ? ["Расход, ккал:", ...t.map((g) => `${g} — ${num(k[g])} ккал`), ...(t.length > 1 ? [`Всего — ${num(sum(Object.values(k)))} ккал`] : [])] : null; })} bars={GROUPS.map((g, i) => ({ name: g, color: [C.blue, C.orange, C.aqua, C.yellow][i], values: buckets.map((b) => { const v = sum(b.items.map((d) => d.minutes[g])); return v ? Math.round(v) : null; }) }))} />
        </Card>
        <Card title="Вес, кг" description="Взвешивания из дневника. Пишите боту «вес 88,4» утром натощак.">
          <Chart labels={labels} unit="кг" digits={1} min="auto" height={160} lines={[{ name: "Вес", color: C.blue, values: buckets.map((b) => { const w = b.items.filter((d) => d.weight != null); return w.length ? w[w.length - 1].weight : null; }) }]} refs={s.weightGoal ? [{ value: s.weightGoal, label: `цель ${num(s.weightGoal, 1)}` }] : []} />
        </Card>
      </div>

      <h2 className="mb-2 mt-6 text-lg font-semibold">Качество еды</h2>
      <p className="help mb-3">Оценка модели по типичному составу продуктов, а не лабораторный замер. Дней с оценкой за период: {ratedDays.length}. Записи до 29.12.2026 и перенесённые из FatSecret без оценки.</p>
      <div className="grid gap-4 xl:grid-cols-2">
        <Card title="Откуда калории, ккал" description="Цельная еда — мясо, рыба, яйца, крупы, овощи, фрукты, орехи. Обработанная — хлеб, макароны, сыр, колбасы, соусы. Сладости и фастфуд — включая выпечку, сладкие напитки и алкоголь.">
          <Chart labels={labels} unit="ккал"
            bars={[{ name: QUALITY.whole, color: C.aqua, values: pick((d) => (d.rated ? d.q.whole ?? 0 : null)) }, { name: QUALITY.processed, color: C.yellow, values: pick((d) => (d.rated ? d.q.processed ?? 0 : null)) }, { name: QUALITY.junk, color: C.orange, values: pick((d) => (d.rated ? d.q.junk ?? 0 : null)) }, { name: "Без оценки", color: C.violet, values: pick((d) => (d.rated ? d.q.none ?? 0 : null)) }]} />
        </Card>
        <Card title="Сахара, быстрые углеводы и клетчатка, г" description="Ориентиры на день: сахара до 50 г, клетчатка от 30 г. Быстрые углеводы — сахара плюс белая мука, белый рис, сладости и выпечка.">
          <Chart labels={labels} unit="г" notes={buckets.map((b) => { const it = b.items.filter((d) => d.rated); return it.length ? [...(weekly ? ["Сумма за неделю ниже."] : []), ...srcNote("Сахара из", merge(it.map((d) => d.sugarSrc))), ...srcNote("Быстрые углеводы из", merge(it.map((d) => d.fastSrc)))] : null; })} lines={[{ name: "Быстрые углеводы", color: C.yellow, values: pick((d) => (d.rated ? d.fastC : null)) }, { name: "Сахара", color: C.orange, values: pick((d) => (d.rated ? d.sugar : null)) }, { name: "Клетчатка", color: C.aqua, values: pick((d) => (d.rated ? d.fiber : null)) }]} />
          {srcRows.length > 0 && (
            <div className="mt-3">
              <p className="mb-1 text-[13px] font-medium">Откуда за весь период ({days.filter((d) => d.rated).length} дн. с оценкой, сегодня включено)</p>
              <table className="w-full text-[13px] tabular-nums">
                <thead><tr className="help text-left"><th className="py-1 pr-2 font-normal">Продукт</th><th className="py-1 pr-2 text-right font-normal">Сахара, г</th><th className="py-1 pr-2 text-right font-normal">доля</th><th className="py-1 pr-2 text-right font-normal">Быстрые углеводы, г</th><th className="py-1 text-right font-normal">доля</th></tr></thead>
                <tbody>
                  {srcRows.map((r) => (
                    <tr key={r.title} className="border-t border-line/50">
                      <td className="py-1 pr-2">{r.title}</td>
                      <td className="py-1 pr-2 text-right">{r.sugar ? g1(r.sugar) : "—"}</td>
                      <td className="py-1 pr-2 text-right help">{r.sugar && sugarTotal ? `${num((r.sugar / sugarTotal) * 100)}%` : ""}</td>
                      <td className="py-1 pr-2 text-right">{r.fast ? g1(r.fast) : "—"}</td>
                      <td className="py-1 text-right help">{r.fast && fastTotal ? `${num((r.fast / fastTotal) * 100)}%` : ""}</td>
                    </tr>
                  ))}
                  <tr className="border-t border-line font-medium"><td className="py-1 pr-2">Всего</td><td className="py-1 pr-2 text-right">{g1(sugarTotal)}</td><td /><td className="py-1 pr-2 text-right">{g1(fastTotal)}</td><td /></tr>
                </tbody>
              </table>
              <p className="help mt-1">По дням: наведите на точку графика.</p>
            </div>
          )}
        </Card>
        <Card title="Белок по качеству, г" description="Полноценный — из мяса, птицы, рыбы, яиц, молочных продуктов, сои и протеина: в нём все нужные аминокислоты. Остальной — из круп, хлеба, орехов и овощей.">
          <Chart labels={labels} unit="г"
            bars={[{ name: "Полноценный", color: C.blue, values: pick((d) => (d.rated ? d.protFull : null)) }, { name: "Остальной", color: C.yellow, values: pick((d) => (d.rated && d.protein != null ? Math.max(0, d.protein - d.protFull) : null)) }]}
            refs={s.proteinGoal ? [{ value: s.proteinGoal, label: `цель ${s.proteinGoal}` }] : []} />
        </Card>
        <div id="micro"><Card title={microPicked ? (mf === mt ? `Микроэлементы за ${dm(mf as string)}` : `Микроэлементы за ${dm(mf as string)}–${dm(mt as string)}, в среднем в день`) : "Микроэлементы, в среднем в день"} description="Еда и добавки вместе. Без выбора дат — завершённые дни периода с оценкой. Ориентир — суточная норма для взрослого мужчины; у натрия это потолок. У омега-3 норма 1,6 г — вся омега-3 (растительная и рыбная); рыбной (ЭПК+ДГК) достаточно 0,25–0,5 г в день. Наведи на строку: покажу, из каких продуктов и добавок это набралось.">
          <div className="mb-3 flex flex-wrap items-center gap-2 text-[13px]">
            {microQuick.map(([label, a, b]) => <Link key={label} href={microHref(a, b)} className={(a ?? null) === mf && (b ?? null) === (microPicked ? mt : null) ? "btn-primary btn-sm" : "btn-ghost btn-sm"}>{label}</Link>)}
            <form action="/health/stats#micro" method="get" className="flex flex-wrap items-center gap-2">
              <input type="hidden" name="p" value={period[0]} />
              <span className="help">с</span><input type="date" name="mf" defaultValue={mf ?? ""} min={from} max={today} className="input h-8 w-[140px] py-0 text-[13px]" />
              <span className="help">по</span><input type="date" name="mt" defaultValue={mt ?? ""} min={from} max={today} className="input h-8 w-[140px] py-0 text-[13px]" />
              <button type="submit" className="btn-ghost btn-sm">Показать</button>
            </form>
          </div>
          {microDays.length ? (<>
            <table className="w-full text-[13px] tabular-nums">
              <thead><tr className="help text-left"><th className="py-1 pr-2 font-normal">Нутриент</th><th className="py-1 pr-2 text-right font-normal">В день</th><th className="py-1 pr-2 text-right font-normal">Ориентир</th><th className="py-1 pr-2 text-right font-normal">%</th><th className="py-1 font-normal" style={{ width: "34%" }} /></tr></thead>
              <tbody>
                {MICRO.map((m, mi) => {
                  const src = merge(microDays.map((d) => d.microSrc[m.key] ?? {}));
                  const nd = microDays.length;
                  const fromSupp = sum(Object.entries(src).filter(([k]) => suppTitles.has(k)).map(([, x]) => x)) / nd;
                  const mv = (x: number) => `${num(x, x < 20 ? 1 : 0)} ${m.unit}`;
                  const v = sum(microDays.map((d) => d.micro[m.key])) / microDays.length;
                  const pct = (v / m.norm) * 100;
                  const lim = "limit" in m;
                  const state = lim ? (pct > 100 ? "выше потолка" : "в пределах") : pct >= 90 ? "хватает" : pct >= 60 ? "маловато" : "мало";
                  return (
                    <tr key={m.key} className="group border-t border-line/50 hover:bg-line/20">
                      <td className="relative py-1.5 pr-2">
                        <span className="cursor-help underline decoration-dotted">{m.name}</span>
                        <div className={`pointer-events-none absolute left-0 z-20 hidden w-[300px] rounded-md border border-line/70 bg-[var(--chart-tip,#fff)] px-2.5 py-1.5 text-[12px] font-normal text-[#191919] shadow-md group-hover:block ${mi < MICRO.length / 2 ? "top-full" : "bottom-full"}`}>
                          <p className="font-medium">{m.name}: {mv(v)} в день ({nd} дн.)</p>
                          <p className="flex justify-between gap-3"><span>Из еды</span><b>{mv(Math.max(0, v - fromSupp))}</b></p>
                          <p className="flex justify-between gap-3"><span>Из добавок</span><b>{mv(fromSupp)}</b></p>
                          {top(src, 8).length ? <div className="mt-1 border-t border-black/10 pt-1">
                            <p className="font-medium">Источники, в среднем в день:</p>
                            {top(src, 8).map(([k, x]) => <p key={k} className="flex justify-between gap-3 opacity-90"><span>{k}{suppTitles.has(k) ? " (добавка)" : ""}</span><span className="shrink-0">{mv(x / nd)} · {num((x / (v * nd || 1)) * 100)}%</span></p>)}
                            {Object.keys(src).length > 8 ? <p className="opacity-60">и ещё {Object.keys(src).length - 8}</p> : null}
                          </div> : <p className="opacity-60">Источников нет: в записях этого нутриента не было.</p>}
                          {!lim && pct < 90 && MICRO_FOOD[m.key] ? <div className="mt-1 border-t border-black/10 pt-1">
                            <p className="font-medium">Чем добрать {mv(m.norm - v)}:</p>
                            {MICRO_FOOD[m.key].map(([f, x]) => <p key={f} className="flex justify-between gap-3 opacity-90"><span>{f}</span><span className="shrink-0">{mv(x)}</span></p>)}
                          </div> : null}
                        </div>
                      </td>
                      <td className="py-1.5 pr-2 text-right">{num(v, v < 20 ? 1 : 0)} {m.unit}</td>
                      <td className="py-1.5 pr-2 text-right">{lim ? "до " : ""}{m.norm} {m.unit}</td>
                      <td className="py-1.5 pr-2 text-right font-medium">{num(pct)}%</td>
                      <td className="py-1.5">
                        <div className="flex items-center gap-2">
                          <div className="h-2 flex-1 overflow-hidden rounded-sm bg-line/40"><div className="h-2 rounded-sm" style={{ width: `${Math.min(100, pct)}%`, background: C.blue }} /></div>
                          <span className="help w-24 shrink-0">{state}</span>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {microLow.length > 0 && (
              <div className="mt-3 border-t border-line/50 pt-2 text-[13px]">
                <p className="mb-1 font-medium">Чего не хватает и чем добрать из еды</p>
                {microLow.map(({ m, gap }) => (
                  <p key={m.key} className="py-0.5"><b>{m.name}</b>: не хватает {num(gap, gap < 20 ? 1 : 0)} {m.unit} в день. {(MICRO_FOOD[m.key] ?? []).map(([f, x]) => `${f} — ${num(x, x < 20 ? 1 : 0)} ${m.unit}`).join("; ")}.</p>
                ))}
                <p className="help mt-1">Значения в продуктах справочные, по типичному составу. Дней в расчёте: {microDays.length}{microPicked ? "" : " (без сегодняшнего)"}.</p>
              </div>
            )}
          </>) : <p className="help py-6 text-center">{microPicked ? "За выбранные даты нет записей с оценкой качества." : "Пока нет завершённых дней с оценкой качества. Появятся после первого полного дня записей."}</p>}
        </Card></div>
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-2">
        <Card title="По неделям" description="Средние за неделю. Баланс — съедено минус расход в полные дни питания: минус означает дефицит.">
          <div className="overflow-x-auto">
            <table className="w-full text-[13px] tabular-nums">
              <thead><tr className="help text-left"><th className="py-1 pr-2 font-normal">Неделя с</th><th className="py-1 pr-2 text-right font-normal">Расход</th><th className="py-1 pr-2 text-right font-normal">Съедено</th><th className="py-1 pr-2 text-right font-normal">Баланс</th><th className="py-1 pr-2 text-right font-normal">Белок</th><th className="py-1 pr-2 text-right font-normal">Теннис</th><th className="py-1 pr-2 text-right font-normal">Силовые</th><th className="py-1 pr-2 text-right font-normal">Сон</th><th className="py-1 pr-2 text-right font-normal">Восст.</th><th className="py-1 text-right font-normal">Вес</th></tr></thead>
              <tbody>
                {weekRows.map(([w, ds]) => {
                  const fd = ds.filter((d) => full(d) != null);
                  const bal = avg(fd.filter((d) => d.out != null).map((d) => (d.eaten as number) - (d.out as number)));
                  const wt = [...ds].reverse().find((d) => d.weight != null)?.weight;
                  const rec = avg(ds.map((d) => d.recovery));
                  return (
                    <tr key={w} className="border-t border-line/50">
                      <td className="py-1.5 pr-2">{dm(w)}</td>
                      <td className="py-1.5 pr-2 text-right">{num(avg(ds.map((d) => d.out)))}</td>
                      <td className="py-1.5 pr-2 text-right">{fd.length ? <>{num(avg(fd.map((d) => d.eaten)))} <span className="help">({fd.length} дн.)</span></> : "—"}</td>
                      <td className="py-1.5 pr-2 text-right">{bal == null ? "—" : `${bal > 0 ? "+" : "−"}${num(Math.abs(bal))}`}</td>
                      <td className="py-1.5 pr-2 text-right">{fd.length ? num(avg(fd.map((d) => d.protein))) : "—"}</td>
                      <td className="py-1.5 pr-2 text-right">{ds.filter((d) => d.minutes["Теннис"]).length ? `${ds.filter((d) => d.minutes["Теннис"]).length} · ${hm(sum(ds.map((d) => d.minutes["Теннис"])))}` : "—"}</td>
                      <td className="py-1.5 pr-2 text-right">{ds.filter((d) => d.minutes["Силовая"]).length ? `${ds.filter((d) => d.minutes["Силовая"]).length} · ${hm(sum(ds.map((d) => d.minutes["Силовая"])))}` : "—"}</td>
                      <td className="py-1.5 pr-2 text-right">{hm(avg(ds.map((d) => d.sleepMin)))}</td>
                      <td className={`py-1.5 pr-2 text-right ${rec == null ? "" : rec >= 67 ? "text-ok" : rec >= 34 ? "text-warn" : "text-danger"}`}>{rec == null ? "—" : `${num(rec)}%`}</td>
                      <td className="py-1.5 text-right">{wt != null ? num(wt, 1) : "—"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
        <Card title="Тренировки" description="Последние 40 за период. Зоны 4–5 — минуты на высоком пульсе.">
          <div className="max-h-[460px] overflow-auto">
            <table className="w-full text-[13px] tabular-nums">
              <thead><tr className="help text-left"><th className="py-1 pr-2 font-normal">Дата</th><th className="py-1 pr-2 font-normal">Вид</th><th className="py-1 pr-2 text-right font-normal">Мин</th><th className="py-1 pr-2 text-right font-normal">Нагрузка</th><th className="py-1 pr-2 text-right font-normal">Пульс ср./макс.</th><th className="py-1 pr-2 text-right font-normal">Зоны 4–5</th><th className="py-1 text-right font-normal">Ккал</th></tr></thead>
              <tbody>
                {workouts.map((w) => {
                  const z = obj(obj(obj(w.data).score).zone_durations);
                  const hi = ((n0(z.zone_four_milli) ?? 0) + (n0(z.zone_five_milli) ?? 0)) / 60_000;
                  return (
                    <tr key={w.id} className="border-t border-line/50">
                      <td className="py-1.5 pr-2"><Link href={`/health?d=${w.day}`} className="underline decoration-dotted">{dm(w.day)}.{w.day.slice(2, 4)}</Link></td>
                      <td className="py-1.5 pr-2">{SPORT[w.sport ?? ""] ?? w.sport ?? "—"}</td>
                      <td className="py-1.5 pr-2 text-right">{w.end ? Math.round((w.end.getTime() - w.start.getTime()) / 60_000) : "—"}</td>
                      <td className="py-1.5 pr-2 text-right">{num(w.strain, 1)}</td>
                      <td className="py-1.5 pr-2 text-right">{w.avgHr ?? "—"} / {w.maxHr ?? "—"}</td>
                      <td className="py-1.5 pr-2 text-right">{hi >= 0.5 ? Math.round(hi) : "—"}</td>
                      <td className="py-1.5 text-right">{num(w.kcal)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      </div>
    </>
  );
}

function Tile({ label, value, sub }: { label: string; value: string; sub: string }) {
  return (
    <div className="rounded-lg border border-line/70 p-3">
      <p className="help">{label}</p>
      <p className="text-xl font-semibold tabular-nums">{value}</p>
      <p className="help">{sub}</p>
    </div>
  );
}
