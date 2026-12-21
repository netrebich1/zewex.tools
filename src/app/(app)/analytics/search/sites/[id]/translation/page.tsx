import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAnalytics } from "@/lib/analytics/access";
import { fmtInt } from "@/lib/analytics/format";
import { one } from "@/lib/gsc/page";
import { loadScSite } from "@/lib/gsc/site";
import { fmtDate } from "@/lib/gsc/format";
import { listTranslationUrls, TR_FILTERS, TR_ZERO, translationCounts, trProblems, type TrFilter } from "@/lib/gsc/translation";
import { requestTranslationAction } from "@/actions/gsc";
import { SiteHeader } from "@/components/gsc/SiteHeader";
import { TranslationTable } from "@/components/gsc/TranslationTable";
import { SubmitButton } from "@/components/ui/SubmitButton";
import { Alert, Card, Empty, type SearchParams } from "@/components/ui";

export const dynamic = "force-dynamic";
const PAGE = 100;

/** Перевод сайта: каждая страница с языком в адресе (/ru/…) — переведена ли полностью. */
export default async function SearchSiteTranslation({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<SearchParams> }) {
  const me = await requireAnalytics();
  const { id } = await params;
  const sp = await searchParams;
  const loaded = await loadScSite(me, id);
  if (!loaded) notFound();
  const { site, allTags } = loaded;
  const raw = one(sp, "status") as TrFilter | undefined;
  const status: TrFilter = raw && TR_FILTERS.includes(raw) ? raw : "problems";
  const q = one(sp, "q")?.trim() || undefined;
  const pg = Math.max(1, Number(one(sp, "pg")) || 1);
  const [counts, list] = await Promise.all([translationCounts([site.id]), listTranslationUrls([site.id], status, q, PAGE, (pg - 1) * PAGE)]);
  const c = counts.get(site.id) ?? TR_ZERO;
  const base = `/analytics/search/sites/${site.id}/translation`;
  const href = (patch: Record<string, string | undefined>) => {
    const cur: Record<string, string | undefined> = { status: status === "problems" ? undefined : status, q, ...patch };
    const s = new URLSearchParams(Object.entries(cur).filter(([, v]) => v) as [string, string][]).toString();
    return s ? `${base}?${s}` : base;
  };
  const running = !!site.trLockedAt || !!site.trRequestedAt;
  const pages = Math.ceil(list.total / PAGE);
  const tab = (on: boolean) => `inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[13px] font-medium transition ${on ? "border-ink bg-ink text-bg" : "border-line text-ink-2 hover:border-ink/40"}`;
  const FILTERS: Array<{ key: TrFilter; label: string; n: number }> = [
    { key: "problems", label: "Все проблемы", n: trProblems(c) },
    { key: "none", label: "Не переведены", n: c.none },
    { key: "partial", label: "Частично", n: c.partial },
    { key: "error", label: "Ошибки", n: c.error },
    { key: "empty", label: "Нет текста", n: c.empty },
    { key: "ok", label: "Переведены", n: c.ok },
    { key: "unchecked", label: "Не проверены", n: c.unchecked },
    { key: "all", label: "Все", n: c.total },
  ];

  return (
    <>
      <SiteHeader
        site={site}
        tab="translation"
        allTags={allTags}
        actions={
          <>
            <form action={requestTranslationAction}><input type="hidden" name="id" value={site.id} /><SubmitButton className="btn-primary btn-sm" pendingText="Ставим…">{running ? "Проверка идёт…" : "Проверить новые"}</SubmitButton></form>
            <form action={requestTranslationAction}><input type="hidden" name="id" value={site.id} /><input type="hidden" name="all" value="1" /><SubmitButton className="btn-ghost btn-sm" pendingText="Ставим…">Перепроверить все страницы</SubmitButton></form>
            <a href={`/api/analytics/gsc/export?${new URLSearchParams(Object.entries({ kind: "translation", site: site.id, status, q: q ?? "" }).filter(([, v]) => v)).toString()}`} className="btn-ghost btn-sm">CSV</a>
          </>
        }
      />
      <div className="mb-4 grid gap-2">
        {site.trNote && <Alert tone={/Ошибка/.test(site.trNote) ? "warn" : "neutral"}>{running ? "⏳ " : ""}{site.trNote}{site.trCheckedAt && !running ? ` · последняя проверка ${fmtDate(site.trCheckedAt, true)}` : ""}</Alert>}
        <Alert tone="neutral">Сервер открывает каждую страницу с языком в адресе (например /ru/…) и читает текст статьи по абзацам. Абзац на другом языке (украинский на русской странице) — не переведён. Новые страницы из карты сайта проверяются сами каждые 3 часа, непереведённые — перепроверяются каждые 6 часов, переведённые — раз в 2 недели.</Alert>
      </div>

      <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          { label: "Страниц перевода", v: c.total },
          { label: "Переведены полностью", v: c.ok, cls: "text-ok" },
          { label: "Частично", v: c.partial, cls: c.partial ? "text-warn" : "" },
          { label: "Не переведены и ошибки", v: c.none + c.error + c.empty, cls: c.none + c.error + c.empty ? "text-danger" : "" },
        ].map((k) => (
          <div key={k.label} className="kpi"><span className="text-[12.5px] font-semibold uppercase tracking-wider text-muted">{k.label}</span><span className={`kpi-value tabular-nums !text-[26px] ${k.cls ?? ""}`}>{fmtInt(k.v)}</span></div>
        ))}
      </div>

      {!c.total ? (
        <Empty title="Страниц перевода пока нет" hint="Проверка смотрит адреса из карты сайта, у которых в начале пути стоит язык (/ru/, /en/ и т. п.). Если на сайте есть перевод, нажмите «Проверить новые» — сервер прочитает карту и проверит страницы." />
      ) : (
        <Card>
          <div className="mb-3 flex flex-wrap items-center gap-1.5">
            {FILTERS.map((s) => <Link key={s.key} href={href({ status: s.key === "problems" ? undefined : s.key, pg: undefined })} className={tab(status === s.key)}>{s.label} <span className="opacity-60 tabular-nums">{fmtInt(s.n)}</span></Link>)}
          </div>
          <form action={base} className="mb-3 flex flex-wrap items-center gap-2">
            {status !== "problems" && <input type="hidden" name="status" value={status} />}
            <input name="q" defaultValue={q} className="input !w-64 !py-1.5 sm:!text-[13px]" placeholder="Часть адреса" />
            <button className="btn-primary btn-sm">Найти</button>
            <span className="help ml-auto">Найдено: {fmtInt(list.total)}</span>
          </form>
          {list.rows.length ? <TranslationTable rows={list.rows} /> : <p className="help py-6 text-center">{status === "problems" ? "Проблем с переводом нет" : "Ничего не найдено"}</p>}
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
