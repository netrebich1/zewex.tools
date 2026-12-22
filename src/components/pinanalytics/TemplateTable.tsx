"use client";
import { Fragment, useMemo, useState } from "react";
import type { TplPin, TplRow } from "@/lib/projects/templates";

type SortKey = "value" | "top" | "made" | "hit" | "per100" | "avg" | "bestv" | "sites" | "index";
const nf = (n: number) => n.toLocaleString("ru-RU");
const f1 = (n: number) => (Number.isFinite(n) ? n.toLocaleString("ru-RU", { maximumFractionDigits: 1 }) : "—");
const pinUrl = (id: string) => `https://www.pinterest.com/pin/${id}/`;

function Thumb({ pin, size = 56 }: { pin: TplPin | null; size?: number }) {
  if (!pin?.image) return <div className="rounded-md bg-surface-2 text-[11px] text-muted grid place-items-center" style={{ width: size, height: size * 1.5 }}>нет в топе</div>;
  return (
    <a href={pinUrl(pin.pinId)} target="_blank" rel="noreferrer" title={`${pin.title} · ${pin.site} · ${nf(pin.value)}`} className="block shrink-0">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={pin.image} alt="" loading="lazy" referrerPolicy="no-referrer" className="rounded-md border border-line object-cover" style={{ width: size, height: size * 1.5 }} />
    </a>
  );
}

/**
 * Таблица шаблонов: сортировка, фильтры по типу / минимуму сделанных / названию, раскрытие строки — разбивка по сайтам и лучшие пины шаблона.
 * `unit` — слово для значения метрики («переходов»), `avgAll` — среднее значение на 100 сделанных пинов по всем шаблонам (для индекса).
 */
export function TemplateTable({ rows, unit, sitesTotal, avgPer100 }: { rows: TplRow[]; unit: string; sitesTotal: number; avgPer100: number }) {
  const [sort, setSort] = useState<SortKey>("value");
  const [type, setType] = useState("");
  const [minMade, setMinMade] = useState(30);
  const [onlyTop, setOnlyTop] = useState(false);
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<string | null>(null);

  const calc = (r: TplRow) => ({
    hit: r.made ? (r.top / r.made) * 100 : 0,
    per100: r.made ? (r.value / r.made) * 100 : 0,
    avg: r.top ? r.value / r.top : 0,
    index: r.made && avgPer100 ? ((r.value / r.made) * 100) / avgPer100 : 0,
  });
  const types = useMemo(() => [...new Set(rows.map((r) => r.type))], [rows]);
  const list = useMemo(() => {
    const ql = q.trim().toLowerCase();
    const val = (r: TplRow): number => {
      const c = calc(r);
      return sort === "value" ? r.value : sort === "top" ? r.top : sort === "made" ? r.made : sort === "hit" ? c.hit : sort === "per100" ? c.per100 : sort === "avg" ? c.avg : sort === "bestv" ? r.best?.value ?? 0 : sort === "sites" ? r.sitesTop : c.index;
    };
    return rows
      .filter((r) => (!type || r.type === type) && r.made >= minMade && (!onlyTop || r.top > 0) && (!ql || `${r.type} ${r.style}`.toLowerCase().includes(ql)))
      .sort((a, b) => val(b) - val(a) || b.value - a.value);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, sort, type, minMade, onlyTop, q, avgPer100]);

  const Th = ({ k, children, hint }: { k: SortKey; children: React.ReactNode; hint: string }) => (
    <th title={hint} className="cursor-pointer select-none whitespace-nowrap text-right" onClick={() => setSort(k)}>
      {children}{sort === k ? " ↓" : ""}
    </th>
  );

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-2 text-[13.5px]">
        <button type="button" className={`tab ${type === "" ? "active" : ""}`} onClick={() => setType("")}>Все типы</button>
        {types.map((t) => <button key={t} type="button" className={`tab ${type === t ? "active" : ""}`} onClick={() => setType(t)}>{t}</button>)}
        <label className="ml-2 flex items-center gap-1.5 text-muted">сделано от
          <select className="input !w-auto !py-1" value={minMade} onChange={(e) => setMinMade(Number(e.target.value))}>
            {[0, 10, 30, 50, 100, 300].map((n) => <option key={n} value={n}>{n}</option>)}
          </select> пинов
        </label>
        <label className="flex items-center gap-1.5 text-muted"><input type="checkbox" checked={onlyTop} onChange={(e) => setOnlyTop(e.target.checked)} /> только попавшие в топ</label>
        <input className="input !w-56 !py-1" placeholder="поиск по названию шаблона" value={q} onChange={(e) => setQ(e.target.value)} />
        <span className="text-muted">шаблонов: {list.length}</span>
      </div>
      <div className="table-wrap"><table className="table">
        <thead><tr>
          <th>Пример</th>
          <th>Шаблон</th>
          <Th k="made" hint="Сколько пинов этого шаблона опубликовано на проверенных сайтах, штук">Сделано, шт</Th>
          <Th k="top" hint="Сколько пинов шаблона стоит в топ-50 пинов аккаунтов, штук (сумма по сайтам)">В топ-50, шт</Th>
          <Th k="hit" hint="Доля сделанных пинов шаблона, которые попали в топ-50: «в топ-50, шт» ÷ «сделано, шт»">Доля в топе</Th>
          <Th k="sites" hint="На скольких сайтах шаблон попал в топ-50 / на скольких сайтах он вообще использовался">Сайтов</Th>
          <Th k="value" hint={`Сумма ${unit} у пинов шаблона в топ-50`}>Всего</Th>
          <Th k="avg" hint={`Среднее ${unit} на один пин шаблона, попавший в топ-50`}>На пин в топе</Th>
          <Th k="bestv" hint="Значение у лучшего пина шаблона">Лучший пин</Th>
          <Th k="per100" hint={`Сколько ${unit} приходится на 100 сделанных пинов шаблона. Нижняя оценка: считаются только пины из топ-50`}>На 100 сделанных</Th>
          <Th k="index" hint="«На 100 сделанных» относительно среднего по всем шаблонам: 1 — как в среднем, 2 — вдвое лучше">Индекс</Th>
        </tr></thead>
        <tbody>
          {list.map((r) => {
            const c = calc(r), isOpen = open === r.key;
            return (
              <Fragment key={r.key}>
                <tr className="cursor-pointer" onClick={() => setOpen(isOpen ? null : r.key)}>
                  <td onClick={(e) => e.stopPropagation()}><Thumb pin={r.best} /></td>
                  <td>
                    <div className="font-medium">{r.style || (r.engine === "PHOTO" ? "Фото из статьи" : "без шаблона")}</div>
                    <div className="text-[12.5px] text-muted">{r.type}{r.repins ? ` · пересохранённых: ${r.repins}` : ""}{r.made < 30 ? " · мало данных" : ""}</div>
                    <div className="text-[12.5px] text-brand">{isOpen ? "скрыть сайты ▲" : "по сайтам ▼"}</div>
                  </td>
                  <td className="text-right tabular-nums">{nf(r.made)}</td>
                  <td className="text-right tabular-nums font-semibold">{nf(r.top)}</td>
                  <td className="text-right tabular-nums">{f1(c.hit)}%</td>
                  <td className="text-right tabular-nums">{r.sitesTop} из {r.sitesMade}<div className="text-[12px] text-muted">всего {sitesTotal}</div></td>
                  <td className="text-right tabular-nums font-semibold">{nf(r.value)}</td>
                  <td className="text-right tabular-nums">{r.top ? f1(c.avg) : "—"}</td>
                  <td className="text-right tabular-nums">{r.best ? nf(r.best.value) : "—"}</td>
                  <td className="text-right tabular-nums">{f1(c.per100)}</td>
                  <td className={`text-right tabular-nums font-semibold ${c.index >= 1.5 ? "text-ok" : c.index > 0 && c.index < 0.5 ? "text-danger" : ""}`}>{r.made ? f1(c.index) : "—"}</td>
                </tr>
                {isOpen && (
                  <tr>
                    <td colSpan={11} className="!bg-surface-2/50">
                      {r.pins.length > 0 && (
                        <div className="mb-3">
                          <div className="mb-1.5 text-[12.5px] font-semibold text-muted">Лучшие пины шаблона в топ-50 (нажмите — откроется на Pinterest)</div>
                          <div className="flex flex-wrap gap-2">
                            {r.pins.map((p) => (
                              <div key={`${p.site}-${p.pinId}`} className="w-[88px] text-[11.5px] leading-tight">
                                <Thumb pin={p} size={88} />
                                <div className="mt-1 font-semibold tabular-nums">{nf(p.value)}</div>
                                <div className="truncate text-muted" title={p.site}>{p.site}</div>
                                {p.link && <a className="truncate block text-brand hover:underline" href={p.link} target="_blank" rel="noreferrer" title={p.link}>статья</a>}
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                      <table className="table !text-[13px]">
                        <thead><tr><th>Сайт</th><th>Ниша</th><th className="text-right">Сделано, шт</th><th className="text-right">В топ-50, шт</th><th className="text-right">Мест топа сайта</th><th className="text-right">Доля в топе</th><th className="text-right">Всего {unit}</th><th className="text-right">На пин в топе</th><th className="text-right">На 100 сделанных</th><th>Вывод</th></tr></thead>
                        <tbody>
                          {r.sites.map((s) => (
                            <tr key={s.site}>
                              <td>{s.site}</td>
                              <td className="text-muted">{s.kind}</td>
                              <td className="text-right tabular-nums">{nf(s.made)}</td>
                              <td className="text-right tabular-nums font-semibold">{s.top}</td>
                              <td className="text-right tabular-nums">{s.top ? `${s.top * 2}%` : "—"}</td>
                              <td className="text-right tabular-nums">{s.made ? `${f1((s.top / s.made) * 100)}%` : "—"}</td>
                              <td className="text-right tabular-nums">{nf(s.value)}</td>
                              <td className="text-right tabular-nums">{s.top ? f1(s.value / s.top) : "—"}</td>
                              <td className="text-right tabular-nums">{s.made ? f1((s.value / s.made) * 100) : "—"}</td>
                              <td className={s.top ? "text-ok" : s.made >= 30 ? "text-danger" : "text-muted"}>{s.top ? "работает" : s.made >= 30 ? "не работает" : s.made ? "мало пинов" : "попал в топ без наших данных"}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </td>
                  </tr>
                )}
              </Fragment>
            );
          })}
          {!list.length && <tr><td colSpan={11} className="text-center text-muted">Под фильтры ничего не попало</td></tr>}
        </tbody>
      </table></div>
    </div>
  );
}
