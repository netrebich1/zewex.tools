import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { requireAnalytics } from "@/lib/analytics/access";
import { fmtInt } from "@/lib/analytics/format";
import { loadScSite } from "@/lib/gsc/site";
import { fmtDate } from "@/lib/gsc/format";
import { VERDICT_LABELS } from "@/lib/gsc/types";
import { SiteHeader } from "@/components/gsc/SiteHeader";
import { RecrawlForm } from "@/components/gsc/Forms";
import { Alert, Card } from "@/components/ui";
import { ShowMoreRows } from "@/components/ui/ShowMore";

export const dynamic = "force-dynamic";

/** Переобход: отправка адресов в Indexing API и результат через 48 часов («помогло» = попал в индекс). */
export default async function SearchSiteRecrawl({ params }: { params: Promise<{ id: string }> }) {
  const me = await requireAnalytics();
  const { id } = await params;
  const loaded = await loadScSite(me, id);
  if (!loaded) notFound();
  const { site, allTags } = loaded;
  const [rows, notIndexed, keys] = await Promise.all([
    prisma.scRecrawl.findMany({ where: { siteId: site.id }, orderBy: { createdAt: "desc" }, take: 2000, include: { key: { select: { email: true } } } }),
    prisma.scUrl.count({ where: { siteId: site.id, verdict: { in: ["NEUTRAL", "PARTIAL", "FAIL"] } } }),
    prisma.scIndexKey.findMany({ where: { enabled: true }, select: { dailyQuota: true, usedToday: true, quotaDay: true } }),
  ]);
  const sum = {
    queued: rows.filter((r) => r.status === "queued").length,
    sent: rows.filter((r) => r.status === "ok").length,
    waiting: rows.filter((r) => r.status === "ok" && !r.checkedAt).length,
    helped: rows.filter((r) => r.verdictAfter === "PASS").length,
    notHelped: rows.filter((r) => r.checkedAt && r.verdictAfter && r.verdictAfter !== "PASS").length,
    errors: rows.filter((r) => r.status === "error").length,
  };
  const quota = keys.reduce((a, k) => a + k.dailyQuota, 0);

  return (
    <>
      <SiteHeader site={site} tab="recrawl" allTags={allTags} />
      {!keys.length && <div className="mb-4"><Alert tone="warn">Нет ключей Indexing API — добавьте сервисный аккаунт в настройках Search Console (раздел «Indexing API»).</Alert></div>}
      <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
        {[
          { l: "Ждут отправки", v: sum.queued },
          { l: "Отправлено", v: sum.sent },
          { l: "Ждут замера", v: sum.waiting, h: "через 48 ч" },
          { l: "Помогло", v: sum.helped, c: "text-ok", h: "попали в индекс" },
          { l: "Не помогло", v: sum.notHelped, c: sum.notHelped ? "text-warn" : "" },
          { l: "Ошибки", v: sum.errors, c: sum.errors ? "text-danger" : "" },
        ].map((k) => (
          <div key={k.l} className="kpi"><span className="text-[12.5px] font-semibold uppercase tracking-wider text-muted">{k.l}</span><span className={`kpi-value tabular-nums !text-[26px] ${k.c ?? ""}`}>{fmtInt(k.v)}</span>{k.h && <span className="help">{k.h}</span>}</div>
        ))}
      </div>
      <Card className="mb-4" title="Отправить на переобход" description={`Google Indexing API: ключей ${keys.length}, всего ${fmtInt(quota)} адресов в сутки (ключи по очереди). Google официально обещает эффект только для вакансий и трансляций — для статей результат замеряем сами через 48 часов.`}>
        <RecrawlForm siteId={site.id} notIndexed={notIndexed} />
      </Card>
      <Card title="История">
        {rows.length ? (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>URL</th><th>Отправка</th><th className="col-sm">Было</th><th>Стало</th><th className="text-right col-sm">Отправлен</th><th className="text-right col-md">Проверен</th></tr></thead>
              <tbody>
                <ShowMoreRows colSpan={6} initial={50} noun="адресов" rows={rows.map((r) => (
                  <tr key={r.id}>
                    <td className="max-w-[420px]"><a href={r.url} target="_blank" rel="noreferrer" className="break-all text-[13px] hover:underline">{r.url.replace(/^https?:\/\/[^/]+/, "") || "/"}</a></td>
                    <td className="text-[13px]">{r.status === "queued" ? <span className="text-muted">ждёт</span> : r.status === "ok" ? <span className="text-ok font-semibold">принят</span> : <span className="text-danger font-semibold" title={r.response ?? ""}>ошибка</span>}{r.status === "error" && r.response && <div className="help max-w-[260px] truncate" title={r.response}>{r.response}</div>}</td>
                    <td className="text-[13px] col-sm">{r.verdictBefore ? VERDICT_LABELS[r.verdictBefore] ?? r.verdictBefore : "—"}</td>
                    <td className="text-[13px]">{r.verdictAfter ? <span className={r.verdictAfter === "PASS" ? "text-ok font-semibold" : "text-warn"}>{VERDICT_LABELS[r.verdictAfter] ?? r.verdictAfter}</span> : r.checkAt ? <span className="help">замер {fmtDate(r.checkAt, true)}</span> : "—"}</td>
                    <td className="text-right text-[13px] col-sm whitespace-nowrap">{fmtDate(r.submittedAt, true)}</td>
                    <td className="text-right text-[13px] col-md whitespace-nowrap">{fmtDate(r.checkedAt, true)}</td>
                  </tr>
                ))} />
              </tbody>
            </table>
          </div>
        ) : <p className="help">Пока ничего не отправляли.</p>}
      </Card>
    </>
  );
}
