"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import type { CrmNote } from "@/lib/projects/crm";
import { crmAddTask, crmSaveNote, crmSetState } from "@/actions/crm";
import { TEAM_NAME, dm } from "./crmFormat";

/** «CRM Pinterest → Задачи»: уведомления, переведённые в задачу, и задачи, заведённые руками. Заметка сохраняется при выходе из поля. */
export function CrmTasks({ notes, types }: { notes: CrmNote[]; types: [string, string][] }) {
  const router = useRouter();
  const [done, setDone] = useState(false);
  const [text, setText] = useState("");
  const [site, setSite] = useState("");
  const [busy, setBusy] = useState("");
  const [, start] = useTransition();
  const run = (id: string, fn: () => Promise<void>) => { setBusy(id); start(async () => { await fn(); router.refresh(); setBusy(""); }); };
  const label = new Map(types);
  const open = notes.filter((n) => n.state === "task"), closed = notes.filter((n) => n.state === "done");
  const list = (done ? closed : open).sort((a, b) => (b.stateAt || b.firstAt).localeCompare(a.stateAt || a.firstAt));
  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <input className="input !w-[420px] max-w-full !py-1.5" placeholder="Новая задача: что сделать" value={text} onChange={(e) => setText(e.target.value)} />
        <input className="input !w-52 !py-1.5" placeholder="сайт (не обязательно)" value={site} onChange={(e) => setSite(e.target.value)} />
        <button type="button" className="btn btn-primary btn-sm" disabled={!text.trim() || !!busy} onClick={() => run("add", async () => { await crmAddTask(text, site); setText(""); setSite(""); })}>Добавить</button>
      </div>
      <div className="mb-3 flex flex-wrap items-center gap-1.5">
        <button type="button" className={`tab ${!done ? "active" : ""}`} onClick={() => setDone(false)}>В работе <span className="opacity-60">{open.length}</span></button>
        <button type="button" className={`tab ${done ? "active" : ""}`} onClick={() => setDone(true)}>Сделано <span className="opacity-60">{closed.length}</span></button>
      </div>
      {!list.length ? <p className="py-6 text-[14px] text-muted">{done ? "Сделанных задач пока нет." : "Задач нет. Они появляются, когда на «Сегодня» у уведомления нажать «В задачу», или через поле выше."}</p> : (
        <ul className="rounded-xl border border-line bg-surface px-4">
          {list.map((t) => (
            <li key={t.id} className={`border-t border-line/70 py-3 first:border-t-0 ${busy === t.id ? "opacity-40" : ""}`}>
              <div className="flex flex-wrap items-start gap-x-3 gap-y-1">
                <div className="min-w-0 flex-1 basis-[420px] text-[14.5px]">
                  {t.site && t.type !== "data" ? <Link href={`/pinterest/analytics/sites?q=${encodeURIComponent(t.site)}`} className="font-semibold hover:underline">{t.site}</Link> : <span className="font-semibold">{t.type === "manual" ? "Задача" : TEAM_NAME[t.team] ?? t.team}</span>}
                  <span className="ml-2 text-[13px] text-muted">{[TEAM_NAME[t.team], label.get(t.type), t.stateAt ? `в задачах с ${dm(t.stateAt.slice(0, 10))}` : ""].filter(Boolean).join(" · ")}</span>
                  {t.type !== "manual" && <span className={`ml-2 rounded px-1.5 py-0.5 text-[12px] ${t.active ? "bg-danger-soft text-danger" : "bg-ok-soft text-ok"}`}>{t.active ? "причина ещё есть" : "причина прошла"}</span>}
                  <div className="text-ink-2">{t.text}</div>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  {!done ? <>
                    <button type="button" className="btn btn-primary btn-sm" disabled={!!busy} onClick={() => run(t.id, () => crmSetState(t.id, "done"))}>Готово</button>
                    {t.type !== "manual" && <button type="button" className="btn btn-ghost btn-sm" disabled={!!busy} onClick={() => run(t.id, () => crmSetState(t.id, "new"))}>Вернуть в уведомления</button>}
                    {t.type === "manual" && <button type="button" className="btn btn-ghost btn-sm" disabled={!!busy} onClick={() => run(t.id, () => crmSetState(t.id, "skipped"))}>Удалить</button>}
                  </> : <button type="button" className="btn btn-ghost btn-sm" disabled={!!busy} onClick={() => run(t.id, () => crmSetState(t.id, "task"))}>Вернуть в работу</button>}
                </div>
              </div>
              <textarea className="input mt-2 !min-h-[38px] w-full !py-1.5 text-[14px]" rows={1} placeholder="Заметка: что решили делать" defaultValue={t.note}
                onBlur={(e) => { const v = e.target.value; if (v.trim() !== t.note) run(t.id, () => crmSaveNote(t.id, v)); }} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
