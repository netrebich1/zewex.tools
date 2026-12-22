import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { analyticsUser } from "@/lib/analytics/access";
import { newState, oauthConfig, oauthStartUrl } from "@/lib/analytics/google";

export const dynamic = "force-dynamic";

/** GET /api/analytics/oauth/start → страница согласия Google (analytics.readonly + webmasters.readonly). state живёт в cookie 10 минут. */
export async function GET(req: Request) {
  const me = await analyticsUser();
  if (!me) return new Response("Нет доступа", { status: 401 });
  // back=search — вернуться в настройки Search Console (вход тот же: и GA, и Search Console).
  const search = new URL(req.url).searchParams.get("back") === "search";
  if (!(await oauthConfig())) return NextResponse.redirect(new URL(`${search ? "/analytics/search/settings" : "/analytics/settings"}?error=oauth`, process.env.APP_URL || "https://zewex.tools"));
  const state = newState();
  const jar = await cookies();
  const opts = { httpOnly: true, sameSite: "lax" as const, secure: process.env.NODE_ENV === "production", path: "/api/analytics/oauth", maxAge: 600 };
  jar.set("zx_ga_state", state, opts);
  jar.set("zx_ga_back", search ? "search" : "ga", opts);
  return NextResponse.redirect(await oauthStartUrl(state));
}
