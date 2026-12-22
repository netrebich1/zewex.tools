"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";

const SNOOZE = "mvKeySnoozeUntil";
const PAGE = "/pinterest/uploader/mediavine";

/**
 * Большое окно поверх любой страницы портала: ключ Mediavine истёк, доходы не собираются.
 * Закрывается только кнопкой «Напомнить через час» (отметка в браузере) — и возвращается, пока ключ не обновят.
 * На самой странице закладки не показывается, чтобы не закрывать её ответ.
 */
export function MediavineKeyAlert({ items }: { items: Array<{ label: string; exp: string | null }> }) {
  const path = usePathname();
  const [show, setShow] = useState(false);
  useEffect(() => {
    let until = 0;
    try { until = Number(localStorage.getItem(SNOOZE) ?? 0); } catch { /* хранилище закрыто — показываем */ }
    setShow(Date.now() > until);
  }, [path]);
  if (!show || path?.startsWith(PAGE)) return null;
  const snooze = () => { try { localStorage.setItem(SNOOZE, String(Date.now() + 3_600_000)); } catch { /* нет хранилища */ } setShow(false); };
  const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("ru-RU", { day: "2-digit", month: "2-digit" }) : "");
  return (
    <div className="fixed inset-0 z-[1000] flex items-center justify-center bg-black/60 p-4" role="alertdialog" aria-modal="true" aria-labelledby="mv-key-title">
      <div className="w-full max-w-[640px] rounded-2xl border-2 border-warn bg-surface p-7 shadow-2xl">
        <div id="mv-key-title" className="text-[26px] font-bold leading-tight">Нужно обновить ключ Mediavine</div>
        <div className="mt-2 text-[16px] text-ink-2">
          Доходы Mediavine сейчас не собираются: ключ истёк или перестал работать.
          {items.map((a) => <div key={a.label} className="mt-1"><b>{a.label}</b>{a.exp ? ` — ключ действовал до ${day(a.exp)}` : ""}</div>)}
        </div>
        <ol className="mt-4 list-decimal space-y-2 pl-6 text-[16px]">
          <li>Нажмите <b>«Открыть Mediavine»</b>. Если кабинет просит войти — войдите.</li>
          <li>На странице кабинета нажмите закладку <b>«Ключ Mediavine → портал»</b> на панели закладок.</li>
          <li>Портал откроется сам и напишет «Ключ принят». Больше ничего делать не нужно.</li>
        </ol>
        <div className="mt-5 flex flex-wrap gap-3">
          <a className="btn btn-primary" href="https://reporting.mediavine.com/sites/" target="_blank" rel="noreferrer">Открыть Mediavine ↗</a>
          <a className="btn btn-ghost" href={PAGE}>Нет закладки — поставить</a>
          <button type="button" className="btn btn-ghost" onClick={snooze}>Напомнить через час</button>
        </div>
        <div className="mt-3 text-[13px] text-muted">Пропущенные дни не теряются: после нового ключа портал заберёт их сам.</div>
      </div>
    </div>
  );
}
