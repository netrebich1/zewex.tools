import Link from "next/link";
import { prisma } from "@/lib/db";
import { requireHealth, hlSettings, HEALTH } from "@/lib/health/access";
import { issueHealthCode, saveHealthBot, saveFatSecretApp, saveHealthGoals, saveWhoopApp, unlinkHealthChat, whoopSyncNow } from "@/actions/health";
import { num, timeIn } from "@/lib/health/day";
import { cleanCatalog } from "@/lib/health/catalog";
import { MICRO } from "@/lib/health/nutrients";
import { whoopRedirectUri } from "@/lib/health/whoop";
import { TkForm, Btn } from "@/components/tasks/TkForm";
import { Card } from "@/components/ui";

export const dynamic = "force-dynamic";

/** Настройки дневника: личный бот, привязка чата, цели дня и часовой пояс. Виден только владельцу раздела. */
export default async function HealthSettings({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  await requireHealth();
  const s = await hlSettings();
  const sp = await searchParams;
  const [project, whoopCount, fsChecked, fsFound] = await Promise.all([
    prisma.project.findUnique({ where: { slug: HEALTH }, select: { id: true } }),
    prisma.hlWhoop.count(),
    prisma.hlEntry.count({ where: { refAt: { not: null } } }),
    prisma.hlEntry.count({ where: { refKcal100: { not: null } } }),
  ]);
  const whoopOn = !!s.whoopRefreshEnc;
  const catalog = cleanCatalog(s.catalog);
  const microText = (m?: Record<string, number>) => Object.entries(m ?? {}).map(([k, v]) => { const d = MICRO.find((x) => x.key === k); return d ? `${d.name.toLowerCase()} ${num(v, v < 20 ? 2 : 0)} ${d.unit}` : ""; }).filter(Boolean).join(", ");
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-semibold">Здоровье: настройки</h1>
        <Link href="/health" className="btn-ghost btn-sm">← К дневнику</Link>
      </div>
      {sp.ok && <p className="mb-4 rounded-lg border border-line/70 p-3 text-[14px] text-ok">{sp.ok}</p>}
      {sp.error && <p className="mb-4 rounded-lg border border-line/70 p-3 text-[14px] text-danger">{sp.error}</p>}
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="space-y-4 min-w-0">
          <Card title="1. Личный бот" description="Отдельный бот только для вас. Он принимает текст и фото еды, вес, добавки и заметки о самочувствии.">
            {s.botUsername ? (
              <p className="text-[14px] mb-3">Подключён <a href={`https://t.me/${s.botUsername}`} target="_blank" rel="noreferrer" className="font-semibold underline">@{s.botUsername}</a>{s.lastError && <span className="text-danger"> · ошибка опроса: {s.lastError}</span>}</p>
            ) : (
              <ol className="list-decimal pl-5 text-[14px] space-y-1 mb-3">
                <li>В Telegram откройте <a href="https://t.me/BotFather" target="_blank" rel="noreferrer" className="underline">@BotFather</a> и отправьте <code>/newbot</code>.</li>
                <li>Придумайте имя и адрес бота (адрес должен кончаться на <code>bot</code>).</li>
                <li>Скопируйте токен вида <code>123456:ABC-…</code> и вставьте в поле ниже.</li>
              </ol>
            )}
            <TkForm action={saveHealthBot} className="flex items-center gap-2">
              <input id="hl-token" name="token" type="password" className="input" placeholder={s.botUsername ? "Новый токен (пусто — отключить бота)" : "Токен от BotFather"} autoComplete="off" />
              <Btn className="btn-primary shrink-0">{s.botUsername ? "Заменить" : "Подключить"}</Btn>
            </TkForm>
          </Card>

          <Card title="2. Мой чат" description="Бот отвечает только одному чату. Всем остальным он отказывает.">
            {s.chatId ? (
              <div className="space-y-3">
                <p className="text-[14px]">Привязан: <b>{s.tgName ?? "чат " + s.chatId}</b></p>
                <TkForm action={unlinkHealthChat} confirm="Отвязать чат от бота?" inline><Btn className="btn-ghost btn-sm text-danger">Отвязать чат</Btn></TkForm>
              </div>
            ) : (
              <div className="space-y-2">
                {s.code
                  ? <p className="text-[15px]">Отправьте боту{s.botUsername ? <> <a href={`https://t.me/${s.botUsername}?start=${s.code}`} target="_blank" rel="noreferrer" className="underline font-semibold">@{s.botUsername}</a></> : ""}: <code className="rounded bg-ink/5 px-2 py-1 text-[15px] font-bold">/start {s.code}</code></p>
                  : <p className="help">Получите код и отправьте его боту командой /start.</p>}
                <TkForm action={issueHealthCode} inline><Btn className="btn-ghost btn-sm">{s.code ? "Новый код" : "Получить код"}</Btn></TkForm>
              </div>
            )}
          </Card>
        </div>

        <div className="space-y-4 min-w-0">
          <Card title="3. Ключ для разбора еды" description="Каждое сообщение боту разбирает модель ИИ: она называет продукты, порции и калории. Ей нужен ключ.">
            <p className="text-[14px]">Откройте {project ? <Link href={`/projects/${HEALTH}`} className="underline">страницу проекта «Здоровье»</Link> : "страницу проекта «Здоровье»"} и задайте правило ключа для слота «Разбор сообщения». Модель должна уметь смотреть картинки.</p>
          </Card>

          <Card title="Whoop" description="Восстановление, сон, нагрузка и тренировки приходят в дневник сами, раз в два часа.">
            {whoopOn ? (
              <div className="space-y-3">
                <p className="text-[14px]">Подключён. Записей в дневнике: <b>{whoopCount}</b>. {s.whoopSyncedAt ? <>Последний сбор: {timeIn(s.tz, s.whoopSyncedAt)}.</> : "Сбор начнётся в течение минуты, первая загрузка истории занимает несколько минут."}</p>
                {s.whoopError && <p className="help text-danger">Ошибка последнего сбора: {s.whoopError}</p>}
                <div className="flex flex-wrap gap-2">
                  <TkForm action={whoopSyncNow} inline><Btn className="btn-ghost btn-sm">Обновить сейчас</Btn></TkForm>
                  <a href="/api/health/whoop/start" className="btn-ghost btn-sm">Войти в Whoop заново</a>
                </div>
              </div>
            ) : (
              <ol className="list-decimal pl-5 text-[14px] space-y-1 mb-3">
                <li>Откройте <a href="https://developer-dashboard.whoop.com" target="_blank" rel="noreferrer" className="underline">developer-dashboard.whoop.com</a> и войдите своим аккаунтом Whoop.</li>
                <li>Создайте команду (Team) и приложение (App). Отметьте все права на чтение (read).</li>
                <li>В поле Redirect URL вставьте: <code className="break-all rounded bg-ink/5 px-1">{whoopRedirectUri()}</code></li>
                <li>Скопируйте Client ID и Client Secret в поля ниже и сохраните.</li>
                <li>Нажмите «Войти в Whoop» и разрешите доступ.</li>
              </ol>
            )}
            <TkForm action={saveWhoopApp} className="mt-3 space-y-2">
              <div><label className="label" htmlFor="hl-whoop-id">Client ID</label><input id="hl-whoop-id" name="clientId" defaultValue={s.whoopClientId ?? ""} className="input" autoComplete="off" placeholder="Пусто — отключить Whoop" /></div>
              <div><label className="label" htmlFor="hl-whoop-secret">Client Secret</label><input id="hl-whoop-secret" name="secret" type="password" className="input" autoComplete="off" placeholder={s.whoopSecretEnc ? "Сохранён. Вставьте новый, чтобы заменить" : "Client Secret"} /></div>
              <div className="flex flex-wrap items-center gap-2">
                <Btn className="btn-ghost">Сохранить</Btn>
                {s.whoopClientId && s.whoopSecretEnc && !whoopOn && <a href="/api/health/whoop/start" className="btn-primary">Войти в Whoop</a>}
              </div>
            </TkForm>
          </Card>

          <Card title="FatSecret: сверка калорийности" description="Каждая запись еды с весом в граммах сверяется с базой продуктов FatSecret. Расхождение больше 15 % бот и дневник показывают отдельно. Сами записи не меняются.">
            {s.fsClientId && s.fsSecretEnc
              ? <p className="mb-3 text-[14px]">Ключ сохранён. Сверено записей: <b>{fsChecked}</b>, из них найдено в базе: <b>{fsFound}</b>.{s.fsError && <span className="text-danger"> Ошибка: {s.fsError}</span>}</p>
              : (
                <ol className="mb-3 list-decimal space-y-1 pl-5 text-[14px]">
                  <li>Откройте <a href="https://platform.fatsecret.com/register" target="_blank" rel="noreferrer" className="underline">platform.fatsecret.com</a> и зарегистрируйте бесплатный доступ (Basic).</li>
                  <li>В кабинете разработчика откройте раздел с ключами (API Keys, OAuth 2.0) и скопируйте Client ID и Client Secret.</li>
                  <li>Там же в списке разрешённых IP-адресов (IP Restrictions) добавьте адрес сервера: <code className="rounded bg-ink/5 px-1">45.67.130.161</code>. Изменение начинает действовать в течение суток.</li>
                  <li>Вставьте Client ID и Client Secret в поля ниже и сохраните.</li>
                </ol>
              )}
            <TkForm action={saveFatSecretApp} className="space-y-2">
              <div><label className="label" htmlFor="hl-fs-id">Client ID</label><input id="hl-fs-id" name="clientId" defaultValue={s.fsClientId ?? ""} className="input" autoComplete="off" placeholder="Пусто — отключить сверку" /></div>
              <div><label className="label" htmlFor="hl-fs-secret">Client Secret</label><input id="hl-fs-secret" name="secret" type="password" className="input" autoComplete="off" placeholder={s.fsSecretEnc ? "Сохранён. Вставьте новый, чтобы заменить" : "Client Secret"} /></div>
              <Btn className="btn-ghost">Сохранить</Btn>
            </TkForm>
          </Card>

          <Card title="Цели дня" description="Бот показывает после каждой записи, сколько осталось до цели. Пустое поле — без цели.">
            <TkForm action={saveHealthGoals} className="space-y-3">
              <div className="flex flex-wrap gap-3">
                <div><label className="label" htmlFor="hl-kcal">Калории в день</label><input id="hl-kcal" name="kcalGoal" inputMode="numeric" defaultValue={s.kcalGoal ?? ""} className="input !w-32" placeholder="2100" /></div>
                <div><label className="label" htmlFor="hl-protein">Белок, г</label><input id="hl-protein" name="proteinGoal" inputMode="numeric" defaultValue={s.proteinGoal ?? ""} className="input !w-28" placeholder="150" /></div>
                <div><label className="label" htmlFor="hl-fat">Жиры, г</label><input id="hl-fat" name="fatGoal" inputMode="numeric" defaultValue={s.fatGoal ?? ""} className="input !w-28" placeholder="65" /></div>
                <div><label className="label" htmlFor="hl-carbs">Углеводы, г</label><input id="hl-carbs" name="carbsGoal" inputMode="numeric" defaultValue={s.carbsGoal ?? ""} className="input !w-28" placeholder="170" /></div>
                <div><label className="label" htmlFor="hl-weight">Цель по весу, кг</label><input id="hl-weight" name="weightGoal" inputMode="decimal" defaultValue={s.weightGoal ?? ""} className="input !w-28" placeholder="82" /></div>
              </div>
              <div><label className="label" htmlFor="hl-tz">Часовой пояс</label><input id="hl-tz" name="tz" defaultValue={s.tz} className="input !w-56" placeholder="Europe/Kyiv" /><p className="help mt-1">По нему считается, к какому дню относится запись. Примеры: Europe/Kyiv, Europe/Malta.</p></div>
              <Btn className="btn-ghost">Сохранить</Btn>
            </TkForm>
          </Card>
        </div>
      </div>

      <div className="mt-4">
        <Card title="Свои продукты и добавки" description="То, что ты ешь и принимаешь постоянно. Для этих строк бот не оценивает состав заново, а считает от веса или числа штук по одним и тем же значениям, поэтому одинаковая еда даёт одинаковые цифры. Список пополняет и правит разбор; чтобы добавить продукт точно, пришли боту фото этикетки с составом на 100 г.">
          {catalog.length ? (
            <div className="overflow-x-auto">
              <table className="w-full text-[13px] tabular-nums">
                <thead><tr className="help text-left"><th className="py-1 pr-2 font-normal">Название</th><th className="py-1 pr-2 font-normal">На что</th><th className="py-1 pr-2 text-right font-normal">Ккал</th><th className="py-1 pr-2 text-right font-normal">Б</th><th className="py-1 pr-2 text-right font-normal">Ж</th><th className="py-1 pr-2 text-right font-normal">У</th><th className="py-1 pr-2 font-normal">Микроэлементы</th><th className="py-1 font-normal">Откуда значения</th></tr></thead>
                <tbody>
                  {catalog.map((c) => (
                    <tr key={c.name} className="border-t border-line/50 align-top">
                      <td className="py-1.5 pr-2">{c.kind === "supplement" ? "💊 " : ""}{c.name}{c.note ? <span className="help block">{c.note}</span> : null}</td>
                      <td className="py-1.5 pr-2 whitespace-nowrap">{c.per === "100" ? "100 г" : "1 шт"}</td>
                      <td className="py-1.5 pr-2 text-right">{c.kcal ?? "—"}</td>
                      <td className="py-1.5 pr-2 text-right">{c.protein ?? "—"}</td>
                      <td className="py-1.5 pr-2 text-right">{c.fat ?? "—"}</td>
                      <td className="py-1.5 pr-2 text-right">{c.carbs ?? "—"}</td>
                      <td className="py-1.5 pr-2">{microText(c.micro) || "—"}</td>
                      <td className="py-1.5 help">{c.src ?? ""}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <p className="help">Справочник пока пуст.</p>}
        </Card>
      </div>
    </>
  );
}
