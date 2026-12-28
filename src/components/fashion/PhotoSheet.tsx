import Link from "next/link";
import { ActionForm } from "@/components/ActionForm";
import { SubmitButton } from "@/components/ui/SubmitButton";
import { Alert, Badge } from "@/components/ui";
import { setFashionTopicGate } from "@/actions/fashion";
import { articlePath } from "@/lib/fashion/query";
import { fmtDate } from "@/lib/utils";

export type SheetArticle = { id: string; core: string; title: string; pubState: string | null; urls: string[] };
export type SheetTopic = { core: string; ukKey: string; okAt: Date | null; okBy: string };

/**
 * Лист фото прогона: все фото каждой статьи одной сеткой, по темам, и допуск темы к публикации (lib/fashion/gate.ts).
 * Смысл: человек видит глазами, по теме ли фото, до того как статья выйдет на сайт. Фото — те же адреса, что уйдут в статью.
 */
export function PhotoSheet({ runId, topics, articles, gateOn }: { runId: string; topics: SheetTopic[]; articles: SheetArticle[]; gateOn: boolean }) {
  const waiting = topics.filter((t) => !t.okAt && articles.some((a) => a.core === t.core)).length;
  return (
    <div className="space-y-5">
      {gateOn
        ? <Alert tone={waiting ? "warn" : "neutral"}>Статьи темы выходят на сайт опубликованными только после допуска темы. {waiting ? `Тем, которые ждут просмотра фото: ${waiting}. Пока тема не допущена, её статьи уходят на сайт только черновиками.` : "Все темы прогона, у которых уже есть фото, допущены."}</Alert>
        : <Alert tone="neutral">Правило допуска тем сейчас выключено: статьи публикуются без просмотра фото. Лист ниже — для проверки глазами.</Alert>}
      {topics.map((t) => {
        const arts = articles.filter((a) => a.core === t.core);
        return (
          <section key={t.core} className="border-t border-ink/10 pt-4 first:border-t-0 first:pt-0">
            <div className="flex flex-wrap items-center gap-3">
              <h3 className="text-[15px] font-semibold">{t.ukKey}</h3>
              {t.okAt ? <Badge tone="ok">допущена {fmtDate(t.okAt)}{t.okBy ? ` · ${t.okBy}` : ""}</Badge> : <Badge tone="warn">ждёт просмотра фото</Badge>}
              {arts.length > 0 && (
                <ActionForm action={setFashionTopicGate} hidden={{ id: runId, core: t.core, allow: t.okAt ? "0" : "1" }} className="">
                  {t.okAt
                    ? <SubmitButton className="btn-ghost btn-sm" pendingText="Снимаю…" confirm={`Снять допуск темы «${t.ukKey}»? Новые статьи темы будут выходить только черновиками. Уже опубликованные не изменятся.`}>Снять допуск</SubmitButton>
                    : <SubmitButton className="btn-primary btn-sm" pendingText="Допускаю…" confirm={`Допустить тему «${t.ukKey}» к публикации?\n\nВы посмотрели фото ниже, и они по теме. Статьи этой темы, ждущие допуска, уйдут на публикацию, а следующие будут публиковаться без просмотра.`}>Допустить тему</SubmitButton>}
                </ActionForm>
              )}
            </div>
            {arts.length === 0 ? <p className="help mt-2">Фото ещё не подобраны.</p> : arts.map((a) => (
              <details key={a.id} open={!t.okAt} className="mt-3">
                <summary className="cursor-pointer text-[13px]">
                  <Link href={articlePath(a.id)} className="underline">{a.title || "Статья без заголовка"}</Link>
                  <span className="text-muted"> · фото: {a.urls.length}{a.pubState === "draft" ? " · на сайте черновиком" : a.pubState === "published" ? " · опубликована" : a.pubState === "scheduled" ? " · запланирована" : ""}</span>
                </summary>
                <div className="mt-2 grid grid-cols-3 gap-2 sm:grid-cols-5 lg:grid-cols-8">
                  {a.urls.map((u, i) => (
                    <a key={u} href={u} target="_blank" rel="noopener" className="relative block overflow-hidden rounded bg-ink/5" title={`Фото ${i + 1}: открыть целиком`}>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={u} alt={`Фото ${i + 1}`} loading="lazy" className="aspect-[3/4] w-full object-cover" />
                      <span className="absolute left-0 top-0 bg-black/70 px-1.5 py-0.5 text-[11px] text-white">{i + 1}</span>
                    </a>
                  ))}
                </div>
              </details>
            ))}
          </section>
        );
      })}
    </div>
  );
}
