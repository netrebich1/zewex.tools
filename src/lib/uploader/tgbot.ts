/**
 * Telegram-сводки заливки (владелец 28.12.2026): не поток сообщений, а три коротких в день — утром (залито / не залито),
 * днём (после допроверок) и вечером (итог). Всё хорошо — одна строка «всё залито». Ответственного по команде бот отмечает
 * только там, где нужны руки: файл не принят; вечером — ещё и там, где за день не появилось ни одного пина.
 * «Pinterest ещё создаёт» — не проблема, а ожидание: с 27.12.2026 пины появляются через 2–10 ч после приёма файла.
 *
 * Бот — строка UplBot (токен зашифрован, вводит сам владелец в «Настройках» заливки). Чат выбирается там же из тех, куда
 * бота добавили: сам бот ни к какому чату не привязывается — добавить его к себе может любой. Сейчас бот один ("main") на все
 * команды; таблица рассчитана на несколько. Тик — uplBotTick из worker/cron.ts. Без next/*.
 */
import { prisma } from "@/lib/db";
import { decryptSecret } from "@/lib/crypto";
import { TZ } from "@/lib/pins/runs/stats";
import { startOfDay, todayKey, zonedParts } from "@/lib/pins/schedule/math";
import { appUrl, esc, tgGetUpdates, tgSend, type TgUpdate } from "@/lib/tasks/telegram";
import { previewDay } from "./csv";
import { fetchCreatedPins, normTitle } from "./fact";
import type { ErrorKind, TaskResult } from "./types";

export const BOT_ID = "main";
/** Пинов в расписании Pinterest, с которых считаем, что файл принят и пины создаются (как PRECHECK_GROWN в agent.ts). */
const SCHEDULED_OK = 5;
const NAMES = 8;
const PARALLEL = 8;

export type BotChat = { id: string; title: string; at: string };
export const parseChats = (v: unknown): BotChat[] => (Array.isArray(v) ? (v as BotChat[]).filter((c) => c && typeof c.id === "string") : []);
export const parseTags = (v: unknown): Record<string, string> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, string>) : {});
export function parseHours(s: string): number[] {
  return [...new Set(s.split(/[^\d]+/).filter(Boolean).map(Number).filter((n) => n >= 0 && n <= 23))].sort((a, b) => a - b);
}

/** Короткая причина для чата: полные подписи (ERROR_LABELS) слишком длинные. */
const SHORT: Partial<Record<ErrorKind, string>> = {
  dolphin_offline: "Dolphin не запущен", dolphin_auth: "Dolphin: не тот вход", profile_not_found: "нет профиля Dolphin", profile_busy: "профиль открыт в Dolphin",
  proxy_failed: "прокси не отвечает", browser_missing: "нет ядра браузера в Dolphin", not_logged_in: "нет входа в Pinterest", pinterest_rejected: "Pinterest отклонил файл",
  rate_limited: "Pinterest ограничил аккаунт", upload_form_changed: "изменилась страница Pinterest", network: "сбой сети", stopped: "остановлено",
};

export type SiteState = { site: string; teamId: string; state: "ok" | "wait" | "queue" | "bad"; why?: string; found: number; plan: number };

/** Состояние каждого сайта, у которого на сегодня есть пины: по заданиям, расписанию и открытому списку пинов аккаунта. */
export async function siteStates(teamIds: string[], now = new Date()): Promise<SiteState[]> {
  const day = todayKey(now, TZ);
  const sites = await prisma.pinSite.findMany({ where: { isActive: true, teamId: { in: teamIds } }, select: { id: true, name: true, teamId: true }, orderBy: { name: "asc" } });
  const ids = sites.map((s) => s.id);
  const [accounts, marks, tasks] = await Promise.all([
    prisma.uplAccount.findMany({ where: { pinSiteId: { in: ids } }, select: { pinSiteId: true, pinUsername: true, status: true } }),
    prisma.prjUpload.findMany({ where: { pinSiteId: { in: ids }, day }, select: { pinSiteId: true } }),
    prisma.uplTask.findMany({ where: { pinSiteId: { in: ids }, day, phase: "upload" }, orderBy: { updatedAt: "desc" }, select: { pinSiteId: true, status: true, errorKind: true, error: true, pinIds: true, result: true } }),
  ]);
  const acc = new Map(accounts.map((a) => [a.pinSiteId, a]));
  const marked = new Set(marks.map((m) => m.pinSiteId));
  const from = startOfDay(day, TZ);
  const out: SiteState[] = [];
  const queue = [...sites];
  await Promise.all(Array.from({ length: PARALLEL }, async () => {
    for (let s = queue.shift(); s; s = queue.shift()) {
      const a = acc.get(s.id);
      if (a?.status === "off") continue;
      const mine = tasks.filter((t) => t.pinSiteId === s!.id);
      const done = mine.filter((t) => t.status === "DONE");
      const base = { site: s.name.replace(/^https?:\/\/|\/$/g, ""), teamId: s.teamId, found: 0 };
      if (!done.length && !marked.has(s.id)) {
        // Файл Pinterest ещё не принимал. Нет пинов на день — сайт в сводку не входит.
        const count = (await previewDay(s.id, s.name, day, now))?.count ?? 0;
        if (!count) continue;
        const last = mine[0];
        if (last && (last.status === "QUEUED" || last.status === "LEASED")) out.push({ ...base, state: "queue", plan: count });
        else out.push({ ...base, state: "bad", plan: count, why: last ? SHORT[last.errorKind as ErrorKind] ?? (last.error ?? "ошибка").slice(0, 60) : "не запускался" });
        continue;
      }
      // Пины дня: из принятых файлов; залито руками — пины, стоящие на этот день.
      const pinIds = [...new Set(done.flatMap((t) => (Array.isArray(t.pinIds) ? (t.pinIds as string[]) : [])))];
      const items = await prisma.pinRunItem.findMany({
        where: pinIds.length ? { id: { in: pinIds } } : { siteId: s.id, status: "READY", moderation: "APPROVED", scheduledAt: { gte: from, lt: new Date(from.getTime() + 86_400_000) } },
        select: { title: true },
      });
      const pins = a?.pinUsername ? await fetchCreatedPins(a.pinUsername, from.getTime()) : null;
      const seen = new Set((pins ?? []).map((p) => p.t));
      const found = items.filter((i) => seen.has(normTitle(i.title))).length;
      const scheduled = Math.max(0, ...done.map((t) => (t.result as TaskResult | null)?.verify?.scheduled ?? 0));
      const ok = found > 0 || scheduled >= SCHEDULED_OK;
      out.push({ ...base, found, plan: items.length, state: ok ? "ok" : "wait", ...(ok || pins ? {} : { why: "не удалось проверить" }) });
    }
  }));
  return out.sort((x, y) => x.site.localeCompare(y.site));
}

const list = (names: string[]) => names.slice(0, NAMES).map(esc).join(", ") + (names.length > NAMES ? ` и ещё ${names.length - NAMES}` : "");
const num = (n: number) => n.toLocaleString("ru-RU");

/** Текст сводки. final — вечерняя: сайты без единого пина за день уже проблема, а не ожидание. */
export function summaryText(states: SiteState[], opts: { day: string; time: string; final: boolean; teams: Array<{ id: string; name: string; tag: string }> }): string {
  const head = `📌 <b>Заливка ${opts.day.slice(8, 10)}.${opts.day.slice(5, 7)}, ${opts.time}</b>`;
  if (!states.length) return `${head}\nНа сегодня файлов нет.`;
  const isBad = (s: SiteState) => s.state === "bad" || (opts.final && s.state === "wait" && !s.why);
  const pins = (l: SiteState[]) => `Пинов вышло: ${num(l.reduce((n, s) => n + s.found, 0))} из ${num(l.reduce((n, s) => n + s.plan, 0))} за день`;
  const low = (l: SiteState[]) => (opts.final ? l.filter((s) => s.state === "ok" && s.plan >= 20 && s.found < s.plan * 0.25) : []);
  if (states.every((s) => s.state === "ok") && !low(states).length) return `${head}\n✅ Сегодня всё залито: ${states.length} из ${states.length} сайтов. Проверили — всё окей.\n${pins(states)}`;
  const blocks = opts.teams.flatMap((t) => {
    const l = states.filter((s) => s.teamId === t.id);
    if (!l.length) return [];
    const ok = l.filter((s) => s.state === "ok"), bad = l.filter(isBad), queue = l.filter((s) => s.state === "queue"), wait = l.filter((s) => s.state === "wait" && !isBad(s)), few = low(l);
    const lines = [`<b>${esc(t.name)}</b>: ${ok.length === l.length ? "✅ " : ""}${ok.length} из ${l.length} сайтов, пины есть`];
    if (queue.length) lines.push(`🔄 Ещё заливаются: ${queue.length}`);
    if (wait.length) lines.push(`⏳ Файл принят, ждём пины: ${wait.length}${wait.length <= NAMES ? ` (${list(wait.map((s) => s.site))})` : ""}`);
    if (few.length) lines.push(`🐢 Вышло мало: ${list(few.map((s) => `${s.site} ${s.found}/${s.plan}`))}`);
    const why = new Map<string, string[]>();
    for (const s of bad) { const k = s.why ?? "файл принят, но за день ни одного пина"; (why.get(k) ?? why.set(k, []).get(k)!).push(s.site); }
    for (const [k, names] of why) lines.push(`❌ ${esc(k)} — ${names.length}: ${list(names)}`);
    if (bad.length && t.tag) lines.push(`👉 ${esc(t.tag)}, посмотри`);
    return [lines.join("\n")];
  });
  return [head, ...blocks, `${pins(states)}\n<a href="${appUrl("/pinterest/uploader")}">Открыть «Сегодня»</a>`].join("\n\n");
}

/** Собрать сводку бота на сейчас. */
export async function buildSummary(bot: { tags: unknown; hours: string }, now = new Date()): Promise<string> {
  const tags = parseTags(bot.tags);
  const teamIds = (await prisma.pinSite.findMany({ where: { isActive: true }, distinct: ["teamId"], select: { teamId: true } })).map((s) => s.teamId);
  const teams = await prisma.team.findMany({ where: { id: { in: teamIds } }, select: { id: true, name: true } });
  const states = await siteStates(teamIds, now);
  const size = (id: string) => states.filter((s) => s.teamId === id).length;
  const p = zonedParts(now, TZ);
  const hours = parseHours(bot.hours);
  return summaryText(states, {
    day: todayKey(now, TZ), time: `${String(p.hour).padStart(2, "0")}:${String(p.minute).padStart(2, "0")}`, final: hours.length > 0 && p.hour >= hours[hours.length - 1],
    teams: teams.sort((a, b) => size(b.id) - size(a.id)).map((t) => ({ ...t, tag: tags[t.id] ?? "" })),
  });
}

/** Чаты из обновлений: куда бота добавили, где ему написали; откуда убрали — снимаем. Чистая функция. */
export function mergeChats(chats: BotChat[], updates: TgUpdate[]): BotChat[] {
  let out = [...chats];
  for (const u of updates) {
    const m = u.my_chat_member ?? u.message;
    if (!m) continue;
    const id = String(m.chat.id);
    out = out.filter((c) => c.id !== id);
    if (u.my_chat_member && ["left", "kicked"].includes(u.my_chat_member.new_chat_member.status)) continue;
    out.push({ id, title: (m.chat.title ?? [m.chat.first_name, m.chat.last_name].filter(Boolean).join(" ")).slice(0, 120) || id, at: new Date().toISOString() });
  }
  return out.slice(-10);
}

/** Какой час сводки пора отправить: последний наступивший, не отправленный сегодня; опоздание больше часа — уже не шлём. */
export function dueHour(hours: number[], hour: number, day: string, sent: unknown): number | null {
  const h = [...hours].reverse().find((x) => x <= hour);
  return h == null || hour - h > 1 || (sent as Record<string, string> | null)?.[h] === day ? null : h;
}

let busy = false;
const retryAt = new Map<string, number>();

/** Раз в 20 секунд: новые чаты бота; в свой час или по кнопке — сводка в выбранный чат. */
export async function uplBotTick(now = new Date()): Promise<string | null> {
  if (busy) return null;
  busy = true;
  try {
    for (const bot of await prisma.uplBot.findMany()) {
      let token: string;
      try { token = decryptSecret(bot.tokenEnc); } catch { continue; }
      if ((retryAt.get(bot.id) ?? 0) > now.getTime()) continue;
      const failed = async (e: string) => {
        retryAt.set(bot.id, Date.now() + 5 * 60_000);
        await prisma.uplBot.updateMany({ where: { id: bot.id }, data: { lastError: e.slice(0, 250) } });
        return `ошибка: ${e}`;
      };
      const r = await tgGetUpdates(token, bot.tgOffset, 0, ["message", "my_chat_member"]);
      if (!r.ok) return await failed(r.error);
      if (r.updates.length) {
        // Группа стала супергруппой — у чата новый номер.
        const moved = r.updates.find((u) => u.message?.migrate_to_chat_id && String(u.message.chat.id) === bot.chatId)?.message?.migrate_to_chat_id;
        if (moved) bot.chatId = String(moved);
        await prisma.uplBot.updateMany({ where: { id: bot.id }, data: { chats: mergeChats(parseChats(bot.chats), r.updates), tgOffset: r.updates[r.updates.length - 1].update_id + 1, chatId: bot.chatId } });
      }
      if (!bot.chatId) continue;
      const day = todayKey(now, TZ);
      const due = dueHour(parseHours(bot.hours), zonedParts(now, TZ).hour, day, bot.sent);
      if (due == null && !bot.askedAt) continue;
      let sent: { ok: boolean; error?: string };
      try { sent = await tgSend(token, bot.chatId, await buildSummary(bot, now)); } catch (e) { sent = { ok: false, error: e instanceof Error ? e.message : String(e) }; }
      if (!sent.ok) return await failed(sent.error ?? "не отправлено");
      await prisma.uplBot.updateMany({ where: { id: bot.id }, data: { askedAt: null, lastError: null, lastSentAt: new Date(), ...(due == null ? {} : { sent: { ...((bot.sent as Record<string, string> | null) ?? {}), [due]: day } }) } });
      return due == null ? "сводка по кнопке" : `сводка ${due}:00`;
    }
    return null;
  } finally { busy = false; }
}
