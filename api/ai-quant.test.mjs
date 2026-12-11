import test from 'node:test';
import assert from 'node:assert/strict';
import {
  handleAiQuantRequest,
  resetAiQuotaBucketsForTests,
} from './_ai-quant-core.ts';

const TEST_ENV = {
  DEEPSEEK_API_KEY: 'sk-test-secret-deepseek-key-never-leak',
  DEEPSEEK_BASE_URL: 'https://api.deepseek.com',
  DEEPSEEK_MODEL: 'deepseek-flash',
  AI_ADMIN_PIN: 'super-secret-admin-pin-9988',
};

function makeFakeUpstream() {
  const encoder = new TextEncoder();
  return async (url, init) => {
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
}

test('/api/ai-quant status returns configured flag and quota metadata without leaking secrets', async () => {
  resetAiQuotaBucketsForTests();
  const unconfigured = await handleAiQuantRequest(
    new Request('https://deplyzefx.xyz/api/ai-quant?action=status', { method: 'GET' }),
    {},
  );
  assert.equal(unconfigured.status, 200);
  const uncfgJson = await unconfigured.json();
  assert.equal(uncfgJson.configured, false);
  assert.equal(uncfgJson.limit, 3);
  assert.equal(uncfgJson.remaining, 3);

  const configured = await handleAiQuantRequest(
    new Request('https://deplyzefx.xyz/api/ai-quant?action=status', { method: 'GET' }),
    TEST_ENV,
  );
  assert.equal(configured.status, 200);
  const text = await configured.text();
  assert.ok(!text.includes(TEST_ENV.DEEPSEEK_API_KEY));
  assert.ok(!text.includes(TEST_ENV.AI_ADMIN_PIN));
  const cfgJson = JSON.parse(text);
  assert.equal(cfgJson.configured, true);
  assert.equal(cfgJson.model, 'deepseek-flash');
  assert.equal(cfgJson.remaining, 3);
  assert.equal(cfgJson.limit, 3);
  assert.equal(cfgJson.quota.exhausted, false);
});

test('/api/ai-quant streams SSE deltas, issues signed HttpOnly cookie, and enforces 3-indicator monthly cap', async () => {
  resetAiQuotaBucketsForTests();
  const fakeUpstream = makeFakeUpstream();
  let cookiePair = '';

  for (let i = 1; i <= 3; i++) {
    const res = await handleAiQuantRequest(
      new Request('https://deplyzefx.xyz/api/ai-quant?action=chat', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-vercel-forwarded-for': '203.0.113.10',
          ...(cookiePair ? { Cookie: cookiePair } : {}),
        },
        body: JSON.stringify({
          requestId: `req-${i}`,
          generationId: `gen-${i}`,
          messages: [{ role: 'user', content: `Build indicator #${i}` }],
        }),
      }),
      TEST_ENV,
      fakeUpstream,
    );

    assert.equal(res.status, 200);
    assert.ok((res.headers.get('content-type') || '').includes('text/event-stream'));
    assert.equal(res.headers.get('x-ai-quota-remaining'), String(3 - i));
    assert.equal(res.headers.get('x-ai-quota-limit'), '3');

    const setCookie = res.headers.get('set-cookie') || '';
    assert.ok(setCookie.includes('deplyze_ai_quota='));
    assert.ok(setCookie.includes('HttpOnly'));
    assert.ok(setCookie.includes('SameSite=Lax'));
    assert.ok(setCookie.includes('Secure'));
    cookiePair = setCookie.split(';')[0];

    const sseText = await res.text();
    assert.ok(sseText.includes('"type":"delta"'));
    assert.ok(sseText.includes('"type":"done"'));
    assert.ok(sseText.includes(`"remaining":${3 - i}`));
    assert.ok(!sseText.includes(TEST_ENV.DEEPSEEK_API_KEY));
  }

  // Follow-up repair/tool round with SAME generationId (gen-3) must NOT be blocked
  const repairRes = await handleAiQuantRequest(
    new Request('https://deplyzefx.xyz/api/ai-quant?action=chat', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-vercel-forwarded-for': '203.0.113.10',
        Cookie: cookiePair,
      },
      body: JSON.stringify({
        requestId: 'req-3-repair',
        generationId: 'gen-3',
        messages: [{ role: 'user', content: 'Repair compile error' }],
      }),
    }),
    TEST_ENV,
    fakeUpstream,
  );
  assert.equal(repairRes.status, 200);
  await repairRes.text();

  // 4th distinct indicator generation returns 429 Too Many Requests
  const blocked = await handleAiQuantRequest(
    new Request('https://deplyzefx.xyz/api/ai-quant?action=chat', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-vercel-forwarded-for': '203.0.113.10',
        Cookie: cookiePair,
      },
      body: JSON.stringify({
        requestId: 'req-4',
        generationId: 'gen-4',
        messages: [{ role: 'user', content: 'Build indicator #4' }],
      }),
    }),
    TEST_ENV,
    fakeUpstream,
  );
  assert.equal(blocked.status, 429);
  const blockedJson = await blocked.json();
  assert.equal(blockedJson.remaining, 0);
  assert.equal(blockedJson.limit, 3);
  assert.equal(blockedJson.quota.exhausted, true);
  assert.match(blockedJson.error, /resets next month/i);

  // Clearing cookies on the same IP still enforces the 3-indicator cap via IP bucket
  const blockedNoCookie = await handleAiQuantRequest(
    new Request('https://deplyzefx.xyz/api/ai-quant?action=chat', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-vercel-forwarded-for': '203.0.113.10',
      },
      body: JSON.stringify({
        requestId: 'req-5',
        generationId: 'gen-5',
        messages: [{ role: 'user', content: 'Try bypassing without cookie' }],
      }),
    }),
    TEST_ENV,
    fakeUpstream,
  );
  assert.equal(blockedNoCookie.status, 429);

  // Valid AI_ADMIN_PIN header bypasses the quota cleanly
  const adminRes = await handleAiQuantRequest(
    new Request('https://deplyzefx.xyz/api/ai-quant?action=chat', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-vercel-forwarded-for': '203.0.113.10',
        'x-ai-admin-pin': TEST_ENV.AI_ADMIN_PIN,
      },
      body: JSON.stringify({
        requestId: 'req-admin',
        generationId: 'gen-admin',
        messages: [{ role: 'user', content: 'Unlimited admin indicator' }],
      }),
    }),
    TEST_ENV,
    fakeUpstream,
  );
  assert.equal(adminRes.status, 200);
  const adminText = await adminRes.text();
  assert.ok(adminText.includes('"unlimited":true'));
  assert.ok(!adminText.includes(TEST_ENV.AI_ADMIN_PIN));
});

test('/api/ai-quant redacts API key on upstream errors and does not charge quota', async () => {
  resetAiQuotaBucketsForTests();
  const errFetch = async () =>
    new Response(
      JSON.stringify({ error: { message: `Invalid key ${TEST_ENV.DEEPSEEK_API_KEY}` } }),
      { status: 401, headers: { 'Content-Type': 'application/json' } },
    );

  const res = await handleAiQuantRequest(
    new Request('https://deplyzefx.xyz/api/ai-quant?action=chat', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-real-ip': '198.51.100.44',
      },
      body: JSON.stringify({
        requestId: 'req-err',
        generationId: 'gen-err',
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
  const parsed = JSON.parse(text);
  assert.equal(parsed.remaining, 3);
});
