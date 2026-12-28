import Link from "next/link";
import { prisma } from "@/lib/db";
import { requireHealth, hlSettings, HEALTH } from "@/lib/health/access";
import { issueHealthCode, saveHealthBot, saveHealthGoals, unlinkHealthChat } from "@/actions/health";
import { TkForm, Btn } from "@/components/tasks/TkForm";
import { Card } from "@/components/ui";

export const dynamic = "force-dynamic";

/** Настройки дневника: личный бот, привязка чата, цели дня и часовой пояс. Виден только владельцу раздела. */
export default async function HealthSettings() {
  await requireHealth();
  const s = await hlSettings();
  const project = await prisma.project.findUnique({ where: { slug: HEALTH }, select: { id: true } });
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-semibold">Здоровье: настройки</h1>
        <Link href="/health" className="btn-ghost btn-sm">← К дневнику</Link>
      </div>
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

          <Card title="Цели дня" description="Бот показывает после каждой записи, сколько осталось до цели. Пустое поле — без цели.">
            <TkForm action={saveHealthGoals} className="space-y-3">
              <div className="flex flex-wrap gap-3">
                <div><label className="label" htmlFor="hl-kcal">Калории в день</label><input id="hl-kcal" name="kcalGoal" inputMode="numeric" defaultValue={s.kcalGoal ?? ""} className="input !w-32" placeholder="2100" /></div>
                <div><label className="label" htmlFor="hl-protein">Белок, г</label><input id="hl-protein" name="proteinGoal" inputMode="numeric" defaultValue={s.proteinGoal ?? ""} className="input !w-28" placeholder="150" /></div>
                <div><label className="label" htmlFor="hl-weight">Цель по весу, кг</label><input id="hl-weight" name="weightGoal" inputMode="decimal" defaultValue={s.weightGoal ?? ""} className="input !w-28" placeholder="82" /></div>
              </div>
              <div><label className="label" htmlFor="hl-tz">Часовой пояс</label><input id="hl-tz" name="tz" defaultValue={s.tz} className="input !w-56" placeholder="Europe/Kyiv" /><p className="help mt-1">По нему считается, к какому дню относится запись. Примеры: Europe/Kyiv, Europe/Malta.</p></div>
              <Btn className="btn-ghost">Сохранить</Btn>
            </TkForm>
          </Card>
        </div>
      </div>
    </>
  );
}
