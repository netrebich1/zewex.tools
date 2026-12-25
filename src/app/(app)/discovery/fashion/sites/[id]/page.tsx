import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { Alert, Card, Empty, PageHeader, sp, type SearchParams } from "@/components/ui";
import { AutoRefresh } from "@/components/blog/AutoRefresh";
import { FashionNav } from "@/components/fashion/FashionNav";
import { RunsTable } from "@/components/fashion/RunsTable";
import { ArticlesTable, ARTICLE_ROW_SELECT } from "@/components/fashion/ArticlesTable";
import { usd4 } from "@/lib/fashion/costs";
import { BANK_PATH, newRunPath, teamPath } from "@/lib/fashion/query";
import { canTeam, siteStats, teamSite } from "@/lib/fashion/runs";
import { ART_TYPES, ensureSite, readCatMap, readCats, readUrls } from "@/lib/fashion/site";
import { ActionForm } from "@/components/ActionForm";
import { SubmitButton } from "@/components/ui/SubmitButton";
import { refreshFashionSite, relinkFashionSite, saveFashionSiteMap } from "@/actions/fashion";

export const dynamic = "force-dynamic";

/** Сайт в генераторе: его прогоны, готовые статьи и расход. */
export default async function FashionSitePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<SearchParams> }) {
  const me = await requireUser();
  const { id } = await params;
  const q = await searchParams;
  let teamId = sp(q, "team") ?? "";
  if (!teamId) teamId = (await prisma.siteAccess.findUnique({ where: { id }, select: { teamId: true } }))?.teamId ?? "";
  if (!teamId || !canTeam(me, teamId)) notFound();
  const site = await teamSite(me, teamId, id);
  if (!site) notFound();
  const [team, runs, stats, articles] = await Promise.all([
    prisma.team.findUnique({ where: { id: teamId }, select: { name: true } }),
    prisma.fashionRun.findMany({ where: { teamId, siteId: id }, orderBy: { createdAt: "desc" }, take: 200 }),
    siteStats(teamId),
    prisma.fashionArticle.findMany({ where: { teamId, siteId: id, status: "done" }, orderBy: { finishedAt: "desc" }, take: 100, select: ARTICLE_ROW_SELECT }),
  ]);
  // Рубрики сайта и раскладка «тип статьи → рубрика»: при первом открытии читаются с сайта (на сайте ничего не меняется).
  const fsite = site.ready && !site.blocked ? await ensureSite(id) : null;
  const cats = readCats(fsite?.categories), catMap = readCatMap(fsite?.catMap), urlCount = readUrls(fsite?.urls).length;
  const linkCount = await prisma.fashionLink.count({ where: { siteId: id } });
  const st = stats.get(id);
  const busy = runs.some((r) => r.status === "running");

  return (
    <>
      <FashionNav />
      <AutoRefresh enabled={busy} everyMs={15_000} />
      <PageHeader
        title={site.name}
        subtitle={`Команда ${team?.name ?? "—"}. Прогонов: ${st?.runs ?? 0}, статей готово: ${st?.done ?? 0} из ${st?.articles ?? 0}, на сайте: ${st?.uploaded ?? 0} (опубликовано ${st?.published ?? 0}). Расход на статьи под Google для сайта: ${usd4(st?.costUsd ?? 0)}.`}
        back={{ href: teamPath(teamId), label: "Сайты команды" }}
        actions={
          <>
            <Link href={`${BANK_PATH}?team=${teamId}&site=${id}`} className="btn-ghost">Банк тем для сайта</Link>
            {!site.blocked && <Link href={newRunPath({ team: teamId, site: id })} className="btn-brand">Новый прогон</Link>}
          </>
        }
      />
      {site.blocked && <div className="mb-4"><Alert tone="danger">Сайт закрыт для генератора (слово владельца): прогоны и выгрузка для него не запускаются.</Alert></div>}
      {!site.ready && <div className="mb-4"><Alert tone="warn">У сайта не заполнены логин и Application Password в разделе «Сайты»: писать статьи можно, выгрузить на сайт — нет.</Alert></div>}

      {site.ready && !site.blocked && (
        <div className="mb-4">
          <Card title="Рубрики сайта и перелинковка" description={`Рубрик на сайте: ${cats.length}${fsite?.catsAt ? ` (прочитаны ${fsite.catsAt.toLocaleString("ru-RU", { dateStyle: "short", timeStyle: "short" })})` : ""}. Записей сайта в списке адресов: ${urlCount}. Внутренних ссылок между статьями генератора: ${linkCount}. Новые рубрики генератор не создаёт — статья уходит в существующую рубрику по этой раскладке.`}>
            {fsite?.catsError && <div className="mb-3"><Alert tone="warn">Рубрики не прочитаны: {fsite.catsError}</Alert></div>}
            <ActionForm action={saveFashionSiteMap} hidden={{ team: teamId, site: id }}>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {ART_TYPES.map((t) => (
                  <label key={t.key} className="flex flex-col gap-1 text-[13px]">
                    <span className="text-muted">{t.label}{t.hint ? ` — ${t.hint}` : ""}</span>
                    <select name={`cat:${t.key}`} defaultValue={String(catMap[t.key] ?? "")} className="input">
                      <option value="">{t.key === "outfits:outer" ? "— как вся одежда —" : "— рубрика сайта по умолчанию —"}</option>
                      {cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                    </select>
                  </label>
                ))}
              </div>
              <label className="mt-3 flex items-center gap-2 text-[13px]"><input type="checkbox" name="themeToc" defaultChecked={!!fsite?.themeToc} /> Тема сайта сама строит оглавление и нумерует заголовки (своё оглавление и номера в текст не ставим)</label>
              <div className="mt-3 flex flex-wrap items-center gap-3">
                <SubmitButton className="btn-primary btn-sm" pendingText="Сохраняю…">Сохранить раскладку</SubmitButton>
                <span className="help">{fsite?.mapManual ? "Раскладка поправлена руками: «Обновить» её не перезапишет." : "Раскладка подобрана автоматически по названиям рубрик — проверьте и при необходимости поправьте."}</span>
              </div>
            </ActionForm>
            <div className="mt-4 flex flex-wrap items-start gap-3 border-t border-line pt-4">
              <ActionForm action={refreshFashionSite} hidden={{ team: teamId, site: id }}>
                <SubmitButton className="btn-ghost btn-sm" pendingText="Читаю сайт…">Обновить рубрики и адреса с сайта</SubmitButton>
              </ActionForm>
              <ActionForm action={relinkFashionSite} hidden={{ team: teamId, site: id }}>
                <SubmitButton className="btn-ghost btn-sm" pendingText="Проставляю ссылки…" confirm="Проставить внутренние ссылки в опубликованных статьях сайта, где их меньше двух? Записи на сайте будут обновлены. Это делается и само — когда очередь выгрузки сайта пустеет.">Проставить ссылки в опубликованных</SubmitButton>
              </ActionForm>
            </div>
            <p className="help mt-3">Перелинковка: каждая статья при публикации получает 2–3 ссылки на близкие по теме статьи этого же сайта (анкор — фраза с ключом той статьи); когда пачка выгружена, ранние статьи пачки дополучают ссылки на поздние.</p>
          </Card>
        </div>
      )}

      {runs.length === 0 ? (
        <Empty title="Прогонов для сайта ещё нет" hint="Нажмите «Новый прогон»: тематика → темы из банка → украинские ключи → оценка цены → запуск." />
      ) : (
        <Card title="Прогоны сайта">
          <RunsTable rows={runs} />
        </Card>
      )}

      {articles.length > 0 && (
        <div className="mt-4">
          <Card title={`Готовые статьи сайта${articles.length === 100 ? " (последние 100)" : ""}`} description="Цена и её разбивка — напротив статьи. Выгрузка на сайт — кнопками в прогоне.">
            <ArticlesTable rows={articles} />
          </Card>
        </div>
      )}
    </>
  );
}
