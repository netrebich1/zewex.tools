import { prisma } from "@/lib/db";
import { decryptSecret } from "@/lib/crypto";
import { resolveSlot, runSlot } from "@/lib/run";
import { appUrl, esc, tgSend } from "@/lib/tasks/telegram";
import { HEALTH } from "./access";
import { addDays, timeIn, ymdIn } from "./day";

/**
 * Запасной разбор с сервера. Основные разборы (утро, день, вечер) делает сессия Claude на компьютере владельца
 * и сохраняет их через scripts/health/report.ts. Если компьютер выключен и разбора нужного вида за сегодня нет
 * к назначенному часу, воркер делает короткий разбор сам: модель слота `parse` проекта `health`, текст в бота.
 * Разбор с компьютера, пришедший позже, заменяет запасной (тот же kind и day).
 */

type Slot = { kind: "daily" | "noon" | "evening"; dueMin: number; name: string; ask: string };

const SLOTS: Slot[] = [
  { kind: "daily", dueMin: 11 * 60 + 30, name: "утро", ask: "Утренний разбор: вчерашний день целиком (съедено против цели и против расхода, тренировка, качество еды), сон этой ночью и восстановление утром, что это значит для нагрузки сегодня, один-два конкретных шага на сегодня." },
  { kind: "noon", dueMin: 16 * 60 + 30, name: "день", ask: "Дневная сверка: сколько сегодня уже съедено (ккал, белок) и сколько осталось до цели, чем закрыть остаток дня (один-два приёма пищи с граммами из его обычных продуктов), что значит утреннее восстановление для тренировки сегодня, ответ на его заметки о самочувствии." },
  { kind: "evening", dueMin: 22 * 60 + 30, name: "вечер", ask: "Вечерний итог: день на этот час против цели и против расхода (расход за незавершённые сутки неполный), можно ли ещё есть и что именно, кофеин после 16:00, во сколько лечь, одна вещь, которую завтра сделать иначе." },
];
/** Сколько минут после срока запасной разбор ещё имеет смысл */
const WINDOW_MIN = 150;
const CHECK_EVERY_MS = 5 * 60_000;
const MAX_TRIES = 3;

const SYSTEM = `Ты делаешь короткий разбор личного дневника здоровья одного человека по его данным. Он худеет до 82 кг и играет в теннис (любитель, около года), работа сидячая.
Правила:
- Пиши по-русски, просто, на «ты», без нравоучений. Называй только числа из данных; если чего-то в данных нет, скажи это одной строкой.
- День без записей еды значит «не записано», а не «не ел»: не считай его голодным и не бери в средние.
- Сутки Whoop с пометкой «идут» неполные: их расход называй «на этот час».
- Не меняй цели. Не советуй лекарства и не ставь диагнозы. Не предлагай отрабатывать перебор голодом или лишней нагрузкой.
- Если в прошлых разборах сказано, что он болеет или были праздники без записей, учитывай это.
- Ответ — только JSON: {"title":"заголовок с главным выводом, до 120 знаков","body":"разбор обычным текстом, 6–12 строк с переносами","telegram":"то же самое коротко, до 600 знаков, обычный текст без разметки"}`;

const tries = new Map<string, number>();
let lastCheck = 0;

function minutesIn(tz: string, d: Date): number {
  const [h, m] = timeIn(tz, d).split(":").map(Number);
  return (h || 0) * 60 + (m || 0);
}

const r0 = (x: number | null | undefined) => (x == null ? "—" : String(Math.round(x)));

/** Данные за сегодня и два дня до него одним текстом. */
async function pack(day: string, tz: string): Promise<string> {
  const from = addDays(day, -2);
  const [s, entries, whoop, reports] = await Promise.all([
    prisma.hlSettings.findUniqueOrThrow({ where: { id: "main" } }),
    prisma.hlEntry.findMany({ where: { day: { gte: from } }, orderBy: [{ day: "asc" }, { at: "asc" }] }),
    prisma.hlWhoop.findMany({ where: { day: { gte: from }, kind: { not: "body" } }, orderBy: { start: "asc" } }),
    prisma.hlReport.findMany({ orderBy: { createdAt: "desc" }, take: 3, select: { kind: true, day: true, title: true, body: true, model: true } }),
  ]);
  const out: string[] = [
    `Сейчас ${day} ${timeIn(tz, new Date())} (часовой пояс дневника ${tz}).`,
    `Цели на день: ${r0(s.kcalGoal)} ккал, белок ${r0(s.proteinGoal)} г, жиры ${r0(s.fatGoal)} г, углеводы ${r0(s.carbsGoal)} г. Цель по весу ${s.weightGoal ?? "—"} кг.`,
  ];
  for (let d = from; d <= day; d = addDays(d, 1)) {
    const es = entries.filter((e) => e.day === d);
    const eats = es.filter((e) => e.kind === "food" || e.kind === "drink");
    const sum = (k: "kcal" | "protein" | "fat" | "carbs" | "sugar" | "fiber") => eats.reduce((a, e) => a + (e[k] ?? 0), 0);
    out.push("", `=== ${d}${d === day ? " (сегодня, день не закончен)" : ""} ===`);
    if (eats.length) {
      out.push(`Еда, итог: ${r0(sum("kcal"))} ккал, Б ${r0(sum("protein"))} · Ж ${r0(sum("fat"))} · У ${r0(sum("carbs"))}, сахара ${r0(sum("sugar"))} г, клетчатка ${r0(sum("fiber"))} г.`);
      for (const e of eats) out.push(`- ${timeIn(tz, e.at)} ${e.title}${e.amount != null ? ` ${e.amount} ${e.unit ?? ""}` : ""}: ${r0(e.kcal)} ккал, белок ${r0(e.protein)}${e.estimate ? " (без точного веса)" : ""}${e.quality === "junk" ? " [сладкое/фастфуд]" : ""}`);
    } else out.push("Еда: не записана.");
    const w = es.filter((e) => e.kind === "weight").pop();
    out.push(w ? `Вес: ${w.amount} кг.` : "Вес: не записан.");
    const sup = es.filter((e) => e.kind === "supplement").map((e) => e.title);
    if (sup.length) out.push(`Добавки: ${sup.join("; ")}.`);
    for (const e of es.filter((x) => x.kind === "note" && !x.title.startsWith("Этикетка"))) out.push(`Заметка ${timeIn(tz, e.at)}: ${e.title}`);
    for (const e of es.filter((x) => x.kind === "workout")) out.push(`Тренировка (записал сам): ${e.title}${e.amount != null ? `, ${e.amount} мин` : ""}`);
    const ws = whoop.filter((x) => x.day === d);
    const rec = ws.find((x) => x.kind === "recovery");
    if (rec) out.push(`Whoop, восстановление утром: ${rec.recovery ?? "—"} %, вариабельность ${r0(rec.hrv)} мс, пульс покоя ${rec.rhr ?? "—"}.`);
    for (const sl of ws.filter((x) => x.kind === "sleep")) out.push(`Whoop, ${sl.nap ? "дневной сон" : "сон"}: ${sl.sleepMin != null ? `${Math.floor(sl.sleepMin / 60)} ч ${sl.sleepMin % 60} мин` : "—"}, качество ${sl.sleepPerf ?? "—"} %, с ${timeIn(tz, sl.start)}${sl.end ? ` до ${timeIn(tz, sl.end)}` : ""}.`);
    const cyc = ws.find((x) => x.kind === "cycle");
    if (cyc) out.push(`Whoop, сутки${cyc.end ? "" : " (идут)"}: расход ${r0(cyc.kcal)} ккал, нагрузка ${cyc.strain != null ? cyc.strain.toFixed(1) : "—"}.`);
    for (const wo of ws.filter((x) => x.kind === "workout")) out.push(`Whoop, тренировка: ${wo.sport ?? "?"}, ${wo.end ? Math.round((wo.end.getTime() - wo.start.getTime()) / 60_000) : "?"} мин, ${r0(wo.kcal)} ккал, средний пульс ${wo.avgHr ?? "—"}.`);
    if (!ws.length) out.push("Whoop: данных нет.");
  }
  if (reports.length) {
    out.push("", "=== Прошлые разборы (для контекста: болезнь, праздники, договорённости) ===");
    for (const r of reports) out.push(`[${r.day} ${r.kind}] ${r.title}\n${r.body.slice(0, 1400)}`);
  }
  return out.join("\n");
}

/** Раз в пять минут: если срок разбора прошёл, а разбора нет, сделать запасной. Возвращает строку для журнала. */
export async function reviewFallbackTick(): Promise<string | null> {
  if (Date.now() - lastCheck < CHECK_EVERY_MS) return null;
  lastCheck = Date.now();
  const s = await prisma.hlSettings.findUnique({ where: { id: "main" } });
  if (!s?.ownerId || !s.botTokenEnc || !s.chatId) return null;
  const tz = s.tz || "Europe/Kyiv";
  const now = new Date();
  const day = ymdIn(tz, now);
  const hm = minutesIn(tz, now);
  const slot = SLOTS.find((x) => hm >= x.dueMin && hm < x.dueMin + WINDOW_MIN);
  if (!slot) return null;
  if (await prisma.hlReport.count({ where: { kind: slot.kind, day } })) return null;
  const key = `${slot.kind}:${day}`;
  const n = tries.get(key) ?? 0;
  if (n >= MAX_TRIES) return null;
  tries.set(key, n + 1);

  const pre = await resolveSlot(s.ownerId, HEALTH, "parse");
  if (!pre.ok) return `fallback ${key}: нет ключа (${pre.error})`;
  const res = await runSlot({
    userId: s.ownerId, projectSlug: HEALTH, slotKey: "parse", pre: pre.value, timeoutMs: 120_000, meta: { refId: "health-review" },
    payload: {
      messages: [{ role: "system", content: SYSTEM }, { role: "user", content: `${slot.ask}\n\n${await pack(day, tz)}` }],
      temperature: 0.3,
      response_format: { type: "json_object" },
    },
  });
  if (!res.ok) return `fallback ${key}: модель не ответила (${res.status}) ${res.error ?? ""}`;
  let j: { title?: unknown; body?: unknown; telegram?: unknown };
  try {
    const content = (res.data as { choices?: { message?: { content?: string } }[] }).choices?.[0]?.message?.content ?? "";
    j = JSON.parse(content.replace(/^```(?:json)?\s*|\s*```$/g, ""));
  } catch { return `fallback ${key}: ответ не по форме`; }
  const title = typeof j.title === "string" ? j.title.trim().slice(0, 180) : "";
  const body = typeof j.body === "string" ? j.body.trim() : "";
  if (!title || !body) return `fallback ${key}: пустой ответ`;
  // Пока модель думала, мог прийти разбор с компьютера: его не трогаем.
  if (await prisma.hlReport.count({ where: { kind: slot.kind, day } })) return `fallback ${key}: разбор с компьютера уже есть, запасной не сохранён`;
  const model = `запасной: ${res.meta?.model ?? "API"}`.slice(0, 60);
  const saved = await prisma.hlReport.create({ data: { kind: slot.kind, day, title, body, model } });
  const tg = (typeof j.telegram === "string" && j.telegram.trim() ? j.telegram.trim() : body).slice(0, 900);
  const sent = await tgSend(decryptSecret(s.botTokenEnc), s.chatId, `<b>Запасной разбор (${slot.name})</b>\n<i>Компьютер не на связи, считал сервер простой моделью.</i>\n\n${esc(tg)}`, [[{ text: "Открыть разбор", url: appUrl(`/health?r=${saved.id}#reports`) }]]);
  return `fallback ${key}: saved ${saved.id}, telegram ${sent.ok ? "sent" : `failed: ${sent.error}`}, cost $${res.meta?.costUsd ?? "?"}`;
}
