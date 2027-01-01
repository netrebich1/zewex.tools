import { prisma } from "@/lib/db";
import { decryptSecret } from "@/lib/crypto";
import { log } from "./log";
import { tgGetUpdates } from "@/lib/tasks/telegram";
import { handleHealthUpdate } from "@/lib/health/bot";
import { whoopTick } from "@/lib/health/whoop";
import { fsTick } from "@/lib/health/fatsecret";
import { reviewFallbackTick } from "@/lib/health/review";

/**
 * Раздел «Здоровье»: свой Telegram-бот владельца (long polling getUpdates, как у «Задач»).
 * Токен и курсор getUpdates — в HlSettings.
 */

let polling = false;

export async function healthPollLoop(isShuttingDown: () => boolean): Promise<void> {
  if (polling) return;
  polling = true;
  while (!isShuttingDown()) {
    // Whoop: раз в два часа или по просьбе из настроек. Первый раз забирается вся история.
    try {
      const w = await whoopTick();
      if (w) log.info(`health whoop sync${w.full ? " (full)" : ""}: ${w.cycles} cycles, ${w.recoveries} recoveries, ${w.sleeps} sleeps, ${w.workouts} workouts`);
    } catch (e) { log.warn("health whoop sync failed", e); }
    // Сверка новых записей еды с базой FatSecret (если владелец подключил ключ).
    try { const n = await fsTick(); if (n) log.info(`health fatsecret: checked ${n} entries`); } catch (e) { log.warn("health fatsecret check failed", e); }
    // Запасной разбор, если компьютер владельца выключен и разбор по расписанию не пришёл.
    try { const f = await reviewFallbackTick(); if (f) log.info(`health review ${f}`); } catch (e) { log.warn("health review fallback failed", e); }
    const s = await prisma.hlSettings.findUnique({ where: { id: "main" } }).catch(() => null);
    let token: string | null = null;
    if (s?.botTokenEnc) { try { token = decryptSecret(s.botTokenEnc); } catch { token = null; } }
    if (!token) { await sleep(30_000); continue; }
    const r = await tgGetUpdates(token, s?.tgOffset ?? 0, 20);
    if (!r.ok) {
      log.warn(`health bot getUpdates: ${r.error}`);
      await prisma.hlSettings.update({ where: { id: "main" }, data: { lastError: r.error.slice(0, 1000) } }).catch(() => {});
      await sleep(/401|404/.test(r.error) ? 60_000 : 10_000);
      continue;
    }
    for (const u of r.updates) {
      try { await handleHealthUpdate(token, u); } catch (e) { log.warn(`health bot update ${u.update_id} failed`, e); }
      await prisma.hlSettings.update({ where: { id: "main" }, data: { tgOffset: u.update_id + 1, lastError: null } }).catch(() => {});
    }
  }
  polling = false;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
