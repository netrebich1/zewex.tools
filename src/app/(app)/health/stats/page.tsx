import Link from "next/link";
import { prisma } from "@/lib/db";
import { requireHealth, hlSettings } from "@/lib/health/access";
import { addDays, num, ymdIn } from "@/lib/health/day";
import { Card } from "@/components/ui";
import { Chart } from "@/components/health/Chart";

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
};

/** Дашборд «Здоровья»: Whoop (восстановление, сон, нагрузка, расход), питание и вес за период. Только владелец раздела. */
export default async function HealthStats({ searchParams }: { searchParams: Promise<{ p?: string }> }) {
  await requireHealth();
  const s = await hlSettings();
  const sp = await searchParams;
  const period = PERIODS.find((x) => x[0] === sp.p) ?? PERIODS[1];
  const today = ymdIn(s.tz);
  const first = await prisma.hlWhoop.findFirst({ where: { kind: "cycle" }, orderBy: { day: "asc" }, select: { day: true } });
  const from = period[2] ? addDays(today, -(period[2] - 1)) : first?.day ?? addDays(today, -89);

  const [whoop, entries] = await Promise.all([
    prisma.hlWhoop.findMany({ where: { day: { gte: from }, kind: { not: "body" } }, orderBy: { start: "asc" } }),
    prisma.hlEntry.findMany({ where: { day: { gte: from }, kind: { in: ["food", "drink", "weight"] } }, orderBy: { at: "asc" }, select: { day: true, kind: true, title: true, amount: true, kcal: true, protein: true } }),
  ]);

  const days: Day[] = [];
  const map = new Map<string, Day>();
  for (let d = from; d <= today; d = addDays(d, 1)) {
    const x: Day = { day: d, worn: false, recovery: null, hrv: null, rhr: null, sleepMin: null, deep: null, rem: null, light: null, needMin: null, perf: null, strain: null, out: null, workoutKcal: 0, eaten: null, protein: null, partial: false, weight: null, minutes: {}, outNow: null, wk: [] };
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
      d.wk.push({ name: SPORT[w.sport ?? ""] ?? w.sport ?? "Тренировка", min: w.end ? Math.round((w.end.getTime() - w.start.getTime()) / 60_000) : 0, kcal: Math.round(w.kcal ?? 0) });
    }
  }
  for (const e of entries) {
    const d = map.get(e.day);
    if (!d) continue;
    if (e.kind === "weight") d.weight = e.amount;
    else { d.eaten = (d.eaten ?? 0) + (e.kcal ?? 0); d.protein = (d.protein ?? 0) + (e.protein ?? 0); if (/неполный/.test(e.title)) d.partial = true; }
  }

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
        <Card title="Баланс по дням" description="Расход за сутки по Whoop (тренировки отдельно, остальное — базовый обмен и движение) против съеденного. Минус — дефицит, плюс — профицит. Считается только для завершённых суток с полной записью еды.">
          {bal7.length > 0 && (
            <p className="mb-3 text-[13px]">За последние 7 завершённых дней посчитано дней: <b>{bal7.length}</b>. Сумма: <b className={sum(bal7) < 0 ? "text-ok" : "text-danger"}>{sum(bal7) > 0 ? "+" : "−"}{num(Math.abs(sum(bal7)))} ккал</b>, в среднем {sum(bal7) > 0 ? "+" : "−"}{num(Math.abs(sum(bal7) / bal7.length))} в день. По расчёту это около {num(Math.abs(sum(bal7)) / 7700, 2)} кг {sum(bal7) < 0 ? "жира в минус" : "в плюс"}.</p>
          )}
          <div className="overflow-x-auto">
            <table className="w-full text-[13px] tabular-nums">
              <thead><tr className="help text-left"><th className="py-1 pr-2 font-normal">День</th><th className="py-1 pr-2 text-right font-normal">Восст.</th><th className="py-1 pr-2 font-normal">Тренировки и активности</th><th className="py-1 pr-2 text-right font-normal">Тренировки</th><th className="py-1 pr-2 text-right font-normal">Остальное</th><th className="py-1 pr-2 text-right font-normal">Расход всего</th><th className="py-1 pr-2 text-right font-normal">Съедено</th><th className="py-1 pr-2 text-right font-normal">Баланс</th><th className="py-1 font-normal">Оценка</th></tr></thead>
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
                      <td className="py-1.5 pr-2 text-right">{out == null ? "—" : num(Math.max(0, out - d.workoutKcal))}</td>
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
        <Card title="Расход и съеденное, ккал" description="Столбец — расход за сутки по Whoop: тренировки и всё остальное (базовый обмен и движение). Линия — съедено по дневнику, только полные дни.">
          <Chart labels={labels} unit="ккал"
            bars={[{ name: "Остальной расход", color: C.blue, values: buckets.map((b) => { const o = avg(b.items.map((d) => d.out)); return o == null ? null : Math.max(0, o - (avg(b.items.filter((d) => d.out != null).map((d) => d.workoutKcal)) ?? 0)); }) }, { name: "Тренировки", color: C.orange, values: buckets.map((b) => (avg(b.items.map((d) => d.out)) == null ? null : avg(b.items.filter((d) => d.out != null).map((d) => d.workoutKcal)))) }]}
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
        <Card title="Тренировки, минут" description={weekly ? "Сумма минут за неделю по видам." : "Минуты за день по видам."}>
          <Chart labels={labels} unit="мин" bars={GROUPS.map((g, i) => ({ name: g, color: [C.blue, C.orange, C.aqua, C.yellow][i], values: buckets.map((b) => { const v = sum(b.items.map((d) => d.minutes[g])); return v ? Math.round(v) : null; }) }))} />
        </Card>
        <Card title="Вес, кг" description="Взвешивания из дневника. Пишите боту «вес 88,4» утром натощак.">
          <Chart labels={labels} unit="кг" digits={1} min="auto" height={160} lines={[{ name: "Вес", color: C.blue, values: buckets.map((b) => { const w = b.items.filter((d) => d.weight != null); return w.length ? w[w.length - 1].weight : null; }) }]} refs={s.weightGoal ? [{ value: s.weightGoal, label: `цель ${num(s.weightGoal, 1)}` }] : []} />
        </Card>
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
