/**
 * Сохранить разбор дневника «Здоровье» и, если нужно, выставить цели и отправить текст владельцу в его бота.
 *   npx tsx scripts/health/report.ts путь/к/report.json
 * report.json: { kind: "daily"|"noon"|"evening"|"mid"|"weekly"|"history", day: "YYYY-MM-DD", title, body, model?,
 *                goals?: { kcal?, protein?, fat?, carbs?, weight?, notes? }, telegram?: "текст для бота (HTML Telegram)" }
 * Повторный запуск с тем же kind и day заменяет прежний разбор.
 */
import { readFileSync } from "fs";
import { prisma } from "@/lib/db";
import { decryptSecret } from "@/lib/crypto";
import { tgSend } from "@/lib/tasks/telegram";

const KINDS = ["daily", "noon", "evening", "mid", "weekly", "history"];

async function main() {
  const file = process.argv[2];
  if (!file) throw new Error("Укажите путь к report.json");
  const r = JSON.parse(readFileSync(file, "utf8")) as { kind?: string; day?: string; title?: string; body?: string; model?: string; goals?: { kcal?: number; protein?: number; fat?: number; carbs?: number; weight?: number; notes?: string }; telegram?: string };
  if (!r.kind || !KINDS.includes(r.kind)) throw new Error(`kind: один из ${KINDS.join(", ")}`);
  if (!r.day || !/^\d{4}-\d{2}-\d{2}$/.test(r.day)) throw new Error("day: YYYY-MM-DD");
  if (!r.title?.trim() || !r.body?.trim()) throw new Error("Нужны title и body");
  const g = r.goals;
  if (g?.kcal != null && !(g.kcal >= 1200 && g.kcal <= 4500)) throw new Error("goals.kcal вне разумных границ (1200–4500)");
  if (g?.protein != null && !(g.protein >= 40 && g.protein <= 300)) throw new Error("goals.protein вне разумных границ (40–300)");
  if (g?.fat != null && !(g.fat >= 30 && g.fat <= 200)) throw new Error("goals.fat вне разумных границ (30–200)");
  if (g?.carbs != null && !(g.carbs >= 50 && g.carbs <= 600)) throw new Error("goals.carbs вне разумных границ (50–600)");
  if (g?.weight != null && !(g.weight >= 50 && g.weight <= 150)) throw new Error("goals.weight вне разумных границ (50–150)");

  await prisma.hlReport.deleteMany({ where: { kind: r.kind, day: r.day } });
  const saved = await prisma.hlReport.create({ data: { kind: r.kind, day: r.day, title: r.title.trim().slice(0, 200), body: r.body.trim(), goals: g ?? undefined, model: r.model?.slice(0, 60) ?? null } });
  console.log("saved report", saved.id, r.kind, r.day);

  if (g && (g.kcal != null || g.protein != null || g.fat != null || g.carbs != null || g.weight != null)) {
    await prisma.hlSettings.update({ where: { id: "main" }, data: { ...(g.kcal != null ? { kcalGoal: Math.round(g.kcal) } : {}), ...(g.protein != null ? { proteinGoal: Math.round(g.protein) } : {}), ...(g.fat != null ? { fatGoal: Math.round(g.fat) } : {}), ...(g.carbs != null ? { carbsGoal: Math.round(g.carbs) } : {}), ...(g.weight != null ? { weightGoal: g.weight } : {}) } });
    console.log("goals set:", JSON.stringify({ kcal: g.kcal, protein: g.protein, fat: g.fat, carbs: g.carbs, weight: g.weight }));
  }

  if (r.telegram?.trim()) {
    const s = await prisma.hlSettings.findUniqueOrThrow({ where: { id: "main" } });
    if (!s.botTokenEnc || !s.chatId) { console.log("telegram: бот или чат не подключены, не отправлено"); return; }
    const base = (process.env.APP_URL || "https://zewex.tools").replace(/\/$/, "");
    const res = await tgSend(decryptSecret(s.botTokenEnc), s.chatId, r.telegram.trim(), [[{ text: "Открыть разбор", url: `${base}/health?r=${saved.id}#reports` }]]);
    console.log("telegram:", res.ok ? "sent" : `failed: ${res.error}`);
  }
}
main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); }).finally(() => prisma.$disconnect());
