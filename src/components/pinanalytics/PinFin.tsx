"use client";

import { Fragment, useMemo, useState } from "react";
import type { PinFin as Data, FinCost } from "@/lib/projects/pinfin";

const usd = (n: number) => `$${n.toLocaleString("ru-RU", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const usd0 = (n: number) => `$${Math.round(n).toLocaleString("ru-RU")}`;
const nf = (n: number) => Math.round(n).toLocaleString("ru-RU");
const MONTHS = ["январь", "февраль", "март", "апрель", "май", "июнь", "июль", "август", "сентябрь", "октябрь", "ноябрь", "декабрь"];
const mName = (m: string) => `${MONTHS[Number(m.slice(5)) - 1]} ${m.slice(0, 4)}`;
const mShort = (m: string) => `${MONTHS[Number(m.slice(5)) - 1].slice(0, 3)} ${m.slice(2, 4)}`;
const NETS: [string, string, string][] = [["ezoic", "Ezoic", "#0e6245"], ["adsense", "AdSense", "#2563eb"], ["mediavine", "Mediavine", "#b45309"]];
/** Группа расхода: новые статьи / мешап / блог / пины / прочее. */
const group = (c: { tool: string; kind: string }) => (c.tool === "pins" ? "pins" : c.tool === "blog" ? "blog" : c.tool === "articles" ? (c.kind === "Мешап" ? "mash" : "art") : "other");
const GROUPS: [string, string, string][] = [["art", "Новые статьи", "#7c3aed"], ["mash", "Мешап", "#db2777"], ["blog", "Блог", "#0891b2"], ["pins", "Пины", "#c8232c"], ["other", "Прочее", "#78716c"]];
const TOOL_NAME: Record<string, string> = { fashion: "Статьи под Google", news: "Новости (Discover)", domains: "Подбор доменов", deepl: "Перевод DeepL", competitors: "Анализ конкурентов", social: "Соцсети", stylist: "Стилист", "прочее": "Прочее" };
const kindName = (k: string) => TOOL_NAME[k] ?? k;
/** Чьи аккаунты сетей: команда аккаунта → человек. Ключи Zewex — аккаунты Ярослава, WexOra — Никиты. */
const OWNER: Record<string, string> = { zewex: "Ярослав", wexora: "Никита" };
const sum = <T,>(a: T[], f: (x: T) => number) => a.reduce((s, x) => s + f(x), 0);
const tone = (n: number) => (n > 0.005 ? "text-ok" : n < -0.005 ? "text-danger" : "text-muted");
const cell = (n: number | undefined) => (n ? usd(n) : <span className="text-muted">—</span>);
/** Штуки (статьи): одна статья платит нескольким сервисам, поэтому по сервисам берём максимум, а не сумму. */
function items(rows: FinCost[], keyOf: (c: FinCost) => string): Map<string, number> {
  const per = new Map<string, Map<string, number>>();
  for (const c of rows) { const m = per.get(keyOf(c)) ?? per.set(keyOf(c), new Map()).get(keyOf(c))!; const k = `${c.m}|${c.team}|${c.site}|${c.kind}|${c.cl ?? ""}`; m.set(k, Math.max(m.get(k) ?? 0, c.items)); }
  return new Map([...per].map(([k, m]) => [k, [...m.values()].reduce((a, b) => a + b, 0)]));
}

type MonthRow = { m: string; rev: number; cost: number; g: Record<string, number>; n: Record<string, number> };

/** Доход и расход по месяцам: два столбика на месяц, внутри — сети и группы расхода. Подсказка при наведении на любой кусок. */
function MonthChart({ rows, pick, picked }: { rows: MonthRow[]; pick?: (m: string) => void; picked?: string }) {
  const max = Math.max(1, ...rows.map((r) => Math.max(r.rev, r.cost)));
  const H = 180, bw = 34, gap = 46, left = 8, W = left + rows.length * (bw * 2 + gap);
  const stack = (x: number, parts: [string, number, string][]) => { let y = H; return parts.filter((p) => p[1] > 0).map(([name, v, color]) => { const h = (v / max) * (H - 24); y -= h; return <rect key={name} x={x} y={y} width={bw} height={h} fill={color}><title>{`${name}: ${usd(v)}`}</title></rect>; }); };
  return (
    <div className="overflow-x-auto">
      <svg viewBox={`0 0 ${W} ${H + 44}`} style={{ width: Math.min(W * 1.6, 900), maxWidth: "100%" }} role="img" aria-label="Доход и расход по месяцам">
        <line x1="0" y1={H} x2={W} y2={H} stroke="var(--color-line-2)" />
        {rows.map((r, i) => {
          const x = left + i * (bw * 2 + gap);
          return (
            <g key={r.m} onClick={() => pick?.(r.m)} style={{ cursor: pick ? "pointer" : "default" }}>
              {picked === r.m && <rect x={x - 8} y={0} width={bw * 2 + 20} height={H + 40} fill="var(--color-warn-soft, rgba(250,204,21,.15))" rx="6" />}
              {stack(x, NETS.map(([k, n, c]) => [n, r.n[k] ?? 0, c]))}
              {stack(x + bw + 4, GROUPS.map(([k, n, c]) => [n, r.g[k] ?? 0, c]))}
              <text x={x + bw / 2} y={H - (r.rev / max) * (H - 24) - 5} textAnchor="middle" fontSize="10.5" fill="var(--color-ink-2)">{r.rev ? usd0(r.rev) : ""}</text>
              <text x={x + bw + 4 + bw / 2} y={H - (r.cost / max) * (H - 24) - 5} textAnchor="middle" fontSize="10.5" fill="var(--color-ink-2)">{r.cost ? usd0(r.cost) : ""}</text>
              <text x={x + bw + 2} y={H + 16} textAnchor="middle" fontSize="11.5" fill="var(--color-ink)">{mShort(r.m)}</text>
              <text x={x + bw / 2} y={H + 32} textAnchor="middle" fontSize="9.5" fill="var(--color-muted)">доход</text>
              <text x={x + bw + 4 + bw / 2} y={H + 32} textAnchor="middle" fontSize="9.5" fill="var(--color-muted)">расход</text>
            </g>
          );
        })}
      </svg>
      <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-[12.5px] text-muted">
        {[...NETS, ...GROUPS].map(([k, n, c]) => <span key={k}><span className="mr-1 inline-block h-2.5 w-2.5 rounded-sm align-middle" style={{ background: c }} />{n}</span>)}
      </div>
    </div>
  );
}

/** Полоска «доля»: закрашенная часть = value / max. */
const Bar = ({ value, max, color }: { value: number; max: number; color: string }) => (
  <div className="h-1.5 w-full min-w-[60px] rounded-full bg-surface-2"><div className="h-1.5 rounded-full" style={{ width: `${Math.max(0, Math.min(100, max > 0 ? (value / max) * 100 : 0))}%`, background: color }} /></div>
);

type SiteSort = "rev" | "cost" | "diff";

export function PinFin({ data }: { data: Data }) {
  const [team, setTeam] = useState("");
  const [period, setPeriod] = useState(""); // "" — весь период
  const [sort, setSort] = useState<SiteSort>("rev");
  const [open, setOpen] = useState("");
  const teamName = useMemo(() => new Map(data.teams.map((t) => [t.id, t.name])), [data.teams]);
  const teams = useMemo(() => data.teams.filter((t) => data.costs.some((c) => c.team === t.id) || data.revs.some((r) => r.team === t.id)), [data]);
  const nowMonth = data.at.slice(0, 7);
  const title = (k: string) => data.clTitles?.[k] ?? k;
  const inTeam = <T extends { team: string }>(a: T[]) => a.filter((x) => !team || x.team === team);
  const inPeriod = <T extends { m: string }>(a: T[]) => a.filter((x) => !period || x.m === period);
  const costsT = useMemo(() => inTeam(data.costs), [data.costs, team]); // eslint-disable-line react-hooks/exhaustive-deps
  const revsT = useMemo(() => inTeam(data.revs), [data.revs, team]); // eslint-disable-line react-hooks/exhaustive-deps
  const clsT = useMemo(() => inTeam(data.cls ?? []), [data.cls, team]); // eslint-disable-line react-hooks/exhaustive-deps
  const costs = useMemo(() => inPeriod(costsT), [costsT, period]); // eslint-disable-line react-hooks/exhaustive-deps
  const revs = useMemo(() => inPeriod(revsT), [revsT, period]); // eslint-disable-line react-hooks/exhaustive-deps
  const cls = useMemo(() => inPeriod(clsT), [clsT, period]); // eslint-disable-line react-hooks/exhaustive-deps
  const periodName = period ? mName(period) : `весь период (${mName(data.months[0] ?? nowMonth)} — ${mName(nowMonth)})`;

  const monthRows = (c: FinCost[], r: typeof data.revs): MonthRow[] => data.months.map((m) => {
    const cm = c.filter((x) => x.m === m), rm = r.filter((x) => x.m === m);
    const g: Record<string, number> = {}; for (const x of cm) g[group(x)] = (g[group(x)] ?? 0) + x.usd;
    const n: Record<string, number> = {}; for (const x of rm) n[x.src] = (n[x.src] ?? 0) + x.usd;
    return { m, rev: sum(rm, (x) => x.usd), cost: sum(cm, (x) => x.usd), g, n };
  });
  const byMonth = useMemo(() => monthRows(costsT, revsT), [costsT, revsT]); // eslint-disable-line react-hooks/exhaustive-deps

  const rev = sum(revs, (x) => x.usd), cost = sum(costs, (x) => x.usd);
  // ── на чьи аккаунты сетей пришли деньги: Ярослав (ключи Zewex) / Никита (ключи WexOra) ──
  const owners = useMemo(() => {
    const m = new Map<string, { rev: number; n: Record<string, number>; sites: Map<string, { rev: number; n: Record<string, number> }> }>();
    for (const r of revs) {
      const k = r.acc ?? "";
      const o = m.get(k) ?? m.set(k, { rev: 0, n: {}, sites: new Map() }).get(k)!;
      o.rev += r.usd; o.n[r.src] = (o.n[r.src] ?? 0) + r.usd;
      const s = o.sites.get(r.site) ?? o.sites.set(r.site, { rev: 0, n: {} }).get(r.site)!;
      s.rev += r.usd; s.n[r.src] = (s.n[r.src] ?? 0) + r.usd;
    }
    return [...m].map(([k, o]) => ({ k, ...o, sites: [...o.sites].sort((a, b) => b[1].rev - a[1].rev) })).sort((a, b) => b.rev - a.rev);
  }, [revs]);
  const ownerName = (k: string) => { const t = teamName.get(k); if (!t) return "Аккаунт не определён"; const p = OWNER[t.toLowerCase()]; return p ? `${p} (аккаунты ${t})` : `Аккаунты ${t}`; };
  const nikitaTeam = data.teams.find((t) => t.name.toLowerCase() === "wexora")?.id;
  const [ownOpen, setOwnOpen] = useState("");

  const gTotals = GROUPS.map(([k, n, c]) => ({ k, n, c, v: sum(costs.filter((x) => group(x) === k), (x) => x.usd) })).filter((x) => x.v > 0);

  // ── группы страниц (кластеры): расход на статьи точный, доход расчётный ──
  const clusters = useMemo(() => {
    const by = new Map<string, { key: string; rev: number; fact: number; cost: number; art: number; pins: number; visits: number; sites: Set<string> }>();
    const g = (k: string) => by.get(k) ?? by.set(k, { key: k, rev: 0, fact: 0, cost: 0, art: 0, pins: 0, visits: 0, sites: new Set() }).get(k)!;
    for (const c of cls) { const x = g(c.cl); x.rev += c.usd; x.fact += c.fact ?? 0; x.visits += c.visits; if (c.usd > 0 || c.visits > 0) x.sites.add(c.site); }
    const art = costs.filter((c) => c.tool === "articles" || c.tool === "blog");
    for (const c of art) { const x = g(c.cl ?? ""); x.cost += c.usd; x.art += c.usd; if (c.site) x.sites.add(c.site); }
    for (const c of costs.filter((x) => x.tool === "pins")) { const x = g(c.cl ?? ""); x.cost += c.usd; x.pins += c.usd; }
    const cnt = items(art, (c) => c.cl ?? "");
    return [...by.values()].map((x) => ({ ...x, n: cnt.get(x.key) ?? 0, sites: x.sites.size })).sort((a, b) => b.rev - a.rev);
  }, [cls, costs]);
  const ours = clusters.filter((c) => !["rest", "?", ""].includes(c.key));
  const clMax = Math.max(1, ...ours.map((c) => Math.max(c.rev, c.cost)));

  // ── темы статей: факт из отчёта страниц (доход на 1000 просмотров) ──
  const niches = useMemo(() => {
    const rows = inPeriod(inTeam(data.niches ?? []));
    const by = new Map<string, { niche: string; usd: number; pv: number; pages: number; sites: Set<string> }>();
    for (const r of rows) { const x = by.get(r.niche) ?? by.set(r.niche, { niche: r.niche, usd: 0, pv: 0, pages: 0, sites: new Set() }).get(r.niche)!; x.usd += r.usd; x.pv += r.pv; x.pages += r.pages; x.sites.add(r.site); }
    return [...by.values()].map((x) => ({ ...x, sites: x.sites.size, rpm: x.pv > 0 ? (x.usd / x.pv) * 1000 : 0 })).filter((x) => x.pv >= 100).sort((a, b) => b.rpm - a.rpm);
  }, [data.niches, team, period]); // eslint-disable-line react-hooks/exhaustive-deps
  const rpmMax = Math.max(1, ...niches.map((n) => n.rpm));
  const rpmAll = sum(niches, (n) => n.pv) > 0 ? (sum(niches, (n) => n.usd) / sum(niches, (n) => n.pv)) * 1000 : 0;

  // ── сайты ──
  const sites = useMemo(() => {
    const by = new Map<string, { site: string; team: string; rev: number; n: Record<string, number>; cost: number; g: Record<string, number> }>();
    const get = (site: string, t: string) => by.get(site) ?? by.set(site, { site, team: t, rev: 0, n: {}, cost: 0, g: {} }).get(site)!;
    for (const r of revs) { const s = get(r.site, r.team); s.rev += r.usd; s.n[r.src] = (s.n[r.src] ?? 0) + r.usd; }
    for (const c of costs) { if (!c.site) continue; const s = get(c.site, c.team); s.cost += c.usd; s.g[group(c)] = (s.g[group(c)] ?? 0) + c.usd; }
    const val = (s: { rev: number; cost: number }) => (sort === "rev" ? s.rev : sort === "cost" ? s.cost : s.rev - s.cost);
    return [...by.values()].sort((a, b) => val(b) - val(a));
  }, [revs, costs, sort]);

  const kinds = useMemo(() => {
    const by = new Map<string, { kind: string; usd: number; unit: string }>();
    for (const c of costs) { const k = by.get(c.kind) ?? by.set(c.kind, { kind: c.kind, usd: 0, unit: c.tool === "pins" ? "прогонов" : c.tool === "articles" || c.tool === "blog" ? "статей" : "" }).get(c.kind)!; k.usd += c.usd; }
    const cnt = items(costs, (c) => c.kind);
    return [...by.values()].map((k) => ({ ...k, items: cnt.get(k.kind) ?? 0 })).sort((a, b) => b.usd - a.usd);
  }, [costs]);
  const provs = useMemo(() => {
    const by = new Map<string, { usd: number; calls: number; noPrice: number }>();
    for (const c of costs) { const p = by.get(c.prov) ?? by.set(c.prov, { usd: 0, calls: 0, noPrice: 0 }).get(c.prov)!; p.usd += c.usd; p.calls += c.calls; p.noPrice += c.noPrice; }
    return [...by].sort((a, b) => b[1].usd - a[1].usd);
  }, [costs]);

  // ── выводы для решений ──
  const notes = useMemo(() => {
    const out: { tone: string; text: string }[] = [];
    const paid = ours.filter((c) => c.cost >= 5);
    const best = [...paid].filter((c) => c.rev > c.cost).sort((a, b) => b.rev / b.cost - a.rev / a.cost).slice(0, 3);
    for (const c of best) out.push({ tone: "ok", text: `${title(c.key)}: на $1 расхода (статьи + пины) — $${(c.rev / c.cost).toFixed(2)} расчётного дохода: потрачено ${usd(c.cost)}, принесла ~${usd(c.rev)}. Кандидат на добавку.` });
    for (const c of paid.filter((x) => x.rev < x.cost).sort((a, b) => (b.cost - b.rev) - (a.cost - a.rev)).slice(0, 4)) out.push({ tone: "warn", text: `${title(c.key)}: потрачено ${usd(c.cost)} (статьи ${usd(c.art)}, пины ${usd(c.pins)}), расчётный доход пока ~${usd(c.rev)} — не окупилась (визитов ${nf(c.visits)}). Свежим статьям нужно время: смотреть в динамике, прежде чем добавлять.` });
    const dead = sites.filter((s) => s.cost >= 10 && s.rev < 1).sort((a, b) => b.cost - a.cost).slice(0, 5);
    if (dead.length) out.push({ tone: "danger", text: `Расход есть, дохода нет: ${dead.map((s) => `${s.site} (${usd(s.cost)})`).join(", ")}. Проверить, стоит ли на сайте реклама и подключён ли её аккаунт к порталу.` });
    const top = [...sites].sort((a, b) => (b.rev - b.cost) - (a.rev - a.cost)).slice(0, 3).filter((s) => s.rev - s.cost > 0);
    if (top.length) out.push({ tone: "ok", text: `Больше всего приносят после вычета API: ${top.map((s) => `${s.site} (${usd(s.rev - s.cost)})`).join(", ")}.` });
    const rest = clusters.find((c) => c.key === "rest"), all = sum(clusters, (c) => c.rev);
    if (rest && all > 0 && rest.rev / all > 0.3) out.push({ tone: "info", text: `${Math.round((rest.rev / all) * 100)}% расчётного дохода (~${usd(rest.rev)}) дают страницы вне наших прогонов — главные, рубрики и старые материалы сайтов. Статьи портала пока дают меньшую часть дохода.` });
    return out;
  }, [ours, sites, clusters]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── карточка сайта ──
  const card = (site: string) => {
    const c = data.costs.filter((x) => x.site === site), r = data.revs.filter((x) => x.site === site), cl = (data.cls ?? []).filter((x) => x.site === site);
    const rows = monthRows(c, r);
    const art = c.filter((x) => x.tool === "articles" || x.tool === "blog");
    const cnt = items(art, (x) => x.cl ?? "");
    const keys = [...new Set([...cl.map((x) => x.cl), ...art.map((x) => x.cl ?? "")])];
    const pins = c.filter((x) => x.tool === "pins");
    const clRows = [...new Set([...keys, ...pins.map((x) => x.cl ?? "")])].map((k) => ({ k, rev: sum(cl.filter((x) => x.cl === k), (x) => x.usd), visits: sum(cl.filter((x) => x.cl === k), (x) => x.visits), cost: sum(art.filter((x) => (x.cl ?? "") === k), (x) => x.usd), pins: sum(pins.filter((x) => (x.cl ?? "") === k), (x) => x.usd), n: cnt.get(k) ?? 0 })).sort((a, b) => b.rev - a.rev);
    const kd = new Map<string, number>(); for (const x of c) kd.set(x.kind, (kd.get(x.kind) ?? 0) + x.usd);
    return (
      <div className="grid gap-6 py-3 lg:grid-cols-2">
        <div>
          <div className="mb-1 text-[14px] font-semibold">{site} · все месяцы</div>
          <MonthChart rows={rows} />
          <table className="table mt-2">
            <thead><tr><th>Месяц</th><th className="text-right">Доход</th><th className="text-right">Расход API</th><th className="text-right">Разница</th></tr></thead>
            <tbody>{[...rows].reverse().filter((x) => x.rev || x.cost).map((x) => <tr key={x.m}><td>{mName(x.m)}</td><td className="text-right tabular-nums">{cell(x.rev)}</td><td className="text-right tabular-nums">{cell(x.cost)}</td><td className={`text-right font-semibold tabular-nums ${tone(x.rev - x.cost)}`}>{usd(x.rev - x.cost)}</td></tr>)}</tbody>
          </table>
        </div>
        <div className="space-y-4">
          <div>
            <div className="mb-1 text-[14px] font-semibold">Группы страниц сайта · весь период</div>
            <table className="table">
              <thead><tr><th>Группа</th><th className="text-right">Статей</th><th className="text-right">Визиты</th><th className="text-right">Статьи</th><th className="text-right">Пины</th><th className="text-right">Доход (расчёт)</th></tr></thead>
              <tbody>{clRows.map((x) => <tr key={x.k}><td>{title(x.k)}</td><td className="text-right tabular-nums">{x.n ? nf(x.n) : "—"}</td><td className="text-right tabular-nums">{x.visits ? nf(x.visits) : "—"}</td><td className="text-right tabular-nums">{cell(x.cost)}</td><td className="text-right tabular-nums">{cell(x.pins)}</td><td className="text-right font-semibold tabular-nums">{x.rev ? `~${usd(x.rev)}` : "—"}</td></tr>)}</tbody>
            </table>
          </div>
          <div>
            <div className="mb-1 text-[14px] font-semibold">На что тратили · весь период</div>
            <table className="table">
              <tbody>{[...kd].sort((a, b) => b[1] - a[1]).map(([k, v]) => <tr key={k}><td>{kindName(k)}</td><td className="text-right font-semibold tabular-nums">{usd(v)}</td></tr>)}{kd.size === 0 && <tr><td className="text-muted">Расходов по ключам на этот сайт не записано.</td></tr>}</tbody>
            </table>
          </div>
        </div>
      </div>
    );
  };

  const TONE: Record<string, string> = { ok: "border-ok bg-ok-soft", warn: "border-warn bg-warn-soft", danger: "border-danger bg-danger-soft", info: "border-line bg-info-soft" };
  return (
    <div className="space-y-7">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={`tab ${team === "" ? "active" : ""}`} onClick={() => setTeam("")}>Все команды</button>
        {teams.map((t) => <button key={t.id} type="button" className={`tab ${team === t.id ? "active" : ""}`} onClick={() => setTeam(t.id)}>{t.name}</button>)}
        <label className="ml-auto text-[14px] text-muted">Период: <select className="input !w-auto !py-1.5 text-[14px]" value={period} onChange={(e) => setPeriod(e.target.value)}><option value="">весь период</option>{[...data.months].reverse().map((m) => <option key={m} value={m}>{mName(m)}{m === nowMonth ? " (идёт)" : ""}</option>)}</select></label>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="kpi"><div className="text-[13px] text-muted">Доход рекламы · {periodName}</div><div className="kpi-value">{usd(rev)}</div><div className="mt-1 text-[12.5px] text-muted">{NETS.map(([k, n]) => { const v = sum(revs.filter((x) => x.src === k), (x) => x.usd); return v ? `${n} ${usd0(v)}` : ""; }).filter(Boolean).join(" · ")}</div></div>
        <div className="kpi"><div className="text-[13px] text-muted">Расход на ключи API</div><div className="kpi-value">{usd(cost)}</div><div className="mt-1 text-[12.5px] text-muted">{gTotals.map((x) => `${x.n} ${usd0(x.v)}`).join(" · ")}</div></div>
        <div className="kpi"><div className="text-[13px] text-muted">Разница (доход − API)</div><div className={`kpi-value ${tone(rev - cost)}`}>{usd(rev - cost)}</div><div className="mt-1 text-[12.5px] text-muted">без людей, прокси и серверов</div></div>
        <div className="kpi"><div className="text-[13px] text-muted">На $1 расхода на API</div><div className="kpi-value">{cost > 0 ? `$${(rev / cost).toFixed(2)}` : "—"}</div><div className="mt-1 text-[12.5px] text-muted">дохода рекламы; расход — {rev > 0 ? `${Math.round((cost / rev) * 100)}% от дохода` : "—"}</div></div>
      </div>

      {owners.length > 0 && (
        <section>
          <div className="mb-1 text-[17px] font-semibold">На чьи аккаунты сетей пришли деньги{team ? ` · сайты ${teamName.get(team)}` : ""} · {periodName}</div>
          <div className="mb-2 text-[13.5px] text-muted">Для расчётов между партнёрами: сайт команды может стоять на аккаунте Ezoic/AdSense/Mediavine другого человека. Нажмите на строку — будут сайты.</div>
          <div className="overflow-x-auto"><table className="table">
            <thead><tr><th>Чьи аккаунты</th><th className="text-right">Всего</th>{NETS.map(([k, n]) => <th key={k} className="text-right">{n}</th>)}</tr></thead>
            <tbody>
              {owners.map((o) => (
                <Fragment key={o.k}>
                  <tr className="cursor-pointer" onClick={() => setOwnOpen(ownOpen === o.k ? "" : o.k)}>
                    <td className="font-medium">{ownOpen === o.k ? "▾" : "▸"} {ownerName(o.k)} <span className="text-[12.5px] text-muted">· сайтов {o.sites.length}</span></td>
                    <td className="text-right font-semibold">{usd(o.rev)}</td>
                    {NETS.map(([k]) => <td key={k} className="text-right">{cell(o.n[k])}</td>)}
                  </tr>
                  {ownOpen === o.k && o.sites.map(([site, s]) => (
                    <tr key={site} className="text-[13.5px]">
                      <td className="pl-7 text-muted">{site}</td>
                      <td className="text-right">{usd(s.rev)}</td>
                      {NETS.map(([k]) => <td key={k} className="text-right">{cell(s.n[k])}</td>)}
                    </tr>
                  ))}
                </Fragment>
              ))}
              {owners.length > 1 && <tr className="font-semibold"><td>Итого</td><td className="text-right">{usd(rev)}</td>{NETS.map(([k]) => <td key={k} className="text-right">{cell(sum(revs.filter((x) => x.src === k), (x) => x.usd))}</td>)}</tr>}
            </tbody>
          </table></div>
          {nikitaTeam && !owners.some((o) => o.k === nikitaTeam) && <div className="mt-1 text-[13px] text-muted">Аккаунты сетей Никиты к порталу не подключены — его доход здесь не виден. Подключить: «Подключения» (AdSense) и «Заливка → Настройки» (Ezoic, Mediavine) с командой WexOra.</div>}
        </section>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <section>
          <div className="mb-2 text-[17px] font-semibold">Доход и расход по месяцам{team ? ` · ${teamName.get(team)}` : ""}</div>
          <MonthChart rows={byMonth} pick={(m) => setPeriod(period === m ? "" : m)} picked={period} />
          <div className="mt-1 text-[13px] text-muted">Нажмите на месяц — всё ниже пересчитается за него. Наведите на цветной кусок — увидите сумму.</div>
        </section>
        <section>
          <div className="mb-2 text-[17px] font-semibold">Что из этого следует · {periodName}</div>
          <div className="space-y-2">
            {notes.map((n, i) => <div key={i} className={`rounded-lg border p-3 text-[14.5px] ${TONE[n.tone]}`}>{n.text}</div>)}
            {notes.length === 0 && <div className="text-[14px] text-muted">За этот период выводов нет: мало данных.</div>}
          </div>
        </section>
      </div>

      <section>
        <div className="mb-1 text-[17px] font-semibold">Группы страниц: сколько потратили и сколько принесли · {periodName}</div>
        <div className="mb-2 text-[13.5px] text-muted">Расход на статьи — точная сумма запросов на статьи группы. Расход на пины — стоимость прогонов пинов, поделённая между группами по числу страниц в прогоне. Доход — расчётный: доход сайта делится между страницами по их визитам (история страниц с {data.histFrom ? data.histFrom.split("-").reverse().join(".") : "—"}).</div>
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>Группа</th><th className="text-right">Сайтов</th><th className="text-right">Статей</th><th className="text-right">Визиты</th><th className="text-right">Статьи</th><th className="text-right">Пины</th><th className="text-right">Расход всего</th><th className="text-right">Доход (расчёт)</th><th className="w-[140px]">Расход / доход</th><th className="text-right">Разница</th><th className="text-right">На $1 расхода</th><th className="text-right">Доход на статью</th></tr></thead>
            <tbody>{clusters.map((c) => {
              const our = !["rest", "?", ""].includes(c.key);
              return (
                <tr key={c.key} className={our ? "" : "text-muted"}>
                  <td className={our ? "font-semibold" : ""}>{title(c.key)}</td>
                  <td className="text-right tabular-nums">{c.sites || "—"}</td>
                  <td className="text-right tabular-nums">{c.n ? nf(c.n) : "—"}</td>
                  <td className="text-right tabular-nums">{c.visits ? nf(c.visits) : "—"}</td>
                  <td className="text-right tabular-nums">{cell(c.art)}</td>
                  <td className="text-right tabular-nums">{cell(c.pins)}</td>
                  <td className="text-right font-semibold tabular-nums">{cell(c.cost)}</td>
                  <td className="text-right font-semibold tabular-nums">{c.rev ? `~${usd(c.rev)}` : "—"}{c.fact > 0.5 ? <div className="text-[12px] font-normal text-muted">из них по факту {usd(c.fact)}</div> : null}</td>
                  <td>{our ? <div className="space-y-1"><Bar value={c.cost} max={clMax} color="#c8232c" /><Bar value={c.rev} max={clMax} color="#0e6245" /></div> : null}</td>
                  <td className={`text-right font-semibold tabular-nums ${our ? tone(c.rev - c.cost) : ""}`}>{our && (c.rev || c.cost) ? usd(c.rev - c.cost) : "—"}</td>
                  <td className="text-right tabular-nums">{our && c.cost >= 1 ? `$${(c.rev / c.cost).toFixed(2)}` : "—"}</td>
                  <td className="text-right tabular-nums">{our && c.n ? `$${(c.rev / c.n).toFixed(3)}` : "—"}</td>
                </tr>
              );
            })}</tbody>
          </table>
        </div>
        <div className="mt-1 text-[13px] text-muted">«Старые статьи» — страницы, написанные не порталом, на которые мы запускали пины (расход — только пины). «Прочие страницы» — всё остальное на сайтах: главная, рубрики, старые материалы без наших пинов. «Вне кластеров» — статьи из мелких прогонов и тестов. Мелкие страницы (меньше 10 визитов в неделю) в прошлых неделях разнесены по группам по сегодняшним пропорциям — это оценка. «По факту» — часть дохода, взятая из отчёта страниц Mediavine (точный доход каждой страницы), а не из расчёта.</div>
      </section>

      {niches.length > 0 && (
        <section>
          <div className="mb-1 text-[17px] font-semibold">Темы статей: доход на 1000 просмотров (факт) · {periodName}</div>
          <div className="mb-2 text-[13.5px] text-muted">Точные цифры из отчёта страниц Mediavine: сколько просмотров и дохода у страниц каждой темы. Показывает, какие темы приносят больше денег на единицу трафика, а не просто больше трафика. Только сайты Mediavine; средний RPM по всем темам — ${rpmAll.toFixed(2)}.</div>
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Тема</th><th className="text-right">Сайтов</th><th className="text-right">Просмотры</th><th className="text-right">Доход</th><th className="text-right">RPM (на 1000 просмотров)</th><th className="w-[200px]" /><th className="text-right">К среднему</th></tr></thead>
              <tbody>{niches.map((n) => (
                <tr key={n.niche}>
                  <td className="font-semibold">{n.niche}</td>
                  <td className="text-right tabular-nums">{n.sites}</td>
                  <td className="text-right tabular-nums">{nf(n.pv)}</td>
                  <td className="text-right tabular-nums">{usd(n.usd)}</td>
                  <td className="text-right font-semibold tabular-nums">${n.rpm.toFixed(2)}</td>
                  <td><Bar value={n.rpm} max={rpmMax} color="#0e6245" /></td>
                  <td className={`text-right tabular-nums ${tone(n.rpm - rpmAll)}`}>{rpmAll > 0 ? `${n.rpm >= rpmAll ? "+" : "−"}${Math.abs(Math.round((n.rpm / rpmAll - 1) * 100))}%` : "—"}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
          <div className="mt-1 text-[13px] text-muted">Тема берётся из сценария, которым писалась статья. «Старые статьи» и «прочие страницы» написаны не порталом — их тему портал не знает. Темы с менее чем 100 просмотрами за период скрыты.</div>
        </section>
      )}

      <section>
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <div className="text-[17px] font-semibold">Сайты · {periodName}</div>
          <label className="text-[13.5px] text-muted">Сортировать: <select className="input !w-auto !py-1 text-[13.5px]" value={sort} onChange={(e) => setSort(e.target.value as SiteSort)}><option value="rev">по доходу</option><option value="cost">по расходу</option><option value="diff">по разнице</option></select></label>
        </div>
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>Сайт</th><th>Команда</th><th className="text-right">Доход</th>{NETS.map(([k, n]) => <th key={k} className="text-right">{n}</th>)}<th className="text-right">Расход API</th>{GROUPS.slice(0, 4).map(([k, n]) => <th key={k} className="text-right">{n}</th>)}<th className="text-right">Разница</th></tr></thead>
            <tbody>
              {sites.map((s) => (
                <Fragment key={s.site}>
                  <tr className={`cursor-pointer ${open === s.site ? "bg-warn-soft" : ""}`} onClick={() => setOpen(open === s.site ? "" : s.site)}>
                    <td className="font-semibold"><span className="mr-1 text-muted">{open === s.site ? "▾" : "▸"}</span>{s.site}</td><td className="text-muted">{teamName.get(s.team) ?? ""}</td>
                    <td className="text-right font-semibold tabular-nums">{cell(s.rev)}</td>
                    {NETS.map(([k]) => <td key={k} className="text-right tabular-nums">{cell(s.n[k])}</td>)}
                    <td className="text-right font-semibold tabular-nums">{cell(s.cost)}</td>
                    {GROUPS.slice(0, 4).map(([k]) => <td key={k} className="text-right tabular-nums">{cell(s.g[k])}</td>)}
                    <td className={`text-right font-semibold tabular-nums ${tone(s.rev - s.cost)}`}>{usd(s.rev - s.cost)}</td>
                  </tr>
                  {open === s.site && <tr><td colSpan={11} className="!bg-surface-2/50"><div className="sticky left-0 w-[min(1400px,calc(100vw-22rem))] max-w-full">{card(s.site)}</div></td></tr>}
                </Fragment>
              ))}
              {sites.length === 0 && <tr><td colSpan={11} className="text-muted">За этот период данных нет.</td></tr>}
            </tbody>
          </table>
        </div>
        <div className="mt-1 text-[13px] text-muted">Сайтов: {sites.length}. Нажмите на сайт — раскроются его месяцы, группы страниц и расходы. Расход без сайта (новости, домены, удалённые статьи): {usd(sum(costs.filter((c) => !c.site), (c) => c.usd))}.</div>
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        <section>
          <div className="mb-2 text-[17px] font-semibold">Виды работ · {periodName}</div>
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Вид работ</th><th className="text-right">Штук</th><th className="text-right">Расход</th><th className="w-[110px]" /><th className="text-right">За штуку</th></tr></thead>
              <tbody>{kinds.map((k) => (
                <tr key={k.kind}>
                  <td>{kindName(k.kind)}</td>
                  <td className="text-right tabular-nums">{k.unit && k.items ? `${nf(k.items)} ${k.unit}` : "—"}</td>
                  <td className="text-right font-semibold tabular-nums">{usd(k.usd)}</td>
                  <td><Bar value={k.usd} max={kinds[0]?.usd ?? 1} color="#7c3aed" /></td>
                  <td className="text-right tabular-nums">{k.unit === "статей" && k.items ? `$${(k.usd / k.items).toFixed(4)}` : "—"}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
          <div className="mt-1 text-[13px] text-muted">«Штук» — статьи, на которые был хоть один платный запрос (включая черновики и переделки). «Без привязки» — статьи, которые потом удалили.</div>
        </section>
        <section>
          <div className="mb-2 text-[17px] font-semibold">Сервисы (ключи) · {periodName}</div>
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Сервис</th><th className="text-right">Расход</th><th className="w-[110px]" /><th className="text-right">Запросов</th><th className="text-right">Без цены</th></tr></thead>
              <tbody>{provs.map(([p, v]) => (
                <tr key={p}><td>{p}</td><td className="text-right font-semibold tabular-nums">{usd(v.usd)}</td><td><Bar value={v.usd} max={provs[0]?.[1].usd ?? 1} color="#2563eb" /></td><td className="text-right tabular-nums">{nf(v.calls)}</td><td className="text-right tabular-nums text-muted">{v.noPrice ? nf(v.noPrice) : "—"}</td></tr>
              ))}</tbody>
            </table>
          </div>
          <div className="mt-1 text-[13px] text-muted">«Без цены» — запросы, у которых сервис не вернул стоимость (сбойные и бесплатные); в расход не входят.</div>
        </section>
      </div>

      <details className="rounded-xl border border-line bg-surface-2/60 p-4 text-[14px]">
        <summary className="cursor-pointer font-semibold">Как это считается и чего здесь нет</summary>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-ink-2">
          <li><b>Доход</b> — то, что отдают Ezoic, AdSense и Mediavine по каждому сайту и дню. Доход идёт команде, которой принадлежит сайт. История дохода в портале — с сентября 2026; Mediavine — с 01.10.2026.</li>
          <li><b>Расход</b> — платные запросы по ключам API (OpenAI, OpenRouter, DataForSEO и др.), в месяц самого запроса. Журнал расходов ведётся с октября 2026. Расход идёт команде, чьим ключом платили.</li>
          <li><b>Доход группы страниц — расчёт, а не факт:</b> доход сайта за день делится между страницами по доле их визитов за ту же неделю (Метрика). Считается, что тысяча визитов на любой странице сайта приносит одинаково. Точный доход по страницам рекламные сети сюда пока не отдают.</li>
          <li><b>Серверы</b> — цена из раздела «Серверы» за каждый месяц, разложена по сайтам сервера пропорционально месту на диске.</li>
          <li><b>Здесь нет</b> расходов на людей, прокси и домены. Они ведутся в разделе «Финансы» и к сайтам не привязаны.</li>
          <li>Месяцы — по времени UTC. Текущий месяц неполный. Доход за последние 1–2 дня сети ещё уточняют.</li>
          <li>Обновляется раз в час. Снимок от {new Date(data.at).toLocaleString("ru-RU", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}.</li>
        </ul>
      </details>
    </div>
  );
}
