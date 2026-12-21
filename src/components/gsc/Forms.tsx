"use client";
import { useState } from "react";
import { ActionForm } from "@/components/ActionForm";
import { SubmitButton } from "@/components/ui/SubmitButton";
import { addIndexKeyAction, addScAccessAction, addScServiceAccount, addSitemapAction, requestRecrawlAction, saveOAuthClientAction, updateScSite } from "@/actions/gsc";
import { RECRAWL_DEFAULT, RECRAWL_MAX } from "@/lib/gsc/types";

/** Формы вкладки Search Console (клиентские: сообщение об ошибке/успехе остаётся на месте). */

export function RecrawlForm({ siteId, notIndexed }: { siteId: string; notIndexed: number }) {
  const [own, setOwn] = useState(false);
  return (
    <ActionForm action={requestRecrawlAction} hidden={{ siteId }} className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={`tab ${!own ? "active" : ""}`} onClick={() => setOwn(false)}>Не проиндексированные ({notIndexed})</button>
        <button type="button" className={`tab ${own ? "active" : ""}`} onClick={() => setOwn(true)}>Свой список адресов</button>
      </div>
      {own ? (
        <textarea name="urls" rows={6} className="input font-mono text-[12.5px]" placeholder={"https://site.com/post-1/\nhttps://site.com/post-2/"} />
      ) : (
        <label className="flex items-center gap-2 text-[14px]">
          Сколько адресов отправить
          <input name="max" type="number" min={1} max={RECRAWL_MAX} defaultValue={Math.min(RECRAWL_DEFAULT, Math.max(1, notIndexed))} className="input !w-24 !py-1.5" />
          <span className="help">сначала свежие, до {RECRAWL_MAX}</span>
        </label>
      )}
      <SubmitButton pendingText="Ставим…">Отправить на переобход</SubmitButton>
    </ActionForm>
  );
}

export function SiteSettingsForm({ site }: { site: { id: string; displayName: string; tags: string[]; countries: string[]; host: string } }) {
  return (
    <ActionForm action={updateScSite} hidden={{ id: site.id }} className="space-y-3 max-w-xl">
      <label className="block"><span className="text-[13px] font-semibold">Название в кабинете</span><input name="displayName" defaultValue={site.displayName} placeholder={site.host} className="input mt-1" /></label>
      <label className="block"><span className="text-[13px] font-semibold">Метки</span><input name="tags" defaultValue={site.tags.join(", ")} placeholder="мода, Zewex, США" className="input mt-1" /><span className="help">Через запятую. По меткам фильтруется обзор, считается трафик на вкладке «Метки» и выдаётся доступ сотрудникам.</span></label>
      <label className="block"><span className="text-[13px] font-semibold">Целевые страны</span><input name="countries" defaultValue={site.countries.join(", ")} placeholder="US, CA, GB" className="input mt-1" /><span className="help">Двухбуквенные коды через запятую — для вкладки «Страны».</span></label>
      <SubmitButton pendingText="Сохраняем…">Сохранить</SubmitButton>
    </ActionForm>
  );
}

export function AddSitemapForm({ siteId, placeholder }: { siteId: string; placeholder: string }) {
  return (
    <ActionForm action={addSitemapAction} hidden={{ siteId }} className="flex flex-wrap items-start gap-2">
      <input name="url" required className="input !w-96 !py-1.5" placeholder={placeholder} />
      <SubmitButton className="btn-primary btn-sm" pendingText="…">Добавить карту</SubmitButton>
    </ActionForm>
  );
}

export function IndexKeyForm() {
  const [open, setOpen] = useState(false);
  if (!open) return <button type="button" className="btn-ghost btn-sm" onClick={() => setOpen(true)}>Добавить ключ Indexing API</button>;
  return (
    <div className="rounded-xl border border-line bg-surface-2/60 p-4">
      <p className="help">Google Cloud → IAM → Service accounts → создать → Keys → Add key → JSON. В проекте включите «Web Search Indexing API». Почту сервисного аккаунта добавьте в Search Console каждого сайта как <b>Владельца</b> (Настройки → Пользователи и разрешения).</p>
      <ActionForm action={addIndexKeyAction} className="mt-3 space-y-3">
        <textarea name="json" required rows={5} className="input font-mono text-[12px]" placeholder='{"type": "service_account", "client_email": "...", "private_key": "..."}' />
        <label className="flex items-center gap-2 text-[14px]">Адресов в сутки <input name="quota" type="number" min={1} defaultValue={200} className="input !w-24 !py-1.5" /> <span className="help">у Google по умолчанию 200</span></label>
        <div className="flex gap-2"><SubmitButton pendingText="Проверяем…">Добавить</SubmitButton><button type="button" className="btn-ghost" onClick={() => setOpen(false)}>Отмена</button></div>
      </ActionForm>
    </div>
  );
}

export function ScServiceForm() {
  const [open, setOpen] = useState(false);
  if (!open) return <button type="button" className="btn-ghost btn-sm" onClick={() => setOpen(true)}>Подключить сервисный аккаунт</button>;
  return (
    <div className="rounded-xl border border-line bg-surface-2/60 p-4">
      <p className="text-[14px] font-semibold">Сервисный аккаунт Google Cloud</p>
      <p className="help mt-1">Если не хочется входить личным Google-аккаунтом: создайте сервисный аккаунт, скачайте ключ JSON и добавьте его почту пользователем в Search Console каждого сайта (Настройки → Пользователи и разрешения).</p>
      <ActionForm action={addScServiceAccount} className="mt-3 space-y-3">
        <input name="label" className="input" placeholder="Название (например, «Ключ для Search Console»)" />
        <textarea name="json" required rows={5} className="input font-mono text-[12px]" placeholder='{"type": "service_account", "client_email": "...", "private_key": "..."}' />
        <div className="flex gap-2"><SubmitButton pendingText="Проверяем…">Подключить</SubmitButton><button type="button" className="btn-ghost" onClick={() => setOpen(false)}>Отмена</button></div>
      </ActionForm>
    </div>
  );
}

export function AccessForm({ users, sites, tags }: { users: Array<{ id: string; name: string; email: string }>; sites: Array<{ id: string; name: string }>; tags: string[] }) {
  return (
    <ActionForm action={addScAccessAction} className="flex flex-wrap items-start gap-2">
      <select name="userId" required className="input !w-auto !py-1.5" defaultValue="">
        <option value="" disabled>Сотрудник…</option>
        {users.map((u) => <option key={u.id} value={u.id}>{u.name} ({u.email})</option>)}
      </select>
      <select name="target" required className="input !w-auto !py-1.5" defaultValue="">
        <option value="" disabled>Сайт или метка…</option>
        {tags.length > 0 && <optgroup label="Все сайты с меткой">{tags.map((t) => <option key={t} value={`tag:${t}`}>метка «{t}»</option>)}</optgroup>}
        <optgroup label="Один сайт">{sites.map((s) => <option key={s.id} value={`site:${s.id}`}>{s.name}</option>)}</optgroup>
      </select>
      <SubmitButton className="btn-primary btn-sm" pendingText="…">Выдать доступ</SubmitButton>
    </ActionForm>
  );
}

/** Загрузка JSON-файла OAuth-клиента Google (client_secret_….json). Сохранённый секрет не показывается. */
export function OAuthClientForm({ redirectUri, saved }: { redirectUri: string; saved: boolean }) {
  const [open, setOpen] = useState(!saved);
  if (!open) return <button type="button" className="btn-ghost btn-sm" onClick={() => setOpen(true)}>Загрузить другой файл</button>;
  return (
    <ActionForm action={saveOAuthClientAction} className="space-y-3 max-w-2xl">
      <label className="block">
        <span className="text-[13px] font-semibold">JSON-файл приложения Google</span>
        <input name="file" type="file" accept=".json,application/json" required className="mt-1 block w-full text-[14px] file:mr-3 file:rounded-full file:border file:border-line file:bg-surface file:px-4 file:py-1.5 file:text-[13px] file:font-semibold hover:file:border-ink/40" />
        <span className="help">Файл <b>client_secret_….json</b> из «Загрузок» (Google Cloud → Google Auth Platform → Clients → Download JSON). Хранится зашифрованным.</span>
      </label>
      <p className="help">Адрес возврата в Google Cloud должен быть: <code className="select-all">{redirectUri}</code></p>
      <div className="flex gap-2"><SubmitButton pendingText="Загружаем…">Загрузить</SubmitButton>{saved && <button type="button" className="btn-ghost" onClick={() => setOpen(false)}>Отмена</button>}</div>
    </ActionForm>
  );
}
