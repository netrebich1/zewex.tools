import Link from "next/link";
import { prisma } from "@/lib/db";
import { requireHealth, hlSettings } from "@/lib/health/access";
import { addDays, fmtDay, isYmd, num, timeIn, ymdIn } from "@/lib/health/day";
import { dayTotals, daysSummary, whoopDays } from "@/lib/health/queries";
import { deleteHealthEntry } from "@/actions/health";
import { TkForm } from "@/components/tasks/TkForm";
import { Card } from "@/components/ui";
import { QUALITY } from "@/lib/health/nutrients";

export const dynamic = "force-dynamic";

const REPORT_KIND: Record<string, string> = { daily: "утро", noon: "день", evening: "вечер", mid: "три дня", weekly: "неделя", history: "история" };
const KIND: Record<string, string> = { food: "Еда", drink: "Напиток", weight: "Вес", supplement: "Добавка", note: "Самочувствие", workout: "Тренировка" };

/** Личный дневник: выбранный день (записи и итог) и таблица последних 14 дней. Виден только владельцу раздела. */
export default async function HealthPage({ searchParams }: { searchParams: Promise<{ d?: string; r?: string }> }) {
  await requireHealth();
  const s = await hlSettings();
  const today = ymdIn(s.tz);
  const sp = await searchParams;
  const day = sp.d && isYmd(sp.d) ? sp.d : today;
  const from = addDays(today, -13);
  const [entries, totals, days, whoop, reports] = await Promise.all([
    prisma.hlEntry.findMany({ where: { day }, orderBy: [{ at: "asc" }, { createdAt: "asc" }] }),
    dayTotals(day),
    daysSummary(from, today),
    whoopDays(day < from ? day : from, today),
    prisma.hlReport.findMany({ orderBy: [{ day: "desc" }, { createdAt: "desc" }], take: 10 }),
  ]);
  const w = whoop.get(day);
  const hm = (min: number | null | undefined) => (min == null ? "—" : `${Math.floor(min / 60)} ч ${String(min % 60).padStart(2, "0")} мин`);
  const recColor = (v: number | null | undefined) => (v == null ? "" : v >= 67 ? "text-ok" : v >= 34 ? "text-warn" : "text-danger");
  const list = Array.from({ length: 14 }, (_, i) => addDays(today, -i));
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold">Здоровье</h1>
          <p className="help">Личный дневник. Раздел виден только вам.</p>
        </div>
        <div className="flex flex-wrap gap-2"><Link href="/health/stats" className="btn-primary btn-sm">Дашборд</Link><Link href="/health/settings" className="btn-ghost btn-sm">Настройки и бот</Link></div>
      </div>

      {!s.chatId && (
        <Card className="mb-4" title="Бот ещё не подключён">
          <p className="text-[14px]">Записи приходят из вашего Telegram-бота. Подключите его в <Link href="/health/settings" className="underline">настройках</Link>: это три шага.</p>
        </Card>
      )}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <Card title={`${fmtDay(day)}${day === today ? " · сегодня" : ""}`} actions={<div className="flex gap-2"><Link href={`/health?d=${addDays(day, -1)}`} className="btn-ghost btn-sm">← День назад</Link>{day < today && <Link href={`/health?d=${addDays(day, 1)}`} className="btn-ghost btn-sm">День вперёд →</Link>}</div>}>
          <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Tile label="Калории" value={num(totals.kcal)} goal={s.kcalGoal ? `из ${s.kcalGoal}` : "ккал"} />
            <Tile label="Белок" value={num(totals.protein)} goal={s.proteinGoal ? `из ${s.proteinGoal} г` : "г"} />
            <Tile label="Жиры" value={num(totals.fat)} goal={s.fatGoal ? `из ${s.fatGoal} г` : "г"} />
            <Tile label="Углеводы" value={num(totals.carbs)} goal={s.carbsGoal ? `из ${s.carbsGoal} г` : "г"} />
          </div>
          {w && (
            <div className="mb-4 rounded-lg border border-line/70 p-3 text-[14px]">
              <p><span className="help">Whoop:</span> восстановление <b className={recColor(w.recovery)}>{w.recovery != null ? `${w.recovery}%` : "—"}</b> · сон <b>{hm(w.sleepMin)}</b>{w.sleepPerf != null && <span className="help"> ({w.sleepPerf}% от нужного)</span>} · нагрузка <b>{num(w.strain, 1)}</b>{w.kcal != null && <> · расход <b>{num(w.kcal)} ккал</b></>}</p>
              {(w.hrv != null || w.rhr != null) && <p className="help mt-1">Вариабельность пульса {num(w.hrv)} мс · пульс покоя {w.rhr ?? "—"}</p>}
              {w.workouts.map((x, i) => <p key={i} className="mt-1">🎾 {x.sport ?? "тренировка"}{x.minutes != null && ` · ${x.minutes} мин`}{x.strain != null && ` · нагрузка ${num(x.strain, 1)}`}{x.avgHr != null && ` · средний пульс ${x.avgHr}`}{x.kcal != null && ` · ${num(x.kcal)} ккал`}</p>)}
            </div>
          )}
          {(totals.sugar != null || totals.fiber != null) && <p className="mb-3 text-[13px]">Сахара <b>{num(totals.sugar ?? 0)} г</b> · быстрые углеводы <b>{num(totals.fastCarbs ?? 0)} г</b> · клетчатка <b>{num(totals.fiber ?? 0)} г</b></p>}
          {totals.estimates > 0 && <p className="help mb-3">Без точного веса (ложки, штуки, на глаз) записей: {totals.estimates}, это {Math.round(totals.estKcal)} из {Math.round(totals.kcal)} ккал за день. Остальное посчитано по названному весу.</p>}
          {entries.length ? (
            <div className="divide-y divide-line/70">
              {entries.map((e) => (
                <div key={e.id} className="flex items-start gap-3 py-2">
                  <span className="help w-12 shrink-0 tabular-nums">{timeIn(s.tz, e.at)}</span>
                  <div className="min-w-0 flex-1">
                    <p className="text-[14px] font-medium">{e.estimate ? "≈ " : ""}{e.title}{e.amount != null && <span className="help font-normal"> · {num(e.amount, 1)} {e.unit ?? ""}</span>}</p>
                    <p className="help">{KIND[e.kind] ?? e.kind}{e.kcal != null && <> · {num(e.kcal)} ккал · Б {num(e.protein)} · Ж {num(e.fat)} · У {num(e.carbs)}</>}{e.quality && <> · {QUALITY[e.quality as keyof typeof QUALITY] ?? e.quality}</>}{e.sugar != null && <> · сахара {num(e.sugar)} · клетчатка {num(e.fiber ?? 0)}</>}{e.source === "photo" && " · по фото"}{e.checked && " · пересмотрено"}{e.refKcal100 != null && e.amount && e.kcal != null && (() => { const own = (e.kcal / e.amount) * 100; const off = Math.abs(own - e.refKcal100) / e.refKcal100 >= 0.15; return <span title={`FatSecret: ${e.refName ?? ""}`} className={off ? "text-danger" : ""}> · FatSecret {num(e.refKcal100)} ккал/100 г, у нас {num(own)}{off ? " — расхождение" : ""}</span>; })()}</p>
                  </div>
                  <TkForm action={deleteHealthEntry} hidden={{ id: e.id }} confirm={`Удалить запись «${e.title}»?`} inline><button type="submit" className="text-muted hover:text-danger text-[13px] px-1" title="Удалить запись">✕</button></TkForm>
                </div>
              ))}
            </div>
          ) : <p className="help">За этот день записей нет. Напишите боту, что вы съели, или пришлите фото.</p>}
        </Card>

        <Card title="Последние 14 дней" description={s.weightGoal ? `Цель по весу: ${num(s.weightGoal, 1)} кг` : undefined}>
          <div className="overflow-x-auto">
            <table className="w-full text-[13.5px] tabular-nums">
              <thead><tr className="help text-left"><th className="py-1 pr-2 font-normal">День</th><th className="py-1 pr-2 font-normal text-right">Ккал</th><th className="py-1 pr-2 font-normal text-right">Белок</th><th className="py-1 pr-2 font-normal text-right">Вес</th><th className="py-1 pr-2 font-normal text-right" title="Восстановление Whoop, %">Восст.</th><th className="py-1 pr-2 font-normal text-right">Сон</th><th className="py-1 font-normal text-right" title="Нагрузка Whoop за сутки, 0–21">Нагр.</th></tr></thead>
              <tbody>
                {list.map((d) => {
                  const r = days.get(d);
                  return (
                    <tr key={d} className={`border-t border-line/70 ${d === day ? "bg-ink/5" : ""}`}>
                      <td className="py-1.5 pr-2"><Link href={`/health?d=${d}`} className="underline-offset-2 hover:underline">{fmtDay(d)}</Link></td>
                      <td className="py-1.5 pr-2 text-right">{r?.items ? num(r.kcal) : "—"}</td>
                      <td className="py-1.5 pr-2 text-right">{r?.items ? num(r.protein) : "—"}</td>
                      <td className="py-1.5 pr-2 text-right">{r?.weight != null ? num(r.weight, 1) : "—"}</td>
                      <td className={`py-1.5 pr-2 text-right ${recColor(whoop.get(d)?.recovery)}`}>{whoop.get(d)?.recovery != null ? `${whoop.get(d)?.recovery}%` : "—"}</td>
                      <td className="py-1.5 pr-2 text-right">{whoop.get(d)?.sleepMin != null ? `${Math.floor((whoop.get(d)?.sleepMin ?? 0) / 60)}:${String((whoop.get(d)?.sleepMin ?? 0) % 60).padStart(2, "0")}` : "—"}</td>
                      <td className="py-1.5 text-right">{num(whoop.get(d)?.strain, 1)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      </div>
      <div id="reports" className="mt-4">
        <Card title="Разборы" description="Ежедневный, раз в три дня и недельный разбор сильной моделью. Недельный ставит цели на следующую неделю.">
          {reports.length === 0 ? <p className="help">Разборов пока нет.</p> : (
            <div className="space-y-2">
              {reports.map((r, i) => (
                <details key={r.id} open={sp.r ? sp.r === r.id : i === 0} className="rounded-lg border border-line/70 p-3">
                  <summary className="cursor-pointer text-[14px]"><span className="help">{fmtDay(r.day)} · {REPORT_KIND[r.kind] ?? r.kind}</span> <b>{r.title}</b></summary>
                  <div className="mt-2 whitespace-pre-wrap text-[14px] leading-relaxed">{r.body}</div>
                </details>
              ))}
            </div>
          )}
        </Card>
      </div>
    </>
  );
}

function Tile({ label, value, goal }: { label: string; value: string; goal: string }) {
  return (
    <div className="rounded-lg border border-line/70 p-3">
      <p className="help">{label}</p>
      <p className="text-xl font-semibold tabular-nums">{value} <span className="help font-normal">{goal}</span></p>
    </div>
  );
}
