import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { seesAllSites } from "@/lib/permissions";
import { Card, Empty, PageHeader, type SearchParams, sp } from "@/components/ui";
import { TemplateTable } from "@/components/pinanalytics/TemplateTable";
import { TPL_METRICS, TPL_VARIANTS, templateStats } from "@/lib/projects/templates";

export const dynamic = "force-dynamic";

const nf = (n: number) => n.toLocaleString("ru-RU");
const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : "—");
const ddmm = (d: string) => `${d.slice(8, 10)}.${d.slice(5, 7)}`;

/** «Аналитика Pinterest → Шаблоны пинов»: какие шаблоны попадают в топ-50 аккаунтов и сколько приносят, в целом и по сайтам. */
export default async function PinTemplatesPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const me = await requireUser();
  const q = await searchParams;
  const variant = TPL_VARIANTS.find((v) => v[0] === sp(q, "v"))?.[0] ?? "30d";
  const metric = TPL_METRICS.find((m) => m[0] === sp(q, "m"))?.[0] ?? "outboundClick";
  const repins = sp(q, "repins") !== "0";
  const unit = TPL_METRICS.find((m) => m[0] === metric)![2];
  const st = await templateStats(seesAllSites(me) ? null : me.teamIds, variant, metric, repins);
  const href = (p: Record<string, string>) => `/pinterest/analytics?${new URLSearchParams({ v: variant, m: metric, repins: repins ? "1" : "0", ...p }).toString()}`;
  const avgPer100 = st.totals.made ? (st.totals.oursValue / st.totals.made) * 100 : 0;
  const types = new Map<string, { made: number; top: number; value: number }>();
  for (const r of st.rows) { const t = types.get(r.type) ?? { made: 0, top: 0, value: 0 }; t.made += r.made; t.top += r.top; t.value += r.value; types.set(r.type, t); }

  return (
    <div>
      <PageHeader title="Шаблоны пинов" subtitle="Какие шаблоны попадают в топ-50 пинов аккаунта Pinterest и сколько приносят — в целом и по каждому сайту" />
      <div className="mb-3 flex flex-wrap items-center gap-1.5">
        <span className="text-[13px] text-muted mr-1">Период:</span>
        {TPL_VARIANTS.map(([k, label]) => <Link key={k} href={href({ v: k })} className={`tab ${variant === k ? "active" : ""}`}>{label}</Link>)}
      </div>
      <div className="mb-3 flex flex-wrap items-center gap-1.5">
        <span className="text-[13px] text-muted mr-1">Топ-50 по:</span>
        {TPL_METRICS.map(([k, label]) => <Link key={k} href={href({ m: k })} className={`tab ${metric === k ? "active" : ""}`}>{label}</Link>)}
      </div>
      <div className="mb-5 flex flex-wrap items-center gap-1.5">
        <span className="text-[13px] text-muted mr-1">Наши пины, пересохранённые другими:</span>
        <Link href={href({ repins: "1" })} className={`tab ${repins ? "active" : ""}`}>учитывать</Link>
        <Link href={href({ repins: "0" })} className={`tab ${!repins ? "active" : ""}`}>не учитывать</Link>
      </div>

      {!st.sites.length ? (
        <Empty title="Сборов топ-пинов ещё нет" hint="Данные появятся после сбора топ-50 пинов агентом заливки" />
      ) : (
        <>
          <div className="mb-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Card><div className="text-[12.5px] text-muted">Сайтов в анализе</div><div className="text-[22px] font-semibold tabular-nums">{st.sites.length}</div><div className="text-[12.5px] text-muted">мест в топах: {nf(st.totals.slots)}</div></Card>
            <Card><div className="text-[12.5px] text-muted">Наших пинов в топ-50</div><div className="text-[22px] font-semibold tabular-nums">{nf(st.totals.ours)} <span className="text-[14px] font-normal text-muted">({pct(st.totals.ours, st.totals.slots)} мест)</span></div><div className="text-[12.5px] text-muted">остальное — старые пины и чужие</div></Card>
            <Card><div className="text-[12.5px] text-muted">Дают {unit} из всего топа</div><div className="text-[22px] font-semibold tabular-nums">{nf(st.totals.oursValue)} <span className="text-[14px] font-normal text-muted">({pct(st.totals.oursValue, st.totals.value)})</span></div><div className="text-[12.5px] text-muted">весь топ: {nf(st.totals.value)}</div></Card>
            <Card><div className="text-[12.5px] text-muted">Сделано пинов на этих сайтах</div><div className="text-[22px] font-semibold tabular-nums">{nf(st.totals.made)}</div><div className="text-[12.5px] text-muted">в среднем {avgPer100.toLocaleString("ru-RU", { maximumFractionDigits: 1 })} {unit} на 100 пинов</div></Card>
          </div>

          <Card title="По типам пинов" className="mb-5">
            <div className="table-wrap"><table className="table">
              <thead><tr><th>Тип</th><th className="text-right">Сделано</th><th className="text-right">Доля сделанных</th><th className="text-right">В топ-50</th><th className="text-right">Доля наших в топе</th><th className="text-right">Всего {unit}</th><th className="text-right">Доля {unit}</th><th className="text-right">На пин в топе</th><th className="text-right">На 100 сделанных</th></tr></thead>
              <tbody>
                {[...types].sort((a, b) => b[1].value - a[1].value).map(([t, x]) => (
                  <tr key={t}>
                    <td className="font-medium">{t}</td>
                    <td className="text-right tabular-nums">{nf(x.made)}</td>
                    <td className="text-right tabular-nums">{pct(x.made, st.totals.made)}</td>
                    <td className="text-right tabular-nums font-semibold">{nf(x.top)}</td>
                    <td className="text-right tabular-nums">{pct(x.top, st.totals.ours)}</td>
                    <td className="text-right tabular-nums font-semibold">{nf(x.value)}</td>
                    <td className="text-right tabular-nums">{pct(x.value, st.totals.oursValue)}</td>
                    <td className="text-right tabular-nums">{x.top ? (x.value / x.top).toLocaleString("ru-RU", { maximumFractionDigits: 1 }) : "—"}</td>
                    <td className="text-right tabular-nums">{x.made ? ((x.value / x.made) * 100).toLocaleString("ru-RU", { maximumFractionDigits: 1 }) : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table></div>
          </Card>

          <Card title="Шаблоны" description="Нажмите на строку — разбивка по сайтам и лучшие пины шаблона. Нажмите на заголовок колонки — сортировка. «На 100 сделанных» — нижняя оценка: Pinterest показывает только топ-50 пинов аккаунта" className="mb-5">
            <TemplateTable rows={st.rows} unit={unit} sitesTotal={st.sites.length} avgPer100={avgPer100} />
          </Card>

          <Card title="Сайты в анализе">
            <div className="table-wrap"><table className="table">
              <thead><tr><th>Сайт</th><th>Сбор</th><th className="text-right">Мест в топе</th><th className="text-right">Наших пинов</th><th className="text-right">Всего {unit} в топе</th><th className="text-right">Из них наши пины</th><th className="text-right">Доля наших</th></tr></thead>
              <tbody>
                {st.sites.map((s) => (
                  <tr key={s.site}>
                    <td className="font-medium">{s.site}</td><td>{ddmm(s.day)}</td>
                    <td className="text-right tabular-nums">{s.slots}</td><td className="text-right tabular-nums">{s.ours}</td>
                    <td className="text-right tabular-nums">{nf(s.value)}</td><td className="text-right tabular-nums">{nf(s.oursValue)}</td><td className="text-right tabular-nums">{pct(s.oursValue, s.value)}</td>
                  </tr>
                ))}
              </tbody>
            </table></div>
          </Card>
        </>
      )}
    </div>
  );
}
