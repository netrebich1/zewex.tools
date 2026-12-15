/**
 * Задачи «CRM Pinterest» из консоли — чтобы Claude мог читать задачи владельца и двигать их по стадиям.
 *   npx tsx scripts/projects/crm-tasks.ts                 — задачи «новые» и «в работе» (с --all ещё и сделанные)
 *   npx tsx scripts/projects/crm-tasks.ts state <id> work|done|task
 *   npx tsx scripts/projects/crm-tasks.ts step <id> <шаг>  — отметить шаг цепочки (semantics, keywords, articles, pins, upload, check)
 *   npx tsx scripts/projects/crm-tasks.ts note <id> <текст> — дописать строку в заметку задачи
 * id можно давать первыми 8 символами.
 */
import { prisma } from "@/lib/db";
import { CRM_CHAINS, kindOfType } from "@/components/pinanalytics/crmFormat";

async function find(part: string) {
  const rows = await prisma.prjCrmSignal.findMany({ where: { id: { startsWith: part }, state: { in: ["task", "work", "done"] } } });
  if (rows.length !== 1) throw new Error(rows.length ? `по «${part}» найдено ${rows.length} задач — дайте id длиннее` : `задача «${part}» не найдена`);
  return rows[0];
}

async function main() {
  const [cmd, id, ...rest] = process.argv.slice(2);
  if (cmd === "state") {
    if (!["task", "work", "done"].includes(rest[0])) throw new Error("стадия: task | work | done");
    const t = await find(id); await prisma.prjCrmSignal.update({ where: { id: t.id }, data: { state: rest[0], stateAt: new Date() } });
    console.log(`${t.id.slice(0, 8)} → ${rest[0]}`);
  } else if (cmd === "step") {
    const t = await find(id); const kind = t.kind ?? kindOfType(t.type);
    if (!(CRM_CHAINS[kind] ?? []).some(([k]) => k === rest[0])) throw new Error(`шаги «${kind}»: ${(CRM_CHAINS[kind] ?? []).map(([k]) => k).join(", ") || "нет"}`);
    const set = new Set((t.steps ?? "").split(",").filter(Boolean)); set.add(rest[0]);
    await prisma.prjCrmSignal.update({ where: { id: t.id }, data: { steps: [...set].join(","), ...(t.state === "task" ? { state: "work", stateAt: new Date() } : {}) } });
    console.log(`${t.id.slice(0, 8)}: шаги ${[...set].join(", ")}`);
  } else if (cmd === "note") {
    const t = await find(id); const line = rest.join(" ").trim(); if (!line) throw new Error("пустой текст");
    await prisma.prjCrmSignal.update({ where: { id: t.id }, data: { note: [t.note, line].filter(Boolean).join("\n").slice(0, 4000) } });
    console.log(`${t.id.slice(0, 8)}: заметка дополнена`);
  } else {
    const rows = await prisma.prjCrmSignal.findMany({ where: { state: { in: process.argv.includes("--all") ? ["task", "work", "done"] : ["task", "work"] } }, orderBy: [{ state: "asc" }, { stateAt: "asc" }] });
    console.log(`задач: ${rows.length}`);
    for (const t of rows) {
      const kind = t.kind ?? kindOfType(t.type); const done = (t.steps ?? "").split(",").filter(Boolean);
      const next = (CRM_CHAINS[kind] ?? []).find(([k]) => !done.includes(k));
      console.log(`\n[${t.id.slice(0, 8)}] ${t.state} · ${kind} · ${t.site || "без сайта"}${t.team ? ` (${t.team})` : ""} · ${t.type} · ${t.active ? "причина есть" : "причины нет"}`);
      console.log(`  сигнал: ${t.text}`);
      if (t.note) console.log(`  что сделать: ${t.note.replace(/\n/g, "\n    ")}`);
      console.log(`  шаги: ${done.join(", ") || "—"}${next ? ` · следующий: ${next[0]} (${next[1]})` : ""}`);
    }
  }
}
main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); }).finally(() => prisma.$disconnect());
