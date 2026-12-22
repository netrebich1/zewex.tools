import Link from "next/link";

/** Фильтр по меткам (и стране, если выбрана): ссылки, период сохраняется. */
export function TagChips({ tags, active, total, href, country, clearCountry }: { tags: Array<{ tag: string; count: number }>; active?: string; total: number; href: (tag?: string) => string; country?: string; clearCountry?: string }) {
  if (!tags.length && !country) return null;
  const chip = (on: boolean) => `inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[13px] font-medium transition ${on ? "border-ink bg-ink text-bg" : "border-line text-ink-2 hover:border-ink/40"}`;
  return (
    <div className="mb-4 flex flex-wrap items-center gap-1.5">
      <Link href={href(undefined)} className={chip(!active)}>Все сайты <span className="opacity-60 tabular-nums">{total}</span></Link>
      {tags.map((t) => (
        <Link key={t.tag} href={href(t.tag)} className={chip(active === t.tag)}>{t.tag} <span className="opacity-60 tabular-nums">{t.count}</span></Link>
      ))}
      {country && clearCountry && <Link href={clearCountry} className={`${chip(true)} ml-2`}>Страна: {country} ×</Link>}
    </div>
  );
}
