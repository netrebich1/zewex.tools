"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import type { CrmNote } from "@/lib/projects/crm";
import { crmAddTask, crmSaveNote, crmSetKind, crmSetState, crmToggleStep } from "@/actions/crm";
import { CRM_CHAINS, CRM_KINDS, TEAM_NAME, dm } from "./crmFormat";

const STAGES: [string, string][] = [["task", "Новые"], ["work", "В работе"], ["done", "Сделано"]];

/**
 * «CRM Pinterest → Задачи»: задачи двух видов (трафик / доход) в трёх стадиях — новые, в работе, сделано. У задачи по трафику цепочка шагов,
 * шаг отмечается кликом. «Что сделать» пишется в поле под задачей и сохраняется при выходе из него.
 */
export function CrmTasks({ notes, types }: { notes: CrmNote[]; types: [string, string][] }) {
  const router = useRouter();
  const [stage, setStage] = useState("task");
  const [kindF, setKindF] = useState("");
  const [text, setText] = useState("");
  const [site, setSite] = useState("");
  const [kind, setKind] = useState("traffic");
  const [busy, setBusy] = useState("");
  const [, start] = useTransition();
  const run = (id: string, fn: () => Promise<void>) => { setBusy(id); start(async () => { await fn(); router.refresh(); setBusy(""); }); };
  const label = new Map(types);
  const inKind = notes.filter((n) => !kindF || n.kind === kindF);
  const list = inKind.filter((n) => n.state === stage).sort((a, b) => (b.stateAt || b.firstAt).localeCompare(a.stateAt || a.firstAt));
  return (
    <div>
      <div className="mb-5 rounded-xl border border-line bg-surface p-4">
        <div className="mb-2 text-[13px] font-semibold text-muted">Новая задача</div>
        <textarea className="input mb-2 w-full !py-2" rows={2} placeholder="Что нужно сделать — своими словами, как удобно" value={text} onChange={(e) => setText(e.target.value)} />
        <div className="flex flex-wrap items-center gap-2">
          {CRM_KINDS.map(([k, name]) => <button key={k} type="button" className={`tab !py-1 ${kind === k ? "active" : ""}`} onClick={() => setKind(k)}>{name}</button>)}
          <input className="input !w-56 !py-1.5" placeholder="сайт (не обязательно)" value={site} onChange={(e) => setSite(e.target.value)} />
          <button type="button" className="btn btn-primary btn-sm" disabled={!text.trim() || !!busy} onClick={() => run("add", async () => { await crmAddTask(text, site, kind); setText(""); setSite(""); setStage("task"); })}>Добавить задачу</button>
        </div>
      </div>

      <div className="mb-3 flex flex-wrap items-center gap-1.5">
        {STAGES.map(([k, name]) => <button key={k} type="button" className={`tab ${stage === k ? "active" : ""}`} onClick={() => setStage(k)}>{name} <span className="opacity-60">{inKind.filter((n) => n.state === k).length}</span></button>)}
        <span className="mx-2 hidden h-5 w-px bg-line sm:inline-block" />
        <button type="button" className={`tab !py-1 !text-[13.5px] ${kindF === "" ? "active" : ""}`} onClick={() => setKindF("")}>Все виды</button>
        {CRM_KINDS.map(([k, name]) => <button key={k} type="button" className={`tab !py-1 !text-[13.5px] ${kindF === k ? "active" : ""}`} onClick={() => setKindF(k)}>{name} <span className="opacity-60">{notes.filter((n) => n.kind === k && n.state !== "done").length}</span></button>)}
      </div>

      {!list.length ? <p className="py-6 text-[14px] text-muted">{stage === "task" ? "Новых задач нет. Добавьте свою в поле выше или нажмите «В задачу» у уведомления на «Сегодня»." : "Здесь пусто."}</p> : (
        <ul className="space-y-3">
          {list.map((t) => { const chain = CRM_CHAINS[t.kind] ?? []; const next = chain.find(([k]) => !t.steps.includes(k)); return (
            <li key={t.id} className={`rounded-xl border border-line bg-surface p-4 ${busy === t.id ? "opacity-40" : ""}`}>
              <div className="flex flex-wrap items-start gap-x-3 gap-y-2">
                <div className="min-w-0 flex-1 basis-[420px] text-[14.5px]">
                  {t.site && t.type !== "data" ? <Link href={`/pinterest/analytics/sites?q=${encodeURIComponent(t.site)}`} className="font-semibold hover:underline" title="Открыть карточку сайта">{t.site}</Link> : <span className="font-semibold">{t.type === "manual" ? "Без сайта" : TEAM_NAME[t.team] ?? t.team}</span>}
                  <span className="ml-2 text-[13px] text-muted">{[TEAM_NAME[t.team], t.type === "manual" ? "своя задача" : label.get(t.type), t.stateAt ? `с ${dm(t.stateAt.slice(0, 10))}` : ""].filter(Boolean).join(" · ")}</span>
                  {t.type !== "manual" && <span className={`ml-2 rounded px-1.5 py-0.5 text-[12px] ${t.active ? "bg-danger-soft text-danger" : "bg-ok-soft text-ok"}`}>{t.active ? "причина ещё есть" : "причина прошла"}</span>}
                  <div className="text-ink-2">{t.text}</div>
                </div>
                <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                  <select className="input !w-auto !py-1 text-[13.5px]" value={t.kind} disabled={!!busy} title="Вид задачи. При смене отметки шагов сбрасываются" onChange={(e) => run(t.id, () => crmSetKind(t.id, e.target.value))}>
                    {CRM_KINDS.map(([k, name]) => <option key={k} value={k}>{name}</option>)}
                  </select>
                  {t.state === "task" && <button type="button" className="btn btn-primary btn-sm" disabled={!!busy} onClick={() => run(t.id, () => crmSetState(t.id, "work"))}>В работу</button>}
                  {t.state === "work" && <button type="button" className="btn btn-primary btn-sm" disabled={!!busy} onClick={() => run(t.id, () => crmSetState(t.id, "done"))}>Готово</button>}
                  {t.state === "work" && <button type="button" className="btn btn-ghost btn-sm" disabled={!!busy} onClick={() => run(t.id, () => crmSetState(t.id, "task"))}>Назад в новые</button>}
                  {t.state === "done" && <button type="button" className="btn btn-ghost btn-sm" disabled={!!busy} onClick={() => run(t.id, () => crmSetState(t.id, "work"))}>Вернуть в работу</button>}
                  {t.state === "task" && (t.type === "manual"
                    ? <button type="button" className="btn btn-ghost btn-sm" disabled={!!busy} onClick={() => run(t.id, () => crmSetState(t.id, "skipped"))}>Удалить</button>
                    : <button type="button" className="btn btn-ghost btn-sm" disabled={!!busy} onClick={() => run(t.id, () => crmSetState(t.id, "new"))}>В уведомления</button>)}
                </div>
              </div>
              {chain.length > 0 ? (
                <div className="mt-3 flex flex-wrap items-center gap-1.5 text-[13.5px]">
                  {chain.map(([k, name], i) => { const ok = t.steps.includes(k); const cur = next?.[0] === k; return (
                    <span key={k} className="flex items-center gap-1.5">
                      {i > 0 && <span className="text-muted">→</span>}
                      <button type="button" disabled={!!busy} title={ok ? "Шаг сделан — нажмите, чтобы снять" : "Нажмите, когда шаг сделан"} onClick={() => run(t.id, () => crmToggleStep(t.id, k))}
                        className={`rounded-md border px-2.5 py-1 ${ok ? "border-transparent bg-ok-soft text-ok" : cur ? "border-brand bg-brand-soft font-semibold text-ink" : "border-line-2 text-muted hover:border-ink/40"}`}>{ok ? "✓ " : ""}{name}</button>
                    </span>
                  ); })}
                  <span className="ml-2 text-[13px] text-muted">{next ? `сейчас: ${next[1].toLowerCase()}` : "все шаги пройдены"}</span>
                </div>
              ) : <p className="mt-3 text-[13px] text-muted">Цепочка шагов для задач по доходу пока не задана.</p>}
              <textarea className="input mt-3 w-full !py-1.5 text-[14px]" rows={2} placeholder="Что сделать: распишите задачу — что именно, по каким темам, в каком объёме" defaultValue={t.note}
                onBlur={(e) => { const v = e.target.value; if (v.trim() !== t.note) run(t.id, () => crmSaveNote(t.id, v)); }} />
            </li>
          ); })}
        </ul>
      )}
    </div>
  );
}
