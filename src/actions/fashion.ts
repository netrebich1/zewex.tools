"use server";
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { fashionState } from "@/lib/fashion/bank";
import { BASE_PATH } from "@/lib/fashion/query";

export type FormState = { error?: string; ok?: string };

/** Кнопка «Пересчитать»: сам пересчёт делает воркер (fashionTick), проверка запроса — раз в минуту. */
export async function requestFashionRebuild(_p: FormState, _f: FormData): Promise<FormState> {
  await requireUser();
  try {
    await fashionState();
    await prisma.fashionState.update({ where: { id: "main" }, data: { requestedAt: new Date() } });
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
  revalidatePath(BASE_PATH);
  return { ok: "Пересчёт запрошен: банк обновится за 1–2 минуты, затем обновите страницу." };
}
