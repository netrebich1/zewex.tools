import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { healthUser } from "@/lib/health/access";
import { whoopExchange } from "@/lib/health/whoop";

export const dynamic = "force-dynamic";

/** GET /api/health/whoop/callback?code&state → сохранить доступ Whoop и вернуться в настройки. Данные заберёт воркер. */
export async function GET(req: Request) {
  const base = process.env.APP_URL || "https://zewex.tools";
  const back = (q: Record<string, string>) => NextResponse.redirect(new URL(`/health/settings?${new URLSearchParams(q)}`, base));
  const me = await healthUser();
  if (!me) return NextResponse.redirect(new URL("/login", base));
  const url = new URL(req.url);
  const s = await prisma.hlSettings.findUnique({ where: { id: "main" } });
  const expected = s?.whoopState;
  await prisma.hlSettings.update({ where: { id: "main" }, data: { whoopState: null } });
  if (url.searchParams.get("error")) return back({ error: `Whoop: ${url.searchParams.get("error_description") || url.searchParams.get("error")}` });
  const code = url.searchParams.get("code");
  if (!code || !expected || url.searchParams.get("state") !== expected) return back({ error: "Вход в Whoop не подтверждён (истекло время или открыто в другом браузере). Нажмите «Войти в Whoop» ещё раз." });
  try {
    await whoopExchange(code);
    return back({ ok: "Whoop подключён. История появится в дневнике в течение нескольких минут." });
  } catch (e) {
    return back({ error: e instanceof Error ? e.message : String(e) });
  }
}
