"use client";

/** Страница сбоя внутри портала: по-русски и с кнопкой повтора вместо белого экрана «Application error». */
export default function AppError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="mx-auto max-w-xl py-16 flex flex-col gap-4">
      <h1 className="h1">Страница не открылась</h1>
      <p className="text-[16px] text-ink-2">Сервер сейчас занят или перезапускается после обновления. Обычно это проходит за минуту. Ваши данные на месте.</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn-primary" onClick={() => reset()}>Попробовать ещё раз</button>
        <a href="/" className="btn-ghost">На главную</a>
      </div>
      {error.digest && <p className="help">Код для администратора: {error.digest}</p>}
    </div>
  );
}
