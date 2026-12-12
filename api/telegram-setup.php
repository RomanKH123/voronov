<?php
// Run on the server after deploying: php api/telegram-setup.php
if (PHP_SAPI !== 'cli') { http_response_code(404); exit; }
require_once __DIR__ . '/telegram-registration.php';
$result = registerTelegramWebhook();
if (!$result['ok']) { fwrite(STDERR, $result['message'] . PHP_EOL); exit(1); }
echo "Webhook registered. Open the bot and send /start to sign in.\n";
