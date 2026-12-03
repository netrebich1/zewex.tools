# Доходы: как подключить Ezoic и Google AdSense

Вкладка «Доходы» в таблице команды показывает доход сайтов, RPM и динамику. Портал сам забирает цифры каждые 6 часов.
Всё подключается в портале: **Заливка в Pinterest → Настройки** (`https://zewex.tools/pinterest/uploader/settings`), карточки «Доходы: …». Карточки видит только главный администратор.

Доход сайта попадает на вкладку той команды, чей это сайт в портале, — из какого бы аккаунта он ни пришёл. Сайты общей команды WexOra из аккаунтов Ярослава и Никиты складываются на вкладке «Доходы WexOra».

## Ezoic — добавить аккаунт

1. Войдите в нужный аккаунт Ezoic и откройте https://pubdash.ezoic.com/settings/api (в меню: Settings → API).
2. В блоке «API Services» переключатель **Big Data Analytics** должен быть ON. Если OFF — включите.
3. В блоке «Your API key» нажмите значок копирования справа от точек. Ключ создавать не нужно. **Regenerate не нажимать** — старый ключ перестанет работать.
4. В портале в карточке «Доходы: аккаунты Ezoic и AdSense по командам» у своей команды впишите название (например, «Ezoic Никита»), вставьте ключ и нажмите «Добавить Ezoic».
5. Второй аккаунт Ezoic: выйти из первого, войти во второй, повторить шаги 1–4.

## Google AdSense — добавить аккаунт

Разовая настройка Google Cloud уже сделана (03.12.2026, см. ниже), повторять её не нужно. Чтобы добавить аккаунт AdSense:

1. В портале в той же карточке у своей команды нажмите **«Подключить AdSense (вход через Google)»**.
2. Выберите Google-аккаунт, на котором открыт AdSense.
3. На экране «Google hasn't verified this app» нажмите **Advanced → Go to Zewex Tools (unsafe)**. Это нормально для своего приложения.
4. Нажмите **Разрешить** (доступ только на чтение отчётов).
5. Второй аккаунт AdSense: нажать кнопку ещё раз и выбрать другой Google-аккаунт.

Первый сбор начинается в течение 10 минут. AdSense не отдаёт визиты, поэтому у его строк только «RPM страницы» (доход на 1000 просмотров).

## Как была сделана разовая настройка Google Cloud (для справки)

Google-аккаунт Ярослава, проект **My First Project** (`wise-weaver-432900-c6`) — новый проект создать не дал лимит проектов, взят пустой существующий. Скриншоты шагов — в папке `adsense-setup/`.

| Шаг | Что сделано | Скриншот |
|---|---|---|
| 1 | https://console.cloud.google.com/apis/library/adsense.googleapis.com → Enable (AdSense Management API) | `01`, `02` |
| 2 | https://console.cloud.google.com/auth/overview → Get started: App name «Zewex Tools», почта поддержки | `03`, `04` |
| 3 | Audience → External | `05` |
| 4 | Contact Information → почта; Finish → галочка согласия с User Data Policy → Create | `06`, `07` |
| 5 | https://console.cloud.google.com/auth/clients → Create client → Web application, имя «Zewex Tools portal», Authorized redirect URI `https://zewex.tools/api/revenue/oauth/callback` → Create | `08` |
| 6 | Client ID и Client secret из окна «OAuth client created» вставлены в портал, карточка «Доходы: Google AdSense — разовая настройка» | — |
| 7 | https://console.cloud.google.com/auth/branding → Application home page `https://zewex.tools`, privacy policy `https://zewex.tools/privacy`, Authorized domain `zewex.tools` → Save | `10` |
| 8 | https://console.cloud.google.com/auth/audience → Publish app → Confirm (иначе доступ слетает каждые 7 дней) | `09`, `11` |

Если клиент придётся создавать заново (потерян секрет): шаг 5, затем шаг 6. Секрет Google показывает только в момент создания.

## Если что-то не работает

- В карточке у аккаунта красным написана ошибка последнего сбора. «Google отозвал доступ» — нажмите «Подключить AdSense» ещё раз тем же Google-аккаунтом.
- «У Google-аккаунта нет аккаунта AdSense» — вошли не тем аккаунтом Google.
- Сайт есть в сети, а на вкладке его нет: сбор идёт раз в 6 часов; сайт без дохода за 75 дней не показывается.
- Разработчику: код `src/lib/projects/revenue.ts`, журнал воркера — строки `revenue`.
