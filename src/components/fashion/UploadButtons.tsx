"use client";
import { useFormStatus } from "react-dom";

/**
 * Две кнопки одной формы выгрузки прогона: «Выгрузить черновики» (target=draft) и «Опубликовать» (target=publish, с подтверждением).
 * Какая нажата — уходит в поле target самой кнопки.
 */
export function UploadButtons({ siteName, noPost, drafts }: { siteName: string; noPost: number; drafts: number }) {
  const { pending } = useFormStatus();
  return (
    <>
      <button type="submit" name="target" value="draft" className="btn-primary" disabled={pending || noPost === 0}
        onClick={(e) => { if (!window.confirm(`Выгрузить на ${siteName} черновиками статей: ${noPost}?\n\nНа сайт уйдут фото (по 21 файлу на статью) и записи в статусе «черновик». Читателям они не видны.`)) e.preventDefault(); }}>
        {pending ? "Ставлю в очередь…" : `Выгрузить черновики (${noPost})`}
      </button>
      <button type="submit" name="target" value="publish" className="btn-brand" disabled={pending || drafts + noPost === 0}
        onClick={(e) => { if (!window.confirm(`ОПУБЛИКОВАТЬ статьи на ${siteName}?\n\nЧерновиков на сайте: ${drafts}\nЕщё не выгружено: ${noPost}\n\nСтатьи станут видны читателям и поисковикам.`)) e.preventDefault(); }}>
        Опубликовать ({drafts + noPost})
      </button>
    </>
  );
}
