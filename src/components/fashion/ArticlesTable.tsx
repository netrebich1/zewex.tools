import Link from "next/link";
import type { Prisma } from "@prisma/client";
import { Badge } from "@/components/ui";
import { STATUS_LABEL, STEP_LABEL, readSteps, stepPos, type StepKey } from "@/lib/fashion/article";
import { COST_GROUPS, groupCosts, usd4 } from "@/lib/fashion/costs";
import { PUB_LABEL, PUB_TONE } from "@/lib/fashion/publish";
import { articlePath } from "@/lib/fashion/query";
import { Q3_SCHEME_LABEL } from "@/lib/fashion/q3/data";
import { VERTICAL_LABEL, isVertical } from "@/lib/fashion/vertical";
import { fmtDate } from "@/lib/utils";

export const ARTICLE_ROW_SELECT = {
  id: true, vertical: true, core: true, ukKey: true, seq: true, status: true, step: true, costUsd: true, title: true, error: true, createdAt: true, finishedAt: true,
  steps: true, scheme: true, pubState: true, pubError: true, wpUrl: true, wpStatus: true, wpPostId: true, wpDate: true,
} satisfies Prisma.FashionArticleSelect;
export type ArticleRow = Prisma.FashionArticleGetPayload<{ select: typeof ARTICLE_ROW_SELECT }>;

const TONE: Record<string, "neutral" | "ok" | "warn" | "danger" | "brand"> = { pending: "neutral", processing: "brand", done: "ok", error: "danger", stopped: "warn" };

export function StatusBadge({ status, step }: { status: string; step: string }) {
  // У статей нового состава («q3») свои шаги и своё их число.
  const { n, total } = stepPos(step);
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <Badge tone={TONE[status] ?? "neutral"}>{status === "done" ? "Написана" : STATUS_LABEL[status] ?? status}</Badge>
      {(status === "processing" || status === "error" || status === "stopped" || (status === "pending" && n > 0)) && n >= 0 && (
        <span className="help">шаг {n + 1} из {total}: {STEP_LABEL[step as StepKey] ?? step}</span>
      )}
    </span>
  );
}

/** Где статья на сайте: ждёт выгрузки → черновик (ссылка) → запланирована (дата выхода) → опубликована (ссылка). */
export function PubBadge({ row, editUrl }: { row: Pick<ArticleRow, "pubState" | "pubError" | "wpUrl"> & { wpDate?: Date | null }; editUrl?: string }) {
  if (!row.pubState) return null;
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <Badge tone={PUB_TONE[row.pubState] ?? "neutral"}>{PUB_LABEL[row.pubState] ?? row.pubState}</Badge>
      {row.pubState === "published" && row.wpUrl && <a href={row.wpUrl} target="_blank" rel="noopener" className="help underline">открыть на сайте</a>}
      {row.pubState === "draft" && (editUrl || row.wpUrl) && <a href={editUrl || row.wpUrl!} target="_blank" rel="noopener" className="help underline">открыть черновик</a>}
      {row.pubState === "scheduled" && <span className="help">{row.wpDate ? `выйдет ${fmtDate(row.wpDate)}` : "выйдет по расписанию"}{editUrl ? <> · <a href={editUrl} target="_blank" rel="noopener" className="underline">открыть запись</a></> : null}</span>}
      {row.pubError && <span className="help !text-danger line-clamp-2">{row.pubError}</span>}
    </span>
  );
}

/**
 * Список статей генератора. Напротив каждой статьи — её цена и разбивка по группам шагов; полный список шагов
 * раскрывается по клику на сумму. `editBase` — адрес сайта: по нему строится ссылка на черновик в админке.
 */
export function ArticlesTable({ rows, showTopic = true, editBase }: { rows: ArticleRow[]; showTopic?: boolean; editBase?: string }) {
  const groups = COST_GROUPS.filter((g) => g.key !== "know");
  return (
    <div className="table-wrap">
      <table className="table">
        <thead>
          <tr>
            <th>Статья</th>
            {showTopic && <th className="col-md">Тема</th>}
            <th>Статус</th>
            <th>Расход</th>
            {groups.map((g) => <th key={g.key} className="col-md">{g.label}</th>)}
            <th></th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const steps = readSteps(r.steps);
            const g = groupCosts(steps);
            return (
              <tr key={r.id}>
                <td>
                  <Link href={articlePath(r.id)} className="font-medium hover:underline">{r.title || `«${r.ukKey}», статья ${r.seq}`}</Link>
                  <div className="help">ключ: {r.ukKey} · № {r.seq} по теме{r.scheme ? <> · текст: <b>{Q3_SCHEME_LABEL[r.scheme] ?? r.scheme}</b></> : null}</div>
                  {r.error && <div className="help !text-danger line-clamp-2">{r.error}</div>}
                </td>
                {showTopic && <td className="col-md">{isVertical(r.vertical) ? VERTICAL_LABEL[r.vertical] : r.vertical}<div className="help">{r.core}</div></td>}
                <td>
                  <StatusBadge status={r.status} step={r.step} />
                  <div className="mt-1"><PubBadge row={r} editUrl={r.wpPostId && editBase ? `${editBase.replace(/\/+$/, "")}/wp-admin/post.php?post=${r.wpPostId}&action=edit` : undefined} /></div>
                </td>
                <td className="tabular-nums">
                  {steps.length === 0 ? usd4(r.costUsd) : (
                    <details>
                      <summary className="cursor-pointer font-semibold whitespace-nowrap" title="Показать шаги">{usd4(r.costUsd)}</summary>
                      <div className="mt-1.5 space-y-0.5 text-[12.5px] text-muted min-w-[220px]">
                        {steps.map((s, i) => <div key={i} className="flex justify-between gap-3"><span>{STEP_LABEL[s.step as StepKey] ?? s.step}{s.model ? ` · ${s.model.replace("openai/", "")}` : ""}</span><span>{usd4(s.cost)}</span></div>)}
                        {g.know > 0 && <div className="pt-1">Знания темы {usd4(g.know)} входят в цену этой статьи (статья написана до прогонов).</div>}
                      </div>
                    </details>
                  )}
                </td>
                {groups.map((x) => <td key={x.key} className="col-md tabular-nums text-muted">{g[x.key] > 0 ? usd4(g[x.key]) : "—"}</td>)}
                <td><Link href={articlePath(r.id)} className="btn-ghost btn-sm">Открыть</Link></td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
