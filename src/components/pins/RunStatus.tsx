"use client";
import { useEffect, useState } from "react";
import { pollWhileVisible } from "@/lib/poll";
import { Alert, Badge, Card } from "@/components/ui";
import type { RunStatusView } from "@/lib/pins/runs/status";
import { ProblemsDetails } from "@/components/pins/ProblemsDetails";
import { ENGINE_LABELS, RUN_STATUS_LABELS, STAGE_LABELS, runStatusTone } from "./labels";

const LIVE = new Set(["QUEUED", "RUNNING"]);
const usd = (x: number | undefined) => (x ? `$${x.toFixed(2)}` : "—");

/** Статус прогона: таймлайн этапов, прогресс задачи, счётчики. Опрос раз в 8 с, пока прогон работает. */
export function RunStatus({ initial }: { initial: RunStatusView }) {
  const [v, setV] = useState(initial);
  const [err, setErr] = useState("");
  // после server action страница перерисовывается с новым initial — подхватываем его
  useEffect(() => setV(initial), [initial]);
  useEffect(() => {
    if (!LIVE.has(v.run.status) && !v.run.stopRequested) return;
    return pollWhileVisible(async () => {
      try {
        const res = await fetch(`/api/pins/runs/${v.run.id}/status`, { cache: "no-store" });
        if (res.ok) {
          setV(await res.json());
          setErr("");
        }
      } catch {
        setErr("Нет связи с сервером, показаны последние данные");
      }
    }, 8000);
  }, [v.run.id, v.run.status, v.run.stopRequested]);

  const pct = v.job && v.job.total > 0 ? Math.round((v.job.done / v.job.total) * 100) : 0;
  const stageDot = (s: RunStatusView["stages"][number]["state"]) =>
    s === "done" ? "bg-ok" : s === "active" ? "bg-brand animate-pulse" : s === "waiting" ? "bg-warn" : s === "problem" ? "bg-danger" : "bg-line";

  return (
    <div className="space-y-4">
      <Card>
        <div className="flex flex-wrap items-center gap-3">
          <Badge tone={runStatusTone(v.run.status)}>{RUN_STATUS_LABELS[v.run.status]}</Badge>
          {v.job && (
            <span className="text-[14px]">
              {STAGE_LABELS[v.job.stage as keyof typeof STAGE_LABELS] ?? v.job.stage}: {v.job.label || v.job.status.toLowerCase()}
              {v.job.total > 0 && <span className="text-muted"> · {v.job.done}/{v.job.total}</span>}
            </span>
          )}
          <span className="ml-auto help" title={v.run.estimateUsd != null ? "Оценка при запуске: столько зарезервировано под прогон; остаток резерва считается «в работе» в оценке следующих прогонов" : undefined}>
            расход ${v.run.costUsd.toFixed(2)}{v.run.estimateUsd != null && <> · оценка при запуске ${v.run.estimateUsd.toFixed(2)}</>}
          </span>
        </div>
        {v.job && LIVE.has(v.run.status) && (
          <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-ink/5">
            <div className="h-full bg-brand transition-all" style={{ width: `${pct}%` }} />
          </div>
        )}
        {err && <p className="help mt-2">{err}</p>}
        {v.problems.length > 0 && <div className="mt-3"><ProblemsDetails problems={v.problems} runStatus={v.run.status} open /></div>}
        {v.run.status === "WAITING_MODERATION" && <div className="mt-3"><Alert tone="warn">Прогон ждёт модерации. <a className="underline" href={`/pinterest/pins/moderation?run=${v.run.id}`}>Открыть модерацию этого прогона →</a> После проверки всех пинов прогон продолжится сам.</Alert></div>}

        <ol className="mt-4 grid grid-cols-3 gap-2 sm:grid-cols-6 lg:grid-cols-12">
          {v.stages.map((s) => (
            <li key={s.key} className="flex items-center gap-2 text-[12px]">
              <span className={`inline-block h-2.5 w-2.5 rounded-full ${stageDot(s.state)}`} />
              <span className={s.state === "todo" ? "text-muted" : ""}>{STAGE_LABELS[s.key]}</span>
            </li>
          ))}
        </ol>
      </Card>

      <Card title="Счётчики" description={`Страниц: ${v.pages.total}, с ключом: ${v.pages.withKeyword}${v.pages.errors ? `, с ошибкой: ${v.pages.errors}` : ""}`}>
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>Тип</th><th>План</th><th className="col-sm">Промт</th><th>Картинка</th><th>Одобрено</th><th>Отклонено</th><th className="col-sm">Текст</th><th className="col-sm">WP</th><th className="col-sm">Дата</th><th>Ошибки</th><th>Картинки $</th><th>Описания $</th><th>Всего $</th></tr></thead>
            <tbody>
              {[...v.counters, v.total].map((c) => (
                <tr key={c.engine} className={c.engine === "ALL" ? "font-semibold" : ""}>
                  <td>{ENGINE_LABELS[c.engine] ?? c.engine}</td>
                  <td>{c.planned}</td><td className="col-sm">{c.withPrompt}</td><td>{c.withImage}</td><td>{c.approved}</td><td>{c.rejected}</td><td className="col-sm">{c.withText}</td><td className="col-sm">{c.uploaded}</td><td className="col-sm">{c.scheduled}</td>
                  <td className={c.errors ? (v.health === "critical" ? "text-danger" : "text-warn") : ""}>{c.errors}</td>
                  <td>{usd(v.costs?.[c.engine]?.images)}</td>
                  <td title={v.costs?.[c.engine] ? `промты ${usd(v.costs[c.engine].prompts)} · тексты пинов ${usd(v.costs[c.engine].texts)}` : undefined}>{usd(v.costs?.[c.engine] ? v.costs[c.engine].prompts + v.costs[c.engine].texts : undefined)}</td>
                  <td className="whitespace-nowrap">
                    {usd(v.costs?.[c.engine]?.total)}
                    {c.planned > 0 && !!v.costs?.[c.engine]?.total && <div className="help">${(v.costs[c.engine].total / c.planned).toFixed(4)}/пин</div>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="help mt-2">Картинки — генерация изображений ИИ. Описания — промты для картинок (у Canvas — крючки и отбор фото), ключи, доски, заголовки и описания пинов. Деление между типами расчётное, итог по прогону точный по журналу расходов.</p>
      </Card>

    </div>
  );
}
