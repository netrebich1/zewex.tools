"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { saveIdealmediaAction, type ImResult } from "@/actions/uploader";

/**
 * Закладка «IdealMedia → портал» и приём её данных.
 * У IdealMedia (платформа MGID) нет ключа API в кабинете, вход держит закрытая cookie. Поэтому закладка работает в самом кабинете:
 * для каждого из последних DAYS дней открывает в фоне страницу «Сайти» за этот день (dashboard.idealmedia.io/publisher/index),
 * достаёт из неё заработок (wages) и просмотры страниц по каждому сайту и открывает эту страницу портала с данными после «#»
 * (на сервер часть адреса после # не уходит); здесь данные убираются из адреса и сохраняются действием сервера.
 */
const DAYS = 95;

function bookmarklet(target: string): string {
  // String.raw: обратные слэши в регулярке остаются как есть — в HTML кабинета данные сайтов лежат в строке JS с \" вместо кавычек.
  const body = String.raw`(async function(){
if(location.hostname.indexOf('idealmedia.io')<0){alert('Сначала откройте кабинет IdealMedia: dashboard.idealmedia.io/publisher — и нажмите закладку там.');return}
var box=document.createElement('div');box.style.cssText='position:fixed;top:20px;right:20px;z-index:2147483647;background:#fff;border:3px solid #7c3aed;padding:16px 22px;font:bold 18px sans-serif;color:#222;border-radius:12px;box-shadow:0 6px 30px rgba(0,0,0,.25)';box.textContent='IdealMedia: собираю доходы…';document.body.appendChild(box);
var days=[],now=Date.now();for(var i=0;i<${DAYS};i++){days.push(new Date(now-i*864e5).toISOString().slice(0,10))}
var out={},done=0,bad=0,client='',q=days.slice();
async function one(d){try{var r=await fetch('/publisher/index?status=all&dateInterval=interval&dateStart='+d+'&dateEnd='+d,{credentials:'include'});var s=await r.text();if(s.indexOf('siteId')<0){bad++;return}
if(!client){var c=s.match(/clientId\\?"?\s*[:=]\s*\\?"?(\d{3,12})/);if(c)client=c[1]}
var re=/domain\\":\\"([^\\"]+)\\",\\"siteId[^{}]*?wages\\":([\d.eE+-]+)[^{}]*?pageViews\\":\\"?(\d+)/g,m,a=[];while((m=re.exec(s))){var w=+m[2],p=+m[3];if(w>0||p>0)a.push([m[1],Math.round(w*1e4)/1e4,p])}
out[d]=a;done++;box.textContent='IdealMedia: собрано дней '+done+' из '+days.length}catch(e){bad++}}
async function worker(){while(q.length){await one(q.shift())}}
await Promise.all([worker(),worker(),worker(),worker(),worker()]);
if(!done){box.remove();alert('Не удалось прочитать данные кабинета. Войдите в IdealMedia и нажмите закладку ещё раз.');return}
box.textContent='IdealMedia: собрано '+done+' дн. — передаю в портал…';
var u='${target}'+encodeURIComponent(JSON.stringify({c:client,d:out}));var w=window.open(u,'_blank');if(!w)location.href=u;setTimeout(function(){box.remove()},4000)})();`;
  return `javascript:${body.replace(/\n/g, "")}`;
}

/** path — страница, куда закладка приносит данные; compact — короткий вид для плитки в настройках. */
export function IdealmediaBookmark({ teams, path = "/pinterest/uploader/idealmedia", compact = false }: { teams: Array<{ id: string; name: string }>; path?: string; compact?: boolean }) {
  const router = useRouter();
  const link = useRef<HTMLAnchorElement>(null);
  const [payload, setPayload] = useState("");
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<ImResult | null>(null);
  const [hint, setHint] = useState(false);
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    const code = link.current?.getAttribute("href") ?? "";
    try { await navigator.clipboard.writeText(code); setCopied(true); } catch { setCopied(false); window.prompt("Скопируйте (Ctrl+C) и нажмите ОК:", code); }
  };
  // Нажатие на кнопку здесь ничего не делает — её надо перетащить или добавить закладку вручную; подсказываем, как.
  const help = (
    <div className={`rounded-lg border p-3 text-[13.5px] ${hint ? "border-2 border-warn bg-warn-soft" : "border-line"}`}>
      {hint && <div className="mb-1.5 font-semibold">Здесь кнопку нажимать не нужно — она работает только как закладка в кабинете IdealMedia. Поставьте её одним из двух способов:</div>}
      <div><b>Способ А — перетащить:</b> зажмите фиолетовую кнопку левой кнопкой мыши и, не отпуская, тяните на серую полосу закладок под адресной строкой. Отпустите — появится закладка «IdealMedia → портал».</div>
      <div className="mt-1.5"><b>Способ Б — без перетаскивания:</b></div>
      <ol className="list-decimal space-y-0.5 pl-5">
        <li>Нажмите <button type="button" className="btn btn-primary btn-sm" onClick={() => void copy()}>Скопировать закладку</button> {copied && <span className="text-ok font-semibold">скопировано ✓</span>}</li>
        <li>Правой кнопкой мыши по полосе закладок → <b>«Добавить страницу…»</b> (Add page…).</li>
        <li>Название: <b>IdealMedia → портал</b>. В поле <b>URL</b> сотрите всё и вставьте (Ctrl+V). Нажмите <b>«Сохранить»</b>.</li>
      </ol>
      <div className="mt-1.5">Потом откройте <a className="underline" href="https://dashboard.idealmedia.io/publisher" target="_blank" rel="noreferrer">кабинет IdealMedia</a> и уже там нажмите эту закладку.</div>
    </div>
  );

  const send = async (p: string, teamId = "") => {
    setBusy(true);
    try { const r = await saveIdealmediaAction(p, teamId); setRes(r); if (r.ok) { setPayload(""); router.refresh(); } }
    catch { setRes({ error: "Портал не ответил. Обновите кабинет IdealMedia и нажмите закладку ещё раз." }); }
    finally { setBusy(false); }
  };

  useEffect(() => {
    // React не пропускает href="javascript:…" — ставим его напрямую в элемент.
    link.current?.setAttribute("href", bookmarklet(`${window.location.origin}${path}#d=`));
    const m = /^#d=(.+)$/.exec(window.location.hash);
    if (m) {
      let p = "";
      try { p = decodeURIComponent(m[1]); } catch { /* испорченный адрес */ }
      window.history.replaceState(null, "", window.location.pathname);
      if (p) { setPayload(p); void send(p); } else setRes({ error: "Данные от закладки повреждены. Нажмите закладку ещё раз." });
      if (compact) setTimeout(() => document.getElementById("net-idealmedia")?.scrollIntoView({ block: "center" }), 300);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div id={compact ? "net-idealmedia" : undefined} className="space-y-4">
      {busy && <div className="rounded-xl border border-line bg-info-soft p-5 text-[18px] font-semibold">Сохраняю доходы IdealMedia…</div>}
      {!busy && res?.ok && <div className="rounded-xl border-2 border-ok bg-ok-soft p-5 text-[18px] font-semibold text-ok">✓ {res.ok} Эту вкладку можно закрыть.</div>}
      {!busy && res?.error && <div className="rounded-xl border-2 border-danger bg-danger-soft p-5 text-[16px] font-semibold text-danger">{res.error}</div>}
      {!busy && res?.needTeam && payload && (
        <div className="rounded-xl border-2 border-warn bg-warn-soft p-5">
          <div className="text-[17px] font-semibold">Это первый раз для этого кабинета IdealMedia. Чей это аккаунт — к какой команде его отнести?</div>
          <div className="mt-1 text-[14px] text-muted">Доход каждого сайта всё равно попадёт команде сайта; команда аккаунта нужна для блока «На чьи аккаунты» и для сайтов, которых нет в портале.</div>
          <div className="mt-3 flex flex-wrap gap-2">{teams.map((t) => <button key={t.id} type="button" className="btn btn-primary" onClick={() => void send(payload, t.id)}>{t.name}</button>)}</div>
        </div>
      )}

      {compact ? (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-3">
            <a ref={link} href="#" onClick={(e) => { e.preventDefault(); setHint(true); }} draggable className="inline-block cursor-grab rounded-lg border-2 border-ink bg-[#7c3aed] px-4 py-2 text-[15px] font-bold text-white shadow" title="Перетащите на панель закладок">IdealMedia → портал</a>
            <span className="help">← перетащите на панель закладок (Ctrl+Shift+B), один раз</span>
          </div>
          <ol className="help list-decimal space-y-0.5 pl-5">
            <li>Раз в неделю откройте <a className="underline" href="https://dashboard.idealmedia.io/publisher" target="_blank" rel="noreferrer">кабинет IdealMedia</a> и нажмите эту закладку.</li>
            <li>Справа вверху — «собрано дней … из {DAYS}», меньше минуты. Потом откроется эта страница и напишет «Принято».</li>
            <li>Первый раз спросит, чей это аккаунт. Каждый раз забираются последние {DAYS} дней — пропущенная неделя дозаполнится.</li>
          </ol>
          {help}
        </div>
      ) : (<>
      <div className="rounded-xl border border-line bg-surface p-5">
        <div className="text-[17px] font-semibold">Шаг 1. Один раз: поставить закладку</div>
        <ol className="mt-2 list-decimal space-y-1.5 pl-6 text-[15px]">
          <li>Если панели закладок под адресной строкой Chrome не видно — нажмите <b>Ctrl + Shift + B</b>.</li>
          <li>Зажмите мышью фиолетовую кнопку ниже и <b>перетащите её на панель закладок</b>. Нажимать на неё здесь не нужно — именно перетащить.</li>
        </ol>
        <div className="mt-4">
          <a ref={link} href="#" onClick={(e) => { e.preventDefault(); setHint(true); }} draggable className="inline-block cursor-grab rounded-xl border-2 border-ink bg-[#7c3aed] px-6 py-4 text-[18px] font-bold text-white shadow-lg" title="Перетащите на панель закладок">IdealMedia → портал</a>
        </div>
        <div className="mt-4">{help}</div>
      </div>

      <div className="rounded-xl border border-line bg-surface p-5">
        <div className="text-[17px] font-semibold">Шаг 2. Когда хотите обновить цифры (лучше раз в неделю)</div>
        <ol className="mt-2 list-decimal space-y-1.5 pl-6 text-[15px]">
          <li>Откройте <a className="underline" href="https://dashboard.idealmedia.io/publisher" target="_blank" rel="noreferrer">кабинет IdealMedia</a>. Если просит войти — войдите.</li>
          <li>На странице кабинета нажмите закладку <b>«IdealMedia → портал»</b>. Справа вверху появится окошко «собрано дней … из {DAYS}» — это около минуты.</li>
          <li>Откроется эта страница и напишет зелёным «Принято». Всё.</li>
        </ol>
        <div className="mt-2 text-[14px] text-muted">Каждый раз закладка забирает последние {DAYS} дней и перезаписывает их — пропустить неделю не страшно, если нажать в пределах трёх месяцев.</div>
      </div>
      </>)}
    </div>
  );
}
