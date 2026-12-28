"use server";
/** Telegram-бот заливки: токен, чат, часы и отметки по командам (lib/uploader/tgbot.ts). Только главный администратор. */
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { encryptSecret } from "@/lib/crypto";
import { requireUploader } from "@/lib/uploader/access";
import { BOT_ID, parseChats, parseHours } from "@/lib/uploader/tgbot";
import { tgGetMe } from "@/lib/tasks/telegram";
import type { FormState } from "@/actions/uploader";

const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const DENIED = { error: "Бота настраивает только главный администратор" };
const PAGE = "/pinterest/uploader/settings";

export async function saveBotTokenAction(_p: FormState, f: FormData): Promise<FormState> {
  const me = await requireUploader();
  if (!me.superAdmin) return DENIED;
  const token = str(f, "token");
  if (!/^\d+:[\w-]{30,}$/.test(token)) return { error: "Это не похоже на токен бота: скопируйте его целиком из сообщения @BotFather" };
  try {
    const r = await tgGetMe(token);
    if (!r.ok) return { error: `Telegram не принял токен: ${r.error}` };
    const old = await prisma.uplBot.findUnique({ where: { id: BOT_ID } });
    const data = { tokenEnc: encryptSecret(token), username: r.username, lastError: null };
    // Другой бот — его чаты и счётчик обновлений свои.
    const other = old && old.username !== r.username ? { tgOffset: 0, chatId: null, chats: [] } : {};
    await prisma.uplBot.upsert({ where: { id: BOT_ID }, update: { ...data, ...other }, create: { id: BOT_ID, ...data } });
    revalidatePath(PAGE);
    return { ok: `Бот @${r.username} подключён. Добавьте его в чат и выберите этот чат ниже.` };
  } catch (e) { return { error: e instanceof Error ? e.message : String(e) }; }
}

export async function saveBotOptionsAction(_p: FormState, f: FormData): Promise<FormState> {
  const me = await requireUploader();
  if (!me.superAdmin) return DENIED;
  const bot = await prisma.uplBot.findUnique({ where: { id: BOT_ID } });
  if (!bot) return { error: "Сначала подключите бота" };
  const hours = parseHours(str(f, "hours"));
  if (!hours.length || hours.length > 6) return { error: "Часы сводок: от одного до шести чисел 0–23 через запятую, например 9, 13, 17" };
  const chatId = str(f, "chatId") || null;
  if (chatId && chatId !== bot.chatId && !parseChats(bot.chats).some((c) => c.id === chatId)) return { error: "Этого чата нет в списке — добавьте в него бота и обновите страницу" };
  const tags: Record<string, string> = {};
  for (const [k, v] of f.entries()) {
    const tag = String(v).trim();
    if (!k.startsWith("tag_") || !tag) continue;
    if (!/^@?\w{4,32}$/.test(tag)) return { error: `«${tag}» — нужно имя пользователя Telegram, например @ivan_petrov` };
    tags[k.slice(4)] = `@${tag.replace(/^@/, "")}`;
  }
  await prisma.uplBot.update({ where: { id: BOT_ID }, data: { chatId, hours: hours.join(", "), tags } });
  revalidatePath(PAGE);
  return { ok: "Сохранено" };
}

export async function askBotSummaryAction(): Promise<FormState> {
  const me = await requireUploader();
  if (!me.superAdmin) return DENIED;
  await prisma.uplBot.updateMany({ where: { id: BOT_ID }, data: { askedAt: new Date() } });
  return { ok: "Сводка придёт в чат через 1–2 минуты: бот сначала проверяет все сайты" };
}
