import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clearCalendarServerCache,
  handleCalendarRequest,
  normalizeJBlankedEvents,
  normalizeForexFactoryEvents,
} from './_calendar-core.ts';

const TEST_KEY = 'jb-secret-key-do-not-leak';

test('normalizeJBlankedEvents parses JBlanked MQL5/FF events cleanly', () => {
  const events = normalizeJBlankedEvents([
    {
      Event_ID: 840030001,
      Name: 'Producer Price Index YoY Nov',
      Currency: 'USD',
      Date: '2026.12.10 13:30:00',
      Impact: 'High',
      Actual: '3.73%',
      Forecast: '3.50%',
      Previous: '4.05%',
    },
  ]);
  assert.equal(events.length, 1);
  assert.equal(events[0].currency, 'USD');
  assert.equal(events[0].countryName, 'United States');
  assert.equal(events[0].impact, 'High');
  assert.equal(events[0].actual, '3.73%');
  assert.equal(events[0].eventId, '840030001');
  assert.equal(events[0].source, 'jblanked');
});

test('/api/calendar uses JBlanked when available and never leaks API key', async () => {
  clearCalendarServerCache();
  let seenAuth = '';
  const fakeFetch = async (url, init) => {
    seenAuth = init?.headers?.Authorization || '';
    if (String(url).includes('jblanked.com')) {
      return new Response(
        JSON.stringify([
          {
            Event_ID: 101,
            Name: 'CPI m/m',
            Currency: 'USD',
            Date: '2026-12-10T13:30:00Z',
            Impact: 'High',
            Actual: '0.3%',
            Forecast: '0.2%',
            Previous: '0.2%',
          },
        ]),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    return new Response('[]', { status: 404 });
  };

  const res = await handleCalendarRequest(
    new Request('https://deplyzefx.xyz/api/calendar', { method: 'GET' }),
    { JBLANKED_API_KEY: TEST_KEY },
    fakeFetch,
  );
  assert.equal(res.status, 200);
  assert.equal(seenAuth, `Api-Key ${TEST_KEY}`);
  const text = await res.text();
  assert.ok(!text.includes(TEST_KEY));
  const data = JSON.parse(text);
  assert.equal(data.provider, 'jblanked');
  assert.equal(data.events.length, 1);
  assert.equal(data.events[0].title, 'CPI m/m');
});

test('/api/calendar falls back cleanly to Forex Factory feed when JBlanked has 0 credits', async () => {
  clearCalendarServerCache();
  const fakeFetch = async (url) => {
    if (String(url).includes('jblanked.com')) {
      return new Response(
        JSON.stringify({ message: 'This endpoint requires credits' }),
        { status: 401, headers: { 'Content-Type': 'application/json' } },
      );
    }
    return new Response(
      JSON.stringify([
        {
          title: 'Unemployment Claims',
          country: 'USD',
          date: '2026-12-10T08:30:00-05:00',
          impact: 'High',
          forecast: '220K',
          previous: '224K',
        },
      ]),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    );
  };

  const res = await handleCalendarRequest(
    new Request('https://deplyzefx.xyz/api/calendar', { method: 'GET' }),
    { JBLANKED_API_KEY: TEST_KEY },
    fakeFetch,
  );
  assert.equal(res.status, 200);
  const text = await res.text();
  assert.ok(!text.includes(TEST_KEY));
  const data = JSON.parse(text);
  assert.equal(data.provider, 'forexfactory');
  assert.equal(data.events.length, 1);
  assert.equal(data.events[0].title, 'Unemployment Claims');
  assert.equal(data.events[0].impact, 'High');
});

test('normalizeForexFactoryEvents identifies Holiday items cleanly', () => {
  const events = normalizeForexFactoryEvents([
    { title: 'Bank Holiday', country: 'JPY', date: '2026-12-10T00:00:00Z', impact: 'Holiday', forecast: '', previous: '' },
  ]);
  assert.equal(events.length, 1);
  assert.equal(events[0].category, 'Holidays');
  assert.equal(events[0].impact, 'Holiday');
});
