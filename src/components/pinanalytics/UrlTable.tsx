"use client";
import { useMemo, useState } from "react";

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
export function UrlTable({ rows, today, minVisits }: { rows: UrlRow[]; today: string; minVisits: number }) {
  const [state, setState] = useState<"" | "up" | "down">("");
  const [kind, setKind] = useState("");
  const [site, setSite] = useState("");
  const [topic, setTopic] = useState("");
  const [niche, setNiche] = useState("");
  const [pin, setPin] = useState<PinFilter>("");
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<SortKey>("diff");
  const [limit, setLimit] = useState(200);
  const [showSites, setShowSites] = useState(true);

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

  const count = (key: "state" | "kind" | "topic" | "niche", v: string) => rows.filter((r) => fits(r, key) && r[key] === v).length;
  const opts = (key: "kind" | "topic" | "niche") => uniq(rows.filter((r) => fits(r, key)).map((r) => r[key])).map((v) => [v, count(key, v)] as [string, number]).sort((a, b) => b[1] - a[1]);
  const tot = list.reduce((a, r) => ({ v7: a.v7 + r.v7, p7: a.p7 + r.p7 }), { v7: 0, p7: 0 });
  const Pills = ({ label, value, set, items }: { label: string; value: string; set: (v: string) => void; items: Array<[string, number]> }) => (
    <div className="mb-2 flex flex-wrap items-center gap-1.5">
      <span className="text-[13px] text-muted mr-1">{label}:</span>
      <button type="button" className={`tab ${value === "" ? "active" : ""}`} onClick={() => set("")}>Все</button>
      {items.map(([k, n]) => <button key={k} type="button" className={`tab ${value === k ? "active" : ""}`} onClick={() => set(k)}>{k} <span className="opacity-60">{n}</span></button>)}
    </div>
  );
  const Th = ({ k, children, hint }: { k: SortKey; children: React.ReactNode; hint?: string }) => (
    <th title={hint} className="cursor-pointer select-none whitespace-nowrap text-right" onClick={() => setSort(k)}>{children}{sort === k ? " ↓" : ""}</th>
  );
  const allN = rows.filter((r) => fits(r, "state")).length;

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-1.5">
        <button type="button" className={`tab ${state === "" ? "active" : ""}`} onClick={() => setState("")}>Все страницы <span className="opacity-60">{allN}</span></button>
        <button type="button" className={`tab ${state === "up" ? "active" : ""}`} onClick={() => setState("up")}>Выросли <span className="opacity-60">{count("state", "up")}</span></button>
        <button type="button" className={`tab ${state === "down" ? "active" : ""}`} onClick={() => setState("down")}>Упали <span className="opacity-60">{count("state", "down")}</span></button>
      </div>
      <Pills label="Сайты" value={kind} set={(v) => { setKind(v); setSite(""); }} items={opts("kind")} />
      <Pills label="Топик" value={topic} set={setTopic} items={opts("topic")} />
      <Pills label="Ниша статьи" value={niche} set={setNiche} items={opts("niche")} />
      <div className="mb-4 flex flex-wrap items-center gap-2 text-[13.5px]">
        <span className="text-[13px] text-muted">Пины:</span>
        {([["", "любые"], ["none", "наших пинов нет"], ["few", "мало пинов (до 5)"], ["stale", "последний пин 14+ дней назад"]] as Array<[PinFilter, string]>).map(([k, label]) => (
          <button key={k} type="button" className={`tab ${pin === k ? "active" : ""}`} onClick={() => setPin(k)}>{label}</button>
        ))}
        <select className="input !w-auto !py-1" value={site} onChange={(e) => setSite(e.target.value)}>
          <option value="">все сайты</option>
          {bySite.map((s) => <option key={s.site} value={s.site}>{s.site} ({s.n})</option>)}
        </select>
        <input className="input !w-56 !py-1" placeholder="поиск по адресу или ключу" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>

      <div className="mb-5 rounded-xl border border-line bg-surface p-4">
        <div className="mb-2 flex items-center justify-between">
          <div className="font-semibold">По сайтам <span className="font-normal text-muted">· нажмите на сайт, чтобы оставить только его</span></div>
          <button type="button" className="text-[13px] text-brand" onClick={() => setShowSites(!showSites)}>{showSites ? "свернуть ▲" : "показать ▼"}</button>
        </div>
        {showSites && (
          <div className="table-wrap"><table className="table !text-[13px]">
            <thead><tr><th>Сайт</th><th>Ниша</th><th className="text-right">Страниц</th><th className="text-right">Визиты 7 дн</th><th className="text-right">Пред. 7 дн</th><th className="text-right">Изменение</th><th className="text-right">%</th><th className="text-right">Выросли, стр.</th><th className="text-right">Прирост</th><th className="text-right">Упали, стр.</th><th className="text-right">Потеря</th></tr></thead>
            <tbody>
              {bySite.map((s) => { const p = pctOf(s.v7, s.p7); return (
                <tr key={s.site} className={`cursor-pointer ${site === s.site ? "!bg-brand/10" : ""}`} onClick={() => setSite(site === s.site ? "" : s.site)}>
                  <td className="font-medium">{s.site}</td><td className="text-muted">{s.kind}</td>
                  <td className="text-right tabular-nums">{s.n}</td><td className="text-right tabular-nums font-semibold">{nf(s.v7)}</td><td className="text-right tabular-nums">{nf(s.p7)}</td>
                  <td className={`text-right tabular-nums ${tone(s.v7 - s.p7)}`}>{sign(s.v7 - s.p7)}</td><td className={`text-right tabular-nums ${tone(s.v7 - s.p7)}`}>{p == null ? "—" : `${p > 0 ? "+" : ""}${p}%`}</td>
                  <td className="text-right tabular-nums">{s.up || ""}</td><td className="text-right tabular-nums text-ok">{s.upV ? `+${nf(s.upV)}` : ""}</td>
                  <td className="text-right tabular-nums">{s.down || ""}</td><td className="text-right tabular-nums text-danger">{s.downV ? `−${nf(s.downV)}` : ""}</td>
                </tr>
              ); })}
            </tbody>
          </table></div>
        )}
      </div>

      <div className="mb-2 text-[13.5px] text-muted">
        Страниц: <b className="text-ink">{list.length}</b> · визиты за 7 дней: <b className="text-ink">{nf(tot.v7)}</b> · предыдущие 7: {nf(tot.p7)} · <span className={tone(tot.v7 - tot.p7)}>{sign(tot.v7 - tot.p7)}</span>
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
    </div>
  );
}
