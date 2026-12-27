import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { ActionForm } from "@/components/ActionForm";
import { SubmitButton } from "@/components/ui/SubmitButton";
import { Alert, Badge, Card, PageHeader } from "@/components/ui";
import { AutoRefresh } from "@/components/blog/AutoRefresh";
import { CopyButton } from "@/components/news/CopyButton";
import { FashionNav } from "@/components/fashion/FashionNav";
import { PubBadge, StatusBadge } from "@/components/fashion/ArticlesTable";
import { releaseFashionPhotos, retryFashionArticle } from "@/actions/fashion";
import { COST_CAP_USD, PREP_LABEL, STEP_LABEL, prepModeOf, readData, readSteps, stepPos, type StepKey } from "@/lib/fashion/article";
import { isQ3 } from "@/lib/fashion/q3/data";
import { articlePage } from "@/lib/fashion/html";
import { COST_GROUPS, groupCosts, usd4 } from "@/lib/fashion/costs";
import { wpEditUrl } from "@/lib/fashion/publish";
import { articlesPath, runPath } from "@/lib/fashion/query";
import type { SeoReport } from "@/lib/fashion/seo";
import { VERTICAL_LABEL, isVertical } from "@/lib/fashion/vertical";
import { fmtDate } from "@/lib/utils";

export const dynamic = "force-dynamic";

const INS_LABEL: Record<string, string> = {
  say_to_master: "что сказать мастеру", upkeep: "как носится", expert: "совет эксперта", not_for: "кому не подойдёт", substitute: "замена",
  myth_reality: "миф и правда", checklist: "проверка", celeb: "кто носил", runway: "откуда тренд", care: "уход", price: "цена",
};

function Metric({ label, value, ok }: { label: string; value: string; ok?: boolean }) {
  return (
    <div className="rounded-xl border border-line px-3 py-2.5">
      <div className="text-[12.5px] text-muted">{label}</div>
      <div className="mt-0.5 flex items-center gap-2 text-[15px] font-semibold tabular-nums">
        {value}
        {ok != null && <Badge tone={ok ? "ok" : "warn"}>{ok ? "да" : "нет"}</Badge>}
      </div>
    </div>
  );
}

/** Статья генератора: шаги с ценой, SEO-метрики, предпросмотр и «Скопировать HTML». */
export default async function FashionArticlePage({ params }: { params: Promise<{ id: string }> }) {
  const me = await requireUser();
  const { id } = await params;
  const a = await prisma.fashionArticle.findUnique({ where: { id } });
  if (!a || (me.role !== "ADMIN" && !me.teamIds.includes(a.teamId))) notFound();
  const [team, run, site] = await Promise.all([
    prisma.team.findUnique({ where: { id: a.teamId }, select: { name: true } }),
    a.runId ? prisma.fashionRun.findUnique({ where: { id: a.runId }, select: { id: true, name: true, siteName: true } }) : null,
    a.siteId ? prisma.siteAccess.findUnique({ where: { id: a.siteId }, select: { baseUrl: true } }) : null,
  ]);
  const steps = readSteps(a.steps);
  const data = readData(a.data);
  const q3 = isQ3(data);
  const seo = q3 ? null : (a.seo as unknown as SeoReport | null);
  // Статья нового состава: вместо SEO-отчёта — метатеги и состав (q3/html.ts: q3Report).
  const q3r = q3 && a.seo && typeof a.seo === "object" && !Array.isArray(a.seo) ? (a.seo as Record<string, unknown>) : null;
  const txt = (v: unknown) => String(v ?? "");
  const busy = a.status === "pending" || a.status === "processing";
  const title = a.title || `«${a.ukKey}», статья ${a.seq}`;
  const groups = groupCosts(steps);
  const sec = steps.reduce((x, s) => x + s.sec, 0);

  return (
    <>
      <FashionNav />
      <AutoRefresh enabled={busy} everyMs={8_000} />
      <PageHeader
        title={title}
        subtitle={<>{isVertical(a.vertical) ? VERTICAL_LABEL[a.vertical] : a.vertical} · тема «{a.core}» · ключ «{a.ukKey}» · статья № {a.seq} по теме · команда {team?.name ?? "—"} · сайт {run?.siteName ?? "не задан (статья написана до прогонов)"} · создана {fmtDate(a.createdAt)}</>}
        back={run ? { href: runPath(run.id), label: "Прогон" } : { href: articlesPath(a.teamId, "none"), label: "Статьи без сайта" }}
        actions={a.html ? (
          <>
            <CopyButton text={a.html} label="Скопировать HTML" className="btn-brand" />
            <a href={`/api/fashion/article/${a.id}`} target="_blank" rel="noopener" className="btn-ghost">Открыть на всю вкладку</a>
            <a href={`/api/fashion/article/${a.id}?wp=1`} target="_blank" rel="noopener" className="btn-ghost">Предпросмотр выгрузки</a>
          </>
        ) : undefined}
      />

      <Card>
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-[14px]">
          <StatusBadge status={a.status} step={a.step} />
          <span>Цена: <b className="tabular-nums">{usd4(a.costUsd)}</b> <span className="text-muted">(потолок на статью ${COST_CAP_USD.toFixed(2)})</span></span>
          <PubBadge row={a} editUrl={a.wpPostId && site ? wpEditUrl(site.baseUrl, a.wpPostId) : undefined} />
          <span className="text-muted">{q3 ? "Состав: новый (справка темы, план, текст, вычитка)" : `Подготовка: ${PREP_LABEL[prepModeOf(data)]}`}</span>
          {sec > 0 && <span className="text-muted">Время шагов: {Math.floor(sec / 60)} мин {sec % 60} с</span>}
          {a.finishedAt && <span className="text-muted">Закончена {fmtDate(a.finishedAt)}</span>}
        </div>
        <p className="help mt-3">
          На что ушло: {COST_GROUPS.filter((g) => groups[g.key] > 0).map((g) => `${g.label} ${usd4(groups[g.key])}`).join(" · ") || "расходов пока нет"}.
          {a.runId ? (q3 ? " Справка темы — разовый расход темы, он записан на прогон, а не на статью." : " Знания темы — разовый расход темы, он записан на прогон, а не на статью.") : ""}
        </p>
        {a.error && <div className="mt-3"><Alert tone={a.status === "error" || a.status === "stopped" ? "danger" : "warn"}>{a.error}</Alert></div>}
        {(a.status === "error" || a.status === "stopped") && (
          <div className="mt-3 flex flex-wrap items-start gap-3">
            <ActionForm action={retryFashionArticle} hidden={{ id: a.id }}>
              <SubmitButton className="btn-primary btn-sm" pendingText="Ставлю в очередь…">Повторить с этого шага</SubmitButton>
            </ActionForm>
            {!a.wpPostId && (data.photos?.length ?? 0) > 0 && (
              <ActionForm action={releaseFashionPhotos} hidden={{ id: a.id }}>
                <SubmitButton className="btn-ghost btn-sm" pendingText="Освобождаю…">Освободить фото ({data.photos?.length})</SubmitButton>
              </ActionForm>
            )}
          </div>
        )}
        {(a.status === "error" || a.status === "stopped") && <p className="help mt-2">Фото недописанной статьи заняты, пока она не дописана. Через сутки они освобождаются сами.</p>}
        {busy && <p className="help mt-3">{q3 ? "Статья нового состава пишется 8–15 минут (первая статья темы дольше: пишется справка темы)." : "Статья пишется 4–6 минут."} Страница обновляется сама.</p>}
      </Card>

      {seo && (
        <div className="mt-4">
          <Card title="SEO и состав статьи" description={`Главный ключ: «${seo.main}». Слова сравниваются с учётом падежей.`}>
            <div className="grid gap-2 sm:grid-cols-3 lg:grid-cols-4">
              <Metric label="Секций с фото" value={String(seo.sections)} ok={seo.sections === 20} />
              <Metric label="Порад" value={String(seo.tips)} ok={seo.tips === 6} />
              <Metric label="Вставок" value={String(seo.inserts)} ok={seo.inserts === 6} />
              <Metric label="Слов в тексте" value={seo.words.toLocaleString("ru-RU")} />
              <Metric label="Ключ в заголовке H1" value="" ok={seo.inH1} />
              <Metric label="Ключ в первых 100 словах" value="" ok={seo.inFirst100} />
              <Metric label="Ключ в тексте, раз" value={`${seo.mainCount} (${seo.per150} на 150 слов)`} />
              <Metric label="Заголовков с хвостом" value={`${seo.h2WithTail} из ${seo.sections}`} />
              <Metric label="Хвостов вошло в текст" value={`${seo.tailsUsed} из ${seo.tailsTotal}`} />
              <Metric label="Alt с ключом" value={`${seo.altWithKey} из ${seo.sections}`} />
            </div>
            <p className="help mt-3">
              Вставки: {Object.entries(seo.insertTypes).map(([k, v]) => `${INS_LABEL[k] ?? k} ${v}`).join(", ") || "нет"}.
              {" "}{seo.empty.length ? <span className="text-danger">Пустые поля: {seo.empty.join("; ")}.</span> : "Пустых полей нет."}
            </p>
            {data.keys?.clean?.length ? <p className="help mt-1">Хвосты ключа (из подсказок Google): {data.keys.clean.join(" · ")}</p> : null}
          </Card>
        </div>
      )}

      {q3r && (
        <div className="mt-4">
          <Card title="Метатеги и состав статьи" description={`Главный ключ: «${txt(q3r.main)}».`}>
            <div className="grid gap-2 sm:grid-cols-3 lg:grid-cols-4">
              <Metric label="Фото" value={txt(q3r.photos)} />
              <Metric label="Слов в тексте" value={Number(q3r.words ?? 0).toLocaleString("ru-RU")} />
              <Metric label="Разделов (H2)" value={txt(q3r.sections)} />
              <Metric label="Вопросов и ответов" value={txt(q3r.faq)} />
              <Metric label="Ключ в заголовке H1" value="" ok={!!q3r.inH1} />
              <Metric label="Блок «Коротко»" value="" ok={!!q3r.summary} />
              <Metric label="Фактов с источником" value={txt(q3r.facts)} />
              <Metric label="Ссылок на соседние статьи" value={txt(q3r.links)} />
            </div>
            <div className="help mt-3 space-y-1">
              <p><b>Заголовок для поиска:</b> {txt(q3r.seoTitle) || "—"} <span className="text-muted">({txt(q3r.seoTitle).length} зн.)</span></p>
              <p><b>Описание для поиска:</b> {txt(q3r.seoDesc) || "—"} <span className="text-muted">({txt(q3r.seoDesc).length} зн.)</span></p>
              <p><b>Карточка для Discover и соцсетей:</b> {txt(q3r.ogTitle) || "—"} — {txt(q3r.ogDesc)}</p>
              {Number(q3r.noAlt ?? 0) > 0 ? <p className="text-danger">Фото без alt: {txt(q3r.noAlt)}.</p> : null}
            </div>
            {data.keys?.clean?.length ? <p className="help mt-2">Поисковые фразы темы (из подсказок Google): {data.keys.clean.join(" · ")}</p> : null}
          </Card>
        </div>
      )}

      {steps.length > 0 && (
        <div className="mt-4">
          <Card title="Шаги и цена">
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr><th>Шаг</th><th className="col-md">Модель</th><th>Цена</th><th className="col-sm">Время</th><th className="col-md">Что получилось</th></tr>
                </thead>
                <tbody>
                  {steps.map((s, i) => (
                    <tr key={i}>
                      <td className="whitespace-nowrap">{stepPos(s.step, steps.map((x) => x.step)).n + 1}. {STEP_LABEL[s.step as StepKey] ?? s.step}</td>
                      <td className="col-md text-muted">{s.model.replace("openai/", "") || "—"}</td>
                      <td className="tabular-nums">${s.cost.toFixed(4)}</td>
                      <td className="col-sm tabular-nums">{s.sec} с</td>
                      <td className="col-md"><span className="help line-clamp-2">{s.note}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}

      {a.html && (
        <div className="mt-4">
          <Card title="Предпросмотр" description="Так статья выглядит целиком. Фото грузятся с наших сайтов по адресу, на портале не хранятся.">
            <iframe sandbox="allow-popups allow-popups-to-escape-sandbox" srcDoc={articlePage(title, a.html)} className="h-[85vh] w-full rounded-lg border border-line bg-white" title="Предпросмотр статьи" />
          </Card>
        </div>
      )}
    </>
  );
}
