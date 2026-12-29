import { prisma } from "@/lib/db";
import { decryptSecret, encryptSecret } from "@/lib/crypto";

/**
 * Сверка калорийности записей дневника с базой FatSecret (Platform API, бесплатный доступ: поиск продуктов).
 * Ключ — своё приложение владельца (Client ID и Secret в HlSettings). IP сервера должен быть в белом списке приложения.
 * Ищем по английскому названию записи (HlEntry.en), берём первый результат с составом «на 100 г».
 * Запись не меняется: рядом сохраняется справочная калорийность (refKcal100) и название найденного продукта.
 */

export type FsRef = { name: string; kcal100: number };
/** Расхождение, с которого запись считается спорной, % */
export const FS_WARN_PCT = 15;

let pauseUntil = 0;

async function fsToken(): Promise<string | null> {
  const s = await prisma.hlSettings.findUnique({ where: { id: "main" } });
  if (!s?.fsClientId || !s.fsSecretEnc) return null;
  if (s.fsAccessEnc && s.fsExpiresAt && s.fsExpiresAt.getTime() > Date.now() + 60_000) return decryptSecret(s.fsAccessEnc);
  const r = await fetch("https://oauth.fatsecret.com/connect/token", {
    method: "POST",
    headers: { Authorization: "Basic " + Buffer.from(`${s.fsClientId}:${decryptSecret(s.fsSecretEnc)}`).toString("base64"), "Content-Type": "application/x-www-form-urlencoded" },
    body: "grant_type=client_credentials&scope=basic",
    signal: AbortSignal.timeout(15_000),
  });
  const j = (await r.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; error?: string; error_description?: string };
  if (!r.ok || !j.access_token) throw new Error(`FatSecret не выдал доступ (${r.status}): ${j.error_description ?? j.error ?? "проверьте Client ID и Client Secret"}`);
  await prisma.hlSettings.update({ where: { id: "main" }, data: { fsAccessEnc: encryptSecret(j.access_token), fsExpiresAt: new Date(Date.now() + (j.expires_in ?? 3600) * 1000) } });
  return j.access_token;
}

type FsFood = { food_name?: string; brand_name?: string; food_type?: string; food_description?: string };

/** Поиск продукта: первый результат с составом на 100 г (сначала обычные продукты, потом брендовые). null — не нашлось. */
export async function fsSearch(token: string, q: string): Promise<FsRef | null> {
  const url = `https://platform.fatsecret.com/rest/server.api?method=foods.search&format=json&max_results=20&search_expression=${encodeURIComponent(q.slice(0, 120))}`;
  const r = await fetch(url, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(15_000) });
  const j = (await r.json().catch(() => ({}))) as { error?: { code?: number; message?: string }; foods?: { food?: FsFood | FsFood[] } };
  if (j.error) throw new Error(`FatSecret: ${j.error.message ?? "ошибка"} (код ${j.error.code ?? "?"})${j.error.code === 21 ? ". Добавьте IP сервера в белый список приложения FatSecret" : ""}`);
  if (!r.ok) throw new Error(`FatSecret ответил ${r.status}`);
  const list = j.foods?.food ? (Array.isArray(j.foods.food) ? j.foods.food : [j.foods.food]) : [];
  const parsed = list.map((f) => {
    const m = /^Per 100\s?(?:g|ml)\s*-\s*Calories:\s*([\d.]+)\s*kcal/i.exec(f.food_description ?? "");
    return m && f.food_name ? { name: (f.brand_name ? `${f.brand_name} ` : "") + f.food_name, kcal100: Number(m[1]), generic: f.food_type === "Generic" } : null;
  }).filter((x): x is { name: string; kcal100: number; generic: boolean } => !!x && Number.isFinite(x.kcal100));
  const hit = parsed.find((x) => x.generic) ?? parsed[0];
  return hit ? { name: hit.name.slice(0, 300), kcal100: hit.kcal100 } : null;
}

export type FsCheck = { title: string; own100: number; ref100: number | null; refName: string | null; diffPct: number | null };

/** Сверить записи еды, у которых ещё нет отметки сверки. Без ключа возвращает null. */
export async function fsVerify(where: { msgId?: string }, take = 10): Promise<FsCheck[] | null> {
  const token = await fsToken();
  if (!token) return null;
  const rows = await prisma.hlEntry.findMany({
    where: { ...where, kind: { in: ["food", "drink"] }, en: { not: null }, refAt: null },
    orderBy: { at: "desc" }, take, select: { id: true, title: true, en: true, amount: true, unit: true, kcal: true },
  });
  const out: FsCheck[] = [];
  for (const e of rows) {
    const weighed = !!e.amount && e.amount > 0 && (e.unit === "г" || e.unit === "мл") && e.kcal != null && e.kcal > 0;
    const ref = weighed ? await fsSearch(token, e.en as string) : null;
    await prisma.hlEntry.update({ where: { id: e.id }, data: { refAt: new Date(), refName: ref?.name ?? null, refKcal100: ref?.kcal100 ?? null } });
    if (!weighed) continue;
    const own100 = ((e.kcal as number) / (e.amount as number)) * 100;
    out.push({ title: e.title, own100, ref100: ref?.kcal100 ?? null, refName: ref?.name ?? null, diffPct: ref && ref.kcal100 > 0 ? ((own100 - ref.kcal100) / ref.kcal100) * 100 : null });
  }
  return out;
}

/** Проход воркера: досверить то, что не успел бот. После ошибки (нет доступа, IP не в списке) пауза 10 минут. */
export async function fsTick(): Promise<number> {
  if (Date.now() < pauseUntil) return 0;
  try {
    const r = await fsVerify({}, 5);
    if (r == null) { pauseUntil = Date.now() + 60_000; return 0; }
    if (r.length) await prisma.hlSettings.update({ where: { id: "main" }, data: { fsError: null } });
    return r.length;
  } catch (e) {
    pauseUntil = Date.now() + 10 * 60_000;
    await prisma.hlSettings.update({ where: { id: "main" }, data: { fsError: (e instanceof Error ? e.message : String(e)).slice(0, 1000) } }).catch(() => {});
    return 0;
  }
}
