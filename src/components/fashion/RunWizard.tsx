"use client";
import { useMemo, useState, useTransition } from "react";
import { ActionForm } from "@/components/ActionForm";
import { SubmitButton } from "@/components/ui/SubmitButton";
import { launchFashionRun, prepareRunKeys } from "@/actions/fashion";

/** label — как показать тему (у тем по разбору фото ядро служебное «f:…», показываем запрос страны); note — строка под названием. */
export type WizardTopic = { core: string; examples: string[]; left: number; site: number; ukKey: string; hasKnow: boolean; label?: string; note?: string };
type Picked = { count: number; ukKey: string; hasKnow: boolean };

const SHOW = 80;

/**
 * Новый прогон, шаги 2–5: темы из банка (поиск, отметка, число статей не больше остатка фото) → украинские ключи
 * (подставляются, можно править) → оценка цены и потолок расхода → запуск с подтверждением суммы.
 */
export function RunWizard({ teamId, siteId, siteName, vertical, lang, topics, perArticle: perArticle20, metaUsd, knowUsd, capFactor, maxArticles, maxTopics, pick, byPhoto }: {
  teamId: string; siteId: string; siteName: string; vertical: string; lang: string; topics: WizardTopic[];
  /** perArticle — цена статьи на 20 идей (без шага метатегов); metaUsd — метатеги, адрес и ссылки. */
  perArticle: number; metaUsd: number; knowUsd: number; capFactor: number; maxArticles: number; maxTopics: number; pick?: string;
  /** Темы по разбору фото (запросы страны), а не темы банка. */
  byPhoto?: boolean;
}) {
  const byCore = useMemo(() => new Map(topics.map((t) => [t.core, t])), [topics]);
  const [picked, setPicked] = useState<Record<string, Picked>>(() => {
    const t = pick ? byCore.get(pick) : undefined;
    return t && t.left > 0 ? { [t.core]: { count: 1, ukKey: t.ukKey, hasKnow: t.hasKnow } } : {};
  });
  const [q, setQ] = useState("");
  const [cap, setCap] = useState<string | null>(null);
  const [keyError, setKeyError] = useState("");
  const [nMin, setNMin] = useState(15);
  const [nMax, setNMax] = useState(25);
  const [autoPub, setAutoPub] = useState(false);
  const nOk = nMin >= 10 && nMax <= 30 && nMin <= nMax;
  // цена растёт вместе с числом идей: замеры сделаны на 20 секциях
  const perArticle = perArticle20 * ((nOk ? nMin + nMax : 40) / 40) + metaUsd;
  const [loading, startKeys] = useTransition();

  const found = useMemo(() => {
    const s = q.trim().toLowerCase();
    return s ? topics.filter((t) => t.core.includes(s) || t.ukKey.toLowerCase().includes(s) || (t.label ?? "").toLowerCase().includes(s)) : topics;
  }, [q, topics]);
  const cores = Object.keys(picked);
  const articles = cores.reduce((s, c) => s + picked[c].count, 0);
  const newTopics = cores.filter((c) => !picked[c].hasKnow).length;
  const estimate = articles * perArticle + newTopics * knowUsd;
  const autoCap = Math.ceil(estimate * capFactor * 100) / 100;
  const capValue = cap ?? autoCap.toFixed(2);
  const noKey = cores.filter((c) => picked[c].ukKey.trim().length < 2);
  const tooMany = articles > maxArticles || cores.length > maxTopics;
  const ready = cores.length > 0 && noKey.length === 0 && !tooMany && nOk;

  const toggle = (t: WizardTopic) => setPicked((p) => {
    const n = { ...p };
    if (n[t.core]) delete n[t.core]; else n[t.core] = { count: 1, ukKey: t.ukKey, hasKnow: t.hasKnow };
    return n;
  });
  const setCount = (core: string, v: number) => setPicked((p) => {
    const left = byCore.get(core)?.left ?? 1;
    return p[core] ? { ...p, [core]: { ...p[core], count: Math.min(left, Math.max(1, Math.floor(v) || 1)) } } : p;
  });
  const nameOf = (core: string) => byCore.get(core)?.label ?? core;
  const setKey = (core: string, v: string) => setPicked((p) => (p[core] ? { ...p, [core]: { ...p[core], ukKey: v } } : p));
  const fillKeys = () => {
    setKeyError("");
    startKeys(async () => {
      const r = await prepareRunKeys({ teamId, vertical, cores: noKey, lang });
      if (r.error) { setKeyError(r.error); return; }
      setPicked((p) => {
        const n = { ...p };
        for (const row of r.rows ?? []) if (n[row.core]) n[row.core] = { ...n[row.core], ukKey: row.ukKey, hasKnow: row.hasKnow };
        return n;
      });
    });
  };

  return (
    <div className="space-y-4">
      <div className="card p-5">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-[15px] font-semibold">{byPhoto ? "2. Темы по разбору фото" : "2. Темы из банка"}</h2>
            <p className="help">{byPhoto
              ? `Тема — запрос страны; фото под неё берутся по разбору (у фото есть все признаки запроса), а перед статьёй каждое фото проверяет модель зрения. «Ещё можно» — меньшее из двух: сколько статей отведено на запрос по его частоте и на сколько хватает свободных фото. Тем: ${topics.length}.`
              : `Отметьте темы и число статей по каждой. Больше, чем позволяют свободные фото темы, поставить нельзя. Тем с фото: ${topics.length}.`}</p>
          </div>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={byPhoto ? "поиск: каре, френч, джинси…" : "поиск темы: bob, french, copper…"} className="input sm:!w-[280px]" />
        </div>
        <div className="table-wrap mt-3 max-h-[460px] overflow-y-auto">
          <table className="table">
            <thead>
              <tr><th></th><th>Тема</th><th>Для сайта написано</th><th>Ещё можно</th><th>Статей в прогон</th></tr>
            </thead>
            <tbody>
              {found.slice(0, SHOW).map((t) => {
                const p = picked[t.core];
                return (
                  <tr key={t.core}>
                    <td><input type="checkbox" checked={!!p} onChange={() => toggle(t)} aria-label={`Тема ${t.label ?? t.core}`} /></td>
                    <td>
                      <button type="button" className="font-medium text-left hover:underline" onClick={() => toggle(t)}>{t.label ?? t.core}</button>
                      <div className="help line-clamp-1">{t.note ?? (t.ukKey ? `ключ: ${t.ukKey}` : t.examples.join(" · "))}</div>
                    </td>
                    <td className="tabular-nums">{t.site}</td>
                    <td className="tabular-nums font-semibold">{t.left}</td>
                    <td>{p ? <input type="number" min={1} max={t.left} value={p.count} onChange={(e) => setCount(t.core, Number(e.target.value))} className="input !w-[84px]" /> : <span className="text-muted">—</span>}</td>
                  </tr>
                );
              })}
              {found.length === 0 && <tr><td colSpan={5} className="text-muted">Тем не найдено.</td></tr>}
            </tbody>
          </table>
        </div>
        {found.length > SHOW && <p className="help mt-2">Показаны первые {SHOW} из {found.length}: уточните поиск.</p>}
      </div>

      <div className="card p-5">
        <h2 className="text-[15px] font-semibold">3. Украинские ключи</h2>
        <p className="help">Ключ — запрос, под который пишется статья. Он подставляется из настройки темы; для новых тем нажмите «Подобрать ключи» (меньше цента на тему, один раз). Ключ можно поправить руками.</p>
        {cores.length === 0 ? <p className="help mt-3">Темы ещё не отмечены.</p> : (
          <div className="table-wrap mt-3">
            <table className="table">
              <thead><tr><th>Тема</th><th>Украинский ключ</th><th>Статей</th><th></th></tr></thead>
              <tbody>
                {cores.map((c) => (
                  <tr key={c}>
                    <td className="font-medium">{nameOf(c)}{!picked[c].hasKnow && <div className="help">новая тема: +${knowUsd.toFixed(3)} один раз на знания темы</div>}</td>
                    <td><input value={picked[c].ukKey} onChange={(e) => setKey(c, e.target.value)} placeholder="ключ ещё не подобран" className="input sm:!w-[320px]" maxLength={150} /></td>
                    <td className="tabular-nums">{picked[c].count} <span className="text-muted">из {byCore.get(c)?.left ?? "?"}</span></td>
                    <td><button type="button" className="btn-ghost btn-sm" onClick={() => setPicked((p) => { const n = { ...p }; delete n[c]; return n; })}>Убрать</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {noKey.length > 0 && (
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <button type="button" className="btn-primary btn-sm" disabled={loading} onClick={fillKeys}>{loading ? "Подбираю ключи…" : `Подобрать ключи (${noKey.length})`}</button>
            <span className="help">Без ключа: {noKey.slice(0, 5).map(nameOf).join(", ")}{noKey.length > 5 ? "…" : ""}</span>
          </div>
        )}
        {keyError && <p className="help !text-danger mt-2">{keyError}</p>}
      </div>

      <div className="card p-5">
        <h2 className="text-[15px] font-semibold">4. Цена и запуск</h2>
        <div className="mt-2 text-[14px] leading-relaxed">
          <div>Статей: <b className="tabular-nums">{articles}</b> по {cores.length} темам × ${perArticle.toFixed(3)} = <b className="tabular-nums">${(articles * perArticle).toFixed(2)}</b></div>
          <div>Новых тем: <b className="tabular-nums">{newTopics}</b> × ${knowUsd.toFixed(3)} (знания темы, один раз) = <b className="tabular-nums">${(newTopics * knowUsd).toFixed(2)}</b></div>
          <div className="mt-1 text-[16px]">Оценка прогона: <b className="tabular-nums">${estimate.toFixed(2)}</b></div>
        </div>
        {tooMany && <p className="help !text-danger mt-2">В одном прогоне — не больше {maxArticles} статей и {maxTopics} тем.</p>}
        <ActionForm action={launchFashionRun} className="mt-3" hidden={{ team: teamId, site: siteId, v: vertical, lang, estimate: estimate.toFixed(4), topics: JSON.stringify(cores.map((c) => ({ core: c, ukKey: picked[c].ukKey.trim(), count: picked[c].count }))) }}>
          <div className="mb-4 flex flex-wrap items-end gap-x-5 gap-y-3 rounded-xl border border-line p-3">
            <label className="flex flex-col gap-1 text-[13px]">
              <span className="text-muted">Идей в статье: от</span>
              <input name="nMin" type="number" min={10} max={30} value={nMin} onChange={(e) => setNMin(Math.floor(Number(e.target.value)) || 0)} className="input !w-[84px]" />
            </label>
            <label className="flex flex-col gap-1 text-[13px]">
              <span className="text-muted">до</span>
              <input name="nMax" type="number" min={10} max={30} value={nMax} onChange={(e) => setNMax(Math.floor(Number(e.target.value)) || 0)} className="input !w-[84px]" />
            </label>
            <label className="flex items-center gap-2 text-[13px]"><input type="checkbox" name="slugYear" /> Год в адресе статьи (…-2027)</label>
            <label className="flex items-center gap-2 text-[13px]"><input type="checkbox" name="autoPublish" checked={autoPub} onChange={(e) => setAutoPub(e.target.checked)} /> Публиковать сразу, как статья готова</label>
            <label className="flex flex-col gap-1 text-[13px]">
              <span className="text-muted">Растянуть даты записей назад, дней</span>
              <input name="spreadDays" type="number" min={0} max={60} defaultValue={0} className="input !w-[84px]" />
            </label>
            <p className="help w-full">Число идей каждой статье выпадает случайно в этих границах; число в заголовке и в тексте всегда равно настоящему. Рубрика ставится по раскладке сайта (страница сайта в генераторе). Адрес — латиницей: главный ключ и короткий хвост, до 60 знаков. {nOk ? "" : "Границы: от 10 до 30, «от» не больше «до»."}</p>
          </div>
          <div className="flex flex-wrap items-end gap-3">
            <label className="flex flex-col gap-1 text-[13px]">
              <span className="text-muted">Потолок расхода прогона, $</span>
              <input name="cap" value={capValue} onChange={(e) => setCap(e.target.value)} inputMode="decimal" className="input !w-[120px]" />
            </label>
            {ready
              ? <SubmitButton className="btn-brand" pendingText="Запускаю…" confirm={`Запустить прогон для ${siteName}?\n\nСтатей: ${articles}\nОценка: $${estimate.toFixed(2)}\nПотолок расхода: $${capValue}\n\nДеньги спишутся с ключа OpenRouter команды. ${autoPub ? "ВНИМАНИЕ: отмечено «публиковать сразу» — каждая готовая статья сама выйдет на сайт (опубликованной записью)." : "На сайт ничего не выгружается: статьи пишутся и остаются на портале."}`}>Запустить прогон на ${estimate.toFixed(2)}</SubmitButton>
              : <button type="button" className="btn-brand opacity-50 cursor-not-allowed" disabled>{cores.length === 0 ? "Отметьте темы" : noKey.length ? "Сначала ключи" : !nOk ? "Поправьте число идей" : "Слишком большой прогон"}</button>}
          </div>
          <p className="help mt-3">
            Потолок по умолчанию — оценка × {capFactor}: если расход дойдёт до него, прогон сам встанет на паузу (продолжить можно кнопкой, подняв потолок). Прогон можно остановить в любой момент; при отказе ключа он встаёт на паузу. Одна статья пишется 4–6 минут, до трёх одновременно.
          </p>
        </ActionForm>
      </div>
    </div>
  );
}
