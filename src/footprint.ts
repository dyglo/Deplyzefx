import {
  registerChartType,
  registerRendererLayer,
  type RendererLayerArgs,
  type SeriesDataEngine,
  type SeriesDataEngineHost,
} from '@luxalgo/vela/plugin';
import { platform } from '@platform';
import {
  distributeIntrabarCandle,
  finalizeFootprintBars,
  inferTickSize,
  intervalMsFromTimeframe,
  mergeTradeIntoBuckets,
  normalizeFootprintSettings,
  readFootprintSettings,
  selectSubGranularity,
  writeFootprintSettings,
} from './lib/footprint/aggregator';
import { renderFootprintFrame } from './lib/footprint/renderer';
import {
  DEFAULT_FOOTPRINT_SETTINGS,
  type FootprintDataSourceKind,
  type FootprintDisplayMode,
  type FootprintPayload,
  type FootprintSettings,
  type FootprintUnit,
  type IntrabarCandle,
} from './lib/footprint/types';
import {
  fetchWebIntrabarCandles,
  subscribeBinanceAggTrades,
  subscribeCoinbaseMatches,
  subscribeHyperliquidTrades,
} from './lib/footprint/web-feed';
import {
  isGatewayVenue,
  type FeedHealth,
  type FootprintHistory,
  type Level,
  type NormalizedTrade,
  type TradeFeedSubscription,
  type TradeVenue,
} from './lib/platform/types';

export { isGatewayVenue, type FeedHealth, type FootprintHistory, type TradeVenue };
export type FootprintMode = FootprintDisplayMode;
export type { FootprintSettings, FootprintUnit };

let currentSettings: FootprintSettings = {
  ...DEFAULT_FOOTPRINT_SETTINGS,
  colors: { ...DEFAULT_FOOTPRINT_SETTINGS.colors },
};
let activeVenue: TradeVenue = 'binance';
let healthSink: ((health: FeedHealth) => void) | undefined;
const activeRebuckets = new Set<() => void>();
const activePainters = new Set<() => void>();
const settingsListeners = new Set<(settings: FootprintSettings) => void>();

export function hydrateFootprintSettings(): FootprintSettings {
  currentSettings = readFootprintSettings(platform.storage);
  for (const listener of settingsListeners) listener(currentSettings);
  for (const rebucket of activeRebuckets) rebucket();
  return currentSettings;
}

export function getFootprintSettings(): FootprintSettings {
  return currentSettings;
}

export function subscribeFootprintSettings(
  listener: (settings: FootprintSettings) => void,
): () => void {
  settingsListeners.add(listener);
  listener(currentSettings);
  return () => settingsListeners.delete(listener);
}

export function updateFootprintSettings(next: FootprintSettings): void {
  const prevTicks = currentSettings.ticksPerRow;
  currentSettings = normalizeFootprintSettings(next);
  writeFootprintSettings(platform.storage, currentSettings);
  for (const listener of settingsListeners) listener(currentSettings);
  if (currentSettings.ticksPerRow !== prevTicks) {
    for (const rebucket of activeRebuckets) rebucket();
  } else {
    for (const repaint of activePainters) repaint();
  }
}

export function setFootprintMode(next: FootprintDisplayMode): void {
  updateFootprintSettings({ ...currentSettings, mode: next });
}

export function setFootprintUnit(next: FootprintUnit): void {
  updateFootprintSettings({ ...currentSettings, unit: next });
}

export function setFootprintTicks(value: number): void {
  updateFootprintSettings({
    ...currentSettings,
    ticksPerRow: Math.max(1, Math.min(200, Math.round(value || 1))),
  });
}

export function setTradeVenue(next: TradeVenue): void {
  activeVenue = next;
}

export function publishFeedHealth(health: FeedHealth): void {
  healthSink?.(health);
}

export function setFeedHealthSink(sink: (health: FeedHealth) => void): void {
  healthSink = sink;
}

function createDesktopFootprintEngine(): SeriesDataEngine {
  let host: SeriesDataEngineHost | undefined;
  let active = false;
  let intervalMs = 60_000;
  let venue = activeVenue;
  let instrument = '';
  let rowStep = 0.01 * currentSettings.ticksPerRow;
  let engineTicksPerRow = currentSettings.ticksPerRow;
  let tradeTickSize = 0.01;
  let contractMultiplier = 1;
  let activeSubscription: TradeFeedSubscription | undefined;
  let pendingSubscription: Promise<TradeFeedSubscription> | undefined;
  let payload: FootprintPayload = {
    barsByTime: new Map(),
    step: rowStep,
    ticksPerRow: currentSettings.ticksPerRow,
    sourceKind: 'desktop-rust',
    estimated: false,
    unitLabel: { base: 'Coin', quote: 'USD' },
    dataVersion: 0,
  };
  let dataVersion = 0;
  const data = new Map<number, Map<number, Level>>();
  const processedEventIds = new Set<string>();
  let historyLoaded = false;
  let pendingUpdates: NormalizedTrade[] = [];
  let restartRequested = false;

  const matching = (v: string, s: string) =>
    v.toLowerCase() === venue && s.toUpperCase() === instrument;

  const repaint = () => {
    if (active && host) host.pushData({ ...payload });
  };

  const flush = (statusMessage?: string) => {
    if (!active || !host) return;
    dataVersion++;
    payload = {
      barsByTime: finalizeFootprintBars(data),
      step: rowStep,
      ticksPerRow: engineTicksPerRow,
      sourceKind: 'desktop-rust',
      estimated: false,
      unitLabel: { base: 'Coin', quote: 'USD' },
      dataVersion,
      statusMessage,
    };
    host.pushData(payload);
  };

  const mergeUpdate = (event: NormalizedTrade) => {
    if (!matching(event.venue, event.instrument) || processedEventIds.has(event.sourceEventId)) {
      return;
    }
    processedEventIds.add(event.sourceEventId);
    if (processedEventIds.size > 100_000) {
      processedEventIds.delete(processedEventIds.values().next().value!);
    }
    mergeTradeIntoBuckets(event, intervalMs, tradeTickSize, engineTicksPerRow, contractMultiplier, data);
    if (data.size > 2_000) data.delete(Math.min(...data.keys()));
    flush();
  };

  const releaseFeed = async () => {
    const sub = activeSubscription;
    activeSubscription = undefined;
    if (sub) await sub.unsubscribe().catch(() => undefined);
    const pending = pendingSubscription;
    pendingSubscription = undefined;
    if (pending) {
      await pending.then(
        (resolved) => resolved.unsubscribe().catch(() => undefined),
        () => undefined,
      );
    }
  };

  const restart = async () => {
    if (!active || !host) return;
    restartRequested = true;
    await releaseFeed();
    if (!active) return;
    restartRequested = false;
    await initialize();
  };

  const initialize = async () => {
    if (isGatewayVenue(venue) || venue === 'local') {
      const msg =
        'This desktop data source has no aggressor-side trade feed. Switch to a crypto venue or use web intrabar mode.';
      healthSink?.({
        venue,
        instrument,
        status: 'unavailable',
        tradesStored: 0,
        gapsDetected: 0,
        gapDetectionAvailable: false,
        historyNote: msg,
      });
      flush(msg);
      return;
    }
    if (!active || !host || !platform.market.subscribeTradeFeed) {
      flush('Waiting for market-data service…');
      return;
    }
    historyLoaded = false;
    pendingUpdates = [];
    try {
      engineTicksPerRow = currentSettings.ticksPerRow;
      const request = platform.market.subscribeTradeFeed(
        { venue, instrument, barIntervalMs: intervalMs, ticksPerRow: engineTicksPerRow },
        {
          onTrade: (trade) => {
            if (historyLoaded) mergeUpdate(trade);
            else pendingUpdates.push(trade);
          },
          onHealth: (health) => {
            if (matching(health.venue, health.instrument)) healthSink?.(health);
          },
        },
      );
      pendingSubscription = request;
      const subscription = await request;
      if (pendingSubscription === request) pendingSubscription = undefined;
      if (!active || restartRequested) {
        await subscription.unsubscribe().catch(() => undefined);
        return;
      }
      activeSubscription = subscription;
      const { info, history } = subscription;
      tradeTickSize = info.tickSize;
      contractMultiplier = info.contractMultiplier || 1;
      rowStep = history.step || info.tickSize * engineTicksPerRow;
      data.clear();
      processedEventIds.clear();
      for (const id of history.sourceEventIds) processedEventIds.add(id);
      for (const bar of history.bars) {
        data.set(
          bar.time,
          new Map(
            bar.levels.map((level) => [
              level.price,
              {
                bid: level.bid,
                ask: level.ask,
                bidQuote: level.bidQuote,
                askQuote: level.askQuote,
              },
            ]),
          ),
        );
      }
      while (data.size > 2_000) data.delete(Math.min(...data.keys()));
      historyLoaded = true;
      for (const update of pendingUpdates) mergeUpdate(update);
      pendingUpdates = [];
      healthSink?.({
        venue: history.venue,
        instrument: history.instrument,
        status: 'live',
        coverageStartMs: history.coverageStartMs,
        coverageEndMs: history.coverageEndMs,
        tradesStored: history.trades,
        gapsDetected: history.gapsDetected,
        gapDetectionAvailable: info.gapDetectionAvailable,
        quoteCurrency: history.quoteCurrency,
        historyNote: history.historyNote,
      });
      flush();
    } catch (error) {
      historyLoaded = true;
      pendingUpdates = [];
      const errText = String(error);
      healthSink?.({
        venue,
        instrument,
        status: 'error',
        tradesStored: 0,
        gapsDetected: 0,
        gapDetectionAvailable: false,
        historyNote: errText,
        lastError: errText,
      });
      flush(errText);
    }
  };

  return {
    start(nextHost: SeriesDataEngineHost) {
      host = nextHost;
      active = true;
      venue = (host.data.resolve(host.symbol)?.provider ?? activeVenue) as TradeVenue;
      instrument = host.symbol.toUpperCase().split(':').pop()!.replace(/[^A-Z0-9:/_.-]/g, '');
      intervalMs = intervalMsFromTimeframe(host.timeframe);
      data.clear();
      activeRebuckets.add(restart);
      activePainters.add(repaint);
      void initialize();
    },
    suspend() {
      active = false;
      activeRebuckets.delete(restart);
      void releaseFeed();
    },
    resume() {
      if (host) {
        active = true;
        activeRebuckets.add(restart);
        activePainters.add(repaint);
        void initialize();
      }
    },
    stop() {
      active = false;
      activeRebuckets.delete(restart);
      activePainters.delete(repaint);
      void releaseFeed();
      data.clear();
      processedEventIds.clear();
      pendingUpdates = [];
    },
  };
}

function createWebFootprintEngine(): SeriesDataEngine {
  let host: SeriesDataEngineHost | undefined;
  let active = false;
  let intervalMs = 60_000;
  let venue: TradeVenue = activeVenue;
  let instrument = '';
  let tickSize = 0.01;
  let sourceKind: FootprintDataSourceKind = 'intrabar-ticks';
  let estimated = true;
  let quoteCurrency = 'USD';
  let historyNote = '';
  let lastViewportRange: { from: number; to: number } | null = null;
  let viewportDebounce: ReturnType<typeof setTimeout> | null = null;
  let livePollTimer: ReturnType<typeof setTimeout> | null = null;
  let fetchController: AbortController | null = null;
  let unsubscribeLiveTrades: (() => void) | null = null;
  let liveSnapshotCutoffMs = 0;
  let liveFlushTimer: ReturnType<typeof setTimeout> | null = null;

  const subCandlesByTime = new Map<number, IntrabarCandle>();
  const liveTrades: NormalizedTrade[] = [];
  const seenTradeIds = new Set<string>();
  const fetchedWindows: Array<[number, number]> = [];

  let payload: FootprintPayload = {
    barsByTime: new Map(),
    step: tickSize * currentSettings.ticksPerRow,
    ticksPerRow: currentSettings.ticksPerRow,
    sourceKind,
    estimated,
    unitLabel: { base: 'Coin', quote: 'USD' },
    dataVersion: 0,
  };
  let dataVersion = 0;

  const repaint = () => {
    if (active && host) host.pushData({ ...payload });
  };

  const rebucketAndPush = (statusMessage?: string) => {
    if (!active || !host) return;
    const ticksPerRow = currentSettings.ticksPerRow;
    const step = tickSize * ticksPerRow;
    const raw = new Map<number, Map<number, Level>>();

    // Track the latest closed sub-candle boundary + snapshot cutoff so live trades NEVER double-count
    let latestClosedSubCandleEnd = 0;
    const { subIntervalMs } = selectSubGranularity(intervalMs, venue);

    for (const sub of subCandlesByTime.values()) {
      distributeIntrabarCandle(sub, intervalMs, tickSize, ticksPerRow, raw);
      const end = sub.time + subIntervalMs;
      if (end <= liveSnapshotCutoffMs && end > latestClosedSubCandleEnd) {
        latestClosedSubCandleEnd = end;
      }
    }

    const tradeCutoff = Math.max(liveSnapshotCutoffMs, latestClosedSubCandleEnd);
    for (const trade of liveTrades) {
      if (trade.timestampMs > tradeCutoff) {
        mergeTradeIntoBuckets(trade, intervalMs, tickSize, ticksPerRow, 1, raw);
      }
    }

    const barsByTime = finalizeFootprintBars(raw);
    dataVersion++;
    payload = {
      barsByTime,
      step,
      ticksPerRow,
      sourceKind,
      estimated,
      unitLabel: {
        base: venue === 'oanda' ? 'Ticks' : 'Coin',
        quote: quoteCurrency,
      },
      dataVersion,
      statusMessage,
    };
    host.pushData(payload);
  };

  const isRangeCovered = (fromMs: number, toMs: number): boolean => {
    for (const [start, end] of fetchedWindows) {
      if (start <= fromMs && end >= toMs) return true;
    }
    return false;
  };

  const recordCovered = (fromMs: number, toMs: number) => {
    fetchedWindows.push([fromMs, toMs]);
    if (fetchedWindows.length > 24) fetchedWindows.shift();
  };

  const loadRange = async (fromMs: number, toMs: number, force = false) => {
    if (!active || !host) return;
    const safeTo = Math.max(fromMs + intervalMs, toMs);
    if (!force && isRangeCovered(fromMs, safeTo)) return;

    fetchController?.abort();
    fetchController = new AbortController();
    const { signal } = fetchController;

    host.pushPending([[fromMs, safeTo]]);

    try {
      const bars = host.bars();
      const samplePrice = bars.length > 0 ? bars[bars.length - 1].close : undefined;
      tickSize = inferTickSize(venue, instrument, samplePrice);

      const snapshotRequestedAt = Date.now();
      const result = await fetchWebIntrabarCandles({
        venue,
        symbol: instrument,
        barIntervalMs: intervalMs,
        fromMs,
        toMs: safeTo,
        fallbackGetBars: (tf, f, t) =>
          platform.market.getBars(venue, instrument, tf, { from: f, to: t, limit: 1500 }),
        signal,
      });

      if (!active || signal.aborted) return;
      if (safeTo >= snapshotRequestedAt - intervalMs) {
        liveSnapshotCutoffMs = Math.max(liveSnapshotCutoffMs, snapshotRequestedAt);
      }

      sourceKind = result.sourceKind;
      estimated = result.estimated;
      quoteCurrency = result.quoteCurrency;
      historyNote = result.historyNote;

      for (const c of result.candles) {
        subCandlesByTime.set(c.time, c);
      }
      // Keep memory bounded (~18k sub-candles max)
      if (subCandlesByTime.size > 18_000) {
        const sortedTimes = [...subCandlesByTime.keys()].sort((a, b) => a - b);
        const dropCount = subCandlesByTime.size - 15_000;
        for (let i = 0; i < dropCount; i++) subCandlesByTime.delete(sortedTimes[i]);
      }

      if (result.candles.length > 0) {
        recordCovered(fromMs, safeTo);
      }

      const allTimes = [...subCandlesByTime.keys()];
      const covStart = allTimes.length ? Math.min(...allTimes) : null;
      const covEnd = allTimes.length ? Math.max(...allTimes) : null;

      healthSink?.({
        venue,
        instrument,
        status: 'live',
        coverageStartMs: covStart,
        coverageEndMs: covEnd,
        tradesStored: subCandlesByTime.size + liveTrades.length,
        gapsDetected: 0,
        gapDetectionAvailable: false,
        quoteCurrency,
        historyNote,
      });

      host.pushPending([]);
      rebucketAndPush(
        result.candles.length === 0 && subCandlesByTime.size === 0
          ? result.historyNote
          : undefined,
      );
    } catch (error) {
      if (!active || signal.aborted) return;
      host.pushPending([]);
      const message = error instanceof Error ? error.message : String(error);
      healthSink?.({
        venue,
        instrument,
        status: 'error',
        tradesStored: subCandlesByTime.size,
        gapsDetected: 0,
        gapDetectionAvailable: false,
        quoteCurrency,
        historyNote: message,
        lastError: message,
      });
      rebucketAndPush(subCandlesByTime.size === 0 ? message : undefined);
    }
  };

  const computeInitialWindow = (): { fromMs: number; toMs: number } => {
    const bars = host?.bars() ?? [];
    if (bars.length > 0) {
      const lastBar = bars[bars.length - 1];
      const windowBars = Math.min(bars.length, 45);
      const firstBar = bars[Math.max(0, bars.length - windowBars)];
      return {
        fromMs: firstBar.time,
        toMs: lastBar.time + intervalMs,
      };
    }
    const now = Date.now();
    return {
      fromMs: now - intervalMs * 40,
      toMs: now,
    };
  };

  const stopLiveFeeds = () => {
    if (viewportDebounce) {
      clearTimeout(viewportDebounce);
      viewportDebounce = null;
    }
    if (livePollTimer) {
      clearTimeout(livePollTimer);
      livePollTimer = null;
    }
    if (liveFlushTimer) {
      clearTimeout(liveFlushTimer);
      liveFlushTimer = null;
    }
    fetchController?.abort();
    fetchController = null;
    unsubscribeLiveTrades?.();
    unsubscribeLiveTrades = null;
  };

  const startLiveFeeds = () => {
    if (!active || !host || !host.live) return;

    const handleLiveTrade = (trade: NormalizedTrade) => {
      if (!active || seenTradeIds.has(trade.sourceEventId)) return;
      seenTradeIds.add(trade.sourceEventId);
      liveTrades.push(trade);
      if (liveTrades.length > 25_000) {
        const removed = liveTrades.splice(0, 5_000);
        for (const item of removed) seenTradeIds.delete(item.sourceEventId);
      }
      // Coalesce high-frequency trade bursts (~16 fps data push, 60 fps canvas pan/zoom)
      if (!liveFlushTimer) {
        liveFlushTimer = setTimeout(() => {
          liveFlushTimer = null;
          if (active) rebucketAndPush();
        }, 60);
      }
    };

    const handleLiveHealth = (partial: Partial<FeedHealth>) => {
      if (!active) return;
      healthSink?.({
        venue,
        instrument,
        status: partial.status ?? 'live',
        lastMessageMs: partial.lastMessageMs,
        tradesStored: subCandlesByTime.size + liveTrades.length,
        gapsDetected: 0,
        gapDetectionAvailable: false,
        quoteCurrency,
        historyNote: historyNote || `${venue.toUpperCase()} live trade orderflow`,
      });
    };

    if (venue === 'binance') {
      unsubscribeLiveTrades = subscribeBinanceAggTrades(instrument, handleLiveTrade, handleLiveHealth);
      return;
    }
    if (venue === 'coinbase') {
      unsubscribeLiveTrades = subscribeCoinbaseMatches(instrument, handleLiveTrade, handleLiveHealth);
      return;
    }
    if (venue === 'hyperliquid') {
      unsubscribeLiveTrades = subscribeHyperliquidTrades(instrument, handleLiveTrade, handleLiveHealth);
      return;
    }

    // For OANDA: poll forming bar's sub-candles every 6 seconds
    const schedulePoll = () => {
      if (!active || !host?.live) return;
      livePollTimer = setTimeout(async () => {
        if (!active || !host?.live) return;
        if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
          schedulePoll();
          return;
        }
        const now = Date.now();
        await loadRange(now - intervalMs * 2, now, true);
        schedulePoll();
      }, 6_000);
    };
    schedulePoll();
  };

  const bootstrap = () => {
    const win = lastViewportRange
      ? { fromMs: lastViewportRange.from - intervalMs * 4, toMs: lastViewportRange.to + intervalMs * 2 }
      : computeInitialWindow();
    void loadRange(win.fromMs, win.toMs, false);
    startLiveFeeds();
  };

  return {
    start(nextHost: SeriesDataEngineHost) {
      host = nextHost;
      active = true;
      venue = (host.data.resolve(host.symbol)?.provider ?? activeVenue) as TradeVenue;
      instrument = host.symbol.toUpperCase().split(':').pop()!.replace(/[^A-Z0-9:/_.-]/g, '');
      intervalMs = intervalMsFromTimeframe(host.timeframe);
      subCandlesByTime.clear();
      liveTrades.length = 0;
      seenTradeIds.clear();
      fetchedWindows.length = 0;
      lastViewportRange = null;
      activeRebuckets.add(rebucketAndPush);
      activePainters.add(repaint);
      bootstrap();
    },
    onViewport(range: { from: number; to: number }) {
      if (!active || !host) return;
      lastViewportRange = range;
      if (viewportDebounce) clearTimeout(viewportDebounce);
      viewportDebounce = setTimeout(() => {
        if (!active || !host) return;
        const pad = intervalMs * 4;
        const bars = host.bars();
        const maxBarTime = bars.length > 0 ? bars[bars.length - 1].time + intervalMs : range.to;
        const clampedTo = Math.min(range.to + pad, maxBarTime);
        const clampedFrom = Math.max(0, range.from - pad);
        if (clampedTo > clampedFrom) {
          void loadRange(clampedFrom, clampedTo, false);
        }
      }, 220);
    },
    onBars() {
      if (!active || !host) return;
      // In Bar Replay, stepping reveals new bars; ensure their range is loaded
      const bars = host.bars();
      if (bars.length === 0) return;
      const last = bars[bars.length - 1];
      if (!payload.barsByTime.has(Math.floor(last.time / intervalMs) * intervalMs)) {
        const fromMs = bars[Math.max(0, bars.length - 25)].time;
        void loadRange(fromMs, last.time + intervalMs, false);
      } else {
        repaint();
      }
    },
    suspend() {
      active = false;
      activeRebuckets.delete(rebucketAndPush);
      stopLiveFeeds();
    },
    resume() {
      if (!host) return;
      active = true;
      activeRebuckets.add(rebucketAndPush);
      activePainters.add(repaint);
      rebucketAndPush();
      startLiveFeeds();
    },
    stop() {
      active = false;
      activeRebuckets.delete(rebucketAndPush);
      activePainters.delete(repaint);
      stopLiveFeeds();
      subCandlesByTime.clear();
      liveTrades.length = 0;
      seenTradeIds.clear();
      fetchedWindows.length = 0;
    },
  };
}

function createFootprintEngine(): SeriesDataEngine {
  return platform.target === 'desktop'
    ? createDesktopFootprintEngine()
    : createWebFootprintEngine();
}

registerChartType({
  id: 'footprint',
  label: 'Volume Footprint',
  basePainting: 'none',
  dataEngine: createFootprintEngine,
});

registerRendererLayer({
  id: 'footprint',
  placement: 'above-data',
  repaintOnCursor: true,
  create() {
    let canvas: HTMLCanvasElement | undefined;
    return {
      mount(element) {
        canvas = element;
      },
      render(args: RendererLayerArgs) {
        const context = canvas?.getContext('2d');
        if (!canvas || !context) return;
        renderFootprintFrame(context, canvas, args, currentSettings);
      },
      destroy() {
        canvas = undefined;
      },
    };
  },
});
