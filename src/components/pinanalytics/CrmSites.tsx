"use client";
import { Fragment, useMemo, useState } from "react";
import Link from "next/link";
import type { CrmDash, Cmp, CrmCluster, CrmSignal, CrmSite, CrmTeam, UpDay } from "@/lib/projects/crm";
import { SiteDash } from "./SiteDash";
import { TEAM_NAME, dm, nf, pctOf, pctText, pctTone, usd, wd } from "./crmFormat";

type View = "traffic" | "revenue" | "upload" | "pins";
type Period = "d" | "w" | "m";
const VIEWS: [View, string][] = [["traffic", "Трафик"], ["revenue", "Доход"], ["upload", "Заливка"], ["pins", "Пины"]];
const PERIODS: [Period, string][] = [["d", "День"], ["w", "7 дней"], ["m", "30 дней"]];
const PREV: Record<Period, "dp" | "wp" | "mp"> = { d: "dp", w: "wp", m: "mp" };
const NET: Record<string, [string, string]> = { ezoic: ["Ezoic", "#0e6245"], adsense: ["AdSense", "#2563eb"], mediavine: ["Mediavine", "#b45309"], idealmedia: ["IdealMedia", "#7c3aed"] };
const UP_TONE: Record<UpDay["state"], string> = { ok: "bg-ok-soft text-ok", fail: "bg-danger-soft text-danger", wait: "bg-warn-soft text-warn", skip: "bg-warn-soft text-warn", none: "bg-ink/5 text-muted" };

const cur = (c: Cmp, p: Period) => c[p];
const prev = (c: Cmp, p: Period) => c[PREV[p]];

/** Значение и изменение к прошлому такому же периоду в одной клетке. */
function Val({ c, p, money }: { c: Cmp; p: Period; money?: boolean }) {
  const v = cur(c, p);
  if (v == null) return <span className="text-muted">—</span>;
  const d = pctOf(v, prev(c, p));
  return <span className="whitespace-nowrap"><span className="font-semibold">{money ? usd(v) : nf(v)}</span> <span className={`text-[13px] ${pctTone(d)}`}>{pctText(d)}</span></span>;
}

/** Число и изменение отдельными клетками — чтобы по каждой можно было сортировать. */
function Num({ c, p, money }: { c: Cmp; p: Period; money?: boolean }) {
  const v = cur(c, p);
  return v == null ? <span className="text-muted">—</span> : <span className="font-semibold">{money ? usd(v) : nf(v)}</span>;
}
function Chg({ c, p }: { c: Cmp; p: Period }) {
  const d = pctOf(cur(c, p), prev(c, p));
  return <span className={pctTone(d)}>{d == null ? "—" : pctText(d) || "0%"}</span>;
}

/** Почему изменился доход: трафик, RPM или оба (пороги — как у сигналов). */
function reason(s: CrmSite, p: Period): { text: string; tone: string } {
  const dr = pctOf(cur(s.revenue, p), prev(s.revenue, p)), dv = pctOf(cur(s.den, p), prev(s.den, p)), drpm = pctOf(cur(s.rpm, p), prev(s.rpm, p));
  if (dr == null) return { text: cur(s.revenue, p) == null ? "нет данных" : "не с чем сравнить", tone: "text-muted" };
  const vDown = dv != null && dv <= -15, rDown = drpm != null && drpm <= -15, vUp = dv != null && dv >= 15, rUp = drpm != null && drpm >= 15;
  if (dr <= -10) return { text: vDown && rDown ? "упали трафик и RPM" : rDown ? "упал RPM" : vDown ? "упал трафик" : "небольшое снижение", tone: "text-danger" };
  if (dr >= 10) return { text: vUp && rUp ? "выросли трафик и RPM" : rUp ? "вырос RPM" : vUp ? "вырос трафик" : "небольшой рост", tone: "text-ok" };
  if (rDown) return { text: "RPM упал, трафик вытянул", tone: "text-warn" };
  return { text: "без изменений", tone: "text-muted" };
}

const addD = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/**
 * График за 30 дней: одна или несколько линий на общей шкале. При наведении — вертикальная метка и точные значения за этот день.
 * end — дата последней точки; у каждого ряда свой цвет, подпись и сумма за 30 дней.
 */
/** Три графика за 30 дней для «Сегодня». Отдельный клиентский компонент: серверной странице нельзя передавать сюда функции. */
export function TodayCharts({ visits, clicks, revenue, vEnd, cEnd, rEnd }: { visits: number[]; clicks: number[]; revenue: number[]; vEnd: string; cEnd: string; rEnd: string }) {
  return (
    <div className="mb-7 grid gap-6 rounded-xl border border-line bg-surface p-4 lg:grid-cols-3">
      <Chart title="Визиты людей (Метрика)" end={vEnd} fmt={nf} series={[{ name: "Метрика", color: "var(--color-info)", data: visits }]} />
      <Chart title="Клики на сайт (Pinterest)" end={cEnd} fmt={nf} series={[{ name: "Pinterest", color: "#c8232c", data: clicks }]} />
      <Chart title="Доход рекламы" end={rEnd} fmt={usd} series={[{ name: "Доход", color: "var(--color-ok)", data: revenue }]} />
    </div>
  );
}

/** Доля кликов на сайт (клики на сайт ÷ показы аккаунта) за 30 дней до последнего дня, за который Pinterest отдал оба числа. */
function RateChart({ d }: { d?: CrmDash }) {
  const oc = d?.m.oc, im = d?.m.im;
  if (!d || !oc || !im) return null;
  let last = d.n - 1; while (last >= 0 && (oc[last] == null || im[last] == null)) last--;
  if (last < 29) return null;
  const idx = Array.from({ length: 30 }, (_, k) => last - 29 + k);
  const data = idx.map((i) => ((im[i] ?? 0) > 0 ? Math.round(((oc[i] ?? 0) / (im[i] as number)) * 100000) / 1000 : 0));
  const so = idx.reduce((a, i) => a + (oc[i] ?? 0), 0), si = idx.reduce((a, i) => a + (im[i] ?? 0), 0);
  const pc = (n: number) => `${n.toFixed(n < 1 ? 2 : 1).replace(".", ",")}%`;
  return <Chart title="Доля кликов на сайт (клики ÷ показы)" end={addD(d.end, last - (d.n - 1))} fmt={pc} total={`за 30 дней ${si > 0 ? pc((so / si) * 100) : "—"} · макс. за день ${pc(Math.max(...data))}`} series={[{ name: "Доля кликов", color: "#c8232c", data }]} />;
}

export function Chart({ title, end, series, fmt, total }: { title: string; end: string; series: { name: string; color: string; data: number[] }[]; fmt: (n: number) => string; total?: string }) {
  const [hover, setHover] = useState<number | null>(null);
  const live = series.filter((x) => x.data.length > 1);
  if (!live.length || !end) return <div className="text-[13px] text-muted">{title}: нет данных</div>;
  const n = live[0].data.length, max = Math.max(1, ...live.flatMap((x) => x.data)), W = 420, H = 80;
  const x = (i: number) => (i / (n - 1)) * W, y = (v: number) => H - 4 - (v / max) * (H - 12);
  const i = hover ?? n - 1; const day = addD(end, i - (n - 1));
  return (
    <div>
      <div className="mb-1 flex flex-wrap items-baseline justify-between gap-x-3 text-[13px]">
        <span className="text-muted">{title}, 30 дней по {dm(end)}</span>
        <span className="tabular-nums">
          <span className={hover == null ? "text-muted" : "font-semibold"}>{wd(day)} {dm(day)}:</span>{" "}
          {live.map((sr, k) => <span key={sr.name}>{k > 0 ? " · " : ""}{live.length > 1 ? <><span className="inline-block h-2 w-2 rounded-full align-middle" style={{ background: sr.color }} /> {sr.name} </> : null}<b>{fmt(sr.data[i])}</b></span>)}
        </span>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} className="h-[80px] w-full cursor-crosshair" preserveAspectRatio="none" role="img" aria-label={`${title} за 30 дней`}
        onMouseMove={(e) => { const r = e.currentTarget.getBoundingClientRect(); setHover(Math.max(0, Math.min(n - 1, Math.round(((e.clientX - r.left) / r.width) * (n - 1))))); }} onMouseLeave={() => setHover(null)}>
        <line x1="0" y1={H - 4} x2={W} y2={H - 4} stroke="var(--color-line-2)" strokeWidth="1" />
        {live.map((sr) => <polyline key={sr.name} fill="none" stroke={sr.color} strokeWidth="2" vectorEffect="non-scaling-stroke" points={sr.data.map((v, k) => `${x(k).toFixed(1)},${y(v).toFixed(1)}`).join(" ")} />)}
        {hover != null && <line x1={x(i)} y1="0" x2={x(i)} y2={H - 4} stroke="var(--color-muted)" strokeWidth="1" vectorEffect="non-scaling-stroke" strokeDasharray="3 3" />}
        {hover != null && live.map((sr) => <circle key={sr.name} cx={x(i)} cy={y(sr.data[i])} r="3" fill={sr.color} vectorEffect="non-scaling-stroke" />)}
      </svg>
      <div className="mt-0.5 flex flex-wrap justify-between gap-x-3 text-[12.5px] text-muted tabular-nums">
        <span>{dm(addD(end, -(n - 1)))}</span>
        {total != null ? <span>{total}</span> : (
        <span>{live.map((sr, k) => <span key={sr.name}>{k > 0 ? " · " : ""}{live.length > 1 ? `${sr.name} ` : "за 30 дней "}<b className="text-ink-2">{fmt(sr.data.reduce((a, b) => a + b, 0))}</b></span>)}{live.length === 1 ? ` · макс. за день ${fmt(Math.max(...live[0].data))}` : ""}</span>
        )}
        <span>{dm(end)}</span>
      </div>
    </div>
  );
}

/**
 * Кластеры статей сайта в карточке: написан или нет, сколько статей, когда писали последний раз, трафик за 7 дней и изменение.
 * «Не написан» — кластер есть у других сайтов этой же ниши и команды, а у этого сайта статей нет.
 */
function SiteClusters({ site, clusters, today }: { site: CrmSite; clusters: CrmCluster[]; today: string }) {
  const own = clusters.filter((c) => c.site === site.site).sort((a, b) => b.v7 - a.v7 || b.pub - a.pub);
  const have = new Set(own.map((c) => c.key));
  const missing = [...new Map(clusters.filter((c) => c.team === site.team && c.kind === site.kind && c.key !== "old" && !have.has(c.key)).map((c) => [c.key, c.title])).entries()];
  if (!own.length && !missing.length) return null;
  const ago = (d: string) => Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${d}T00:00:00Z`)) / 86_400_000);
  return (
    <div>
      <div className="mb-1 text-[12.5px] text-muted">Кластеры статей · трафик за 7 дней против предыдущих 7 (Метрика, все статьи кластера)</div>
      <table className="w-full text-[13px]">
        <thead><tr className="text-muted"><th className="py-1 text-left font-medium">Кластер</th><th className="py-1 text-right font-medium" title="Опубликовано / всего в работе">Статей</th><th className="py-1 text-right font-medium">Последняя статья</th><th className="py-1 text-right font-medium">Не писали</th><th className="py-1 text-right font-medium">Визиты 7 дн</th><th className="py-1 text-right font-medium">Пред. 7</th><th className="py-1 text-right font-medium">Δ</th></tr></thead>
        <tbody>
          {own.map((c) => { const d = pctOf(c.v7, c.p7); const n = c.last ? ago(c.last) : null; return (
            <tr key={c.key} className="border-t border-line/60">
              <td className="py-1 font-medium">{c.title}</td>
              <td className="py-1 text-right tabular-nums">{c.copy ? (c.copy >= c.pub ? `${nf(c.copy)} (М)` : `${nf(c.pub - c.copy)} + ${nf(c.copy)} (М)`) : nf(c.pub)}{c.total > c.pub ? <span className="text-muted"> / {nf(c.total)}</span> : null}</td>
              <td className="py-1 text-right tabular-nums">{c.last ? `${dm(c.last)}.${c.last.slice(2, 4)}` : "—"}</td>
              <td className={`py-1 text-right tabular-nums ${n != null && n >= 30 ? "text-warn" : ""}`}>{n == null ? "—" : `${n} дн.`}</td>
              <td className="py-1 text-right tabular-nums font-semibold">{c.traffic ? nf(c.v7) : <span className="font-normal text-muted">нет Метрики</span>}</td>
              <td className="py-1 text-right tabular-nums">{c.traffic ? nf(c.p7) : ""}</td>
              <td className={`py-1 text-right tabular-nums ${pctTone(d)}`}>{!c.traffic || d == null ? "—" : pctText(d) || "0%"}</td>
            </tr>
          ); })}
          {missing.map(([k, title]) => (
            <tr key={k} className="border-t border-line/60 text-muted"><td className="py-1">{title}</td><td className="py-1 text-right" colSpan={6}>не написан</td></tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function UpStrip({ up, today }: { up: UpDay[]; today: string }) {
  return (
    <div className="flex gap-1">
      {up.map((u) => (
        <div key={u.day} title={`${wd(u.day)} ${dm(u.day)}${u.day === today ? " (сегодня)" : ""}: ${u.state === "ok" ? (u.fact != null ? (u.factFinal ? `план ${u.pins}, факт в Pinterest ${u.fact}${u.short ? " — потеря больше 10%" : ""}` : `залито ${u.pins}; уже вышло ${u.fact}, остальные выходят по расписанию, итог — через сутки`) : `залито ${u.pins || ""}`) : u.text}`}
          className={`min-w-[44px] flex-1 rounded px-1 py-1 text-center text-[12.5px] leading-tight ${u.short ? "bg-orange-200 text-orange-900" : UP_TONE[u.state]}`}>
          <div className="opacity-70">{dm(u.day)}</div>
          <div className="truncate font-medium">{u.state === "ok" ? (u.fact != null && u.factFinal ? `${u.fact}/${u.pins}` : u.pins || "✓") : u.state === "none" ? "—" : u.text}</div>
        </div>
      ))}
    </div>
  );
}

export function CrmSites({ sites, teams, signals, clusters, today, initialQ, initialTeam, initialView }: { sites: CrmSite[]; teams: CrmTeam[]; signals: CrmSignal[]; clusters: CrmCluster[]; today: string; initialQ: string; initialTeam: string; initialView: string }) {
  const [team, setTeam] = useState(teams.some((t) => t.slug === initialTeam) ? initialTeam : "");
  const [view, setView] = useState<View>(VIEWS.some((v) => v[0] === initialView) ? (initialView as View) : "traffic");
  const [period, setPeriod] = useState<Period>("d");
  const [kind, setKind] = useState("");
  const [onlyBad, setOnlyBad] = useState(false);
  const [q, setQ] = useState(initialQ);
  const [sort, setSort] = useState<string>("");
  const [dir, setDir] = useState<"desc" | "asc">("desc");
  const [problem, setProblem] = useState("");
  const [change, setChange] = useState("");
  const [onlyNew, setOnlyNew] = useState(false);
  const [open, setOpen] = useState<string>(initialQ ? (sites.find((s) => s.site === initialQ) ?? (sites.filter((s) => s.site.includes(initialQ)).length === 1 ? sites.find((s) => s.site.includes(initialQ)) : undefined))?.site ?? "" : "");

  const bySite = useMemo(() => { const m = new Map<string, CrmSignal[]>(); for (const s of signals) if (s.site) (m.get(s.site) ?? m.set(s.site, []).get(s.site)!).push(s); return m; }, [signals]);
  const bad = (s: CrmSite) => (bySite.get(s.site) ?? []).filter((x) => x.sev !== "good");
  const kinds = useMemo(() => [...new Set(sites.map((s) => s.kind).filter(Boolean))].sort(), [sites]);
  const okDays = (s: CrmSite) => s.up.filter((u) => u.state === "ok").length;
  const upPins = (s: CrmSite) => s.up.reduce((n, u) => n + (u.state === "ok" ? u.pins : 0), 0);

  // Сортировка по умолчанию — главный показатель вида; клик по заголовку меняет.
  const sorters: Record<string, (s: CrmSite) => number> = {
    visits: (s) => cur(s.visits, period) ?? -1, pinVisits: (s) => cur(s.pinVisits, period) ?? -1, clicks: (s) => cur(s.clicks, period) ?? -1, impressions: (s) => cur(s.impressions, period) ?? -1,
    dVisits: (s) => pctOf(cur(s.visits, period), prev(s.visits, period)) ?? -9999,
    dClicks: (s) => pctOf(cur(s.clicks, period), prev(s.clicks, period)) ?? -9999,
    dPinVisits: (s) => pctOf(cur(s.pinVisits, period), prev(s.pinVisits, period)) ?? -9999, dImpressions: (s) => pctOf(cur(s.impressions, period), prev(s.impressions, period)) ?? -9999,
    since: (s) => (s.since ? Date.parse(s.since) / 86_400_000 : -1),
    dDen: (s) => pctOf(cur(s.den, period), prev(s.den, period)) ?? -9999,
    revenue: (s) => cur(s.revenue, period) ?? -1, rpm: (s) => cur(s.rpm, period) ?? -1, den: (s) => cur(s.den, period) ?? -1,
    dRevenue: (s) => pctOf(cur(s.revenue, period), prev(s.revenue, period)) ?? -9999, dRpm: (s) => pctOf(cur(s.rpm, period), prev(s.rpm, period)) ?? -9999,
    okDays: (s) => okDays(s), upPins: (s) => upPins(s),
    stock: (s) => s.stock ?? 9999,
  };
  const defSort: Record<View, string> = { traffic: "visits", revenue: "revenue", upload: "okDays", pins: "stock" };
  const sortKey = sorters[sort] ? sort : defSort[view];
  const chg = (c: Cmp) => pctOf(cur(c, period), prev(c, period));
  /** Проблемы для фильтра: считаются по выбранному периоду (пороги те же, что в колонке «Что случилось»). */
  const PROBLEMS: [string, string, (s: CrmSite) => boolean][] = [
    ["traffic", "упал трафик (от −15%)", (s) => (chg(s.visits) ?? 0) <= -15],
    ["revenue", "упал доход (от −10%)", (s) => (chg(s.revenue) ?? 0) <= -10],
    ["rpm", "упал RPM (от −15%)", (s) => (chg(s.rpm) ?? 0) <= -15],
    ["rpmflat", "RPM упал, а трафик нет", (s) => (chg(s.rpm) ?? 0) <= -15 && (chg(s.den) ?? chg(s.visits) ?? -100) > -15],
    ["clicks", "упали клики Pinterest (от −15%)", (s) => (chg(s.clicks) ?? 0) <= -15],
    ["imp", "упали показы Pinterest (от −15%)", (s) => (chg(s.impressions) ?? 0) <= -15],
    ["pinUp", "выросли клики или показы Pinterest (от +15%)", (s) => (chg(s.clicks) ?? 0) >= 15 || (chg(s.impressions) ?? 0) >= 15],
    ["upload", "сбой заливки", (s) => (bySite.get(s.site) ?? []).some((x) => x.group === "upload" && x.sev !== "good")],
    ["stock", "мало пинов в запасе", (s) => s.inPins && s.stock != null && s.stock < 7],
    ["profile", "нет профиля Dolphin", (s) => s.inPins && !s.profile],
    ["grow", "рост трафика или дохода (от +15%)", (s) => (chg(s.visits) ?? 0) >= 15 || (chg(s.revenue) ?? 0) >= 15],
  ];
  const probFn = PROBLEMS.find((p) => p[0] === problem)?.[2];
  /** Показатель, к которому применяется фильтр «Изменение»: тот, по которому сейчас сортировка. */
  const METRIC: Record<string, [keyof CrmSite, string]> = {
    visits: ["visits", "визиты"], dVisits: ["visits", "визиты"], pinVisits: ["pinVisits", "визиты с Pinterest"], dPinVisits: ["pinVisits", "визиты с Pinterest"],
    clicks: ["clicks", "клики Pinterest"], dClicks: ["clicks", "клики Pinterest"], impressions: ["impressions", "показы"], dImpressions: ["impressions", "показы"],
    revenue: ["revenue", "доход"], dRevenue: ["revenue", "доход"], rpm: ["rpm", "RPM"], dRpm: ["rpm", "RPM"], den: ["den", "визиты сети"], dDen: ["den", "визиты сети"],
  };
  const metric = METRIC[sortKey] ?? (view === "revenue" ? METRIC.revenue : METRIC.visits);
  const changeFn = (s: CrmSite): boolean => {
    if (!change) return true;
    const p = chg(s[metric[0]] as Cmp); if (p == null) return false;
    const n = Number(change); return n < 0 ? p <= n : p >= n;
  };
  const SORTS: Record<View, [string, string][]> = {
    traffic: [["visits", "визиты"], ["dVisits", "изменение визитов, %"], ["pinVisits", "визиты с Pinterest"], ["dPinVisits", "изменение визитов с Pinterest, %"], ["clicks", "клики Pinterest"], ["dClicks", "изменение кликов, %"], ["impressions", "показы Pinterest"], ["dImpressions", "изменение показов, %"], ["since", "старт сайта (новые сверху)"]],
    revenue: [["revenue", "доход"], ["dRevenue", "изменение дохода, %"], ["rpm", "RPM"], ["dRpm", "изменение RPM, %"], ["den", "визиты сети"], ["dDen", "изменение визитов сети, %"]],
    upload: [["okDays", "дней с заливкой"], ["upPins", "залито пинов"]],
    pins: [["stock", "запас пинов"]],
  };
  const list = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const k = dir === "desc" ? 1 : -1;
    // Сайты без данных по выбранной колонке всегда внизу, в какую бы сторону ни сортировали.
    const empty = (s: CrmSite) => { const v = sorters[sortKey](s); return v === -9999 || v === -1 || v === 9999; };
    return sites.filter((s) => (!team || s.team === team) && (!kind || s.kind === kind) && (!onlyBad || bad(s).length > 0) && (!probFn || probFn(s)) && changeFn(s) && (!onlyNew || s.fresh) && (!needle || s.site.includes(needle)))
      .filter((s) => view !== "upload" && view !== "pins" ? true : s.inPins)
      .sort((a, b) => Number(empty(a)) - Number(empty(b)) || k * (sorters[sortKey](b) - sorters[sortKey](a)) || a.site.localeCompare(b.site));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sites, team, kind, onlyBad, problem, change, onlyNew, q, view, period, sortKey, dir, bySite]);
  // Клик по заголовку: первый раз — по убыванию, второй — по возрастанию. У «изменения» и запаса пинов первым идёт худшее.
  const worstFirst = (k: string) => (k.startsWith("d") && k !== "den") || k === "stock" || k === "okDays";
  const pick = (k: string) => { if (sortKey === k) setDir(dir === "desc" ? "asc" : "desc"); else { setSort(k); setDir(worstFirst(k) ? "asc" : "desc"); } };

  const Th = ({ k, children, hint }: { k?: string; children: React.ReactNode; hint?: string }) => (
    <th title={hint} className={`whitespace-nowrap text-right ${k ? "cursor-pointer select-none hover:text-ink" : ""} ${k && sortKey === k ? "!text-ink" : ""}`} onClick={k ? () => pick(k) : undefined}>{children}{k ? (sortKey === k ? (dir === "desc" ? " ↓" : " ↑") : " ↕") : ""}</th>
  );
  const pLabel = period === "d" ? "день" : period === "w" ? "7 дн" : "30 дн";
  const cols = view === "upload" ? 4 : view === "pins" ? 6 : view === "revenue" ? 9 : 11;

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-1.5">
        <button type="button" className={`tab ${team === "" ? "active" : ""}`} onClick={() => setTeam("")}>Все команды <span className="opacity-60">{sites.length}</span></button>
        {teams.map((t) => <button key={t.slug} type="button" className={`tab ${team === t.slug ? "active" : ""}`} onClick={() => setTeam(t.slug)}>{t.name} <span className="opacity-60">{t.sites}</span></button>)}
      </div>
      <div className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-2 text-[13.5px]">
        <div className="flex items-center gap-1.5"><span className="text-muted">Вид:</span>
          {VIEWS.map(([k, label]) => <button key={k} type="button" className={`tab !py-1 ${view === k ? "active" : ""}`} onClick={() => { setView(k); setSort(""); setDir(worstFirst(defSort[k]) ? "asc" : "desc"); }}>{label}</button>)}
        </div>
        {(view === "traffic" || view === "revenue") && (
          <div className="flex items-center gap-1.5"><span className="text-muted">Период:</span>
            {PERIODS.map(([k, label]) => <button key={k} type="button" className={`tab !py-1 ${period === k ? "active" : ""}`} onClick={() => setPeriod(k)}>{label}</button>)}
          </div>
        )}
        <select className="input !w-auto !py-1" value={kind} onChange={(e) => setKind(e.target.value)}>
          <option value="">Ниша: все</option>
          {kinds.map((k) => <option key={k} value={k}>{k}</option>)}
        </select>
        <select className="input !w-auto !py-1" value={problem} onChange={(e) => setProblem(e.target.value)} title="Оставить только сайты с выбранной проблемой">
          <option value="">Проблема: любая</option>
          {PROBLEMS.map(([k, label, fn]) => <option key={k} value={k}>{label} ({sites.filter((s) => (!team || s.team === team) && fn(s)).length})</option>)}
        </select>
        {(view === "traffic" || view === "revenue") && (
          <select className={`input !w-auto !py-1 ${change ? "!border-brand" : ""}`} value={change} onChange={(e) => setChange(e.target.value)} title="Фильтр по проценту изменения того показателя, по которому идёт сортировка">
            <option value="">Изменение ({metric[1]}): любое</option>
            <option value="-50">упало на 50% и больше</option><option value="-30">упало на 30% и больше</option><option value="-15">упало на 15% и больше</option>
            <option value="15">выросло на 15% и больше</option><option value="30">выросло на 30% и больше</option><option value="50">выросло на 50% и больше</option><option value="100">выросло в 2 раза и больше</option>
          </select>
        )}
        <select className="input !w-auto !py-1" value={sortKey} onChange={(e) => pick(e.target.value)} title="По какой колонке сортировать">
          {SORTS[view].map(([k, label]) => <option key={k} value={k}>Сортировка: {label}</option>)}
        </select>
        <button type="button" className="tab !py-1" onClick={() => setDir(dir === "desc" ? "asc" : "desc")} title="Перевернуть порядок">{dir === "desc" ? "↓ от большего" : "↑ от меньшего"}</button>
        <label className="flex cursor-pointer items-center gap-1.5"><input type="checkbox" checked={onlyBad} onChange={(e) => setOnlyBad(e.target.checked)} /> только с сигналами</label>
        <label className="flex cursor-pointer items-center gap-1.5" title="Первые показы Pinterest или визиты — не раньше 60 дней назад"><input type="checkbox" checked={onlyNew} onChange={(e) => setOnlyNew(e.target.checked)} /> только новые <span className="text-muted">({sites.filter((s) => s.fresh && (!team || s.team === team)).length})</span></label>
        <input className="input !w-52 !py-1" placeholder="поиск по сайту" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <p className="mb-2 text-[13px] text-muted">
        Сайтов: <b className="text-ink">{list.length}</b>
        {(view === "traffic" || view === "revenue") && <> · изменение (Δ) — к {period === "d" ? "тому же дню недели неделей раньше" : period === "w" ? "предыдущим 7 дням" : "предыдущим 30 дням"}; меньше 5% — серым</>}
        {view === "revenue" && <> · RPM — доход на 1000 визитов по счёту Ezoic (у сайта без Ezoic — на 1000 просмотров AdSense)</>}
      </p>

      <div className="table-wrap"><table className="table">
        <thead><tr>
          <th>Сайт</th>
          {view === "traffic" && <><Th k="visits" hint="Визиты людей по Яндекс Метрике, без роботов">Визиты, {pLabel}</Th><Th k="dVisits" hint="Изменение визитов в процентах">Δ визитов</Th><Th k="pinVisits" hint="Визиты с Pinterest по Метрике (примерно половина: приложение приходит без источника)">С Pinterest</Th><Th k="dPinVisits">Δ</Th><Th k="clicks" hint="Клики на сайт по данным самого Pinterest; последний закрытый день сайта">Клики Pinterest</Th><Th k="dClicks">Δ</Th><Th k="impressions" hint="Показы пинов по данным Pinterest">Показы</Th><Th k="dImpressions">Δ</Th><Th k="since" hint="Первый день, когда по сайту появились показы Pinterest или визиты. Сбор идёт с 19.08.2026: у старых сайтов дата не раньше неё">Старт</Th><Th>Данные до</Th></>}
          {view === "revenue" && <><Th k="revenue">Доход, {pLabel}</Th><Th k="dRevenue" hint="Изменение дохода в процентах">Δ дохода</Th><Th k="rpm">RPM</Th><Th k="dRpm" hint="Изменение RPM в процентах">Δ RPM</Th><Th k="den" hint="Визиты по счёту рекламной сети (знаменатель RPM)">Визиты сети</Th><Th k="dDen" hint="Изменение визитов сети в процентах">Δ визитов</Th><Th>Что случилось</Th><Th>Данные до</Th></>}
          {view === "upload" && <><th>Последние 7 дней</th><Th k="okDays">Дней из 7</Th><Th k="upPins">Пинов</Th></>}
          {view === "pins" && <><Th k="stock" hint="До какого дня расписаны готовые пины">Пины до</Th><Th k="stock">Запас</Th><Th>Последняя заливка</Th><Th>Профиль Dolphin</Th><Th>Сигналы</Th></>}
        </tr></thead>
        <tbody>
          {list.map((s) => { const b = bad(s); const isOpen = open === s.site; const why = reason(s, period); return (
            <Fragment key={`${s.team}|${s.site}`}>
              <tr className={`cursor-pointer ${isOpen ? "!bg-brand/10" : ""}`} onClick={() => setOpen(isOpen ? "" : s.site)}>
                <td>
                  <div className="flex items-center gap-2"><span className="font-medium">{s.site}</span>{s.fresh && <span className="rounded bg-info-soft px-1.5 py-0.5 text-[11.5px] font-medium text-info" title={`Новый сайт: данные с ${dm(s.since)}`}>новый</span>}{b.length > 0 && <span className={`h-2 w-2 rounded-full ${b.some((x) => x.sev === "bad") ? "bg-danger" : "bg-brand"}`} title={b.map((x) => x.text).join("\n")} />}</div>
                  <div className="text-[12.5px] text-muted">{TEAM_NAME[s.team] ?? s.team}{s.kind ? ` · ${s.kind}` : ""}</div>
                </td>
                {view === "traffic" && <>
                  <td className="text-right tabular-nums"><Num c={s.visits} p={period} /></td>
                  <td className="text-right tabular-nums"><Chg c={s.visits} p={period} /></td>
                  <td className="text-right tabular-nums"><Num c={s.pinVisits} p={period} /></td>
                  <td className="text-right tabular-nums"><Chg c={s.pinVisits} p={period} /></td>
                  <td className="text-right tabular-nums"><Num c={s.clicks} p={period} /></td>
                  <td className="text-right tabular-nums"><Chg c={s.clicks} p={period} /></td>
                  <td className="text-right tabular-nums"><Num c={s.impressions} p={period} /></td>
                  <td className="text-right tabular-nums"><Chg c={s.impressions} p={period} /></td>
                  <td className="text-right tabular-nums text-[13px] text-muted">{s.since ? `${dm(s.since)}.${s.since.slice(2, 4)}` : "—"}</td>
                  <td className="text-right text-[13px] text-muted whitespace-nowrap">{[s.mDay && `Метрика ${dm(s.mDay)}`, s.pDay && `Pinterest ${dm(s.pDay)}`].filter(Boolean).join(" · ") || "нет источников"}</td>
                </>}
                {view === "revenue" && <>
                  <td className="text-right tabular-nums"><Num c={s.revenue} p={period} money /></td>
                  <td className="text-right tabular-nums"><Chg c={s.revenue} p={period} /></td>
                  <td className="text-right tabular-nums"><Num c={s.rpm} p={period} money /></td>
                  <td className="text-right tabular-nums"><Chg c={s.rpm} p={period} /></td>
                  <td className="text-right tabular-nums"><Num c={s.den} p={period} /></td>
                  <td className="text-right tabular-nums"><Chg c={s.den} p={period} /></td>
                  <td className={`text-right ${why.tone}`}>{why.text}</td>
                  <td className="text-right text-[13px] text-muted">{s.rDay ? dm(s.rDay) : "сеть не подключена"}</td>
                </>}
                {view === "upload" && <>
                  <td className="min-w-[360px]"><UpStrip up={s.up} today={today} /></td>
                  <td className="text-right tabular-nums font-semibold">{okDays(s)}</td>
                  <td className="text-right tabular-nums">{nf(upPins(s))}</td>
                </>}
                {view === "pins" && <>
                  <td className="text-right tabular-nums">{s.until ? dm(s.until) + "." + s.until.slice(2, 4) : <span className="text-muted">нет пинов</span>}</td>
                  <td className={`text-right tabular-nums font-semibold ${s.stock == null ? "text-muted" : s.stock < 3 ? "text-danger" : s.stock < 7 ? "text-warn" : ""}`}>{s.stock == null ? "—" : s.stock < 0 ? "закончились" : `${s.stock} дн.`}</td>
                  <td className="text-right tabular-nums">{s.upLast ? dm(s.upLast) : <span className="text-muted">не было</span>}</td>
                  <td className={`text-right ${s.profile ? "" : "text-warn"}`}>{s.profile ? "есть" : "нет"}</td>
                  <td className="text-right text-[13px] text-muted">{b.length || ""}</td>
                </>}
              </tr>
              {isOpen && (
                <tr className="!bg-surface-2/60 hover:!bg-surface-2/60"><td colSpan={cols}>
                  <div className="sticky left-0 grid w-[min(1500px,calc(100vw-22rem))] max-w-full gap-6 py-2 lg:grid-cols-2">
                    <div className="space-y-4">
                      <div className="grid grid-cols-2 gap-x-6 gap-y-2 text-[14px] sm:grid-cols-3">
                        {([["Визиты, день", s.visits, "d", false], ["Визиты, 7 дн", s.visits, "w", false], ["Визиты, 30 дн", s.visits, "m", false], ["Доход, день", s.revenue, "d", true], ["Доход, 7 дн", s.revenue, "w", true], ["Доход, 30 дн", s.revenue, "m", true], ["RPM, 7 дн", s.rpm, "w", true], ["Клики Pinterest, 7 дн", s.clicks, "w", false], ["Клики Pinterest, 30 дн", s.clicks, "m", false], ["С Pinterest (Метрика), 30 дн", s.pinVisits, "m", false]] as [string, Cmp, Period, boolean][]).map(([label, c, p, money]) => (
                          <div key={label}><div className="text-[12.5px] text-muted">{label}</div><Val c={c} p={p} money={money} /></div>
                        ))}
                      </div>
                      <div><div className="mb-1 text-[12.5px] text-muted">Заливка, 7 дней · пины до {s.until ? dm(s.until) : "—"}{s.stock != null ? ` (запас ${s.stock} дн.)` : ""}{s.profile ? "" : " · профиля Dolphin нет"}</div><UpStrip up={s.up} today={today} /></div>
                      {(bySite.get(s.site) ?? []).length > 0 && (
                        <ul className="space-y-1 text-[13.5px]">
                          {(bySite.get(s.site) ?? []).map((x, i) => <li key={i} className="flex gap-2"><span className={`mt-[7px] h-2 w-2 shrink-0 rounded-full ${x.sev === "bad" ? "bg-danger" : x.sev === "warn" ? "bg-brand" : "bg-ok"}`} /><span>{x.text}</span></li>)}
                        </ul>
                      )}
                      <SiteClusters site={s} clusters={clusters} today={today} />
                    </div>
                    <div className="space-y-4">
                      <Chart title="Визиты людей (Метрика)" end={s.vEnd ?? s.mDay} fmt={nf} series={[{ name: "Метрика", color: "var(--color-info)", data: s.sVisits }]} />
                      <Chart title="Клики на сайт (Pinterest)" end={s.pDay} fmt={nf} series={[{ name: "Pinterest", color: "#c8232c", data: s.sClicks ?? [] }]} />
                      <Chart title="Доход по сетям" end={s.rEnd ?? s.rDay} fmt={usd} series={Object.keys(s.sRevBy ?? {}).length > 1
                        ? [{ name: "Всего", color: "var(--color-ink)", data: s.sRevenue }, ...Object.entries(s.sRevBy).map(([src, data]) => ({ name: NET[src]?.[0] ?? src, color: NET[src]?.[1] ?? "var(--color-muted)", data }))]
                        : [{ name: NET[Object.keys(s.sRevBy ?? {})[0]]?.[0] ?? "Доход", color: "var(--color-ok)", data: s.sRevenue }]} />
                      <RateChart d={s.dash} />
                      {Object.keys(s.sRevBy ?? {}).length > 0 && (
                        <div className="text-[13px] text-ink-2">Доход за 30 дней по сетям: {Object.entries(s.sRevBy).map(([src, data], k) => <span key={src}>{k > 0 ? " · " : ""}{NET[src]?.[0] ?? src} <b>{usd(data.reduce((a, b) => a + b, 0))}</b></span>)}</div>
                      )}
                      <Link href={`/pinterest/analytics/urls?site=${encodeURIComponent(s.site)}`} className="mr-4 inline-block text-[13.5px] text-brand hover:underline" onClick={(e) => e.stopPropagation()}>Страницы этого сайта →</Link>
                      <a href={`https://${s.site}`} target="_blank" rel="noreferrer" className="inline-block text-[13.5px] text-brand hover:underline" onClick={(e) => e.stopPropagation()}>Открыть сайт ↗</a>
                    </div>
                    <div className="space-y-4 lg:col-span-2">
                      {s.dash ? <SiteDash d={s.dash} /> : null}
                    </div>
                  </div>
                </td></tr>
              )}
            </Fragment>
          ); })}
        </tbody>
      </table></div>
      {!list.length && <p className="py-6 text-center text-[14px] text-muted">Под эти фильтры сайтов нет.</p>}
    </div>
  );
}
