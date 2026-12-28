/**
 * Fashion генератор, состав статьи «q3» (27.12.2026): вёрстка статьи из списка блоков. Статья состава «q3» — не «20 секций
 * с порадой и вставкой», а список блоков одной из четырёх структур (главы, список, пары, разбор): абзацы, заголовки, фото,
 * пары и сетки фото, «Коротко», таблица, списки, заметки, факты с источником, вопросы и ответы.
 * `q3WpBody` — содержимое записи WordPress (инлайн-стили, каждый блок одной строкой, как в html.ts: articleWpBody),
 * `q3Preview` — предпросмотр на портале (обложка + H1 + то же содержимое). Внутренние ссылки стоят в тексте разметкой
 * [[номер|анкор]]: ссылкой она становится, только когда статья-цель уже опубликована (`linkOf` вернул адрес), иначе это обычный текст.
 * Модуль без зависимостей от движка: его могут подключать и выгрузка, и очередь статей.
 */
/* eslint-disable @typescript-eslint/no-explicit-any */

export type Q3PhotoBlock = { k: number; url: string; credit?: string; caption?: string; alt?: string; name?: string; file?: string };
export type Q3Meta = { seoTitle?: string; seoDesc?: string; ogTitle?: string; ogDesc?: string; xTitle?: string; xDesc?: string; fallback?: string[] };
/** Готовая статья состава «q3» (файл a3-…): только поля, которые нужны вёрстке и выгрузке. */
export type Q3Art = { h1: string; key: string; vertical?: string; tpl?: string; nPhotos?: number; blocks: any[]; meta?: Q3Meta; links?: any[]; linkCands?: Array<{ n: number; url: string; topic: string }> };
export type Q3Render = {
  /** адрес фото на сайте (после загрузки в медиатеку); нет — адрес сайта-донора */
  urlOf?: (k: number) => string | undefined;
  /** адрес опубликованной статьи-цели по номеру из разметки; нет — анкор остаётся обычным текстом */
  linkOf?: (n: number) => string | undefined;
  /** ссылка на источник фото */
  creditUrlOf?: (k: number) => string | undefined;
  /** тема сайта сама строит оглавление по H2 и нумерует их: служебные блоки (таблица, ошибки, итог, вопросы) идут под H3 */
  themeToc?: boolean;
  /** предпросмотр на портале: анкоры будущих ссылок подчёркнуты пунктиром */
  preview?: boolean;
};

const LINK = /\[\[\s*(\d+)\s*\|\s*([^\]|]{2,80}?)\s*\]\]/g;
const e = (s: unknown) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#x27;");
const safeUrl = (u: unknown) => (/^https?:\/\//i.test(String(u ?? "")) ? e(u) : "");
const dash = (s: unknown) => String(s ?? "").replace(/—/g, "–");
const arr = (x: any): any[] => (Array.isArray(x) ? x : []);

/** Текст без разметки ссылок: [[3|коротких нігтях]] → коротких нігтях. */
export const q3Plain = (t: unknown): string => dash(t).replace(/\[\[\s*\d+\s*\|\s*([^\]|]*?)\s*\]\]/g, "$1").replace(/\[\[|\]\]/g, "");

/** Текст блока в HTML: разметка ссылок → <a>, если цель опубликована; всё остальное экранируется. */
function inline(t: unknown, o: Q3Render): string {
  const s = dash(t);
  let out = "";
  let last = 0;
  for (const m of s.matchAll(LINK)) {
    const at = m.index ?? 0;
    out += e(s.slice(last, at));
    last = at + m[0].length;
    const anchor = String(m[2]).trim();
    const url = safeUrl(o.linkOf?.(Number(m[1])));
    out += url ? `<a href="${url}">${e(anchor)}</a>` : o.preview ? `<span style="border-bottom:1px dashed #b08a5b" title="Здесь будет ссылка на соседнюю статью сайта, когда она выйдет">${e(anchor)}</span>` : e(anchor);
  }
  out += e(s.slice(last));
  return out.replace(/\[\[|\]\]/g, "");
}

/** Все фото статьи в порядке появления (одиночные, пары, сетки). */
export function q3PhotoList(A: Q3Art): Q3PhotoBlock[] {
  return arr(A?.blocks).flatMap((b) => (b?.t === "photo" ? [b as Q3PhotoBlock] : b?.t === "pair" || b?.t === "grid" ? (arr(b.items) as Q3PhotoBlock[]) : [])).filter((p) => p && Number.isFinite(Number(p.k)));
}

/**
 * Три фото обложки-коллажа: первое, среднее и последнее из фото статьи. `good` — номера фото, которым хватает размера для
 * плитки коллажа 400×675 без растягивания: если таких три и больше, берутся только они.
 */
export function q3CoverKs(A: Q3Art, good?: Set<number>): number[] {
  const all = [...new Set(q3PhotoList(A).map((p) => Number(p.k)))];
  const ok = good ? all.filter((k) => good.has(k)) : all;
  const list = ok.length >= 3 ? ok : all;
  if (!list.length) return [];
  return [...new Set([list[0], list[Math.floor(list.length / 2)], list[list.length - 1]])];
}

/** Служебный заголовок: за ним идёт таблица, список (ошибки, шаги), вопросы или итоговый абзац, а не раздел с фото. */
function isService(blocks: any[], i: number): boolean {
  const next = blocks[i + 1];
  if (!next) return false;
  return next.t === "table" || next.t === "list" || next.t === "faq" || (next.t === "p" && next.role === "closing");
}

/** Первая буква предложения — строчная (после «Коротко:»), кроме сокращений и слов вида «V-подібний». */
const lowerFirst = (s: string): string => (/^[А-ЯІЇЄҐA-Z][а-яіїєґa-z’']/.test(s) ? s.charAt(0).toLowerCase() + s.slice(1) : s);

const BOX = (bg: string, line: string) => `margin:20px 0;padding:16px 20px 16px 22px;border-left:5px solid ${line};border-radius:12px;background:${bg}`;
const LABEL = (ink: string) => `margin:0 0 9px;font-size:12px;font-weight:700;letter-spacing:.09em;text-transform:uppercase;color:${ink}`;
const CELL = "border:1px solid #e0d9ce;padding:8px 10px;text-align:left;vertical-align:top";

/**
 * Содержимое записи для WordPress: без H1 (это заголовок записи) и без обложки (она уходит миниатюрой записи). Оформление —
 * инлайн-стилями, каждый блок одной строкой, чтобы wpautop не вставлял лишние абзацы. При оглавлении темы (themeToc) своё
 * оглавление не ставится, а служебные заголовки идут под H3, чтобы тема не нумеровала их наравне с разделами статьи.
 */
export function q3WpBody(A: Q3Art, o: Q3Render = {}): string {
  const blocks = arr(A?.blocks).filter((b) => b && typeof b === "object");
  const out: string[] = [];
  let firstPhoto = true;
  const source = (p: Q3PhotoBlock) => {
    const name = e(p.credit ?? "");
    const link = safeUrl(o.creditUrlOf?.(Number(p.k)));
    return name ? `Джерело: ${link ? `<a href="${link}" rel="nofollow noopener" target="_blank">${name}</a>` : name}` : "";
  };
  const imgAttrs = (p: Q3PhotoBlock) => {
    const lazy = firstPhoto ? "" : ' loading="lazy"';
    firstPhoto = false;
    const name = e(dash(p.name ?? ""));
    return `src="${safeUrl(o.urlOf?.(Number(p.k)) ?? p.url)}" alt="${e(dash(p.alt || p.caption || p.name || A.h1))}"${name ? ` title="${name}"` : ""}${lazy}`;
  };
  const figure = (p: Q3PhotoBlock) => {
    const cap = e(dash(p.caption ?? "")).replace(/[. ]+$/, "");
    const src = source(p);
    return `<figure class="zx-photo" style="margin:0 0 18px"><img ${imgAttrs(p)} style="width:100%;height:auto;border-radius:14px" /><figcaption style="margin-top:8px;font-size:14px;color:#6f6a63">${[cap ? `${cap}.` : "", src].filter(Boolean).join(" ")}</figcaption></figure>`;
  };
  const cell = (p: Q3PhotoBlock) => {
    const src = source(p);
    return `<figure style="margin:0"><img ${imgAttrs(p)} style="width:100%;height:auto;aspect-ratio:3/4;object-fit:cover;border-radius:12px" /><figcaption style="margin-top:6px;font-size:13px;line-height:1.35;color:#6f6a63">${e(dash(p.name ?? ""))}${src ? `<br /><span style="opacity:.85">${src}</span>` : ""}</figcaption></figure>`;
  };
  const gallery = (items: Q3PhotoBlock[]) => {
    const n = items.length;
    // Две колонки у пары и у четырёх фото, иначе три; на узком экране сетка сама переходит в две колонки (плитка не уже 150 px).
    const cols = n === 2 ? "repeat(2,1fr)" : `repeat(auto-fit,minmax(max(150px,${n === 4 ? 40 : 30}%),1fr))`;
    return `<div class="zx-grid" style="display:grid;grid-template-columns:${cols};gap:10px;margin:0 0 18px">${items.map(cell).join("")}</div>`;
  };
  // Своё оглавление — только там, где тема его не строит: разделы статьи и служебные блоки, по якорям.
  const heads = blocks.map((b, i) => ({ b, i })).filter((x) => x.b.t === "h2" && String(x.b.text ?? "").trim());
  const anchor = new Map<number, string>(heads.map((x, n) => [x.i, `s${n + 1}`]));
  let tocDone = !!o.themeToc || heads.length < 3;
  const toc = () => {
    if (tocDone) return;
    tocDone = true;
    out.push(`<details class="zx-toc" style="border:1px solid #e7e1d8;border-radius:12px;padding:12px 18px;margin:22px 0"><summary style="font-weight:600;cursor:pointer">Зміст</summary><ol style="margin:12px 0 4px">${heads.map((x) => `<li><a href="#${anchor.get(x.i)}">${e(q3Plain(x.b.text))}</a></li>`).join("")}</ol></details>`);
  };
  blocks.forEach((b, i) => {
    const t = String(b.t ?? "");
    if (t === "p") {
      const text = String(b.text ?? "").trim();
      if (!text) return;
      if (b.role === "intro") out.push(`<p class="zx-lead" style="font-size:1.1em;line-height:1.6">${inline(text, o)}</p>`);
      else if (b.role === "outro") out.push(`<p class="zx-outro" style="margin-top:32px;padding-top:20px;border-top:1px solid #e7e1d8">${inline(text, o)}</p>`);
      else out.push(`<p>${inline(text, o)}</p>`);
    } else if (t === "h2") {
      const text = String(b.text ?? "").trim();
      if (!text) return;
      toc();
      if (o.themeToc) out.push(isService(blocks, i) ? `<h3 class="zx-svc-h">${inline(text, o)}</h3>` : `<h2>${inline(text, o)}</h2>`);
      else out.push(`<h2 id="${anchor.get(i)}">${inline(text, o)}</h2>`);
    } else if (t === "h3") {
      const text = String(b.text ?? "").trim();
      if (text) out.push(`<h3>${inline(text, o)}</h3>`);
    } else if (t === "photo") {
      out.push(figure(b as Q3PhotoBlock));
    } else if (t === "pair" || t === "grid") {
      const items = arr(b.items) as Q3PhotoBlock[];
      if (items.length === 1) out.push(figure(items[0]));
      else if (items.length) out.push(gallery(items));
    } else if (t === "summary") {
      const items = arr(b.items).map((x) => String(x ?? "").trim()).filter(Boolean);
      if (!items.length) return;
      // Блок «главное» не одинаков от статьи к статье (lead.ts): список в рамке (вид по умолчанию), одно предложение в рамке
      // («line») или обычный абзац с выделенным словом («plain»); подпись у статьи своя, пустая подпись — рамка без подписи.
      const label = b.label === undefined || b.label === null ? "Коротко" : dash(b.label).trim();
      const form = String(b.form ?? "list");
      if (form === "plain") out.push(`<p class="zx-key"><strong>${e(label || "Варто знати")}:</strong> ${inline(lowerFirst(items[0]), o)}</p>`);
      else out.push(`<div class="zx-sum" style="${BOX("#faf4ea", "#b08a5b")}">${label ? `<p style="${LABEL("#8a6535")}">${e(label)}</p>` : ""}${form === "line" ? `<p style="margin:0">${inline(items[0], o)}</p>` : `<ul style="margin:0;padding-left:20px">${items.map((x) => `<li style="margin:6px 0">${inline(x, o)}</li>`).join("")}</ul>`}</div>`);
    } else if (t === "list") {
      const items = arr(b.items).map((x) => String(x ?? "").trim()).filter(Boolean);
      const tag = b.ordered ? "ol" : "ul";
      if (items.length) out.push(`<${tag}>${items.map((x) => `<li>${inline(x, o)}</li>`).join("")}</${tag}>`);
    } else if (t === "table") {
      const head = arr(b.head).map((x) => String(x ?? ""));
      const rows = arr(b.rows).map((r) => arr(r).map((x) => String(x ?? ""))).filter((r) => r.length);
      if (rows.length) out.push(`<div class="zx-table" style="overflow-x:auto;margin:0 0 18px"><table style="width:100%;border-collapse:collapse;font-size:15px">${head.length ? `<thead><tr>${head.map((x) => `<th style="${CELL};background:#faf4ea">${inline(x, o)}</th>`).join("")}</tr></thead>` : ""}<tbody>${rows.map((r) => `<tr>${r.map((x) => `<td style="${CELL}">${inline(x, o)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`);
    } else if (t === "note") {
      const text = String(b.text ?? "").trim();
      if (text) out.push(`<div class="zx-note" style="${BOX("#eef4fb", "#5f8fc7")}"><p style="margin:0">${inline(text, o)}</p></div>`);
    } else if (t === "fact") {
      const text = String(b.text ?? "").trim();
      if (!text) return;
      const who = e(dash(b.who ?? "")) || "джерело";
      const url = safeUrl(b.url);
      // Факт в тексте (29.12.2026, слово владельца): обычный абзац, ссылка на словах по смыслу (b.anchor), иначе на названии
      // издания, иначе названием издания в скобках. Плашка остаётся у фактов с b.box (каждый четвёртый) и у старых статей.
      if (b.box === false) {
        const a = (x: string) => `<a href="${url}" rel="nofollow noopener" target="_blank">${x}</a>`;
        let h = inline(text, o);
        if (url) {
          const anc = e(dash(b.anchor ?? "")).trim();
          if (anc && anc.split(/\s+/).length <= 6 && h.includes(anc) && !h.includes("<a ")) h = h.replace(anc, a(anc));
          else if (b.who && h.includes(who) && !h.includes("<a ")) h = h.replace(who, a(who));
          else h = `${h.replace(/[.\s]+$/, "")} (${a(who)}).`;
        }
        out.push(`<p>${h}</p>`);
        return;
      }
      out.push(`<div class="zx-fact" style="${BOX("#f1f1f1", "#4a4a4a")}"><p style="margin:0">${inline(text, o)}</p><p style="margin:10px 0 0;font-size:13px;color:#6f6a63">Джерело: ${url ? `<a href="${url}" rel="nofollow noopener" target="_blank">${who}</a>` : who}</p></div>`);
    } else if (t === "faq") {
      for (const x of arr(b.items)) {
        const q = String(x?.q ?? "").trim();
        const a = String(x?.a ?? "").trim();
        if (!q || !a) continue;
        out.push(o.themeToc ? `<p><strong>${inline(q, o)}</strong></p><p>${inline(a, o)}</p>` : `<h3>${inline(q, o)}</h3><p>${inline(a, o)}</p>`);
      }
    }
  });
  return out.join("\n");
}

/** Предпросмотр статьи на портале: обложка-коллаж из трёх фото, H1 и содержимое записи. Стили страницы — ARTICLE_CSS (html.ts). */
export function q3Preview(A: Q3Art, o: Q3Render & { cover?: number[] } = {}): string {
  const photos = new Map(q3PhotoList(A).map((p) => [Number(p.k), p]));
  const ks = o.cover?.length ? o.cover : q3CoverKs(A);
  const cover = ks.map((k) => safeUrl(photos.get(k)?.url)).filter(Boolean);
  const out: string[] = [];
  if (cover.length) out.push(`<div class="cover">${cover.map((u) => `<div style="background-image:url('${u}')"></div>`).join("")}</div>`);
  out.push(`<h1>${e(dash(A.h1))}</h1>`);
  out.push(q3WpBody(A, { ...o, preview: true }));
  return out.join("\n");
}

/** Сводка для карточки статьи на портале: метатеги и состав (вместо SEO-отчёта старого состава). */
export function q3Report(A: Q3Art): Record<string, unknown> {
  const blocks = arr(A?.blocks);
  const text = blocks.flatMap((b) => (b.t === "p" || b.t === "note" || b.t === "fact" ? [b.text] : b.t === "summary" || b.t === "list" ? arr(b.items) : b.t === "faq" ? arr(b.items).flatMap((x) => [x?.q, x?.a]) : b.t === "table" ? arr(b.rows).flat() : [])).map(q3Plain).join(" ");
  const count = (t: string) => blocks.filter((b) => b.t === t).length;
  const key = String(A.key ?? "").toLowerCase();
  const photos = q3PhotoList(A);
  return {
    q3: true, main: A.key, tpl: A.tpl ?? "", h1: A.h1, photos: photos.length, words: text.split(/\s+/).filter(Boolean).length,
    sections: count("h2"), tables: count("table"), notes: count("note"), facts: count("fact"), faq: blocks.filter((b) => b.t === "faq").reduce((n, b) => n + arr(b.items).length, 0),
    summary: count("summary") > 0, links: arr(A.links).filter((x) => x?.ok).length,
    inH1: !!key && String(A.h1 ?? "").toLowerCase().includes(key),
    seoTitle: A.meta?.seoTitle ?? "", seoDesc: A.meta?.seoDesc ?? "", ogTitle: A.meta?.ogTitle ?? "", ogDesc: A.meta?.ogDesc ?? "", metaFallback: arr(A.meta?.fallback),
    noAlt: photos.filter((p) => !String(p.alt ?? "").trim()).length,
  };
}
