import { registerChartType, registerRendererLayer, type RendererLayerArgs, type SeriesDataEngine, type SeriesDataEngineHost } from '@luxalgo/vela/plugin';
import { platform } from '@platform';
import { formatVolume } from './volume-utils.mjs';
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

type BarFootprint = { time: number; levels: Record<string, Level> };
type FootprintData = { bars: BarFootprint[]; step: number; ticksPerRow: number };
export type FootprintMode = 'split' | 'delta' | 'total';
export type FootprintUnit = 'quote' | 'coin';

let mode: FootprintMode = 'split';
let unit: FootprintUnit = 'quote';
let ticksPerRow = 15;
let activeVenue: TradeVenue = 'binance';
let healthSink: ((health: FeedHealth) => void) | undefined;
const activeRestarts = new Set<() => void>();
const activePainters = new Set<() => void>();

export function setFootprintMode(next: FootprintMode) { mode = next; for (const repaint of activePainters) repaint(); }
export function setFootprintUnit(next: FootprintUnit) { unit = next; for (const repaint of activePainters) repaint(); }
export function setFootprintTicks(value: number) {
  ticksPerRow = Math.max(1, Math.min(100, Math.round(value)));
  for (const restart of activeRestarts) restart();
}
export function setTradeVenue(next: TradeVenue) { activeVenue = next; }
export function publishFeedHealth(health: FeedHealth) { healthSink?.(health); }
export function setFeedHealthSink(sink: (health: FeedHealth) => void) { healthSink = sink; }

function intervalMilliseconds(timeframe: string | number): number {
  const text = String(timeframe);
  if (/^\d+[dD]$/.test(text)) return Number.parseInt(text, 10) * 86_400_000;
  if (/^\d+[wW]$/.test(text)) return Number.parseInt(text, 10) * 7 * 86_400_000;
  if (/^\d+[mM]$/.test(text)) return Number.parseInt(text, 10) * 30 * 86_400_000;
  return Math.max(1, Number.parseInt(text, 10) || 1) * 60_000;
}

function createFootprintEngine(): SeriesDataEngine {
  let host: SeriesDataEngineHost | undefined;
  let active = false;
  let intervalMs = 60_000;
  let venue = activeVenue;
  let instrument = '';
  let rowStep = 0.01 * ticksPerRow;
  let engineTicksPerRow = ticksPerRow;
  let tradeTickSize = 0.01;
  let contractMultiplier = 1;
  let activeSubscription: TradeFeedSubscription | undefined;
  let pendingSubscription: Promise<TradeFeedSubscription> | undefined;
  let payload: FootprintData = { bars: [], step: rowStep, ticksPerRow };
  const data = new Map<number, Map<number, Level>>();
  const repaint = () => { if (active && host) host.pushData(payload); };
  const processedEventIds = new Set<string>();
  let historyLoaded = false;
  let pendingUpdates: NormalizedTrade[] = [];
  let restartRequested = false;

  const matching = (v: string, s: string) => v.toLowerCase() === venue && s.toUpperCase() === instrument;
  const flush = () => {
    if (!active || !host) return;
    const bars = [...data.entries()].map(([time, levels]) => ({ time, levels: Object.fromEntries([...levels.entries()].map(([price, value]) => [String(price), { ...value }])) })).sort((a, b) => a.time - b.time);
    payload = { bars, step: rowStep, ticksPerRow };
    host.pushData(payload);
  };
  const mergeUpdate = (event: NormalizedTrade) => {
    if (!matching(event.venue, event.instrument) || processedEventIds.has(event.sourceEventId)) return;
    processedEventIds.add(event.sourceEventId);
    if (processedEventIds.size > 100_000) processedEventIds.delete(processedEventIds.values().next().value!);
    const tickSize = Math.max(tradeTickSize, Number.EPSILON);
    const rowTicks = Math.max(1, engineTicksPerRow);
    const step = tickSize * rowTicks;
    const priceTick = Math.round(event.price / tickSize);
    const rowIndex = Math.floor(priceTick / rowTicks);
    const price = rowIndex * step + step / 2;
    const barTime = Math.floor(event.timestampMs / intervalMs) * intervalMs;
    let levels = data.get(barTime);
    if (!levels) data.set(barTime, levels = new Map());
    const level = levels.get(price) ?? { bid: 0, ask: 0, bidQuote: 0, askQuote: 0 };
    const size = event.size * (Number.isFinite(event.contractMultiplier) ? event.contractMultiplier : contractMultiplier);
    const quote = event.price * size;
    if (event.aggressorSide === 'sell') { level.bid += size; level.bidQuote += quote; }
    else { level.ask += size; level.askQuote += quote; }
    levels.set(price, level);
    if (data.size > 2_000) data.delete(Math.min(...data.keys()));
    flush();
  };
  const releaseFeed = async () => {
    const sub = activeSubscription;
    activeSubscription = undefined;
    if (sub) {
      await sub.unsubscribe().catch(() => undefined);
    }
    const pending = pendingSubscription;
    pendingSubscription = undefined;
    if (pending) {
      await pending.then((resolved) => resolved.unsubscribe().catch(() => undefined), () => undefined);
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
      healthSink?.({ venue, instrument, status: 'unavailable', tradesStored: 0, gapsDetected: 0, gapDetectionAvailable: false, historyNote: 'This data source has no aggressor-side trade feed. Quote tick counts and OHLCV bars cannot supply a volume footprint.' });
      flush();
      return;
    }
    if (!active || !host || !platform.market.supportsFootprint || !platform.market.subscribeTradeFeed) {
      healthSink?.({ venue, instrument, status: 'web-unavailable', tradesStored: 0, gapsDetected: 0, gapDetectionAvailable: false, historyNote: 'Volume Footprint requires the desktop trade-level orderflow engine. Switch to Candles, Hollow Candles, or Bar Replay on web.' });
      flush();
      return;
    }
    historyLoaded = false;
    pendingUpdates = [];
    try {
      engineTicksPerRow = ticksPerRow;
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
        data.set(bar.time, new Map(bar.levels.map((level) => [level.price, { bid: level.bid, ask: level.ask, bidQuote: level.bidQuote, askQuote: level.askQuote }])));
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
      healthSink?.({ venue, instrument, status: 'error', tradesStored: 0, gapsDetected: 0, gapDetectionAvailable: false, historyNote: String(error) });
    }
  };
  return {
    start(nextHost: SeriesDataEngineHost) {
      host = nextHost; active = true;
      venue = (host.data.resolve(host.symbol)?.provider ?? activeVenue) as TradeVenue;
      instrument = host.symbol.toUpperCase().split(':').pop()!.replace(/[^A-Z0-9:/_-]/g, '');
      intervalMs = intervalMilliseconds(host.timeframe);
      data.clear(); payload = { bars: [], step: rowStep, ticksPerRow };
      activeRestarts.add(restart); activePainters.add(repaint);
      void initialize();
    },
    suspend() { active = false; activeRestarts.delete(restart); void releaseFeed(); },
    resume() { if (host) { active = true; activeRestarts.add(restart); activePainters.add(repaint); void initialize(); } },
    stop() { active = false; activeRestarts.delete(restart); activePainters.delete(repaint); void releaseFeed(); data.clear(); processedEventIds.clear(); pendingUpdates = []; },
  };
}

registerChartType({ id: 'footprint', label: 'Volume Footprint', basePainting: 'none', dataEngine: createFootprintEngine });
registerRendererLayer({
  id: 'footprint', placement: 'above-data', repaintOnCursor: true,
  create() {
    let canvas: HTMLCanvasElement | undefined;
    return {
      mount(element) { canvas = element; },
      render(args: RendererLayerArgs) {
        const context = canvas?.getContext('2d');
        if (!canvas || !context) return;
        const dpr = args.coords.dpr || 1;
        const width = canvas.width / dpr;
        const height = canvas.height / dpr;
        context.setTransform(dpr, 0, 0, dpr, 0, 0);
        context.clearRect(0, 0, width, height);
        if (args.priceStyle !== 'footprint') return;
        const payload = args.data as FootprintData | undefined;
        if (!payload?.bars.length || !args.bars.length) {
          context.fillStyle = args.theme.textColor;
          context.font = '10px Inter, sans-serif';
          context.fillText(
            platform.market.supportsFootprint
              ? 'Waiting for market-data service…'
              : 'Volume Footprint requires the desktop app. Switch chart style to Candles for live web feeds.',
            18,
            24,
          );
          return;
        }
        const byTime = new Map<number, BarFootprint>(payload.bars.map((bar): [number, BarFootprint] => [bar.time, bar]));
        const maxTotal = Math.max(1, ...payload.bars.flatMap((bar) => Object.entries(bar.levels).map(([, value]) => unit === 'quote' ? value.bidQuote + value.askQuote : value.bid + value.ask)));
        const step = payload.step || 0.01;
        const interval = args.coords.barInterval;
        const visible: Array<{ x: number; width: number; levels: Array<[number, Level]> }> = [];
        args.bars.forEach((bar, index) => {
          const footprint = byTime.get(Math.floor(bar.time / interval) * interval);
          if (!footprint) return;
          const x0 = args.coords.logicalToX(index - 0.42); const x1 = args.coords.logicalToX(index + 0.42);
          const x = Math.min(x0, x1); const barWidth = Math.max(9, Math.abs(x1 - x0));
          if (x + barWidth < 0 || x > width) return;
          visible.push({ x, width: barWidth, levels: Object.entries(footprint.levels).map(([price, value]) => [Number(price), value] as [number, Level]).sort((a, b) => b[0] - a[0]) });
        });
        for (const candle of visible) {
          const half = mode === 'split' ? candle.width / 2 : candle.width;
          for (const [price, value] of candle.levels) {
            const top = args.coords.priceToY(price + step / 2, args.scale, args.bounds);
            const bottom = args.coords.priceToY(price - step / 2, args.scale, args.bounds);
            const cellTop = Math.max(args.bounds.top, Math.min(top, bottom));
            const cellHeight = Math.max(10, Math.min(args.bounds.height, Math.abs(bottom - top)));
            if (cellTop + cellHeight < args.bounds.top || cellTop > args.bounds.top + args.bounds.height) continue;
            const bid = unit === 'quote' ? value.bidQuote : value.bid;
            const ask = unit === 'quote' ? value.askQuote : value.ask;
            const total = bid + ask;
            if (mode === 'split') {
              context.fillStyle = `rgba(119,127,137,${0.2 + Math.min(0.65, bid / maxTotal * 1.2)})`; context.fillRect(candle.x, cellTop, half - 1, cellHeight - 1);
              context.fillStyle = `rgba(177,100,79,${0.2 + Math.min(0.65, ask / maxTotal * 1.2)})`; context.fillRect(candle.x + half, cellTop, half - 1, cellHeight - 1);
              if (cellHeight >= 12 && half >= 22) { context.fillStyle = args.theme.textColor; context.font = '9px "Roboto Mono",monospace'; context.textAlign = 'center'; context.textBaseline = 'middle'; context.fillText(formatVolume(bid), candle.x + half / 2, cellTop + cellHeight / 2); context.fillText(formatVolume(ask), candle.x + half + half / 2, cellTop + cellHeight / 2); }
            } else if (mode === 'delta') {
              const delta = ask - bid; context.fillStyle = delta >= 0 ? `rgba(188,104,82,${0.22 + Math.abs(delta) / Math.max(1, total) * 0.68})` : `rgba(104,128,145,${0.22 + Math.abs(delta) / Math.max(1, total) * 0.68})`; context.fillRect(candle.x, cellTop, candle.width - 1, cellHeight - 1);
              if (cellHeight >= 12 && candle.width >= 23) { context.fillStyle = args.theme.textColor; context.font = '9px "Roboto Mono",monospace'; context.textAlign = 'center'; context.textBaseline = 'middle'; context.fillText(formatVolume(delta), candle.x + candle.width / 2, cellTop + cellHeight / 2); }
            } else {
              context.fillStyle = `rgba(153,158,164,${0.15 + Math.min(1, total / maxTotal) * 0.68})`; context.fillRect(candle.x, cellTop, candle.width - 1, cellHeight - 1);
              if (cellHeight >= 12 && candle.width >= 23) { context.fillStyle = args.theme.textColor; context.font = '9px "Roboto Mono",monospace'; context.textAlign = 'center'; context.textBaseline = 'middle'; context.fillText(formatVolume(total), candle.x + candle.width / 2, cellTop + cellHeight / 2); }
            }
          }
        }
        context.textAlign = 'start';
      },
      destroy() { canvas = undefined; },
    };
  },
});
