import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { uploaderUser } from "@/lib/uploader/access";
import { newState } from "@/lib/analytics/google";
import { adsenseStartUrl, googleClient } from "@/lib/projects/revenue";

export const dynamic = "force-dynamic";

/** GET /api/revenue/oauth/start?team=<id> → страница согласия Google (adsense.readonly). state и команда живут в cookie 10 минут. Только главный админ. */
export async function GET(req: Request) {
  const base = process.env.APP_URL || "https://zewex.tools";
  const back = (error: string) => NextResponse.redirect(new URL(`/pinterest/uploader/settings?${new URLSearchParams({ error })}`, base));
  const me = await uploaderUser();
  if (!me?.superAdmin) return new Response("Нет доступа", { status: 401 });
  const teamId = new URL(req.url).searchParams.get("team") ?? "";
  if (!(await prisma.team.findUnique({ where: { id: teamId }, select: { id: true } }))) return back("Команда не найдена");
  if (!(await googleClient())) return back("Сначала сохраните Client ID и Client secret Google в карточке «Доходы: Google AdSense»");
  const state = newState();
  const jar = await cookies();
  jar.set("zx_rev_state", `${state}.${teamId}`, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/api/revenue/oauth", maxAge: 600 });
  return NextResponse.redirect(await adsenseStartUrl(state));
}
