import test from 'node:test';
import assert from 'node:assert/strict';
import { readPreferences, writePreferences, defaultCandleColors, defaultExtras, preferenceKey, createInheritedCellSeed, syncWorkspaceThemeExtras } from './chart-preferences.ts';
import { themeAppearance } from './chart-theme.ts';
import { chartStyles } from './chart-style-catalog.ts';

const storage = (value) => ({ getItem: () => value });
test('default and custom candle colors persist in both themes without changing other settings', () => {
  const customColors = {
    upColor: '#8a746e', downColor: '#c16f61',
    wickUpColor: '#123456', wickDownColor: '#654321',
    borderUpColor: 'rgba(8, 153, 129, 0.35)', borderDownColor: '#c16f6180',
  };
  for (const theme of ['light', 'dark']) {
    // Theme templates must not overwrite defaults or independently customized colors.
    assert.equal('candles' in themeAppearance(theme), false);
    for (const colors of [defaultCandleColors, customColors]) {
      const config = {
        ...themeAppearance(theme), series: { style: 'candles', spacing: 7 },
        candles: { ...colors, bodyVisible: false, wickVisible: true, borderVisible: false },
        bars: { upColor: '#8a746e', downColor: '#c16f61' },
        timeScale: { timezone: 'Africa/Nairobi' },
      };
      const extras = { ...defaultExtras, theme };
      let saved;
      assert.equal(writePreferences({ setItem(key, value) { saved = value; } }, config, extras), true);
      assert.deepEqual(readPreferences(storage(saved)), { version: 1, config, extras });
      const legacy = readPreferences({ getItem(key) { return key === 'vela.workspace.chart.appearance.v1' ? saved : null; } });
      assert.deepEqual(legacy, { version: 1, config, extras });
    }
  }
});
test('missing, corrupt, incompatible and inaccessible saved preferences are safe', () => {
  for (const value of [null, '{', 'null', '{}', '{"version":2,"config":{}}']) assert.equal(readPreferences(storage(value)), undefined);
  assert.equal(readPreferences({ getItem() { throw new Error('denied'); } }), undefined);
});
test('every supported style and appearance round-trips across restart', () => {
  for (const { id } of chartStyles) {
    let saved;
    const config = { version: 1, series: { style: id }, candles: { upColor: '#123456' }, grid: { vertLines: { visible: false } }, timeScale: { timezone: 'Africa/Nairobi' } };
    const extras = { ...defaultExtras, theme: 'dark', volume: { visible: false, upColor: '#123456', downColor: '#654321', heightPct: 35 }, crosshair: 'horizontal' };
    assert.equal(writePreferences({ setItem(key, value) { assert.equal(key, preferenceKey); saved = value; } }, config, extras), true);
    assert.deepEqual(readPreferences(storage(saved)), { version: 1, config, extras });
  }
});
test('unknown style and invalid extra values recover without discarding valid cosmetics', () => {
  const restored = readPreferences(storage(JSON.stringify({ version: 1, config: { series: { style: 'renko', spacing: 2 }, layout: { background: '#101114' } }, extras: { crosshair: 'bogus', volume: { visible: 'no', upColor: 'invalid', heightPct: 200 } } })));
  assert.equal(restored.config.series.style, 'candles');
  assert.equal(restored.config.series.spacing, 2);
  assert.equal(restored.config.layout.background, '#101114');
  assert.equal(restored.extras.crosshair, 'both');
  assert.equal(restored.extras.volume.heightPct, 50);
  assert.equal(restored.extras.volume.visible, true);
  assert.equal(restored.extras.volume.upColor, defaultExtras.volume.upColor);
});
test('storage write failure reports failure without interrupting live settings', () => {
  assert.equal(writePreferences({ setItem() { throw new Error('quota'); } }, {}, defaultExtras), false);
});
test('volume opacity survives a preference save and restart', () => {
  let saved;
  const extras = { ...defaultExtras, volume: { ...defaultExtras.volume, upColor: 'rgba(8, 153, 129, 0.35)', downColor: '#F2364580' } };
  writePreferences({ setItem(key, value) { saved = value; } }, { series: { style: 'candles' } }, extras);
  assert.deepEqual(readPreferences(storage(saved)).extras, extras);
  assert.equal(defaultExtras.volume.upColor, '#089981');
  assert.equal(defaultExtras.volume.downColor, '#F23645');
  const legacySaved = JSON.stringify({ version: 1, config: { series: { style: 'candles' } }, extras: { ...defaultExtras, volume: { visible: true, upColor: '#8a746e', downColor: '#c16f61', heightPct: 20 } } });
  const upgraded = readPreferences(storage(legacySaved));
  assert.equal(upgraded.extras.volume.upColor, '#089981');
  assert.equal(upgraded.extras.volume.downColor, '#F23645');
});
test('light and dark themes survive restart with chart customization intact', () => {
  for (const theme of ['light', 'dark']) {
    let saved;
    const config = { series: { style: 'line', spacing: 2 }, layout: { background: '#abcdef' }, timeScale: { timezone: 'Africa/Nairobi' } };
    const extras = { ...defaultExtras, theme };
    writePreferences({ setItem(key, value) { saved = value; } }, config, extras);
    assert.deepEqual(readPreferences(storage(saved)), { version: 1, config, extras });
  }
});
test('existing preferences without a theme retain the dark interface', () => {
  const restored = readPreferences(storage(JSON.stringify({ version: 1, config: { series: { style: 'candles' } }, extras: { theme: 'invalid' } })));
  assert.equal(restored.extras.theme, 'dark');
});
test('previous Light template paper canvas upgrades to white without changing other preferences', () => {
  const config = { series: { style: 'candles' }, layout: { background: '#f6f7f9', textColor: '#454850' }, grid: { vertLines: { visible: false } } };
  const restored = readPreferences(storage(JSON.stringify({ version: 1, config, extras: { ...defaultExtras, theme: 'light' } })));
  assert.deepEqual(restored.config, { ...config, layout: { ...config.layout, background: '#ffffff' } });
  const dark = readPreferences(storage(JSON.stringify({ version: 1, config, extras: defaultExtras })));
  assert.equal(dark.config.layout.background, '#f6f7f9');
});
test('renamed preference namespace restores existing installations and writes the new key', () => {
  const config = { series: { style: 'candles' }, layout: { background: '#123456' } };
  const old = JSON.stringify({ version: 1, config, extras: defaultExtras });
  const restored = readPreferences({ getItem(key) { return key === 'vela.workspace.chart.appearance.v1' ? old : null; } });
  assert.deepEqual(restored.config, config);
  let savedKey;
  writePreferences({ setItem(key) { savedKey = key; } }, restored.config, restored.extras);
  assert.equal(savedKey, 'deplyzeview.workspace.chart.appearance.v1');
});
test('drawing favorites, last-used tool and normalized bar position survive restart', () => {
  let saved;
  const extras = { ...defaultExtras, drawingTools: { favorites: ['ray', 'fibretracement'], visible: true, position: { x: .8, y: .3 }, lastUsed: { 'lines-channels-pitchforks': 'ray' } } };
  writePreferences({ setItem(key, value) { saved = value; } }, { series: { style: 'candles' } }, extras);
  assert.deepEqual(readPreferences(storage(saved)).extras, extras);
});

test('new chart panes inherit symbol, timeframe, appearance, candle styling, and extras from the active chart', () => {
  const activeSnapshot = {
    symbol: 'oanda:XAU_USD',
    provider: 'oanda',
    timeframe: '60',
    priceStyle: 'heikin-ashi',
    bars: 1000,
    session: 'extended',
    watermark: true,
    replayWatermark: false,
    indicatorTitles: true,
    indicatorValues: false,
    statuslineParts: { ohlc: true, change: true },
  };
  const activeConfig = {
    candles: {
      upColor: '#26a69a',
      downColor: '#ef5350',
      wickUpColor: '#26a69a',
      wickDownColor: '#ef5350',
      borderUpColor: '#26a69a',
      borderDownColor: '#ef5350',
    },
    series: { style: 'heikin-ashi', spacing: 6 },
    layout: { background: '#ffffff', textColor: '#131722' },
    grid: { vertLines: { color: '#f0f3fa' }, horzLines: { color: '#f0f3fa' } },
    timeScale: { timezone: 'America/New_York' },
  };
  const activeExtras = {
    drawingTools: defaultExtras.drawingTools,
    theme: 'light',
    volume: { visible: true, upColor: '#26a69a', downColor: '#ef5350', heightPct: 25 },
    crosshair: 'both',
  };

  const { seed, extras: seededExtras } = createInheritedCellSeed(activeSnapshot, activeConfig, activeExtras);

  // Verifies the exact requirements from user prompt:
  // - Symbol: XAU_USD (with venue prefix preserved)
  // - Timeframe: 1H ('60')
  // - Appearance: Light theme background, text, grid, timezone
  // - Candle colors: #26a69a / #ef5350
  // - Volume & crosshair settings
  assert.equal(seed.symbol, 'oanda:XAU_USD');
  assert.equal(seed.provider, 'oanda');
  assert.equal(seed.timeframe, '60');
  assert.equal(seed.priceStyle, 'heikin-ashi');
  assert.equal(seed.bars, 1000);
  assert.equal(seed.session, 'extended');
  assert.equal(seed.watermark, true);
  assert.deepEqual(seed.statuslineParts, { ohlc: true, change: true });
  assert.deepEqual(seed.rendererConfig, activeConfig);
  assert.deepEqual(seed.indicators.natives, [
    {
      type: 'volume',
      inputs: { upColor: '#26a69a', downColor: '#ef5350', heightPct: 25 },
      hidden: false,
    },
  ]);
  assert.deepEqual(seededExtras, activeExtras);

  // Modifying the returned seed or activeConfig does not mutate each other (deep clone)
  seed.rendererConfig.candles.upColor = '#000000';
  assert.equal(activeConfig.candles.upColor, '#26a69a');
});

test('switching themes synchronizes all workspace panes without reverting to defaults', () => {
  const cellExtrasById = {
    chartA: { ...defaultExtras, theme: 'dark' },
    chartB: { ...defaultExtras, theme: 'dark', volume: { visible: false, upColor: '#111', downColor: '#222', heightPct: 15 } },
  };
  const knownCellIds = ['chartA', 'chartB', 'chartC', 'chartD'];

  const updated = syncWorkspaceThemeExtras(cellExtrasById, knownCellIds, 'light');

  assert.equal(updated.chartA.theme, 'light');
  assert.equal(updated.chartB.theme, 'light');
  // Individual pane customizations (like volume) are preserved
  assert.equal(updated.chartB.volume.visible, false);
  assert.equal(updated.chartB.volume.upColor, '#111');
  assert.equal(updated.chartC.theme, 'light');
  assert.equal(updated.chartD.theme, 'light');
});

