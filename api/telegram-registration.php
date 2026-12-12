<?php
require_once __DIR__ . '/telegram.php';

function registerTelegramWebhook(bool $useQueue = false): array
{
    foreach (['TELEGRAM_BOT_TOKEN', 'TELEGRAM_WEBHOOK_SECRET', 'TELEGRAM_ADMIN_PASSWORD_HASH'] as $key) {
        if (envValue($key) === '') {
            return ['ok' => false, 'message' => "В настройках сайта отсутствует $key."];
        }
    }

    $siteUrl = rtrim(envValue('TELEGRAM_SITE_URL'), '/');
    $webhookUrl = envValue('TELEGRAM_WEBHOOK_URL', $siteUrl . '/api/telegram-webhook.php');
    foreach (['TELEGRAM_SITE_URL' => $siteUrl, 'TELEGRAM_WEBHOOK_URL' => $webhookUrl] as $key => $url) {
        if (!filter_var($url, FILTER_VALIDATE_URL) || parse_url($url, PHP_URL_SCHEME) !== 'https') {
            return ['ok' => false, 'message' => "$key должен содержать корректный HTTPS-адрес."];
        }
    }

    try {
        if ($useQueue && envValue('TELEGRAM_QUEUE_SECRET') !== '') {
            telegramState(static function (&$state) use ($webhookUrl) {
                $state['webhook_setup'] = ['id' => bin2hex(random_bytes(16)), 'url' => $webhookUrl, 'status' => 'pending'];
            });
            return ['ok' => true, 'message' => 'Запрос сохранён. Worker обработает его при следующем запуске. Обновите страницу через минуту.'];
        }
        telegramState(static function (&$state) {});
        $result = telegramRequest('setWebhook', [
            'url' => $webhookUrl,
            'secret_token' => envValue('TELEGRAM_WEBHOOK_SECRET'),
            'allowed_updates' => ['message'],
            'max_connections' => 1,
        ]);
    } catch (Throwable $e) {
        error_log('Telegram webhook setup unavailable');
        return ['ok' => false, 'message' => 'Не удалось подготовить webhook. Проверьте журнал PHP на хостинге.'];
    }

    if (empty($result['ok'])) {
        $code = (int)($result['error_code'] ?? 0);
        $details = match ($code) {
            401 => 'Проверьте токен бота.',
            403 => 'Проверьте токен бота и совпадение TELEGRAM_RELAY_SECRET на сайте и в Worker.',
            404, 405 => 'Проверьте TELEGRAM_RELAY_URL и публикацию Worker.',
            0 => 'Проверьте доступность Worker с хостинга и журнал PHP.',
            default => "Код ошибки $code. Проверьте журнал PHP на хостинге.",
        };
        return ['ok' => false, 'message' => "Не удалось зарегистрировать webhook. $details"];
    }

    return ['ok' => true, 'message' => 'Webhook зарегистрирован. Откройте бота и отправьте /start.'];
}

function telegramWebhookSetupStatus(): ?array
{
    if (envValue('TELEGRAM_QUEUE_SECRET') === '') return null;
    try {
        return telegramState(static function (&$state) {
            $setup = $state['webhook_setup'] ?? [];
            return match ($setup['status'] ?? '') {
                'pending' => ['ok' => true, 'message' => 'Ожидается запуск Worker. Если статус не меняется, проверьте Cron Trigger и совпадение TELEGRAM_QUEUE_SECRET.'],
                'registered' => ['ok' => true, 'message' => 'Webhook зарегистрирован. Откройте бота и отправьте /start.'],
                'failed' => ['ok' => false, 'message' => 'Telegram отклонил регистрацию. Код ошибки ' . (int)$setup['code'] . '.'],
                default => null,
            };
        });
    } catch (Throwable $e) {
        error_log('Telegram webhook setup status unavailable');
        return ['ok' => false, 'message' => 'Статус настройки недоступен. Проверьте журнал PHP.'];
    }
}
