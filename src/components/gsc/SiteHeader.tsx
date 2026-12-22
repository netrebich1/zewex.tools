import Link from "next/link";
import { PERMISSION_LABELS } from "@/lib/gsc/types";
import { AnalyticsNav } from "@/components/analytics/AnalyticsNav";
import { PageHeader } from "@/components/ui";
import type { ScSiteDates } from "@/lib/gsc/dates";
import { SiteDates } from "./SiteDates";
import { TagEditor } from "./TagEditor";

/** Шапка сайта Search Console: имя, ресурс, метки и вкладки Обзор / Индексация / Переобход / Настройки. */
export function SiteHeader({ site, tab, qs, allTags, actions }: { site: { id: string; siteUrl: string; host: string; displayName: string; permission: string; tags: string[]; accountEmail: string; dates?: ScSiteDates }; tab: "overview" | "indexation" | "translation" | "recrawl" | "settings"; qs?: string; allTags: string[]; actions?: React.ReactNode }) {
  const base = `/analytics/search/sites/${site.id}`;
  const tabs = [
    { key: "overview", href: base, label: "Обзор" },
    { key: "indexation", href: `${base}/indexation`, label: "Индексация" },
    { key: "translation", href: `${base}/translation`, label: "Перевод" },
    { key: "recrawl", href: `${base}/recrawl`, label: "Переобход" },
    { key: "settings", href: `${base}/settings`, label: "Настройки" },
  ];
  return (
    <>
      <PageHeader
        title={site.displayName || site.host}
        back={{ href: `/analytics/search${qs ? `?${qs}` : ""}`, label: "Все сайты" }}
        subtitle={
          <span className="inline-flex flex-wrap items-center gap-2">
            <a href={site.siteUrl.startsWith("sc-domain:") ? `https://${site.host}` : site.siteUrl} target="_blank" rel="noreferrer" className="hover:underline">{site.siteUrl}</a>
            <span className="help">· {PERMISSION_LABELS[site.permission] ?? site.permission} · {site.accountEmail}</span>
            <TagEditor siteId={site.id} tags={site.tags} allTags={allTags} />
            {site.dates && <SiteDates d={site.dates} className="help basis-full" />}
          </span>
        }
        actions={actions}
      />
      <AnalyticsNav />
      <div className="mb-5 flex flex-wrap gap-1.5">
        {tabs.map((t) => <Link key={t.key} href={t.key === "overview" && qs ? `${t.href}?${qs}` : t.href} className={`tab ${tab === t.key ? "active" : ""}`}>{t.label}</Link>)}
      </div>
    </>
  );
}
