"use client";
import { Fragment, useMemo, useState } from "react";
import type { ResRow, ResStat, Verdict } from "@/lib/projects/tplresult";

const nf = (n: number) => n.toLocaleString("ru-RU");
const VT: Record<Verdict, [string, string]> = {
  strong: ["Сильный, доказано", "bg-emerald-100 text-emerald-800"], maybe: ["Похоже сильный, мало данных", "bg-emerald-50 text-emerald-700"],
  avg: ["Средний", "bg-slate-100 text-slate-700"], maybeweak: ["Похоже слабый", "bg-rose-50 text-rose-700"], weak: ["Слабый, доказано", "bg-rose-100 text-rose-800"],
  few: ["Мало данных", "bg-slate-50 text-slate-500"], alone: ["Не с чем сравнить", "bg-slate-50 text-slate-500"],
};
const ORDER: Record<Verdict, number> = { strong: 0, maybe: 1, avg: 2, alone: 3, few: 4, maybeweak: 5, weak: 6 };
type Pick = "" | "good" | "avg" | "bad" | "few";
type SortKey = "rank" | "lift" | "hits" | "live" | "per100" | "clicks" | "sites";
const per100 = (s: ResStat) => (s.live ? (s.hits / s.live) * 100 : 0);
const x = (n: number | null) => (n == null ? "—" : `×${n.toLocaleString("ru-RU", { maximumFractionDigits: 2 })}`);
const Tag = ({ v }: { v: Verdict }) => <span className={`inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-[12px] font-medium ${VT[v][1]}`}>{VT[v][0]}</span>;

/** «Аналитика Pinterest → Результат»: семейства шаблонов с вердиктом; вкладки по нишам статей, фильтр по вердикту и типу, раскрытие — примеры пинов, ниши, варианты. */
export function ResultTable({ rows, groups, minClicks }: { rows: ResRow[]; groups: Array<[string, number, number]>; minClicks: number }) {
  const [group, setGroup] = useState("");
  const [pick, setPick] = useState<Pick>("");
  const [type, setType] = useState("");
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<SortKey>("rank");
  const [open, setOpen] = useState<string | null>(null);
  const [limit, setLimit] = useState(60);

  const list = useMemo(() => {
    const out: Array<{ r: ResRow; s: ResStat }> = [];
    for (const r of rows) {
      const s: ResStat | undefined = group ? r.groups.find((g) => g.group === group) : r;
      if (!s || !s.live) continue;
      if (type && r.type !== type) continue;
      if (q.trim() && !r.family.toLowerCase().includes(q.trim().toLowerCase())) continue;
      const v = s.verdict;
      if (pick === "good" && v !== "strong" && v !== "maybe") continue;
      if (pick === "avg" && v !== "avg") continue;
      if (pick === "bad" && v !== "weak" && v !== "maybeweak") continue;
      if (pick === "few" && v !== "few" && v !== "alone") continue;
      out.push({ r, s });
    }
    const val = (a: { r: ResRow; s: ResStat }) => sort === "lift" ? a.s.lift ?? -1 : sort === "hits" ? a.s.hits : sort === "live" ? a.s.live : sort === "per100" ? per100(a.s) : sort === "clicks" ? a.s.clicks : sort === "sites" ? a.r.sitesHit : 0;
    return out.sort((a, b) => sort === "rank" ? ORDER[a.s.verdict] - ORDER[b.s.verdict] || (b.s.lo ?? -1) - (a.s.lo ?? -1) || b.s.hits - a.s.hits || b.s.live - a.s.live : val(b) - val(a) || b.s.hits - a.s.hits);
  }, [rows, group, pick, type, q, sort]);

  const types = [...new Set(rows.map((r) => r.type))];
  const Th = ({ k, children, hint }: { k: SortKey; children: React.ReactNode; hint?: string }) => <th title={hint} className="cursor-pointer select-none whitespace-nowrap text-right" onClick={() => setSort(k)}>{children}{sort === k ? " ↓" : ""}</th>;
  const StatCells = ({ s }: { s: ResStat }) => (<>
    <td className="text-right tabular-nums font-semibold">{x(s.lift)}<div className="text-[12px] font-normal text-muted">{s.lo == null ? "" : `от ${x(s.lo)} до ${x(s.hi)}`}</div></td>
    <td className="text-right tabular-nums">{s.hits}<span className="text-muted"> / {s.exp.toLocaleString("ru-RU", { maximumFractionDigits: 1 })}</span>{s.strong ? <div className="text-[12px] text-muted">из них от 50: {s.strong}</div> : null}</td>
    <td className="text-right tabular-nums">{nf(s.live)}</td>
    <td className="text-right tabular-nums">{per100(s).toLocaleString("ru-RU", { maximumFractionDigits: 1 })}</td>
    <td className="text-right tabular-nums">{nf(s.clicks)}<div className="text-[12px] text-muted">ждали {nf(s.expClicks)}</div></td>
  </>);

  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center gap-1.5">
        <span className="text-[13px] text-muted mr-1">Ниша статьи:</span>
        <button type="button" className={`tab ${group === "" ? "active" : ""}`} onClick={() => setGroup("")}>Все ниши</button>
        {groups.map(([g, h]) => <button key={g} type="button" className={`tab ${group === g ? "active" : ""}`} onClick={() => setGroup(g)}>{g} <span className="opacity-60">{h}</span></button>)}
      </div>
      <div className="mb-2 flex flex-wrap items-center gap-1.5">
        <span className="text-[13px] text-muted mr-1">Вердикт:</span>
        {([["", "Все"], ["good", "Сильные"], ["avg", "Средние"], ["bad", "Слабые"], ["few", "Мало данных"]] as Array<[Pick, string]>).map(([k, label]) => <button key={k} type="button" className={`tab ${pick === k ? "active" : ""}`} onClick={() => setPick(k)}>{label}</button>)}
      </div>
      <div className="mb-4 flex flex-wrap items-center gap-1.5">
        <span className="text-[13px] text-muted mr-1">Тип пина:</span>
        <button type="button" className={`tab ${type === "" ? "active" : ""}`} onClick={() => setType("")}>Все</button>
        {types.map((t) => <button key={t} type="button" className={`tab ${type === t ? "active" : ""}`} onClick={() => setType(t)}>{t}</button>)}
        <input className="input !w-56 !py-1 ml-2" placeholder="поиск по названию шаблона" value={q} onChange={(e) => setQ(e.target.value)} />
        <span className="ml-2 text-[13px] text-muted">Шаблонов: {list.length}</span>
      </div>

      <div className="table-wrap"><table className="table">
        <thead><tr>
          <th>Шаблон</th>
          <th className="cursor-pointer select-none" onClick={() => setSort("rank")}>Вердикт{sort === "rank" ? " ↓" : ""}</th>
          <Th k="lift" hint="Во сколько раз рабочих пинов больше, чем дал бы средний пин того же типа на тех же сайтах, в тех же нишах и топиках, того же возраста. ×1 — как все. Ниже — границы, в которых настоящий индекс лежит с вероятностью 90%">Индекс</Th>
          <Th k="hits" hint={`Рабочих пинов (от ${minClicks} переходов на сайт) / сколько ожидалось при средней силе`}>Рабочих / ждали</Th>
          <Th k="live" hint="Сколько пинов этим шаблоном залито 7–90 дней назад (с ними и сравниваем)">Залито</Th>
          <Th k="per100" hint="Рабочих пинов на 100 залитых">На 100</Th>
          <Th k="clicks" hint="Переходы на сайт у пинов шаблона, попавших в топ аккаунта, и сколько ожидалось при средней силе">Переходы</Th>
          <Th k="sites" hint="На скольких сайтах есть рабочие пины / на скольких шаблон заливали">Сайтов</Th>
          <th>Где работает</th>
        </tr></thead>
        <tbody>
          {list.slice(0, limit).map(({ r, s }) => (
            <Fragment key={r.key}>
              <tr className="cursor-pointer" onClick={() => setOpen(open === r.key ? null : r.key)}>
                <td>
                  <div className="font-medium">{r.family || "—"} <span className="text-muted">{open === r.key ? "▲" : "▼"}</span></div>
                  <div className="text-[12.5px] text-muted">{r.type}{r.variants.length > 1 ? ` · вариантов: ${r.variants.length}` : ""}{r.seasonal ? ` · сезонный: ${r.seasonal}` : ""}{r.bestShare >= 60 && r.hits > 1 ? ` · ${r.bestShare}% переходов даёт один пин` : ""}</div>
                </td>
                <td><Tag v={s.verdict} /></td>
                <StatCells s={s} />
                <td className="text-right tabular-nums">{r.sitesHit} / {r.sites}</td>
                <td className="text-[13px]">{r.where || <span className="text-muted">—</span>}</td>
              </tr>
              {open === r.key && (
                <tr><td colSpan={9} className="!bg-surface">
                  {r.pins.length > 0 && (<>
                    <div className="mb-2 text-[13px] font-semibold">Лучшие пины шаблона</div>
                    <div className="mb-4 flex flex-wrap gap-3">
                      {r.pins.map((p) => (
                        <a key={p.pinId} href={`https://www.pinterest.com/pin/${p.pinId}/`} target="_blank" rel="noreferrer" className="block w-[132px]">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={p.image} alt="" referrerPolicy="no-referrer" loading="lazy" className="h-[198px] w-[132px] rounded-lg border border-line object-cover" />
                          <div className="mt-1 text-[12.5px] font-semibold">{nf(p.clicks)} переходов</div>
                          <div className="truncate text-[12px] text-muted" title={p.title}>{p.site} · {p.group}</div>
                          <div className="truncate text-[12px] text-muted" title={p.style}>{p.style}</div>
                        </a>
                      ))}
                    </div>
                  </>)}
                  <div className="grid gap-4 lg:grid-cols-2">
                    <div>
                      <div className="mb-1 text-[13px] font-semibold">По нишам статей</div>
                      <table className="table !text-[13px]"><thead><tr><th>Ниша</th><th>Вердикт</th><th className="text-right">Индекс</th><th className="text-right">Рабочих / ждали</th><th className="text-right">Залито</th><th className="text-right">На 100</th><th className="text-right">Переходы</th></tr></thead>
                        <tbody>{r.groups.map((g) => <tr key={g.group}><td>{g.group}</td><td><Tag v={g.verdict} /></td><StatCells s={g} /></tr>)}</tbody></table>
                    </div>
                    {r.variants.length > 1 && (
                      <div>
                        <div className="mb-1 text-[13px] font-semibold">Варианты шаблона</div>
                        <table className="table !text-[13px]"><thead><tr><th>Вариант</th><th>Вердикт</th><th className="text-right">Индекс</th><th className="text-right">Рабочих / ждали</th><th className="text-right">Залито</th><th className="text-right">На 100</th><th className="text-right">Переходы</th></tr></thead>
                          <tbody>{r.variants.map((v) => <tr key={v.style}><td>{v.style}</td><td><Tag v={v.verdict} /></td><StatCells s={v} /></tr>)}</tbody></table>
                      </div>
                    )}
                  </div>
                </td></tr>
              )}
            </Fragment>
          ))}
          {!list.length && <tr><td colSpan={9} className="text-center text-muted">Под фильтры ничего не попало</td></tr>}
        </tbody>
      </table></div>
      {list.length > limit && <button type="button" className="btn btn-ghost btn-sm mt-3" onClick={() => setLimit(limit + 100)}>Показать ещё ({list.length - limit})</button>}
    </div>
  );
}
