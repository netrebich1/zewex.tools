import Link from "next/link";
import { obsMatrix, type MatrixCell, type MatrixRow, type ObsRound } from "@/lib/keywords/observer";
import { NICHES, nicheLabel } from "@/lib/keywords/types";
import { Empty } from "@/components/ui";

const fmt = (v: number | null | undefined) => (v == null ? "—" : v.toLocaleString("ru-RU"));
const pct = (a: number, b: number) => (b ? `${Math.round((100 * a) / b)} %` : "—");
const dateLabel = (r: string) => `${r.slice(8, 10)}.${r.slice(5, 7)}`;
const TOPS: Array<[string, string]> = [["3", "Топ-3"], ["10", "Топ-10"], ["20", "Топ-20"], ["part", "Только у части аккаунтов"], ["", "Все ключи"]];
const SORTS: Array<[string, string]> = [["", "Позиция"], ["demand", "Частота"], ["move", "Движение"]];
const YEARS: Array<[string, string]> = [["", "С годом и без"], ["plain", "Только без года"], ["year", "Только с годом"], ["diff", "Расходятся"]];

function CellView({ c }: { c: MatrixCell | undefined }) {
  if (!c) return <span className="text-muted/50">·</span>;
  const title = c.domain ? `${c.domain} · стоит у ${c.found} из ${c.checked} аккаунтов` : `проверили ${c.checked} аккаунт(а), наших сайтов нет`;
  if (c.place == null) {
    return c.best != null
      ? <span title={`${title} — не у большинства, лучшее место ${c.best}`} className="inline-flex h-6 min-w-6 items-center justify-center rounded-md border border-dashed border-amber-500 px-1 text-[12px] text-amber-700">{c.best}</span>
      : <span title={title} className="font-bold text-rose-500">×</span>;
  }
  const cls = c.place <= 3 ? "bg-emerald-700 text-white" : c.place <= 10 ? "border-2 border-emerald-600 text-emerald-800" : "text-ink";
  return <span title={title} className={`inline-flex h-6 min-w-6 items-center justify-center rounded-md px-1 text-[12px] font-bold ${cls}`}>{c.place}</span>;
}

const rank = (c: MatrixCell | undefined) => (c?.place != null ? c.place : c?.best != null ? 100 + c.best : c ? 500 : 900);
const delta = (a: MatrixCell | undefined, b: MatrixCell | undefined) => {
  if (!a || !b) return <span className="text-muted/50">·</span>;
  if (a.place != null && b.place == null) return <span className="font-semibold text-emerald-700">вошёл</span>;
  if (a.place == null && b.place != null) return <span className="font-semibold text-rose-600">выпал</span>;
  if (a.place == null || b.place == null || a.place === b.place) return <span className="text-muted/50">·</span>;
  return a.place < b.place ? <span className="font-semibold text-emerald-700">▲ {b.place - a.place}</span> : <span className="font-semibold text-rose-600">▼ {a.place - b.place}</span>;
};

/**
 * Динамика: строка — ключ (без года и с годом), столбцы — ночи съёма, в ячейке — лучшее место наших сайтов у большинства аккаунтов.
 * Пунктирная рамка — сайт стоит не у большинства (число — лучшее место у отдельного аккаунта), × — проверили, нас нет, точка — не проверяли.
 */
export async function Matrix({ rounds, sp, header }: { rounds: ObsRound[]; sp: { top: string; sort: string; niche: string; year: string; q: string; days: number }; header: React.ReactNode }) {
  const shown = rounds.slice(0, sp.days).reverse();
  const all = await obsMatrix(shown.map((r) => r.round));
  const last = shown.length - 1;
  const cur = (r: MatrixRow, v: string) => r.lines[v]?.[last];
  const bestNow = (r: MatrixRow) => Math.min(rank(cur(r, "")), rank(cur(r, "2027")));
  const inTop = (r: MatrixRow, t: string) => {
    const cells = [cur(r, ""), cur(r, "2027")].filter((c): c is MatrixCell => !!c && (sp.year !== "plain" || c === cur(r, "")) && (sp.year !== "year" || c === cur(r, "2027")));
    if (t === "") return true;
    if (t === "part") return cells.some((c) => c.place == null && c.best != null);
    return cells.some((c) => c.place != null && c.place <= Number(t));
  };
  const qs = (over: Record<string, string>) => {
    const p = new URLSearchParams();
    const base: Record<string, string> = { top: sp.top === "10" ? "" : sp.top || "all", sort: sp.sort, niche: sp.niche, year: sp.year, q: sp.q, days: sp.days === 14 ? "" : String(sp.days) };
    for (const [k, v] of Object.entries({ ...base, ...over })) if (v) p.set(k, v);
    const s = p.toString();
    return s ? `?${s}` : "?";
  };
  const scope = all.filter((r) => (!sp.niche || r.niche === sp.niche) && (!sp.q || r.phrase.toLowerCase().includes(sp.q)) && (cur(r, "") || cur(r, "2027")));
  const both = scope.filter((r) => cur(r, "") && cur(r, "2027"));
  const in10 = (c: MatrixCell | undefined) => !!c && c.place != null && c.place <= 10;
  const plain10 = both.filter((r) => in10(cur(r, ""))).length, year10 = both.filter((r) => in10(cur(r, "2027"))).length;
  const both10 = both.filter((r) => in10(cur(r, "")) && in10(cur(r, "2027"))).length, none10 = both.filter((r) => !in10(cur(r, "")) && !in10(cur(r, "2027"))).length;
  let rows = scope.filter((r) => inTop(r, sp.top));
  if (sp.year === "diff") rows = rows.filter((r) => cur(r, "") && cur(r, "2027") && in10(cur(r, "")) !== in10(cur(r, "2027")));
  const moveOf = (r: MatrixRow) => Math.max(...["", "2027"].map((v) => { const a = r.lines[v]?.[last], b = r.lines[v]?.[last - 1]; return a && b ? Math.abs(rank(a) - rank(b)) : 0; }));
  rows.sort((a, b) => (sp.sort === "demand" ? (b.demand ?? 0) - (a.demand ?? 0) : sp.sort === "move" ? moveOf(b) - moveOf(a) || bestNow(a) - bestNow(b) : bestNow(a) - bestNow(b) || (b.demand ?? 0) - (a.demand ?? 0)));
  const niches = NICHES.filter((n) => all.some((r) => r.niche === n.key));
  const stat = (label: string, value: string, hint?: string) => (
    <div className="card p-3"><div className="text-[12px] font-semibold text-muted">{label}</div><div className="mt-0.5 text-[20px] font-bold text-ink">{value}</div>{hint && <div className="help mt-0.5">{hint}</div>}</div>
  );
  const lineOf = (v: string) => (sp.year === "plain" ? v === "" : sp.year === "year" ? v === "2027" : true);
  return (
    <>
      {header}
      <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {stat("Проверено с годом и без", fmt(both.length), `ключей за ночь ${shown[last] ? dateLabel(shown[last].round) : "—"} · всего ключей в съёме: ${fmt(scope.length)}`)}
        {stat("В топ-10 без года", fmt(plain10), pct(plain10, both.length))}
        {stat("В топ-10 с «2027»", fmt(year10), pct(year10, both.length))}
        {stat("В топ-10 в обоих", fmt(both10), pct(both10, both.length))}
        {stat("Нет ни там, ни там", fmt(none10), pct(none10, both.length))}
      </div>
      <div className="card p-4">
        <div className="mb-2 flex flex-wrap items-center gap-1.5 text-[13px]">
          {TOPS.map(([t, l]) => <Link key={t} href={qs({ top: t === "10" ? "" : t || "all" })} scroll={false} className={`tab ${sp.top === t ? "active" : ""}`}>{l}</Link>)}
          <span className="ml-2 font-semibold text-muted">Период</span>
          {[7, 14, 30].map((d) => <Link key={d} href={qs({ days: d === 14 ? "" : String(d) })} scroll={false} className={`tab ${sp.days === d ? "active" : ""}`}>{d} съёмов</Link>)}
          <span className="ml-2 font-semibold text-muted">Сортировка</span>
          {SORTS.map(([s, l]) => <Link key={s} href={qs({ sort: s })} scroll={false} className={`tab ${sp.sort === s ? "active" : ""}`}>{l}</Link>)}
        </div>
        <div className="mb-3 flex flex-wrap items-center gap-1.5 text-[13px]">
          <Link href={qs({ niche: "" })} scroll={false} className={`tab ${!sp.niche ? "active" : ""}`}>Все ниши</Link>
          {niches.map((n) => <Link key={n.key} href={qs({ niche: n.key })} scroll={false} className={`tab ${sp.niche === n.key ? "active" : ""}`}>{n.label}</Link>)}
          <span className="ml-2" />
          {YEARS.map(([y, l]) => <Link key={y} href={qs({ year: y })} scroll={false} className={`tab ${sp.year === y ? "active" : ""}`}>{l}</Link>)}
          <form className="ml-auto flex items-center gap-1.5" action="">
            {sp.top !== "10" && <input type="hidden" name="top" value={sp.top || "all"} />}
            {sp.niche && <input type="hidden" name="niche" value={sp.niche} />}
            {sp.year && <input type="hidden" name="year" value={sp.year} />}
            <input name="q" defaultValue={sp.q} placeholder="ключ" className="input h-8 w-[180px] text-[13px]" />
            <button className="btn h-8 px-3 text-[13px]">Найти</button>
          </form>
        </div>
        <div className="mb-2 flex flex-wrap items-center gap-3 text-[12px] text-muted">
          <b className="text-ink">{fmt(rows.length)} ключей</b>
          <span><span className="mr-1 inline-flex h-5 min-w-5 items-center justify-center rounded-md bg-emerald-700 px-1 font-bold text-white">3</span>топ-3</span>
          <span><span className="mr-1 inline-flex h-5 min-w-5 items-center justify-center rounded-md border-2 border-emerald-600 px-1 font-bold text-emerald-800">7</span>топ-10</span>
          <span><span className="mr-1 inline-flex h-5 min-w-5 items-center justify-center rounded-md border border-dashed border-amber-500 px-1 text-amber-700">9</span>стоит не у большинства аккаунтов</span>
          <span><b className="mr-1 text-rose-500">×</b>проверили, нас нет</span><span>· не проверяли</span>
        </div>
        {!rows.length ? <Empty title="Ничего нет" hint="По этому отбору ключей нет. Попробуйте «Все ключи»." /> : (
          <div className="overflow-x-auto">
            <table className="w-full text-[13px]">
              <thead>
                <tr className="border-b border-line text-[12px] font-semibold text-muted">
                  <th className="py-2 pr-3 text-left">Ключ</th><th className="py-2 pr-3 text-right">Частота</th>
                  {shown.map((r) => <th key={r.round} className="px-1.5 py-2 text-center" title={`аккаунтов: ${r.observers.length}, ключей: ${r.keys}`}>{dateLabel(r.round)}</th>)}
                  <th className="border-l border-line px-2 py-2 text-center">Сейчас</th><th className="py-2 pr-3 text-left">Сайт</th><th className="px-2 py-2 text-center">За съём</th><th className="px-2 py-2 text-center">За период</th>
                </tr>
              </thead>
              <tbody>
                {rows.slice(0, 600).map((r) => (["", "2027"] as const).filter((v) => lineOf(v) && r.lines[v]).map((v, i) => {
                  const line = r.lines[v]!;
                  const now = line[last], first = line.find((c) => c);
                  return (
                    <tr key={`${r.keywordId}|${v}`} className={i === 0 ? "border-t border-line" : ""}>
                      <td className="py-1 pr-3">
                        <a href={`https://www.pinterest.com/search/pins/?q=${encodeURIComponent(v ? `${r.phrase} ${v}` : r.phrase)}`} target="_blank" rel="noreferrer" className={`hover:underline ${v ? "text-muted" : "font-semibold text-ink"}`}>{r.phrase}{v ? <b className="text-ink"> {v}</b> : null}</a>
                        {i === 0 && <span className="help ml-2">{nicheLabel(r.niche)}</span>}
                      </td>
                      <td className="py-1 pr-3 text-right">{v ? "" : fmt(r.demand)}</td>
                      {line.map((c, j) => <td key={j} className="px-1.5 py-1 text-center"><CellView c={c} /></td>)}
                      <td className="border-l border-line px-2 py-1 text-center"><CellView c={now} /></td>
                      <td className="py-1 pr-3 whitespace-nowrap">{now?.domain ? <Link href={`?view=keys&site=${encodeURIComponent(now.domain)}`} className="text-brand hover:underline">{now.domain}</Link> : <span className="text-muted/50">—</span>}</td>
                      <td className="px-2 py-1 text-center">{delta(now, line[last - 1])}</td>
                      <td className="px-2 py-1 text-center">{first && first !== now ? delta(now, first) : <span className="text-muted/50">·</span>}</td>
                    </tr>
                  );
                }))}
              </tbody>
            </table>
          </div>
        )}
        <p className="help mt-2">
          Каждый ключ проверяется дважды: как есть и с «2027». В ячейке — лучшее место наших сайтов среди пинов без рекламы, как его видит большинство аккаунтов-наблюдателей (наведите — какой сайт и у скольких аккаунтов).
          Смотрим первые ~20–25 пинов выдачи. Клик по сайту — все его ключи со страницами и скринами. Показано до 600 ключей.
        </p>
      </div>
    </>
  );
}
