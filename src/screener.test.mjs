import test from 'node:test';
import assert from 'node:assert/strict';
import {
  defaultScreenerItems,
  buildScreenerRows,
  filterAndSortScreenerRows,
  computeTechnicalRating,
  formatCompactVolume,
  formatScreenerPrice,
} from './lib/screener.ts';

test('defaultScreenerItems provides 20 unique pairs across Forex, Commodities, and Crypto', () => {
  const items = defaultScreenerItems();
  assert.equal(items.length, 20);
  assert.equal(new Set(items.map((i) => i.identity)).size, 20);
  const symbols = items.map((i) => i.symbol);
  assert.ok(symbols.includes('XAU_USD'));
  assert.ok(symbols.includes('EUR_USD'));
  assert.ok(symbols.includes('GBP_USD'));
  assert.ok(symbols.includes('BTCUSDT'));
  assert.ok(symbols.includes('ETHUSDT'));
});

test('computeTechnicalRating classifies bullish, bearish, and neutral signals by asset class', () => {
  assert.equal(
    computeTechnicalRating(
      { price: 1.105, change: 0.008, changePercent: 0.72, high: 1.106, low: 1.095, quoteCurrency: 'USD', asOf: 1, freshness: 'Live' },
      'forex',
    ).rating,
    'Strong Buy',
  );
  assert.equal(
    computeTechnicalRating(
      { price: 62000, change: -2400, changePercent: -3.72, high: 64800, low: 61900, quoteCurrency: 'USDT', asOf: 1, freshness: 'Real-time' },
      'crypto',
    ).rating,
    'Strong Sell',
  );
  assert.equal(
    computeTechnicalRating(
      { price: 1.08, change: 0.0001, changePercent: 0.01, high: 1.082, low: 1.078, quoteCurrency: 'USD', asOf: 1, freshness: 'Live' },
      'forex',
    ).rating,
    'Neutral',
  );
});

test('filterAndSortScreenerRows filters by market group, preset, query, and sorts cleanly', () => {
  const items = defaultScreenerItems();
  const quotes = {};
  for (const item of items) {
    quotes[item.identity] = {
      quote: {
        price: item.symbol === 'XAU_USD' ? 3775.4 : item.symbol === 'BTCUSDT' ? 88400 : 1.085,
        change: item.symbol === 'XAU_USD' ? 25.1 : item.symbol === 'BTCUSDT' ? -1500 : 0.004,
        changePercent: item.symbol === 'XAU_USD' ? 1.4 : item.symbol === 'BTCUSDT' ? -2.8 : 0.35,
        high: item.symbol === 'XAU_USD' ? 3776 : item.symbol === 'BTCUSDT' ? 91000 : 1.086,
        low: item.symbol === 'XAU_USD' ? 3740 : item.symbol === 'BTCUSDT' ? 88100 : 1.08,
        volume: item.symbol === 'BTCUSDT' ? 28_500_000 : 14_200,
        quoteCurrency: item.quoteCurrency ?? null,
        asOf: Date.now(),
        freshness: 'Live',
      },
    };
  }
  const rows = buildScreenerRows(items, quotes);

  const commodities = filterAndSortScreenerRows(rows, {
    group: 'commodities',
    preset: 'all',
    query: '',
    sortKey: 'changePercent',
    sortDir: 'desc',
  });
  assert.equal(commodities.length, 2);
  assert.equal(commodities[0].item.symbol, 'XAU_USD');

  const losers = filterAndSortScreenerRows(rows, {
    group: 'all',
    preset: 'losers',
    query: 'btc',
    sortKey: 'changePercent',
    sortDir: 'asc',
  });
  assert.equal(losers.length, 1);
  assert.equal(losers[0].item.symbol, 'BTCUSDT');
});

test('formatCompactVolume and formatScreenerPrice format currency and volume labels cleanly', () => {
  assert.equal(formatCompactVolume(31_720_000), '31.72M');
  assert.equal(formatCompactVolume(2_160), '2.2K');
  assert.equal(formatCompactVolume(null), '—');
  assert.equal(formatScreenerPrice(1.08425, 'EUR_USD'), '1.08425');
  assert.equal(formatScreenerPrice(152.435, 'USD_JPY'), '152.435');
  assert.equal(formatScreenerPrice(3775.42, 'XAU_USD'), '3775.42');
});
