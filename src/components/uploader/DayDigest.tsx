import type { DayDigest, GrowthAlerts, PinsCheck } from "@/lib/uploader/digest";

const dm = (s: string) => `${s.slice(8, 10)}.${s.slice(5, 7)}`;
const WD = ["вс", "пн", "вт", "ср", "чт", "пт", "сб"];
const wd = (s: string) => WD[new Date(`${s}T12:00:00Z`).getUTCDay()];
const fmt = (n: number) => n.toLocaleString("ru-RU");

/** Зелёная плашка роста: трафик с Pinterest (Метрика) и показы Pinterest, день к тому же дню прошлой недели, рост > 20%. */
export function GrowthBanner({ g }: { g: GrowthAlerts }) {
  const blocks = ([["Трафик с Pinterest (Метрика)", g.traffic], ["Показы в Pinterest", g.impressions]] as const).filter(([, x]) => x && x.list.length);
  if (!blocks.length) return null;
  return (
    <div className="rounded-xl border border-ok/40 bg-ok-soft px-4 py-3 text-[13.5px] space-y-1.5">
      {blocks.map(([title, x]) => (
        <div key={title}>
          <b className="text-ok">▲ {title}: вырос на {x!.list.length} {x!.list.length === 1 ? "сайте" : "сайтах"}</b>
          <span className="help"> · {wd(x!.day)} {dm(x!.day)} к {wd(x!.prevDay)} {dm(x!.prevDay)}, рост больше 20%</span>
          <div className="mt-0.5">{x!.list.slice(0, 12).map((s, i) => (
            <span key={s.site}>{i ? ", " : ""}<b>{s.site}</b> +{Math.round(s.pct * 100)}% <span className="help">({fmt(s.prev)} → {fmt(s.cur)})</span></span>
          ))}{x!.list.length > 12 ? <span className="help"> и ещё {x!.list.length - 12}</span> : null}</div>
        </div>
      ))}
    </div>
  );
}

const hm = (d: Date | null) => (d ? new Date(d).toLocaleTimeString("ru-RU", { timeZone: "Europe/Kyiv", hour: "2-digit", minute: "2-digit" }) : "");

/**
 * «Пины в Pinterest»: появились ли пины после заливки. Pinterest иногда отвечает «Upload successful», но пины не создаёт
 * (30.11.2026 — 6 сайтов разом), а с 27.12.2026 создаёт с опозданием на часы. Порядок: проверки через 2 и 3,5 ч → нет пинов →
 * через 4 ч автоперезаливка (раз в день) → снова нет → «Pinterest ещё создаёт», без тревоги: руками уйдёт тот же файл.
 */
export function PinsCheckCard({ p }: { p: PinsCheck }) {
  const total = p.ok.length + p.recovered.length + p.waiting.length + p.reuploading.length + p.late.length + p.manual.length;
  if (!total) return null;
  // Владелец 15.12.2026: когда всё хорошо — одна строка «N из N», без списка сайтов; подробности только при проблемах.
  if (p.ok.length + p.recovered.length === total) return <div className="rounded-xl border border-ok/40 bg-ok-soft px-4 py-2 text-[13.5px] text-ok"><b>✓ Пины в Pinterest после заливки: {total} из {total}</b>{p.recovered.length ? <span className="text-ink"> · из них после автоперезаливки: {p.recovered.join(", ")}</span> : null}</div>;
  const tone = p.manual.length ? "border-2 border-danger bg-danger-soft" : p.reuploading.length || p.late.length || p.waiting.length ? "border border-warn/50 bg-warn-soft/60" : "border border-ok/40 bg-ok-soft";
  return (
    <div className={`rounded-xl px-4 py-3 text-[13.5px] ${tone}`}>
      <div className="mb-1.5 flex flex-wrap items-baseline gap-x-3">
        <b className="text-[15px]">Пины в Pinterest после заливки</b>
        <span className="help">проверяем через 2 и 3,5 ч после заливки; пинов нет — через 4 ч файл заливается заново один раз</span>
      </div>
      {p.manual.length > 0 && (
        <div className="mb-2 rounded-lg bg-bg/70 px-3 py-2">
          <div className="text-[16px] font-bold text-danger">⚠ Нужно вмешаться: {p.manual.length}</div>
          <ul className="mt-0.5">{p.manual.map((m) => <li key={m.site}><b>{m.site}</b> <span className="help">— {m.why}</span> · <a href={m.csv} className="underline">⬇ CSV для ручной заливки</a></li>)}</ul>
          <div className="mt-1 help">Откройте профиль в Dolphin → Created и уведомления Pinterest; исправьте причину и запустите сайт снова.</div>
        </div>
      )}
      <ul className="space-y-1">
        {p.reuploading.length > 0 && <li className="text-warn"><b>↻ Перезаливаются автоматически: {p.reuploading.length}</b> <span className="text-ink">— за 4 ч пины не появились: {p.reuploading.join(", ")}</span></li>}
        {p.late.length > 0 && <li><b className="text-warn">⏳ Файл принят и перезалит, Pinterest ещё создаёт пины: {p.late.length}</b> <span className="help">— делать ничего не нужно, невышедшие пины через сутки сами вернутся в очередь: {p.late.join(", ")}</span></li>}
        {p.waiting.length > 0 && <li><b className="text-warn">⏳ Ждём первых пинов, это нормально: {p.waiting.length}</b> — {p.waiting.map((w, i) => <span key={w.site}>{i ? ", " : ""}<b>{w.site}</b>{w.retry ? " (перезалит)" : ""}{w.until ? <span className="help"> до {hm(w.until)}</span> : null}</span>)}</li>}
        {p.recovered.length > 0 && <li className="text-ok"><b>✓ Перезалиты, пины появились: {p.recovered.length}</b> <span className="text-ink">— {p.recovered.join(", ")}</span></li>}
        {p.ok.length > 0 && <li className="text-ok"><b>✓ Пины в расписании: {p.ok.length} из {total}</b></li>}
      </ul>
    </div>
  );
}

/** Итог заливки дня: залито, не залито по причинам, в очереди, не запускались; 0 пинов в расписании после проверки. */
export function DayDigestCard({ d }: { d: DayDigest }) {
  if (!d.withFile) return null;
  const failedTotal = d.failed.reduce((s, f) => s + f.sites.length, 0);
  return (
    <div className={`rounded-xl border px-4 py-3 text-[13.5px] ${failedTotal ? "border-warn/40 bg-warn-soft/60" : "border-line"}`}>
      <div className="flex flex-wrap gap-x-4 gap-y-1">
        <span className="text-ok"><b>✓ Залито: {d.uploaded}</b> из {d.withFile}</span>
        {failedTotal > 0 && <span className="text-danger"><b>✗ Не залито с ошибкой: {failedTotal}</b></span>}
        {d.queued > 0 && <span><b>В очереди: {d.queued}</b></span>}
        {d.notStarted > 0 && <span className="help">Не запускались: {d.notStarted}</span>}
      </div>
      {d.failed.length > 0 && (
        <ul className="mt-1.5 space-y-0.5">{d.failed.map((f) => (
          <li key={f.kind}><b>{f.label}</b> — {f.sites.length}: <span className="help">{f.sites.join(", ")}</span></li>
        ))}</ul>
      )}
    </div>
  );
}
