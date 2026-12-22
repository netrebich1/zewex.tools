import { requireUser } from "@/lib/auth";
import { seesAllSites } from "@/lib/permissions";
import { Card, Empty, PageHeader } from "@/components/ui";
import { loadResult, RES_MIN_CLICKS, RES_FROM_DAYS, RES_TO_DAYS, VERDICT_TEXT, type ResRow } from "@/lib/projects/tplresult";
import { ResultTable } from "@/components/pinanalytics/ResultTable";

export const dynamic = "force-dynamic";
const nf = (n: number) => n.toLocaleString("ru-RU");
const x = (n: number | null) => (n == null ? "—" : `×${n.toLocaleString("ru-RU", { maximumFractionDigits: 2 })}`);

/**
 * «Аналитика Pinterest → Результат»: какие шаблоны пинов работают лучше — готовые выводы и таблица с вердиктами.
 * Расчёт — lib/projects/tplresult.ts (считает воркер, здесь только чтение PrjTplResult).
 */
export default async function PinAnalyticsResultPage() {
  const me = await requireUser();
  const res = await loadResult(seesAllSites(me) ? "all" : me.teamIds[0] ?? "-");
  if (!res || !res.rows.length) return (<div><PageHeader title="Результат" subtitle="Какие шаблоны пинов работают лучше" /><Empty title="Расчёта пока нет" hint="Появится после сбора топ-пинов и ближайшего пересчёта (раз в 3 часа)" /></div>);

  const name = (r: ResRow) => `${r.family} (${r.type})`;
  const strong = res.rows.filter((r) => r.verdict === "strong");
  const maybe = res.rows.filter((r) => r.verdict === "maybe").sort((a, b) => b.hits - a.hits);
  const weak = res.rows.filter((r) => r.verdict === "weak").sort((a, b) => b.live - a.live);
  const wide = res.rows.filter((r) => r.groups.filter((g) => g.verdict === "strong" || g.verdict === "maybe").length >= 2);
  const byGroup = res.groups.filter(([g]) => !["Старые статьи", "Без ниши"].includes(g)).map(([g]) => ({
    g, top: res.rows.map((r) => ({ r, s: r.groups.find((q) => q.group === g) })).filter((q) => q.s && (q.s.verdict === "strong" || q.s.verdict === "maybe"))
      .sort((a, b) => (b.s!.lo ?? 0) - (a.s!.lo ?? 0) || b.s!.hits - a.s!.hits).slice(0, 8),
  })).filter((q) => q.top.length);
  const List = ({ rows, empty }: { rows: ResRow[]; empty: string }) => rows.length ? (
    <ul className="list-disc space-y-0.5 pl-5 text-[14px]">{rows.map((r) => <li key={r.key}><b>{name(r)}</b>: индекс {x(r.lift)} (не ниже {x(r.lo)}), рабочих пинов {r.hits} из {nf(r.live)} залитых, сайтов {r.sitesHit} из {r.sites}{r.where ? `, ${r.where}` : ""}{r.seasonal ? `, сезонный (${r.seasonal})` : ""}</li>)}</ul>
  ) : <div className="text-[14px] text-muted">{empty}</div>;

  return (
    <div>
      <PageHeader title="Результат" subtitle={`Какие шаблоны пинов работают лучше. Сбор топ-пинов: ${res.days}; сайтов: ${res.sites}`} />
      <div className="mb-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Card><div className="text-[12.5px] text-muted">Пинов в сравнении</div><div className="text-[22px] font-semibold tabular-nums">{nf(res.live)}</div><div className="text-[12.5px] text-muted">залиты {RES_FROM_DAYS}–{RES_TO_DAYS} дней назад</div></Card>
        <Card><div className="text-[12.5px] text-muted">Из них рабочих</div><div className="text-[22px] font-semibold tabular-nums">{nf(res.hits)}</div><div className="text-[12.5px] text-muted">от {RES_MIN_CLICKS} переходов на сайт; от 50 — {nf(res.strong)}</div></Card>
        <Card><div className="text-[12.5px] text-muted">Рабочих на 100 залитых</div><div className="text-[22px] font-semibold tabular-nums">{res.live ? ((res.hits / res.live) * 100).toLocaleString("ru-RU", { maximumFractionDigits: 2 }) : "—"}</div><div className="text-[12.5px] text-muted">средний уровень по всем пинам</div></Card>
        <Card><div className="text-[12.5px] text-muted">Переходов у пинов в сравнении</div><div className="text-[22px] font-semibold tabular-nums">{nf(res.clicks)}</div><div className="text-[12.5px] text-muted">только пины из топов аккаунтов</div></Card>
      </div>

      <Card title="Как читать" className="mb-5">
        <div className="space-y-1.5 text-[14px]">
          <p><b>Рабочий пин</b> — наш пин, который дал от {RES_MIN_CLICKS} переходов на сайт за 30 или 90 дней. Просто «попал в топ-50» не считается: на слабых аккаунтах в топ-50 стоят пины с 0–5 переходами.</p>
          <p><b>Индекс</b> — во сколько раз шаблон дал больше рабочих пинов, чем дал бы средний пин того же типа на тех же сайтах, в тех же нишах и топиках, того же возраста. ×1 — как все, ×2 — вдвое лучше. Так шаблон не выигрывает только потому, что его лили на сильный сайт или на Christmas.</p>
          <p><b>Вердикт</b> учитывает объём: 5 рабочих из 5 залитых — «похоже сильный, мало данных», а 30 рабочих из 400 при ожидании 12 — «сильный, доказано». «Доказано» значит: даже по нижней границе шаблон лучше среднего (или по верхней — хуже).</p>
          <p className="text-muted">В сравнении только пины, залитые {RES_FROM_DAYS}–{RES_TO_DAYS} дней назад с отметкой о заливке. Шаблоны ИИ сведены в семейства (варианты -1, -2… внутри строки). Pinterest отдаёт только топ-50 пинов аккаунта, поэтому на сильных сайтах часть рабочих пинов не видна — сравнение внутри сайта это учитывает.</p>
        </div>
      </Card>

      <Card title="Типы пинов" className="mb-5">
        <div className="table-wrap"><table className="table">
          <thead><tr><th>Тип</th><th>Вердикт</th><th className="text-right">Индекс</th><th className="text-right">Рабочих / ждали</th><th className="text-right">Залито</th><th className="text-right">Рабочих на 100</th><th className="text-right">Переходы</th><th className="text-right">Ждали переходов</th><th className="text-right">Сайтов</th></tr></thead>
          <tbody>{res.types.map((t) => (
            <tr key={t.engine}><td className="font-medium">{t.type}</td><td>{VERDICT_TEXT[t.verdict]}</td><td className="text-right tabular-nums font-semibold">{x(t.lift)}<span className="text-[12px] font-normal text-muted"> ({x(t.lo)}–{x(t.hi)})</span></td>
              <td className="text-right tabular-nums">{t.hits} / {t.exp.toLocaleString("ru-RU", { maximumFractionDigits: 1 })}</td><td className="text-right tabular-nums">{nf(t.live)}</td><td className="text-right tabular-nums">{t.live ? ((t.hits / t.live) * 100).toLocaleString("ru-RU", { maximumFractionDigits: 2 }) : "—"}</td>
              <td className="text-right tabular-nums">{nf(t.clicks)}</td><td className="text-right tabular-nums">{nf(t.expClicks)}</td><td className="text-right tabular-nums">{t.sites}</td></tr>
          ))}</tbody>
        </table></div>
        <div className="mt-2 text-[13px] text-muted">Типы сравниваются со всеми нашими пинами на тех же статьях; шаблоны ниже — только с пинами своего типа.</div>
      </Card>

      <div className="mb-5 grid gap-3 lg:grid-cols-2">
        <Card title={`В пакет: сильные, доказано (${strong.length})`}><List rows={strong.slice(0, 15)} empty="Доказанно сильных пока нет — мало данных" /></Card>
        <Card title={`Проверить ещё: похоже сильные (${maybe.length})`}><List rows={maybe.slice(0, 15)} empty="Нет" /></Card>
        <Card title={`Работают в нескольких нишах (${wide.length})`}><List rows={wide.slice(0, 12)} empty="Нет шаблонов, сильных сразу в двух нишах" /></Card>
        <Card title={`Не тиражировать: слабые, доказано (${weak.length})`}><List rows={weak.slice(0, 15)} empty="Доказанно слабых нет" /></Card>
      </div>

      {byGroup.length > 0 && (
        <Card title="Лучшие шаблоны по нишам статей" className="mb-5">
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {byGroup.map(({ g, top }) => (
              <div key={g}>
                <div className="mb-1 font-semibold">{g}</div>
                <ol className="list-decimal space-y-0.5 pl-5 text-[13.5px]">{top.map(({ r, s }) => <li key={r.key}>{name(r)} — {x(s!.lift)}, рабочих {s!.hits} из {nf(s!.live)}{s!.verdict === "maybe" ? <span className="text-muted"> · мало данных</span> : null}</li>)}</ol>
              </div>
            ))}
          </div>
        </Card>
      )}

      <Card title="Все шаблоны">
        <ResultTable rows={res.rows} groups={res.groups} minClicks={RES_MIN_CLICKS} />
      </Card>
    </div>
  );
}
