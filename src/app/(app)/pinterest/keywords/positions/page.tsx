import Link from "next/link";
import { requireKeywords } from "@/lib/keywords/access";
import { positionsBySite, positionsOfSite } from "@/lib/keywords/positions";
import { nicheLabel } from "@/lib/keywords/types";
import { Alert, Badge, Empty, PageHeader, type SearchParams } from "@/components/ui";
import { KeywordsNav } from "@/components/keywords/KeywordsNav";

export const dynamic = "force-dynamic";

const fmt = (v: number | null | undefined) => (v == null ? "—" : v.toLocaleString("ru-RU"));
const day = (d: Date | null) => (d ? d.toLocaleDateString("ru-RU", { day: "2-digit", month: "2-digit", year: "2-digit" }) : "—");
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/** Позиции: по каждому нашему сайту — сколько ключей в топ-1 / топ-3 / топ-10 последней снятой выдачи и что изменилось к прошлому съёму. */
export default async function KeywordsPositionsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  await requireKeywords();
  const sp = await searchParams;
  const domain = one(sp.site)?.trim() || "";
  const team = one(sp.team) || "";
  const data = await positionsBySite();
  const header = (
    <>
      <PageHeader
        title="Позиции"
        subtitle="Отчёт по местам наших сайтов в выдаче Pinterest: место — лучший пин со ссылкой на сайт в последнем снимке ключа. Сейчас в снимках хранится топ-10; топ-20 и топ-50 появятся с ночным сбором аккаунтом-наблюдателем."
        back={domain ? { href: "/pinterest/keywords/positions", label: "Все сайты" } : undefined}
      />
      <KeywordsNav />
    </>
  );
  if (!data) return <>{header}<Empty title="Нет наших сайтов" hint="Домены берутся из раздела «Сайты» портала." /></>;

  if (domain) {
    const s = data.sites.find((x) => x.domain === domain);
    const rows = await positionsOfSite(domain);
    const move = (pos: number | null, prev: number | null, hasPrev: boolean) => {
      if (!hasPrev) return <span className="help">один съём</span>;
      if (pos != null && prev == null) return <Badge tone="ok">вошёл в топ-10</Badge>;
      if (pos == null && prev != null) return <Badge tone="danger">выпал (был {prev})</Badge>;
      if (pos == null || prev == null) return <span className="help">—</span>;
      if (pos < prev) return <Badge tone="ok">↑ {prev} → {pos}</Badge>;
      if (pos > prev) return <Badge tone="warn">↓ {prev} → {pos}</Badge>;
      return <span className="help">без изменений</span>;
    };
    return (
      <>
        {header}
        <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
          {[
            ["Сайт", domain, s?.team || ""],
            ["Написано ключей", fmt(s?.written ?? 0), `со снятой выдачей: ${fmt(s?.writtenSnap ?? 0)}`],
            ["Топ-1", fmt(s?.top1 ?? 0), ""], ["Топ-3", fmt(s?.top3 ?? 0), ""], ["Топ-10", fmt(s?.top10 ?? 0), `по своим ключам: ${fmt(s?.ownTop10 ?? 0)}`],
            ["Выросли / упали", `${fmt(s?.up ?? 0)} / ${fmt(s?.down ?? 0)}`, "к прошлому съёму"], ["Вошли / выпали", `${fmt(s?.entered ?? 0)} / ${fmt(s?.dropped ?? 0)}`, "к прошлому съёму"],
          ].map(([l, v, h]) => (
            <div key={l} className="card p-3"><div className="text-[12px] font-semibold text-muted">{l}</div><div className="mt-0.5 break-words text-[18px] font-bold text-ink">{v}</div>{h && <div className="help mt-0.5">{h}</div>}</div>
          ))}
        </div>
        <div className="card overflow-x-auto p-4">
          {!rows.length ? <Empty title="Ключей нет" hint="Сайт ещё не писал статей и не стоит в снятой выдаче." /> : (
            <table className="w-full min-w-[820px] text-[13px]">
              <thead>
                <tr className="border-b border-line text-left text-[12px] font-semibold text-muted">
                  <th className="py-2 pr-3">Ключ</th><th className="py-2 pr-3">Ниша</th><th className="py-2 pr-3 text-right">Спрос</th><th className="py-2 pr-3 text-right">Место</th>
                  <th className="py-2 pr-3">Изменение</th><th className="py-2 pr-3">Писали</th><th className="py-2 pr-3">Страница в топе</th><th className="py-2">Снято</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.keywordId} className="border-b border-line/70">
                    <td className="py-1.5 pr-3 font-semibold text-ink">{r.phrase}</td>
                    <td className="py-1.5 pr-3">{nicheLabel(r.niche)}</td>
                    <td className="py-1.5 pr-3 text-right">{fmt(r.demand)}</td>
                    <td className="py-1.5 pr-3 text-right">{r.pos != null ? <b>{r.pos}</b> : r.takenAt ? <span className="help">вне топ-10</span> : <span className="help">не снято</span>}</td>
                    <td className="py-1.5 pr-3">{r.takenAt ? move(r.pos, r.prev, r.hasPrev) : <span className="help">—</span>}</td>
                    <td className="py-1.5 pr-3">{r.written ? "да" : <span className="help" title="Пин сайта стоит по ключу, под который статью не писали">нет</span>}</td>
                    <td className="py-1.5 pr-3 max-w-[280px] truncate">{r.link ? <a href={r.link} target="_blank" rel="noreferrer" className="text-brand hover:underline">{r.link.replace(/^https?:\/\/(www\.)?/, "")}</a> : "—"}</td>
                    <td className="py-1.5 whitespace-nowrap">{day(r.takenAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <p className="help mt-2">Показано до 500 ключей: сначала те, где сайт стоит в топ-10, затем выпавшие, затем написанные без места.</p>
        </div>
      </>
    );
  }

  const teams = [...new Set(data.sites.map((s) => s.team).filter(Boolean))].sort();
  const sites = data.sites.filter((s) => !team || s.team === team);
  const sum = (f: (s: (typeof sites)[number]) => number) => sites.reduce((a, s) => a + f(s), 0);
  const stat = (label: string, value: string, hint?: string) => (
    <div className="card p-3"><div className="text-[12px] font-semibold text-muted">{label}</div><div className="mt-0.5 text-[20px] font-bold text-ink">{value}</div>{hint && <div className="help mt-0.5">{hint}</div>}</div>
  );
  return (
    <>
      {header}
      <Alert tone="neutral">Выдача снята у {fmt(data.snapKeys)} ключей, два и более съёма — у {fmt(data.twoSnapKeys)}. Колонки «выросли / упали / вошли / выпали» считаются только по ключам с двумя съёмами, поэтому до регулярного сбора они почти пустые.</Alert>
      <div className="my-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {stat("Сайтов", fmt(sites.length), `с местами в топ-10: ${fmt(sites.filter((s) => s.top10 > 0).length)}`)}
        {stat("Мест в топ-1", fmt(sum((s) => s.top1)))}
        {stat("Мест в топ-3", fmt(sum((s) => s.top3)))}
        {stat("Мест в топ-10", fmt(sum((s) => s.top10)), `по своим ключам: ${fmt(sum((s) => s.ownTop10))}`)}
        {stat("Выросли / упали", `${fmt(sum((s) => s.up))} / ${fmt(sum((s) => s.down))}`)}
        {stat("Вошли / выпали", `${fmt(sum((s) => s.entered))} / ${fmt(sum((s) => s.dropped))}`)}
      </div>
      <div className="card p-4">
        <div className="mb-3 flex flex-wrap items-center gap-1.5">
          <Link href="?" scroll={false} className={`tab ${!team ? "active" : ""}`}>Все команды</Link>
          {teams.map((t) => <Link key={t} href={`?team=${encodeURIComponent(t)}`} scroll={false} className={`tab ${team === t ? "active" : ""}`}>{t}</Link>)}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[900px] text-[13px]">
            <thead>
              <tr className="border-b border-line text-left text-[12px] font-semibold text-muted">
                <th className="py-2 pr-3">Сайт</th><th className="py-2 pr-3">Команда</th><th className="py-2 pr-3 text-right">Написано ключей</th><th className="py-2 pr-3 text-right">Из них снята выдача</th>
                <th className="py-2 pr-3 text-right">Топ-1</th><th className="py-2 pr-3 text-right">Топ-3</th><th className="py-2 pr-3 text-right">Топ-10</th><th className="py-2 pr-3 text-right">Топ-10 по своим</th>
                <th className="py-2 pr-3 text-right">↑</th><th className="py-2 pr-3 text-right">↓</th><th className="py-2 pr-3 text-right">Вошли</th><th className="py-2 text-right">Выпали</th>
              </tr>
            </thead>
            <tbody>
              {sites.map((s) => (
                <tr key={s.domain} className="border-b border-line/70">
                  <td className="py-1.5 pr-3"><Link href={`?site=${encodeURIComponent(s.domain)}`} className="font-semibold text-brand hover:underline">{s.domain}</Link></td>
                  <td className="py-1.5 pr-3">{s.team || "—"}</td>
                  <td className="py-1.5 pr-3 text-right">{fmt(s.written)}</td>
                  <td className="py-1.5 pr-3 text-right">{fmt(s.writtenSnap)}{s.written ? <span className="help"> · {Math.round((100 * s.writtenSnap) / s.written)} %</span> : null}</td>
                  <td className="py-1.5 pr-3 text-right font-semibold">{fmt(s.top1)}</td>
                  <td className="py-1.5 pr-3 text-right font-semibold">{fmt(s.top3)}</td>
                  <td className="py-1.5 pr-3 text-right font-semibold">{fmt(s.top10)}</td>
                  <td className="py-1.5 pr-3 text-right">{fmt(s.ownTop10)}</td>
                  <td className="py-1.5 pr-3 text-right">{fmt(s.up)}</td><td className="py-1.5 pr-3 text-right">{fmt(s.down)}</td>
                  <td className="py-1.5 pr-3 text-right">{fmt(s.entered)}</td><td className="py-1.5 text-right">{fmt(s.dropped)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="help mt-2">Клик по сайту — его ключи с местом и изменением. «Топ-10 по своим» — только ключи, под которые сайт сам писал статью.</p>
      </div>
    </>
  );
}
