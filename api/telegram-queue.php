<?php
require_once __DIR__ . '/telegram.php';

header('Cache-Control: no-store');
if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    header('Allow: POST');
    jsonResponse(['ok' => false], 405);
}
$secret = envValue('TELEGRAM_QUEUE_SECRET');
if ($secret === '' || !hash_equals($secret, $_SERVER['HTTP_X_TELEGRAM_QUEUE_SECRET'] ?? '')) {
    jsonResponse(['ok' => false], 403);
}

$raw = file_get_contents('php://input', false, null, 0, 4097);
if ($raw === false || strlen($raw) > 4096) jsonResponse(['ok' => false], 413);
$input = json_decode($raw, true);
$action = $input['action'] ?? null;

try {
    if ($action === 'claim') {
        jsonResponse(telegramState(function (&$state) {
            $batch = telegramClaimNotifications($state, time());
            if (($state['webhook_setup']['status'] ?? '') === 'pending') {
                $batch['webhook_setup'] = $state['webhook_setup'];
            }
            return $batch;
        }));
    }

    $id = $input['id'] ?? null;
    if ($action === 'webhook_result' && is_string($id) && preg_match('/\A[a-f0-9]{32}\z/', $id)
        && is_int($input['code'] ?? null)) {
        telegramState(function (&$state) use ($id, $input) {
            if (($state['webhook_setup']['id'] ?? null) === $id) {
                $state['webhook_setup']['status'] = $input['code'] === 200 ? 'registered' : 'failed';
                $state['webhook_setup']['code'] = $input['code'];
            }
        });
        jsonResponse(['ok' => true]);
    }
    $lease = $input['lease'] ?? null;
    if ($action === 'ack' && is_string($id) && preg_match('/\A[a-f0-9]{32}\z/', $id)
        && is_string($lease) && preg_match('/\A[a-f0-9]{32}\z/', $lease)) {
        telegramState(function (&$state) use ($id, $lease) {
            if (($state['notifications'][$id]['lease'] ?? null) === $lease) {
                unset($state['notifications'][$id]);
            }
        });
        jsonResponse(['ok' => true]);
    }

    jsonResponse(['ok' => false], 400);
} catch (Throwable $e) {
    error_log('Telegram queue unavailable');
    jsonResponse(['ok' => false], 503);
}
