import Link from "next/link";
import { Chart } from "@/components/pinanalytics/CrmSites";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { Empty, PageHeader, type SearchParams, sp } from "@/components/ui";
import { SIGNAL_TYPES, buildCrm, loadCrm, loadNotes, type Cmp, type CrmSite } from "@/lib/projects/crm";
import { CrmSignals } from "@/components/pinanalytics/CrmSignals";
import { TEAM_NAME, dm, nf, pctOf, pctText, pctTone, usd, wd } from "@/components/pinanalytics/crmFormat";

export const dynamic = "force-dynamic";

type Key = "visits" | "pinVisits" | "clicks" | "revenue";
/** Сумма «день» и «тот же день неделей раньше» по сайтам, у которых есть оба значения. */
const dayTotal = (sites: CrmSite[], key: Key) => {
  let d = 0, dp = 0, n = 0;
  for (const s of sites) { const c: Cmp = s[key]; if (c.d != null && c.dp != null) { d += c.d; dp += c.dp; n++; } }
  return { d, dp, n };
};
/** Общий RPM за день: доход сайтов со знаменателем одного вида (визиты Ezoic, иначе просмотры AdSense) на их знаменатель. */
const dayRpm = (sites: CrmSite[]) => {
  const by = sites.some((s) => s.rpmBy === "v") ? "v" : "p";
  let r = 0, rp = 0, v = 0, vp = 0;
  for (const s of sites) if (s.rpmBy === by && s.revenue.d != null && s.revenue.dp != null && s.den.d != null && s.den.dp != null) { r += s.revenue.d; rp += s.revenue.dp; v += s.den.d; vp += s.den.dp; }
  return { d: v ? (r / v) * 1000 : null, dp: vp ? (rp / vp) * 1000 : null };
};

function Kpi({ label, value, cur, prev, hint }: { label: string; value: string; cur: number | null; prev: number | null; hint: string }) {
  const p = pctOf(cur, prev);
  return (
    <div className="kpi">
      <div className="text-[13px] text-muted">{label}</div>
      <div className="kpi-value">{value}</div>
      <div className="text-[13.5px]"><span className={`font-semibold ${pctTone(p)}`}>{p == null ? "нет сравнения" : pctText(p) || "0%"}</span> <span className="text-muted">{hint}</span></div>
    </div>
  );
}

/**
 * «CRM Pinterest → Сегодня»: последний собранный день против того же дня недели неделей раньше (визиты, переходы с Pinterest, доход, RPM),
 * раскладка по командам и сигналы — что требует внимания. Только главным админам: остальные уходят в «Пины».
 */
export default async function CrmTodayPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const me = await requireUser();
  if (!me.superAdmin) redirect("/pinterest/analytics/pins");
  const data = (await loadCrm()) ?? (await buildCrm());
  const want = sp(await searchParams, "team");
  const team = data.teams.find((t) => t.slug === want)?.slug ?? "";
  const sites = team ? data.sites.filter((s) => s.team === team) : data.sites;
  const teams = team ? data.teams.filter((t) => t.slug === team) : data.teams;
  if (!data.sites.length) return <div><PageHeader title="Сегодня" /><Empty title="Данных пока нет" hint="Сводка появится после ближайшего пересчёта (раз в 15 минут)." /></div>;

  const mDay = teams.reduce((m, t) => (t.mDay > m ? t.mDay : m), "");
  const rDay = teams.filter((t) => t.rDay).reduce((m, t) => (!m || t.rDay < m ? t.rDay : m), "");
  const v = dayTotal(sites, "visits"), pv = dayTotal(sites, "pinVisits"), c = dayTotal(sites, "clicks"), r = dayTotal(sites, "revenue"), rpm = dayRpm(sites);
  const cDays = [...new Set(sites.filter((s) => s.clicks.d != null).map((s) => s.pDay))].sort();
  const notes = (await loadNotes(["new", "later", "skipped"])).filter((n) => !team || n.team === team);
  const fresh = sites.filter((x) => x.fresh).sort((a, b) => (b.impressions.w ?? 0) - (a.impressions.w ?? 0));
  const cell = (c: Cmp) => { const p = pctOf(c.w, c.wp); return c.w == null ? <span className="text-muted">—</span> : <><span className="font-semibold">{nf(c.w)}</span> <span className={`text-[13px] ${pctTone(p)}`}>{pctText(p)}</span></>; };
  // Динамика за 30 дней по всем выбранным сайтам: складываем ряды сайтов, у которых ряд кончается в общий последний день.
  const addUp = (pick: (x: (typeof sites)[number]) => number[], end: (x: (typeof sites)[number]) => string, day: string) => {
    const rows = sites.filter((x) => end(x) === day).map(pick).filter((a) => a.length === 30);
    return rows.length ? Array.from({ length: 30 }, (_, i) => Math.round(rows.reduce((s, a) => s + a[i], 0) * 100) / 100) : [];
  };
  const pEnd = cDays[cDays.length - 1] ?? "";
  const tVisits = addUp((x) => x.sVisits, (x) => x.vEnd ?? x.mDay, mDay), tClicks = addUp((x) => x.sClicks ?? [], (x) => x.pDay, pEnd);
  const rEnd = sites.map((x) => x.rEnd ?? "").filter(Boolean).sort().pop() ?? "";
  const tRev = addUp((x) => x.sRevenue, (x) => x.rEnd ?? "", rEnd);
  const missing = teams.filter((t) => !t.hasMetrika || !t.hasRevenue).map((t) => `${t.name}: ${[!t.hasMetrika ? "Метрика" : "", !t.hasRevenue ? "доход" : ""].filter(Boolean).join(" и ")} не подключены`);

  return (
    <div>
      <PageHeader title="Сегодня" subtitle={`Последний собранный день против того же дня недели неделей раньше. Обновлено ${new Date(data.at).toLocaleString("ru-RU", { timeZone: "Europe/Kyiv", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}.`} />
      <div className="mb-5 flex flex-wrap items-center gap-1.5">
        <Link href="/pinterest/analytics" className={`tab ${team === "" ? "active" : ""}`}>Все команды <span className="opacity-60">{data.sites.length}</span></Link>
        {data.teams.map((t) => <Link key={t.slug} href={`/pinterest/analytics?team=${t.slug}`} className={`tab ${team === t.slug ? "active" : ""}`}>{t.name} <span className="opacity-60">{t.sites}</span></Link>)}
      </div>

      <div className="mb-2 flex flex-wrap items-baseline gap-2">
        <h2 className="text-[17px] font-semibold">{mDay ? `Вчера, ${wd(mDay)} ${dm(mDay)}` : "Последний день"}</h2>
        {mDay && <span className="text-[13.5px] text-muted">против {wd(mDay)} {dm(new Date(Date.parse(`${mDay}T00:00:00Z`) - 7 * 86_400_000).toISOString().slice(0, 10))}</span>}
      </div>
      <div className="mb-2 grid grid-cols-2 gap-x-6 gap-y-4 lg:grid-cols-5">
        <Kpi label="Визиты людей (Метрика)" value={v.n ? nf(v.d) : "—"} cur={v.n ? v.d : null} prev={v.n ? v.dp : null} hint={v.n ? `было ${nf(v.dp)} · ${v.n} сайт.` : ""} />
        <Kpi label="Из них с Pinterest" value={pv.n ? nf(pv.d) : "—"} cur={pv.n ? pv.d : null} prev={pv.n ? pv.dp : null} hint={pv.n ? `было ${nf(pv.dp)}` : ""} />
        <Kpi label={`Клики на сайт (Pinterest)${cDays.length ? ` · ${dm(cDays[cDays.length - 1])}` : ""}`} value={c.n ? nf(c.d) : "—"} cur={c.n ? c.d : null} prev={c.n ? c.dp : null} hint={c.n ? `было ${nf(c.dp)} · ${c.n} сайт.` : ""} />
        <Kpi label={`Доход${rDay ? ` · ${dm(rDay)}` : ""}`} value={r.n ? usd(r.d) : "—"} cur={r.n ? r.d : null} prev={r.n ? r.dp : null} hint={r.n ? `было ${usd(r.dp)}` : ""} />
        <Kpi label={`RPM${rDay ? ` · ${dm(rDay)}` : ""}`} value={rpm.d == null ? "—" : usd(rpm.d)} cur={rpm.d} prev={rpm.dp} hint={rpm.dp == null ? "" : `было ${usd(rpm.dp)}`} />
      </div>
      <p className="mb-6 text-[13px] text-muted">
        Данные приходят с разной задержкой: Метрика — по {dm(mDay)}, доход — по {dm(rDay)} (Ezoic закрывает день позже), Pinterest — по {dm(cDays[cDays.length - 1] ?? "")} (сам отдаёт с задержкой 2–3 дня).
        {missing.length ? ` ${missing.join("; ")}.` : ""}
      </p>

      {(tVisits.length > 0 || tClicks.length > 0 || tRev.length > 0) && (
        <div className="mb-7 grid gap-6 rounded-xl border border-line bg-surface p-4 lg:grid-cols-3">
          <Chart title="Визиты людей (Метрика)" end={mDay} fmt={nf} series={[{ name: "Метрика", color: "var(--color-info)", data: tVisits }]} />
          <Chart title="Клики на сайт (Pinterest)" end={pEnd} fmt={nf} series={[{ name: "Pinterest", color: "#c8232c", data: tClicks }]} />
          <Chart title="Доход рекламы" end={rEnd} fmt={usd} series={[{ name: "Доход", color: "var(--color-ok)", data: tRev }]} />
        </div>
      )}

      {!team && (
        <div className="mb-6 table-wrap"><table className="table">
          <thead><tr><th>Команда</th><th className="text-right">Сайтов</th><th className="text-right">Визиты за день</th><th className="text-right">Неделей раньше</th><th className="text-right">Изменение</th><th className="text-right">Доход за день</th><th className="text-right">Изменение</th></tr></thead>
          <tbody>
            {data.teams.map((t) => {
              const ts = data.sites.filter((s) => s.team === t.slug); const tv = dayTotal(ts, "visits"), tr = dayTotal(ts, "revenue");
              const p1 = tv.n ? pctOf(tv.d, tv.dp) : null, p2 = tr.n ? pctOf(tr.d, tr.dp) : null;
              return (
                <tr key={t.slug}>
                  <td className="font-medium"><Link href={`/pinterest/analytics?team=${t.slug}`} className="hover:underline">{TEAM_NAME[t.slug] ?? t.name}</Link></td>
                  <td className="text-right tabular-nums">{t.sites}</td>
                  <td className="text-right tabular-nums font-semibold">{tv.n ? nf(tv.d) : <span className="font-normal text-muted">нет Метрики</span>}</td>
                  <td className="text-right tabular-nums text-muted">{tv.n ? nf(tv.dp) : ""}</td>
                  <td className={`text-right tabular-nums ${pctTone(p1)}`}>{pctText(p1)}</td>
                  <td className="text-right tabular-nums font-semibold">{tr.n ? usd(tr.d) : <span className="font-normal text-muted">нет данных</span>}</td>
                  <td className={`text-right tabular-nums ${pctTone(p2)}`}>{pctText(p2)}</td>
                </tr>
              );
            })}
          </tbody>
        </table></div>
      )}

      <CrmSignals notes={notes} types={SIGNAL_TYPES} showTeam={!team} />

      {fresh.length > 0 && (
        <div className="mt-6">
          <h2 className="mb-1 text-[17px] font-semibold">Новые сайты <span className="font-normal text-muted">· {fresh.length}</span></h2>
          <p className="mb-2 text-[13px] text-muted">Сайты, у которых первые показы Pinterest или визиты появились не раньше 60 дней назад. Числа — за 7 дней, рядом изменение к предыдущим 7.</p>
          <div className="table-wrap"><table className="table">
            <thead><tr><th>Сайт</th><th className="text-right">Старт</th><th className="text-right">Показы Pinterest</th><th className="text-right">Клики на сайт</th><th className="text-right">Визиты (Метрика)</th><th className="text-right">Пины до</th></tr></thead>
            <tbody>
              {fresh.map((x) => (
                <tr key={`${x.team}|${x.site}`}>
                  <td><Link href={`/pinterest/analytics/sites?q=${encodeURIComponent(x.site)}`} className="font-medium hover:underline">{x.site}</Link><div className="text-[12.5px] text-muted">{TEAM_NAME[x.team] ?? x.team}{x.kind ? ` · ${x.kind}` : ""}</div></td>
                  <td className="text-right tabular-nums">{dm(x.since)}</td>
                  <td className="text-right tabular-nums">{cell(x.impressions)}</td>
                  <td className="text-right tabular-nums">{cell(x.clicks)}</td>
                  <td className="text-right tabular-nums">{cell(x.visits)}</td>
                  <td className="text-right tabular-nums">{x.until ? dm(x.until) : <span className="text-muted">нет пинов</span>}</td>
                </tr>
              ))}
            </tbody>
          </table></div>
        </div>
      )}
    </div>
  );
}
