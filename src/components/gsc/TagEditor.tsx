"use client";
import { useState, useTransition } from "react";
import { setScSiteTags } from "@/actions/gsc";

/** Метки сайта прямо в строке: «×» убирает, «+» добавляет (с подсказками из уже существующих меток). */
export function TagEditor({ siteId, tags: initial, allTags }: { siteId: string; tags: string[]; allTags: string[] }) {
  const [tags, setTags] = useState(initial);
  const [adding, setAdding] = useState(false);
  const [value, setValue] = useState("");
  const [pending, start] = useTransition();
  const save = (next: string[]) => {
    setTags(next);
    start(async () => {
      const r = await setScSiteTags(siteId, next);
      if (r.error) setTags(initial);
    });
  };
  const add = () => {
    const v = value.trim();
    setAdding(false);
    setValue("");
    if (v && !tags.includes(v)) save([...tags, v]);
  };
  const listId = `tags-${siteId}`;
  return (
    <span className={`inline-flex flex-wrap items-center gap-1 ${pending ? "opacity-60" : ""}`}>
      {tags.map((t) => (
        <span key={t} className="inline-flex items-center gap-0.5 rounded-full bg-ink/6 px-2 py-px text-[11.5px] font-medium text-ink-2">
          {t}
          <button type="button" className="ml-0.5 text-muted hover:text-danger" title="Убрать метку" onClick={() => save(tags.filter((x) => x !== t))}>×</button>
        </span>
      ))}
      {adding ? (
        <>
          <input autoFocus list={listId} className="input !w-32 !py-0.5 !px-2 !text-[12px] !rounded-full" value={value} placeholder="метка" onChange={(e) => setValue(e.target.value)} onBlur={add} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); add(); } if (e.key === "Escape") { setAdding(false); setValue(""); } }} />
          <datalist id={listId}>{allTags.filter((t) => !tags.includes(t)).map((t) => <option key={t} value={t} />)}</datalist>
        </>
      ) : (
        <button type="button" className="rounded-full border border-dashed border-line px-1.5 text-[11.5px] text-muted hover:text-ink" title="Добавить метку" onClick={() => setAdding(true)}>+ метка</button>
      )}
    </span>
  );
}
