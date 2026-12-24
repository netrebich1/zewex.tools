import Link from "next/link";
import { Badge } from "@/components/ui";
import { STATUS_LABEL, STEPS, STEP_LABEL, type StepKey } from "@/lib/fashion/article";
import { articlePath } from "@/lib/fashion/query";
import { VERTICAL_LABEL, isVertical } from "@/lib/fashion/vertical";
import { fmtDate } from "@/lib/utils";

export type ArticleRow = { id: string; vertical: string; core: string; ukKey: string; seq: number; status: string; step: string; costUsd: number; title: string; error: string | null; createdAt: Date; finishedAt: Date | null };

const TONE: Record<string, "neutral" | "ok" | "warn" | "danger" | "brand"> = { pending: "neutral", processing: "brand", done: "ok", error: "danger", stopped: "warn" };

export function StatusBadge({ status, step }: { status: string; step: string }) {
  const n = STEPS.indexOf(step as StepKey);
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <Badge tone={TONE[status] ?? "neutral"}>{STATUS_LABEL[status] ?? status}</Badge>
      {(status === "processing" || status === "error" || status === "stopped" || (status === "pending" && n > 0)) && n >= 0 && (
        <span className="help">шаг {n + 1} из {STEPS.length}: {STEP_LABEL[step as StepKey]}</span>
      )}
    </span>
  );
}

/** Список статей генератора: тема, статус с шагом, цена и кнопка «Открыть». */
export function ArticlesTable({ rows, showTopic = true }: { rows: ArticleRow[]; showTopic?: boolean }) {
  return (
    <div className="table-wrap">
      <table className="table">
        <thead>
          <tr>
            <th>Статья</th>
            {showTopic && <th className="col-sm">Тема</th>}
            <th>Статус</th>
            <th>Цена</th>
            <th className="col-md">Создана</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}>
              <td>
                <span className="font-medium">{r.title || `«${r.ukKey}», статья ${r.seq}`}</span>
                <div className="help">ключ: {r.ukKey} · № {r.seq} по теме</div>
                {r.error && <div className="help !text-danger line-clamp-2">{r.error}</div>}
              </td>
              {showTopic && <td className="col-sm">{isVertical(r.vertical) ? VERTICAL_LABEL[r.vertical] : r.vertical}<div className="help">{r.core}</div></td>}
              <td><StatusBadge status={r.status} step={r.step} /></td>
              <td className="tabular-nums">${r.costUsd.toFixed(4)}</td>
              <td className="col-md whitespace-nowrap">{fmtDate(r.createdAt)}</td>
              <td><Link href={articlePath(r.id)} className="btn-ghost btn-sm">Открыть</Link></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
