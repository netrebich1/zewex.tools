"use server";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { encryptSecret, randomToken } from "@/lib/crypto";
import { requireHealth } from "@/lib/health/access";
import { isTz } from "@/lib/health/day";
import { tgGetMe } from "@/lib/tasks/telegram";
import type { TkState } from "@/actions/tasks";

const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const fail = (e: unknown): TkState => ({ error: e instanceof Error ? e.message : String(e) });
const done = (ok: string): TkState => { revalidatePath("/health", "layout"); return { ok, at: Date.now() }; };
const numOrNull = (v: string, min: number, max: number, what: string): number | null => {
  if (!v) return null;
  const x = Number(v.replace(",", "."));
  if (!Number.isFinite(x) || x < min || x > max) throw new Error(`${what}: число от ${min} до ${max}`);
  return x;
};

/** Токен личного бота. Пустое поле — отключить бота и отвязать чат. */
export async function saveHealthBot(_p: TkState, f: FormData): Promise<TkState> {
  await requireHealth();
  try {
    const token = str(f, "token");
    if (!token) {
      await prisma.hlSettings.update({ where: { id: "main" }, data: { botTokenEnc: null, botUsername: null, tgOffset: 0, chatId: null, tgName: null, code: null } });
      return done("Бот отключён");
    }
    const me = await tgGetMe(token);
    if (!me.ok) throw new Error(`Telegram не принял токен: ${me.error}`);
    await prisma.hlSettings.update({ where: { id: "main" }, data: { botTokenEnc: encryptSecret(token), botUsername: me.username, tgOffset: 0, lastError: null } });
    return done(`Бот @${me.username} подключён`);
  } catch (e) { return fail(e); }
}

export async function issueHealthCode(_p: TkState, _f: FormData): Promise<TkState> {
  await requireHealth();
  try {
    const code = randomToken(6).replace(/[^a-zA-Z0-9]/g, "").slice(0, 8).toUpperCase() || "HL" + Date.now().toString(36).toUpperCase();
    await prisma.hlSettings.update({ where: { id: "main" }, data: { code } });
    return done(`Код: ${code}`);
  } catch (e) { return fail(e); }
}

export async function unlinkHealthChat(_p: TkState, _f: FormData): Promise<TkState> {
  await requireHealth();
  try {
    await prisma.hlSettings.update({ where: { id: "main" }, data: { chatId: null, tgName: null, code: null } });
    return done("Чат отвязан");
  } catch (e) { return fail(e); }
}

export async function saveHealthGoals(_p: TkState, f: FormData): Promise<TkState> {
  await requireHealth();
  try {
    const tz = str(f, "tz") || "Europe/Kyiv";
    if (!isTz(tz)) throw new Error("Не знаю такой часовой пояс. Пример: Europe/Kyiv или Europe/Malta");
    const kcal = numOrNull(str(f, "kcalGoal"), 800, 6000, "Калории");
    const protein = numOrNull(str(f, "proteinGoal"), 20, 400, "Белок");
    const fat = numOrNull(str(f, "fatGoal"), 10, 300, "Жиры");
    const carbs = numOrNull(str(f, "carbsGoal"), 20, 800, "Углеводы");
    await prisma.hlSettings.update({
      where: { id: "main" },
      data: { tz, kcalGoal: kcal == null ? null : Math.round(kcal), proteinGoal: protein == null ? null : Math.round(protein), fatGoal: fat == null ? null : Math.round(fat), carbsGoal: carbs == null ? null : Math.round(carbs), weightGoal: numOrNull(str(f, "weightGoal"), 30, 300, "Цель по весу") },
    });
    return done("Сохранено");
  } catch (e) { return fail(e); }
}

/** Client ID и Client Secret своего приложения Whoop. Пустой Client ID — отключить Whoop (записи остаются). */
export async function saveWhoopApp(_p: TkState, f: FormData): Promise<TkState> {
  await requireHealth();
  try {
    const clientId = str(f, "clientId");
    const secret = str(f, "secret");
    if (!clientId) {
      await prisma.hlSettings.update({ where: { id: "main" }, data: { whoopClientId: null, whoopSecretEnc: null, whoopRefreshEnc: null, whoopAccessEnc: null, whoopExpiresAt: null, whoopState: null, whoopError: null } });
      return done("Whoop отключён");
    }
    const s = await prisma.hlSettings.findUniqueOrThrow({ where: { id: "main" } });
    if (!secret && !s.whoopSecretEnc) throw new Error("Вставьте Client Secret");
    await prisma.hlSettings.update({ where: { id: "main" }, data: { whoopClientId: clientId.slice(0, 120), ...(secret ? { whoopSecretEnc: encryptSecret(secret) } : {}) } });
    return done("Сохранено. Теперь нажмите «Войти в Whoop».");
  } catch (e) { return fail(e); }
}

/** Client ID и Client Secret приложения FatSecret (сверка калорийности). Пустой Client ID — отключить. */
export async function saveFatSecretApp(_p: TkState, f: FormData): Promise<TkState> {
  await requireHealth();
  try {
    const clientId = str(f, "clientId");
    const secret = str(f, "secret");
    if (!clientId) {
      await prisma.hlSettings.update({ where: { id: "main" }, data: { fsClientId: null, fsSecretEnc: null, fsAccessEnc: null, fsExpiresAt: null, fsError: null } });
      return done("Сверка с FatSecret отключена");
    }
    const s = await prisma.hlSettings.findUniqueOrThrow({ where: { id: "main" } });
    if (!secret && !s.fsSecretEnc) throw new Error("Вставьте Client Secret");
    await prisma.hlSettings.update({ where: { id: "main" }, data: { fsClientId: clientId.slice(0, 120), fsAccessEnc: null, fsExpiresAt: null, fsError: null, ...(secret ? { fsSecretEnc: encryptSecret(secret) } : {}) } });
    return done("Сохранено. Новые записи еды будут сверяться с базой FatSecret.");
  } catch (e) { return fail(e); }
}

/** Попросить воркер забрать данные Whoop при ближайшем проходе (до минуты). Сам веб токены не обновляет. */
export async function whoopSyncNow(_p: TkState, _f: FormData): Promise<TkState> {
  await requireHealth();
  try {
    await prisma.hlSettings.update({ where: { id: "main" }, data: { whoopSyncedAt: null } });
    return done("Запрошено: данные обновятся в течение минуты");
  } catch (e) { return fail(e); }
}

export async function deleteHealthEntry(_p: TkState, f: FormData): Promise<TkState> {
  await requireHealth();
  try {
    await prisma.hlEntry.deleteMany({ where: { id: str(f, "id") } });
    return done("Удалено");
  } catch (e) { return fail(e); }
}
