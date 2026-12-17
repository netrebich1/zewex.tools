"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Icon } from "./Icons";
import type { ServersSummary, ServerRow } from "@/lib/servers/summary";

const SEV = ["text-ok", "text-warn", "text-danger"] as const;
const ago = (iso: string | null) => {
  if (!iso) return "замеров ещё не было";
  const m = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60_000));
  if (m < 1) return "замер только что";
  if (m < 60) return `замер ${m} мин назад`;
  const h = Math.round(m / 60);
  return h < 48 ? `замер ${h} ч назад` : `замер ${Math.round(h / 24)} дн. назад`;
};

function Row({ r }: { r: ServerRow }) {
  const cls = SEV[r.severity];
  return (
    <div className="px-4 py-2.5 border-b border-line last:border-b-0">
      <div className="flex items-baseline justify-between gap-3">
        <span className="min-w-0 truncate text-[14px] font-semibold">{r.name} <span className="help font-normal">· {r.team}</span></span>
        <span className={`shrink-0 text-[14px] font-bold tabular-nums ${r.freeGb == null ? "text-muted" : cls}`}>{r.freeGb == null ? "—" : `${Math.round(r.freeGb)} ГБ`}</span>
      </div>
      {r.usedPct != null && (
        <div className="mt-1 h-1.5 w-full overflow-hidden rounded-md bg-ink/5">
          <div className={`h-full rounded-md ${cls.replace("text-", "bg-")}`} style={{ width: `${Math.max(2, Math.min(100, r.usedPct))}%` }} />
        </div>
      )}
      <div className="mt-1 help">
        {r.problem && <span className={`font-medium ${cls}`}>{r.problem} · </span>}
        {r.freeGb != null && r.totalGb != null && <>свободно из {Math.round(r.totalGb)} ГБ · </>}
        сайтов {r.sites}{r.load1 != null && <> · нагрузка {r.load1}</>} · {ago(r.checkedAt)}
      </div>
    </div>
  );
}

/**
 * Плашка «Серверы» в шапке между «этим сервером» и балансами: серверы хостинга, где лежат сайты.
 * В шапке — число серверов и, если есть, число проблемных; по нажатию — список, проблемные сверху.
 * Нет ни одного сервера — плашки нет. Обновляется раз в 2 минуты, пока вкладка открыта.
 */
export function HeaderServers() {
  const [d, setD] = useState<ServersSummary | null>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    setBusy(true);
    try {
      const res = await fetch("/api/servers/summary", { cache: "no-store" });
      if (res.ok) setD((await res.json()) as ServersSummary);
    } catch { /* сеть моргнула — оставляем прежние цифры */ } finally { setBusy(false); }
  }, []);

  useEffect(() => {
    void load();
    const t = setInterval(() => { if (document.visibilityState === "visible") void load(); }, 120_000);
    return () => clearInterval(t);
  }, [load]);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("mousedown", onDown); document.removeEventListener("keydown", onKey); };
  }, [open]);

  if (!d || d.rows.length === 0) return null;
  const cls = d.danger > 0 ? "text-danger" : d.problems > 0 ? "text-warn" : "text-ok";
  const worst = d.rows[0];
  const note = d.problems === 0 ? null : d.problems === 1 ? worst.problem : `${d.problems} с проблемами`;

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((x) => !x)}
        className="flex shrink-0 items-center gap-2 h-9 whitespace-nowrap rounded-md border border-line bg-surface px-3 hover:border-line-2 transition text-[13px]"
        aria-haspopup="dialog"
        aria-expanded={open}
        title="Серверы с сайтами"
      >
        <Icon.layers width={15} height={15} className={`shrink-0 ${cls}`} />
        <span className="hidden xl:flex items-baseline gap-1.5 whitespace-nowrap">
          <span className="text-muted font-medium">Серверы</span>
          <span className="font-semibold tabular-nums">{d.rows.length}</span>
          {note && <span className={`font-semibold ${cls}`}>{note}</span>}
        </span>
        {d.problems > 0 && <span className={`xl:hidden font-semibold tabular-nums ${cls}`}>{d.problems}</span>}
      </button>

      {open && (
        <div className="menu popover !p-0 sm:!w-[360px]" role="dialog" aria-label="Серверы с сайтами">
          <div className="flex items-center justify-between px-4 py-2.5 border-b border-line">
            <div>
              <div className="text-[14px] font-semibold">Серверы с сайтами</div>
              <div className="help">{d.problems ? `Требуют внимания: ${d.problems} из ${d.rows.length}` : `Всё в порядке · серверов ${d.rows.length}`}</div>
            </div>
            <button type="button" onClick={() => void load()} disabled={busy} className="btn-ghost btn-sm" title="Обновить список">
              <Icon.refresh width={14} height={14} className={busy ? "animate-spin" : ""} /> Обновить
            </button>
          </div>
          <div className="max-h-[60vh] overflow-y-auto">{d.rows.map((r) => <Row key={r.id} r={r} />)}</div>
          <Link href="/servers" onClick={() => setOpen(false)} className="block border-t border-line px-4 py-2.5 text-[13px] font-medium hover:bg-ink/5">Все серверы →</Link>
        </div>
      )}
    </div>
  );
}
