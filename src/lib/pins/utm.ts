/**
 * UTM-метки в ссылках пинов (16.12.2026): по ним видно, какой тип пина и какой шаблон дал переход.
 *
 * Ссылка статьи в базе (PinRunItem.targetLink) остаётся чистой; метки дописываются только на выходе — в файл выгрузки и в заливку.
 *   utm_source=pinterest, utm_medium=organic — те же, что Pinterest сам ставит органическим пинам (не след);
 *   utm_campaign — код типа пина (фото / ИИ / PinOra / Canvas), у каждого сайта свой;
 *   utm_content  — код шаблона, у каждого сайта свой;
 *   utm_term     — случайный код самого пина (PinRunItem.utmCode): по нему в базе находится всё остальное (палитра, фото, доска, дата).
 * Коды типа и шаблона — короткие хэши «сайт + значение»: по ссылке ничего не прочитать, расшифровка только у нас (utmKeys).
 */
import { createHash, randomBytes } from "crypto";

const b36 = (buf: Buffer, n: number) => BigInt("0x" + buf.toString("hex")).toString(36).padStart(n, "0").slice(-n);
const short = (s: string, n: number) => b36(createHash("sha1").update(s).digest().subarray(0, 8), n);

/** Случайный код пина: 8 знаков (36^8 ≈ 2,8 трлн вариантов). */
export const newUtmCode = (): string => b36(randomBytes(8), 8);

/** Ключ шаблона пина: у фото шаблона нет. */
export const utmStyleKey = (p: { engine: string; styleId?: string | null; pinType?: string | null }): string => (p.engine === "PHOTO" ? "" : p.styleId || p.pinType || "");

/** Коды типа и шаблона для сайта (одинаковый шаблон на разных сайтах даёт разные коды). */
export const utmKeys = (siteId: string, p: { engine: string; styleId?: string | null; pinType?: string | null }) => ({
  campaign: short(`${siteId}|type|${p.engine}`, 5),
  content: short(`${siteId}|tpl|${p.engine}|${utmStyleKey(p)}`, 6),
});

/** Ссылка пина с метками. Без кода пина, без сайта или с кривой ссылкой — возвращает ссылку как есть. */
export function withUtm(link: string, p: { siteId?: string | null; utmCode?: string | null; engine: string; styleId?: string | null; pinType?: string | null }): string {
  if (!link || !p.utmCode || !p.siteId) return link;
  try {
    const u = new URL(link);
    const k = utmKeys(p.siteId, p);
    u.searchParams.set("utm_source", "pinterest");
    u.searchParams.set("utm_medium", "organic");
    u.searchParams.set("utm_campaign", k.campaign);
    u.searchParams.set("utm_content", k.content);
    u.searchParams.set("utm_term", p.utmCode);
    return u.toString();
  } catch { return link; }
}
