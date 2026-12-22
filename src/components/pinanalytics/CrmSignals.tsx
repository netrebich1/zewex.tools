"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import type { CrmNote } from "@/lib/projects/crm";
import { crmSetState } from "@/actions/crm";
import { TEAM_NAME, dm } from "./crmFormat";

const DOT: Record<string, string> = { bad: "bg-danger", warn: "bg-brand", good: "bg-ok" };
const SEV: Record<string, number> = { bad: 0, warn: 1, good: 2 };
const SRC: Record<string, string> = { metrika: "Метрика", pinterest: "Pinterest" };

/**
 * Лента уведомлений на «Сегодня». Уведомление лежит, пока его не решат руками: «В задачу», «Позже» (скрыть на 3 дня) или «Пропустить».
 * Табы — по типам сигналов (трафик упал / вырос, показы, доход, пины…); пустые типы не показываются.
 */
export function CrmSignals({ notes, types, showTeam }: { notes: CrmNote[]; types: [string, string][]; showTeam: boolean }) {
  const router = useRouter();
  const [tab, setTab] = useState<"new" | "held">("new");
  const [type, setType] = useState("");
  const [busy, setBusy] = useState("");
  const [, start] = useTransition();
  const act = (id: string, state: string) => { setBusy(id); start(async () => { await crmSetState(id, state); router.refresh(); setBusy(""); }); };

  const fresh = notes.filter((n) => n.state === "new"), held = notes.filter((n) => n.state !== "new");
  const base = tab === "new" ? fresh : held;
  const list = base.filter((n) => !type || n.type === type).sort((a, b) => (SEV[a.sev] ?? 1) - (SEV[b.sev] ?? 1));
  const label = new Map(types);
  return (
    <div className="rounded-xl border border-line bg-surface p-4">
      <div className="mb-2 flex flex-wrap items-center gap-1.5">
        <button type="button" className={`tab ${tab === "new" ? "active" : ""}`} onClick={() => { setTab("new"); setType(""); }}>Уведомления <span className="opacity-60">{fresh.length}</span></button>
        <button type="button" className={`tab ${tab === "held" ? "active" : ""}`} onClick={() => { setTab("held"); setType(""); }}>Отложенные и пропущенные <span className="opacity-60">{held.length}</span></button>
        <Link href="/pinterest/analytics/tasks" className="tab">Задачи →</Link>
      </div>
      <div className="mb-3 flex flex-wrap items-center gap-1.5">
        <button type="button" className={`tab !py-1 !text-[13.5px] ${type === "" ? "active" : ""}`} onClick={() => setType("")}>Все <span className="opacity-60">{base.length}</span></button>
        {types.map(([k, name]) => { const n = base.filter((x) => x.type === k).length; return n > 0 && (
          <button key={k} type="button" className={`tab !py-1 !text-[13.5px] ${type === k ? "active" : ""}`} onClick={() => setType(k)}>{name} <span className="opacity-60">{n}</span></button>
        ); })}
      </div>
      {!list.length ? <p className="py-4 text-[14px] text-muted">{tab === "new" ? "Новых уведомлений нет." : "Здесь пусто."}</p> : (
        <ul>
          {list.map((s) => (
            <li key={s.id} className={`flex flex-wrap items-start gap-x-3 gap-y-1 border-t border-line/70 py-2.5 text-[14.5px] first:border-t-0 ${busy === s.id ? "opacity-40" : ""}`}>
              <span className={`mt-[7px] h-2 w-2 shrink-0 rounded-full ${DOT[s.sev] ?? "bg-brand"}`} />
              <div className="min-w-0 flex-1 basis-[420px]">
                {s.type === "data" ? <span className="font-semibold">{SRC[s.site] ?? s.site} · {TEAM_NAME[s.team] ?? s.team}</span> : <Link href={`/pinterest/analytics/sites?q=${encodeURIComponent(s.site)}`} className="font-semibold hover:underline">{s.site}</Link>}
                {showTeam && s.type !== "data" && <span className="ml-2 text-[13px] text-muted">{TEAM_NAME[s.team] ?? s.team}</span>}
                <span className="ml-2 text-[13px] text-muted">{label.get(s.type) ?? s.type} · с {dm(s.firstAt.slice(0, 10))}</span>
                {!s.active && <span className="ml-2 rounded bg-ink/5 px-1.5 py-0.5 text-[12px] text-muted" title="По свежим данным причина уже не подтверждается; текст — последний на момент сигнала">уже прошло</span>}
                {s.state === "later" && <span className="ml-2 rounded bg-warn-soft px-1.5 py-0.5 text-[12px] text-warn">напомнить {dm(s.until)}</span>}
                {s.state === "skipped" && <span className="ml-2 rounded bg-ink/5 px-1.5 py-0.5 text-[12px] text-muted">пропущено</span>}
                <div className="text-ink-2">{s.text}</div>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                {s.type !== "data" && <Link href={`/pinterest/analytics/sites?q=${encodeURIComponent(s.site)}`} className="btn btn-ghost btn-sm" title="Открыть карточку сайта: показатели, графики, кластеры, заливка">К сайту →</Link>}
                {tab === "new" ? <>
                  <button type="button" className="btn btn-ghost btn-sm" disabled={!!busy} onClick={() => act(s.id, "task")}>В задачу</button>
                  <button type="button" className="btn btn-ghost btn-sm" disabled={!!busy} title="Скрыть на 3 дня; вернётся, если причина останется" onClick={() => act(s.id, "later")}>Позже</button>
                  <button type="button" className="btn btn-ghost btn-sm" disabled={!!busy} title="Скрыть; придёт заново, только если причина пройдёт и появится снова" onClick={() => act(s.id, "skipped")}>Пропустить</button>
                </> : <>
                  <button type="button" className="btn btn-ghost btn-sm" disabled={!!busy} onClick={() => act(s.id, "new")}>Вернуть</button>
                  <button type="button" className="btn btn-ghost btn-sm" disabled={!!busy} onClick={() => act(s.id, "task")}>В задачу</button>
                </>}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
