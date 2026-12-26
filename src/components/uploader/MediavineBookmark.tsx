"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { saveMediavineKeyAction, type MvKeyResult } from "@/actions/uploader";

/**
 * Закладка-кнопка для панели закладок Chrome и приём ключа от неё.
 * Закладка на странице кабинета Mediavine читает ключ из localStorage и открывает эту страницу с ключом после «#»
 * (часть адреса после # на сервер не уходит); здесь ключ сразу убирается из адреса и сохраняется действием сервера.
 */
/** path — страница, куда закладка приносит ключ (по умолчанию отдельная страница; в настройках — сами настройки); compact — короткий вид для плитки. */
export function MediavineBookmark({ teams, path = "/pinterest/uploader/mediavine", compact = false }: { teams: Array<{ id: string; name: string }>; path?: string; compact?: boolean }) {
  const router = useRouter();
  const link = useRef<HTMLAnchorElement>(null);
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<MvKeyResult | null>(null);

  const send = async (k: string, teamId = "") => {
    setBusy(true);
    try { const r = await saveMediavineKeyAction(k, teamId); setRes(r); if (r.ok) { setKey(""); router.refresh(); } }
    catch { setRes({ error: "Портал не ответил. Обновите страницу и нажмите закладку ещё раз." }); }
    finally { setBusy(false); }
  };

  useEffect(() => {
    // React не пропускает href="javascript:…" — ставим его напрямую в элемент.
    const target = `${window.location.origin}${path}#k=`;
    const code = `javascript:(function(){if(location.hostname.indexOf('mediavine.com')<0){alert('Сначала откройте кабинет Mediavine: reporting.mediavine.com/sites — и нажмите закладку там.');return}var k;try{k=JSON.parse(localStorage.getItem('dashboard')||'{}').jwt}catch(e){}if(!k){alert('Ключ не найден. Войдите в кабинет Mediavine и нажмите закладку ещё раз.');return}var u='${target}'+encodeURIComponent(k);var w=window.open(u,'_blank');if(!w)location.href=u})();`;
    link.current?.setAttribute("href", code);
    const m = /^#k=(.+)$/.exec(window.location.hash);
    if (m) {
      const k = decodeURIComponent(m[1]);
      window.history.replaceState(null, "", window.location.pathname);
      setKey(k);
      void send(k);
      if (compact) setTimeout(() => document.getElementById("net-mediavine")?.scrollIntoView({ block: "center" }), 300);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="space-y-4">
      {busy && <div className="rounded-xl border border-line bg-info-soft p-5 text-[18px] font-semibold">Проверяю ключ в Mediavine… это 10–15 секунд.</div>}
      {!busy && res?.ok && <div className="rounded-xl border-2 border-ok bg-ok-soft p-5 text-[18px] font-semibold text-ok">✓ {res.ok} Эту вкладку можно закрыть.</div>}
      {!busy && res?.error && <div className="rounded-xl border-2 border-danger bg-danger-soft p-5 text-[16px] font-semibold text-danger">{res.error}</div>}
      {!busy && res?.needTeam && key && (
        <div className="rounded-xl border-2 border-warn bg-warn-soft p-5">
          <div className="text-[17px] font-semibold">Это новый аккаунт Mediavine. К какой команде его подключить?</div>
          <div className="mt-3 flex flex-wrap gap-2">{teams.map((t) => <button key={t.id} type="button" className="btn btn-primary" onClick={() => void send(key, t.id)}>{t.name}</button>)}</div>
        </div>
      )}

      {compact ? (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-3">
            <a ref={link} href="#" onClick={(e) => e.preventDefault()} draggable className="inline-block cursor-grab rounded-lg border-2 border-ink bg-[#ffad0e] px-4 py-2 text-[15px] font-bold text-[#1a1200] shadow" title="Перетащите на панель закладок">Ключ Mediavine → портал</a>
            <span className="help">← перетащите на панель закладок (Ctrl+Shift+B), один раз</span>
          </div>
          <ol className="help list-decimal space-y-0.5 pl-5">
            <li>Раз в неделю откройте <a className="underline" href="https://reporting.mediavine.com/sites/" target="_blank" rel="noreferrer">кабинет Mediavine</a> и нажмите эту закладку.</li>
            <li>Откроется эта страница и напишет «Ключ принят». Новый аккаунт — спросит, чей он.</li>
            <li>«Ключ уже истёк» — в кабинете Sign out, войдите снова и нажмите закладку ещё раз.</li>
          </ol>
        </div>
      ) : (<>
      <div className="rounded-xl border border-line bg-surface p-5">
        <div className="text-[17px] font-semibold">Шаг 1. Один раз: поставить закладку</div>
        <ol className="mt-2 list-decimal space-y-1.5 pl-6 text-[15px]">
          <li>Если панели закладок под адресной строкой Chrome не видно — нажмите <b>Ctrl + Shift + B</b>.</li>
          <li>Зажмите мышью оранжевую кнопку ниже и <b>перетащите её на панель закладок</b>. Нажимать на неё здесь не нужно — именно перетащить.</li>
        </ol>
        <div className="mt-4">
          <a ref={link} href="#" onClick={(e) => e.preventDefault()} draggable className="inline-block cursor-grab rounded-xl border-2 border-ink bg-[#ffad0e] px-6 py-4 text-[18px] font-bold text-[#1a1200] shadow-lg" title="Перетащите на панель закладок">Ключ Mediavine → портал</a>
        </div>
      </div>

      <div className="rounded-xl border border-line bg-surface p-5">
        <div className="text-[17px] font-semibold">Шаг 2. Раз в неделю: обновить ключ</div>
        <ol className="mt-2 list-decimal space-y-1.5 pl-6 text-[15px]">
          <li>Откройте <a className="underline" href="https://reporting.mediavine.com/sites/" target="_blank" rel="noreferrer">кабинет Mediavine</a>. Если просит войти — войдите.</li>
          <li>На странице кабинета нажмите закладку <b>«Ключ Mediavine → портал»</b>.</li>
          <li>Откроется эта страница и напишет зелёным «Ключ принят». Всё.</li>
        </ol>
        <div className="mt-2 text-[14px] text-muted">Когда ключ истечёт, портал сам покажет большое окно-напоминание на любой странице. Если закладка говорит «этот ключ уже истёк» — в кабинете Mediavine нажмите Sign out, войдите снова и нажмите закладку ещё раз.</div>
      </div>
      </>)}
    </div>
  );
}
