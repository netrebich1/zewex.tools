/**
 * Fashion генератор, состав статьи «q3» (27.12.2026): что уходит на сайт. План выгрузки того же вида, что у старого состава
 * (publish.ts: UploadPlan), поэтому загрузка фото, обложка, запись и повтор после сбоя — общие.
 * Отличия: содержимое записи собирается из блоков (html.ts), имена файлов фото — из их названий (шаг «названия, подписи и
 * alt»), у файла в медиатеке заголовок — название фото, alt — свой; метатеги Yoast — из шага «метатеги».
 * Внутренние ссылки: разметка [[номер|анкор]] становится ссылкой, только когда статья-цель опубликована (`q3LinkUrls`);
 * когда цель выходит позже, запись обновляется вторым проходом перелинковки (publish.ts: relinkSite).
 */
import { createHash } from "node:crypto";
import type { FashionArticle } from "@prisma/client";
import { prisma } from "@/lib/db";
import { articleMarker } from "@/lib/articles/wp/posts";
import { safeFilename } from "@/lib/pins/wp/client";
import { slugify } from "@/lib/utils";
import type { Ph20 } from "../engine/core";
import { yoastMeta } from "../meta";
import type { UploadPlan } from "../publish";
import { q3ArtOf, type Q3Data } from "./data";
import { q3CoverKs, q3PhotoList, q3Plain, q3WpBody } from "./html";

const clip = (s: string, n: number) => (s.length <= n ? s : `${s.slice(0, n).replace(/\s+\S*$/, "")}…`);

type Row = Pick<FashionArticle, "id" | "vertical" | "title" | "ukKey" | "data" | "wpSlug">;
type Data = { q3?: Q3Data; photos?: Ph20[] };

/** План выгрузки статьи состава «q3». `linkUrl` — адреса опубликованных статей-целей по номеру из разметки ссылок. */
export function q3UploadPlan(a: Row, data: Data, site: { themeToc?: boolean; linkUrl?: Record<string, string> } = {}): UploadPlan {
  const A = q3ArtOf(a.id, data);
  if (!A) throw new Error("Статья не дописана: выгружать нечего.");
  const title = String(A.h1 || a.title).trim();
  const slug = a.wpSlug || slugify(title);
  const src = new Map((data.photos ?? []).map((p) => [Number(p.k), p]));
  const list = q3PhotoList(A);
  const seen = new Set<number>();
  const files = list.filter((p) => { const k = Number(p.k); if (seen.has(k)) return false; seen.add(k); return true; }).map((p) => {
    const k = Number(p.k);
    const from = String(p.url || src.get(k)?.url || "");
    if (!from) throw new Error(`У фото ${k} нет адреса.`);
    const credit = String(p.credit || src.get(k)?.creditName || src.get(k)?.sourceDomain || "");
    const name = q3Plain(p.name ?? "").trim();
    const alt = clip(q3Plain(p.alt || p.caption || p.name || title).trim(), 200);
    return { k, filename: safeFilename(p.file ? String(p.file) : `${slug.slice(0, 60)}-${k}-${String(src.get(k)?.sha ?? src.get(k)?.id ?? a.id).slice(0, 8)}.jpg`, "jpg"), from, alt, title: name ? clip(name, 200) : alt, caption: credit ? `Джерело: ${credit}` : "" };
  });
  if (!files.length) throw new Error("В статье нет фото: выгружать нечего.");
  const have = new Set(files.map((f) => f.k));
  const saved = (data.q3?.cover ?? []).map(Number).filter((k) => have.has(k));
  const coverKs = saved.length ? saved : q3CoverKs(A);
  const cover = { filename: safeFilename(`${slug.slice(0, 60)}-cover-${a.id.slice(0, 8)}.jpg`, "jpg"), from: coverKs.map((k) => files.find((f) => f.k === k)?.from ?? "").filter(Boolean), alt: clip(title, 200) };
  const intro = q3Plain(A.blocks.find((b) => b?.t === "p" && b.role === "intro")?.text ?? "").replace(/\s+/g, " ").trim();
  const excerpt = String(A.meta?.seoDesc || clip(intro, 155));
  const focus = String(A.key || a.ukKey);
  const m = A.meta;
  const meta = m?.seoTitle && m.seoDesc
    ? yoastMeta({ seoTitle: m.seoTitle, seoDesc: m.seoDesc, ogTitle: m.ogTitle || title, ogDesc: m.ogDesc || m.seoDesc, xTitle: m.xTitle || m.ogTitle || title, xDesc: m.xDesc || m.ogDesc || m.seoDesc, slug, slugTail: "", fallback: m.fallback ?? [] }, focus, excerpt)
    : yoastMeta(undefined, focus, excerpt);
  return {
    title, slug, excerpt, focus, files, cover, coverKs, meta,
    content: (urlOf) => `${articleMarker(a.id)}\n${q3WpBody(A, { urlOf, linkOf: (n) => site.linkUrl?.[String(n)], creditUrlOf: (k) => src.get(k)?.creditUrl, themeToc: !!site.themeToc })}`,
  };
}

/**
 * Адреса статей-целей для ссылок статьи: только цели, которые уже опубликованы на сайте и имеют постоянный адрес
 * (у отложенной записи WordPress отдаёт временный адрес вида ?p=123 — он в ссылки не идёт).
 */
export async function q3LinkUrls(data: { q3?: Q3Data }): Promise<Record<string, string>> {
  const map = data.q3?.linkMap ?? {};
  const ids = [...new Set(Object.values(map).map(String))];
  if (!ids.length) return {};
  const rows = await prisma.fashionArticle.findMany({ where: { id: { in: ids }, status: "done", pubState: "published", wpStatus: "publish", wpUrl: { not: null } }, select: { id: true, wpUrl: true } });
  const urlOf = new Map(rows.filter((r) => r.wpUrl && /^https?:\/\//i.test(r.wpUrl) && !/[?&]p=\d+/.test(r.wpUrl)).map((r) => [r.id, String(r.wpUrl)]));
  const out: Record<string, string> = {};
  for (const [n, id] of Object.entries(map)) { const u = urlOf.get(String(id)); if (u) out[n] = u; }
  return out;
}

/** Отпечаток содержимого записи: второй проход перелинковки обновляет запись, только когда содержимое изменилось. */
export const contentHash = (content: string): string => createHash("sha1").update(content).digest("hex");
