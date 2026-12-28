/**
 * Fashion генератор: допуск темы к публикации (28.12.2026, слово владельца после пробного прогона 26.12.2026, где в статью
 * «Нюдовий манікюр» попали фото не по теме: «если не можем обеспечить качественно — лучше не делать»).
 * Правило: статьи темы выходят на сайт опубликованными только после того, как человек посмотрел фото хотя бы одной статьи этой темы
 * (лист фото на странице прогона) и нажал «Допустить тему». До этого статья темы выгружается только черновиком, даже если у прогона
 * стоит «публиковать сразу» или нажата «Опубликовать»: проверка стоит в самой выгрузке (publish.ts: publishOne), мимо неё не пройти.
 * Уже опубликованные и запланированные записи допуск не затрагивает (повторная выгрузка их не снимает).
 * Допуск хранится в настройке темы (FashionTopicConfig.photosOkAt / photosOkById): один на тему у команды, для всех сайтов.
 * Выключатель: FASHION_GATE=on в .env (без него публикация работает как раньше).
 */
import { prisma } from "@/lib/db";

export const GATE_ON = process.env.FASHION_GATE === "on";

/** Можно ли публиковать статьи темы: выключатель снят или тема допущена. */
export async function topicAllowed(teamId: string, vertical: string, core: string): Promise<boolean> {
  if (!GATE_ON) return true;
  const row = await prisma.fashionTopicConfig.findUnique({ where: { teamId_vertical_core: { teamId, vertical, core } }, select: { photosOkAt: true } });
  return !!row?.photosOkAt;
}

/**
 * Допускает тему и отпускает её статьи, которые ждали допуска: черновики на сайте, у которых просили публикацию, встают в очередь
 * выгрузки (черновик только меняет статус; дата записи в будущем — «запланировано»). Возвращает, сколько статей отпущено.
 */
export async function allowTopic(p: { teamId: string; vertical: string; core: string; userId: string }): Promise<number> {
  await prisma.fashionTopicConfig.update({ where: { teamId_vertical_core: { teamId: p.teamId, vertical: p.vertical, core: p.core } }, data: { photosOkAt: new Date(), photosOkById: p.userId } });
  const n = await prisma.fashionArticle.updateMany({
    where: { teamId: p.teamId, vertical: p.vertical, core: p.core, status: "done", siteId: { not: null }, pubState: "draft", pubTarget: "publish" },
    data: { pubState: "queued", pubError: null, pubAttempts: 0, pubRetryAt: null },
  });
  return n.count;
}

/** Снимает допуск: новые статьи темы снова выходят только черновиками. Уже опубликованное не трогает. */
export async function disallowTopic(p: { teamId: string; vertical: string; core: string }): Promise<void> {
  await prisma.fashionTopicConfig.update({ where: { teamId_vertical_core: { teamId: p.teamId, vertical: p.vertical, core: p.core } }, data: { photosOkAt: null, photosOkById: null } });
}
