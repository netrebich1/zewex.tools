import Link from "next/link";
import { requireAnalytics } from "@/lib/analytics/access";
import { fmtInt } from "@/lib/analytics/format";
import { prisma } from "@/lib/db";
import { one, scContext } from "@/lib/gsc/page";
import { fmtDate } from "@/lib/gsc/format";
import { listTranslationUrls, TR_FILTERS, TR_ZERO, translationCounts, trProblems, type TrFilter } from "@/lib/gsc/translation";
import { requestTranslationAllAction } from "@/actions/gsc";
import { AnalyticsNav } from "@/components/analytics/AnalyticsNav";
import { TagChips } from "@/components/gsc/TagChips";
import { TranslationTable } from "@/components/gsc/TranslationTable";
import { SubmitButton } from "@/components/ui/SubmitButton";
import { Card, Empty, PageHeader, type SearchParams } from "@/components/ui";

export const dynamic = "force-dynamic";
const PAGE = 100;

/** Перевод по всем сайтам: сколько страниц перевода, сколько переведено не полностью, и сами эти страницы. */
export default async function SearchTranslation({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const me = await requireAnalytics();
  const params = await searchParams;
  const ctx = await scContext(me, params);
  const siteId = one(params, "site");
  const ids = siteId ? ctx.ids.filter((x) => x === siteId) : ctx.ids;
  const raw = one(params, "status") as TrFilter | undefined;
  const status: TrFilter = raw && TR_FILTERS.includes(raw) ? raw : "problems";
  const q = one(params, "q")?.trim() || undefined;
  const pg = Math.max(1, Number(one(params, "pg")) || 1);
  const [counts, list, state] = await Promise.all([
    translationCounts(ctx.ids),
    listTranslationUrls(ids, status, q, PAGE, (pg - 1) * PAGE),
    ctx.ids.length ? prisma.scSite.findMany({ where: { id: { in: ctx.ids } }, select: { id: true, enabled: true, trRequestedAt: true, trLockedAt: true, trCheckedAt: true, trNote: true } }) : [],
  ]);
  const st = new Map(state.map((s) => [s.id, s]));
  const byId = new Map(ctx.sites.map((s) => [s.id, s]));
  const href = (patch: Record<string, string | undefined>) => {
    const cur: Record<string, string | undefined> = { tag: ctx.tag, site: siteId, status: status === "problems" ? undefined : status, q, ...patch };
    const s = new URLSearchParams(Object.entries(cur).filter(([, v]) => v) as [string, string][]).toString();
    return `/analytics/search/translation${s ? `?${s}` : ""}`;
  };
  const sum = { ...TR_ZERO };
  for (const id of ids) {
    const c = counts.get(id);
    if (c) for (const k of Object.keys(sum) as Array<keyof typeof sum>) sum[k] += c[k];
  }
  const siteRows = ctx.list
    .map((s) => ({ s, c: counts.get(s.id) ?? TR_ZERO, x: st.get(s.id) }))
    .filter((r) => r.x?.enabled)
    .sort((a, b) => trProblems(b.c) - trProblems(a.c) || b.c.total - a.c.total);
  const pages = Math.ceil(list.total / PAGE);
  const tab = (on: boolean) => `inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[13px] font-medium transition ${on ? "border-ink bg-ink text-bg" : "border-line text-ink-2 hover:border-ink/40"}`;
  const FILTERS: Array<{ key: TrFilter; label: string; n: number }> = [
    { key: "problems", label: "Все проблемы", n: trProblems(sum) },
    { key: "none", label: "Не переведены", n: sum.none },
    { key: "partial", label: "Частично", n: sum.partial },
    { key: "error", label: "Ошибки", n: sum.error },
    { key: "empty", label: "Нет текста", n: sum.empty },
    { key: "unchecked", label: "Не проверены", n: sum.unchecked },
  ];
  const cell = (n: number, cls: string) => <td className={`text-right tabular-nums ${n ? cls : "text-muted"}`}>{fmtInt(n)}</td>;

  return (
    <>
      <PageHeader
        title="Перевод страниц"
        subtitle="Проверка, что языковые версии статей (/ru/… и другие) переведены полностью. Новые страницы проверяются сами каждые 3 часа."
        actions={
          <>
            <a href={`/api/analytics/gsc/export?${new URLSearchParams(Object.entries({ kind: "translation", tag: ctx.tag ?? "", site: siteId ?? "", status, q: q ?? "" }).filter(([, v]) => v)).toString()}`} className="btn-ghost btn-sm">Скачать CSV</a>
            <form action={requestTranslationAllAction}><SubmitButton className="btn-ghost btn-sm" pendingText="Ставим…">Перепроверить все сайты</SubmitButton></form>
          </>
        }
      />
      <AnalyticsNav />
      <TagChips tags={ctx.tags} active={ctx.tag} total={ctx.sites.length} href={(tag) => href({ tag, site: undefined, pg: undefined })} />

      <Card className="mb-4" title="По сайтам" description="Нажмите на сайт — его страницы ниже. Строки с проблемами — сверху.">
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr><th>Сайт</th><th className="text-right">Страниц перевода</th><th className="text-right">Переведены</th><th className="text-right">Частично</th><th className="text-right">Не переведены</th><th className="text-right">Ошибки</th><th className="text-right col-sm">Не проверены</th><th className="col-md">Проверка</th></tr>
            </thead>
            <tbody>
              {siteRows.map(({ s, c, x }) => {
                const running = !!x?.trLockedAt || !!x?.trRequestedAt;
                return (
                  <tr key={s.id} className={siteId === s.id ? "bg-ink/4" : ""}>
                    <td className="whitespace-nowrap"><Link href={href({ site: siteId === s.id ? undefined : s.id, pg: undefined })} className="font-semibold hover:underline">{s.name}</Link> <Link href={`/analytics/search/sites/${s.id}/translation`} className="help hover:underline">открыть</Link></td>
                    <td className="text-right tabular-nums">{c.total ? fmtInt(c.total) : <span className="text-muted">нет</span>}</td>
                    {cell(c.ok, "text-ok")}
                    {cell(c.partial, "text-warn font-semibold")}
                    {cell(c.none, "text-danger font-semibold")}
                    {cell(c.error + c.empty, "text-danger")}
                    <td className="text-right tabular-nums col-sm text-muted">{fmtInt(c.unchecked)}</td>
                    <td className="col-md text-[12.5px] text-ink-2 whitespace-nowrap">{running ? <span className="text-info">⏳ идёт</span> : x?.trCheckedAt ? fmtDate(x.trCheckedAt, true) : "ещё не было"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>

      {!sum.total ? (
        <Empty title="Страниц перевода пока нет" hint="Первая проверка идёт сама в течение нескольких минут после включения: сервер читает карту сайта и открывает страницы с языком в адресе (/ru/…)." />
      ) : (
        <Card>
          <div className="mb-3 flex flex-wrap items-center gap-1.5">
            {siteId && <Link href={href({ site: undefined, pg: undefined })} className="inline-flex rounded-full border border-ink bg-ink px-3 py-1 text-[13px] font-medium text-bg">{byId.get(siteId)?.name ?? "сайт"} ×</Link>}
            {FILTERS.map((s) => <Link key={s.key} href={href({ status: s.key === "problems" ? undefined : s.key, pg: undefined })} className={tab(status === s.key)}>{s.label} <span className="opacity-60 tabular-nums">{fmtInt(s.n)}</span></Link>)}
          </div>
          <form action="/analytics/search/translation" className="mb-3 flex flex-wrap items-center gap-2">
            {ctx.tag && <input type="hidden" name="tag" value={ctx.tag} />}
            {siteId && <input type="hidden" name="site" value={siteId} />}
            {status !== "problems" && <input type="hidden" name="status" value={status} />}
            <input name="q" defaultValue={q} className="input !w-64 !py-1.5 sm:!text-[13px]" placeholder="Часть адреса" />
            <button className="btn-primary btn-sm">Найти</button>
            <span className="help ml-auto">Найдено: {fmtInt(list.total)}</span>
          </form>
          {list.rows.length ? <TranslationTable rows={list.rows} sites={byId} /> : <p className="help py-6 text-center">{status === "problems" ? "Проблем с переводом не найдено" : "Ничего не найдено"}</p>}
          {pages > 1 && (
            <div className="mt-3 flex items-center justify-center gap-2 text-[13px]">
              {pg > 1 && <Link href={href({ pg: String(pg - 1) })} className="btn-ghost btn-sm">← Назад</Link>}
              <span className="help">стр. {pg} из {pages}</span>
              {pg < pages && <Link href={href({ pg: String(pg + 1) })} className="btn-ghost btn-sm">Дальше →</Link>}
            </div>
          )}
        </Card>
      )}
    </>
  );
}
