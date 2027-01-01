import { randomUUID } from "crypto";
import { prisma } from "@/lib/db";
import { appUrl, esc, tgAnswerCallback, tgDownload, tgSend, type TgMessage, type TgUpdate } from "@/lib/tasks/telegram";
import { hlSettings } from "./access";
import { parseMessage, type Parsed } from "./ai";
import { cleanCatalog, fromCatalog } from "./catalog";
import { fmtDay, num, ymdIn } from "./day";
import { fsVerify, FS_WARN_PCT } from "./fatsecret";
import { BASIS } from "./nutrients";
import { dayTotals, lastWeightBefore } from "./queries";

/**
 * Личный бот дневника. Отвечает только одному чату (HlSettings.chatId), остальным — отказ.
 *  /start <код>  — привязка чата (код выдаётся в «Здоровье → Настройки»).
 *  текст, фото   — разбор моделью → записи HlEntry → ответ с итогом дня и кнопкой «Удалить».
 *  /day          — итог за сегодня; /help.
 */

type HlMessage = TgMessage & { photo?: { file_id: string; file_size?: number; width: number; height: number }[] };

const HELP = [
  "<b>Что присылать</b>",
  "• Еду текстом: «гречка 180 г, куриная грудка 150 г». С граммами подсчёт точный.",
  "• Фото тарелки, лучше с подписью: «курица с рисом». Без веса порция оценивается по фото с ошибкой 20–30 %.",
  "• Фото этикетки или упаковки: вес и состав беру с неё.",
  "• Этикетка для справочника: фото с подписью «этикетка творог». В еду не пишется.",
  "• Вес: «вес 96,4».",
  "• Добавки: «креатин 5 г, витамин D 2000».",
  "• Самочувствие: «после обеда клонило в сон», «болит колено».",
  "• Тренировку: «теннис 90 минут».",
  "",
  "/day — итог за сегодня.",
].join("\n");

const ICON: Record<string, string> = { food: "🍽", drink: "🥤", weight: "⚖️", supplement: "💊", note: "📝", workout: "🎾" };

export async function handleHealthUpdate(token: string, u: TgUpdate): Promise<void> {
  if (u.callback_query) return handleCallback(token, u.callback_query);
  const m = u.message as HlMessage | undefined;
  if (!m || m.chat.type !== "private") return;
  const chatId = m.chat.id;
  const text = (m.text ?? m.caption ?? "").trim();
  const s = await hlSettings();

  if (/^\/start\b/.test(text)) {
    const code = text.split(/\s+/)[1]?.trim();
    if (s.chatId === String(chatId)) { await tgSend(token, chatId, `Чат уже привязан.\n\n${HELP}`); return; }
    if (!code || !s.code || code.toUpperCase() !== s.code.toUpperCase()) { await tgSend(token, chatId, "Это личный бот. Чтобы привязать чат, откройте в портале «Здоровье → Настройки», получите код и пришлите:\n<code>/start КОД</code>"); return; }
    const tgName = [m.from?.first_name, m.from?.last_name].filter(Boolean).join(" ") + (m.from?.username ? ` (@${m.from.username})` : "");
    await prisma.hlSettings.update({ where: { id: "main" }, data: { chatId: String(chatId), code: null, tgName: tgName.trim() || null } });
    await tgSend(token, chatId, `Готово, чат привязан.\n\n${HELP}`);
    return;
  }

  if (!s.chatId || s.chatId !== String(chatId)) { await tgSend(token, chatId, "Это личный бот, он отвечает только владельцу."); return; }
  if (!s.ownerId) { await tgSend(token, chatId, "Сначала откройте раздел «Здоровье» в портале."); return; }

  if (/^\/help\b/.test(text)) { await tgSend(token, chatId, HELP); return; }
  if (/^\/day\b/.test(text) || /^итог/i.test(text)) { await tgSend(token, chatId, await dayText(ymdIn(s.tz), s)); return; }

  const photo = m.photo?.length ? m.photo[m.photo.length - 1] : null;
  if (!photo && (!text || text.startsWith("/"))) { await tgSend(token, chatId, HELP); return; }

  // Фото этикетки для справочника своих продуктов: в еду не пишется, модель не вызывается.
  if (photo && /^этикетк/i.test(text)) {
    const now = new Date();
    const name = text.replace(/^этикетк\S*[\s:,.-]*/i, "").trim();
    await prisma.hlEntry.create({ data: { day: ymdIn(s.tz, now), at: now, kind: "note", title: `Этикетка${name ? `: ${name}` : ""}`.slice(0, 180), photoId: photo.file_id, estimate: false, source: "photo", msgId: randomUUID(), raw: text } });
    await tgSend(token, chatId, `🏷 Этикетку${name ? ` «${esc(name)}»` : ""} сохранил для справочника. В еду не записал.`);
    return;
  }

  let image: { buf: Buffer; mime: string } | undefined;
  if (photo) {
    const f = await tgDownload(token, photo.file_id);
    if (!f.ok) { await tgSend(token, chatId, `Не смог скачать фото (три попытки): ${esc(f.error)}. Запись не сделана, пришлите фото ещё раз.`); return; }
    image = { buf: f.buf, mime: /\.png$/i.test(f.path) ? "image/png" : "image/jpeg" };
  }

  const r = await parseMessage(s.ownerId, { text, image });
  if (!r.ok) { await tgSend(token, chatId, esc(r.error)); return; }
  if (!r.entries.length) { await tgSend(token, chatId, esc(r.reply ?? "Не нашёл, что записать. Напишите, что вы съели или что хотите отметить.")); return; }

  // Свои продукты и добавки: числа считаются от веса по справочнику, а не моделью.
  const catalog = cleanCatalog(s.catalog);
  const byCatalog: string[] = [];
  for (const e of r.entries) { const c = fromCatalog(catalog, e); if (c) { Object.assign(e, c.set); byCatalog.push(c.item.name); } }

  const now = new Date();
  const day = ymdIn(s.tz, now);
  const msgId = randomUUID();
  const prevWeight = r.entries.some((e) => e.kind === "weight") ? await lastWeightBefore(now) : null;
  const dupes = await findDupes(day, now, r.entries);
  await prisma.hlEntry.createMany({
    data: r.entries.map((e, i) => ({
      day, at: now, kind: e.kind, title: e.title, en: e.en, amount: e.amount, unit: e.unit, kcal: e.kcal, protein: e.protein, fat: e.fat, carbs: e.carbs,
      sugar: e.sugar, fastCarbs: e.fastCarbs, fiber: e.fiber, satFat: e.satFat, proteinFull: e.proteinFull, quality: e.quality, basis: e.basis, micro: e.micro ?? undefined,
      photoId: i === 0 && photo ? photo.file_id : null,
      estimate: e.estimate, source: image ? "photo" : "text", msgId, raw: i === 0 ? text || null : null, costUsd: i === 0 ? r.costUsd || null : null,
    })),
  });

  const lines = ["<b>Записал</b>", ...r.entries.map((e) => entryLine(e, prevWeight?.amount ?? null))];
  if (byCatalog.length) lines.push("", `📒 По твоему справочнику: ${esc([...new Set(byCatalog)].join(", "))}.`);
  const est = r.entries.filter((e) => e.estimate && (e.kcal ?? 0) >= 15);
  if (est.length) lines.push("", `<i>≈ Без точного веса: ${esc(est.map((e) => e.title).join(", "))} — вместе ${num(est.reduce((a, e) => a + (e.kcal ?? 0), 0))} ккал. Всё, для чего ты назвал вес, посчитано по весу.</i>`);
  // Сверка калорийности с базой FatSecret (если подключён ключ): не дольше 8 секунд, остальное досверит воркер.
  const checks = await Promise.race([fsVerify({ msgId }).catch(() => null), new Promise<null>((res) => setTimeout(() => res(null), 8000))]);
  const found = (checks ?? []).filter((c) => c.diffPct != null);
  if (found.length) {
    const off = found.filter((c) => Math.abs(c.diffPct as number) >= FS_WARN_PCT);
    lines.push("", `🔎 <b>Сверка с FatSecret:</b> сходятся ${found.length - off.length} из ${found.length} (до ${FS_WARN_PCT} %)`, ...off.map((c) => `• ${esc(c.title)}: у нас ${num(c.own100)} ккал на 100 г, в базе ${num(c.ref100)} («${esc(c.refName ?? "")}») — ${(c.diffPct as number) > 0 ? "+" : "−"}${num(Math.abs(c.diffPct as number))} %`));
    if (off.length) lines.push("<i>Расхождение разберёт ежедневный разбор: бывает, что база нашла другой продукт (сухой вместо готового).</i>");
  }
  if (dupes.length) {
    const hm = new Intl.DateTimeFormat("ru-RU", { timeZone: s.tz, hour: "2-digit", minute: "2-digit" });
    lines.push("", "⚠️ <b>Похоже на дубль.</b> За последние 2 часа уже записано:", ...dupes.map((d) => `• ${hm.format(d.at)} ${esc(d.title)} — ${num(d.kcal)} ккал`), "Если это то же самое блюдо (фото и текст про одно), нажмите «Это дубль, удалить». Если это добавка или второй приём, ничего не делайте.");
  }
  if (r.entries.some((e) => e.kind === "food" || e.kind === "drink")) lines.push("", await dayText(day, s));
  await tgSend(token, chatId, lines.join("\n"), [[{ text: dupes.length ? "✕ Это дубль, удалить" : "✕ Удалить эту запись", callback_data: `del:${msgId}` }, { text: "Открыть день", url: appUrl(`/health?d=${day}`) }]]);
}

const DUPE_WINDOW_MS = 2 * 60 * 60 * 1000;
const STOP_STEMS = new Set(["отва", "варе", "свеж", "нату", "жаре", "запе", "туше", "дома", "обыч"]);

/** Основы слов названия: первые 4 буквы слов от 4 букв, без способа приготовления. */
function stems(title: string): Set<string> {
  const out = new Set<string>();
  for (const w of title.toLowerCase().replace(/ё/g, "е").split(/[^a-zа-я]+/)) {
    if (w.length < 4) continue;
    const st = w.slice(0, 4);
    if (!STOP_STEMS.has(st)) out.add(st);
  }
  return out;
}

/** Еда за последние 2 часа из других сообщений с похожим названием: частый случай — фото и текст про одно блюдо. */
async function findDupes(day: string, now: Date, entries: Parsed[]) {
  const mine = new Set<string>();
  for (const e of entries) if (e.kind === "food" || e.kind === "drink") for (const st of stems(e.title)) mine.add(st);
  if (!mine.size) return [];
  const recent = await prisma.hlEntry.findMany({
    where: { day, kind: { in: ["food", "drink"] }, at: { gte: new Date(now.getTime() - DUPE_WINDOW_MS) } },
    orderBy: { at: "asc" }, select: { title: true, kcal: true, at: true },
  });
  return recent.filter((x) => [...stems(x.title)].some((st) => mine.has(st)));
}

function entryLine(e: Parsed, prevWeight: number | null): string {
  const portion = e.amount != null ? ` · ${num(e.amount, 1)} ${esc(e.unit ?? "")}`.trimEnd() : "";
  if (e.kind === "food" || e.kind === "drink") {
    const how = e.estimate && e.basis ? ` <i>(${BASIS[e.basis]})</i>` : "";
    return `${ICON[e.kind]} ${e.estimate ? "≈ " : ""}${esc(e.title)}${portion}${how} — <b>${num(e.kcal)} ккал</b>, Б ${num(e.protein)} · Ж ${num(e.fat)} · У ${num(e.carbs)}`;
  }
  if (e.kind === "weight") {
    const diff = e.amount != null && prevWeight != null ? e.amount - prevWeight : null;
    return `${ICON.weight} Вес <b>${num(e.amount, 1)} кг</b>${diff != null && Math.abs(diff) >= 0.05 ? ` (${diff > 0 ? "+" : "−"}${num(Math.abs(diff), 1)} кг к прошлому)` : ""}`;
  }
  return `${ICON[e.kind] ?? "•"} ${esc(e.title)}${e.kind === "workout" ? portion : ""}`;
}

type Goals = { kcalGoal: number | null; proteinGoal: number | null; fatGoal: number | null; carbsGoal: number | null };

/** Строка «съедено из цели · остаток»: белок нужно добрать, остальное — сколько ещё можно. */
function goalLine(label: string, eaten: number, goal: number | null, unit: string, need = false): string {
  if (!goal) return `${label}: <b>${num(eaten)}</b>${unit}`;
  const left = Math.round(goal - eaten);
  const tail = left > 0 ? `${need ? "добрать" : "можно ещё"} <b>${num(left)}</b>` : left < 0 ? `перебор ${num(-left)}` : "ровно в цель";
  return `${label}: ${num(eaten)} из ${goal}${unit} · ${tail}`;
}

async function dayText(day: string, s: Goals): Promise<string> {
  const t = await dayTotals(day);
  if (!t.items) return `За ${fmtDay(day)} еды пока нет.`;
  const lines = [
    `<b>За ${fmtDay(day)}</b>`,
    goalLine("Калории", t.kcal, s.kcalGoal, ""),
    goalLine("Белок", t.protein, s.proteinGoal, " г", true),
    goalLine("Жиры", t.fat, s.fatGoal, " г"),
    goalLine("Углеводы", t.carbs, s.carbsGoal, " г"),
  ];
  if (t.sugar != null || t.fiber != null) lines.push(`Сахара ${num(t.sugar ?? 0)} г · быстрые углеводы ${num(t.fastCarbs ?? 0)} г · клетчатка ${num(t.fiber ?? 0)} г`);
  if (t.estimates) lines.push(`<i>Без точного веса (ложки, штуки, на глаз): ${t.estimates} зап. на ${num(t.estKcal)} из ${num(t.kcal)} ккал. Остальное по весу.</i>`);
  return lines.join("\n");
}

async function handleCallback(token: string, q: NonNullable<TgUpdate["callback_query"]>) {
  const chatId = q.message?.chat.id;
  const s = await hlSettings();
  if (!chatId || s.chatId !== String(chatId)) { await tgAnswerCallback(token, q.id); return; }
  const [cmd, arg] = (q.data ?? "").split(":");
  if (cmd === "del" && arg) {
    const r = await prisma.hlEntry.deleteMany({ where: { msgId: arg } });
    await tgAnswerCallback(token, q.id, r.count ? "Запись удалена" : "Уже удалено");
    if (r.count) await tgSend(token, chatId, `Удалил записей: ${r.count}.\n${await dayText(ymdIn(s.tz), s)}`);
    return;
  }
  await tgAnswerCallback(token, q.id);
}
