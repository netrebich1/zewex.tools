import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { encryptSecret } from "@/lib/crypto";
import { analyticsUser } from "@/lib/analytics/access";
import { exchangeCode } from "@/lib/analytics/google";
import { refreshAccountProperties } from "@/lib/analytics/sync";
import { refreshAccountScSites } from "@/lib/gsc/sync";

export const dynamic = "force-dynamic";

/** GET /api/analytics/oauth/callback?code&state → сохранить refresh token, подтянуть список свойств, вернуться в настройки. */
export async function GET(req: Request) {
  const base = process.env.APP_URL || "https://zewex.tools";
  const jar = await cookies();
  const search = jar.get("zx_ga_back")?.value === "search";
  const back = (q: Record<string, string>) => NextResponse.redirect(new URL(`${search ? "/analytics/search/settings" : "/analytics/settings"}?${new URLSearchParams(q)}`, base));
  const me = await analyticsUser();
  if (!me) return NextResponse.redirect(new URL("/login", base));
  const url = new URL(req.url);
  const expected = jar.get("zx_ga_state")?.value;
  jar.delete("zx_ga_state");
  jar.delete("zx_ga_back");
  if (url.searchParams.get("error")) return back({ error: `Google: ${url.searchParams.get("error")}` });
  const code = url.searchParams.get("code");
  if (!code || !expected || url.searchParams.get("state") !== expected) return back({ error: "Подключение не подтверждено (истекло время или открыто в другом браузере). Попробуйте ещё раз." });
  try {
    const t = await exchangeCode(code);
    if (!t.email) return back({ error: "Google не сообщил почту аккаунта. Попробуйте ещё раз." });
    const existing = await prisma.gaAccount.findFirst({ where: { email: t.email, kind: "oauth", userId: me.id }, select: { id: true } });
    const data = { refreshTokenEnc: encryptSecret(t.refreshToken), accessTokenEnc: encryptSecret(t.accessToken), accessExpires: new Date(Date.now() + (t.expiresIn - 60) * 1000), status: "OK", lastError: null };
    const acc = existing ? await prisma.gaAccount.update({ where: { id: existing.id }, data }) : await prisma.gaAccount.create({ data: { userId: me.id, kind: "oauth", email: t.email, ...data } });
    // Сразу оба списка: ресурсы GA и ресурсы Search Console.
    const [r, sc] = await Promise.all([
      refreshAccountProperties(acc.id).catch((e) => ({ added: 0, total: -1, error: e instanceof Error ? e.message : String(e) })),
      refreshAccountScSites(acc.id).catch((e) => ({ added: 0, total: -1, error: e instanceof Error ? e.message : String(e) })),
    ]);
    const main = search ? sc : r;
    const label = search ? "сайтов Search Console" : "сайтов";
    if ("error" in main) return back({ ok: `Аккаунт ${t.email} подключён`, error: `Список ${label} не загрузился: ${main.error}` });
    return back({ ok: `Аккаунт ${t.email} подключён, ${label}: ${main.total}`, account: acc.id });
  } catch (e) {
    return back({ error: e instanceof Error ? e.message : String(e) });
  }
}
