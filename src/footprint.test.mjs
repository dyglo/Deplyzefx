import test from 'node:test';
import assert from 'node:assert/strict';
import {
  bucketPrice,
  buildFootprintFromIntrabarCandles,
  computeBarFootprint,
  computeImbalanceRays,
  computeValueArea,
  computeVisibleRangeProfile,
  detectBarImbalances,
  mergeTradeIntoBuckets,
  finalizeFootprintBars,
  normalizeDisplayMode,
  normalizeFootprintSettings,
  readFootprintSettings,
  writeFootprintSettings,
  selectSubGranularity,
  inferTickSize,
} from './lib/footprint/aggregator.ts';

test('selects adaptive OANDA and Crypto sub-granularities', () => {
  assert.deepEqual(selectSubGranularity(60_000, 'oanda'), { granularity: 'S5', subIntervalMs: 5_000 });
  assert.deepEqual(selectSubGranularity(5 * 60_000, 'oanda'), { granularity: 'S5', subIntervalMs: 5_000 });
  assert.deepEqual(selectSubGranularity(15 * 60_000, 'oanda'), { granularity: 'S15', subIntervalMs: 15_000 });
  assert.deepEqual(selectSubGranularity(60 * 60_000, 'oanda'), { granularity: 'M1', subIntervalMs: 60_000 });
  assert.deepEqual(selectSubGranularity(4 * 60 * 60_000, 'oanda'), { granularity: 'M5', subIntervalMs: 300_000 });

  assert.deepEqual(selectSubGranularity(60 * 60_000, 'binance'), { granularity: '1m', subIntervalMs: 60_000 });
  assert.deepEqual(selectSubGranularity(24 * 60 * 60_000, 'binance'), { granularity: '5m', subIntervalMs: 300_000 });
});

test('buckets prices deterministically and infers venue tick sizes', () => {
  assert.equal(inferTickSize('oanda', 'XAU_USD'), 0.01);
  assert.equal(inferTickSize('oanda', 'EUR_USD'), 0.0001);
  assert.equal(inferTickSize('oanda', 'USD_JPY'), 0.001);
  assert.equal(inferTickSize('binance', 'BTCUSDT', 65000), 1);

  const b1 = bucketPrice(2650.04, 0.01, 10);
  const b2 = bucketPrice(2650.09, 0.01, 10);
  assert.equal(b1.step, 0.1);
  assert.equal(b1.price, b2.price);
});

test('reconstructs OANDA intrabar tick volume with bullish/bearish polarity and computes POC', () => {
  const barIntervalMs = 3_600_000;
  const baseTime = Date.UTC(2026, 0, 10, 14, 0, 0);
  const subCandles = [
    // Bullish sub-candle concentrated around 2650.00–2650.20
    { time: baseTime + 60_000, open: 2650.00, high: 2650.25, low: 2649.95, close: 2650.20, volume: 120 },
    // Heavy volume around 2650.10–2650.18 -> should form POC near 2650.15
    { time: baseTime + 120_000, open: 2650.10, high: 2650.18, low: 2650.10, close: 2650.16, volume: 400 },
    // Bearish sub-candle
    { time: baseTime + 180_000, open: 2650.20, high: 2650.22, low: 2649.90, close: 2649.95, volume: 80 },
  ];

  const bars = buildFootprintFromIntrabarCandles(subCandles, barIntervalMs, 0.01, 10);
  assert.equal(bars.size, 1);
  const bar = bars.get(baseTime);
  assert.ok(bar);
  assert.ok(bar.levels.length >= 2);
  // Total conserved volume = 120 + 400 + 80 = 600
  assert.ok(Math.abs(bar.totalBid + bar.totalAsk - 600) < 1e-6);
  // Net bullish volume (more ask than bid)
  assert.ok(bar.totalAsk > bar.totalBid);
  // POC is populated and matches maxLevelVol
  assert.notEqual(bar.pocPrice, null);
  const pocLevel = bar.levels.find((l) => l.price === bar.pocPrice);
  assert.ok(pocLevel);
  assert.equal(pocLevel.total, bar.maxLevelVol);
});

test('uses exact Binance takerBuyBase and takerBuyQuote without heuristic distortion', () => {
  const barIntervalMs = 3_600_000;
  const baseTime = Date.UTC(2026, 0, 10, 15, 0, 0);
  const subCandles = [
    {
      time: baseTime + 60_000,
      open: 64000,
      high: 64005,
      low: 64000,
      close: 64002,
      volume: 10,
      quoteVolume: 640020,
      takerBuyBase: 7.5,
      takerBuyQuote: 480015,
    },
  ];

  const bars = buildFootprintFromIntrabarCandles(subCandles, barIntervalMs, 1, 10);
  const bar = bars.get(baseTime);
  assert.ok(bar);
  assert.ok(Math.abs(bar.totalAsk - 7.5) < 1e-6);
  assert.ok(Math.abs(bar.totalBid - 2.5) < 1e-6);
  assert.ok(Math.abs(bar.totalAskQuote - 480015) < 1e-3);
  assert.ok(Math.abs(bar.totalBidQuote - 160005) < 1e-3);
});

test('merges live aggressor trades into footprint buckets accurately', () => {
  const raw = new Map();
  const barIntervalMs = 60_000;
  const baseTime = Date.UTC(2026, 0, 10, 16, 0, 0);

  mergeTradeIntoBuckets(
    {
      venue: 'binance',
      instrument: 'BTCUSDT',
      timestampMs: baseTime + 1_000,
      price: 64012,
      size: 2,
      aggressorSide: 'buy',
      sourceEventId: '1',
      contractMultiplier: 1,
    },
    barIntervalMs,
    1,
    10,
    1,
    raw,
  );
  mergeTradeIntoBuckets(
    {
      venue: 'binance',
      instrument: 'BTCUSDT',
      timestampMs: baseTime + 2_000,
      price: 64014,
      size: 5,
      aggressorSide: 'sell',
      sourceEventId: '2',
      contractMultiplier: 1,
    },
    barIntervalMs,
    1,
    10,
    1,
    raw,
  );

  const bars = finalizeFootprintBars(raw);
  const bar = bars.get(baseTime);
  assert.ok(bar);
  assert.equal(bar.levels.length, 1);
  assert.equal(bar.levels[0].ask, 2);
  assert.equal(bar.levels[0].bid, 5);
  assert.equal(bar.levels[0].delta, -3);
});

test('normalizes legacy modes and round-trips footprint settings via storage', () => {
  assert.equal(normalizeDisplayMode('delta'), 'stacked-delta');
  assert.equal(normalizeDisplayMode('total'), 'stacked');
  assert.equal(normalizeDisplayMode('cluster'), 'cluster');

  const store = new Map();
  const adapter = {
    getItem: (k) => store.get(k) ?? null,
    setItem: (k, v) => store.set(k, v),
  };

  const custom = normalizeFootprintSettings({
    mode: 'stacked-delta',
    unit: 'coin',
    ticksPerRow: 25,
    showPoc: false,
    showCandleSpine: true,
    colors: { askColor: '#00ffaa', bidColor: 'invalid-color' },
  });
  assert.equal(custom.mode, 'stacked-delta');
  assert.equal(custom.ticksPerRow, 25);
  assert.equal(custom.colors.askColor, '#00ffaa');
  assert.equal(custom.colors.bidColor, '#F23645');

  // Legacy chocolate/grey defaults automatically upgrade to canonical red/green
  const upgraded = normalizeFootprintSettings({
    colors: { bidColor: '#7a828e', askColor: '#b76752' },
  });
  assert.equal(upgraded.colors.bidColor, '#F23645');
  assert.equal(upgraded.colors.askColor, '#089981');

  assert.equal(writeFootprintSettings(adapter, custom), true);
  const restored = readFootprintSettings(adapter);
  assert.deepEqual(restored, custom);
});

test('detects diagonal Bid/Ask imbalances accurately and respects minVolume filter', () => {
  const step = 10;
  // Row centers at 105, 115, 125 (step = 10 -> rows 10, 11, 12)
  const levelMap = new Map([
    [105, { bid: 10, ask: 20, bidQuote: 1050, askQuote: 2100 }],
    // ask[115] = 40 vs bid[105] = 10 -> 4.0x >= 3.0x => BUY imbalance at 115
    [115, { bid: 90, ask: 40, bidQuote: 10350, askQuote: 4600 }],
    // bid[115] = 90 vs ask[125] = 20 -> 4.5x >= 3.0x => SELL imbalance at 115
    [125, { bid: 15, ask: 20, bidQuote: 1875, askQuote: 2500 }],
  ]);
  const bar = computeBarFootprint(1_000_000, levelMap);

  const detected = detectBarImbalances(bar, step, 300, 0, false);
  assert.equal(detected.buyPrices.has(115), true);
  assert.equal(detected.sellPrices.has(115), true);
  assert.equal(detected.buyPrices.has(105), false);

  // Min volume filter of 50 should filter out ask=40 buy imbalance but keep bid=90 sell imbalance
  const filtered = detectBarImbalances(bar, step, 300, 50, false);
  assert.equal(filtered.buyPrices.has(115), false);
  assert.equal(filtered.sellPrices.has(115), true);
});

test('computes replay-safe horizontal imbalance rays without future lookahead', () => {
  const step = 10;
  const interval = 60_000;
  const t0 = 600_000;
  const t1 = 660_000;
  const t2 = 720_000;

  const fp0 = computeBarFootprint(
    t0,
    new Map([
      [105, { bid: 10, ask: 10, bidQuote: 1050, askQuote: 1050 }],
      [115, { bid: 10, ask: 50, bidQuote: 1150, askQuote: 5750 }], // 5x buy imbalance at 115
    ]),
  );
  const barsByTime = new Map([[t0, fp0]]);

  const fullBars = [
    { time: t0, open: 105, high: 120, low: 100, close: 118, volume: 80 },
    // Bar 1 stays above 125 -> does NOT mitigate 115
    { time: t1, open: 125, high: 135, low: 124, close: 130, volume: 60 },
    // Bar 2 drops to 112 -> MITIGATES 115!
    { time: t2, open: 130, high: 132, low: 112, close: 116, volume: 90 },
  ];

  // Replay cursor at bar 1 (only bars [0, 1] exist): ray MUST remain unmitigated
  const replayPrefixRays = computeImbalanceRays(
    fullBars.slice(0, 2),
    barsByTime,
    interval,
    step,
    300,
    0,
    false,
  );
  assert.equal(replayPrefixRays.length, 1);
  assert.equal(replayPrefixRays[0].side, 'buy');
  assert.equal(replayPrefixRays[0].mitigated, false);
  assert.equal(replayPrefixRays[0].endIndex, null);

  // Replay steps to bar 2: ray is now mitigated at bar index 2
  const steppedRays = computeImbalanceRays(
    fullBars,
    barsByTime,
    interval,
    step,
    300,
    0,
    false,
  );
  assert.equal(steppedRays.length, 1);
  assert.equal(steppedRays[0].mitigated, true);
  assert.equal(steppedRays[0].endIndex, 2);
});

test('aggregates visible-range Volume Profile and POC strictly over visible bar indices', () => {
  const interval = 60_000;
  const t0 = 600_000;
  const t1 = 660_000;
  const t2 = 720_000;

  const bars = [
    { time: t0, open: 100, high: 120, low: 100, close: 115, volume: 100 },
    { time: t1, open: 115, high: 125, low: 105, close: 120, volume: 150 },
    { time: t2, open: 120, high: 130, low: 110, close: 125, volume: 999 },
  ];

  const barsByTime = new Map([
    [
      t0,
      computeBarFootprint(
        t0,
        new Map([
          [105, { bid: 30, ask: 20, bidQuote: 3150, askQuote: 2100 }],
          [115, { bid: 10, ask: 40, bidQuote: 1150, askQuote: 4600 }],
        ]),
      ),
    ],
    [
      t1,
      computeBarFootprint(
        t1,
        new Map([
          [115, { bid: 50, ask: 60, bidQuote: 5750, askQuote: 6900 }],
          [125, { bid: 20, ask: 20, bidQuote: 2500, askQuote: 2500 }],
        ]),
      ),
    ],
    [
      t2,
      computeBarFootprint(
        t2,
        new Map([[125, { bid: 500, ask: 500, bidQuote: 62500, askQuote: 62500 }]]),
      ),
    ],
  ]);

  // Visible window [0, 1] must exclude bar 2 (which has 1000 vol at 125)
  const profile = computeVisibleRangeProfile(bars, barsByTime, interval, 0, 1, false);
  assert.equal(profile.pocPrice, 115);
  assert.equal(profile.maxTotal, 160); // 50 from bar 0 + 110 from bar 1
  const lvl125 = profile.levels.find((l) => l.price === 125);
  assert.equal(lvl125?.total, 40);
});

test('computes standard 70% Market Profile Value Area (VAH/VAL) around POC', () => {
  const levelsDesc = [
    { price: 140, vol: 5 },
    { price: 130, vol: 15 },
    { price: 120, vol: 40 }, // POC
    { price: 110, vol: 25 },
    { price: 100, vol: 15 },
  ]; // total = 100, 70% = 70 -> POC(40) + 110(25) = 65 < 70 -> next max(130=15, 100=15) -> 130(15) => 80 >= 70
  const { vaHigh, vaLow } = computeValueArea(levelsDesc, 0.7);
  assert.equal(vaHigh, 130);
  assert.equal(vaLow, 110);
});

test('flags 3+ consecutive diagonal imbalances as institutional stacked imbalances', () => {
  const step = 10;
  const interval = 60_000;
  const t0 = 600_000;
  const fp = computeBarFootprint(
    t0,
    new Map([
      [105, { bid: 10, ask: 10, bidQuote: 1050, askQuote: 1050 }],
      [115, { bid: 10, ask: 50, bidQuote: 1150, askQuote: 5750 }], // buy imb #1
      [125, { bid: 10, ask: 60, bidQuote: 1250, askQuote: 7500 }], // buy imb #2
      [135, { bid: 10, ask: 70, bidQuote: 1350, askQuote: 9450 }], // buy imb #3 (stacked!)
    ]),
  );
  const bars = [{ time: t0, open: 105, high: 140, low: 100, close: 138, volume: 220 }];
  const rays = computeImbalanceRays(bars, new Map([[t0, fp]]), interval, step, 300, 0, false);
  const buyRays = rays.filter((r) => r.side === 'buy');
  assert.equal(buyRays.length, 3);
  assert.equal(buyRays.every((r) => r.stacked), true);
});
