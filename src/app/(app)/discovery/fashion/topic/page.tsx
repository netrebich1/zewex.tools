import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { ActionForm } from "@/components/ActionForm";
import { SubmitButton } from "@/components/ui/SubmitButton";
import { Alert, Card, Empty, Field, PageHeader, sp, type SearchParams } from "@/components/ui";
import { AutoRefresh } from "@/components/blog/AutoRefresh";
import { FashionNav } from "@/components/fashion/FashionNav";
import { ArticlesTable } from "@/components/fashion/ArticlesTable";
import { launchFashionArticles, prepareFashionTopic } from "@/actions/fashion";
import { ALL_TEAMS, BIG_WIDTH, PHOTOS_PER_ARTICLE } from "@/lib/fashion/bank";
import { BASE_PATH } from "@/lib/fashion/query";
import { COST_CAP_USD, DEFAULT_PREP_MODE, ESTIMATE_KNOW_USD, ESTIMATE_PREP_BY_MODE, ESTIMATE_TEXT_USD, MAX_PER_LAUNCH, PREP_LABEL, PREP_MODES } from "@/lib/fashion/article";
import { hasEngine, readTopicConfig } from "@/lib/fashion/topic";
import { VERTICAL_LABEL, isVertical } from "@/lib/fashion/vertical";

export const dynamic = "force-dynamic";

/** Страница темы: украинский ключ, запуск написания (1–3 статьи) и статьи темы. */
export default async function FashionTopicPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const me = await requireUser();
  const q = await searchParams;
  const teamId = sp(q, "team") ?? "";
  const vertical = sp(q, "v") ?? "";
  const core = sp(q, "core") ?? "";
  if (!isVertical(vertical) || !core || !teamId || teamId === ALL_TEAMS) notFound();
  if (me.role !== "ADMIN" && !me.teamIds.includes(teamId)) notFound();
  const [team, topic, cfgRow, articles] = await Promise.all([
    prisma.team.findUnique({ where: { id: teamId }, select: { name: true } }),
    prisma.fashionTopic.findFirst({ where: { teamId, vertical, core } }),
    prisma.fashionTopicConfig.findUnique({ where: { teamId_vertical_core: { teamId, vertical, core } } }),
    prisma.fashionArticle.findMany({ where: { teamId, vertical, core }, orderBy: { seq: "desc" }, select: { id: true, vertical: true, core: true, ukKey: true, seq: true, status: true, step: true, costUsd: true, title: true, error: true, createdAt: true, finishedAt: true } }),
  ]);
  if (!team || !topic) notFound();
  const cfg = readTopicConfig(cfgRow?.config);
  const engine = hasEngine(vertical);
  const done = articles.filter((a) => a.status === "done").length;
  const busy = articles.filter((a) => a.status === "pending" || a.status === "processing").length;
  const left = Math.max(0, Math.floor(topic.photosBig / PHOTOS_PER_ARTICLE) - done - busy);
  const hidden = { team: teamId, v: vertical, core };
  const examples = (Array.isArray(topic.examples) ? topic.examples : []).filter((e): e is string => typeof e === "string");
  const first = ESTIMATE_TEXT_USD + ESTIMATE_PREP_BY_MODE[DEFAULT_PREP_MODE];
  const cents = (usd: number) => (usd * 100).toFixed(1).replace(".", ",");

  return (
    <>
      <FashionNav />
      <AutoRefresh enabled={busy > 0} everyMs={10_000} />
      <PageHeader
        title={core}
        subtitle={`${VERTICAL_LABEL[vertical]} · команда ${team.name}. Примеры ключей: ${examples.join(" · ") || "—"}. Строгих фото ${topic.photosStrict}, из них крупных (от ${BIG_WIDTH} px) ${topic.photosBig}. Готово статей: ${done}, в работе: ${busy}, по фото можно написать ещё: ${left}.`}
        back={{ href: `${BASE_PATH}?team=${teamId}&v=${vertical}`, label: "Банк тем" }}
      />

      {!engine ? (
        <Alert tone="warn">Написание для одежды в работе: её конвейер отличается и пока не перенесён. Тема останется в банке.</Alert>
      ) : !cfg ? (
        <Card title="Шаг 1. Украинский ключ темы" description="Модель переводит английскую тему в украинский главный ключ — так, как его ищут в Google Украины, — и готовит настройку темы. Один вызов, около 10 секунд и меньше цента. Ключ потом можно поправить.">
          <ActionForm action={prepareFashionTopic} hidden={hidden} className="">
            <SubmitButton className="btn-brand" pendingText="Подбираю ключ…">Подобрать украинский ключ</SubmitButton>
          </ActionForm>
        </Card>
      ) : (
        <Card title="Написать статью" description={`Статья: ${PHOTOS_PER_ARTICLE} фото из банка команды (каждое фото берётся один раз), 6 порад и 6 вставок, заголовки с хвостами ключа. В WordPress ничего не публикуется — готовую статью можно открыть и скопировать HTML.`}>
          <ActionForm action={launchFashionArticles} hidden={hidden}>
            <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_180px]">
              <Field label="Украинский главный ключ" hint="Предложен моделью. Если поправить — настройка темы пересоберётся под новый ключ (ещё один короткий вызов модели), подсказки Google соберутся заново.">
                <input name="ukKey" defaultValue={cfgRow?.ukKey ?? cfg.key} className="input" maxLength={150} required />
              </Field>
              <Field label="Сколько статей">
                <select name="count" defaultValue="1" className="input">
                  {Array.from({ length: MAX_PER_LAUNCH }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{n}</option>)}
                </select>
              </Field>
            </div>
            {me.role === "ADMIN" && (
              <Field label="Подготовка статьи" hint="Режим по умолчанию выбран по замеру судей 25.12.2026: самый дешёвый, у которого оценки текста не упали. С карточками из базы (без зрения) статья дешевле, но судьи ставят тексту на балл-два ниже.">
                <select name="prepMode" defaultValue={DEFAULT_PREP_MODE} className="input">
                  {PREP_MODES.map((m) => <option key={m} value={m}>{PREP_LABEL[m]} — около {cents(ESTIMATE_TEXT_USD + ESTIMATE_PREP_BY_MODE[m])} цента за статью</option>)}
                </select>
              </Field>
            )}
            <p className="help">
              Оценка по замеру: текст (автор, проверка, порады, вставки) ≈ ${ESTIMATE_TEXT_USD.toFixed(3)} + подготовка (карточки фото, признаки, план и ключи) ≈ ${ESTIMATE_PREP_BY_MODE[DEFAULT_PREP_MODE].toFixed(3)} — около <b>{cents(first)} цента</b> за статью, три статьи ≈ ${(first * 3).toFixed(2)}.
              Знания по теме (≈ ${ESTIMATE_KNOW_USD.toFixed(3)}) считаются один раз на тему и ложатся на первую статью. Жёсткий потолок — ${COST_CAP_USD.toFixed(2)} на статью: при превышении статья останавливается.
              Деньги списываются только с ключа OpenRouter команды {team.name}.
            </p>
            <div className="text-[13px] text-muted">
              Заголовок начнётся с «{cfg.key_cap} 2027», хвост «{cfg.h1_tail}». Для подсказок Google: {(cfg.seeds ?? []).join(" · ")}.
            </div>
            <SubmitButton className="btn-brand" pendingText="Ставлю в очередь…" confirm="Поставить статьи в очередь? Деньги спишутся с ключа OpenRouter команды.">Написать статью</SubmitButton>
          </ActionForm>
        </Card>
      )}

      <div className="mt-4">
        {articles.length === 0 ? (
          <Empty title="Статей по теме ещё нет" hint="После запуска статья появится здесь: статус, шаг, цена и кнопка «Открыть»." />
        ) : (
          <Card title="Статьи темы">
            <ArticlesTable rows={articles} showTopic={false} />
          </Card>
        )}
      </div>
    </>
  );
}
