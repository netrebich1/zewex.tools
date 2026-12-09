/**
 * Тату-сценарий (№18, 2026-12-09): детерминированные страховки текста. Писатель держит правила промпта не всегда
 * (тест v1: строка «Ask your artist for:» в 42 секциях из 63, слова Fresh/Healed в заголовках), поэтому обязательное
 * доводится кодом на сборке статьи — единственной точке, через которую проходит любой текст секции.
 */

export function isTattooNiche(nicheCode?: string | null): boolean {
  return /\btattoo\b/i.test(String(nicheCode || ""));
}

type Loose = Record<string, unknown>;
const obj = (v: unknown): Loose => (v && typeof v === "object" && !Array.isArray(v) ? (v as Loose) : {});
const text = (v: unknown): string => (typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "");

const ASK_RE = /ask\s+(?:your|the|an?)\s+(?:tattoo\s+)?artist\s+for\s*:?/i;

/** Слова для мастера: из плана секции (ask_for), иначе из фактов фото (стиль, мотив, размер, место). */
export function tattooAskWords(brief: unknown, facts: unknown): string {
  const b = obj(brief);
  const planned = text(b.ask_for) || text(obj(b.section_plan).ask_for) || text(obj(b.plan).ask_for);
  const clean = (s: string) => s.replace(/^ask\s+(?:your\s+)?artist\s+for\s*:?\s*/i, "").replace(/[.;:,\s]+$/g, "").trim();
  if (planned && clean(planned).split(/\s+/).length >= 2) return clean(planned);
  const f = obj(facts);
  const parts = [text(f.style), text(f.subject), text(f.size), text(f.placement)].filter((p) => p && p.split(/\s+/).length <= 8);
  return clean(Array.from(new Set(parts.map((p) => p.toLowerCase()))).join(", "));
}

/** В секции обязана быть строка «Ask your artist for: …». Нет — дописывается отдельным абзацем из плана или фактов. */
export function ensureArtistLine(html: string, brief: unknown, facts: unknown): { html: string; added: boolean } {
  const src = String(html || "");
  if (ASK_RE.test(src.replace(/<[^>]+>/g, " "))) {
    // Единая форма строки: «Ask your artist for: …» (писатель иногда пишет без двоеточия или «the artist»).
    return { html: src.replace(/ask\s+(?:your|the|an?)\s+(?:tattoo\s+)?artist\s+for\s*:?\s*/gi, (m) => (/^A/.test(m) ? "Ask your artist for: " : "ask your artist for: ")), added: false };
  }
  const words = tattooAskWords(brief, facts);
  if (!words) return { html: src, added: false };
  return { html: `${src.trim()}\n<p>Ask your artist for: ${words}.</p>`, added: true };
}

/** Заголовок секции называет саму татуировку: состояние (fresh/healed) и хвост «Tattoo Tattoo» убираются. */
export function cleanTattooHeading(heading: string): string {
  let h = String(heading || "");
  h = h.replace(/\b(?:freshly|fresh|newly|healed|healing|settled)\b[\s,]*/gi, "");
  h = h.replace(/\b(tattoos?)\s+\1\b/gi, "$1");
  h = h.replace(/\s{2,}/g, " ").replace(/^[\s,:;-]+|[\s,:;-]+$/g, "").replace(/\s+(?:and|with|on|in|of)$/i, "");
  return h ? h.charAt(0).toUpperCase() + h.slice(1) : String(heading || "");
}

const SMALL = new Set(["a", "an", "the", "and", "or", "of", "on", "in", "with", "for", "to", "at", "by"]);
const titleCase = (s: string) => s.split(/\s+/).filter(Boolean).map((w, i) => (i && SMALL.has(w.toLowerCase()) ? w.toLowerCase() : w.charAt(0).toUpperCase() + w.slice(1))).join(" ");

/** Заголовок из фактов фото — когда план секции оказался про другое фото и сброшен. */
export function tattooHeadingFromFacts(facts: unknown, description?: string | null): string {
  const f = obj(facts);
  const subject = text(f.subject).replace(/[.;]+$/g, "");
  const placement = text(f.placement).replace(/[.;]+$/g, "");
  const style = text(f.style).replace(/[.;]+$/g, "");
  const short = (s: string, n: number) => s.split(/\s+/).slice(0, n).join(" ");
  if (subject) {
    const head = [style && style.split(/\s+/).length <= 3 && !subject.toLowerCase().includes(style.toLowerCase()) ? style : "", short(subject, 5)].filter(Boolean).join(" ");
    return titleCase(placement ? `${head} on the ${short(placement.replace(/^(?:the|on the|on)\s+/i, ""), 3)}` : `${head} Tattoo`);
  }
  const first = text(description).split(/[.,;]/)[0] || "";
  return first ? titleCase(short(first.replace(/^(?:a|an|the)\s+/i, ""), 7)) : "Tattoo Idea";
}
