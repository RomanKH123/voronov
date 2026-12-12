import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const source = await readFile(new URL('../deploy/telegram-worker/worker.js', import.meta.url), 'utf8');
const { default: worker } = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));
const env = { TELEGRAM_BOT_TOKEN: 'test-token', TELEGRAM_RELAY_SECRET: 'relay-secret', TELEGRAM_WEBHOOK_SECRET: 'webhook-secret', TELEGRAM_SITE_URL: 'https://site.example' };
let forwarded = [];
globalThis.fetch = async (url, options) => { forwarded.push({url, options}); return Response.json({ok:true}); };
const call = (path, body, header = 'X-Relay-Secret', secret = 'relay-secret') => worker.fetch(new Request('https://worker.example' + path, {method:'POST', headers: {[header]:secret}, body:typeof body === 'string' ? body : JSON.stringify(body)}), env);
assert.equal((await call('/api', {method:'getMe', payload:{}}, 'X-Relay-Secret', 'wrong')).status, 403);
assert.equal(forwarded.length, 0);
assert.equal((await call('/api', {method:'getMe', payload:{}})).status, 200);
assert.equal(forwarded[0].url, 'https://api.telegram.org/bottest-token/getMe');
assert.equal((await call('/api', {method:'deleteWebhook', payload:{}})).status, 400);
assert.equal((await call('/api', '{')).status, 400);
assert.equal((await call('/api', 'x'.repeat(65537))).status, 413);
assert.equal((await call('/webhook', {update_id:1}, 'X-Telegram-Bot-Api-Secret-Token', 'webhook-secret')).status, 200);
assert.equal(forwarded[1].url, 'https://site.example/api/telegram-webhook.php');
assert.equal(forwarded[1].options.headers['X-Telegram-Bot-Api-Secret-Token'], 'webhook-secret');
assert.equal(forwarded[1].options.redirect, 'manual');
assert.equal((await call('/missing', {})).status, 404);
globalThis.fetch = async () => new Response('', {status:302, headers:{Location:'https://other.example'}});
assert.equal((await call('/api', {method:'getMe', payload:{}})).status, 502);
globalThis.fetch = async () => { throw new Error('network unavailable'); };
assert.equal((await call('/api', {method:'getMe', payload:{}})).status, 502);
console.log('PASS: Worker authentication, API allowlist, payload limits, fixed webhook destination, redirect rejection and network failure');

const queueEnv = { ...env, TELEGRAM_QUEUE_SECRET: 'queue-secret' };
const payload = { chat_id: '123', text: 'New lead' };
const calls = [];
let telegramStatus = 200;
globalThis.fetch = async (url, options) => {
    const body = JSON.parse(options.body);
    calls.push({ url, body });
    if (url.startsWith('https://api.telegram.org/')) {
        return Response.json({ ok: telegramStatus === 200 }, { status: telegramStatus });
    }
    assert.equal(url, 'https://site.example/api/telegram-queue.php');
    assert.equal(options.headers['X-Telegram-Queue-Secret'], 'queue-secret');
    if (body.action === 'claim') return Response.json({ ok: true, lease: 'lease', jobs: [{ id: 'job', payload }] });
    return Response.json({ ok: true });
};
await worker.scheduled(null, queueEnv);
assert.deepEqual(calls.map(call => call.body), [
    { action: 'claim' }, payload, { action: 'ack', id: 'job', lease: 'lease' }
]);
calls.length = 0;
telegramStatus = 502;
await assert.rejects(worker.scheduled(null, queueEnv), /will be retried/);
assert.deepEqual(calls.map(call => call.body), [{ action: 'claim' }, payload]);
console.log('PASS: scheduled Worker acknowledges successful sends and leaves failed sends for retry');

const setupUrl = 'https://worker.example/webhook';
const setupCalls = [];
globalThis.fetch = async (url, options) => {
    const body = JSON.parse(options.body);
    setupCalls.push({ url, body });
    if (body.action === 'claim') {
        return Response.json({ ok: true, jobs: [], webhook_setup: { id: 'setup-id', url: setupUrl } });
    }
    return Response.json({ ok: true });
};
await worker.scheduled(null, queueEnv);
assert.equal(setupCalls[1].url, 'https://api.telegram.org/bottest-token/setWebhook');
assert.equal(setupCalls[1].body.url, setupUrl);
assert.equal(setupCalls[1].body.secret_token, env.TELEGRAM_WEBHOOK_SECRET);
assert.deepEqual(setupCalls[2].body, { action: 'webhook_result', id: 'setup-id', code: 200 });

const replyCalls = [];
globalThis.fetch = async (url, options) => {
    replyCalls.push(url);
    if (url.startsWith('https://site.example/')) {
        assert.equal(options.headers['X-Telegram-Queue-Secret'], 'queue-secret');
        return Response.json({ ok: true, bot_reply: { chat_id: '123', text: 'Ready', delete_message_id: 42 } });
    }
    return Response.json({ ok: true });
};
const webhookResponse = await worker.fetch(new Request(setupUrl, {
    method: 'POST',
    headers: { 'X-Telegram-Bot-Api-Secret-Token': env.TELEGRAM_WEBHOOK_SECRET },
    body: JSON.stringify({ update_id: 2 }),
}), queueEnv);
assert.deepEqual(await webhookResponse.json(), { ok: true });
assert.deepEqual(replyCalls, [
    'https://site.example/api/telegram-webhook.php',
    'https://api.telegram.org/bottest-token/deleteMessage',
    'https://api.telegram.org/bottest-token/sendMessage',
]);
console.log('PASS: Worker registers webhook and sends bot replies directly in queue mode');
