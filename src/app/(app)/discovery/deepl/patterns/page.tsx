import { requireUser } from "@/lib/auth";
import { Alert, Card, PageHeader } from "@/components/ui";
import { DeeplNav } from "@/components/deepl/DeeplNav";
import { fmtLife, keyPatterns } from "@/lib/deepl/keysync";

export const dynamic = "force-dynamic";

const pct = (x: number) => `${Math.round(x * 100)}%`;

/** Закономерности блокировок: по почте, меткам, времени добавления, сайтам, расходу. */
export default async function DeeplPatternsPage() {
  await requireUser();
  const p = await keyPatterns();

  return (
    <>
      <DeeplNav />
      <PageHeader
        title="Закономерности блокировок"
        subtitle="Где и когда DeepL блокирует ключи. «Заблокирован» — DeepL отклонил ключ (ответ 403); исчерпанный месячный лимит блокировкой не считается. Срок жизни считается от регистрации ключа до блокировки и только там, где портал сам застал момент блокировки: ключи, которые уже были заблокированы при первой проверке, идут в доли, но не в сроки."
      />

      <div className="grid grid-cols-2 gap-3 mb-5 sm:grid-cols-4">
        {[
          { label: "Ключей в расчёте", value: String(p.total) },
          { label: `Заблокировано (${pct(p.share)})`, value: String(p.blocked) },
          { label: `Срок жизни в середине (по ${p.exactBlocked} ключам с точным временем)`, value: fmtLife(p.medianLife) },
          { label: "Ключей с точным временем добавления", value: String(p.exactTotal) },
        ].map((s) => (
          <div key={s.label} className="kpi">
            <div className="kpi-value">{s.value}</div>
            <div className="help">{s.label}</div>
          </div>
        ))}
      </div>

      <div className="space-y-5">
        <Card title="Что бросается в глаза" description="Группы от 3 ключей, у которых доля блокировок отличается от общей на 25 процентных пунктов и больше. Это наблюдение, а не доказанная причина: чем меньше ключей в группе, тем легче совпадению выглядеть закономерностью.">
          {p.findings.length ? (
            <ul className="list-disc pl-5 space-y-1.5 text-[14.5px]">{p.findings.map((f) => <li key={f}>{f}</li>)}</ul>
          ) : (
            <Alert tone="neutral">Пока заметных отличий нет. Они появятся, когда наберётся хотя бы по 3 ключа на метку и часть из них заблокируют. Сейчас в расчёте {p.total} ключей, с точным временем добавления — {p.exactTotal}.</Alert>
          )}
        </Card>

        {p.matrix.rows.length > 0 && (
          <Card title="Почтовые сервисы по неделям регистрации" description="В ячейке — заблокировано из зарегистрированных за неделю. Так видно, что сервис начал отключаться недавно, даже если общая цифра у него хорошая. Красным — заблокировано 75 % и больше, зелёным — 25 % и меньше (от 3 ключей).">
            <div className="table-wrap">
              <table className="table">
                <thead><tr><th>Сервис (метка 1)</th><th>Всего</th>{p.matrix.cols.map((c) => <th key={c}>{c}</th>)}</tr></thead>
                <tbody>
                  {p.matrix.rows.map((r) => (
                    <tr key={r.label}>
                      <td>{r.label}</td>
                      <td>{r.blocked} из {r.total} ({pct(r.blocked / r.total)})</td>
                      {r.cells.map((c, i) => (
                        <td key={i} className={!c || c.total < 3 ? "" : c.blocked / c.total >= 0.75 ? "text-danger font-medium" : c.blocked / c.total <= 0.25 ? "text-ok font-medium" : ""}>{c ? `${c.blocked} из ${c.total}` : "—"}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        )}

        <Card title="Блокировки по дням" description="Когда DeepL отключал ключи и чьи. Сюда попадают только блокировки, которые портал застал сам (с 29.12.2026): у них известен день и срок жизни ключа.">
          {p.blockDays.length ? (
            <div className="table-wrap">
              <table className="table">
                <thead><tr><th>День блокировки</th><th>Ключей</th><th>Почтовые сервисы</th><th>Прожили в середине</th></tr></thead>
                <tbody>{p.blockDays.map((b) => <tr key={b.day}><td>{b.day}</td><td>{b.count}</td><td>{b.services}</td><td>{fmtLife(b.medianLife)}</td></tr>)}</tbody>
              </table>
            </div>
          ) : (
            <Alert tone="neutral">Пока портал не застал ни одной блокировки сам: все заблокированные ключи были уже мертвы при первой проверке. Таблица начнёт заполняться с ближайших проверок.</Alert>
          )}
        </Card>

        {p.legacy.length > 0 && (
          <Card title="Ключи прежнего инструмента (до 29.12.2026)" description="Эти ключи добавлялись в DeepL Articler для перевода статей: меток у них нет, на сайтах они не стояли, поэтому в таблицы ниже они не входят. Срок жизни округлён: ключи одной пачки добавлялись в течение нескольких минут.">
            <ul className="list-disc pl-5 space-y-1 text-[14.5px]">{p.legacy.map((l) => <li key={l}>{l}</li>)}</ul>
          </Card>
        )}

        {p.exactBlocked > 0 && (
          <Card title="Через сколько блокируют" description="Только ключи, добавленные в портале: у них известно точное время добавления.">
            <div className="table-wrap">
              <table className="table">
                <thead><tr><th>Прожил до блокировки</th><th>Ключей</th><th>Доля</th></tr></thead>
                <tbody>
                  {p.life.map((b) => (
                    <tr key={b.label}><td>{b.label}</td><td>{b.count}</td><td>{pct(b.count / p.exactBlocked)}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        )}

        {p.dims.map((d) => (
          <Card key={d.title} title={d.title} description={d.hint}>
            <div className="table-wrap">
              <table className="table">
                <thead><tr><th>Значение</th><th>Ключей</th><th>Заблокировано</th><th>Доля</th><th>Прожили в середине</th><th>Работают</th><th>Возраст работающих в середине</th></tr></thead>
                <tbody>
                  {d.groups.slice(0, 62).map((g) => (
                    <tr key={g.value}>
                      <td>{g.value.replace(/^\d\) /, "")}</td>
                      <td>{g.total}</td>
                      <td>{g.blocked}</td>
                      <td className={g.total >= 3 && (g.share - p.share >= 0.25 || (g.share === 1 && p.share < 1)) ? "text-danger font-medium" : g.total >= 3 && p.share - g.share >= 0.25 ? "text-ok font-medium" : ""}>{pct(g.share)}</td>
                      <td>{fmtLife(g.medianLife)}</td>
                      <td>{g.alive}</td>
                      <td>{fmtLife(g.medianAliveAge)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {d.groups.length > 62 && <p className="help mt-2">Показаны первые 62 из {d.groups.length}.</p>}
          </Card>
        ))}
      </div>
    </>
  );
}
