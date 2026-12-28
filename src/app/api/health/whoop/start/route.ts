import { randomBytes } from "crypto";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { healthUser } from "@/lib/health/access";
import { whoopAuthUrl } from "@/lib/health/whoop";

export const dynamic = "force-dynamic";

/** GET /api/health/whoop/start → страница входа Whoop. Только владелец раздела «Здоровье». */
export async function GET() {
  const base = process.env.APP_URL || "https://zewex.tools";
  const me = await healthUser();
  if (!me) return NextResponse.redirect(new URL("/login", base));
  const s = await prisma.hlSettings.findUnique({ where: { id: "main" } });
  if (!s?.whoopClientId || !s.whoopSecretEnc) return NextResponse.redirect(new URL(`/health/settings?${new URLSearchParams({ error: "Сначала сохраните Client ID и Client Secret приложения Whoop" })}`, base));
  const state = randomBytes(4).toString("hex"); // Whoop требует ровно 8 символов
  await prisma.hlSettings.update({ where: { id: "main" }, data: { whoopState: state } });
  return NextResponse.redirect(whoopAuthUrl(s.whoopClientId, state));
}
