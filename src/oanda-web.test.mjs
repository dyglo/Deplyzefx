import test from 'node:test';
import assert from 'node:assert/strict';
import { OandaWebProvider } from './lib/platform/oanda-web.ts';
import { matchesInstrumentQuery, mergeSearchResults } from './market-search.ts';

test('OandaWebProvider loads instruments, candles, and quotes directly via /api/oanda without a PIN', async () => {
  const provider = new OandaWebProvider({
    fetcher: async (input) => {
      const url = new URL(String(input), 'https://deplyzefx.xyz');
      const action = url.searchParams.get('action');

      if (action === 'instruments') {
        return new Response(
          JSON.stringify({
            env: 'practice',
            instruments: [
              { symbol: 'XAU_USD', instrumentId: 'XAU_USD', name: 'Gold / US Dollar', assetClass: 'metals', instrumentType: 'cfd', tickSize: 0.01 },
            ],
          }),
          { status: 200 },
        );
      }
      if (action === 'candles') {
        return new Response(
          JSON.stringify({
            instrument: 'XAU_USD',
            granularity: 'H1',
            candles: [
              { time: 1700000000000, open: 2650, high: 2660, low: 2645, close: 2658, volume: 120, complete: true },
            ],
          }),
          { status: 200 },
        );
      }
      if (action === 'pricing') {
        return new Response(
          JSON.stringify({
            time: 1700000005000,
            prices: [
              { instrument: 'XAU_USD', time: 1700000004000, bid: 2657.8, ask: 2658.2, mid: 2658.0, status: 'tradeable', tradeable: true },
            ],
          }),
          { status: 200 },
        );
      }
      return new Response('{}', { status: 404 });
    },
  });

  const searchItems = await provider.listSearchResults();
  assert.equal(searchItems.length, 1);
  assert.equal(searchItems[0].symbol, 'XAU_USD');
  assert.equal(searchItems[0].name, 'Gold Spot / U.S. Dollar');

  const bars = await provider.getBars('XAU_USD', '60', { limit: 1 });
  assert.equal(bars.length, 1);
  assert.equal(bars[0].close, 2658);

  const quote = await provider.getWatchlistQuote('XAU_USD');
  assert.equal(quote?.price, 2658.0);
  assert.equal(quote?.freshness, 'live');
});

test('Symbol Search keeps OANDA EUR_USD/XAU_USD when searching EURUSD across large catalogs', () => {
  const oandaEur = {
    provider: 'oanda',
    symbol: 'EUR_USD',
    instrumentId: 'EUR_USD',
    name: 'Euro / U.S. Dollar',
    assetClass: 'forex',
    instrumentType: 'spot_forex',
    exchange: 'OANDA',
    quoteCurrency: 'USD',
    contractExpiry: null,
    delayMs: 0,
    dataStatus: 'Live',
    aliases: ['EURUSD'],
    identity: 'oanda:EUR_USD',
  };
  const filler = Array.from({ length: 4000 }, (_, i) => ({
    ...oandaEur,
    provider: 'binance',
    symbol: `COIN${i}USDT`,
    instrumentId: `COIN${i}USDT`,
    name: `Coin ${i}`,
    assetClass: 'crypto',
    aliases: [],
    identity: `binance:COIN${i}USDT`,
  }));
  const merged = mergeSearchResults([oandaEur, ...filler], [oandaEur]);
  assert.equal(matchesInstrumentQuery(oandaEur, 'EURUSD'), true);
  assert.ok(merged.some((item) => item.identity === 'oanda:EUR_USD'));
});
