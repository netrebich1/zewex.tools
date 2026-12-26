import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { ActionForm } from "@/components/ActionForm";
import { SubmitButton } from "@/components/ui/SubmitButton";
import { Alert, Badge, Card, Empty, PageHeader, sp, type SearchParams } from "@/components/ui";
import { ShowMoreRows } from "@/components/ui/ShowMore";
import { FashionNav } from "@/components/fashion/FashionNav";
import { requestFashionRebuild } from "@/actions/fashion";
import { ALL_TEAMS, BIG_WIDTH, PHOTOS_PER_ARTICLE } from "@/lib/fashion/bank";
import { BANK_PATH, MAX_ROWS, MIN_OPTIONS, SORTS, articlesPath, loadBank, newRunPath, parseFilter, teamOptions } from "@/lib/fashion/query";
import { teamSites, topicLeft, topicUsage } from "@/lib/fashion/runs";
import { hasEngine } from "@/lib/fashion/topic";
import { KEY_LANGS, VOLUME_STEPS, featureSummary, featureTopics, keysOf, volumeSummary } from "@/lib/fashion/keys";
import { VERTICAL_LABEL } from "@/lib/fashion/vertical";
import { fmtDate } from "@/lib/utils";

export const dynamic = "force-dynamic";

const num = (v: number | null | undefined) => (v == null ? "—" : v.toLocaleString("ru-RU"));

/** Банк тем: какие темы есть, сколько раз каждую можно написать, сколько уже написано командой и для выбранного сайта. */
export default async function FashionBankPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const me = await requireUser();
  const q = await searchParams;
  const teams = await teamOptions(me);
  const filter = parseFilter((k) => sp(q, k), teams);
  const { state, summary, rows, total, sumCapacity, sumWritten } = await loadBank(filter);
  const oneTeam = filter.teamId !== ALL_TEAMS;
  const sites = oneTeam ? (await teamSites(me, filter.teamId)).filter((s) => !s.blocked) : [];
  const site = sites.find((s) => s.id === sp(q, "site")) ?? null;
  const usage = oneTeam ? await topicUsage(filter.teamId, filter.vertical, site?.id) : new Map();
  const link = (patch: Record<string, string>) => {
    const p = new URLSearchParams({ team: filter.teamId, v: filter.vertical, sort: filter.sort, min: String(filter.min), ...(filter.q ? { q: filter.q } : {}), ...(site && !patch.team ? { site: site.id } : {}), ...patch });
    return `${BANK_PATH}?${p.toString()}`;
  };
  const [volumes, keysUk, keysCs] = await Promise.all([volumeSummary(filter.teamId), keysOf("uk", filter.vertical, rows.map((r) => r.core)), keysOf("cs", filter.vertical, rows.map((r) => r.core))]);
  const keyCell = (k: { key: string; volume: number; volumeAlt: number } | undefined) => (k ? <><span className="[overflow-wrap:anywhere]">{k.key}</span><div className="help tabular-nums">{num(k.volume)}{k.volumeAlt > k.volume ? ` (${num(k.volumeAlt)})` : ""}</div></> : <span className="text-muted">—</span>);
  const [fSum, fUk, fCs] = oneTeam ? await Promise.all([featureSummary(filter.teamId), featureTopics(filter.teamId, "uk", filter.vertical), featureTopics(filter.teamId, "cs", filter.vertical)]) : [[], [], []];
  const pending = !!state?.requestedAt && (!state.builtAt || state.requestedAt > state.builtAt);
  const engine = hasEngine(filter.vertical);
  const all = summary.reduce((a, s) => ({ topics: a.topics + (s.row?.topics ?? 0), cap: a.cap + (s.row?.capacityTopics ?? 0) }), { topics: 0, cap: 0 });

  return (
    <>
      <FashionNav />
      <PageHeader
        title="Банк тем"
        subtitle={`Статьи под Google на наших фото, по ${PHOTOS_PER_ARTICLE} фото на статью. В банке только фото, которые прошли проверку при написании и опубликованы на сайтах (включая добор мешапа). Здесь видно, какие темы есть и сколько раз каждую можно написать на непересекающихся фото.`}
        actions={<Link href={articlesPath(filter.teamId === ALL_TEAMS ? undefined : filter.teamId)} className="btn-ghost">Написанные статьи</Link>}
      />

      {state?.error && <div className="mb-4"><Alert tone="danger">Последний пересчёт не удался: {state.error}</Alert></div>}

      <Card>
        <div className="flex flex-wrap items-end justify-between gap-3">
          {teams.length > 1 ? (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[13px] text-muted mr-1">Банк команды:</span>
              {teams.map((t) => <Link key={t.id} href={link({ team: t.id })} className={`tab ${t.id === filter.teamId ? "active" : ""}`}>{t.name}</Link>)}
            </div>
          ) : <span className="text-[13px] text-muted">Банк команды: <b className="text-ink">{teams[0]?.name ?? "нет команды"}</b></span>}
          <ActionForm action={requestFashionRebuild} className="">
            <SubmitButton className="btn-ghost btn-sm" pendingText="Запрашиваю…">Пересчитать</SubmitButton>
          </ActionForm>
        </div>
        <p className="help mt-3">
          {state?.builtAt ? <>Банк пересчитан {fmtDate(state.builtAt)}{state.buildMs != null && <> за {Math.round(state.buildMs / 1000)} с</>}. Обновляется сам раз в сутки.</> : <>Банк ещё не считался: нажмите «Пересчитать».</>}
          {pending && <> Идёт пересчёт, обновите страницу через 1–2 минуты.</>}
          {" "}Всего тем: <b>{num(all.topics)}</b>, статей можно написать: <b>{num(all.cap)}</b>.
        </p>
      </Card>

      <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        {summary.map(({ vertical, row }) => (
          <Link key={vertical} href={link({ v: vertical })} className={`card p-4 block hover:border-ink ${vertical === filter.vertical ? "!border-ink" : ""}`}>
            <div className="text-[12.5px] font-semibold uppercase tracking-wider text-muted">{VERTICAL_LABEL[vertical]}</div>
            <div className="kpi-value tabular-nums mt-2">{num(row?.capacityTopics ?? 0)}</div>
            <div className="help">статей можно написать</div>
            <div className="mt-3 text-[13px] leading-relaxed">
              <div>Тем: <b>{num(row?.topics ?? 0)}</b> <span className="text-muted">(от {PHOTOS_PER_ARTICLE} фото: {num(row?.topicsReady ?? 0)})</span></div>
              <div>Уникальных фото: <b>{num(row?.photosAll ?? 0)}</b></div>
              <div>Строгих: <b>{num(row?.photosStrict ?? 0)}</b> <span className="text-muted">(крупных {num(row?.photosBig ?? 0)})</span></div>
              <div className="text-muted">Потолок по фото: {num(row?.capacity ?? 0)}</div>
            </div>
          </Link>
        ))}
      </div>
      <p className="help mt-2">
        «Статей можно написать» — каждое фото берётся один раз на всю тематику, статья собирается из фото одной темы. «Потолок» — строгие фото тематики, делённые на {PHOTOS_PER_ARTICLE}.
        «Строгие» — фото, которые стояли хотя бы в одной обычной статье, то есть прошли модерацию; фото, пришедшие только из резерва мешапа, в них не входят.
      </p>

      {volumes.length > 0 && (
        <div className="mt-4">
          <Card title="Сколько статей можно написать по странам" description="Темы банка этой команды, у которых главный ключ на языке страны ищут в Google не реже порога (запросов в месяц, SEMrush, декабрь 2026). «Статей» — сколько раз эти темы пишутся на непересекающихся фото. Фото считаются отдельно по каждому языку: один файл идёт в одну украинскую статью команды и в одну чешскую, поэтому объёмы стран складываются.">
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Страна</th>
                    <th>Тематика</th>
                    <th>Тем с ключом</th>
                    {VOLUME_STEPS.map((s) => <th key={s}>Частота от {s.toLocaleString("ru-RU")}: тем / статей</th>)}
                  </tr>
                </thead>
                <tbody>
                  {KEY_LANGS.flatMap((l) => {
                    const list = volumes.filter((r) => r.lang === l.code);
                    if (!list.length) return [];
                    const sum = (pick: (r: (typeof list)[number]) => { topics: number; articles: number }) => list.reduce((a, r) => ({ topics: a.topics + pick(r).topics, articles: a.articles + pick(r).articles }), { topics: 0, articles: 0 });
                    return [
                      ...list.map((r) => (
                        <tr key={`${l.code}-${r.vertical}`}>
                          <td>{l.label}</td>
                          <td>{VERTICAL_LABEL[r.vertical] ?? r.vertical}</td>
                          <td className="tabular-nums">{num(r.known)}</td>
                          {r.steps.map((c, i) => <td key={i} className="tabular-nums">{num(c.topics)} / <b>{num(c.articles)}</b></td>)}
                        </tr>
                      )),
                      <tr key={`${l.code}-sum`} className="font-semibold">
                        <td>{l.label}</td>
                        <td>Всего</td>
                        <td className="tabular-nums">{num(list.reduce((a, r) => a + r.known, 0))}</td>
                        {VOLUME_STEPS.map((_s, i) => { const c = sum((r) => r.steps[i]); return <td key={i} className="tabular-nums">{num(c.topics)} / {num(c.articles)}</td>; })}
                      </tr>,
                      <tr key={`${l.code}-alt`} className="text-muted">
                        <td>{l.label}</td>
                        <td>Всего {l.alt}</td>
                        <td />
                        {VOLUME_STEPS.map((_s, i) => { const c = sum((r) => r.stepsAlt[i]); return <td key={i} className="tabular-nums">{num(c.topics)} / {num(c.articles)}</td>; })}
                      </tr>,
                    ];
                  })}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}

      {fSum.length > 0 && (
        <div className="mt-4">
          <Card title="Темы по разбору фото: объём по частоте" description="Запрос страны разобран на признаки (цвет, форма, вещь, длина…), и под этот набор признаков найдены свободные крупные фото команды по их разбору — независимо от того, под каким ключом фото когда-то публиковалось. Так появляются темы, которых в банке нет («карамельный блонд», «молочные ногти»). «Статей» — сколько отведено на тему: фото в пределах языка идёт в одну статью, более точной теме фото достаются раньше общей; на один запрос — от 1 статьи (частота до 50) до 10 (от 5 000). Фото делятся с темами банка выше, поэтому эти статьи с ними не складываются. Писать по ним: «Новый прогон» → в поле «Темы» выбрать «по разбору фото».">
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Частота запроса в месяц</th>
                    {fSum.map((s) => <th key={s.lang}>{KEY_LANGS.find((l) => l.code === s.lang)?.label}: тем / статей</th>)}
                  </tr>
                </thead>
                <tbody>
                  {fSum[0].bands.map((b, i) => (
                    <tr key={b.label}>
                      <td>{b.label}</td>
                      {fSum.map((s) => <td key={s.lang} className="tabular-nums">{num(s.bands[i].topics)} / <b>{num(s.bands[i].articles)}</b></td>)}
                    </tr>
                  ))}
                  <tr className="font-semibold">
                    <td>Всего</td>
                    {fSum.map((s) => <td key={s.lang} className="tabular-nums">{num(s.topics)} / {num(s.articles)}</td>)}
                  </tr>
                  <tr className="text-muted">
                    <td>По тематикам, статей</td>
                    {fSum.map((s) => <td key={s.lang}>{s.byVertical.map((v) => `${VERTICAL_LABEL[v.vertical as keyof typeof VERTICAL_LABEL] ?? v.vertical} ${num(v.articles)}`).join(" · ")}</td>)}
                  </tr>
                </tbody>
              </table>
            </div>
            {[["Украина", fUk] as const, ["Чехия", fCs] as const].filter(([, list]) => list.length > 0).map(([label, list]) => (
              <details key={label} className="mt-3">
                <summary className="cursor-pointer text-[13.5px] font-medium">{label}, {VERTICAL_LABEL[filter.vertical]}: {list.length} самых частотных тем</summary>
                <div className="table-wrap mt-2">
                  <table className="table">
                    <thead><tr><th>Запрос</th><th>Частота</th><th>Признаки фото</th><th>Свободных фото</th><th>Статей</th></tr></thead>
                    <tbody>
                      {list.map((t) => (
                        <tr key={t.id}>
                          <td className="[overflow-wrap:anywhere]">{t.key}{t.generic && <span className="ml-2"><Badge tone="warn">общее товарное слово</Badge></span>}</td>
                          <td className="tabular-nums">{num(t.volume)}</td>
                          <td className="text-muted">{t.features.replace(/\+/g, " + ")}</td>
                          <td className="tabular-nums">{num(t.photos)}</td>
                          <td className="tabular-nums font-semibold">{num(t.articles)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </details>
            ))}
          </Card>
        </div>
      )}

      <div className="mt-4">
        <Card>
          <form method="get" className="flex flex-wrap items-end gap-3">
            <input type="hidden" name="team" value={filter.teamId} />
            <label className="flex flex-col gap-1 text-[13px]">
              <span className="text-muted">Тематика</span>
              <select name="v" defaultValue={filter.vertical} className="input !w-auto">
                {summary.map((s) => <option key={s.vertical} value={s.vertical}>{VERTICAL_LABEL[s.vertical]}</option>)}
              </select>
            </label>
            {oneTeam && (
              <label className="flex flex-col gap-1 text-[13px]">
                <span className="text-muted">Сайт (сколько написано для него)</span>
                <select name="site" defaultValue={site?.id ?? ""} className="input sm:!w-[220px]">
                  <option value="">— сайт не выбран —</option>
                  {sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
              </label>
            )}
            <label className="flex flex-col gap-1 text-[13px]">
              <span className="text-muted">Показывать темы</span>
              <select name="min" defaultValue={String(filter.min)} className="input !w-auto">
                {MIN_OPTIONS.map((n) => <option key={n} value={n}>{n === 0 ? "все" : `от ${n} фото`}</option>)}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-[13px]">
              <span className="text-muted">Сортировка</span>
              <select name="sort" defaultValue={filter.sort} className="input !w-auto">
                {Object.entries(SORTS).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-[13px]">
              <span className="text-muted">Поиск по теме</span>
              <input name="q" defaultValue={filter.q} placeholder="bob, almond, blazer…" className="input sm:!w-[220px]" />
            </label>
            <button type="submit" className="btn-primary">Показать</button>
          </form>
          <p className="help mt-3">
            Тем под фильтр: <b>{num(total)}</b>. Если писать каждую тему отдельно, выходит статей: <b>{num(sumCapacity)}</b> (одно фото может стоять в двух темах, поэтому это больше, чем в карточке сверху). Уже написано: <b>{num(sumWritten)}</b>.
          </p>
        </Card>
      </div>

      <div className="mt-4">
        {rows.length === 0 ? (
          <Empty title="Тем под фильтр нет" hint={state?.builtAt ? "Снимите порог по фото, очистите поиск или выберите другую тематику или команду." : "Банк ещё не посчитан: нажмите «Пересчитать» и обновите страницу через 1–2 минуты."} />
        ) : (
          <Card title={`${VERTICAL_LABEL[filter.vertical]}: темы${total > rows.length ? ` (показаны первые ${rows.length} из ${total})` : ""}`} description={`Тема — ключ статьи без приставки и года. «Можно написать» — строгие фото темы, делённые на ${PHOTOS_PER_ARTICLE}. Крупные — строгие фото шириной от ${BIG_WIDTH} px: в статью идут только они. «Ещё можно» — крупные фото темы, делённые на ${PHOTOS_PER_ARTICLE}, минус статьи команды, которые уже заняли фото (оценка сверху: часть фото темы могла уйти в соседнюю тему). Фото не повторяются ни внутри сайта, ни между сайтами команды. ${engine ? "«В прогон» открывает новый прогон с этой темой." : "Написание для одежды в работе: её конвейер отличается и пока не перенесён."}`}>
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Тема</th>
                    <th>Ключ и частота, Украина</th>
                    <th>Ключ и частота, Чехия</th>
                    <th className="col-sm">Статей-доноров</th>
                    <th className="col-sm">Уникальных фото</th>
                    <th>Строгих фото</th>
                    <th className="col-md">Крупных фото</th>
                    <th>Можно написать статей</th>
                    <th>Написано командой</th>
                    <th>{site ? `Для ${site.name}` : "Для сайта"}</th>
                    <th>Ещё можно</th>
                    <th>Написание</th>
                  </tr>
                </thead>
                <tbody>
                  <ShowMoreRows
                    colSpan={12}
                    initial={100}
                    step={200}
                    noun="тем"
                    rows={rows.map((r) => {
                      const use = usage.get(r.core);
                      const left = topicLeft(r.photosBig, use);
                      const examples = (Array.isArray(r.examples) ? r.examples : []).filter((e): e is string => typeof e === "string").slice(0, 2);
                      return (
                        <tr key={r.id}>
                          <td>
                            <span className="font-medium">{r.core}</span>
                            {r.skipped && <span className="ml-2"><Badge tone="warn">в мешапе не пишем</Badge></span>}
                            <div className="help line-clamp-1">{examples.join(" · ")}</div>
                          </td>
                          <td>{keyCell(keysUk.get(r.core))}</td>
                          <td>{keyCell(keysCs.get(r.core))}</td>
                          <td className="col-sm tabular-nums">{num(r.articles)}</td>
                          <td className="col-sm tabular-nums">{num(r.photosAll)}</td>
                          <td className="tabular-nums">{num(r.photosStrict)}</td>
                          <td className="col-md tabular-nums">{num(r.photosBig)}</td>
                          <td className="tabular-nums font-semibold">{num(r.capacity)}</td>
                          <td className="tabular-nums">{num(r.written)}</td>
                          <td className="tabular-nums">{!site ? <span className="help">выберите сайт</span> : <>{use?.site ?? 0}{use?.siteBusy ? <span className="text-muted"> (+{use.siteBusy} пишется)</span> : null}</>}</td>
                          <td className="tabular-nums font-semibold">{oneTeam ? num(left) : "—"}</td>
                          <td>
                            {!engine ? <button type="button" className="btn-ghost btn-sm opacity-50 cursor-not-allowed" disabled title="Конвейер одежды отличается и ещё не перенесён">в работе</button>
                              : !oneTeam ? <span className="help">выберите команду</span>
                              : r.photosBig < PHOTOS_PER_ARTICLE ? <span className="help">мало крупных фото</span>
                              : left < 1 ? <span className="help">фото темы заняты</span>
                              : <Link href={newRunPath({ team: filter.teamId, site: site?.id, v: filter.vertical, pick: r.core })} className="btn-brand btn-sm whitespace-nowrap">В прогон</Link>}
                          </td>
                        </tr>
                      );
                    })}
                  />
                </tbody>
              </table>
            </div>
            {total > MAX_ROWS && <p className="help mt-3">В таблице первые {num(MAX_ROWS)} тем. Остальные находятся поиском или порогом по фото.</p>}
          </Card>
        )}
      </div>
    </>
  );
}
