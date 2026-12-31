import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { Badge, Card, PageHeader } from "@/components/ui";
import { ActionForm } from "@/components/ActionForm";
import { SubmitButton } from "@/components/ui/SubmitButton";
import { DeeplNav } from "@/components/deepl/DeeplNav";
import { requestDeeplSheet, saveDeeplKeysSettings } from "@/actions/deeplKeys";
import { getSettings } from "@/lib/deepl/keysync";

export const dynamic = "force-dynamic";

const exact = (d: Date) => d.toLocaleString("ru-RU", { timeZone: "Europe/Kyiv", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit" });

const TYPE: Record<string, { label: string; tone: "ok" | "warn" | "danger" | "neutral" | "brand" }> = {
  added: { label: "добавлен", tone: "brand" },
  found: { label: "найден на сайте", tone: "neutral" },
  installed: { label: "поставлен на сайт", tone: "ok" },
  removed: { label: "снят", tone: "neutral" },
  blocked: { label: "заблокирован", tone: "danger" },
  quota: { label: "лимит исчерпан", tone: "warn" },
  revived: { label: "снова работает", tone: "ok" },
  no_reserve: { label: "нет резерва", tone: "danger" },
  sync_error: { label: "сайт не ответил", tone: "warn" },
  run: { label: "обход", tone: "neutral" },
  sheet: { label: "сбор из таблицы", tone: "brand" },
  notify: { label: "сообщение в бот", tone: "brand" },
  shared: { label: "общий ключ", tone: "warn" },
  unshared: { label: "общий ключ снят", tone: "neutral" },
};

/** Журнал событий по ключам и настройки обхода. */
export default async function DeeplLogPage() {
  await requireUser();
  const [events, settings] = await Promise.all([prisma.deeplKeyEvent.findMany({ orderBy: { at: "desc" }, take: 300 }), getSettings()]);
  const hints = new Map((await prisma.deeplKey.findMany({ where: { id: { in: [...new Set(events.map((e) => e.keyId).filter((x): x is string => !!x))] } }, select: { id: true, hint: true } })).map((k) => [k.id, k.hint]));

  return (
    <>
      <DeeplNav />
      <PageHeader title="Журнал и настройки" subtitle="Всё, что происходило с ключами: добавление, блокировка, замена на сайте. И как часто портал обходит сайты." />

      <div className="space-y-5">
        <Card title="Сбор ключей из таблицы" description="Портал сам забирает новые ключи из таблицы «API» три раза в день: в 13:00, 17:00 и 23:00 по Киеву. Каждый новый ключ получает метки (почтовый сервис, сайт назначения, время регистрации) и сразу проверяется в DeepL. Сразу после сбора портал обходит все сайты: проверяет ключи резерва и ключи на каждом сайте, заблокированные меняет на проверенные.">
          <p className="text-[14.5px] mb-3">{settings.sheetLastNote ?? "Сборов ещё не было."}</p>
          <ActionForm action={requestDeeplSheet} className="inline">
            <SubmitButton className="btn-ghost btn-sm" pendingText="…">Забрать из таблицы сейчас</SubmitButton>
          </ActionForm>
        </Card>

        <Card title="Настройки обхода" description={settings.lastRunNote ? `Последний обход — ${settings.lastRunNote}` : "Обходов ещё не было."}>
          <ActionForm action={saveDeeplKeysSettings} className="flex flex-wrap items-end gap-4">
            <label className="block">
              <span className="label">Как часто обходить сайты</span>
              <select name="everyHours" className="input w-56" defaultValue={String(settings.everyHours)}>
                <option value="12">2 раза в день</option>
                <option value="24">раз в день</option>
                <option value="72">раз в 3 дня</option>
              </select>
            </label>
            <label className="block">
              <span className="label">Запасных ключей на сайте</span>
              <input name="spareDefault" type="number" min={0} max={9} className="input w-28" defaultValue={settings.spareDefault} />
            </label>
            <label className="block">
              <span className="label">Запасных на активно наполняемом сайте</span>
              <input name="spareActive" type="number" min={0} max={9} className="input w-28" defaultValue={settings.spareActive} />
            </label>
            <label className="flex items-center gap-2 pb-2">
              <input type="checkbox" name="autoReplace" defaultChecked={settings.autoReplace} />
              <span>Снимать заблокированные ключи и докладывать из резерва до нормы</span>
            </label>
            <SubmitButton className="btn-primary" pendingText="…">Сохранить</SubmitButton>
          </ActionForm>
          <p className="help mt-3">Между обходами сайт сам переключается на следующий рабочий ключ из своего списка — это делает плагин. Портал при обходе убирает заблокированные ключи и докладывает новые из резерва. Норма сайта — один работающий ключ плюс запасные; если резерва на всех не хватает, ключи раздаются по одному сайтам, где рабочих меньше всего. Какие сайты считать активно наполняемыми, отмечается на вкладке «Сайты».</p>
        </Card>

        <Card title="Журнал" description="Последние 300 событий, время киевское.">
          {events.length === 0 ? <p className="help">Событий пока нет.</p> : (
            <div className="table-wrap">
              <table className="table">
                <thead><tr><th>Когда</th><th>Событие</th><th>Ключ</th><th>Сайт</th><th>Подробности</th></tr></thead>
                <tbody>
                  {events.map((e) => (
                    <tr key={e.id}>
                      <td className="whitespace-nowrap text-[13px]">{exact(e.at)}</td>
                      <td><Badge tone={TYPE[e.type]?.tone ?? "neutral"}>{TYPE[e.type]?.label ?? e.type}</Badge></td>
                      <td className="font-mono text-[13px] whitespace-nowrap">{e.keyId ? hints.get(e.keyId) ?? "—" : "—"}</td>
                      <td>{e.domain ?? "—"}</td>
                      <td className="text-[13.5px]">{e.note}</td>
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
