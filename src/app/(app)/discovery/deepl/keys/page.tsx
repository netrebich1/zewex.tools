import { requireUser } from "@/lib/auth";
import { Badge, Card, PageHeader } from "@/components/ui";
import { ActionForm } from "@/components/ActionForm";
import { SubmitButton } from "@/components/ui/SubmitButton";
import { DeeplNav } from "@/components/deepl/DeeplNav";
import { addRegistryKeys, updateRegistryKey } from "@/actions/deeplKeys";
import { fmtLife, listKeys, type KeyRow } from "@/lib/deepl/keysync";

export const dynamic = "force-dynamic";

const fmt = (n: number) => Math.round(n).toLocaleString("ru-RU");
/** Точное время по Киеву, с секундами. */
const exact = (d: Date | null | undefined) => (d ? d.toLocaleString("ru-RU", { timeZone: "Europe/Kyiv", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit" }) : "—");

const STATE: Record<KeyRow["state"], { label: string; tone: "ok" | "warn" | "danger" | "neutral" | "brand" }> = {
  site: { label: "на сайте", tone: "ok" },
  reserve: { label: "в резерве", tone: "brand" },
  held: { label: "занят вне портала", tone: "neutral" },
  quota: { label: "лимит исчерпан", tone: "warn" },
  blocked: { label: "заблокирован", tone: "danger" },
  deleted: { label: "удалён", tone: "neutral" },
};

/**
 * Реестр ключей DeepL. Ключ добавляется с метками (почта регистрации и до трёх своих), время добавления ставится само.
 * Рабочий ключ, который не стоит ни на одном сайте, лежит в резерве и уходит на сайт, когда там блокируют ключ.
 */
export default async function DeeplKeysPage({ searchParams }: { searchParams: Promise<{ show?: string }> }) {
  await requireUser();
  const show = (await searchParams).show ?? "live";
  const all = await listKeys();
  const count = (s: KeyRow["state"]) => all.filter((k) => k.state === s).length;
  const keys = show === "all" ? all : show === "blocked" ? all.filter((k) => k.state === "blocked") : show === "reserve" ? all.filter((k) => k.state === "reserve") : show === "held" ? all.filter((k) => k.state === "held") : all.filter((k) => k.state !== "blocked" && k.state !== "deleted");
  const tabs = [
    { id: "live", label: `Рабочие (${count("site") + count("reserve") + count("held") + count("quota")})` },
    { id: "reserve", label: `Резерв (${count("reserve")})` },
    { id: "held", label: `Заняты вне портала (${count("held")})` },
    { id: "blocked", label: `Заблокированные (${count("blocked")})` },
    { id: "all", label: `Все (${all.length})` },
  ];

  return (
    <>
      <DeeplNav />
      <PageHeader
        title="Ключи DeepL"
        subtitle="Реестр всех ключей: где стоит каждый, когда добавлен, когда DeepL его заблокировал. Новые ключи попадают в резерв; когда на сайте блокируют ключ, портал сам ставит вместо него ключ из резерва."
      />

      <div className="grid grid-cols-2 gap-3 mb-5 sm:grid-cols-5">
        {[
          { label: "Стоят на сайтах", value: count("site") },
          { label: "В резерве (готовы к замене)", value: count("reserve") },
          { label: "Лимит исчерпан (вернутся в новом месяце)", value: count("quota") },
          { label: "Заблокированы DeepL", value: count("blocked") },
          { label: "Всего в реестре", value: all.length },
        ].map((s) => (
          <div key={s.label} className="kpi">
            <div className="kpi-value">{fmt(s.value)}</div>
            <div className="help">{s.label}</div>
          </div>
        ))}
      </div>

      <div className="space-y-5">
        <Card title="Добавить ключи" description="Вставьте один или много ключей одной пачкой — у всех будут одинаковые метки. Дата и точное время добавления запишутся сами. Каждый ключ сразу проверяется в DeepL (через плагин сайта, символы не тратятся).">
          <ActionForm action={addRegistryKeys} className="space-y-3">
            <textarea name="keys" className="input min-h-[120px] font-mono text-[13px]" autoComplete="off" spellCheck={false} placeholder={"xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx:fx\nxxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx:fx"} />
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
              <label className="block"><span className="label">Почта регистрации</span><input name="email" className="input" placeholder="name@gmail.com" autoComplete="off" /></label>
              <label className="block"><span className="label">Метка 1</span><input name="tag1" className="input" placeholder="например: прокси Польша" autoComplete="off" /></label>
              <label className="block"><span className="label">Метка 2</span><input name="tag2" className="input" placeholder="например: карта Monobank" autoComplete="off" /></label>
              <label className="block"><span className="label">Метка 3</span><input name="tag3" className="input" placeholder="например: кто регистрировал" autoComplete="off" /></label>
            </div>
            <p className="help">Метки — это то, по чему потом ищутся закономерности блокировок. Пишите одинаковое одинаково: «прокси Польша» и «Польша прокси» посчитаются как две разные метки.</p>
            <SubmitButton className="btn-brand" pendingText="Проверяю ключи в DeepL…">Добавить в резерв</SubmitButton>
          </ActionForm>
        </Card>

        <Card title="Список ключей">
          <div className="mb-3 flex flex-wrap gap-1.5">
            {tabs.map((t) => (
              <a key={t.id} href={`?show=${t.id}`} className={`tab ${show === t.id ? "active" : ""}`}>{t.label}</a>
            ))}
          </div>
          {keys.length === 0 ? <p className="help">Здесь пока пусто.</p> : (
            <div className="table-wrap">
              <table className="table">
                <thead><tr><th>Ключ</th><th>Метки</th><th>Добавлен</th><th>Состояние</th><th>Где стоит</th><th>Расход</th><th></th></tr></thead>
                <tbody>
                  {keys.map((k) => (
                    <tr key={k.id}>
                      <td className="font-mono text-[13px] whitespace-nowrap">{k.hint}</td>
                      <td className="min-w-[220px]">
                        <details>
                          <summary className="cursor-pointer text-[13.5px]">
                            {k.email || k.tag1 || k.tag2 || k.tag3
                              ? [k.email, k.tag1, k.tag2, k.tag3].filter(Boolean).join(" · ")
                              : <span className="text-muted">без меток — добавить</span>}
                          </summary>
                          <ActionForm action={updateRegistryKey} className="mt-2 space-y-1.5" hidden={{ id: k.id, op: "labels" }}>
                            <input name="email" className="input !py-1 text-[13px]" defaultValue={k.email ?? ""} placeholder="почта регистрации" />
                            <input name="tag1" className="input !py-1 text-[13px]" defaultValue={k.tag1 ?? ""} placeholder="метка 1" />
                            <input name="tag2" className="input !py-1 text-[13px]" defaultValue={k.tag2 ?? ""} placeholder="метка 2" />
                            <input name="tag3" className="input !py-1 text-[13px]" defaultValue={k.tag3 ?? ""} placeholder="метка 3" />
                            <SubmitButton className="btn-ghost btn-sm" pendingText="…">Сохранить метки</SubmitButton>
                          </ActionForm>
                        </details>
                      </td>
                      <td className="whitespace-nowrap text-[13px]">
                        {k.source === "manual" ? exact(k.createdAt) : <><span>найден на сайте</span><div className="help">{exact(k.createdAt)} · когда заведён, неизвестно</div></>}
                      </td>
                      <td>
                        <Badge tone={STATE[k.state].tone}>{STATE[k.state].label}</Badge>
                        {k.state === "blocked" && (
                          <div className="help">
                            {k.source === "manual" && k.deadExact ? <>с {exact(k.deadAt)} · прожил {fmtLife(k.lifeDays)}</> : <>не позже {exact(k.deadAt)} · точное время неизвестно</>}
                          </div>
                        )}
                        {k.state === "quota" && <div className="help">с {exact(k.deadAt)}</div>}
                      </td>
                      <td className="text-[13.5px]">
                        {k.on.length ? k.on.map((s) => <div key={s.domain}>{s.domain}{s.installedBy === "portal" ? <span className="help"> · с {exact(s.installedAt)}</span> : null}</div>) : <span className="text-muted">—</span>}
                        {k.sites.filter((s) => s.removedAt).length > 0 && <div className="help">раньше: {[...new Set(k.sites.filter((s) => s.removedAt).map((s) => s.domain))].join(", ")}</div>}
                      </td>
                      <td className="whitespace-nowrap text-[13px]">{k.charLimit ? `${fmt(k.charUsed)} / ${fmt(k.charLimit)}` : k.charUsed ? fmt(k.charUsed) : "—"}</td>
                      <td className="text-right whitespace-nowrap">
                        {(k.state === "reserve" || k.state === "held") && (
                          <ActionForm action={updateRegistryKey} className="inline" hidden={{ id: k.id, op: "hold" }}>
                            <SubmitButton className="btn-ghost btn-sm" pendingText="…">{k.state === "held" ? "В резерв" : "Не в резерв"}</SubmitButton>
                          </ActionForm>
                        )}
                        {k.on.length === 0 && k.state !== "deleted" && (
                          <ActionForm action={updateRegistryKey} className="inline" hidden={{ id: k.id, op: "delete" }}>
                            <SubmitButton className="btn-ghost btn-sm text-danger" pendingText="…" confirm={`Убрать ключ ${k.hint} из реестра? В статистике блокировок он останется, только если уже заблокирован.`}>Убрать</SubmitButton>
                          </ActionForm>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>
    </>
  );
}
