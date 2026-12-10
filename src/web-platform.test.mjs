import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseLocalOhlcvFile,
  resampleBars,
  LocalMarketDataProvider,
  sanitizeLocalSymbol,
} from './lib/platform/local-bars.ts';
import {
  IndexedDbStorageAdapter,
  validateBackupSnapshot,
  isManagedStorageKey,
} from './lib/platform/storage.ts';

test('parses TradingView and MetaTrader CSV formats with Unix seconds and dot-separated dates', () => {
  const tvCsv = [
    'time,open,high,low,close,Volume',
    '1700000000,2000.5,2010.0,1995.0,2005.25,120',
    '1700003600,2005.25,2015.0,2002.0,2012.0,95',
  ].join('\n');
  const tv = parseLocalOhlcvFile('XAUUSD_H1.csv', tvCsv);
  assert.equal(tv.symbol, 'XAUUSD');
  assert.equal(tv.name, 'Gold Spot / U.S. Dollar');
  assert.equal(tv.timeframe, '60');
  assert.equal(tv.bars.length, 2);
  assert.equal(tv.bars[0].time, 1700000000000);
  assert.equal(tv.bars[1].close, 2012);

  const mtCsv = [
    'Date;Time;Open;High;Low;Close;TickVol',
    '2026.01.05;09:00:00;1.0850;1.0870;1.0840;1.0865;450',
    '2026.01.05;09:15:00;1.0865;1.0880;1.0860;1.0875;510',
  ].join('\n');
  const mt = parseLocalOhlcvFile('EURUSD-M15.csv', mtCsv);
  assert.equal(mt.symbol, 'EURUSD');
  assert.equal(mt.name, 'Euro / U.S. Dollar');
  assert.equal(mt.timeframe, '15');
  assert.equal(mt.bars.length, 2);
  assert.equal(mt.bars[0].open, 1.085);
});

test('parses JSON OHLCV arrays and resamples higher timeframes cleanly', async () => {
  const json = JSON.stringify({
    symbol: 'XAU_USD',
    bars: [
      { time: Date.UTC(2026, 0, 1, 0), open: 2600, high: 2610, low: 2595, close: 2605, volume: 10 },
      { time: Date.UTC(2026, 0, 1, 1), open: 2605, high: 2620, low: 2600, close: 2618, volume: 15 },
      { time: Date.UTC(2026, 0, 1, 2), open: 2618, high: 2625, low: 2610, close: 2612, volume: 12 },
      { time: Date.UTC(2026, 0, 1, 3), open: 2612, high: 2615, low: 2602, close: 2608, volume: 8 },
    ],
  });
  const dataset = parseLocalOhlcvFile('gold.json', json);
  assert.equal(dataset.symbol, 'XAUUSD');
  const h4 = resampleBars(dataset.bars, 4 * 3_600_000);
  assert.equal(h4.length, 1);
  assert.equal(h4[0].open, 2600);
  assert.equal(h4[0].high, 2625);
  assert.equal(h4[0].low, 2595);
  assert.equal(h4[0].close, 2608);
  assert.equal(h4[0].volume, 45);

  const storage = new IndexedDbStorageAdapter('deplyzefx');
  await storage.hydrate();
  const provider = new LocalMarketDataProvider(storage);
  provider.saveDataset(dataset);
  const bars = await provider.getBars('XAUUSD', '240', { limit: 10 });
  assert.equal(bars.length, 1);
  assert.equal(sanitizeLocalSymbol('  gbp/usd.csv  '), 'GBPUSD');
  assert.ok(provider.resolveSymbolIcon({ ticker: 'XAUUSD' })?.startsWith('data:image/svg+xml'));
});

test('workspace backup snapshot validates managed keys and round-trips through StorageAdapter', async () => {
  const storage = new IndexedDbStorageAdapter('deplyzefx');
  await storage.hydrate();
  storage.set('deplyzeview.workspace.watchlist.v1', '[]');
  storage.set('deplyze.pine.library.v1', '{"version":1,"scripts":[]}');
  storage.set('unrelated.secret.key', 'should-not-export');

  const snapshot = await storage.exportSnapshot();
  assert.equal(snapshot.version, 1);
  assert.equal(isManagedStorageKey('deplyzeview.workspace.watchlist.v1'), true);
  assert.equal(isManagedStorageKey('unrelated.secret.key'), false);
  assert.equal(snapshot.entries['unrelated.secret.key'], undefined);
  assert.equal(snapshot.entries['deplyze.pine.library.v1'], '{"version":1,"scripts":[]}');

  const restored = new IndexedDbStorageAdapter('deplyzefx');
  await restored.hydrate();
  const { importedKeys } = await restored.importSnapshot(validateBackupSnapshot(snapshot));
  assert.equal(importedKeys, 2);
  assert.equal(restored.get('deplyzeview.workspace.watchlist.v1'), '[]');

  assert.throws(() => validateBackupSnapshot({ version: 2, entries: {} }));
  assert.throws(() => validateBackupSnapshot({ version: 1, entries: { foreign: '1' } }));
});
