"use client";

import { useMemo, useState } from "react";
import type { PinFin as Data } from "@/lib/projects/pinfin";

const usd = (n: number) => `$${n.toLocaleString("ru-RU", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const nf = (n: number) => n.toLocaleString("ru-RU");
const MONTHS = ["январь", "февраль", "март", "апрель", "май", "июнь", "июль", "август", "сентябрь", "октябрь", "ноябрь", "декабрь"];
const mName = (m: string) => `${MONTHS[Number(m.slice(5)) - 1]} ${m.slice(0, 4)}`;
const NETS: [string, string][] = [["ezoic", "Ezoic"], ["adsense", "AdSense"], ["mediavine", "Mediavine"]];
/** Группа расхода для колонок: новые статьи / мешап / блог / пины / прочее. */
const group = (c: { tool: string; kind: string }) => (c.tool === "pins" ? "pins" : c.tool === "blog" ? "blog" : c.tool === "articles" ? (c.kind === "Мешап" ? "mash" : "art") : "other");
const GROUPS: [string, string][] = [["art", "Новые статьи"], ["mash", "Мешап"], ["blog", "Блог"], ["pins", "Пины"], ["other", "Прочее"]];
const TOOL_NAME: Record<string, string> = { news: "Новости (Discover)", domains: "Подбор доменов", deepl: "Перевод DeepL", competitors: "Анализ конкурентов", social: "Соцсети", stylist: "Стилист", "прочее": "Прочее" };
const kindName = (k: string) => TOOL_NAME[k] ?? k;

type SiteSort = "rev" | "cost" | "diff";

export function PinFin({ data }: { data: Data }) {
  const [team, setTeam] = useState("");
  const [month, setMonth] = useState(data.months[data.months.length - 1] ?? "");
  const [sort, setSort] = useState<SiteSort>("rev");
  const teamName = useMemo(() => new Map(data.teams.map((t) => [t.id, t.name])), [data.teams]);
  const teams = useMemo(() => data.teams.filter((t) => data.costs.some((c) => c.team === t.id) || data.revs.some((r) => r.team === t.id)), [data]);
  const costs = useMemo(() => data.costs.filter((c) => !team || c.team === team), [data.costs, team]);
  const revs = useMemo(() => data.revs.filter((r) => !team || r.team === team), [data.revs, team]);
  const nowMonth = data.at.slice(0, 7);

  const byMonth = useMemo(() => data.months.map((m) => {
    const c = costs.filter((x) => x.m === m), r = revs.filter((x) => x.m === m);
    const g: Record<string, number> = {}; for (const x of c) g[group(x)] = (g[group(x)] ?? 0) + x.usd;
    const n: Record<string, number> = {}; for (const x of r) n[x.src] = (n[x.src] ?? 0) + x.usd;
    const rev = r.reduce((s, x) => s + x.usd, 0), cost = c.reduce((s, x) => s + x.usd, 0);
    return { m, rev, cost, g, n };
  }).reverse(), [data.months, costs, revs]);

  const mc = useMemo(() => costs.filter((c) => c.m === month), [costs, month]);
  const mr = useMemo(() => revs.filter((r) => r.m === month), [revs, month]);

  const sites = useMemo(() => {
    const by = new Map<string, { site: string; team: string; rev: number; n: Record<string, number>; cost: number; g: Record<string, number> }>();
    const get = (site: string, t: string) => by.get(site) ?? by.set(site, { site, team: t, rev: 0, n: {}, cost: 0, g: {} }).get(site)!;
    for (const r of mr) { const s = get(r.site, r.team); s.rev += r.usd; s.n[r.src] = (s.n[r.src] ?? 0) + r.usd; }
    for (const c of mc) { if (!c.site) continue; const s = get(c.site, c.team); s.cost += c.usd; s.g[group(c)] = (s.g[group(c)] ?? 0) + c.usd; }
    const val = (s: { rev: number; cost: number }) => (sort === "rev" ? s.rev : sort === "cost" ? s.cost : s.rev - s.cost);
    return [...by.values()].sort((a, b) => val(b) - val(a));
  }, [mr, mc, sort]);

  const kinds = useMemo(() => {
    const by = new Map<string, { kind: string; usd: number; items: number; unit: string }>();
    for (const c of mc) {
      const k = by.get(c.kind) ?? by.set(c.kind, { kind: c.kind, usd: 0, items: 0, unit: c.tool === "pins" ? "прогонов" : c.tool === "articles" || c.tool === "blog" ? "статей" : "" }).get(c.kind)!;
      k.usd += c.usd;
    }
    // штуки считаем по строкам одного провайдера нельзя (статья платит нескольким) — берём максимум по провайдерам на сайт
    const items = new Map<string, Map<string, number>>();
    for (const c of mc) { const m = items.get(c.kind) ?? items.set(c.kind, new Map()).get(c.kind)!; const key = `${c.team}|${c.site}`; m.set(key, Math.max(m.get(key) ?? 0, c.items)); }
    for (const [k, m] of items) by.get(k)!.items = [...m.values()].reduce((a, b) => a + b, 0);
    return [...by.values()].sort((a, b) => b.usd - a.usd);
  }, [mc]);

  const provs = useMemo(() => {
    const by = new Map<string, { usd: number; calls: number; noPrice: number }>();
    for (const c of mc) { const p = by.get(c.prov) ?? by.set(c.prov, { usd: 0, calls: 0, noPrice: 0 }).get(c.prov)!; p.usd += c.usd; p.calls += c.calls; p.noPrice += c.noPrice; }
    return [...by].sort((a, b) => b[1].usd - a[1].usd);
  }, [mc]);

  const noSite = mc.filter((c) => !c.site).reduce((s, c) => s + c.usd, 0);
  const tone = (n: number) => (n > 0 ? "text-ok" : n < 0 ? "text-danger" : "text-muted");
  const cell = (n: number | undefined) => (n ? usd(n) : <span className="text-muted">—</span>);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={`tab ${team === "" ? "active" : ""}`} onClick={() => setTeam("")}>Все команды</button>
        {teams.map((t) => <button key={t.id} type="button" className={`tab ${team === t.id ? "active" : ""}`} onClick={() => setTeam(t.id)}>{t.name}</button>)}
      </div>

      <section>
        <div className="mb-2 text-[17px] font-semibold">По месяцам{team ? ` · ${teamName.get(team)}` : ""}</div>
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr><th rowSpan={2}>Месяц</th><th colSpan={4} className="text-center">Доход рекламы</th><th colSpan={6} className="text-center">Расход на ключи API</th><th rowSpan={2} className="text-right">Разница</th><th rowSpan={2} className="text-right">Расход от дохода</th></tr>
              <tr><th className="text-right">Всего</th>{NETS.map(([k, n]) => <th key={k} className="text-right">{n}</th>)}<th className="text-right">Всего</th>{GROUPS.map(([k, n]) => <th key={k} className="text-right">{n}</th>)}</tr>
            </thead>
            <tbody>{byMonth.map((r) => (
              <tr key={r.m} className={`cursor-pointer ${r.m === month ? "bg-warn-soft" : ""}`} onClick={() => setMonth(r.m)}>
                <td className="whitespace-nowrap font-semibold">{mName(r.m)}{r.m === nowMonth ? <span className="ml-1 text-[12.5px] font-normal text-muted">(идёт)</span> : null}</td>
                <td className="text-right font-semibold tabular-nums">{cell(r.rev)}</td>
                {NETS.map(([k]) => <td key={k} className="text-right tabular-nums">{cell(r.n[k])}</td>)}
                <td className="text-right font-semibold tabular-nums">{cell(r.cost)}</td>
                {GROUPS.map(([k]) => <td key={k} className="text-right tabular-nums">{cell(r.g[k])}</td>)}
                <td className={`text-right font-semibold tabular-nums ${tone(r.rev - r.cost)}`}>{r.rev || r.cost ? usd(r.rev - r.cost) : "—"}</td>
                <td className="text-right tabular-nums">{r.rev > 0 && r.cost > 0 ? `${Math.round((r.cost / r.rev) * 100)}%` : "—"}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
        <div className="mt-1 text-[13px] text-muted">Нажмите на месяц — ниже раскроются сайты, виды работ и ключи за него.</div>
      </section>

      <section>
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <div className="text-[17px] font-semibold">По сайтам · {mName(month)}</div>
          <label className="text-[13.5px] text-muted">Сортировать: <select className="input !w-auto !py-1 text-[13.5px]" value={sort} onChange={(e) => setSort(e.target.value as SiteSort)}><option value="rev">по доходу</option><option value="cost">по расходу</option><option value="diff">по разнице</option></select></label>
        </div>
        <div className="table-wrap max-h-[640px] overflow-y-auto">
          <table className="table">
            <thead><tr><th>Сайт</th><th>Команда</th><th className="text-right">Доход</th>{NETS.map(([k, n]) => <th key={k} className="text-right">{n}</th>)}<th className="text-right">Расход API</th>{GROUPS.slice(0, 4).map(([k, n]) => <th key={k} className="text-right">{n}</th>)}<th className="text-right">Разница</th></tr></thead>
            <tbody>
              {sites.map((s) => (
                <tr key={s.site}>
                  <td className="font-semibold">{s.site}</td><td className="text-muted">{teamName.get(s.team) ?? ""}</td>
                  <td className="text-right font-semibold tabular-nums">{cell(s.rev)}</td>
                  {NETS.map(([k]) => <td key={k} className="text-right tabular-nums">{cell(s.n[k])}</td>)}
                  <td className="text-right font-semibold tabular-nums">{cell(s.cost)}</td>
                  {GROUPS.slice(0, 4).map(([k]) => <td key={k} className="text-right tabular-nums">{cell(s.g[k])}</td>)}
                  <td className={`text-right font-semibold tabular-nums ${tone(s.rev - s.cost)}`}>{usd(s.rev - s.cost)}</td>
                </tr>
              ))}
              {sites.length === 0 && <tr><td colSpan={11} className="text-muted">За этот месяц данных нет.</td></tr>}
            </tbody>
          </table>
        </div>
        <div className="mt-1 text-[13px] text-muted">Сайтов: {sites.length}. Расход, который не относится к одному сайту (новости, домены, удалённые статьи): {usd(noSite)} — он есть в таблице по месяцам, но не здесь.</div>
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        <section>
          <div className="mb-2 text-[17px] font-semibold">По видам работ · {mName(month)}</div>
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Вид работ</th><th className="text-right">Штук</th><th className="text-right">Расход</th><th className="text-right">За штуку</th></tr></thead>
              <tbody>{kinds.map((k) => (
                <tr key={k.kind}>
                  <td>{kindName(k.kind)}</td>
                  <td className="text-right tabular-nums">{k.unit && k.items ? `${nf(k.items)} ${k.unit}` : "—"}</td>
                  <td className="text-right font-semibold tabular-nums">{usd(k.usd)}</td>
                  <td className="text-right tabular-nums">{k.unit === "статей" && k.items ? `$${(k.usd / k.items).toFixed(4)}` : "—"}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
          <div className="mt-1 text-[13px] text-muted">«Штук» — статьи, на которые в этом месяце был хоть один платный запрос (включая черновики и переделки). «Без привязки» — статьи, которые потом удалили.</div>
        </section>
        <section>
          <div className="mb-2 text-[17px] font-semibold">По ключам · {mName(month)}</div>
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Сервис</th><th className="text-right">Расход</th><th className="text-right">Запросов</th><th className="text-right">Без цены</th></tr></thead>
              <tbody>{provs.map(([p, v]) => (
                <tr key={p}><td>{p}</td><td className="text-right font-semibold tabular-nums">{usd(v.usd)}</td><td className="text-right tabular-nums">{nf(v.calls)}</td><td className="text-right tabular-nums text-muted">{v.noPrice ? nf(v.noPrice) : "—"}</td></tr>
              ))}</tbody>
            </table>
          </div>
          <div className="mt-1 text-[13px] text-muted">«Без цены» — запросы, у которых сервис не вернул стоимость (сбойные и бесплатные); в расход они не входят.</div>
        </section>
      </div>

      <details className="rounded-xl border border-line bg-surface-2/60 p-4 text-[14px]">
        <summary className="cursor-pointer font-semibold">Как это считается и чего здесь нет</summary>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-ink-2">
          <li><b>Доход</b> — то, что отдают Ezoic, AdSense и Mediavine по каждому сайту и дню. Доход идёт команде, которой принадлежит сайт. Mediavine собирается с 15.12.2026, за 75 дней назад.</li>
          <li><b>Расход</b> — только платные запросы по ключам API (OpenAI, OpenRouter, DataForSEO и др.), записанные порталом, в месяц самого запроса. Расход идёт команде, чьим ключом платили.</li>
          <li><b>Здесь нет</b> расходов вне ключей: люди, прокси, серверы, домены. Они ведутся в разделе «Финансы» и к сайтам не привязаны.</li>
          <li>Месяцы считаются по времени UTC. Текущий месяц неполный. Доход за последние 1–2 дня сети ещё уточняют.</li>
          <li>Обновляется раз в час. Снимок от {new Date(data.at).toLocaleString("ru-RU", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}.</li>
        </ul>
      </details>
    </div>
  );
}
