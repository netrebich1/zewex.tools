"use client";
import { useMemo, useState } from "react";
import type { CrmDash } from "@/lib/projects/crm";
import { dm, nf, usd, wd } from "./crmFormat";

type Num = number | null;
type Line = { name: string; color: string; data: Num[] };
type Row = { key: string; title: string; hint: string; fmt: (n: number) => string; lines: Line[]; /** как считать итог за период: сумма рядов или доля (числитель / знаменатель) */ total: (from: number, to: number) => Num };

const addD = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const NET: Record<string, [string, string]> = { ezoic: ["Ezoic", "#0e6245"], adsense: ["AdSense", "#2563eb"], mediavine: ["Mediavine", "#b45309"], idealmedia: ["IdealMedia", "#7c3aed"] };
const pc = (n: number) => `${n.toFixed(n < 1 ? 2 : 1).replace(".", ",")}%`;
const C = { blue: "#2563eb", sky: "#0891b2", red: "#c8232c", rose: "#db2777", violet: "#7c3aed", amber: "#b45309", green: "#0e6245", ink: "var(--color-ink)" };

/**
 * Все показатели сайта по дням на одной оси времени: Метрика, Pinterest (показы, клики, сохранения, вовлечения и их доли), доход и RPM.
 * У каждого показателя своя шкала (единицы разные), а ось дней и вертикальная метка — общие: наводишь на день и видишь все цифры за него.
 * Пустые дни (источник ещё не отдал день) не рисуются нулём — линия там обрывается.
 */
export function SiteDash({ d }: { d: CrmDash }) {
  const [span, setSpan] = useState(30);
  const [hover, setHover] = useState<number | null>(null);
  const N = d.n, from = Math.max(0, N - span), n = N - from;
  const m = d.m;

  const rows = useMemo<Row[]>(() => {
    const get = (k: string): Num[] => m[k] ?? [];
    const has = (k: string) => get(k).some((v) => v != null);
    const sumOf = (a: Num[], f: number, t: number): Num => { let s = 0, any = false; for (let i = Math.max(0, f); i < t; i++) { const v = a[i]; if (v != null) { s += v; any = true; } } return any ? s : null; };
    const ratio = (a: Num[], b: Num[], k: number) => a.map((v, i) => (v == null || b[i] == null || (b[i] as number) <= 0 ? null : (v / (b[i] as number)) * k));
    const sums = (keys: string[]) => (f: number, t: number) => sumOf(get(keys[0]), f, t);
    const share = (a: string, b: string, k: number) => (f: number, t: number): Num => {
      // дни, где есть оба ряда: иначе доля за период искажается хвостом одного из источников
      let x = 0, y = 0; const A = get(a), B = get(b);
      for (let i = Math.max(0, f); i < t; i++) if (A[i] != null && B[i] != null) { x += A[i] as number; y += B[i] as number; }
      return y > 0 ? (x / y) * k : null;
    };
    const out: Row[] = [];
    if (has("v")) out.push({ key: "v", title: "Визиты людей", hint: "Яндекс Метрика, без роботов", fmt: nf, total: sums(["v"]), lines: [{ name: "Все визиты", color: C.blue, data: get("v") }, ...(has("pv") ? [{ name: "из них с Pinterest", color: C.sky, data: get("pv") }] : [])] });
    if (has("im")) out.push({ key: "im", title: "Показы аккаунта Pinterest", hint: "все показы всех пинов аккаунта, как в «Аналитике» Pinterest", fmt: nf, total: sums(["im"]), lines: [{ name: "Показы", color: C.red, data: get("im") }] });
    if (has("oc")) out.push({ key: "oc", title: "Клики на сайт", hint: "Pinterest: переходы с пина на сайт", fmt: nf, total: sums(["oc"]), lines: [{ name: "Клики на сайт", color: C.red, data: get("oc") }] });
    if (has("pc")) out.push({ key: "pc", title: "Клики по пину", hint: "Pinterest: пин открыли (ещё не переход на сайт)", fmt: nf, total: sums(["pc"]), lines: [{ name: "Клики по пину", color: C.rose, data: get("pc") }] });
    if (has("oc") && has("im")) out.push({ key: "ctr", title: "Доля кликов на сайт", hint: "клики на сайт ÷ показы аккаунта", fmt: pc, total: share("oc", "im", 100), lines: [{ name: "Клики на сайт / показы", color: C.red, data: ratio(get("oc"), get("im"), 100) }] });
    if (has("sv")) out.push({ key: "sv", title: "Сохранения", hint: "Pinterest: пин сохранили на доску", fmt: nf, total: sums(["sv"]), lines: [{ name: "Сохранения", color: C.violet, data: get("sv") }] });
    if (has("sv") && has("im")) out.push({ key: "svr", title: "Доля сохранений", hint: "сохранения ÷ показы", fmt: pc, total: share("sv", "im", 100), lines: [{ name: "Сохранения / показы", color: C.violet, data: ratio(get("sv"), get("im"), 100) }] });
    if (has("en")) out.push({ key: "en", title: "Вовлечения", hint: "Pinterest: клики, сохранения и другие действия с пином", fmt: nf, total: sums(["en"]), lines: [{ name: "Вовлечения", color: C.amber, data: get("en") }] });
    if (has("en") && has("im")) out.push({ key: "enr", title: "Вовлечённость", hint: "вовлечения ÷ показы", fmt: pc, total: share("en", "im", 100), lines: [{ name: "Вовлечения / показы", color: C.amber, data: ratio(get("en"), get("im"), 100) }] });
    if (has("pv") && has("oc")) out.push({ key: "land", title: "Дошли до сайта", hint: "визиты с Pinterest по Метрике ÷ клики на сайт по Pinterest", fmt: pc, total: share("pv", "oc", 100), lines: [{ name: "Визиты с Pinterest / клики", color: C.sky, data: ratio(get("pv"), get("oc"), 100) }] });
    if (has("rev")) {
      const nets = Object.keys(m).filter((k) => k.startsWith("rev_") && has(k));
      out.push({ key: "rev", title: "Доход рекламы", hint: nets.map((k) => NET[k.slice(4)]?.[0] ?? k.slice(4)).join(" + ") || "рекламные сети", fmt: usd, total: sums(["rev"]),
        lines: nets.length > 1 ? [{ name: "Всего", color: C.ink, data: get("rev") }, ...nets.map((k) => ({ name: NET[k.slice(4)]?.[0] ?? k.slice(4), color: NET[k.slice(4)]?.[1] ?? "#888", data: get(k) }))] : [{ name: NET[nets[0]?.slice(4)]?.[0] ?? "Доход", color: C.green, data: get("rev") }] });
    }
    if (has("rev") && has("v")) out.push({ key: "rpm", title: "Доход на 1000 визитов", hint: "доход ÷ визиты Метрики × 1000", fmt: usd, total: share("rev", "v", 1000), lines: [{ name: "RPM по Метрике", color: C.green, data: ratio(get("rev"), get("v"), 1000) }] });
    return out;
  }, [m]);

  if (!rows.length) return <div className="text-[13px] text-muted">Статистики по дням пока нет.</div>;
  const i = hover == null ? null : from + hover; // индекс дня в полном ряду
  const dayOf = (k: number) => addD(d.end, k - (N - 1));
  const W = 600, H = 54;
  const x = (k: number) => (n <= 1 ? 0 : (k / (n - 1)) * W);

  return (
    <div className="rounded-xl border border-line bg-surface">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-3 py-2">
        <div className="text-[13.5px]"><b>Все показатели по дням</b> <span className="text-muted">· {dm(dayOf(from))} — {dm(d.end)} · общая ось дней</span></div>
        <div className="flex items-center gap-1.5">
          <span className="text-[13px] tabular-nums">{i == null ? <span className="text-muted">наведите на график — цифры за день</span> : <b>{wd(dayOf(i))} {dm(dayOf(i))}</b>}</span>
          {[30, 60].filter((s) => s <= N).map((s) => <button key={s} type="button" onClick={(e) => { e.stopPropagation(); setSpan(s); setHover(null); }} className={`tab !px-2 !py-0.5 text-[12.5px] ${span === s ? "active" : ""}`}>{s} дней</button>)}
        </div>
      </div>
      <div className="relative" onMouseLeave={() => setHover(null)}>
        {rows.map((r) => {
          const vis = r.lines.map((l) => ({ ...l, data: l.data.slice(from) }));
          const all = vis.flatMap((l) => l.data.filter((v): v is number => v != null));
          const max = Math.max(...all, 0) || 1;
          const y = (v: number) => H - 3 - (v / max) * (H - 9);
          // Сравнение недель — от последнего дня, за который у строки есть данные (у Pinterest хвост пустой).
          let last = N - 1; while (last > 0 && r.lines[0].data[last] == null) last--;
          const cur = r.total(last - 6, last + 1), prev = r.total(last - 13, last - 6);
          const ch = cur != null && prev != null && prev > 0 ? Math.round(((cur - prev) / prev) * 100) : null;
          const whole = r.total(from, N);
          return (
            <div key={r.key} className="grid grid-cols-[minmax(150px,250px)_1fr_minmax(96px,130px)] items-center gap-3 border-b border-line/60 px-3 py-1.5 last:border-b-0">
              <div className="min-w-0">
                <div className="truncate text-[13.5px] font-semibold" title={r.hint}>{r.title}</div>
                <div className="truncate text-[12px] text-muted" title={r.hint}>{r.hint}</div>
              </div>
              <div className="min-w-0">
                <svg viewBox={`0 0 ${W} ${H}`} className="block h-[54px] w-full cursor-crosshair" preserveAspectRatio="none" role="img" aria-label={`${r.title} по дням`}
                  onMouseMove={(e) => { const b = e.currentTarget.getBoundingClientRect(); setHover(Math.max(0, Math.min(n - 1, Math.round(((e.clientX - b.left) / b.width) * (n - 1))))); }}>
                  <line x1="0" y1={H - 3} x2={W} y2={H - 3} stroke="var(--color-line-2)" strokeWidth="1" vectorEffect="non-scaling-stroke" />
                  {vis.map((l) => {
                    // Линия рвётся на пустых днях: собираем отрезки из подряд идущих значений.
                    const segs: string[][] = []; let curSeg: string[] = [];
                    l.data.forEach((v, k) => { if (v == null) { if (curSeg.length) segs.push(curSeg); curSeg = []; } else curSeg.push(`${x(k).toFixed(1)},${y(v).toFixed(1)}`); });
                    if (curSeg.length) segs.push(curSeg);
                    return segs.map((s, k) => s.length > 1
                      ? <polyline key={`${l.name}${k}`} fill="none" stroke={l.color} strokeWidth="1.75" strokeLinejoin="round" vectorEffect="non-scaling-stroke" points={s.join(" ")} />
                      : <circle key={`${l.name}${k}`} cx={s[0].split(",")[0]} cy={s[0].split(",")[1]} r="1.5" fill={l.color} />);
                  })}
                  {hover != null && <line x1={x(hover)} y1="0" x2={x(hover)} y2={H} stroke="var(--color-ink)" strokeOpacity="0.45" strokeWidth="1" vectorEffect="non-scaling-stroke" />}
                </svg>
                <div className="flex flex-wrap gap-x-3 text-[12.5px] tabular-nums">
                  {vis.map((l) => { const v = hover == null ? null : l.data[hover]; return (
                    <span key={l.name} className="whitespace-nowrap"><span className="mr-1 inline-block h-2 w-2 rounded-full align-middle" style={{ background: l.color }} /><span className="text-muted">{l.name}</span>{hover != null ? <> <b>{v == null ? "нет данных" : r.fmt(v)}</b></> : null}</span>
                  ); })}
                </div>
              </div>
              <div className="text-right tabular-nums">
                <div className="text-[14px] font-semibold">{whole == null ? "—" : r.fmt(whole)}</div>
                <div className="text-[12px] text-muted">за {span} дн.</div>
                <div className={`text-[12px] ${ch == null ? "text-muted" : ch > 0 ? "text-ok" : ch < 0 ? "text-danger" : "text-muted"}`} title="последние 7 дней с данными против предыдущих 7">{ch == null ? "7 дн.: —" : `7 дн.: ${ch > 0 ? "+" : ch < 0 ? "−" : ""}${Math.abs(ch)}%`}</div>
              </div>
            </div>
          );
        })}
      </div>
      <div className="border-t border-line px-3 py-1.5 text-[12px] text-muted">У каждой строки своя шкала (от нуля до своего максимума), ось дней общая. Цифры Pinterest — по всему аккаунту (все его пины, старые и новые), как на странице «Аналитика» в Pinterest. Pinterest отдаёт статистику с задержкой 2–3 дня — в конце его линии обрываются. «7 дн.» — последние 7 дней против предыдущих 7.</div>
    </div>
  );
}
