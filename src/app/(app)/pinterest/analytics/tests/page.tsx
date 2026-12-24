import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { Card, Empty, PageHeader } from "@/components/ui";
import { MON_AFTER_DAYS, MON_BASE_DAYS, loadMonTests, type MonGroup, type MonRate } from "@/lib/projects/montests";

export const dynamic = "force-dynamic";

const NET: Record<string, string> = { ezoic: "Ezoic", adsense: "AdSense", control: "Контроль" };
const ru = (d: string | null) => (d ? `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}` : "—");
const usd = (n: number | null | undefined) => (n == null ? "—" : n.toLocaleString("ru-RU", { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
const pct = (n: number | null) => (n == null ? "—" : `${n > 0 ? "+" : ""}${n.toLocaleString("ru-RU", { maximumFractionDigits: 1 })}%`);
const tone = (n: number | null) => (n == null ? "text-muted" : n >= 3 ? "text-ok" : n <= -3 ? "text-danger" : "");

function Rate({ r, days }: { r: MonRate | null; days: number }) {
  if (!r) return <span className="text-muted">нет данных</span>;
  return (
    <div className="tabular-nums leading-snug">
      <div className="font-semibold">{usd(r.total)}</div>
      <div className="text-[12.5px] text-muted">Ezoic {usd(r.ez)} · AdSense {usd(r.ads)}</div>
      <div className="text-[12.5px] text-muted">{r.visits.toLocaleString("ru-RU")} визитов · {r.days} из {days} дн.</div>
    </div>
  );
}

function Row({ g, today }: { g: MonGroup; today: string }) {
  const due = !g.control && g.checkDay != null && g.checkDay <= today && !g.tests.some((t) => t.result);
  return (
    <tr className="align-top">
      <td>
        <div className="font-semibold">{g.site}</div>
        <div className="text-[12.5px] text-muted">{g.control ? "рекламу не меняли" : `правка ${ru(g.day)}`}</div>
      </td>
      <td className="min-w-[320px]">
        {g.tests.map((t) => (
          <details key={t.num} className="mb-1.5">
            <summary className="cursor-pointer"><span className="mr-1.5 rounded bg-surface-2 px-1.5 py-0.5 text-[12px]">{NET[t.network] ?? t.network}</span>{t.title}</summary>
            <div className="mt-1 space-y-1 pl-3 text-[13.5px] text-muted">
              {t.before && <div><b>Было:</b> {t.before}</div>}
              {t.after && <div><b>Стало:</b> {t.after}</div>}
              {t.verify && <div><b>Как проверено:</b> {t.verify}</div>}
              {t.rollback && <div><b>Как откатить:</b> {t.rollback}</div>}
              {t.result && <div className="text-ink"><b>Вывод:</b> {t.result}</div>}
            </div>
          </details>
        ))}
      </td>
      <td className="whitespace-nowrap"><Rate r={g.base} days={MON_BASE_DAYS} /></td>
      <td className="whitespace-nowrap"><Rate r={g.aft} days={MON_AFTER_DAYS} /></td>
      <td className={`text-right font-semibold tabular-nums ${tone(g.pct)}`}>{pct(g.pct)}</td>
      <td className={`text-right font-semibold tabular-nums ${tone(g.net)}`}>{g.control ? "—" : pct(g.net)}</td>
      <td className="whitespace-nowrap">{g.control ? "—" : due ? <span className="font-semibold text-warn">пора: {ru(g.checkDay)}</span> : ru(g.checkDay)}</td>
    </tr>
  );
}

const HEAD = (
  <thead>
    <tr>
      <th>Сайт</th><th>Что сделали</th><th>До, $ на 1000 визитов</th><th>После, $ на 1000 визитов</th>
      <th className="text-right">Изменение</th><th className="text-right">Сверх контроля</th><th>Проверить</th>
    </tr>
  </thead>
);

/** «CRM Pinterest → Тесты»: журнал тестов по монетизации — что и когда меняли в рекламе и что стало с доходом. Только главным админам. */
export default async function MonTestsPage() {
  const me = await requireUser();
  if (!me.superAdmin) redirect("/pinterest/analytics/pins");
  const data = await loadMonTests();
  const today = new Date().toISOString().slice(0, 10);
  const n = data.groups.reduce((s, g) => s + g.tests.length, 0);
  return (
    <div>
      <PageHeader title="Тесты по монетизации" subtitle="Что и когда меняли в рекламе на сайтах и что после этого стало с доходом. Каждая правка записана с датой, тем, что было и что стало, и способом отката." />
      {n === 0 ? <Empty title="Тестов пока нет" hint="Записи появятся после первой правки рекламы." /> : (
        <>
          <Card className="mb-4" title="Как считается">
            <div className="space-y-1 text-[14px] text-muted">
              <div>«До» — {MON_BASE_DAYS} дней перед днём правки. «После» — первые {MON_AFTER_DAYS} дней после него, сам день правки не считается.</div>
              <div>«$ на 1000 визитов» — доход сайта на 1000 визитов по счёту Ezoic; AdSense — весь доход сайта в AdSense. Ezoic отдаёт данные с задержкой около двух дней{data.lastDay ? ` (последний день с данными — ${ru(data.lastDay)})` : ""}.</div>
              <div>Если на сайте в один день несколько правок, результат у них общий: разделить их вклад нельзя.</div>
              <div>«Сверх контроля» — изменение сайта минус среднее изменение контрольных сайтов, где рекламу не трогали{data.controlPct != null ? ` (сейчас у контроля ${pct(data.controlPct)})` : ""}. В январе реклама дешевле, чем в декабре, поэтому смотреть нужно на этот столбец.</div>
            </div>
          </Card>
          <Card className="mb-4" title={`Тесты: ${n} правок на ${data.groups.length} сайтах`}>
            <div className="overflow-x-auto"><table className="table">{HEAD}<tbody>{data.groups.map((g) => <Row key={`${g.site}|${g.day}`} g={g} today={today} />)}</tbody></table></div>
          </Card>
          {data.controls.length > 0 && (
            <Card title="Контрольные сайты" description="Рекламу на них не меняли — по ним видно, как меняется доход сам по себе (сезон).">
              <div className="overflow-x-auto"><table className="table">{HEAD}<tbody>{data.controls.map((g) => <Row key={`${g.site}|${g.day}`} g={g} today={today} />)}</tbody></table></div>
            </Card>
          )}
        </>
      )}
    </div>
  );
}
