import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { articlePage, wpPreviewPage } from "@/lib/fashion/html";
import { uploadPreview } from "@/lib/fashion/publish";

export const dynamic = "force-dynamic";

const esc = (s: unknown) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const HEADERS = { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Robots-Tag": "noindex" };

/**
 * GET /api/fashion/article/:id → готовая статья отдельной страницей (предпросмотр на всю вкладку).
 * ?wp=1 → «предпросмотр выгрузки»: содержимое записи WordPress в том виде, в каком оно уйдёт на сайт (без наших стилей),
 * со сводкой: заголовок, адрес, рубрика, статус, список файлов. К сайту-получателю при этом нет ни одного запроса.
 * ?wp=json → то же данными (для проверки скриптом).
 */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const me = await getCurrentUser();
  if (!me) return NextResponse.json({ error: "Не авторизован" }, { status: 401 });
  const { id } = await ctx.params;
  const a = await prisma.fashionArticle.findUnique({ where: { id } });
  if (!a || (me.role !== "ADMIN" && !me.teamIds.includes(a.teamId))) return NextResponse.json({ error: "Статья не найдена" }, { status: 404 });
  if (!a.html) return NextResponse.json({ error: "Статья ещё не готова" }, { status: 409 });
  const wp = new URL(req.url).searchParams.get("wp");
  if (!wp) return new NextResponse(articlePage(a.title, a.html), { headers: HEADERS });
  try {
    const pv = await uploadPreview(a);
    if (wp === "json") return NextResponse.json({ site: pv.site, status: pv.status, category: pv.category, title: pv.plan.title, slug: pv.plan.slug, excerpt: pv.plan.excerpt, focus: pv.plan.focus, cover: pv.plan.cover, files: pv.plan.files, content: pv.content });
    const info = `<b>Предпросмотр выгрузки — на сайт ничего не отправлено.</b><br>Сайт: ${esc(pv.site)} · статус записи: черновик · рубрика: ${esc(pv.category)}<br>Адрес записи: /${esc(pv.plan.slug)} · ключ Yoast: ${esc(pv.plan.focus)}<br>Описание: ${esc(pv.plan.excerpt)}<br>Файлов в медиатеку: ${pv.plan.files.length} фото + обложка-коллаж ${esc(pv.plan.cover.filename)} (из ${pv.plan.cover.from.length} фото, 1200×675)<details><summary>Список файлов</summary><ol>${pv.plan.files.map((f) => `<li>${esc(f.filename)} — alt: ${esc(f.alt)}${f.caption ? ` — ${esc(f.caption)}` : ""}</li>`).join("")}</ol></details>Ниже — заголовок и содержимое записи так, как их покажет тема сайта (фото пока идут с сайта-донора; при выгрузке адреса заменятся на медиатеку сайта).`;
    return new NextResponse(wpPreviewPage(pv.plan.title, info, pv.content), { headers: HEADERS });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 409 });
  }
}
