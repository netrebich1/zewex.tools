import Link from "next/link";
import { Badge } from "@/components/ui";
import { usd4 } from "@/lib/fashion/costs";
import { runPath } from "@/lib/fashion/query";
import { RUN_STATUS_LABEL, RUN_TONE } from "@/lib/fashion/runs";
import { VERTICAL_LABEL, isVertical } from "@/lib/fashion/vertical";
import { fmtDate } from "@/lib/utils";

export type RunRow = { id: string; siteName: string; vertical: string; name: string; status: string; pauseReason: string | null; total: number; done: number; failed: number; uploaded: number; published: number; costUsd: number; estimateUsd: number; costCapUsd: number; createdAt: Date };

export function RunStatus({ status }: { status: string }) {
  return <Badge tone={RUN_TONE[status] ?? "neutral"}>{RUN_STATUS_LABEL[status] ?? status}</Badge>;
}

/** Список прогонов: сайт, тематика, статус, счётчики статей, расход против оценки. */
export function RunsTable({ rows, showSite = false }: { rows: RunRow[]; showSite?: boolean }) {
  return (
    <div className="table-wrap">
      <table className="table">
        <thead>
          <tr>
            <th>Прогон</th>
            <th>Статус</th>
            <th>Статей</th>
            <th className="col-sm">На сайте</th>
            <th>Расход</th>
            <th className="col-md">Средняя цена статьи</th>
            <th className="col-md">Запущен</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}>
              <td>
                <Link href={runPath(r.id)} className="font-medium hover:underline">{showSite ? r.siteName : r.name.replace(`${r.siteName} · `, "")}</Link>
                <div className="help">{isVertical(r.vertical) ? VERTICAL_LABEL[r.vertical] : r.vertical}{showSite ? ` · ${r.name.replace(`${r.siteName} · `, "")}` : ""}</div>
                {r.status === "paused" && r.pauseReason && <div className="help !text-danger line-clamp-2">{r.pauseReason}</div>}
              </td>
              <td><RunStatus status={r.status} /></td>
              <td className="tabular-nums">{r.done} из {r.total}{r.failed > 0 && <span className="text-danger"> · ошибок {r.failed}</span>}</td>
              <td className="col-sm tabular-nums">{r.uploaded} <span className="text-muted">(опубл. {r.published})</span></td>
              <td className="tabular-nums">{usd4(r.costUsd)}<div className="help">оценка ${r.estimateUsd.toFixed(2)} · потолок ${r.costCapUsd.toFixed(2)}</div></td>
              <td className="col-md tabular-nums">{r.done > 0 ? usd4(r.costUsd / r.done) : "—"}</td>
              <td className="col-md whitespace-nowrap">{fmtDate(r.createdAt)}</td>
              <td><Link href={runPath(r.id)} className="btn-ghost btn-sm">Открыть</Link></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
