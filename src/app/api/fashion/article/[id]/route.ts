import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { articlePage } from "@/lib/fashion/html";

export const dynamic = "force-dynamic";

/** GET /api/fashion/article/:id → готовая статья отдельной страницей (предпросмотр на всю вкладку). */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const me = await getCurrentUser();
  if (!me) return NextResponse.json({ error: "Не авторизован" }, { status: 401 });
  const { id } = await ctx.params;
  const a = await prisma.fashionArticle.findUnique({ where: { id }, select: { teamId: true, title: true, html: true } });
  if (!a || (me.role !== "ADMIN" && !me.teamIds.includes(a.teamId))) return NextResponse.json({ error: "Статья не найдена" }, { status: 404 });
  if (!a.html) return NextResponse.json({ error: "Статья ещё не готова" }, { status: 409 });
  return new NextResponse(articlePage(a.title, a.html), { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Robots-Tag": "noindex" } });
}
