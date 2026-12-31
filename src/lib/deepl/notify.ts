/**
 * DeepL Keys: сообщение в Telegram после сбора и обхода по расписанию (владелец 31.12.2026).
 * Одно сообщение на обход и только по делу: ключ заблокирован, ключ поставлен из резерва, сайт остался без рабочих
 * ключей, сайт не ответил, сбор из таблицы не удался. Если ничего не случилось, бот молчит; о пустом резерве без других
 * событий напоминает раз в день, в первый час сбора.
 * Бот — тот же, что у сводок заливки (строка UplBot "main"); чат — DeeplKeysSettings.tgChatId, пусто — чат сводок заливки. Без next/*.
 */
import { prisma } from "@/lib/db";
import { decryptSecret } from "@/lib/crypto";
import { appUrl, esc, tgSend } from "@/lib/tasks/telegram";
import type { SeenEvent } from "./keysync";

const NAMES = 12;
const list = (names: string[]) => names.slice(0, NAMES).map(esc).join(", ") + (names.length > NAMES ? ` и ещё ${names.length - NAMES}` : "");
const dm = (d: Date) => d.toLocaleDateString("ru-RU", { timeZone: "Europe/Kyiv", day: "2-digit", month: "2-digit" });

export type RunFacts = { time: string; events: SeenEvent[]; reserve: number; shortfall: number; failed: string[]; sheetError: string | null; remind: boolean };

/** Текст сообщения или null, если писать не о чем. */
export async function runText(f: RunFacts): Promise<string | null> {
  const of = (t: string) => f.events.filter((e) => e.type === t);
  const blocked = of("blocked");
  const installed = of("installed");
  const quota = of("quota");
  const shared = of("shared");
  const empty = [...new Set(of("no_reserve").map((e) => e.domain ?? "?"))];
  const lowReserve = f.reserve === 0 && f.shortfall > 0;
  if (!blocked.length && !quota.length && !shared.length && !installed.length && !empty.length && !f.failed.length && !f.sheetError && !(lowReserve && f.remind)) return null;

  const keys = await prisma.deeplKey.findMany({ where: { id: { in: blocked.map((e) => e.keyId).filter((x): x is string => !!x) } }, select: { id: true, hint: true, tag1: true, createdAt: true, source: true } });
  const byId = new Map(keys.map((k) => [k.id, k]));
  const lines = [`🔑 <b>DeepL Keys, ${f.time}</b>`];
  if (blocked.length) {
    lines.push(`🚫 DeepL заблокировал ключей: ${blocked.length}`);
    for (const e of blocked.slice(0, 15)) {
      const k = e.keyId ? byId.get(e.keyId) : null;
      const about = k ? `${esc(k.hint)}${k.tag1 ? `, ${esc(k.tag1)}` : ""}${k.source === "manual" ? `, зарегистрирован ${dm(k.createdAt)}` : ""}` : "ключ";
      lines.push(`• ${e.domain ? esc(e.domain) : "не на сайте"}: ${about}`);
    }
    if (blocked.length > 15) lines.push(`• и ещё ${blocked.length - 15}`);
  }
  if (quota.length) lines.push(`⏳ Исчерпан месячный лимит символов: ${quota.length} (${list([...new Set(quota.map((e) => e.domain ?? "не на сайте"))])})`);
  if (installed.length) lines.push(`🔁 Поставлено из резерва: ${installed.length} (${list([...new Set(installed.map((e) => e.domain ?? "?"))])})`);
  if (shared.length) lines.push(`🤝 Резерв пуст, поставлены общие ключи: ${shared.length} (${list([...new Set(shared.map((e) => e.domain ?? "?"))])})`);
  if (empty.length) lines.push(`❌ Нет ни одного рабочего ключа, заменить нечем: ${list(empty)}`);
  if (f.failed.length) lines.push(`⚠️ Сайты не ответили: ${list(f.failed)}`);
  if (f.sheetError) lines.push(`⚠️ ${esc(f.sheetError)}`);
  if (lowReserve) lines.push(`📭 Резерв пуст, до нормы не хватает ключей: ${f.shortfall}`);
  else lines.push(`В резерве ключей: ${f.reserve}${f.shortfall ? `, до нормы не хватает ${f.shortfall}` : ""}`);
  lines.push(`<a href="${appUrl("/discovery/deepl/log")}">Открыть журнал</a>`);
  return lines.join("\n");
}

/** Отправить в чат сводок заливки. Бот не настроен или чат не выбран — молча пропускаем. */
export async function sendDeepl(html: string): Promise<{ ok: boolean; error?: string }> {
  const bot = await prisma.uplBot.findUnique({ where: { id: "main" }, select: { tokenEnc: true, chatId: true } });
  const chatId = (await prisma.deeplKeysSettings.findUnique({ where: { id: "main" }, select: { tgChatId: true } }))?.tgChatId || bot?.chatId;
  if (!bot || !chatId) return { ok: false, error: "бот не настроен или чат не выбран" };
  let token: string;
  try { token = decryptSecret(bot.tokenEnc); } catch { return { ok: false, error: "токен бота не расшифровался" }; }
  return tgSend(token, chatId, html);
}

export async function notifyRun(f: RunFacts): Promise<string | null> {
  const text = await runText(f);
  if (!text) return null;
  const r = await sendDeepl(text);
  return r.ok ? "сообщение в бот отправлено" : `сообщение в бот не ушло: ${r.error}`;
}
