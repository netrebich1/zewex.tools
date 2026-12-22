import Link from "next/link";
import { fmtInt } from "@/lib/analytics/format";
import { fmtDate } from "@/lib/gsc/format";
import { TR_STATUS_LABELS } from "@/lib/gsc/types";

export const TR_TONE: Record<string, string> = {
  ok: "bg-ok-soft text-ok",
  partial: "bg-warn-soft text-warn",
  none: "bg-danger-soft text-danger",
  empty: "bg-ink/6 text-ink-2",
  error: "bg-danger-soft text-danger",
};

export function TrBadge({ status }: { status: string | null }) {
  if (!status) return <span className="rounded-md bg-ink/6 px-1.5 py-px text-[11.5px] font-semibold text-muted">Не проверена</span>;
  return <span className={`rounded-md px-1.5 py-px text-[11.5px] font-semibold whitespace-nowrap ${TR_TONE[status] ?? ""}`}>{TR_STATUS_LABELS[status] ?? status}</span>;
}

type Row = { id: string; siteId: string; url: string; lastmod: Date | null; trStatus: string | null; trBlocks: number | null; trBad: number | null; trSample: string | null; trError: string | null; trCheckedAt: Date | null };

/** Страницы перевода: адрес, итог, сколько абзацев не переведено, пример непереведённого текста. */
export function TranslationTable({ rows, sites }: { rows: Row[]; sites?: Map<string, { id: string; name: string }> }) {
  return (
    <div className="table-wrap">
      <table className="table">
        <thead>
          <tr>
            <th>Страница</th>
            {sites && <th>Сайт</th>}
            <th>Перевод</th>
            <th className="text-right">Не переведено</th>
            <th>Что не переведено</th>
            <th className="text-right col-sm">Публикация</th>
            <th className="text-right col-md">Проверено</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((u) => {
            const s = sites?.get(u.siteId);
            return (
              <tr key={u.id}>
                <td className="max-w-[360px]"><a href={u.url} target="_blank" rel="noreferrer" className="break-all text-[13px] hover:underline">{u.url.replace(/^https?:\/\/[^/]+/, "") || "/"}</a></td>
                {sites && <td className="text-[13px] whitespace-nowrap">{s ? <Link href={`/analytics/search/sites/${s.id}/translation`} className="hover:underline">{s.name}</Link> : "—"}</td>}
                <td><TrBadge status={u.trStatus} /></td>
                <td className="text-right text-[13px] tabular-nums whitespace-nowrap">{u.trBlocks ? <>{fmtInt(u.trBad ?? 0)} <span className="text-muted">из {fmtInt(u.trBlocks)}</span></> : "—"}</td>
                <td className="max-w-[420px] text-[12.5px] leading-snug text-ink-2">{u.trError ?? u.trSample ?? (u.trStatus === "empty" ? "Не нашёл текста статьи на странице" : "")}</td>
                <td className="text-right text-[13px] whitespace-nowrap col-sm">{fmtDate(u.lastmod)}</td>
                <td className="text-right text-[13px] whitespace-nowrap col-md">{fmtDate(u.trCheckedAt, true)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
