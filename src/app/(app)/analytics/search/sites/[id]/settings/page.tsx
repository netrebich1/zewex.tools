import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { requireAnalytics } from "@/lib/analytics/access";
import { loadScSite } from "@/lib/gsc/site";
import { siteOrigin } from "@/lib/gsc/api";
import { fmtDate } from "@/lib/gsc/format";
import { DEFAULT_SITEMAP_PATH } from "@/lib/gsc/types";
import { removeSitemapAction, resyncScSiteAction, toggleSitemapAction } from "@/actions/gsc";
import { SiteHeader } from "@/components/gsc/SiteHeader";
import { AddSitemapForm, SiteSettingsForm } from "@/components/gsc/Forms";
import { SubmitButton } from "@/components/ui/SubmitButton";
import { Badge, Card } from "@/components/ui";

export const dynamic = "force-dynamic";

/** Настройки сайта: имя, метки, страны, карты сайта для проверки индексации, перезагрузка истории. */
export default async function SearchSiteSettings({ params }: { params: Promise<{ id: string }> }) {
  const me = await requireAnalytics();
  const { id } = await params;
  const loaded = await loadScSite(me, id);
  if (!loaded) notFound();
  const { site, allTags } = loaded;
  const maps = await prisma.scSitemap.findMany({ where: { siteId: site.id }, orderBy: { createdAt: "asc" } });
  const origin = siteOrigin(site.siteUrl);

  return (
    <>
      <SiteHeader site={site} tab="settings" allTags={allTags} />
      <Card className="mb-4" title="Сайт"><SiteSettingsForm site={site} /></Card>
      <Card className="mb-4" title="Карты сайта для проверки индексации" description={`Каждый адрес из этих карт проверяется в Google. Если карт нет, берётся ${origin}${DEFAULT_SITEMAP_PATH} (только записи WordPress). Индекс карт (sitemap_index.xml) разворачивается сам.`}>
        <div className="space-y-2 mb-4">
          {maps.map((m) => (
            <div key={m.id} className="flex flex-wrap items-center gap-2 rounded-xl border border-line px-3 py-2">
              <a href={m.url} target="_blank" rel="noreferrer" className={`break-all text-[13.5px] hover:underline ${m.enabled ? "" : "text-muted line-through"}`}>{m.url}</a>
              {!m.enabled && <Badge tone="neutral">выключена</Badge>}
              <span className="ml-auto flex gap-2">
                <form action={toggleSitemapAction}><input type="hidden" name="id" value={m.id} /><SubmitButton className="btn-ghost btn-sm" pendingText="…">{m.enabled ? "Выключить" : "Включить"}</SubmitButton></form>
                <form action={removeSitemapAction}><input type="hidden" name="id" value={m.id} /><SubmitButton className="btn-danger btn-sm" pendingText="…" confirm="Удалить карту из проверки? Уже найденные адреса останутся.">Удалить</SubmitButton></form>
              </span>
            </div>
          ))}
          {!maps.length && <p className="help">Своих карт нет — при проверке будет взята {origin}{DEFAULT_SITEMAP_PATH}.</p>}
        </div>
        <AddSitemapForm siteId={site.id} placeholder={`${origin}/sitemap_index.xml`} />
      </Card>
      <Card title="Данные" description={`Последняя загрузка цифр: ${fmtDate(site.lastSyncAt, true)}. Топ запросов и страниц: ${fmtDate(site.topsAt, true)}.`}>
        <form action={resyncScSiteAction}><input type="hidden" name="id" value={site.id} /><SubmitButton className="btn-ghost btn-sm" pendingText="Ставим…" confirm="Загрузить всю историю сайта (16 месяцев) заново?">Загрузить историю заново</SubmitButton></form>
      </Card>
    </>
  );
}
