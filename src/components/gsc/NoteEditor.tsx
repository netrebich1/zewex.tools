"use client";
import { useState, useTransition } from "react";
import { setScSiteNote } from "@/actions/gsc";

export type SiteMark = { paused: boolean; note: string };

/** Пометка сайта в строке таблицы: «на паузе» (строка красная) и короткий комментарий («5 статей в день»). */
export function NoteEditor({ siteId, mark, onSaved }: { siteId: string; mark: SiteMark; onSaved: (m: SiteMark) => void }) {
  const [open, setOpen] = useState(false);
  const [paused, setPaused] = useState(mark.paused);
  const [note, setNote] = useState(mark.note);
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const begin = () => {
    setPaused(mark.paused);
    setNote(mark.note);
    setErr(null);
    setOpen(true);
  };
  const save = () => {
    const next = { paused, note: note.trim().slice(0, 300) };
    start(async () => {
      const r = await setScSiteNote(siteId, next.paused, next.note);
      if (r.error) return setErr(r.error);
      onSaved(next);
      setOpen(false);
    });
  };
  if (!open) {
    return (
      <button type="button" onClick={begin} className="rounded-full border border-dashed border-line px-1.5 text-[11.5px] text-muted hover:text-ink" title="Пометка: на паузе, комментарий">
        {mark.paused || mark.note ? "✎ пометка" : "+ пометка"}
      </button>
    );
  }
  return (
    <div className={`mt-1 w-full max-w-[320px] rounded-xl border border-line bg-surface p-2.5 shadow-[var(--shadow-card)] ${pending ? "opacity-70" : ""}`}>
      <label className="flex cursor-pointer items-center gap-2 text-[12.5px] font-medium">
        <input type="checkbox" checked={paused} onChange={(e) => setPaused(e.target.checked)} />
        <span className={paused ? "text-danger" : ""}>На паузе — не публикуем</span>
      </label>
      <input
        autoFocus
        className="input mt-2 !py-1 !px-2 !text-[12.5px]"
        value={note}
        maxLength={300}
        placeholder="Комментарий, например: 5 статей в день"
        onChange={(e) => setNote(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); save(); } if (e.key === "Escape") setOpen(false); }}
      />
      {err && <p className="mt-1 text-[12px] text-danger">{err}</p>}
      <div className="mt-2 flex gap-1.5">
        <button type="button" className="btn-primary btn-sm" disabled={pending} onClick={save}>{pending ? "Сохраняем…" : "Сохранить"}</button>
        <button type="button" className="btn-ghost btn-sm" onClick={() => setOpen(false)}>Отмена</button>
      </div>
    </div>
  );
}
