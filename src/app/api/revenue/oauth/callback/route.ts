import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { encryptSecret } from "@/lib/crypto";
import { uploaderUser } from "@/lib/uploader/access";
import { adsenseExchange } from "@/lib/projects/revenue";

export const dynamic = "force-dynamic";

/** GET /api/revenue/oauth/callback?code&state → сохранить refresh token как аккаунт AdSense команды и вернуться в настройки заливки. */
export async function GET(req: Request) {
  const base = process.env.APP_URL || "https://zewex.tools";
  const jar = await cookies();
  const crm = jar.get("zx_rev_back")?.value === "crm";
  jar.delete("zx_rev_back");
  const back = (q: Record<string, string>) => NextResponse.redirect(new URL(`${crm ? "/pinterest/analytics/connect" : "/pinterest/uploader/settings"}?${new URLSearchParams(q)}`, base));
  const me = await uploaderUser();
  if (!me) return NextResponse.redirect(new URL("/login", base));
  if (!me.superAdmin) return back({ error: "Аккаунты рекламных сетей подключает только главный администратор" });
  const url = new URL(req.url);
  const saved = jar.get("zx_rev_state")?.value ?? "";
  jar.delete("zx_rev_state");
  const cut = saved.indexOf(".");
  const expected = cut > 0 ? saved.slice(0, cut) : "", teamId = cut > 0 ? saved.slice(cut + 1) : "";
  if (url.searchParams.get("error")) return back({ error: `Google: ${url.searchParams.get("error")}` });
  const code = url.searchParams.get("code");
  if (!code || !expected || url.searchParams.get("state") !== expected) return back({ error: "Подключение не подтверждено (истекло время или открыто в другом браузере). Попробуйте ещё раз." });
  try {
    const team = await prisma.team.findUnique({ where: { id: teamId }, select: { name: true } });
    if (!team) return back({ error: "Команда не найдена" });
    const t = await adsenseExchange(code);
    if (!t.accounts) return back({ error: `У Google-аккаунта ${t.email || "(без почты)"} нет аккаунта AdSense — войдите тем аккаунтом, на котором открыт AdSense.` });
    const label = (t.email || "AdSense").slice(0, 120);
    // Тот же Google-аккаунт у той же команды — обновляем доступ, а не создаём второй аккаунт.
    const same = await prisma.prjRevAccount.findFirst({ where: { teamId, source: "adsense", label }, select: { id: true } });
    const data = { secretEnc: encryptSecret(t.refreshToken), hint: "Google OAuth", label, updatedById: me.id, lastSyncAt: null, lastTryAt: null, lastError: null };
    if (same) await prisma.prjRevAccount.update({ where: { id: same.id }, data });
    else await prisma.prjRevAccount.create({ data: { teamId, source: "adsense", ...data } });
    return back({ ok: `AdSense ${label} подключён к команде «${team.name}». Первый сбор начнётся в течение 10 минут.` });
  } catch (e) {
    return back({ error: e instanceof Error ? e.message : String(e) });
  }
}
