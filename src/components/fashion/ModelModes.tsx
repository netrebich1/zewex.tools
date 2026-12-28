import { prisma } from "@/lib/db";
import { Card } from "@/components/ui";
import { Q3_MODES, Q3_MODE_HELP, Q3_MODE_LABEL, Q3_SCHEMES, Q3_SCHEME_INFO, Q3_SCHEME_LABEL, Q3_STRONG_VOLUME, type Q3Mode } from "@/lib/fashion/q3/data";

const cents = (n: number) => `${n.toFixed(1).replace(".", ",")} ц`;
const MODE_PRICE: Record<Q3Mode, string> = {
  gpt: cents(Q3_SCHEME_INFO.gpt.price),
  "mix-sonnet": cents(Q3_SCHEME_INFO["mix-sonnet"].price),
  "mix-opus": cents(Q3_SCHEME_INFO["mix-opus"].price),
  "mix-random": `≈ ${cents((Q3_SCHEME_INFO["mix-sonnet"].price + Q3_SCHEME_INFO["mix-opus"].price) / 2)}`,
  "mix-strong": `от ${cents(Q3_SCHEME_INFO["mix-sonnet"].price)} до ${cents(Q3_SCHEME_INFO["mix-opus"].price)}`,
};

/**
 * Режимы моделей Fashion генератора (q3/data.ts): какой режим как раздаёт статьям модели, сколько стоит статья по каждой схеме
 * и сколько статей команды уже написано каждой схемой (из базы: столбец FashionArticle.scheme).
 */
export async function ModelModes({ teamId }: { teamId: string }) {
  const rows = teamId ? await prisma.fashionArticle.groupBy({ by: ["scheme"], where: { teamId, status: "done" }, _count: { _all: true }, _avg: { costUsd: true } }) : [];
  const by = new Map(rows.map((r) => [r.scheme ?? "", r]));
  const other = rows.filter((r) => !(Q3_SCHEMES as readonly string[]).includes(r.scheme ?? ""));
  return (
    <Card title="Режимы моделей" description="Режим называется при запуске сайта. По нему каждой статье назначается схема — кто пишет её текст. Схема записана у каждой статьи и видна в списках статей («текст: …»). Все обращения к Claude идут пакетами (вдвое дешевле обычных).">
      <div className="table-wrap">
        <table className="table">
          <thead><tr><th>Режим запуска</th><th>Как раздаёт статьи</th><th>Цена статьи, всё включено</th></tr></thead>
          <tbody>
            {Q3_MODES.map((m) => (
              <tr key={m}><td className="font-medium whitespace-nowrap">{Q3_MODE_LABEL[m]}</td><td>{Q3_MODE_HELP[m]}</td><td className="tabular-nums whitespace-nowrap">{MODE_PRICE[m]}</td></tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="table-wrap mt-4">
        <table className="table">
          <thead><tr><th>Схема статьи</th><th>Текст пишет</th><th>Справку темы пишет</th><th>Цена статьи</th><th>Из неё деньгами (OpenRouter)</th><th>Написано статей</th><th>Средняя цена статьи без справки, из базы</th></tr></thead>
          <tbody>
            {Q3_SCHEMES.map((s) => {
              const i = Q3_SCHEME_INFO[s], r = by.get(s);
              return (
                <tr key={s}>
                  <td className="font-medium">{Q3_SCHEME_LABEL[s]}</td><td>{i.text}</td><td>{i.brief}</td>
                  <td className="tabular-nums">{cents(i.price)}{i.measured ? "" : " (расчёт)"}</td><td className="tabular-nums">{cents(i.cash)}</td>
                  <td className="tabular-nums">{r?._count._all ?? 0}</td><td className="tabular-nums">{r ? cents((r._avg.costUsd ?? 0) * 100) : "—"}</td>
                </tr>
              );
            })}
            {other.map((r) => (
              <tr key={r.scheme ?? "none"} className="text-muted">
                <td>{Q3_SCHEME_LABEL[r.scheme ?? ""] ?? (r.scheme || "без отметки")}</td><td>—</td><td>—</td><td>—</td><td>—</td>
                <td className="tabular-nums">{r._count._all}</td><td className="tabular-nums">{cents((r._avg.costUsd ?? 0) * 100)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="help mt-3">Цены схем — замер 28.12.2026 на трёх статьях каждой схемы, одна статья на тему; когда на тему идут две статьи, выходит дешевле на ≈ 2 цента. Служебные шаги (план, подписи фото, метатеги, вычитка) во всех схемах делает GPT. Остальная часть цены списывается с кредитов Claude. Сильная тема для режима «сильные — Opus» — от {Q3_STRONG_VOLUME} запросов в месяц.</p>
    </Card>
  );
}
