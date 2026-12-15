import Link from "next/link";
import { requireKeywords } from "@/lib/keywords/access";
import { obsReport, obsRounds, type ObsPair } from "@/lib/keywords/observer";
import { nicheLabel } from "@/lib/keywords/types";
import { Alert, Badge, Empty, PageHeader, type SearchParams } from "@/components/ui";
import { KeywordsNav } from "@/components/keywords/KeywordsNav";
import { OldReport } from "./OldReport";
import { Matrix } from "./Matrix";

export const dynamic = "force-dynamic";

const fmt = (v: number | null | undefined) => (v == null ? "—" : v.toLocaleString("ru-RU"));
const pct = (a: number, b: number) => (b ? `${Math.round((100 * a) / b)} %` : "—");
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
const roundLabel = (r: string) => `${r.slice(8, 10)}.${r.slice(5, 7)}.${r.slice(2, 4)}`;
const obsLabel = (o: string) => `№${/(\d+)$/.exec(o)?.[1] ?? o}`;
const BUCKETS: Array<[string, string]> = [["", "Все"], ["1", "Топ-1"], ["3", "Топ-3"], ["10", "Топ-10"], ["20", "Топ-20"], ["one", "Только у части аккаунтов"], ["out", "Выпали"]];

/**
 * Позиции (как SEO-отчёт): места наших сайтов в выдаче Pinterest по съёму аккаунтами-наблюдателями.
 * Виды: по сайтам (сколько ключей в топ-1/3/10/20) и по ключам (какой сайт на каком месте у какого аккаунта, страница, скрин).
 * ?src=old — прежний отчёт по снимкам рабочего аккаунта.
 */
export default async function KeywordsPositionsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  await requireKeywords();
  const sp = await searchParams;
  const src = one(sp.src) || "";
  const view = one(sp.view) === "keys" || one(sp.site) ? "keys" : one(sp.view) === "sites" ? "sites" : "dyn";
  const domain = one(sp.site)?.trim() || "";
  const team = one(sp.team) || "";
  const bucket = one(sp.b) || "";
  const q = (one(sp.q) || "").trim().toLowerCase();
  const rounds = await obsRounds();
  const round = rounds.find((r) => r.round === one(sp.round)) ?? rounds[0];
  const old = src === "old" || !round;

  const qs = (over: Record<string, string>) => {
    const p = new URLSearchParams();
    const base: Record<string, string> = { round: round && round !== rounds[0] ? round.round : "", view: view === "dyn" ? "" : view, site: domain, team, b: bucket, q };
    for (const [k, v] of Object.entries({ ...base, ...over })) if (v) p.set(k, v);
    const s = p.toString();
    return s ? `?${s}` : "?";
  };
  const header = (
    <>
      <PageHeader
        title="Позиции"
        subtitle="На каком месте стоят наши сайты в выдаче Pinterest. Место — номер пина со ссылкой на сайт среди пинов без рекламы. Снимают «чистые» аккаунты-наблюдатели ночью; место считается по большинству аккаунтов."
        back={domain ? { href: `/pinterest/keywords/positions${old ? "?src=old" : qs({ site: "", view: "sites" })}`, label: "Все сайты" } : undefined}
      />
      <KeywordsNav />
      <div className="mb-3 flex flex-wrap items-center gap-1.5">
        <Link href="?" className={`tab ${!old && view === "dyn" ? "active" : ""}`}>Динамика по ключам</Link>
        <Link href={qs({ view: "sites", site: "", b: "", q: "" })} className={`tab ${!old && view === "sites" ? "active" : ""}`}>По сайтам</Link>
        <Link href={qs({ view: "keys", site: "" })} className={`tab ${!old && view === "keys" ? "active" : ""}`}>Сайт на ключе: страницы и скрины</Link>
        <Link href="?src=old" className={`tab ${old ? "active" : ""}`}>Старые снимки (рабочий аккаунт)</Link>
      </div>
    </>
  );
  if (old) {
    return (
      <>
        {!round && <div className="mb-3"><Alert tone="neutral">Съёма наблюдателями ещё нет — ниже старый отчёт по снимкам рабочего аккаунта.</Alert></div>}
        <OldReport domain={domain} team={team} header={header} />
      </>
    );
  }

  if (view === "dyn") {
    const top = one(sp.top);
    const days = Number(one(sp.days)) || 14;
    return <Matrix rounds={rounds} header={header} sp={{ top: top === "all" ? "" : top || "10", sort: one(sp.sort) || "", niche: one(sp.niche) || "", year: one(sp.year) || "", q, days: [7, 14, 30].includes(days) ? days : 14 }} />;
  }
  const prev = rounds[rounds.indexOf(round) + 1] ?? null;
  const data = await obsReport(round.round, prev?.round ?? null);
  const teams = [...new Set(data.sites.map((s) => s.team).filter(Boolean))].sort();
  const stat = (label: string, value: string, hint?: string) => (
    <div className="card p-3"><div className="text-[12px] font-semibold text-muted">{label}</div><div className="mt-0.5 break-words text-[20px] font-bold text-ink">{value}</div>{hint && <div className="help mt-0.5">{hint}</div>}</div>
  );
  const organic = data.serp.pins - data.serp.ads;
  const roundBar = (
    <div className="mb-3 flex flex-wrap items-center gap-1.5 text-[13px]">
      <span className="font-semibold text-muted">Съём:</span>
      {rounds.slice(0, 10).map((r) => (
        <Link key={r.round} href={qs({ round: r === rounds[0] ? "" : r.round })} className={`tab ${r === round ? "active" : ""}`}>ночь {roundLabel(r.round)}</Link>
      ))}
      <span className="help">аккаунтов: {data.observers.length} ({data.observers.map(obsLabel).join(", ")}) · проверено ключей {fmt(data.keysChecked)} из {fmt(data.keysAll)} «в работе» ({pct(data.keysChecked, data.keysAll)})</span>
    </div>
  );
  const move = (p: ObsPair) => {
    if (!p.hasPrev) return <span className="help">первый съём</span>;
    const a = p.place, b = p.prevPlace;
    if (a != null && b == null) return <Badge tone="ok">вошёл</Badge>;
    if (a == null && b != null) return <Badge tone="danger">выпал (был {b})</Badge>;
    if (a == null || b == null) return <span className="help">—</span>;
    if (a < b) return <Badge tone="ok">↑ {b} → {a}</Badge>;
    if (a > b) return <Badge tone="warn">↓ {b} → {a}</Badge>;
    return <span className="help">без изменений</span>;
  };

  if (view === "keys") {
    const all = data.pairs.filter((p) => (!domain || p.domain === domain) && (!team || p.team === team) && (!q || p.phrase.toLowerCase().includes(q) || p.domain.includes(q)));
    const inB = (p: ObsPair, b: string) =>
      b === "" ? true : b === "one" ? p.place == null && p.found > 0 : b === "out" ? p.found === 0 : p.place != null && p.place <= Number(b);
    const rows = all.filter((p) => inB(p, bucket));
    const s = domain ? data.sites.find((x) => x.domain === domain) : null;
    return (
      <>
        {header}
        {roundBar}
        {s && (
          <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
            {stat("Сайт", s.domain, s.team)}
            {stat("Написано ключей", fmt(s.written), `проверено в этот съём: ${fmt(s.writtenChecked)}`)}
            {stat("Топ-1", fmt(s.top1))}{stat("Топ-3", fmt(s.top3))}{stat("Топ-10", fmt(s.top10), `по своим ключам: ${fmt(s.own10)}`)}{stat("Топ-20", fmt(s.top20))}
            {stat("Хоть у одного в топ-10", fmt(s.any10))}
          </div>
        )}
        <div className="card p-4">
          <div className="mb-3 flex flex-wrap items-center gap-1.5">
            {BUCKETS.map(([b, l]) => <Link key={b} href={qs({ b })} scroll={false} className={`tab ${bucket === b ? "active" : ""}`}>{l} <span className="help">{fmt(all.filter((p) => inB(p, b)).length)}</span></Link>)}
            <form className="ml-auto flex items-center gap-1.5" action="">
              <input type="hidden" name="view" value="keys" />
              {domain && <input type="hidden" name="site" value={domain} />}
              {bucket && <input type="hidden" name="b" value={bucket} />}
              {round !== rounds[0] && <input type="hidden" name="round" value={round.round} />}
              <input name="q" defaultValue={q} placeholder="ключ или сайт" className="input h-8 w-[200px] text-[13px]" />
              <button className="btn h-8 px-3 text-[13px]">Найти</button>
            </form>
          </div>
          {!rows.length ? <Empty title="Ничего нет" hint="По этому отбору наши сайты в выдаче не найдены." /> : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[1080px] text-[13px]">
                <thead>
                  <tr className="border-b border-line text-left text-[12px] font-semibold text-muted">
                    <th className="py-2 pr-3">Ключ</th><th className="py-2 pr-3 text-right">Спрос</th><th className="py-2 pr-3">Сайт</th>
                    <th className="py-2 pr-3 text-right" title="Место у большинства аккаунтов">Место</th>
                    <th className="py-2 pr-3">По аккаунтам</th><th className="py-2 pr-3">Изменение</th><th className="py-2 pr-3">Страница в выдаче</th><th className="py-2 pr-3">Пин создан</th><th className="py-2">Скрин</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.slice(0, 1000).map((p) => (
                    <tr key={`${p.keywordId}|${p.variant}|${p.domain}`} className="border-b border-line/70 align-top">
                      <td className="py-1.5 pr-3">
                        <a href={`https://www.pinterest.com/search/pins/?q=${encodeURIComponent(p.phrase)}`} target="_blank" rel="noreferrer" className="font-semibold text-ink hover:underline">{p.phrase}</a>
                        <div className="help">{nicheLabel(p.niche)}</div>
                      </td>
                      <td className="py-1.5 pr-3 text-right">{fmt(p.demand)}</td>
                      <td className="py-1.5 pr-3"><Link href={qs({ site: p.domain, view: "keys" })} className="text-brand hover:underline">{p.domain}</Link><div className="help">{p.team}</div></td>
                      <td className="py-1.5 pr-3 text-right">{p.place != null ? <b className="text-[15px]">{p.place}</b> : p.found ? <span className="help" title="Стоит не у большинства аккаунтов">нет<br />лучшее {p.best}</span> : <span className="help">нет</span>}</td>
                      <td className="py-1.5 pr-3 whitespace-nowrap">
                        {Object.entries(p.places).map(([o, v]) => <span key={o} className="mr-2">{obsLabel(o)}: {v != null ? <b>{v}</b> : <span className="help">—</span>}</span>)}
                        <div className="help">стоит у {p.found} из {p.checked}{p.found ? ` · в топ-10 у ${p.inTop10}` : ""}</div>
                      </td>
                      <td className="py-1.5 pr-3">{move(p)}</td>
                      <td className="py-1.5 pr-3 max-w-[300px]">
                        {p.link ? <a href={p.link} target="_blank" rel="noreferrer" className="block truncate text-brand hover:underline">{p.link.replace(/^https?:\/\/(www\.)?/, "")}</a> : "—"}
                        {p.link && (p.ownArticle ? <Badge tone="ok">статья под этот ключ</Badge> : p.written ? <Badge tone="warn">другая страница сайта</Badge> : <Badge tone="neutral">под ключ не писали</Badge>)}
                      </td>
                      <td className="py-1.5 pr-3 whitespace-nowrap">{p.pinCreated ? p.pinCreated.toLocaleDateString("ru-RU", { day: "2-digit", month: "2-digit", year: "2-digit" }) : "—"}{p.pinId && <div><a href={`https://www.pinterest.com/pin/${p.pinId}/`} target="_blank" rel="noreferrer" className="help hover:underline">пин</a></div>}</td>
                      <td className="py-1.5 whitespace-nowrap">{p.shots.length ? p.shots.map((sh) => <a key={sh.observer} href={`/files/${sh.path}`} target="_blank" rel="noreferrer" className="mr-2 text-brand hover:underline">{obsLabel(sh.observer)}</a>) : <span className="help">—</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="help mt-2">
            Строка — ключ и наш сайт. «Место» — место у большинства аккаунтов (при трёх — сайт должен стоять хотя бы у двух). «По аккаунтам» — место у каждого наблюдателя, «—» — сайта у него нет.
            Скрин — страница поиска этого аккаунта с обведённым нашим пином. Смотрим первые ~20–25 пинов выдачи. Показано до 1000 строк.
          </p>
        </div>
      </>
    );
  }

  const sites = data.sites.filter((s) => (!team || s.team === team) && (s.writtenChecked > 0 || s.any10 > 0 || s.top20 > 0));
  const sum = (f: (s: (typeof sites)[number]) => number) => sites.reduce((a, s) => a + f(s), 0);
  return (
    <>
      {header}
      {roundBar}
      <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {stat("Ключей с нами в топ-10", fmt(data.keysTop10), `${pct(data.keysTop10, data.keysChecked)} проверенных · хоть у одного аккаунта где-то в выдаче: ${fmt(data.keysWithUs)}`)}
        {stat("Мест в топ-1", fmt(sum((s) => s.top1)))}
        {stat("Мест в топ-3", fmt(sum((s) => s.top3)))}
        {stat("Мест в топ-10", fmt(sum((s) => s.top10)), `по своим ключам: ${fmt(sum((s) => s.own10))}`)}
        {stat("Мест в топ-20", fmt(sum((s) => s.top20)), `хоть у одного в топ-10: ${fmt(sum((s) => s.any10))}`)}
        {stat("Вошли / выпали", data.prevRound ? `${fmt(sum((s) => s.entered))} / ${fmt(sum((s) => s.dropped))}` : "—", data.prevRound ? `к ночи ${roundLabel(data.prevRound)} · ↑ ${fmt(sum((s) => s.up))} ↓ ${fmt(sum((s) => s.down))}` : "появится со второго съёма")}
      </div>
      <Alert tone="neutral">
        Что в выдаче в целом за этот съём: рекламы {pct(data.serp.ads, data.serp.pins)} пинов; среди остальных без ссылки на сайт — {pct(data.serp.noLink, organic)}, idea-пинов — {pct(data.serp.story, organic)}, видео — {pct(data.serp.video, organic)} (всего {fmt(data.serp.checks)} проверок).
      </Alert>
      <div className="card mt-4 p-4">
        <div className="mb-3 flex flex-wrap items-center gap-1.5">
          <Link href={qs({ team: "" })} scroll={false} className={`tab ${!team ? "active" : ""}`}>Все команды</Link>
          {teams.map((t) => <Link key={t} href={qs({ team: t })} scroll={false} className={`tab ${team === t ? "active" : ""}`}>{t}</Link>)}
        </div>
        {!sites.length ? <Empty title="Пока пусто" hint="По проверенным ключам наших сайтов нет." /> : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[980px] text-[13px]">
              <thead>
                <tr className="border-b border-line text-left text-[12px] font-semibold text-muted">
                  <th className="py-2 pr-3">Сайт</th><th className="py-2 pr-3">Команда</th><th className="py-2 pr-3 text-right">Написано ключей</th><th className="py-2 pr-3 text-right">Проверено в съём</th>
                  <th className="py-2 pr-3 text-right">Топ-1</th><th className="py-2 pr-3 text-right">Топ-3</th><th className="py-2 pr-3 text-right">Топ-10</th><th className="py-2 pr-3 text-right">Топ-20</th>
                  <th className="py-2 pr-3 text-right" title="В топ-10 у большинства по ключам, под которые сайт писал статью">Топ-10 по своим</th>
                  <th className="py-2 pr-3 text-right" title="В топ-10 хотя бы у одного аккаунта">Хоть у одного</th>
                  <th className="py-2 pr-3 text-right">↑</th><th className="py-2 pr-3 text-right">↓</th><th className="py-2 pr-3 text-right">Вошли</th><th className="py-2 text-right">Выпали</th>
                </tr>
              </thead>
              <tbody>
                {sites.map((s) => (
                  <tr key={s.domain} className="border-b border-line/70">
                    <td className="py-1.5 pr-3"><Link href={qs({ site: s.domain, view: "keys" })} className="font-semibold text-brand hover:underline">{s.domain}</Link></td>
                    <td className="py-1.5 pr-3">{s.team || "—"}</td>
                    <td className="py-1.5 pr-3 text-right">{fmt(s.written)}</td>
                    <td className="py-1.5 pr-3 text-right">{fmt(s.writtenChecked)}</td>
                    <td className="py-1.5 pr-3 text-right font-semibold">{fmt(s.top1)}</td>
                    <td className="py-1.5 pr-3 text-right font-semibold">{fmt(s.top3)}</td>
                    <td className="py-1.5 pr-3 text-right font-semibold">{fmt(s.top10)}{s.writtenChecked ? <span className="help"> · {pct(s.top10, s.writtenChecked)}</span> : null}</td>
                    <td className="py-1.5 pr-3 text-right font-semibold">{fmt(s.top20)}</td>
                    <td className="py-1.5 pr-3 text-right">{fmt(s.own10)}</td>
                    <td className="py-1.5 pr-3 text-right">{fmt(s.any10)}</td>
                    <td className="py-1.5 pr-3 text-right">{fmt(s.up)}</td><td className="py-1.5 pr-3 text-right">{fmt(s.down)}</td>
                    <td className="py-1.5 pr-3 text-right">{fmt(s.entered)}</td><td className="py-1.5 text-right">{fmt(s.dropped)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="help mt-2">
          Клик по сайту — его ключи: место, страница, скрин. Топ-1/3/10/20 — место у большинства аккаунтов. «Хоть у одного» — сайт в топ-10 хотя бы у одного аккаунта (менее надёжно).
          Изменения считаются к предыдущему съёму по ключам, проверенным оба раза.
        </p>
      </div>
    </>
  );
}
