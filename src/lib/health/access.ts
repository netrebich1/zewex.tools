import { redirect } from "next/navigation";
import { getCurrentUser, isOwnerEmail, requireUser, type CurrentUser } from "@/lib/auth";
import { canUseTool } from "@/lib/permissions";
import { prisma } from "@/lib/db";

/**
 * «Здоровье» — личный дневник одного человека. Закрытый инструмент (как финансы), но строже:
 * выдать его через `ToolAccess` нельзя. Раздел открыт только владельцу портала, который открыл его первым
 * (`HlSettings.ownerId`); остальным, включая админов и других владельцев, — отказ.
 */
export const HEALTH = "health";

export async function hlSettings() {
  return prisma.hlSettings.upsert({ where: { id: "main" }, update: {}, create: { id: "main" } });
}

/** То же, что requireHealth, но без перехода: для обработчиков /api. null — не владелец раздела. */
export async function healthUser(): Promise<CurrentUser | null> {
  const me = await getCurrentUser();
  if (!me || !canUseTool(me, HEALTH) || !isOwnerEmail(me.email)) return null;
  const s = await hlSettings();
  return s.ownerId === me.id ? me : null;
}

export async function requireHealth(): Promise<CurrentUser> {
  const me = await requireUser();
  if (!canUseTool(me, HEALTH) || !isOwnerEmail(me.email)) redirect("/?denied=1");
  const s = await hlSettings();
  if (!s.ownerId) {
    await prisma.hlSettings.update({ where: { id: "main" }, data: { ownerId: me.id } });
    return me;
  }
  if (s.ownerId !== me.id) redirect("/?denied=1");
  return me;
}
