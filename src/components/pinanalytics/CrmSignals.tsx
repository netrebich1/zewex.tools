"use client";
import Link from "next/link";
import { useState } from "react";
import type { CrmSignal } from "@/lib/projects/crm";
import { TEAM_NAME } from "./crmFormat";

const GROUPS: [CrmSignal["group"] | "", string][] = [["", "Все"], ["traffic", "Трафик"], ["revenue", "Доход"], ["upload", "Заливка"], ["pins", "Пины"], ["data", "Данные"]];
const DOT: Record<CrmSignal["sev"], string> = { bad: "bg-danger", warn: "bg-brand", good: "bg-ok" };
const WORD: Record<CrmSignal["group"], string> = { traffic: "трафик", revenue: "доход", upload: "заливка", pins: "пины", data: "данные" };

/** Лента «Требует внимания»: сигналы из сводки CRM. Сначала плохое, потом предупреждения; хорошее («выросло») — отдельным переключателем. */
export function CrmSignals({ signals, showTeam }: { signals: CrmSignal[]; showTeam: boolean }) {
  const [group, setGroup] = useState<string>("");
  const [good, setGood] = useState(false);
  const base = signals.filter((s) => (good ? s.sev === "good" : s.sev !== "good"));
  const list = base.filter((s) => !group || s.group === group);
  const nGood = signals.filter((s) => s.sev === "good").length, nBad = signals.length - nGood;
  return (
    <div className="rounded-xl border border-line bg-surface p-4">
      <div className="mb-3 flex flex-wrap items-center gap-1.5">
        <button type="button" className={`tab ${!good ? "active" : ""}`} onClick={() => setGood(false)}>Требует внимания <span className="opacity-60">{nBad}</span></button>
        <button type="button" className={`tab ${good ? "active" : ""}`} onClick={() => setGood(true)}>Выросло <span className="opacity-60">{nGood}</span></button>
        <span className="mx-2 hidden h-5 w-px bg-line sm:inline-block" />
        {GROUPS.map(([k, label]) => { const n = k ? base.filter((s) => s.group === k).length : base.length; return (k === "" || n > 0) && (
          <button key={k} type="button" className={`tab !py-1 !text-[13.5px] ${group === k ? "active" : ""}`} onClick={() => setGroup(k)}>{label} <span className="opacity-60">{n}</span></button>
        ); })}
      </div>
      {!list.length ? <p className="py-4 text-[14px] text-muted">{good ? "Заметного роста нет." : "Всё спокойно: сигналов нет."}</p> : (
        <ul>
          {list.map((s, i) => (
            <li key={i} className="flex items-start gap-3 border-t border-line/70 py-2.5 text-[14.5px] first:border-t-0">
              <span className={`mt-[7px] h-2 w-2 shrink-0 rounded-full ${DOT[s.sev]}`} />
              <div className="min-w-0 flex-1">
                {s.site ? <Link href={`/pinterest/analytics/sites?q=${encodeURIComponent(s.site)}`} className="font-semibold hover:underline">{s.site}</Link> : <span className="font-semibold">{TEAM_NAME[s.team] ?? s.team}</span>}
                {showTeam && s.site && <span className="ml-2 text-[13px] text-muted">{TEAM_NAME[s.team] ?? s.team}</span>}
                <div className="text-ink-2">{s.text}</div>
              </div>
              <span className="shrink-0 text-[13px] text-muted">{WORD[s.group]}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
