import { keysOf } from "@/lib/fashion/keys";
import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { Alert, Card, Empty, PageHeader, sp, type SearchParams } from "@/components/ui";
import { FashionNav } from "@/components/fashion/FashionNav";
import { RunWizard, type WizardTopic } from "@/components/fashion/RunWizard";
import { PHOTOS_PER_ARTICLE } from "@/lib/fashion/bank";
import { DEFAULT_PREP_MODE, ESTIMATE_KNOW_USD, ESTIMATE_META_USD, ESTIMATE_PREP_BY_MODE, ESTIMATE_TEXT_USD } from "@/lib/fashion/article";
import { sitePath, siteTeams, teamPath } from "@/lib/fashion/query";
import { CAP_FACTOR, MAX_RUN_ARTICLES, MAX_RUN_TOPICS, RUN_LANGS, teamSites, topicLeft, topicUsage } from "@/lib/fashion/runs";
import { hasEngine } from "@/lib/fashion/topic";
import { featureFree, featureLeft, featureTopicRows } from "@/lib/fashion/features";
import { VERTICALS, VERTICAL_LABEL, isVertical } from "@/lib/fashion/vertical";

export const dynamic = "force-dynamic";
const MAX_TOPICS_SHOWN = 2000;

/** Новый прогон: сайт → тематика и язык → темы из банка → украинские ключи → оценка цены → запуск. */
export default async function NewFashionRunPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const me = await requireUser();
  const q = await searchParams;
  const { teams, owners } = await siteTeams(me);
  const teamId = teams.find((t) => t.id === sp(q, "team"))?.id ?? teams[0]?.id ?? "";
  const sites = teamId ? (await teamSites(me, teamId)).filter((s) => !s.blocked) : [];
  const site = sites.find((s) => s.id === sp(q, "site")) ?? null;
  const v = sp(q, "v");
  const ready = VERTICALS.filter((x) => hasEngine(x));
  const vertical = isVertical(v) && hasEngine(v) ? v : ready[0];
  const lang = RUN_LANGS.find((l) => l.code === sp(q, "lang") && l.ready)?.code ?? "uk";

  // Откуда темы: из банка (ключи, под которыми фото публиковались) или по разбору фото (запросы страны, FashionFeatureTopic).
  const byPhoto = sp(q, "src") === "photo";
  let topics: WizardTopic[] = [];
  if (site && vertical && byPhoto) {
    const [rows, usage, cfgs] = await Promise.all([
      featureTopicRows(teamId, lang, vertical),
      topicUsage(teamId, vertical, site.id, lang),
      prisma.fashionTopicConfig.findMany({ where: { teamId, vertical, core: { startsWith: "f:" } }, select: { core: true, ukKey: true, know: true } }),
    ]);
    const free = await featureFree(teamId, lang, vertical, rows.map((r) => r.core));
    const cfg = new Map(cfgs.map((c) => [c.core, c]));
    topics = rows.map((r) => {
      const use = usage.get(r.core);
      const c = cfg.get(r.core);
      const n = free.get(r.core) ?? 0;
      return {
        core: r.core, label: r.key, examples: [],
        note: `частота ${r.volume.toLocaleString("ru-RU")} в месяц · свободных фото ${n.toLocaleString("ru-RU")} · признаки: ${r.features.replace(/\+/g, " + ")}${r.generic ? " · общее товарное слово" : ""}`,
        left: featureLeft(r.articles, use?.team ?? 0, n),
        site: (use?.site ?? 0) + (use?.siteBusy ?? 0),
        ukKey: c?.ukKey ?? r.key,
        hasKnow: ((c?.know as { items?: unknown[] } | null)?.items?.length ?? 0) >= 10,
      };
    }).filter((t) => t.left > 0);
  } else if (site && vertical) {
    const [bank, usage, cfgs] = await Promise.all([
      prisma.fashionTopic.findMany({ where: { teamId, vertical, photosBig: { gte: PHOTOS_PER_ARTICLE } }, orderBy: [{ photosBig: "desc" }, { core: "asc" }], take: MAX_TOPICS_SHOWN, select: { core: true, photosBig: true, examples: true } }),
      topicUsage(teamId, vertical, site.id, lang),
      prisma.fashionTopicConfig.findMany({ where: { teamId, vertical }, select: { core: true, ukKey: true, know: true } }),
    ]);
    // Ключ темы на языке прогона из таблицы частот (SEMrush): подставляется, пока у темы нет своей настройки.
    const known = await keysOf(lang, vertical);
    const cfg = new Map(cfgs.map((c) => [c.core, c]));
    topics = bank.map((b) => {
      const use = usage.get(b.core);
      const c = cfg.get(b.core);
      return {
        core: b.core,
        examples: (Array.isArray(b.examples) ? b.examples : []).filter((e): e is string => typeof e === "string").slice(0, 2),
        left: topicLeft(b.photosBig, use),
        site: (use?.site ?? 0) + (use?.siteBusy ?? 0),
        ukKey: c?.ukKey ?? (known.get(b.core)?.volume ? known.get(b.core)!.key : ""),
        hasKnow: ((c?.know as { items?: unknown[] } | null)?.items?.length ?? 0) >= 10,
      };
    }).filter((t) => t.left > 0);
  }

  return (
    <>
      <FashionNav />
      <PageHeader
        title="Новый прогон"
        subtitle="Прогон пишет пачку статей для одного сайта на фото и ключе API его команды. На сайт ничего не уходит, пока вы сами не нажмёте «Выгрузить черновики» в готовом прогоне."
        back={site ? { href: sitePath(teamId, site.id), label: `Сайт ${site.name}` } : { href: teamPath(teamId), label: "Сайты команды" }}
      />
      {teams.length === 0 ? <Empty title="В этом режиме сайтов генератора нет" hint={owners.length ? `Сайты Fashion генератора принадлежат ${owners.length === 1 ? "команде" : "командам"} ${owners.join(", ")}. Переключите команду в шапке на «Все команды» или ${owners.join(" / ")}.` : "Ни одному сайту не отмечен инструмент «Fashion генератор»."} /> : (
        <>
          <Card title="1. Сайт, тематика, язык">
            <form method="get" className="flex flex-wrap items-end gap-3">
              <label className="flex flex-col gap-1 text-[13px]">
                <span className="text-muted">Команда</span>
                <select name="team" defaultValue={teamId} className="input !w-auto">
                  {teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                </select>
              </label>
              <label className="flex flex-col gap-1 text-[13px]">
                <span className="text-muted">Сайт</span>
                <select name="site" defaultValue={site?.id ?? ""} className="input sm:!w-[240px]">
                  <option value="">— выберите сайт —</option>
                  {sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
              </label>
              <label className="flex flex-col gap-1 text-[13px]">
                <span className="text-muted">Тематика</span>
                <select name="v" defaultValue={vertical} className="input !w-auto">
                  {VERTICALS.map((x) => <option key={x} value={x} disabled={!hasEngine(x)}>{VERTICAL_LABEL[x]}{hasEngine(x) ? "" : " — в работе"}</option>)}
                </select>
              </label>
              <label className="flex flex-col gap-1 text-[13px]">
                <span className="text-muted">Темы</span>
                <select name="src" defaultValue={byPhoto ? "photo" : ""} className="input !w-auto">
                  <option value="">из банка</option>
                  <option value="photo">по разбору фото</option>
                </select>
              </label>
              <label className="flex flex-col gap-1 text-[13px]">
                <span className="text-muted">Язык статей</span>
                <select name="lang" defaultValue={lang} className="input !w-auto">
                  {RUN_LANGS.map((l) => <option key={l.code} value={l.code} disabled={!l.ready}>{l.label}</option>)}
                </select>
              </label>
              <button type="submit" className="btn-primary">Показать темы</button>
            </form>
            <p className="help mt-3">
              Статьи пока пишутся только на украинском: для чешского, испанского и польского конвейер ещё не готов, поэтому эти языки в списке неактивны. У сайта в портале нет поля «язык» — проверьте сами, что сайт украинский.
              {" "}«Темы по разбору фото» — запросы страны, под которые фото подбираются по тому, что на них видно (в банке таких тем нет).
              {" "}Сменили команду — нажмите «Показать темы», список сайтов обновится.
            </p>
          </Card>

          <div className="mt-4">
            {!site ? (
              <Alert tone="neutral">Выберите сайт и нажмите «Показать темы». Список сайтов — на странице <Link href={teamPath(teamId)} className="underline">«Сайты и прогоны»</Link>.</Alert>
            ) : topics.length === 0 ? (
              <Empty title="Свободных тем нет" hint={byPhoto ? "В этой тематике нет тем по разбору фото для этого языка, на которые сейчас хватает свободных фото." : "В этой тематике у команды нет тем, на которые хватает свободных крупных фото. Выберите другую тематику или пересчитайте банк тем."} />
            ) : (
              <RunWizard
                key={`${teamId}|${site.id}|${vertical}|${byPhoto}`} byPhoto={byPhoto}
                teamId={teamId} siteId={site.id} siteName={site.name} vertical={vertical} lang={lang} topics={topics}
                perArticle={ESTIMATE_TEXT_USD + ESTIMATE_PREP_BY_MODE[DEFAULT_PREP_MODE]} metaUsd={ESTIMATE_META_USD} knowUsd={ESTIMATE_KNOW_USD}
                capFactor={CAP_FACTOR} maxArticles={MAX_RUN_ARTICLES} maxTopics={MAX_RUN_TOPICS} pick={sp(q, "pick")}
              />
            )}
          </div>
        </>
      )}
    </>
  );
}
