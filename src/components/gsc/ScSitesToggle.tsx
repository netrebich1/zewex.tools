"use client";
import Link from "next/link";
import { useMemo, useState, useTransition } from "react";
import { setScSiteEnabled } from "@/actions/gsc";
import { PERMISSION_LABELS } from "@/lib/gsc/types";

export type ScSiteItem = { id: string; siteUrl: string; host: string; permission: string; enabled: boolean; removed: boolean; tags: string[]; lastSyncAt: string | null; lastSyncError: string | null; duplicateOf: string | null };

/** Сайты аккаунта с переключателями «показывать». Поиск, если сайтов много. */
export function ScSitesToggle({ items }: { items: ScSiteItem[] }) {
  const [q, setQ] = useState("");
  const [state, setState] = useState<Record<string, boolean>>(() => Object.fromEntries(items.map((i) => [i.id, i.enabled])));
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    return s ? items.filter((i) => i.siteUrl.toLowerCase().includes(s) || i.tags.some((t) => t.toLowerCase().includes(s))) : items;
  }, [items, q]);
  const toggle = (id: string) => {
    const next = !state[id];
    setState((x) => ({ ...x, [id]: next }));
    start(async () => {
      const r = await setScSiteEnabled(id, next);
      if (r.error) { setErr(r.error); setState((x) => ({ ...x, [id]: !next })); }
    });
  };
  return (
    <div className={pending ? "opacity-80" : ""}>
      {items.length > 8 && <input className="input !w-64 !py-1.5 mb-2 sm:!text-[13px]" placeholder="Найти сайт…" value={q} onChange={(e) => setQ(e.target.value)} />}
      {err && <p className="text-danger text-[13px] mb-2">{err}</p>}
      <div className="grid gap-1.5 sm:grid-cols-2 xl:grid-cols-3">
        {list.map((i) => (
          <label key={i.id} className={`flex items-start gap-2.5 rounded-xl border px-3 py-2 cursor-pointer transition ${state[i.id] ? "border-ink/30 bg-surface" : "border-line hover:border-ink/20"} ${i.removed ? "opacity-60" : ""}`}>
            <input type="checkbox" className="mt-1" checked={!!state[i.id]} onChange={() => toggle(i.id)} />
            <span className="min-w-0">
              <span className="block truncate text-[13.5px] font-medium" title={i.siteUrl}>{i.siteUrl.replace(/^https?:\/\//, "").replace(/\/$/, "")}</span>
              <span className="block help truncate">
                {PERMISSION_LABELS[i.permission] ?? i.permission}
                {i.removed && " · пропал из Search Console"}
                {i.duplicateOf && ` · есть и в ${i.duplicateOf}`}
                {state[i.id] && i.lastSyncError && <span className="text-danger"> · ошибка</span>}
                {state[i.id] && !i.lastSyncError && !i.lastSyncAt && " · загружается…"}
              </span>
              {state[i.id] && <Link href={`/analytics/search/sites/${i.id}`} className="help hover:underline" onClick={(e) => e.stopPropagation()}>открыть →</Link>}
            </span>
          </label>
        ))}
      </div>
    </div>
  );
}
