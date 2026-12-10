import test from 'node:test';
import assert from 'node:assert/strict';
import { handleAiQuantRequest } from './_ai-quant-core.ts';

const TEST_ENV = {
  DEEPSEEK_API_KEY: 'sk-test-secret-deepseek-key-never-leak',
  DEEPSEEK_BASE_URL: 'https://api.deepseek.com',
  DEEPSEEK_MODEL: 'deepseek-flash',
};

test('/api/ai-quant status returns configured flag without leaking API key', async () => {
  const unconfigured = await handleAiQuantRequest(
    new Request('https://deplyzefx.xyz/api/ai-quant?action=status', { method: 'GET' }),
    {},
  );
  assert.equal(unconfigured.status, 200);
  const uncfgJson = await unconfigured.json();
  assert.equal(uncfgJson.configured, false);

  const configured = await handleAiQuantRequest(
    new Request('https://deplyzefx.xyz/api/ai-quant?action=status', { method: 'GET' }),
    TEST_ENV,
  );
  assert.equal(configured.status, 200);
  const text = await configured.text();
  assert.ok(!text.includes(TEST_ENV.DEEPSEEK_API_KEY));
  const cfgJson = JSON.parse(text);
  assert.equal(cfgJson.configured, true);
  assert.equal(cfgJson.model, 'deepseek-flash');
});

test('/api/ai-quant streams SSE deltas and done payload cleanly', async () => {
  const encoder = new TextEncoder();
  const fakeUpstream = async (url, init) => {
    assert.equal(String(url), 'https://api.deepseek.com/chat/completions');
    assert.equal(init.headers.Authorization, `Bearer ${TEST_ENV.DEEPSEEK_API_KEY}`);
    const body = new ReadableStream({
      start(controller) {
        controller.enqueue(
          encoder.encode(
            'data: {"choices":[{"delta":{"content":"//@version=5\\n"}}]}\n\n' +
              'data: {"choices":[{"delta":{"content":"indicator(\\"EMA\\", overlay=true)\\nplot(ta.ema(close, 20))"}}]}\n\n' +
              'data: [DONE]\n\n',
          ),
        );
        controller.close();
      },
    });
    return new Response(body, { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
  };

  const res = await handleAiQuantRequest(
    new Request('https://deplyzefx.xyz/api/ai-quant?action=chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        requestId: 'req-1',
        messages: [{ role: 'user', content: 'Build a 20 EMA indicator' }],
      }),
    }),
    TEST_ENV,
    fakeUpstream,
  );

  assert.equal(res.status, 200);
  assert.ok((res.headers.get('content-type') || '').includes('text/event-stream'));
  const sseText = await res.text();
  assert.ok(sseText.includes('"type":"delta"'));
  assert.ok(sseText.includes('"type":"done"'));
  assert.ok(sseText.includes('ta.ema(close, 20)'));
  assert.ok(!sseText.includes(TEST_ENV.DEEPSEEK_API_KEY));
});

test('/api/ai-quant redacts API key on upstream errors', async () => {
  const errFetch = async () =>
    new Response(
      JSON.stringify({ error: { message: `Invalid key ${TEST_ENV.DEEPSEEK_API_KEY}` } }),
      { status: 401, headers: { 'Content-Type': 'application/json' } },
    );

  const res = await handleAiQuantRequest(
    new Request('https://deplyzefx.xyz/api/ai-quant?action=chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        requestId: 'req-2',
        messages: [{ role: 'user', content: 'Test' }],
      }),
    }),
    TEST_ENV,
    errFetch,
  );

  assert.equal(res.status, 401);
  const text = await res.text();
  assert.ok(!text.includes(TEST_ENV.DEEPSEEK_API_KEY));
  assert.ok(text.includes('[REDACTED]'));
});
