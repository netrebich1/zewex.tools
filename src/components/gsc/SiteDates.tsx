import { ago, fmtDate } from "@/lib/gsc/format";
import type { ScSiteDates } from "@/lib/gsc/dates";

/** Возраст сайта одной строкой: домен · первая статья · первый день с показами в Google. */
export function SiteDates({ d, className = "help" }: { d: ScSiteDates; className?: string }) {
  return (
    <span className={className}>
      <span title={d.domain ? `Домен зарегистрирован ${fmtDate(d.domain)} (${ago(d.domain)})` : "Реестр домена ещё не ответил"}>домен {fmtDate(d.domain)}</span>
      {" · "}
      <span title={d.post ? `Самая ранняя статья на сайте: ${fmtDate(d.post)} (${ago(d.post)})${d.postUrl ? `\n${d.postUrl}` : ""}` : "Сайт не отдал дату первой статьи"}>1-я статья {fmtDate(d.post)}</span>
      {" · "}
      <span title={d.sc ? (d.scLimit ? "Google хранит историю за 16 месяцев: сайт мог появиться в поиске раньше" : `Первый день с показами в Search Console: ${fmtDate(d.sc)} (${ago(d.sc)})`) : "Показов в Google ещё не было"}>в Google с {d.scLimit ? "≤ " : ""}{fmtDate(d.sc)}</span>
    </span>
  );
}
