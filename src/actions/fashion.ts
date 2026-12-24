"use server";
import { revalidatePath } from "next/cache";
import { requireUser, type CurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { fashionState, ALL_TEAMS, PHOTOS_PER_ARTICLE } from "@/lib/fashion/bank";
import { BASE_PATH, articlesPath, topicPath } from "@/lib/fashion/query";
import { isVertical, type Vertical } from "@/lib/fashion/vertical";
import { ensureTopicConfig, hasEngine } from "@/lib/fashion/topic";
import { COST_CAP_USD, MAX_PER_LAUNCH, enqueueArticles, isPrepMode, retryArticle, type PrepMode } from "@/lib/fashion/article";
import { resolveFashionSlot } from "@/lib/fashion/ai";
import { keyRemaining } from "@/lib/balances";
import { monthSpendForKey } from "@/lib/run";

export type FormState = { error?: string; ok?: string; link?: { href: string; label: string } };

/** Кнопка «Пересчитать»: сам пересчёт делает воркер (fashionTick), проверка запроса — раз в минуту. */
export async function requestFashionRebuild(_p: FormState, _f: FormData): Promise<FormState> {
  await requireUser();
  try {
    await fashionState();
    await prisma.fashionState.update({ where: { id: "main" }, data: { requestedAt: new Date() } });
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
  revalidatePath(BASE_PATH);
  return { ok: "Пересчёт запрошен: банк обновится за 1–2 минуты, затем обновите страницу." };
}

const canTeam = (me: CurrentUser, teamId: string) => me.role === "ADMIN" || me.teamIds.includes(teamId);

/** Тема из формы: команда (не «все»), тематика с перенесённым конвейером и строка банка тем. */
async function topicFromForm(me: CurrentUser, f: FormData) {
  const teamId = String(f.get("team") ?? "");
  const vertical = String(f.get("v") ?? "");
  const core = String(f.get("core") ?? "").trim();
  if (!teamId || teamId === ALL_TEAMS) throw new Error("Выберите банк конкретной команды: статья пишется на фото и на ключе API одной команды.");
  if (!canTeam(me, teamId)) throw new Error("Нет доступа к этой команде.");
  if (!isVertical(vertical)) throw new Error("Неизвестная тематика.");
  if (!hasEngine(vertical)) throw new Error("Для одежды написание ещё в работе: её конвейер отличается и пока не перенесён.");
  const topic = await prisma.fashionTopic.findFirst({ where: { teamId, vertical, core } });
  if (!topic) throw new Error("Темы нет в банке команды: обновите страницу банка.");
  const examples = (Array.isArray(topic.examples) ? topic.examples : []).filter((e): e is string => typeof e === "string");
  return { teamId, vertical: vertical as Vertical, core, topic, examples };
}

/** Шаг «настройка темы»: подобрать украинский ключ (один вызов модели, около 10 секунд). */
export async function prepareFashionTopic(_p: FormState, f: FormData): Promise<FormState> {
  const me = await requireUser();
  try {
    const t = await topicFromForm(me, f);
    await ensureTopicConfig({ userId: me.id, teamId: t.teamId }, { vertical: t.vertical, core: t.core, examples: t.examples });
    revalidatePath(topicPath(t.teamId, t.vertical, t.core));
    return { ok: "Украинский ключ подобран: проверьте его и запускайте." };
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
}

/** Проверка перед запуском: свой ключ команды для обоих слотов и запас денег на ключе под все статьи в очереди. */
async function preflight(me: CurrentUser, teamId: string, count: number): Promise<void> {
  const ctx = { userId: me.id, teamId };
  const [text, vision] = await Promise.all([resolveFashionSlot(ctx, "text_main"), resolveFashionSlot(ctx, "vision")]);
  const queued = await prisma.fashionArticle.count({ where: { teamId, status: { in: ["pending", "processing"] } } });
  const need = (queued + count) * COST_CAP_USD;
  for (const keyId of new Set([text.binding.apiKey.id, vision.binding.apiKey.id])) {
    const key = await prisma.apiKey.findUnique({ where: { id: keyId }, select: { id: true, label: true, secretEnc: true, monthlyLimitUsd: true, provider: { select: { id: true, slug: true, baseUrl: true, balanceTokenEnc: true } } } });
    if (!key) continue;
    const remaining = await keyRemaining(key).catch(() => null);
    if (remaining != null && remaining < need) throw new Error(`На ключе «${key.label}» мало денег: остаток $${remaining.toFixed(2)}, а под статьи в очереди с запасом нужно $${need.toFixed(2)} (потолок $${COST_CAP_USD.toFixed(2)} на статью). Пополните OpenRouter или запустите меньше статей.`);
    if (key.monthlyLimitUsd != null) {
      const spent = await monthSpendForKey(key.id);
      if (spent + need > key.monthlyLimitUsd) throw new Error(`Месячный лимит ключа «${key.label}» $${key.monthlyLimitUsd}: уже потрачено $${spent.toFixed(2)}, под запуск с запасом нужно ещё $${need.toFixed(2)}.`);
    }
  }
}

/** Кнопка «Написать статью»: сохранить ключ (если владелец его поправил), проверить деньги и поставить статьи в очередь. */
export async function launchFashionArticles(_p: FormState, f: FormData): Promise<FormState> {
  const me = await requireUser();
  try {
    const t = await topicFromForm(me, f);
    const count = Math.floor(Number(f.get("count") ?? 1));
    if (!(count >= 1 && count <= MAX_PER_LAUNCH)) throw new Error(`За один запуск — от 1 до ${MAX_PER_LAUNCH} статей.`);
    const ukKey = String(f.get("ukKey") ?? "").replace(/\s+/g, " ").trim().toLowerCase();
    if (ukKey.length < 2 || ukKey.length > 150) throw new Error("Впишите украинский ключ темы (от 2 до 150 знаков).");
    const busy = await prisma.fashionArticle.count({ where: { teamId: t.teamId, vertical: t.vertical, core: t.core, status: { in: ["pending", "processing"] } } });
    const done = await prisma.fashionArticle.count({ where: { teamId: t.teamId, vertical: t.vertical, core: t.core, status: "done" } });
    const left = Math.floor(t.topic.photosBig / PHOTOS_PER_ARTICLE) - done - busy;
    if (left < count) throw new Error(`По крупным фото темы можно написать ещё ${Math.max(0, left)} (крупных строгих фото ${t.topic.photosBig}, по ${PHOTOS_PER_ARTICLE} на статью; готово ${done}, в работе ${busy}).`);
    await preflight(me, t.teamId, count);
    const cfg = await ensureTopicConfig({ userId: me.id, teamId: t.teamId }, { vertical: t.vertical, core: t.core, examples: t.examples, ukKey });
    // Режим подготовки выбирает только администратор (поле в форме); у остальных — режим по умолчанию.
    const prepMode = me.role === "ADMIN" && isPrepMode(f.get("prepMode")) ? (String(f.get("prepMode")) as PrepMode) : undefined;
    await enqueueArticles({ teamId: t.teamId, vertical: t.vertical, core: t.core, ukKey: cfg.ukKey, count, userId: me.id, prepMode });
    revalidatePath(topicPath(t.teamId, t.vertical, t.core));
    revalidatePath(articlesPath(t.teamId));
    return { ok: `В очереди статей: ${count}. Одна статья пишется 4–6 минут, статьи одной темы идут по очереди. Страница обновляется сама.`, link: { href: articlesPath(t.teamId), label: "Все статьи команды" } };
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
}

/** «Повторить» у статьи с ошибкой: продолжает с шага, на котором она встала. */
export async function retryFashionArticle(_p: FormState, f: FormData): Promise<FormState> {
  const me = await requireUser();
  const id = String(f.get("id") ?? "");
  const a = await prisma.fashionArticle.findUnique({ where: { id }, select: { teamId: true, status: true } });
  if (!a || !canTeam(me, a.teamId)) return { error: "Статья не найдена." };
  if (a.status !== "error") return { error: "Повторить можно только статью с ошибкой." };
  await retryArticle(id);
  revalidatePath(`${BASE_PATH}/articles/${id}`);
  return { ok: "Статья снова в очереди: продолжит с шага, на котором встала." };
}
