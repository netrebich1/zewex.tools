import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { Card, Empty, PageHeader } from "@/components/ui";
import { articlesInWork, errorsLastHour, moderationCounts, sitesFunnel, workerState } from "@/lib/articles/queries";
import { SiteFunnel, FunnelLegend } from "@/components/articles/SiteFunnel";
import { ArticlesBoard } from "@/components/articles/ArticlesBoard";
import { fmtDate } from "@/lib/utils";
import { prisma } from "@/lib/db";

export const dynamic = "force-dynamic";

type RecipeChip = { id: string; number: number | null; name: string; format: string; forCopy: boolean };

/** Номера сценариев для таблицы-очереди: какой номер ставить под какую тематику (просьба владельца 2026-12-02). */
function RecipeNumbers({ recipes }: { recipes: RecipeChip[] }) {
  if (!recipes.length) return null;
  const clean = (n: string) => n.replace(/\s*[·—-]\s*(?:реальные фото|AI[- ]?фото|Article Copy)/gi, "").replace(/\s+AI фото$/i, "").trim();
  const groups: Array<{ title: string; hint: string; items: RecipeChip[] }> = [
    { title: "Реальные фото", hint: "основные статьи", items: recipes.filter((r) => r.format === "REAL_PHOTO" && !r.forCopy) },
    { title: "Мешап (Article Copy)", hint: "из общего банка фото", items: recipes.filter((r) => r.forCopy) },
    { title: "AI-фото", hint: "сгенерированные картинки", items: recipes.filter((r) => r.format !== "REAL_PHOTO" && !r.forCopy) },
  ].filter((g) => g.items.length);
  return (
    <Card title="Номера сценариев" description="Какой номер сценария ставить в таблице под тематику статьи." actions={<Link href="/pinterest/articles/scenarios" className="btn-ghost btn-sm">Все сценарии</Link>}>
      <div className="space-y-3">
        {groups.map((g) => (
          <div key={g.title} className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-medium w-full sm:w-48 shrink-0">{g.title} <span className="help inline">· {g.hint}</span></span>
            {g.items.map((r) => (
              <Link key={r.id} href={`/pinterest/articles/scenarios/${r.id}`} title={r.name} className="inline-flex items-center gap-1.5 rounded-full border border-line px-3 py-1 text-sm hover:bg-black/5">
                <span className="font-semibold tabular-nums">№{r.number}</span>
                <span>{clean(r.name)}</span>
              </Link>
            ))}
          </div>
        ))}
      </div>
    </Card>
  );
}

/** Обзор сервиса «Статьи»: воронка по сайтам, воркер, ошибки за час, модерация, живой список статей в работе. */
export default async function ArticlesHome() {
  const me = await requireUser();
  const sites = await sitesFunnel(me);
  const [worker, errors, mod, inWork, recipes] = await Promise.all([
    workerState(me),
    errorsLastHour(sites.map((s) => s.id)),
    moderationCounts(me),
    articlesInWork(me),
    prisma.artRecipe.findMany({
      where: { isActive: true, number: { not: null } },
      orderBy: { number: "asc" },
      select: { id: true, number: true, name: true, format: true, forCopy: true },
    }),
  ]);
  const active = sites.filter((s) => s.isActive);
  const archived = sites.filter((s) => !s.isActive);

  return (
    <>
      <PageHeader
        title="Статьи"
        subtitle="Статьи-подборки под Pinterest: поиск реальных фото → модерация → текст → публикация в WordPress. Здесь — что происходит по каждому сайту."
        actions={
          <>
            <Link href="/pinterest/articles/moderation/articles" className={`btn-ghost max-sm:!px-3 max-sm:!py-2 max-sm:!text-[13px] max-sm:!rounded-lg ${mod.photos ? "ring-2 ring-warn/40" : ""}`} title="Статьи, которые можно взять на проверку фото (без тех, что сейчас проверяет ИИ)">Модерация фото{mod.photos ? ` (${mod.photos})` : ""}</Link>
            {mod.insufficient > 0 && <Link href="/pinterest/articles/moderation/articles?tab=low" className="btn-ghost max-sm:!px-3 max-sm:!py-2 max-sm:!text-[13px] max-sm:!rounded-lg" title="Статьи с пометкой «Мало фото»: вернуть на модерацию, добрать или закрыть">Мало фото ({mod.insufficient})</Link>}
            <Link href="/pinterest/articles/moderation/articles?tab=review" className={`btn-ghost max-sm:!px-3 max-sm:!py-2 max-sm:!text-[13px] max-sm:!rounded-lg ${mod.articles ? "ring-2 ring-warn/40" : ""}`}>Модерация статей{mod.articles ? ` (${mod.articles})` : ""}</Link>
            <Link href="/pinterest/articles/automation" className="btn-ghost max-sm:!px-3 max-sm:!py-2 max-sm:!text-[13px] max-sm:!rounded-lg" title="Переключатели и лимиты цепочек по всем сайтам, что мешает запуску">Автозапуск всех сайтов</Link>
            <Link href="/pinterest/articles/runs/new" className="btn-brand">Новый запуск</Link>
          </>
        }
      />

      <div className="space-y-5">
        <RecipeNumbers recipes={recipes} />

        <Card title="Сейчас в работе" description="Статьи, которые выполняет воркер, и очередь. Обновляется само.">
          <ArticlesBoard initial={inWork} worker={worker} errorsHour={errors} />
        </Card>

        <Card title="Сайты" description={<FunnelLegend />} actions={<Link href="/pinterest/articles/sites" className="btn-ghost btn-sm">Все сайты и подключение</Link>}>
          {sites.length === 0 ? (
            <Empty title="Сайтов в сервисе нет" hint="Подключите сайт: он берётся из общего раздела «Сайты» (доступ WordPress), а ниша и сценарий задаются здесь." action={<Link href="/pinterest/articles/sites" className="btn-primary">Подключить сайт</Link>} />
          ) : (
            <div className="table-wrap">
              <table className="table">
                <thead><tr><th>Сайт</th><th>Воронка</th><th className="hidden lg:table-cell">Всего / готово</th><th className="hidden md:table-cell">Активность</th><th></th></tr></thead>
                <tbody>
                  {active.map((s) => (
                    <tr key={s.id}>
                      <td className="min-w-[160px]">
                        <Link href={`/pinterest/articles/sites/${s.id}`} className="font-medium hover:underline">{s.name}</Link>
                        <div className="help">{s.teamName}{s.recipeName ? ` · ${s.recipeName}` : " · сценарий не задан"}{!s.hasAccess && <span className="text-warn"> · нет доступа WP</span>}</div>
                      </td>
                      <td><SiteFunnel siteId={s.id} f={s.funnel} /></td>
                      <td className="hidden lg:table-cell text-muted tabular-nums">{s.funnel.total} / {s.funnel.completed}</td>
                      <td className="hidden md:table-cell text-muted whitespace-nowrap">{s.lastAt ? fmtDate(s.lastAt) : "—"}</td>
                      <td className="text-right whitespace-nowrap"><Link href={`/pinterest/articles/runs/new?site=${s.id}`} className="btn-ghost btn-sm">Запуск</Link></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {archived.length > 0 && <p className="help mt-3">В архиве: {archived.map((s) => <Link key={s.id} href={`/pinterest/articles/sites/${s.id}`} className="underline mr-2">{s.name}</Link>)}</p>}
        </Card>
      </div>
    </>
  );
}
