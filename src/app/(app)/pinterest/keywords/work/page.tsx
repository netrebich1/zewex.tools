import Link from "next/link";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { requireKeywords } from "@/lib/keywords/access";
import { ourPinsFor } from "@/lib/keywords/positions";
import { AUDIENCES, NICHES, POOLS, VOL_CLASSES, WORK_KINDS, audienceLabel, nicheLabel, poolLabel, volClassLabel, workKindLabel } from "@/lib/keywords/types";
import { Badge, Empty, PageHeader, type SearchParams } from "@/components/ui";
import { KeywordsNav } from "@/components/keywords/KeywordsNav";

export const dynamic = "force-dynamic";

const PER = 50;
const fmt = (n: number | null | undefined) => (n == null ? "—" : n.toLocaleString("ru-RU"));
const day = (d: Date | null) => (d ? d.toLocaleDateString("ru-RU", { day: "2-digit", month: "2-digit", year: "2-digit" }) : "—");
const SORTS = [
  { key: "sites", label: "Сайтов" },
  { key: "articles", label: "Статей" },
  { key: "demand", label: "Спрос" },
  { key: "last", label: "Свежие" },
  { key: "pos", label: "Наше место" },
] as const;
const TOPS = [
  { key: "in", label: "Мы в топ-10" },
  { key: "out", label: "Нас нет в топ-10" },
  { key: "nosnap", label: "Выдача не снята" },
] as const;

/** «В работе»: ключи, по которым у нас есть опубликованные статьи — на каких сайтах, чем писали и стоим ли в топ-10. */
export default async function KeywordsWorkPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  await requireKeywords();
  const raw = await searchParams;
  const p = Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, Array.isArray(v) ? v[0] : v])) as Record<string, string | undefined>;
  const and: Prisma.KwKeywordWhereInput[] = [{ workArticles: { gt: 0 } }];
  if (p.q?.trim()) and.push({ phrase: { contains: p.q.trim() } });
  if (p.niche) and.push({ niche: p.niche });
  if (p.aud) and.push({ audience: p.aud });
  if (p.pool) and.push({ pool: { contains: p.pool } });
  if (p.vc) and.push({ volClass: p.vc === "none" ? "" : p.vc });
  if (p.kind) and.push({ workKinds: { contains: p.kind } });
  if (p.team) and.push({ workTeams: { contains: p.team } });
  if (p.multi === "1") and.push({ workSites: { gte: 2 } });
  if (p.top === "in") and.push({ ourTop10: { gt: 0 } });
  if (p.top === "out") and.push({ ourTop10: 0 });
  if (p.top === "nosnap") and.push({ serpAt: null });
  const where: Prisma.KwKeywordWhereInput = { AND: and };
  const base: Prisma.KwKeywordWhereInput = { workArticles: { gt: 0 } };
  const sort = p.sort ?? "sites";
  const orderBy: Prisma.KwKeywordOrderByWithRelationInput[] =
    sort === "articles" ? [{ workArticles: "desc" }, { phrase: "asc" }]
    : sort === "demand" ? [{ demand: { sort: "desc", nulls: "last" } }, { phrase: "asc" }]
    : sort === "last" ? [{ workLastAt: { sort: "desc", nulls: "last" } }, { phrase: "asc" }]
    : sort === "pos" ? [{ ourBestPos: { sort: "asc", nulls: "last" } }, { workSites: "desc" }]
    : [{ workSites: "desc" }, { workArticles: "desc" }, { phrase: "asc" }];
  const pg = Math.max(1, Number(p.pg) || 1);

  const [total, all, sum, multi, inTop, outTop, noSnap, byKind, sites, teams, rows] = await Promise.all([
    prisma.kwKeyword.count({ where }),
    prisma.kwKeyword.count({ where: base }),
    prisma.kwKeyword.aggregate({ where: base, _sum: { workArticles: true } }),
    prisma.kwKeyword.count({ where: { workSites: { gte: 2 } } }),
    prisma.kwKeyword.count({ where: { AND: [base, { ourTop10: { gt: 0 } }] } }),
    prisma.kwKeyword.count({ where: { AND: [base, { ourTop10: 0 }] } }),
    prisma.kwKeyword.count({ where: { AND: [base, { serpAt: null }] } }),
    prisma.kwUse.groupBy({ by: ["kind"], _count: { _all: true } }),
    prisma.kwUse.groupBy({ by: ["domain"] }),
    prisma.team.findMany({ select: { name: true }, orderBy: { name: "asc" } }),
    prisma.kwKeyword.findMany({
      where, orderBy, take: PER, skip: (pg - 1) * PER,
      select: {
        id: true, phrase: true, niche: true, audience: true, pool: true, volClass: true, demand: true, volume: true, peakVolume: true, peakMonth: true,
        workArticles: true, workSites: true, workKinds: true, workTeams: true, workFirstAt: true, workLastAt: true, ourTop10: true, ourBestPos: true, serpAt: true,
        cluster: { select: { name: true } },
        uses: { orderBy: { publishedAt: "desc" }, take: 60, select: { id: true, team: true, domain: true, url: true, title: true, topic: true, kind: true, publishedAt: true } },
      },
    }),
  ]);
  const ourPins = await ourPinsFor(rows.filter((r) => r.ourTop10).map((r) => r.id));
  const sameUrl = (x: string | null, y: string) => !!x && x.replace(/^https?:\/\/(www\.)?/, "").replace(/\/+$/, "") === y.replace(/^https?:\/\/(www\.)?/, "").replace(/\/+$/, "");
  if (!all) {
    return (
      <>
        <PageHeader title="В работе" subtitle="Ключи, по которым у нас есть опубликованные статьи." />
        <KeywordsNav />
        <Empty title="Данных пока нет" hint="Список собирается раз в сутки из опубликованных статей портала." />
      </>
    );
  }
  const kinds = Object.fromEntries(byKind.map((k) => [k.kind, k._count._all]));
  const href = (patch: Record<string, string | null>) => {
    const q = new URLSearchParams(Object.entries(p).filter(([k, v]) => v && k !== "pg") as Array<[string, string]>);
    for (const [k, v] of Object.entries(patch)) v == null ? q.delete(k) : q.set(k, v);
    const s = q.toString();
    return s ? `?${s}` : "?";
  };
  const chip = (k: string, v: string, label: string, title?: string) => {
    const on = p[k] === v;
    return (
      <Link key={`${k}:${v}`} href={href({ [k]: on ? null : v })} scroll={false} title={title}
        className={`rounded-full border px-2.5 py-1 text-[12.5px] font-semibold transition ${on ? "border-ink bg-ink text-bg" : "border-line text-ink-2 hover:border-line-2 hover:text-ink"}`}>{label}</Link>
    );
  };
  const sep = <span className="mx-1 h-5 w-px bg-line" />;
  const pages = Math.max(1, Math.ceil(total / PER));
  const pct = (a: number, b: number) => (b ? ` (${Math.round((100 * a) / b)} %)` : "");
  const stat = (label: string, value: string, hint?: string) => (
    <div className="card p-3"><div className="text-[12px] font-semibold text-muted">{label}</div><div className="mt-0.5 text-[20px] font-bold text-ink">{value}</div>{hint && <div className="help mt-0.5">{hint}</div>}</div>
  );
  return (
    <>
      <PageHeader title="В работе" subtitle="Ключи, по которым у нас есть опубликованные статьи: на каких сайтах, какой темой обыграли, чем писали (подборка, мешап, блог) и стоит ли наш сайт в топ-10 последней снятой выдачи. Обновляется раз в сутки." />
      <KeywordsNav />
      <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {stat("Ключей в работе", fmt(all), `на 2+ сайтах: ${fmt(multi)}${pct(multi, all)}`)}
        {stat("Статей", fmt(sum._sum.workArticles), `сайтов: ${fmt(sites.length)}`)}
        {stat("Подборки / мешапы / блог", `${fmt(kinds.list ?? 0)} / ${fmt(kinds.mashup ?? 0)} / ${fmt(kinds.blog ?? 0)}`, "статей по форматам")}
        {stat("Мы в топ-10", fmt(inTop), `из ключей со снятой выдачей: ${fmt(inTop + outTop)}`)}
        {stat("Нас нет в топ-10", fmt(outTop), pct(outTop, inTop + outTop).replace(/[()]/g, "").trim() || undefined)}
        {stat("Выдача не снята", fmt(noSnap), `${pct(noSnap, all).replace(/[()]/g, "").trim()} ключей в работе`)}
      </div>
      <div className="card p-4">
        <form className="mb-3 flex flex-wrap items-center gap-2" action="">
          {Object.entries(p).filter(([k, v]) => v && k !== "q" && k !== "pg").map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
          <input name="q" defaultValue={p.q ?? ""} placeholder="Ключ содержит…" className="input w-full sm:w-64" />
          <button className="btn-brand btn-sm" type="submit">Найти</button>
          <span className="ml-auto text-[13px] text-muted">Найдено <b className="text-ink">{fmt(total)}</b></span>
        </form>
        <div className="mb-2 flex flex-wrap items-center gap-1.5">
          {NICHES.map((x) => chip("niche", x.key, x.label))}{sep}
          {AUDIENCES.map((x) => chip("aud", x.key, x.label))}
        </div>
        <div className="mb-2 flex flex-wrap items-center gap-1.5">
          {POOLS.map((x) => chip("pool", x.key, x.label, "Пул сбора"))}{sep}
          {VOL_CLASSES.map((x) => chip("vc", x.key, x.label, `${x.hint} в месяц`))}
          {chip("vc", "none", "Без частоты", "Ключ взят из статьи, частотность не измеряли")}
        </div>
        <div className="mb-3 flex flex-wrap items-center gap-1.5">
          {WORK_KINDS.map((x) => chip("kind", x.key, x.label))}{sep}
          {teams.map((t) => chip("team", t.name, t.name))}{sep}
          {chip("multi", "1", "На 2+ сайтах")}{sep}
          {TOPS.map((x) => chip("top", x.key, x.label))}
        </div>
        <div className="mb-3 flex flex-wrap items-center gap-1.5 text-[13px]">
          <span className="text-muted">Сортировка:</span>
          {SORTS.map((s) => (
            <Link key={s.key} href={href({ sort: s.key === "sites" ? null : s.key })} scroll={false} className={`tab ${sort === s.key ? "active" : ""}`}>{s.label}</Link>
          ))}
        </div>
        {!rows.length ? <Empty title="Ничего не найдено" hint="Снимите часть фильтров." /> : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[980px] text-[13px]">
              <thead>
                <tr className="border-b border-line text-left text-[12px] font-semibold text-muted">
                  <th className="py-2 pr-3">Ключ</th><th className="py-2 pr-3">Ниша</th><th className="py-2 pr-3">Спрос</th>
                  <th className="py-2 pr-3 text-right">Статей</th><th className="py-2 pr-3 text-right">Сайтов</th><th className="py-2 pr-3">Формат</th>
                  <th className="py-2 pr-3">Команды</th><th className="py-2 pr-3">Первая — последняя</th><th className="py-2">Мы в топ-10</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} className="border-b border-line align-top">
                    <td className="py-2 pr-3" colSpan={9}>
                      <details>
                        <summary className="grid cursor-pointer list-none grid-cols-[minmax(220px,2.2fr)_1fr_1fr_60px_60px_1.1fr_1fr_1.2fr_1fr] items-start gap-3">
                          <span>
                            <b className="text-ink">{r.phrase}</b>
                            {(r.cluster?.name || r.pool) && <span className="help block">{r.cluster?.name ?? poolLabel(r.pool)}</span>}
                          </span>
                          <span>{nicheLabel(r.niche)}<span className="help block">{audienceLabel(r.audience)}</span></span>
                          <span>
                            {r.volClass ? <Badge tone={r.volClass === "hf" ? "ok" : r.volClass === "mf" ? "warn" : "neutral"}>{volClassLabel(r.volClass)}</Badge> : <span className="help">нет частоты</span>}
                            {r.demand != null && <span className="help block">{fmt(r.demand)}{r.peakVolume && r.peakVolume > (r.volume ?? 0) ? " в пик" : ""}</span>}
                          </span>
                          <span className="text-right font-semibold">{fmt(r.workArticles)}</span>
                          <span className="text-right font-semibold">{fmt(r.workSites)}</span>
                          <span>{r.workKinds.split(",").filter(Boolean).map(workKindLabel).join(", ")}</span>
                          <span>{r.workTeams.split(",").filter(Boolean).join(", ") || "—"}</span>
                          <span>{day(r.workFirstAt)}{r.workLastAt && r.workFirstAt && r.workLastAt.getTime() !== r.workFirstAt.getTime() ? ` — ${day(r.workLastAt)}` : ""}</span>
                          <span>
                            {r.serpAt == null ? <span className="help">выдача не снята</span>
                              : r.ourTop10 ? <Badge tone="ok">да · место {r.ourBestPos}{r.ourTop10 > 1 ? ` · ${r.ourTop10} пина` : ""}</Badge>
                              : <Badge tone="danger">нет</Badge>}
                            {r.serpAt && <span className="help block">снято {day(r.serpAt)}</span>}
                          </span>
                        </summary>
                        <div className="mt-2 rounded-lg bg-ink/4 p-2">
                          {(ourPins.get(r.id) ?? []).length > 0 && (
                            <div className="mb-2 rounded-md border border-line bg-surface p-2 text-[12.5px]">
                              <b>Кто из наших стоит в топ-10</b> <span className="help">(место среди первых 10 пинов выдачи без рекламы, снимок {day(r.serpAt)})</span>
                              {(ourPins.get(r.id) ?? []).map((o, i) => {
                                const own = r.uses.some((u) => sameUrl(o.link, u.url));
                                return (
                                  <div key={i} className="mt-1">
                                    место <b>{o.pos}</b> · {o.domain} · {o.link ? <a href={o.link} target="_blank" rel="noreferrer" className="text-brand hover:underline">{o.link.replace(/^https?:\/\/(www\.)?/, "")}</a> : "без ссылки"}
                                    {" "}{own ? <Badge tone="ok">статья под этот ключ</Badge> : <Badge tone="warn">другая страница сайта</Badge>}
                                  </div>
                                );
                              })}
                            </div>
                          )}
                          <table className="w-full text-[12.5px]">
                            <tbody>
                              {r.uses.map((u) => (
                                <tr key={u.id} className="border-b border-line/60 last:border-0">
                                  <td className="py-1 pr-3 whitespace-nowrap">{u.domain}</td>
                                  <td className="py-1 pr-3 whitespace-nowrap">{u.team || "—"}</td>
                                  <td className="py-1 pr-3 whitespace-nowrap">{workKindLabel(u.kind)}</td>
                                  <td className="py-1 pr-3"><a href={u.url} target="_blank" rel="noreferrer" className="text-brand hover:underline">{u.title || u.topic || u.url}</a>{u.topic && u.title && u.topic !== u.title && <span className="help block">тема запуска: {u.topic}</span>}</td>
                                  <td className="py-1 whitespace-nowrap text-right">{day(u.publishedAt)}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                          {r.workArticles > r.uses.length && <p className="help mt-1">Показаны последние {r.uses.length} из {fmt(r.workArticles)}.</p>}
                        </div>
                      </details>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 text-[13px]">
          <span className="help">Показано {fmt(Math.min(total, (pg - 1) * PER + 1))}–{fmt(Math.min(total, pg * PER))} из {fmt(total)}. Клик по строке — список статей.</span>
          <div className="flex items-center gap-2">
            {pg > 1 && <Link href={`${href({})}${href({}).includes("=") ? "&" : ""}pg=${pg - 1}`} scroll={false} className="btn-ghost btn-sm">← Назад</Link>}
            <span className="help">{pg} / {pages}</span>
            {pg < pages && <Link href={`${href({})}${href({}).includes("=") ? "&" : ""}pg=${pg + 1}`} scroll={false} className="btn-ghost btn-sm">Дальше →</Link>}
          </div>
        </div>
      </div>
    </>
  );
}
