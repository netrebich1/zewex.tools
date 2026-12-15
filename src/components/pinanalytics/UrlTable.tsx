"use client";
import { Fragment, useMemo, useState } from "react";
import type { CrmCluster } from "@/lib/projects/crm";

export type UrlRow = { site: string; kind: string; url: string; type: string; keyword: string; topic: string; niche: string; published: string; age: number | null; v7: number; p7: number; d1: number; pd: number; pins: number; lastPin: string; season: string; state: string; rec: string };
type SortKey = "v7" | "p7" | "diff" | "pct" | "d1" | "age" | "pins" | "lastPin";
type PinFilter = "" | "none" | "few" | "stale";

const nf = (n: number) => n.toLocaleString("ru-RU");
const sign = (n: number) => (n > 0 ? `+${nf(n)}` : nf(n));
const pctOf = (v: number, p: number) => (p ? Math.round(((v - p) / p) * 100) : null);
const tone = (n: number) => (n > 0 ? "text-ok" : n < 0 ? "text-danger" : "text-muted");
const ddmm = (d: string) => (d ? `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(2, 4)}` : "—");
const daysAgo = (d: string, today: string) => (d ? Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${d}T00:00:00Z`)) / 86_400_000) : null);
const uniq = (a: string[]) => [...new Set(a.filter(Boolean))];

/**
 * «Аналитика Pinterest → URL»: страницы от порога визитов, вкладки «Все / Выросли / Упали», фильтры по нише сайта, сайту, топику,
 * нише статьи и по состоянию пинов; сверху — раскладка по сайтам (нажатие на сайт — фильтр). Всё считается в браузере: строк сотни.
 */
export function UrlTable({ rows, today, minVisits, clusters, asOf, initialSite = "" }: { rows: UrlRow[]; today: string; minVisits: number; clusters: CrmCluster[]; asOf: string; initialSite?: string }) {
  const [view, setView] = useState<"pages" | "sites" | "clusters">("pages");
  const [openCluster, setOpenCluster] = useState("");
  const [state, setState] = useState<"" | "up" | "down">("");
  const [kind, setKind] = useState("");
  const [site, setSite] = useState(initialSite);
  const [topic, setTopic] = useState("");
  const [niche, setNiche] = useState("");
  const [pin, setPin] = useState<PinFilter>("");
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<SortKey>("diff");
  const [limit, setLimit] = useState(200);

  const fits = (r: UrlRow, skip: string) =>
    (skip.includes("state") || !state || r.state === state) && (skip.includes("kind") || !kind || r.kind === kind) && (skip.includes("site") || !site || r.site === site) &&
    (skip.includes("topic") || !topic || r.topic === topic) && (skip.includes("niche") || !niche || r.niche === niche) &&
    (!pin || (pin === "none" ? r.pins === 0 : pin === "few" ? r.pins > 0 && r.pins <= 5 : r.pins > 0 && (daysAgo(r.lastPin, today) ?? 0) >= 14)) &&
    (!q.trim() || `${r.url} ${r.keyword}`.toLowerCase().includes(q.trim().toLowerCase()));

  const list = useMemo(() => {
    const val = (r: UrlRow): number => sort === "v7" ? r.v7 : sort === "p7" ? r.p7 : sort === "diff" ? (state === "down" ? r.p7 - r.v7 : state === "up" ? r.v7 - r.p7 : Math.abs(r.v7 - r.p7)) : sort === "pct" ? Math.abs(pctOf(r.v7, r.p7) ?? 9999) : sort === "d1" ? r.d1 : sort === "age" ? r.age ?? 99999 : sort === "pins" ? r.pins : -(daysAgo(r.lastPin, today) ?? 99999);
    return rows.filter((r) => fits(r, "")).sort((a, b) => val(b) - val(a) || b.v7 - a.v7);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, state, kind, site, topic, niche, pin, q, sort, today]);

  // Раскладка по сайтам — по всем фильтрам, кроме самого сайта и вкладки «выросли / упали».
  const bySite = useMemo(() => {
    const m = new Map<string, { site: string; kind: string; n: number; v7: number; p7: number; up: number; down: number; upV: number; downV: number }>();
    for (const r of rows) {
      if (!fits(r, "site,state")) continue;
      const s = m.get(r.site) ?? m.set(r.site, { site: r.site, kind: r.kind, n: 0, v7: 0, p7: 0, up: 0, down: 0, upV: 0, downV: 0 }).get(r.site)!;
      s.n++; s.v7 += r.v7; s.p7 += r.p7;
      if (r.state === "up") { s.up++; s.upV += r.v7 - r.p7; }
      if (r.state === "down") { s.down++; s.downV += r.p7 - r.v7; }
    }
    return [...m.values()].sort((a, b) => b.v7 - a.v7);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, kind, topic, niche, pin, q, today]);

  const byCluster = useMemo(() => {
    const m = new Map<string, { title: string; sites: CrmCluster[]; pages: number; young: number; v7: number; p7: number; d1: number; pd1: number }>();
    for (const c of clusters) {
      if (c.traffic === false || (kind && c.kind !== kind) || (site && c.site !== site)) continue;
      const g = m.get(c.title) ?? m.set(c.title, { title: c.title, sites: [], pages: 0, young: 0, v7: 0, p7: 0, d1: 0, pd1: 0 }).get(c.title)!;
      g.sites.push(c); g.pages += c.pages; g.young += c.young; g.v7 += c.v7; g.p7 += c.p7; g.d1 += c.d1; g.pd1 += c.pd1;
    }
    return [...m.values()].sort((a, b) => b.v7 - a.v7);
  }, [clusters, kind, site]);
  const clTot = byCluster.reduce((a, c) => ({ v7: a.v7 + c.v7, p7: a.p7 + c.p7, pages: a.pages + c.pages }), { v7: 0, p7: 0, pages: 0 });

  const count = (key: "state" | "kind" | "topic" | "niche", v: string) => rows.filter((r) => fits(r, key) && r[key] === v).length;
  const opts = (key: "kind" | "topic" | "niche") => uniq(rows.filter((r) => fits(r, key)).map((r) => r[key])).map((v) => [v, count(key, v)] as [string, number]).sort((a, b) => b[1] - a[1]);
  const tot = list.reduce((a, r) => ({ v7: a.v7 + r.v7, p7: a.p7 + r.p7 }), { v7: 0, p7: 0 });
  const Sel = ({ label, value, set, items }: { label: string; value: string; set: (v: string) => void; items: Array<[string, number]> }) => (
    <select className={`input !w-auto !py-1 ${value ? "!border-brand" : ""}`} value={value} onChange={(e) => set(e.target.value)}>
      <option value="">{label}: все</option>
      {items.map(([k, n]) => <option key={k} value={k}>{k} ({n})</option>)}
    </select>
  );
  const filtered = !!(kind || site || topic || niche || pin || q.trim());
  const reset = () => { setKind(""); setSite(""); setTopic(""); setNiche(""); setPin(""); setQ(""); };
  const dd = (d: string) => (d ? `${d.slice(8, 10)}.${d.slice(5, 7)}` : "—");
  const back = (d: string, n: number) => (d ? new Date(Date.parse(`${d}T00:00:00Z`) - n * 86_400_000).toISOString().slice(0, 10) : "");
  const Th = ({ k, children, hint }: { k: SortKey; children: React.ReactNode; hint?: string }) => (
    <th title={hint} className="cursor-pointer select-none whitespace-nowrap text-right" onClick={() => setSort(k)}>{children}{sort === k ? " ↓" : ""}</th>
  );
  const allN = rows.filter((r) => fits(r, "state")).length;

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-1.5">
        <button type="button" className={`tab ${view === "pages" && state === "" ? "active" : ""}`} onClick={() => { setView("pages"); setState(""); }}>Все страницы <span className="opacity-60">{allN}</span></button>
        <button type="button" className={`tab ${view === "pages" && state === "up" ? "active" : ""}`} onClick={() => { setView("pages"); setState("up"); }}>Выросли <span className="opacity-60">{count("state", "up")}</span></button>
        <button type="button" className={`tab ${view === "pages" && state === "down" ? "active" : ""}`} onClick={() => { setView("pages"); setState("down"); }}>Упали <span className="opacity-60">{count("state", "down")}</span></button>
        <span className="mx-2 hidden h-5 w-px bg-line sm:inline-block" />
        <button type="button" className={`tab ${view === "sites" ? "active" : ""}`} onClick={() => setView("sites")}>По сайтам <span className="opacity-60">{bySite.length}</span></button>
        <button type="button" className={`tab ${view === "clusters" ? "active" : ""}`} onClick={() => setView("clusters")}>Трафик кластеров <span className="opacity-60">{byCluster.length}</span></button>
      </div>
      <div className="mb-3 flex flex-wrap items-center gap-2 text-[13.5px]">
        <select className={`input !w-auto !py-1 ${site ? "!border-brand" : ""}`} value={site} onChange={(e) => setSite(e.target.value)}>
          <option value="">Сайт: все</option>
          {(view === "clusters" ? [...new Set(clusters.filter((c) => !kind || c.kind === kind).map((c) => c.site))].sort().map((d) => [d, 0] as [string, number]) : bySite.map((x) => [x.site, x.n] as [string, number])).map(([d, n]) => <option key={d} value={d}>{d}{n ? ` (${n})` : ""}</option>)}
        </select>
        <Sel label="Ниша сайта" value={kind} set={(v) => { setKind(v); setSite(""); }} items={view === "clusters" ? [...new Set(clusters.map((c) => c.kind))].sort().map((k) => [k, clusters.filter((c) => c.kind === k).length] as [string, number]) : opts("kind")} />
        {view !== "clusters" && <>
          <Sel label="Кластер" value={topic} set={setTopic} items={opts("topic")} />
          <Sel label="Ниша статьи" value={niche} set={setNiche} items={opts("niche")} />
          <select className={`input !w-auto !py-1 ${pin ? "!border-brand" : ""}`} value={pin} onChange={(e) => setPin(e.target.value as PinFilter)}>
            <option value="">Пины: любые</option><option value="none">наших пинов нет</option><option value="few">мало пинов (до 5)</option><option value="stale">последний пин 14+ дней назад</option>
          </select>
          <input className="input !w-56 !py-1" placeholder="поиск по адресу или ключу" value={q} onChange={(e) => setQ(e.target.value)} />
        </>}
        {filtered && <button type="button" className="text-[13px] text-brand hover:underline" onClick={reset}>сбросить фильтры</button>}
      </div>
      <details className="mb-4 rounded-lg border border-line bg-surface px-3 py-2 text-[13px] text-ink-2">
        <summary className="cursor-pointer select-none text-muted">Как считается: периоды и пороги</summary>
        <ul className="mt-2 list-disc space-y-1 pl-5">
          <li><b>Что сравниваем:</b> визиты людей по Яндекс Метрике (страницы входа) за 7 дней {dd(back(asOf, 6))}–{dd(asOf)} против предыдущих 7 дней {dd(back(asOf, 13))}–{dd(back(asOf, 7))}. Колонка «День» — {dd(asOf)} против {dd(back(asOf, 7))} (тот же день недели).</li>
          <li><b>Какие страницы в списке:</b> от {minVisits} визитов за 7 дней — сейчас или неделей раньше. Страницы слабее в список не попадают.</li>
          <li><b>«Упали»:</b> было от {minVisits} визитов и стало на 30% меньше или ещё ниже. Сезонные спады и служебные страницы сюда не идут.</li>
          <li><b>«Выросли»:</b> стало от {minVisits} визитов и на 30% больше, чем неделей раньше.</li>
          <li><b>Не берём:</b> статьи моложе 7 дней (на них ходит наш бот), страницы вне сезона, служебные страницы.</li>
          <li><b>«Трафик кластеров»:</b> сумма визитов по всем статьям кластера без порога (и слабые страницы тоже), кроме статей моложе 3 дней. Те же 7 дней против предыдущих 7. Это те же числа, что в таблицах на вкладках «Женские» и «Декор».</li>
        </ul>
      </details>

      {view === "sites" && (
        <div className="table-wrap"><table className="table">
          <thead><tr><th>Сайт</th><th>Ниша</th><th className="text-right">Страниц</th><th className="text-right">Визиты 7 дн</th><th className="text-right">Пред. 7 дн</th><th className="text-right">Изменение</th><th className="text-right">%</th><th className="text-right">Выросли, стр.</th><th className="text-right">Прирост</th><th className="text-right">Упали, стр.</th><th className="text-right">Потеря</th></tr></thead>
          <tbody>
            {bySite.map((x) => { const pc = pctOf(x.v7, x.p7); return (
              <tr key={x.site} className="cursor-pointer" title="Показать страницы этого сайта" onClick={() => { setSite(x.site); setView("pages"); }}>
                <td className="font-medium">{x.site}</td><td className="text-muted">{x.kind}</td>
                <td className="text-right tabular-nums">{x.n}</td><td className="text-right tabular-nums font-semibold">{nf(x.v7)}</td><td className="text-right tabular-nums">{nf(x.p7)}</td>
                <td className={`text-right tabular-nums ${tone(x.v7 - x.p7)}`}>{sign(x.v7 - x.p7)}</td><td className={`text-right tabular-nums ${tone(x.v7 - x.p7)}`}>{pc == null ? "—" : `${pc > 0 ? "+" : ""}${pc}%`}</td>
                <td className="text-right tabular-nums">{x.up || ""}</td><td className="text-right tabular-nums text-ok">{x.upV ? `+${nf(x.upV)}` : ""}</td>
                <td className="text-right tabular-nums">{x.down || ""}</td><td className="text-right tabular-nums text-danger">{x.downV ? `−${nf(x.downV)}` : ""}</td>
              </tr>
            ); })}
          </tbody>
        </table></div>
      )}

      {view === "clusters" && (!byCluster.length ? <p className="py-6 text-center text-[14px] text-muted">Данных по кластерам пока нет — появятся после ближайшего пересчёта (раз в 15 минут).</p> : (<>
        <div className="mb-2 text-[13.5px] text-muted">Кластеров: <b className="text-ink">{byCluster.length}</b> · статей: {nf(clTot.pages)} · визиты за 7 дней: <b className="text-ink">{nf(clTot.v7)}</b> · предыдущие 7: {nf(clTot.p7)} · <span className={tone(clTot.v7 - clTot.p7)}>{sign(clTot.v7 - clTot.p7)}</span> · нажмите на кластер — раскроется по сайтам</div>
        <div className="table-wrap"><table className="table">
          <thead><tr><th>Кластер</th><th className="text-right">Сайтов</th><th className="text-right" title="Сколько статей посчитано (старше 3 дней)">Статей</th><th className="text-right">Визиты 7 дн</th><th className="text-right">Пред. 7 дн</th><th className="text-right">Изменение</th><th className="text-right">%</th><th className="text-right" title="Визиты за последний день / за тот же день неделей раньше">День</th><th className="text-right" title="Визитов за 7 дней на одну статью">На статью</th></tr></thead>
          <tbody>
            {byCluster.map((c) => { const pc = pctOf(c.v7, c.p7); const isOpen = openCluster === c.title; return (
              <Fragment key={c.title}>
                <tr className={`cursor-pointer ${isOpen ? "!bg-brand/10" : ""}`} onClick={() => setOpenCluster(isOpen ? "" : c.title)}>
                  <td className="font-medium">{isOpen ? "▾ " : "▸ "}{c.title}</td><td className="text-right tabular-nums">{c.sites.length}</td>
                  <td className="text-right tabular-nums">{nf(c.pages)}{c.young ? <span className="text-muted"> +{c.young} новых</span> : null}</td>
                  <td className="text-right tabular-nums font-semibold">{nf(c.v7)}</td><td className="text-right tabular-nums">{nf(c.p7)}</td>
                  <td className={`text-right tabular-nums ${tone(c.v7 - c.p7)}`}>{sign(c.v7 - c.p7)}</td><td className={`text-right tabular-nums ${tone(c.v7 - c.p7)}`}>{pc == null ? "—" : `${pc > 0 ? "+" : ""}${pc}%`}</td>
                  <td className="text-right tabular-nums">{nf(c.d1)}<span className="text-muted"> / {nf(c.pd1)}</span></td>
                  <td className="text-right tabular-nums">{c.pages ? (c.v7 / c.pages).toFixed(1) : "—"}</td>
                </tr>
                {isOpen && [...c.sites].sort((a, b) => b.v7 - a.v7).map((x) => { const sp = pctOf(x.v7, x.p7); return (
                  <tr key={`${c.title}|${x.site}`} className="!bg-surface-2/60 text-[13.5px]">
                    <td className="pl-8">{x.site} <span className="text-muted">· {x.kind}</span></td><td />
                    <td className="text-right tabular-nums">{nf(x.pages)}{x.young ? <span className="text-muted"> +{x.young}</span> : null}</td>
                    <td className="text-right tabular-nums font-semibold">{nf(x.v7)}</td><td className="text-right tabular-nums">{nf(x.p7)}</td>
                    <td className={`text-right tabular-nums ${tone(x.v7 - x.p7)}`}>{sign(x.v7 - x.p7)}</td><td className={`text-right tabular-nums ${tone(x.v7 - x.p7)}`}>{sp == null ? "—" : `${sp > 0 ? "+" : ""}${sp}%`}</td>
                    <td className="text-right tabular-nums">{nf(x.d1)}<span className="text-muted"> / {nf(x.pd1)}</span></td>
                    <td className="text-right tabular-nums">{x.pages ? (x.v7 / x.pages).toFixed(1) : "—"}</td>
                  </tr>
                ); })}
              </Fragment>
            ); })}
          </tbody>
        </table></div>
      </>))}

      {view === "pages" && (<>
      <div className="mb-2 text-[13.5px] text-muted">
        {site ? <><b className="text-ink">{site}</b> · </> : null}Страниц: <b className="text-ink">{list.length}</b> · визиты за 7 дней: <b className="text-ink">{nf(tot.v7)}</b> · предыдущие 7: {nf(tot.p7)} · <span className={tone(tot.v7 - tot.p7)}>{sign(tot.v7 - tot.p7)}</span>
        <span className="ml-2">· порог: от {minVisits} визитов за 7 дней сейчас или неделей раньше</span>
      </div>
      <div className="table-wrap"><table className="table">
        <thead><tr>
          <th>Страница</th>
          <th>Топик</th>
          <Th k="age" hint="Дней от публикации статьи">Возраст, дн</Th>
          <Th k="v7" hint="Визиты за последние 7 дней (Яндекс Метрика, страницы входа)">Визиты 7 дн</Th>
          <Th k="p7" hint="Визиты за предыдущие 7 дней">Пред. 7 дн</Th>
          <Th k="diff" hint="На сколько визитов изменилось">Изменение</Th>
          <Th k="pct">%</Th>
          <Th k="d1" hint="Визиты за последний собранный день / за тот же день неделей раньше">День</Th>
          <Th k="pins" hint="Сколько наших пинов залито на эту страницу">Пинов</Th>
          <Th k="lastPin" hint="Когда залит последний наш пин на эту страницу">Последний пин</Th>
          <th>Что делать</th>
        </tr></thead>
        <tbody>
          {list.slice(0, limit).map((r) => { const p = pctOf(r.v7, r.p7), ago = daysAgo(r.lastPin, today); return (
            <tr key={r.url}>
              <td className="max-w-[420px]">
                <a href={r.url} target="_blank" rel="noreferrer" className="block truncate font-medium hover:underline" title={r.url}>{r.url.replace(/^https?:\/\//, "")}</a>
                <div className="truncate text-[12.5px] text-muted">{r.site} · {r.kind}{r.keyword ? ` · ${r.keyword}` : ""}</div>
              </td>
              <td className="whitespace-nowrap">{r.topic}<div className="text-[12.5px] text-muted">{r.niche || r.type || ""}</div>{r.season ? <div className="text-[12px] text-muted max-w-[180px] truncate" title={r.season}>{r.season}</div> : null}</td>
              <td className="text-right tabular-nums">{r.age ?? "—"}<div className="text-[12px] text-muted">{r.published ? ddmm(r.published) : ""}</div></td>
              <td className="text-right tabular-nums font-semibold">{nf(r.v7)}</td>
              <td className="text-right tabular-nums">{nf(r.p7)}</td>
              <td className={`text-right tabular-nums font-semibold ${tone(r.v7 - r.p7)}`}>{sign(r.v7 - r.p7)}</td>
              <td className={`text-right tabular-nums ${tone(r.v7 - r.p7)}`}>{p == null ? "новая" : `${p > 0 ? "+" : ""}${p}%`}</td>
              <td className="text-right tabular-nums">{r.d1}<span className="text-muted"> / {r.pd}</span></td>
              <td className={`text-right tabular-nums ${r.pins === 0 ? "text-danger" : ""}`}>{r.pins}</td>
              <td className="text-right whitespace-nowrap">{r.lastPin ? ddmm(r.lastPin) : "—"}{ago != null ? <div className={`text-[12px] ${ago >= 14 ? "text-danger" : "text-muted"}`}>{ago} дн назад</div> : null}</td>
              <td className={`text-[13px] ${r.state === "up" ? "text-ok" : r.state === "down" ? "text-danger" : "text-muted"}`}>{r.rec}</td>
            </tr>
          ); })}
          {!list.length && <tr><td colSpan={11} className="text-center text-muted">Под фильтры ничего не попало</td></tr>}
        </tbody>
      </table></div>
      {list.length > limit && <button type="button" className="btn btn-ghost btn-sm mt-3" onClick={() => setLimit(limit + 300)}>Показать ещё ({list.length - limit})</button>}
      </>)}
    </div>
  );
}
