import { Card, Field } from "@/components/ui";
import { ActionForm } from "@/components/ActionForm";
import { SubmitButton } from "@/components/ui/SubmitButton";
import { askBotSummaryAction, saveBotOptionsAction, saveBotTokenAction } from "@/actions/uploaderBot";
import { prisma } from "@/lib/db";
import { BOT_ID, parseChats, parseTags } from "@/lib/uploader/tgbot";

const when = (d: Date) => d.toLocaleString("ru-RU", { timeZone: "Europe/Berlin", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

/** Telegram-бот заливки: токен, чат, часы сводок, кого отмечать по командам. Показывается только главному администратору. */
export async function BotCard() {
  const [bot, sites] = await Promise.all([prisma.uplBot.findUnique({ where: { id: BOT_ID } }), prisma.pinSite.findMany({ where: { isActive: true }, distinct: ["teamId"], select: { teamId: true } })]);
  const teams = await prisma.team.findMany({ where: { id: { in: sites.map((s) => s.teamId) } }, orderBy: { name: "asc" }, select: { id: true, name: true } });
  const chats = parseChats(bot?.chats), tags = parseTags(bot?.tags);
  return (
    <Card title="Telegram-бот заливки" description="Три короткие сводки в день в общий чат: утром — что залито, днём — после допроверок, вечером — итог. Всё хорошо — одно сообщение «всё залито». Ответственного бот отмечает, только если нужны руки.">
      <div id="bot" className="space-y-4">
        <div>
          <div className="mb-1.5 text-[13.5px]"><b>1. Токен</b> {bot ? <span className="text-ok">— подключён @{bot.username}</span> : <span className="text-warn">— бот не подключён</span>}</div>
          <ActionForm action={saveBotTokenAction} className="flex flex-wrap gap-2">
            <input name="token" className="input font-mono text-[12.5px] min-w-[240px] flex-1" placeholder="токен из @BotFather" autoComplete="off" required />
            <SubmitButton className="btn-primary" pendingText="Проверяю…">{bot ? "Заменить" : "Подключить"}</SubmitButton>
          </ActionForm>
        </div>
        {bot && (
          <ActionForm action={saveBotOptionsAction} className="space-y-3">
            <Field label="2. Чат для сводок" hint="Добавьте бота в чат — через полминуты он появится в этом списке (обновите страницу).">
              <select name="chatId" className="input" defaultValue={bot.chatId ?? ""}>
                <option value="">— не выбран —</option>
                {bot.chatId && !chats.some((c) => c.id === bot.chatId) ? <option value={bot.chatId}>{bot.chatId}</option> : null}
                {chats.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
              </select>
            </Field>
            <div className="grid gap-2 sm:grid-cols-2">
              {teams.map((t) => <Field key={t.id} label={`Кого отмечать: ${t.name}`}><input name={`tag_${t.id}`} className="input" defaultValue={tags[t.id] ?? ""} placeholder="@имя_в_телеграме" autoComplete="off" /></Field>)}
              <Field label="Часы сводок (время Берлина)" hint="Последний час — итог дня."><input name="hours" className="input" defaultValue={bot.hours} /></Field>
            </div>
            <SubmitButton className="btn-primary" pendingText="Сохраняю…">Сохранить</SubmitButton>
          </ActionForm>
        )}
        {bot?.chatId && (
          <ActionForm action={askBotSummaryAction} className="flex flex-wrap items-center gap-2">
            <SubmitButton className="btn" pendingText="Прошу…">Прислать сводку сейчас</SubmitButton>
            {bot.lastSentAt ? <span className="help">последняя: {when(bot.lastSentAt)}</span> : null}
          </ActionForm>
        )}
        {bot?.lastError ? <div className="text-[13px] text-danger">Telegram: {bot.lastError}</div> : null}
      </div>
    </Card>
  );
}
