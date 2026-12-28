import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { ActionForm } from "@/components/ActionForm";
import { SubmitButton } from "@/components/ui/SubmitButton";
import { Alert, Card, Empty, PageHeader } from "@/components/ui";
import { AutoRefresh } from "@/components/blog/AutoRefresh";
import { FashionNav } from "@/components/fashion/FashionNav";
import { RunStatus } from "@/components/fashion/RunsTable";
import { UploadButtons } from "@/components/fashion/UploadButtons";
import { PhotoSheet, type SheetArticle } from "@/components/fashion/PhotoSheet";
import { GATE_ON } from "@/lib/fashion/gate";
import { ArticlesTable, ARTICLE_ROW_SELECT } from "@/components/fashion/ArticlesTable";
import { loadRunCategories, resumeFashionRun, stopFashionRun, uploadFashionRun } from "@/actions/fashion";
import { PREP_LABEL, isPrepMode, readSteps } from "@/lib/fashion/article";
import { COST_GROUPS, addGroups, emptyGroups, groupCosts, groupsTotal, usd4 } from "@/lib/fashion/costs";
import { siteCategories } from "@/lib/fashion/publish";
import { sitePath } from "@/lib/fashion/query";
import { readRunTopics, runFor, teamSite } from "@/lib/fashion/runs";
import { VERTICAL_LABEL, isVertical } from "@/lib/fashion/vertical";
import { fmtDate } from "@/lib/utils";

export const dynamic = "force-dynamic";

/** Прогон: статус и кнопки, расход (итого, средняя цена, разбивка, разовые расходы тем), выгрузка на сайт, статьи с ценой напротив. */
export default async function FashionRunPage({ params }: { params: Promise<{ id: string }> }) {
  const me = await requireUser();
  const { id } = await params;
  const run = await runFor(me, id);
  if (!run) notFound();
  const [team, site, rows, user, cats] = await Promise.all([
    prisma.team.findUnique({ where: { id: run.teamId }, select: { name: true } }),
    teamSite(me, run.teamId, run.siteId),
    prisma.fashionArticle.findMany({ where: { runId: run.id }, orderBy: [{ createdAt: "asc" }, { seq: "asc" }], select: ARTICLE_ROW_SELECT }),
    prisma.user.findUnique({ where: { id: run.createdById }, select: { name: true, email: true } }),
    siteCategories(run.siteId, { cacheOnly: true }),
  ]);
  const topics = readRunTopics(run.topics);
  // Лист фото: из данных статей берём только адреса фото (сами данные статьи большие).
  const sheetRows = await prisma.$queryRaw<Array<{ id: string; core: string; title: string; pubState: string | null; urls: unknown }>>`
    SELECT id, core, title, pubState, JSON_EXTRACT(data, '$.photos[*].url') AS urls FROM FashionArticle
    WHERE runId = ${run.id} AND JSON_LENGTH(data, '$.photos') > 0 ORDER BY createdAt, seq`;
  const sheetArticles: SheetArticle[] = sheetRows.map((r) => {
    let u: unknown = r.urls;
    if (typeof u === "string") { try { u = JSON.parse(u); } catch { u = []; } }
    return { id: r.id, core: r.core, title: r.title, pubState: r.pubState, urls: Array.isArray(u) ? u.map(String).filter((x) => /^https?:\/\//.test(x)) : [] };
  });
  const gateRows = await prisma.fashionTopicConfig.findMany({ where: { teamId: run.teamId, vertical: run.vertical, core: { in: topics.map((t) => t.core) } }, select: { core: true, photosOkAt: true, photosOkById: true } });
  const gateUsers = await prisma.user.findMany({ where: { id: { in: gateRows.map((g) => g.photosOkById ?? "").filter(Boolean) } }, select: { id: true, name: true, email: true } });
  const sheetTopics = topics.map((t) => {
    const g = gateRows.find((x) => x.core === t.core);
    const u = gateUsers.find((x) => x.id === g?.photosOkById);
    return { core: t.core, ukKey: t.ukKey, okAt: g?.photosOkAt ?? null, okBy: u?.name || u?.email || "" };
  });
  const groups = rows.reduce((g, r) => addGroups(g, groupCosts(readSteps(r.steps))), emptyGroups());
  const articlesUsd = rows.reduce((s, r) => s + r.costUsd, 0);
  const inGroups = groupsTotal(groups);
  const done = rows.filter((r) => r.status === "done");
  const doneUsd = done.reduce((s, r) => s + r.costUsd, 0);
  const writing = rows.filter((r) => r.status === "pending" || r.status === "processing").length;
  const publishing = rows.some((r) => r.pubState === "queued" || r.pubState === "working");
  const noPost = done.filter((r) => !r.pubState || r.pubState === "error").length;
  const drafts = rows.filter((r) => r.pubState === "draft").length;
  // Отложенная публикация: запись уже на сайте со статусом «запланировано» и выйдет в свою дату.
  const scheduled = rows.filter((r) => r.pubState === "scheduled").length;
  const active = run.status === "running" || run.status === "paused";
  const hidden = { id: run.id };

  return (
    <>
      <FashionNav />
      <AutoRefresh enabled={run.status === "running" || publishing} everyMs={8_000} />
      <PageHeader
        title={run.name || "Прогон"}
        subtitle={<>Сайт {run.siteName} · {isVertical(run.vertical) ? VERTICAL_LABEL[run.vertical] : run.vertical} · язык: украинский · команда {team?.name ?? "—"} · запустил {user?.name || user?.email || "—"} {fmtDate(run.createdAt)}{isPrepMode(run.prepMode) ? <> · подготовка: {PREP_LABEL[run.prepMode]}</> : null}</>}
        back={{ href: sitePath(run.teamId, run.siteId), label: `Сайт ${run.siteName}` }}
      />

      <Card>
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-[14px]">
          <RunStatus status={run.status} />
          <span>Статей: <b className="tabular-nums">{run.done}</b> готово из {run.total}{writing > 0 && <span className="text-muted"> · пишется и в очереди {writing}</span>}{run.failed > 0 && <span className="text-danger"> · ошибок {run.failed}</span>}</span>
          <span>На сайте: <b className="tabular-nums">{run.uploaded}</b> <span className="text-muted">(опубликовано {run.published}{scheduled ? `, запланировано ${scheduled}` : ""})</span></span>
          <span>Расход: <b className="tabular-nums">{usd4(run.costUsd)}</b> <span className="text-muted">из потолка ${run.costCapUsd.toFixed(2)} (оценка ${run.estimateUsd.toFixed(2)})</span></span>
          {run.finishedAt && <span className="text-muted">Закончен {fmtDate(run.finishedAt)}</span>}
        </div>
        {run.status === "paused" && <div className="mt-3"><Alert tone="warn">Прогон на паузе: {run.pauseReason ?? "причина не записана"}</Alert></div>}
        {run.status === "stopped" && <div className="mt-3"><Alert tone="neutral">Прогон остановлен кнопкой. Готовые статьи остались; недописанные можно дописать кнопкой «Продолжить».</Alert></div>}
        <div className="mt-3 flex flex-wrap items-end gap-3">
          {active && (
            <ActionForm action={stopFashionRun} hidden={hidden} className="">
              <SubmitButton className="btn-danger btn-sm" pendingText="Останавливаю…" confirm="Остановить прогон? Статьи в очереди будут сняты, пишущиеся остановятся после текущего шага. Готовые статьи останутся.">Остановить прогон</SubmitButton>
            </ActionForm>
          )}
          {(run.status === "paused" || run.status === "stopped") && (
            <ActionForm action={resumeFashionRun} hidden={hidden} className="flex flex-wrap items-end gap-2">
              <label className="flex flex-col gap-1 text-[13px]">
                <span className="text-muted">Потолок расхода, $</span>
                <input name="cap" defaultValue={run.costCapUsd.toFixed(2)} inputMode="decimal" className="input !w-[110px]" />
              </label>
              <SubmitButton className="btn-primary btn-sm" pendingText="Продолжаю…" confirm="Продолжить прогон? Недописанные статьи вернутся в очередь, деньги спишутся с ключа OpenRouter команды.">Продолжить</SubmitButton>
            </ActionForm>
          )}
        </div>
        <p className="help mt-3">Темы прогона: {topics.map((t) => `${t.ukKey} × ${t.count}`).join(" · ") || "—"}</p>
      </Card>

      <div className="mt-4">
        <Card title="Расходы прогона" description="Прогон = сумма статей + разовые расходы тем. Статья = сумма её шагов (шаги раскрываются по клику на сумму в таблице ниже).">
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>На что</th><th>Сумма</th><th className="col-sm">На готовую статью</th></tr></thead>
              <tbody>
                {COST_GROUPS.filter((g) => g.key !== "know" || groups.know > 0).map((g) => (
                  <tr key={g.key}><td>{g.label}</td><td className="tabular-nums">{usd4(groups[g.key])}</td><td className="col-sm tabular-nums text-muted">{done.length ? usd4(groups[g.key] / rows.filter((r) => r.costUsd > 0).length) : "—"}</td></tr>
                ))}
                {Math.abs(articlesUsd - inGroups) > 0.00005 && <tr><td>Прочие шаги статей</td><td className="tabular-nums">{usd4(articlesUsd - inGroups)}</td><td className="col-sm"></td></tr>}
                <tr><td className="font-semibold">Статьи всего ({rows.length})</td><td className="tabular-nums font-semibold">{usd4(articlesUsd)}</td><td className="col-sm tabular-nums">{done.length ? <>средняя цена готовой статьи <b>{usd4(doneUsd / done.length)}</b></> : "—"}</td></tr>
                <tr><td>Разовые расходы тем: знания темы</td><td className="tabular-nums">{usd4(run.knowCostUsd)}</td><td className="col-sm text-muted">один раз на тему, следующие прогоны темы не платят</td></tr>
                <tr><td>Разовые расходы тем: настройка украинского ключа</td><td className="tabular-nums">{usd4(run.setupCostUsd)}</td><td className="col-sm text-muted">один раз на тему и при правке ключа</td></tr>
                <tr><td>Разовые расходы тем: подсказки Google</td><td className="tabular-nums">{usd4(0)}</td><td className="col-sm text-muted">бесплатно</td></tr>
                <tr><td className="font-semibold">Итого по прогону</td><td className="tabular-nums font-semibold">{usd4(articlesUsd + run.topicCostUsd)}</td><td className="col-sm tabular-nums text-muted">{done.length ? <>с разовыми расходами на готовую статью {usd4((articlesUsd + run.topicCostUsd) / done.length)}</> : ""}</td></tr>
              </tbody>
            </table>
          </div>
        </Card>
      </div>

      <div className="mt-4">
        <Card title="Фото статей и допуск тем" description="Все фото каждой статьи, как они встанут в статью. Посмотрите, по теме ли они, и допустите тему — после этого её статьи публикуются.">
          <PhotoSheet runId={run.id} topics={sheetTopics} articles={sheetArticles} gateOn={GATE_ON} />
        </Card>
      </div>

      <div className="mt-4">
        <Card title="Выгрузка на сайт" description={`Сначала статьи пишутся и лежат на портале. «Выгрузить черновики» кладёт их на ${run.siteName} черновиками: 20 фото и обложка-коллаж в медиатеку, запись с заголовком, рубрикой и миниатюрой. «Опубликовать» — отдельное действие.`}>
          {site?.blocked ? <Alert tone="danger">Сайт закрыт для генератора (слово владельца): выгрузка недоступна.</Alert> : !site?.ready ? <Alert tone="warn">У сайта не заполнены логин и Application Password в разделе «Сайты»: выгрузка недоступна.</Alert> : (
            <>
              <ActionForm action={uploadFashionRun} hidden={hidden} className="flex flex-wrap items-end gap-3">
                <label className="flex flex-col gap-1 text-[13px]">
                  <span className="text-muted">Рубрика сайта (только из существующих)</span>
                  <select name="category" defaultValue={run.wpCategoryId ? String(run.wpCategoryId) : ""} className="input sm:!w-[280px]">
                    <option value="">— рубрика по умолчанию сайта —</option>
                    {run.wpCategoryId && !cats.list.some((c) => c.id === run.wpCategoryId) && <option value={String(run.wpCategoryId)}>{run.wpCategoryName ?? `id ${run.wpCategoryId}`}</option>}
                    {cats.list.map((c) => <option key={c.id} value={String(c.id)}>{c.name}</option>)}
                  </select>
                </label>
                <UploadButtons siteName={run.siteName} noPost={noPost} drafts={drafts} />
              </ActionForm>
              <ActionForm action={loadRunCategories} hidden={hidden} className="mt-3">
                <SubmitButton className="btn-ghost btn-sm" pendingText="Читаю рубрики…">{cats.list.length ? "Обновить список рубрик с сайта" : "Прочитать рубрики сайта"}</SubmitButton>
              </ActionForm>
              <p className="help mt-2">Рубрик в списке: {cats.list.length}{cats.list.length ? (cats.source === "cache" ? " (из кэша сервиса «Статьи»)" : " (прочитаны с сайта)") : " — нажмите «Прочитать рубрики сайта»"}. Новые рубрики не создаются. Что именно уйдёт на сайт, видно в статье: «Предпросмотр выгрузки».</p>
            </>
          )}
        </Card>
      </div>

      <div className="mt-4">
        {rows.length === 0 ? <Empty title="В прогоне нет статей" /> : (
          <Card title="Статьи прогона" description="Расход — напротив статьи, по группам шагов. Клик по сумме раскрывает все шаги с ценой.">
            <ArticlesTable rows={rows} editBase={site?.baseUrl} />
          </Card>
        )}
      </div>
    </>
  );
}
