# Telegram через Cloudflare Workers

`worker.js` — готовый JS-скрипт для облачного Worker. VPS и PHP на промежуточном сервере не нужны.

```
Сайт → Worker /api → Telegram
Telegram → Worker /webhook → сайт /api/telegram-webhook.php
```

## Размещение через Cloudflare

1. В аккаунте Cloudflare откройте Workers & Pages, создайте Worker и вставьте содержимое `worker.js` в редактор. Опубликуйте его.
2. В настройках Worker добавьте три переменные типа **Secret**, скопировав соответствующие значения из приватного `.env` сайта: `TELEGRAM_BOT_TOKEN`, `TELEGRAM_RELAY_SECRET`, `TELEGRAM_WEBHOOK_SECRET`. Не вставляйте токен в исходный JS. В Cloudflare секреты доступны скрипту через объект `env`; обычный файл `.env` туда не загружается.
3. Добавьте обычную переменную `TELEGRAM_SITE_URL` со значением `https://voronov-art.ru`. Примените изменения.
4. Возьмите адрес опубликованного Worker. В `.env` основного сайта укажите:

```dotenv
TELEGRAM_RELAY_URL=https://YOUR-WORKER.workers.dev/api
TELEGRAM_WEBHOOK_URL=https://YOUR-WORKER.workers.dev/webhook
```

5. Загрузите обновлённые файлы сайта и приватный `.env` на хостинг. Войдите в `/admin/` и нажмите **Настроить Telegram**. Результат регистрации webhook появится рядом с кнопкой. Для запуска из терминала доступна команда `php api/telegram-setup.php`.
6. В личном чате с `@voronov_art_bot` отправьте `/start`, затем логин и пароль. После успешного входа отправьте тестовую заявку с сайта.

Если работаете через CLI, в этой папке подготовлен `wrangler.jsonc`. Секреты задаются командами `npx wrangler secret put TELEGRAM_BOT_TOKEN`, `npx wrangler secret put TELEGRAM_RELAY_SECRET` и `npx wrangler secret put TELEGRAM_WEBHOOK_SECRET`; публикация — `npx wrangler deploy`.

Worker проверяет секреты в обоих направлениях, разрешает только нужные API-методы и пересылает webhook исключительно на настроенный сайт. Логин и пароль обрабатываются на основном сайте; на Worker они не сохраняются. Логи Worker отключены в CLI-конфигурации; при размещении через панель не включайте запись тел запросов. Доступность выбранного домена Worker нужно проверить именно с хостинга сайта: этот вариант зависит от доступности Cloudflare. При необходимости подключите доступный собственный домен к Worker.

## Очередь уведомлений о заявках

1. Загрузите обновлённый каталог `api/` на хостинг. Очередь использует существующее защищённое хранилище `.private/`.
2. Сгенерируйте отдельный секрет командой `php -r "echo bin2hex(random_bytes(32)), PHP_EOL;"`. Добавьте его под именем `TELEGRAM_QUEUE_SECRET` в секреты действующего Worker и в приватный `.env` сайта.
3. Опубликуйте обновлённый Worker. Wrangler применит расписание из `wrangler.jsonc`. При публикации через панель Cloudflare добавьте Cron Trigger `* * * * *`. Сохраните действующие секреты и URL Worker.
4. Войдите в `/admin/` и нажмите **Настроить Telegram**. При заданном `TELEGRAM_QUEUE_SECRET` Worker сам зарегистрирует webhook. Через минуту обновите админку, чтобы увидеть результат, затем проверьте `/start` и отправьте тестовую заявку. Worker забирает уведомления раз в минуту. При временной ошибке доставка повторяется через пять минут. Если Telegram принял сообщение, а подтверждение для очереди потерялось, возможен повтор.

Worker получает идентификатор чата, типовой текст и ссылку на админку. Существующий webhook обслуживает команды бота. Заявки, сохранённые до включения очереди, остаются в админке.

При пустом `TELEGRAM_QUEUE_SECRET` уведомления отправляются синхронно. Для прямого соединения очистите также `TELEGRAM_RELAY_URL` и `TELEGRAM_WEBHOOK_URL`, затем снова выполните настройку webhook.

Документация: [обработчик Worker](https://developers.cloudflare.com/workers/runtime-apis/handlers/fetch/), [секреты](https://developers.cloudflare.com/workers/configuration/secrets/).
