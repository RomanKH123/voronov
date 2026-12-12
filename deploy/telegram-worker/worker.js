const methods = new Set(['getMe', 'sendMessage', 'deleteMessage', 'setWebhook']);
const limit = 65536;
const reply = (data, status = 200) => new Response(JSON.stringify(data), {
    status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }
});

async function sameSecret(actual, expected) {
    if (!actual || !expected || actual.length > 512) return false;
    const encoder = new TextEncoder();
    const [a, b] = await Promise.all([actual, expected].map(value => crypto.subtle.digest('SHA-256', encoder.encode(value))));
    const left = new Uint8Array(a), right = new Uint8Array(b);
    let difference = 0;
    for (let i = 0; i < left.length; i++) difference |= left[i] ^ right[i];
    return difference === 0;
}

async function readBody(request) {
    if (Number(request.headers.get('Content-Length')) > limit) throw new RangeError('Body too large');
    if (!request.body) return '';
    const reader = request.body.getReader();
    const chunks = [];
    let size = 0;
    while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > limit) { await reader.cancel(); throw new RangeError('Body too large'); }
        chunks.push(value);
    }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
    return new TextDecoder().decode(bytes);
}

async function forward(url, body, headers = {}, timeout = 4000) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeout);
    try {
        const response = await fetch(url, {
            method: 'POST', body, headers: { 'Content-Type': 'application/json', ...headers },
            redirect: 'manual', signal: controller.signal
        });
        if (response.status >= 300 && response.status < 400) return reply({ ok: false }, 502);
        const data = await response.json();
        return reply(data, response.status);
    } catch {
        // No URLs, message bodies or tokens in logs and error responses.
        return reply({ ok: false }, 502);
    } finally { clearTimeout(timer); }
}

async function queueRequest(env, action) {
    const url = new URL('/api/telegram-queue.php', env.TELEGRAM_SITE_URL);
    if (url.protocol !== 'https:') throw new Error('Telegram queue requires HTTPS');
    const response = await forward(url.href, JSON.stringify(action),
        { 'X-Telegram-Queue-Secret': env.TELEGRAM_QUEUE_SECRET }, 8000);
    const data = await response.json();
    if (!response.ok || data.ok !== true) throw new Error('Telegram queue request failed');
    return data;
}

export default {
    async scheduled(_controller, env) {
        if (!env.TELEGRAM_QUEUE_SECRET) return;
        if (!env.TELEGRAM_BOT_TOKEN) throw new Error('Missing Telegram bot token');

        const { lease, jobs, webhook_setup: setup } = await queueRequest(env, { action: 'claim' });
        let failed = false;
        if (setup) {
            try {
                if (!env.TELEGRAM_WEBHOOK_SECRET) throw new Error('Missing webhook secret');
                const response = await forward(
                    `https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/setWebhook`,
                    JSON.stringify({
                        url: setup.url, secret_token: env.TELEGRAM_WEBHOOK_SECRET,
                        allowed_updates: ['message'], max_connections: 1
                    })
                );
                const result = await response.json();
                if (response.status === 429 || response.status >= 500) throw new Error('Telegram unavailable');
                await queueRequest(env, {
                    action: 'webhook_result', id: setup.id,
                    code: result.ok === true ? 200 : (result.error_code || response.status || 500)
                });
            } catch {
                failed = true;
            }
        }
        for (const { id, payload } of jobs) {
            try {
                const response = await forward(
                    `https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`,
                    JSON.stringify(payload)
                );
                const result = await response.json();
                if (response.status === 429 || result.error_code === 429) {
                    failed = true;
                    break;
                }
                // Telegram permanently rejects delivery when the recipient blocks the bot.
                if (result.ok !== true && result.error_code !== 403) {
                    failed = true;
                    continue;
                }
                await queueRequest(env, { action: 'ack', id, lease });
            } catch {
                failed = true;
            }
        }
        if (failed) throw new Error('Telegram notifications will be retried; webhook setup may also be pending');
    },

    async fetch(request, env) {
        const path = new URL(request.url).pathname;
        if (!['/api', '/webhook'].includes(path)) return reply({ ok: false }, 404);
        if (request.method !== 'POST') return reply({ ok: false }, 405);
        const webhook = path === '/webhook';
        const secret = webhook ? env.TELEGRAM_WEBHOOK_SECRET : env.TELEGRAM_RELAY_SECRET;
        const header = webhook ? 'X-Telegram-Bot-Api-Secret-Token' : 'X-Relay-Secret';
        if (!await sameSecret(request.headers.get(header), secret)) return reply({ ok: false }, 403);
        let raw, data;
        try { raw = await readBody(request); data = JSON.parse(raw); }
        catch (error) { return reply({ ok: false }, error instanceof RangeError ? 413 : 400); }
        if (!data || typeof data !== 'object' || Array.isArray(data)) return reply({ ok: false }, 400);
        if (webhook) {
            if (!Number.isInteger(data.update_id)) return reply({ ok: false }, 400);
            let site;
            try { site = new URL(env.TELEGRAM_SITE_URL); } catch { return reply({ ok: false }, 503); }
            if (site.protocol !== 'https:') return reply({ ok: false }, 503);
            const headers = { 'X-Telegram-Bot-Api-Secret-Token': secret };
            const useQueue = env.TELEGRAM_QUEUE_SECRET && env.TELEGRAM_BOT_TOKEN;
            if (useQueue) headers['X-Telegram-Queue-Secret'] = env.TELEGRAM_QUEUE_SECRET;
            const response = await forward(new URL('/api/telegram-webhook.php', site).href, raw, headers, 20000);
            if (!useQueue || !response.ok) return response;
            const { bot_reply: botReply } = await response.json();
            if (botReply) {
                const { delete_message_id: messageId, ...message } = botReply;
                const api = `https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/`;
                if (messageId !== null) {
                    await forward(api + 'deleteMessage', JSON.stringify({ chat_id: message.chat_id, message_id: messageId }));
                }
                const sent = await forward(api + 'sendMessage', JSON.stringify(message));
                if (!sent.ok) return reply({ ok: false }, 502);
            }
            return reply({ ok: true });
        }
        if (!methods.has(data.method) || !data.payload || typeof data.payload !== 'object' || Array.isArray(data.payload)) return reply({ ok: false }, 400);
        if (!env.TELEGRAM_BOT_TOKEN) return reply({ ok: false }, 503);
        return forward(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/${data.method}`, JSON.stringify(data.payload));
    }
};
