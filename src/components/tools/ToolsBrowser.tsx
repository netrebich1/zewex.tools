"use client";
import Link from "next/link";
import { useMemo, useState, useTransition } from "react";
import { Icon, type IconName } from "@/components/Icons";
import { toggleFavorite } from "@/actions/favorites";
import { STATUS_LABELS } from "@/lib/utils";
import { TOOL_ICON, TOOL_SHORT, byWorkOrder } from "@/lib/toolNames";

export type ToolItem = {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  url: string | null;
  status: string;
  slots: number;
};
export type ToolSection = { id: string; slug: string; name: string; icon: string; projects: ToolItem[] };

function iconOf(tool: ToolItem, section: ToolSection): IconName {
  return TOOL_ICON[tool.slug] ?? ((section.icon as IconName) in Icon ? (section.icon as IconName) : "grid");
}

function Star({ active, pending, onClick }: { active: boolean; pending: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={(e) => { e.preventDefault(); e.stopPropagation(); onClick(); }}
      disabled={pending}
      className={`relative z-10 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md transition ${active ? "text-brand" : "text-muted/50 hover:text-ink hover:bg-ink/5"}`}
      aria-pressed={active}
      aria-label={active ? "Убрать из избранного" : "В избранное"}
      title={active ? "Убрать из избранного" : "В избранное"}
    >
      <Icon.star width={17} height={17} fill={active ? "currentColor" : "none"} />
    </button>
  );
}

/** Строка инструмента: иконка, название, одна строка описания. Вся строка — ссылка; «Настройки» и звёздочка поверх неё. */
function ToolRow({ tool, section, favorite, pending, isAdmin, onStar }: {
  tool: ToolItem; section: ToolSection; favorite: boolean; pending: boolean; isAdmin: boolean; onStar: () => void;
}) {
  const I = Icon[iconOf(tool, section)];
  const live = tool.status === "ACTIVE" || tool.status === "MIGRATING";
  const href = tool.url && live ? tool.url : isAdmin ? `/projects/${tool.slug}` : null;
  const name = TOOL_SHORT[tool.slug] ?? tool.name;
  return (
    <li className={`group relative flex items-center gap-3 border-t border-line py-2.5 pl-1 first:border-t-0 hover:bg-ink/[0.035] transition-colors ${live ? "" : "opacity-70"}`}>
      {href && <Link href={href} className="absolute inset-0" aria-label={name} />}
      <I width={19} height={19} className="shrink-0 text-muted group-hover:text-ink transition-colors" aria-hidden="true" />
      <div className="min-w-0 flex-1 sm:flex sm:items-baseline sm:gap-5">
        <div className="flex shrink-0 items-center gap-2 sm:w-52">
          <span className="truncate text-[15.5px] font-semibold">{name}</span>
          {!live && <span className="badge bg-ink/5 text-ink-2">{STATUS_LABELS[tool.status] ?? tool.status}</span>}
        </div>
        {tool.description && <p className="min-w-0 flex-1 truncate text-[14px] text-muted">{tool.description}</p>}
      </div>
      {isAdmin && <Link href={`/projects/${tool.slug}`} className="relative z-10 hidden md:inline-flex min-h-9 items-center px-2 text-[13.5px] text-muted hover:text-ink transition" title={`Ключи и модели инструмента, слотов: ${tool.slots}`}>Настройки</Link>}
      <Star active={favorite} pending={pending} onClick={onStar} />
    </li>
  );
}

/** Главная: избранное сверху, дальше все инструменты списком по разделам, с поиском. */
export function ToolsBrowser({ sections, favoriteIds, isAdmin }: { sections: ToolSection[]; favoriteIds: string[]; isAdmin: boolean; initialTab?: string }) {
  const [favs, setFavs] = useState<Set<string>>(() => new Set(favoriteIds));
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [, startTransition] = useTransition();
  const [q, setQ] = useState("");
  const sectionOf = useMemo(() => new Map(sections.flatMap((s) => s.projects.map((p) => [p.id, s] as const))), [sections]);

  const onStar = (id: string) => {
    const next = new Set(favs);
    if (next.has(id)) next.delete(id); else next.add(id);
    setFavs(next);
    setPendingId(id);
    startTransition(async () => {
      try { const r = await toggleFavorite(id); setFavs((cur) => { const c = new Set(cur); if (r.favorite) c.add(id); else c.delete(id); return c; }); }
      catch { setFavs(favs); }
      finally { setPendingId(null); }
    });
  };

  const query = q.trim().toLowerCase();
  const match = (t: ToolItem) => !query || t.name.toLowerCase().includes(query) || (TOOL_SHORT[t.slug] ?? "").toLowerCase().includes(query) || (t.description ?? "").toLowerCase().includes(query) || (sectionOf.get(t.id)?.name.toLowerCase().includes(query) ?? false);

  const groups = sections.map((s) => ({ section: s, tools: byWorkOrder(s.slug, s.projects).filter(match) })).filter((g) => g.tools.length);
  const favorites = query ? [] : sections.flatMap((s) => byWorkOrder(s.slug, s.projects).filter((p) => favs.has(p.id)));
  const row = (t: ToolItem, key: string) => (
    <ToolRow key={key} tool={t} section={sectionOf.get(t.id)!} favorite={favs.has(t.id)} pending={pendingId === t.id} isAdmin={isAdmin} onStar={() => onStar(t.id)} />
  );

  return (
    <div>
      <label className="relative mb-6 block sm:max-w-sm">
        <Icon.search width={16} height={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
        <input value={q} onChange={(e) => setQ(e.target.value)} className="input" style={{ paddingLeft: 36 }} placeholder="Найти инструмент" aria-label="Поиск по инструментам" />
      </label>

      {groups.length === 0 ? (
        <div className="border-t border-line py-10">
          <p className="font-medium">{query ? "Ничего не нашлось" : "Инструментов пока нет"}</p>
          <p className="help mt-1">{query ? "Попробуйте другое слово." : "Новые инструменты появятся здесь после запуска."}</p>
        </div>
      ) : (
        <div className="flex flex-col gap-8">
          {favorites.length > 0 && (
            <section>
              <h2 className="tool-group">Избранное</h2>
              <ul>{favorites.map((t) => row(t, `fav-${t.id}`))}</ul>
            </section>
          )}
          {groups.map((g) => (
            <section key={g.section.id}>
              <h2 className="tool-group">{g.section.name} <span className="font-normal text-muted">{g.tools.length}</span></h2>
              <ul>{g.tools.map((t) => row(t, t.id))}</ul>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
