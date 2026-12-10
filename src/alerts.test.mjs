import test from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateAlertTrigger,
  readAlertsState,
  writeAlertsState,
  alertMatchesMarket,
  visibleChartAlerts,
  formatAlertPrice,
} from './lib/alerts/store.ts';
import { defaultWatchlistItems } from './watchlist.ts';

test('price alert trigger evaluation handles crossing, up, down, greater_than, and less_than', () => {
  const base = { price: 3778.0, status: 'active' };
  assert.equal(evaluateAlertTrigger({ ...base, condition: 'crossing' }, 3775.0, 3778.5), true);
  assert.equal(evaluateAlertTrigger({ ...base, condition: 'crossing' }, 3780.0, 3777.5), true);
  assert.equal(evaluateAlertTrigger({ ...base, condition: 'crossing' }, 3775.0, 3776.5), false);

  assert.equal(evaluateAlertTrigger({ ...base, condition: 'crossing_up' }, 3775.0, 3778.0), true);
  assert.equal(evaluateAlertTrigger({ ...base, condition: 'crossing_up' }, 3780.0, 3777.0), false);

  assert.equal(evaluateAlertTrigger({ ...base, condition: 'crossing_down' }, 3780.0, 3778.0), true);
  assert.equal(evaluateAlertTrigger({ ...base, condition: 'crossing_down' }, 3775.0, 3779.0), false);

  assert.equal(evaluateAlertTrigger({ ...base, condition: 'greater_than', frequency: 'once' }, 3777.0, 3778.1), true);
  assert.equal(evaluateAlertTrigger({ ...base, condition: 'greater_than', frequency: 'once' }, 3779.0, 3779.5), true);
  assert.equal(evaluateAlertTrigger({ ...base, condition: 'greater_than', frequency: 'every' }, 3779.0, 3779.5), false);
  assert.equal(evaluateAlertTrigger({ ...base, condition: 'less_than', frequency: 'once' }, 3779.0, 3777.9), true);
  assert.equal(evaluateAlertTrigger({ ...base, condition: 'less_than', frequency: 'once' }, 3776.0, 3775.5), true);
  assert.equal(evaluateAlertTrigger({ ...base, condition: 'less_than', frequency: 'every' }, 3776.0, 3775.5), false);

  assert.equal(evaluateAlertTrigger({ price: 3778.0, status: 'paused', condition: 'crossing' }, 3775.0, 3780.0), false);
});

test('alerts state round-trips through storage and matches normalized FX/Gold symbols', () => {
  const mem = new Map();
  const storage = {
    getItem: (k) => mem.get(k) ?? null,
    setItem: (k, v) => { mem.set(k, v); },
  };
  const state = {
    version: 1,
    alerts: [
      {
        id: 'alt-1',
        provider: 'oanda',
        symbol: 'XAU_USD',
        displaySymbol: 'XAUUSD',
        condition: 'crossing',
        price: 3778.095,
        frequency: 'once',
        status: 'active',
        createdAt: '2026-12-10T10:00:00Z',
      },
    ],
    logs: [],
  };
  assert.equal(writeAlertsState(storage, state), true);
  const restored = readAlertsState(storage);
  assert.equal(restored.alerts.length, 1);
  assert.equal(restored.alerts[0].price, 3778.095);
  assert.equal(alertMatchesMarket(restored.alerts[0], 'oanda', 'XAUUSD'), true);
  assert.equal(alertMatchesMarket(restored.alerts[0], 'oanda', 'XAU_USD'), true);
  assert.equal(formatAlertPrice(3778.095, 'XAU_USD'), '3778.095');
});

test('defaultWatchlistItems provides Forex, Commodities, and Crypto pairs with distinct identities', () => {
  const items = defaultWatchlistItems();
  assert.ok(items.length >= 10);
  const symbols = items.map((i) => i.symbol);
  assert.ok(symbols.includes('EUR_USD'));
  assert.ok(symbols.includes('GBP_USD'));
  assert.ok(symbols.includes('USD_JPY'));
  assert.ok(symbols.includes('XAU_USD'));
  assert.ok(symbols.includes('BTCUSDT'));
  assert.equal(new Set(items.map((i) => i.identity)).size, items.length);
});

test('visibleChartAlerts removes triggered alerts from the chart layer while keeping active and paused alerts', () => {
  const alerts = [
    {
      id: 'alt-active',
      provider: 'oanda',
      symbol: 'XAU_USD',
      displaySymbol: 'XAUUSD',
      condition: 'crossing',
      price: 3775,
      frequency: 'once',
      status: 'active',
      createdAt: '2026-12-10T10:00:00Z',
    },
    {
      id: 'alt-triggered',
      provider: 'oanda',
      symbol: 'XAU_USD',
      displaySymbol: 'XAUUSD',
      condition: 'crossing',
      price: 3772.529,
      frequency: 'once',
      status: 'triggered',
      createdAt: '2026-12-10T10:00:00Z',
      triggeredAt: '2026-12-10T10:05:00Z',
    },
    {
      id: 'alt-paused',
      provider: 'oanda',
      symbol: 'XAU_USD',
      displaySymbol: 'XAUUSD',
      condition: 'crossing_up',
      price: 3800,
      frequency: 'every',
      status: 'paused',
      createdAt: '2026-12-10T10:00:00Z',
    },
  ];
  const visible = visibleChartAlerts(alerts, 'oanda', 'XAU_USD');
  assert.deepEqual(visible.map((a) => a.id), ['alt-active', 'alt-paused']);
  const afterAllTriggered = visibleChartAlerts(
    alerts.map((a) => ({ ...a, status: 'triggered' })),
    'oanda',
    'XAU_USD',
  );
  assert.deepEqual(afterAllTriggered, []);
});
