import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clearOandaServerCache,
  handleOandaRequest,
  verifyAccessPin,
} from './_oanda-core.ts';

const TEST_ENV = {
  OANDA_API_TOKEN: 'secret-oanda-token-do-not-leak',
  OANDA_ACCOUNT_ID: '101-001-9999999-001',
  OANDA_ENV: 'practice',
  OANDA_ACCESS_PIN: '842199',
};

function makeRequest(path, pin) {
  const headers = new Headers();
  if (pin !== undefined) headers.set('x-oanda-pin', pin);
  return new Request(`https://deplyzefx.xyz${path}`, { method: 'GET', headers });
}

test('verifyAccessPin uses constant-time comparison and rejects empty/wrong values', () => {
  assert.equal(verifyAccessPin('842199', '842199'), true);
  assert.equal(verifyAccessPin('842198', '842199'), false);
  assert.equal(verifyAccessPin('', '842199'), false);
  assert.equal(verifyAccessPin(null, '842199'), false);
  assert.equal(verifyAccessPin('842199', ''), false);
});

test('/api/oanda returns 503 when server environment variables are missing and leaks no secrets', async () => {
  const res = await handleOandaRequest(makeRequest('/api/oanda?action=verify', '842199'), {});
  assert.equal(res.status, 503);
  const text = await res.text();
  assert.ok(text.includes('not_configured'));
  assert.ok(!text.includes('secret-oanda-token'));
});

test('/api/oanda allows direct public access when OANDA_ACCESS_PIN is unset and enforces PIN when set', async () => {
  const openEnv = {
    OANDA_API_TOKEN: TEST_ENV.OANDA_API_TOKEN,
    OANDA_ACCOUNT_ID: TEST_ENV.OANDA_ACCOUNT_ID,
    OANDA_ENV: 'practice',
  };
  const openRes = await handleOandaRequest(makeRequest('/api/oanda?action=verify'), openEnv);
  assert.equal(openRes.status, 200);
  assert.deepEqual(await openRes.json(), { ok: true, env: 'practice', pinRequired: false });

  const missing = await handleOandaRequest(makeRequest('/api/oanda?action=verify'), TEST_ENV);
  assert.equal(missing.status, 401);

  const wrong = await handleOandaRequest(makeRequest('/api/oanda?action=verify', '000000'), TEST_ENV);
  assert.equal(wrong.status, 401);
  const body = await wrong.text();
  assert.ok(!body.includes(TEST_ENV.OANDA_ACCESS_PIN));
  assert.ok(!body.includes(TEST_ENV.OANDA_API_TOKEN));
  assert.ok(!body.includes(TEST_ENV.OANDA_ACCOUNT_ID));
});

test('/api/oanda action=verify succeeds with valid PIN and selects practice vs live', async () => {
  const res = await handleOandaRequest(makeRequest('/api/oanda?action=verify', TEST_ENV.OANDA_ACCESS_PIN), TEST_ENV);
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true, env: 'practice', pinRequired: true });

  const liveRes = await handleOandaRequest(
    makeRequest('/api/oanda?action=verify', TEST_ENV.OANDA_ACCESS_PIN),
    { ...TEST_ENV, OANDA_ENV: 'live' },
  );
  assert.equal(liveRes.status, 200);
  assert.deepEqual(await liveRes.json(), { ok: true, env: 'live', pinRequired: true });
});

test('/api/oanda action=instruments normalizes catalog and probes XAU_USD if omitted', async () => {
  clearOandaServerCache();
  const seenUrls = [];
  const fakeFetch = async (url, init) => {
    seenUrls.push(String(url));
    assert.equal(init.headers.Authorization, `Bearer ${TEST_ENV.OANDA_API_TOKEN}`);
    if (String(url).endsWith('/instruments')) {
      return new Response(
        JSON.stringify({
          instruments: [
            { name: 'EUR_USD', displayName: 'EUR/USD', type: 'CURRENCY', displayPrecision: 5, tags: [] },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    if (String(url).includes('/instruments/XAU_USD/candles')) {
      return new Response(
        JSON.stringify({
          instrument: 'XAU_USD',
          candles: [
            {
              time: '2026-01-01T12:00:00.000000000Z',
              volume: 42,
              complete: true,
              mid: { o: '2650.10', h: '2662.50', l: '2648.00', c: '2660.15' },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    return new Response('not found', { status: 404 });
  };

  const res = await handleOandaRequest(
    makeRequest('/api/oanda?action=instruments', TEST_ENV.OANDA_ACCESS_PIN),
    TEST_ENV,
    fakeFetch,
  );
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.instruments.length, 2);
  assert.equal(body.instruments[0].symbol, 'EUR_USD');
  assert.equal(body.instruments[0].assetClass, 'forex');
  assert.equal(body.instruments[1].symbol, 'XAU_USD');
  assert.equal(body.instruments[1].assetClass, 'metals');
  assert.equal(body.instruments[1].tickSize, 0.01);
  assert.ok(seenUrls[0].startsWith('https://api-fxpractice.oanda.com/v3/accounts/'));
});

test('/api/oanda action=candles validates allowlists, maps timeframes, and normalizes OHLCV', async () => {
  const badInst = await handleOandaRequest(
    makeRequest('/api/oanda?action=candles&instrument=../bad&granularity=H1', TEST_ENV.OANDA_ACCESS_PIN),
    TEST_ENV,
  );
  assert.equal(badInst.status, 400);

  const badGran = await handleOandaRequest(
    makeRequest('/api/oanda?action=candles&instrument=XAU_USD&granularity=H99', TEST_ENV.OANDA_ACCESS_PIN),
    TEST_ENV,
  );
  assert.equal(badGran.status, 400);

  const badPrice = await handleOandaRequest(
    makeRequest('/api/oanda?action=candles&instrument=XAU_USD&granularity=H1&price=Z', TEST_ENV.OANDA_ACCESS_PIN),
    TEST_ENV,
  );
  assert.equal(badPrice.status, 400);

  const badCount = await handleOandaRequest(
    makeRequest('/api/oanda?action=candles&instrument=XAU_USD&granularity=H1&count=99999', TEST_ENV.OANDA_ACCESS_PIN),
    TEST_ENV,
  );
  assert.equal(badCount.status, 400);

  let requestedUrl = '';
  const fakeFetch = async (url) => {
    requestedUrl = String(url);
    return new Response(
      JSON.stringify({
        instrument: 'XAU_USD',
        candles: [
          {
            time: '2026-01-01T10:00:00.000000000Z',
            volume: 100,
            complete: true,
            mid: { o: '2640.00', h: '2655.00', l: '2635.00', c: '2650.00' },
          },
          {
            time: '2026-01-01T11:00:00.000000000Z',
            volume: 85,
            complete: false,
            mid: { o: '2650.00', h: '2665.00', l: '2648.00', c: '2660.15' },
          },
        ],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    );
  };

  const res = await handleOandaRequest(
    makeRequest('/api/oanda?action=candles&instrument=XAUUSD&granularity=60&count=2', TEST_ENV.OANDA_ACCESS_PIN),
    TEST_ENV,
    fakeFetch,
  );
  assert.equal(res.status, 200);
  assert.ok(requestedUrl.includes('/instruments/XAU_USD/candles?'));
  assert.ok(requestedUrl.includes('granularity=H1'));
  assert.ok(requestedUrl.includes('count=2'));
  const data = await res.json();
  assert.equal(data.instrument, 'XAU_USD');
  assert.equal(data.granularity, 'H1');
  assert.equal(data.candles.length, 2);
  assert.equal(data.candles[1].close, 2660.15);
  assert.equal(data.candles[1].complete, false);
});

test('/api/oanda action=pricing normalizes live quotes and never leaks upstream errors', async () => {
  const fakeFetch = async () =>
    new Response(
      JSON.stringify({
        time: '2026-01-01T12:00:05.000000000Z',
        prices: [
          {
            instrument: 'XAU_USD',
            time: '2026-01-01T12:00:04.000000000Z',
            status: 'tradeable',
            tradeable: true,
            bids: [{ price: '2660.00' }],
            asks: [{ price: '2660.30' }],
          },
        ],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    );

  const res = await handleOandaRequest(
    makeRequest('/api/oanda?action=pricing&instruments=XAU_USD', TEST_ENV.OANDA_ACCESS_PIN),
    TEST_ENV,
    fakeFetch,
  );
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.prices.length, 1);
  assert.equal(data.prices[0].instrument, 'XAU_USD');
  assert.equal(data.prices[0].mid, 2660.15);
  assert.equal(data.prices[0].tradeable, true);

  // Upstream failure must never leak secrets or raw upstream body
  clearOandaServerCache();
  const errFetch = async () =>
    new Response(`raw upstream body ${TEST_ENV.OANDA_API_TOKEN}`, { status: 403 });
  const errRes = await handleOandaRequest(
    makeRequest('/api/oanda?action=pricing&instruments=XAU_USD', TEST_ENV.OANDA_ACCESS_PIN),
    TEST_ENV,
    errFetch,
  );
  assert.equal(errRes.status, 403);
  const errBody = await errRes.text();
  assert.ok(!errBody.includes(TEST_ENV.OANDA_API_TOKEN));
  assert.ok(!errBody.includes(TEST_ENV.OANDA_ACCOUNT_ID));
  assert.ok(!errBody.includes(TEST_ENV.OANDA_ACCESS_PIN));
});
