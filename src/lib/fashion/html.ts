/**
 * Fashion генератор: вёрстка готовой статьи (перенос тестового art11.py). Обложка-коллаж из трёх фото, H1, вступление,
 * оглавление, секции (фото, подпись и «Джерело», абзац, блок порады и блок вставки с названиями ниши), блок порад, заключение.
 * Фото стоят по адресу на сайте (не внутри файла). `articleBody` — то, что копируется кнопкой «Скопировать HTML»;
 * `articlePage` — отдельная страница предпросмотра со стилями.
 */
import type { Art, Ph20, Plan20 } from "./engine/core";
import { NCFG, countForm } from "./engine/cfg";

/** Названия блоков по нишам: порада, проверка, «чего» в оглавлении, чей прайс в источнике цен. */
const NI: Record<string, [string, string, string, string]> = {
  nails: ["Порада майстрині", "Перевірте в салоні", "дизайнів", "прайс салону"],
  hairstyles: ["Порада стилістки", "Перевірте перед виходом", "зачісок", "прайс салону"],
  haircuts: ["Порада перукарки", "Перевірте в кріслі", "стрижок", "прайс салону"],
  "hair-color": ["Порада колористки", "Перевірте в салоні", "варіантів", "прайс салону"],
  outfits: ["Порада стилістки", "Перевірте в примірочній", "образів", "каталог магазину"],
};
/** Слово после числа секций в оглавлении: «21 дизайн», «22 дизайни», «25 дизайнів». */
const tocWord = (niche: string, n: number): string => { const f = NCFG[niche]?.unit_forms; return niche === "haircuts" ? countForm(n, ["стрижка", "стрижки", "стрижок"]) : f ? countForm(n, f) : (NI[niche] ?? NI.nails)[2]; };
/** Внутренняя ссылка: предложение в конце абзаца секции `i` (с нуля), анкор — фраза внутри предложения. */
export type InLink = { i: number; before: string; anchor: string; after: string; url: string; toId: string };

const e = (s: unknown) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#x27;");
const safeUrl = (u: unknown) => (/^https?:\/\//i.test(String(u ?? "")) ? e(u) : "");

type Fact = { who?: string; when?: string; source_url?: string; source_name?: string };
type Ins = { type: string; text?: string; lead?: string; items?: string[]; fact?: Fact };
type Sec = { k: number; h2?: string; caption?: string; alt?: string; p?: string; tip?: string; ins?: Ins; steps?: string[] };

export function articleBody(p: { niche: string; art: Art; photos: Ph20[]; plan: Plan20 }): string {
  const ni = NI[p.niche] ?? NI.nails;
  const ICON: Record<string, [string, string]> = {
    say_to_master: ["Що сказати майстрові", "say"], upkeep: ["Як носитиметься", "up"], expert: ["Порада експерта", "exp"], tip: [ni[0], "tip"],
    not_for: ["Кому не підійде", "nf"], substitute: ["Чим замінити", "sub"], myth_reality: ["Міф і правда", "myth"], checklist: [ni[1], "chk"],
    celeb: ["Хто носив", "celeb"], runway: ["Звідки тренд", "run"], care: ["Догляд", "care"], price: ["Скільки коштує", "price"],
  };
  const block = (kind: string, body: string, src = "") => {
    const [t, c] = ICON[kind] ?? [kind, "tip"];
    return `<aside class="b b-${c}"><div class="bl">${e(t)}</div>${body}${src}</aside>`;
  };
  const ph = new Map(p.photos.map((x) => [Number(x.k), x]));
  const w1 = p.art.w1 ?? {};
  const w2 = p.art.w2 ?? {};
  const secs = (w1.sections ?? []) as Sec[];
  const h1 = w2.h1 || p.plan.h1_plain || p.plan.h1_angle || "";
  const out: string[] = [];
  if (secs.length) {
    const cover = [secs[0], secs[Math.floor(secs.length / 2)], secs[secs.length - 1]].map((s) => safeUrl(ph.get(Number(s.k))?.url));
    out.push(`<div class="cover">${cover.map((u) => `<div style="background-image:url('${u}')"></div>`).join("")}</div>`);
  }
  out.push(`<h1>${e(h1)}</h1>`);
  out.push(`<p class="lead">${e(w1.intro)}</p>`);
  if (w2.kinds?.items?.length) out.push(`<section><h2>${e(w2.kinds.h2)}</h2><ul>${(w2.kinds.items as Array<{ name: string; text: string }>).map((x) => `<li><strong>${e(x.name)}</strong> – ${e(x.text)}</li>`).join("")}</ul></section>`);
  out.push(`<details class="toc"><summary>Зміст: ${secs.length} ${tocWord(p.niche, secs.length)}</summary><ol>${secs.map((s, i) => `<li><a href="#s${i + 1}">${e(s.h2)}</a></li>`).join("")}</ol></details>`);
  secs.forEach((s, i) => {
    const photo = ph.get(Number(s.k));
    const cap = e(s.caption).replace(/[. ]+$/, "");
    const name = e(photo?.creditName || photo?.sourceDomain || "");
    const link = safeUrl(photo?.creditUrl);
    const src = name ? ` <span class="src">Джерело: ${link ? `<a href="${link}" rel="nofollow noopener" target="_blank">${name}</a>` : name}</span>` : "";
    out.push(`<section id="s${i + 1}"><h2><span class="n">${i + 1}</span>${e(s.h2)}</h2>`);
    out.push(`<figure><img loading="lazy" src="${safeUrl(photo?.url)}" alt="${e(s.alt || s.caption)}"><figcaption>${cap}.${src}</figcaption></figure>`);
    out.push(`<p>${e(s.p)}</p>`);
    if (Array.isArray(s.steps) && s.steps.length) out.push(`<ol class="steps">${(s.steps as string[]).map((t) => `<li>${e(t)}</li>`).join("")}</ol>`);
    if (s.tip) out.push(block("tip", `<p>${e(s.tip)}</p>`));
    const x = s.ins;
    if (x) {
      let from = "";
      const f = x.fact;
      if (f) {
        if (x.type === "price") from = `<div class="bs">Джерело цін: ${ni[3]} ${e(f.who)}, ${e(f.when)}</div>`;
        else from = `<div class="bs">Джерело: ${safeUrl(f.source_url) ? `<a href="${safeUrl(f.source_url)}" rel="nofollow noopener" target="_blank">${e(f.source_name)}</a>` : e(f.source_name)}</div>`;
      }
      const body = x.type === "checklist" ? `<p>${e(x.lead)}</p><ul class="cl">${(x.items ?? []).map((it) => `<li>${e(it)}</li>`).join("")}</ul>` : `<p>${e(x.text)}</p>`;
      out.push(block(x.type, body, from));
    }
    out.push("</section>");
  });
  if (w2.tips_p || w2.tips_list?.length) {
    out.push(`<section><h2>${e(w2.tips_h2 || p.plan.tips_h2 || "Що варто запам’ятати")}</h2>`);
    if (w2.tips_p) out.push(`<p>${e(w2.tips_p)}</p>`);
    if (w2.tips_list?.length) out.push(`<ul class="sum">${(w2.tips_list as string[]).map((t) => `<li>${e(t)}</li>`).join("")}</ul>`);
    out.push("</section>");
  }
  if (Array.isArray(w2.faq) && w2.faq.length) out.push(`<section><h2>Питання й відповіді</h2>${(w2.faq as Array<{ q: string; a: string }>).map((x) => `<h3>${e(x.q)}</h3><p>${e(x.a)}</p>`).join("")}</section>`);
  if (w2.outro) out.push(`<p class="outro">${e(w2.outro)}</p>`);
  return out.join("\n");
}

/* ---------- Содержимое записи WordPress ---------- */

/** Цвета блоков для записи на сайте: [фон, полоса слева, цвет подписи] — те же, что в предпросмотре (ARTICLE_CSS). */
const WP_TONE: Record<string, [string, string, string]> = {
  tip: ["#faf4ea", "#b08a5b", "#8a6535"], nf: ["#fbeeee", "#c56a6a", "#a24545"], sub: ["#eef6ee", "#6aa372", "#3f7a48"], myth: ["#f2eefb", "#8a74c9", "#5f49a3"],
  chk: ["#eef4fb", "#5f8fc7", "#3b6aa3"], celeb: ["#fdf0f5", "#cf6f98", "#a8436f"], run: ["#f1f1f1", "#4a4a4a", "#2b2b2b"], care: ["#ecf7f7", "#4fa3a3", "#2e7c7c"],
  say: ["#eaf3ff", "#3f7fd1", "#2a5ea3"], up: ["#f3f6e9", "#8fa63f", "#5f7320"], exp: ["#fff1e6", "#d98a45", "#a35d1c"], price: ["#fff7dc", "#d1a52c", "#8f6c0a"],
};

/** Три фото обложки-коллажа: первая, средняя и последняя секции (как в предпросмотре). */
export function coverKs(art: Art): number[] {
  const secs = (art.w1?.sections ?? []) as Sec[];
  if (!secs.length) return [];
  return [secs[0], secs[Math.floor(secs.length / 2)], secs[secs.length - 1]].map((x) => Number(x.k));
}

/**
 * Содержимое записи для WordPress. Отличия от предпросмотра: нет H1 (это заголовок записи) и обложки (она уходит миниатюрой записи),
 * оформление блоков — инлайн-стилями (тема сайта их не знает; классы zx-* оставлены на будущее), без <style>, <aside>, <section> и
 * псевдоэлементов: только теги и свойства, которые WordPress сохраняет и в классическом, и в блочном редакторе
 * (p, h2, figure, img, figcaption, div, ul/ol/li, a, details/summary; style: margin, padding, border, background, color, font-*).
 * Каждый блок — одной строкой, чтобы wpautop не вставлял лишние абзацы. `urlOf` — адрес фото на сайте (после загрузки в медиатеку).
 */
export function articleWpBody(p: { niche: string; art: Art; photos: Ph20[]; plan: Plan20; urlOf?: (k: number) => string | undefined; themeToc?: boolean; links?: InLink[] }): string {
  const ni = NI[p.niche] ?? NI.nails;
  const ICON: Record<string, [string, string]> = {
    say_to_master: ["Що сказати майстрові", "say"], upkeep: ["Як носитиметься", "up"], expert: ["Порада експерта", "exp"], tip: [ni[0], "tip"],
    not_for: ["Кому не підійде", "nf"], substitute: ["Чим замінити", "sub"], myth_reality: ["Міф і правда", "myth"], checklist: [ni[1], "chk"],
    celeb: ["Хто носив", "celeb"], runway: ["Звідки тренд", "run"], care: ["Догляд", "care"], price: ["Скільки коштує", "price"],
  };
  const block = (kind: string, body: string, src = "") => {
    const [t, c] = ICON[kind] ?? [kind, "tip"];
    const [bg, line, ink] = WP_TONE[c] ?? WP_TONE.tip;
    return `<div class="zx-b zx-b-${c}" style="margin:20px 0;padding:16px 20px 16px 22px;border-left:5px solid ${line};border-radius:12px;background:${bg}"><p style="margin:0 0 9px;font-size:12px;font-weight:700;letter-spacing:.09em;text-transform:uppercase;color:${ink}">${e(t)}</p>${body}${src}</div>`;
  };
  const para = (t: unknown) => `<p style="margin:0">${e(t)}</p>`;
  const small = (html: string) => `<p style="margin:10px 0 0;font-size:13px;color:#6f6a63">${html}</p>`;
  const ph = new Map(p.photos.map((x) => [Number(x.k), x]));
  const w1 = p.art.w1 ?? {};
  const w2 = p.art.w2 ?? {};
  const secs = (w1.sections ?? []) as Sec[];
  const out: string[] = [];
  out.push(`<p class="zx-lead" style="font-size:1.1em;line-height:1.6">${e(w1.intro)}</p>`);
  // Блок «види» (текст v2): короткая справка о разновидностях темы сразу после вступления; при оглавлении темы — H3, чтобы тема не нумеровала его как идею.
  if (w2.kinds?.items?.length) {
    out.push(p.themeToc ? `<h3 class="zx-kinds-h">${e(w2.kinds.h2)}</h3>` : `<h2>${e(w2.kinds.h2)}</h2>`);
    out.push(`<ul class="zx-kinds">${(w2.kinds.items as Array<{ name: string; text: string }>).map((x) => `<li><strong>${e(x.name)}</strong> – ${e(x.text)}</li>`).join("")}</ul>`);
  }
  // Тема сайта сама строит оглавление и нумерует заголовки (themeToc): своё оглавление, номера и якоря не ставим — иначе они задвоятся.
  if (!p.themeToc) out.push(`<details class="zx-toc" style="border:1px solid #e7e1d8;border-radius:12px;padding:12px 18px;margin:22px 0"><summary style="font-weight:600;cursor:pointer">Зміст: ${secs.length} ${tocWord(p.niche, secs.length)}</summary><ol style="margin:12px 0 4px">${secs.map((s, i) => `<li><a href="#s${i + 1}">${e(s.h2)}</a></li>`).join("")}</ol></details>`);
  secs.forEach((s, i) => {
    const photo = ph.get(Number(s.k));
    const cap = e(s.caption).replace(/[. ]+$/, "");
    const name = e(photo?.creditName || photo?.sourceDomain || "");
    const link = safeUrl(photo?.creditUrl);
    const src = name ? ` Джерело: ${link ? `<a href="${link}" rel="nofollow noopener" target="_blank">${name}</a>` : name}` : "";
    const url = safeUrl(p.urlOf?.(Number(s.k)) ?? photo?.url);
    out.push(p.themeToc ? `<h2>${e(s.h2)}</h2>` : `<h2 id="s${i + 1}">${i + 1}. ${e(s.h2)}</h2>`);
    out.push(`<figure class="zx-photo" style="margin:0 0 18px"><img src="${url}" alt="${e(s.alt || s.caption)}" loading="lazy" style="width:100%;height:auto;border-radius:14px" /><figcaption style="margin-top:8px;font-size:14px;color:#6f6a63">${cap}.${src}</figcaption></figure>`);
    const ln = (p.links ?? []).filter((l) => l.i === i && safeUrl(l.url) && l.anchor).map((l) => ` ${e(l.before)}<a href="${safeUrl(l.url)}">${e(l.anchor)}</a>${e(l.after)}`).join("");
    out.push(`<p>${e(s.p)}${ln}</p>`);
    if (Array.isArray(s.steps) && s.steps.length) out.push(`<ol>${(s.steps as string[]).map((t) => `<li>${e(t)}</li>`).join("")}</ol>`);
    if (s.tip) out.push(block("tip", para(s.tip)));
    const x = s.ins;
    if (x) {
      let from = "";
      const f = x.fact;
      if (f) {
        if (x.type === "price") from = small(`Джерело цін: ${ni[3]} ${e(f.who)}, ${e(f.when)}`);
        else from = small(`Джерело: ${safeUrl(f.source_url) ? `<a href="${safeUrl(f.source_url)}" rel="nofollow noopener" target="_blank">${e(f.source_name)}</a>` : e(f.source_name)}`);
      }
      const body = x.type === "checklist"
        ? `${para(x.lead)}<ul style="list-style:none;margin:10px 0 0;padding:0">${(x.items ?? []).map((it) => `<li style="margin:8px 0">☐ ${e(it)}</li>`).join("")}</ul>`
        : para(x.text);
      out.push(block(x.type, body, from));
    }
  });
  if (w2.tips_p || w2.tips_list?.length) {
    // При оглавлении темы итоговый блок — не H2: тема пронумеровала бы его как ещё одну идею.
    out.push(p.themeToc ? `<h3 class="zx-sum-h">${e(w2.tips_h2 || p.plan.tips_h2 || "Що варто запам’ятати")}</h3>` : `<h2>${e(w2.tips_h2 || p.plan.tips_h2 || "Що варто запам’ятати")}</h2>`);
    if (w2.tips_p) out.push(`<p>${e(w2.tips_p)}</p>`);
    if (w2.tips_list?.length) out.push(`<ul>${(w2.tips_list as string[]).map((t) => `<li>${e(t)}</li>`).join("")}</ul>`);
  }
  // Блок вопросов (слой углов): при оглавлении темы — H3, чтобы тема не нумеровала его как ещё одну идею.
  if (Array.isArray(w2.faq) && w2.faq.length) {
    out.push(p.themeToc ? `<h3 class="zx-faq-h">Питання й відповіді</h3>` : `<h2>Питання й відповіді</h2>`);
    for (const x of w2.faq as Array<{ q: string; a: string }>) out.push(p.themeToc ? `<p><strong>${e(x.q)}</strong></p><p>${e(x.a)}</p>` : `<h3>${e(x.q)}</h3><p>${e(x.a)}</p>`);
  }
  if (w2.outro) out.push(`<p class="zx-outro" style="margin-top:32px;padding-top:20px;border-top:1px solid #e7e1d8">${e(w2.outro)}</p>`);
  return out.join("\n");
}

/** Страница «предпросмотр выгрузки»: содержимое записи как есть, на нейтральной странице без наших стилей (как в теме сайта). */
export function wpPreviewPage(title: string, info: string, body: string): string {
  return `<!DOCTYPE html><html lang="uk"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><meta name="referrer" content="no-referrer"><title>${e(title)}</title></head><body style="font:17px/1.7 system-ui,Arial,sans-serif;color:#222;max-width:760px;margin:0 auto;padding:20px"><div style="font-size:13px;color:#555;background:#f4f4f4;border-radius:10px;padding:12px 16px;margin-bottom:24px">${info}</div><h1>${e(title)}</h1>\n${body}\n</body></html>\n`;
}

export const ARTICLE_CSS = `
:root{--ink:#1f1d1a;--mute:#6f6a63;--line:#e7e1d8;--bg:#fffdf9}
*{box-sizing:border-box}body{font:18px/1.7 Georgia,"Times New Roman",serif;color:var(--ink);background:var(--bg);max-width:780px;margin:0 auto;padding:20px 22px 80px}
.cover{display:grid;grid-template-columns:repeat(3,1fr);gap:4px;aspect-ratio:16/9;border-radius:14px;overflow:hidden}.cover div{background-size:cover;background-position:center 20%}
h1{font-size:38px;line-height:1.15;margin:26px 0 14px;letter-spacing:-.01em}
.lead{font-size:20px;line-height:1.6;color:#33302b}
.toc{font:15px/1.5 system-ui,Arial,sans-serif;border:1px solid var(--line);border-radius:12px;padding:12px 18px;margin:22px 0;background:#fff}.toc summary{cursor:pointer;font-weight:600}.toc ol{columns:2;column-gap:28px;margin:12px 0 4px;padding-left:22px}.toc a{color:#5b4630;text-decoration:none}.toc li{break-inside:avoid;margin-bottom:4px}
section{margin-top:52px}
h2{font-size:26px;line-height:1.25;margin:0 0 16px;display:flex;gap:14px;align-items:baseline}
h2 .n{font:600 15px/1 system-ui,Arial,sans-serif;color:#fff;background:#b08a5b;border-radius:99px;min-width:30px;height:30px;display:inline-flex;align-items:center;justify-content:center;transform:translateY(-3px);flex:none}
figure{margin:0 0 18px}img{width:100%;height:auto;border-radius:14px;display:block;background:#f1ece4}
figcaption{font:14px/1.45 system-ui,Arial,sans-serif;color:var(--mute);margin-top:8px}.src{white-space:nowrap;opacity:.85}.src a{color:inherit}
.b{margin:20px 0;padding:16px 20px 16px 22px;border-radius:12px;border-left:5px solid;font-size:17px;line-height:1.62}
.b p{margin:0}.bl{font:700 12px/1 system-ui,Arial,sans-serif;letter-spacing:.09em;text-transform:uppercase;margin-bottom:9px}
.bs{font:13px/1.4 system-ui,Arial,sans-serif;color:var(--mute);margin-top:10px}.bs a{color:inherit}
.b-tip{background:#faf4ea;border-color:#b08a5b}.b-tip .bl{color:#8a6535}
.b-nf{background:#fbeeee;border-color:#c56a6a}.b-nf .bl{color:#a24545}
.b-sub{background:#eef6ee;border-color:#6aa372}.b-sub .bl{color:#3f7a48}
.b-myth{background:#f2eefb;border-color:#8a74c9}.b-myth .bl{color:#5f49a3}
.b-chk{background:#eef4fb;border-color:#5f8fc7}.b-chk .bl{color:#3b6aa3}
.b-celeb{background:#fdf0f5;border-color:#cf6f98}.b-celeb .bl{color:#a8436f}
.b-run{background:#f1f1f1;border-color:#4a4a4a}.b-run .bl{color:#2b2b2b}
.b-care{background:#ecf7f7;border-color:#4fa3a3}.b-care .bl{color:#2e7c7c}
.b-say{background:#eaf3ff;border-color:#3f7fd1}.b-say .bl{color:#2a5ea3}
.b-up{background:#f3f6e9;border-color:#8fa63f}.b-up .bl{color:#5f7320}
.b-exp{background:#fff1e6;border-color:#d98a45}.b-exp .bl{color:#a35d1c}
.b-price{background:#fff7dc;border-color:#d1a52c}.b-price .bl{color:#8f6c0a}
.cl{list-style:none;margin:10px 0 0;padding:0}.cl li{position:relative;padding-left:30px;margin:8px 0}.cl li:before{content:"";position:absolute;left:0;top:5px;width:17px;height:17px;border:2px solid #5f8fc7;border-radius:5px;background:#fff}
.sum{padding-left:22px}.sum li{margin:8px 0}.outro{margin-top:40px;padding-top:24px;border-top:1px solid var(--line);font-size:19px}
@media(max-width:560px){body{font-size:17px;padding:14px}h1{font-size:29px}h2{font-size:22px}.toc ol{columns:1}}
`;

/** Страница предпросмотра: тело статьи + стили. noindex и no-referrer: страница служебная, сайты-источники фото не должны видеть адрес портала. */
export function articlePage(title: string, body: string): string {
  return `<!DOCTYPE html><html lang="uk"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><meta name="referrer" content="no-referrer"><title>${e(title)}</title><style>${ARTICLE_CSS}</style></head><body>\n${body}\n</body></html>\n`;
}
