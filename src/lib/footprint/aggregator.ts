import type { OHLCV } from '@luxalgo/vela';
import type { Level, NormalizedTrade, TradeVenue } from '../platform/types.ts';
import {
  DEFAULT_FOOTPRINT_COLORS,
  DEFAULT_FOOTPRINT_SETTINGS,
  FOOTPRINT_SETTINGS_KEY,
  type BarImbalanceResult,
  type ComputedBarFootprint,
  type ComputedLevel,
  type FootprintDisplayMode,
  type FootprintSettings,
  type ImbalanceRay,
  type IntrabarCandle,
  type VisibleProfile,
  type VisibleProfileLevel,
} from './types.ts';

const MAX_BINS_PER_SUBBAR = 240;
const LEGACY_BID_GREY = '#7a828e';
const LEGACY_ASK_CHOCOLATE = '#b76752';
const VALUE_AREA_PCT = 0.7;

export function intervalMsFromTimeframe(timeframe: string | number): number {
  const text = String(timeframe).trim();
  if (/^\d+[dD]$/.test(text) || text.toUpperCase() === 'D') {
    return (Number.parseInt(text, 10) || 1) * 86_400_000;
  }
  if (/^\d+[wW]$/.test(text) || text.toUpperCase() === 'W') {
    return (Number.parseInt(text, 10) || 1) * 7 * 86_400_000;
  }
  if (/^\d+[mM]$/.test(text) || text.toUpperCase() === 'M') {
    return (Number.parseInt(text, 10) || 1) * 30 * 86_400_000;
  }
  return Math.max(1, Number.parseInt(text, 10) || 1) * 60_000;
}

export function normalizeDisplayMode(raw: unknown): FootprintDisplayMode {
  if (raw === 'split' || raw === 'stacked' || raw === 'stacked-delta' || raw === 'cluster') {
    return raw;
  }
  if (raw === 'delta') return 'stacked-delta';
  if (raw === 'total') return 'stacked';
  return DEFAULT_FOOTPRINT_SETTINGS.mode;
}

export function normalizeFootprintSettings(raw: unknown): FootprintSettings {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_FOOTPRINT_SETTINGS, colors: { ...DEFAULT_FOOTPRINT_COLORS } };
  }
  const obj = raw as Record<string, unknown>;
  const rawColors = (obj.colors && typeof obj.colors === 'object' ? obj.colors : {}) as Record<string, unknown>;
  const pickColor = (val: unknown, fallback: string) =>
    typeof val === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(val.trim()) ? val.trim() : fallback;
  const ticks =
    typeof obj.ticksPerRow === 'number' && Number.isFinite(obj.ticksPerRow)
      ? Math.max(1, Math.min(200, Math.round(obj.ticksPerRow)))
      : DEFAULT_FOOTPRINT_SETTINGS.ticksPerRow;
  const profileWidthPct =
    typeof obj.profileWidthPct === 'number' && Number.isFinite(obj.profileWidthPct)
      ? Math.max(10, Math.min(35, Math.round(obj.profileWidthPct)))
      : DEFAULT_FOOTPRINT_SETTINGS.profileWidthPct;
  const imbalanceRatio =
    typeof obj.imbalanceRatio === 'number' && Number.isFinite(obj.imbalanceRatio)
      ? Math.max(110, Math.min(1000, Math.round(obj.imbalanceRatio)))
      : DEFAULT_FOOTPRINT_SETTINGS.imbalanceRatio;
  const imbalanceMinVolume =
    typeof obj.imbalanceMinVolume === 'number' && Number.isFinite(obj.imbalanceMinVolume)
      ? Math.max(0, obj.imbalanceMinVolume)
      : DEFAULT_FOOTPRINT_SETTINGS.imbalanceMinVolume;

  let bidColor = pickColor(rawColors.bidColor, DEFAULT_FOOTPRINT_COLORS.bidColor);
  let askColor = pickColor(rawColors.askColor, DEFAULT_FOOTPRINT_COLORS.askColor);
  // Seamlessly upgrade legacy chocolate/grey defaults to DeplyzeFX's canonical red/green
  if (
    bidColor.toLowerCase() === LEGACY_BID_GREY &&
    askColor.toLowerCase() === LEGACY_ASK_CHOCOLATE
  ) {
    bidColor = DEFAULT_FOOTPRINT_COLORS.bidColor;
    askColor = DEFAULT_FOOTPRINT_COLORS.askColor;
  }

  return {
    mode: normalizeDisplayMode(obj.mode),
    unit: obj.unit === 'coin' ? 'coin' : 'quote',
    ticksPerRow: ticks,
    showPoc: typeof obj.showPoc === 'boolean' ? obj.showPoc : DEFAULT_FOOTPRINT_SETTINGS.showPoc,
    showCandleSpine:
      typeof obj.showCandleSpine === 'boolean'
        ? obj.showCandleSpine
        : DEFAULT_FOOTPRINT_SETTINGS.showCandleSpine,
    showCrosshairTable:
      typeof obj.showCrosshairTable === 'boolean'
        ? obj.showCrosshairTable
        : DEFAULT_FOOTPRINT_SETTINGS.showCrosshairTable,
    showProfile:
      typeof obj.showProfile === 'boolean'
        ? obj.showProfile
        : DEFAULT_FOOTPRINT_SETTINGS.showProfile,
    profileMode: obj.profileMode === 'stacked' ? 'stacked' : 'split',
    profileWidthPct,
    showProfilePoc:
      typeof obj.showProfilePoc === 'boolean'
        ? obj.showProfilePoc
        : DEFAULT_FOOTPRINT_SETTINGS.showProfilePoc,
    showImbalances:
      typeof obj.showImbalances === 'boolean'
        ? obj.showImbalances
        : DEFAULT_FOOTPRINT_SETTINGS.showImbalances,
    imbalanceRatio,
    imbalanceMinVolume,
    showImbalanceRays:
      typeof obj.showImbalanceRays === 'boolean'
        ? obj.showImbalanceRays
        : DEFAULT_FOOTPRINT_SETTINGS.showImbalanceRays,
    colors: {
      bidColor,
      askColor,
      deltaPosColor: pickColor(rawColors.deltaPosColor, DEFAULT_FOOTPRINT_COLORS.deltaPosColor),
      deltaNegColor: pickColor(rawColors.deltaNegColor, DEFAULT_FOOTPRINT_COLORS.deltaNegColor),
      pocBorderColor: pickColor(rawColors.pocBorderColor, DEFAULT_FOOTPRINT_COLORS.pocBorderColor),
      textColor: pickColor(rawColors.textColor, DEFAULT_FOOTPRINT_COLORS.textColor),
      buyImbalanceColor: pickColor(
        rawColors.buyImbalanceColor,
        DEFAULT_FOOTPRINT_COLORS.buyImbalanceColor,
      ),
      sellImbalanceColor: pickColor(
        rawColors.sellImbalanceColor,
        DEFAULT_FOOTPRINT_COLORS.sellImbalanceColor,
      ),
    },
  };
}

export function readFootprintSettings(storage: Pick<Storage, 'getItem'>): FootprintSettings {
  try {
    const raw = storage.getItem(FOOTPRINT_SETTINGS_KEY);
    if (!raw) return normalizeFootprintSettings(null);
    return normalizeFootprintSettings(JSON.parse(raw));
  } catch {
    return normalizeFootprintSettings(null);
  }
}

export function writeFootprintSettings(
  storage: Pick<Storage, 'setItem'>,
  settings: FootprintSettings,
): boolean {
  try {
    storage.setItem(FOOTPRINT_SETTINGS_KEY, JSON.stringify(settings));
    return true;
  } catch {
    return false;
  }
}

export function inferTickSize(venue: TradeVenue, symbol: string, samplePrice?: number): number {
  const sym = symbol.toUpperCase();
  if (venue === 'oanda') {
    if (sym.startsWith('XAU_')) return 0.01;
    if (sym.startsWith('XAG_')) return 0.001;
    if (sym.endsWith('_JPY')) return 0.001;
    if (/^[A-Z]{3}_[A-Z]{3}$/.test(sym)) return 0.0001;
    if (samplePrice && samplePrice >= 1000) return 0.1;
    return 0.01;
  }
  if (samplePrice && Number.isFinite(samplePrice)) {
    if (samplePrice >= 10_000) return 1;
    if (samplePrice >= 1_000) return 0.1;
    if (samplePrice >= 100) return 0.01;
    if (samplePrice >= 1) return 0.001;
    if (samplePrice >= 0.01) return 0.0001;
    return 0.00001;
  }
  return 0.01;
}

export function roundPrice(value: number): number {
  return Number(value.toFixed(10));
}

export function bucketPrice(
  price: number,
  tickSize: number,
  ticksPerRow: number,
): { rowIndex: number; price: number; step: number } {
  const safeTick = Math.max(tickSize, 1e-8);
  const rowTicks = Math.max(1, Math.round(ticksPerRow));
  const step = safeTick * rowTicks;
  const priceTick = Math.round(price / safeTick);
  const rowIndex = Math.floor(priceTick / rowTicks);
  const center = roundPrice(rowIndex * step + step / 2);
  return { rowIndex, price: center, step };
}

export function selectSubGranularity(
  barIntervalMs: number,
  venue: TradeVenue,
): { granularity: string; subIntervalMs: number } {
  if (venue === 'oanda') {
    if (barIntervalMs <= 5 * 60_000) return { granularity: 'S5', subIntervalMs: 5_000 };
    if (barIntervalMs <= 15 * 60_000) return { granularity: 'S15', subIntervalMs: 15_000 };
    if (barIntervalMs <= 60 * 60_000) return { granularity: 'M1', subIntervalMs: 60_000 };
    if (barIntervalMs <= 4 * 60 * 60_000) return { granularity: 'M5', subIntervalMs: 300_000 };
    return { granularity: 'M15', subIntervalMs: 900_000 };
  }
  if (barIntervalMs <= 4 * 60 * 60_000) return { granularity: '1m', subIntervalMs: 60_000 };
  return { granularity: '5m', subIntervalMs: 300_000 };
}

export function distributeIntrabarCandle(
  candle: IntrabarCandle,
  barIntervalMs: number,
  tickSize: number,
  ticksPerRow: number,
  into: Map<number, Map<number, Level>>,
): void {
  if (
    !Number.isFinite(candle.time) ||
    !Number.isFinite(candle.high) ||
    !Number.isFinite(candle.low) ||
    !Number.isFinite(candle.open) ||
    !Number.isFinite(candle.close) ||
    !Number.isFinite(candle.volume) ||
    candle.volume <= 0
  ) {
    return;
  }

  const barTime = Math.floor(candle.time / barIntervalMs) * barIntervalMs;
  let levels = into.get(barTime);
  if (!levels) {
    levels = new Map<number, Level>();
    into.set(barTime, levels);
  }

  const low = Math.min(candle.low, candle.open, candle.close);
  const high = Math.max(candle.high, candle.open, candle.close);
  const lowBucket = bucketPrice(low, tickSize, ticksPerRow);
  const highBucket = bucketPrice(high, tickSize, ticksPerRow);
  const step = lowBucket.step;

  const startRow = lowBucket.rowIndex;
  const rawEndRow = highBucket.rowIndex;
  const binCount = Math.max(1, rawEndRow - startRow + 1);

  const midPrice = (low + high + candle.close) / 3;
  let askBase: number;
  let bidBase: number;
  let askQuote: number;
  let bidQuote: number;

  if (typeof candle.takerBuyBase === 'number' && Number.isFinite(candle.takerBuyBase)) {
    askBase = Math.max(0, Math.min(candle.volume, candle.takerBuyBase));
    bidBase = Math.max(0, candle.volume - askBase);
    const totalQuote =
      typeof candle.quoteVolume === 'number' && Number.isFinite(candle.quoteVolume)
        ? candle.quoteVolume
        : candle.volume * midPrice;
    askQuote =
      typeof candle.takerBuyQuote === 'number' && Number.isFinite(candle.takerBuyQuote)
        ? Math.max(0, Math.min(totalQuote, candle.takerBuyQuote))
        : askBase * midPrice;
    bidQuote = Math.max(0, totalQuote - askQuote);
  } else {
    const range = Math.max(high - low, step * 0.25);
    const bodyRatio = Math.min(1, Math.abs(candle.close - candle.open) / range);
    let askRatio = 0.5;
    if (candle.close > candle.open) {
      askRatio = 0.58 + 0.30 * bodyRatio;
    } else if (candle.close < candle.open) {
      askRatio = 0.42 - 0.30 * bodyRatio;
    }
    askBase = candle.volume * askRatio;
    bidBase = candle.volume - askBase;
    askQuote = askBase * midPrice;
    bidQuote = bidBase * midPrice;
  }

  if (binCount === 1) {
    const price = lowBucket.price;
    const existing = levels.get(price) ?? { bid: 0, ask: 0, bidQuote: 0, askQuote: 0 };
    existing.bid += bidBase;
    existing.ask += askBase;
    existing.bidQuote += bidQuote;
    existing.askQuote += askQuote;
    levels.set(price, existing);
    return;
  }

  // Institutional OHLC path-weighted distribution (conserves exact askBase/bidBase/quote sums):
  // - Bullish bar (O -> L -> H -> C): lower wick leans bid, body leans ask, upper wick balanced
  // - Bearish bar (O -> H -> L -> C): upper wick leans ask, body leans bid, lower wick balanced
  const bodyLow = Math.min(candle.open, candle.close);
  const bodyHigh = Math.max(candle.open, candle.close);
  const isBullish = candle.close >= candle.open;
  const stride = binCount > MAX_BINS_PER_SUBBAR ? Math.ceil(binCount / MAX_BINS_PER_SUBBAR) : 1;

  const sampledRows: Array<{ price: number; bidW: number; askW: number }> = [];
  let totalBidW = 0;
  let totalAskW = 0;
  for (let row = startRow; row <= rawEndRow; row += stride) {
    const price = roundPrice(row * step + step / 2);
    const inBody = price >= bodyLow - step * 0.5 && price <= bodyHigh + step * 0.5;
    const inUpperWick = price > bodyHigh + step * 0.5;
    let bidW = 1;
    let askW = 1;
    if (inBody) {
      bidW = isBullish ? 1.5 : 2.5;
      askW = isBullish ? 2.5 : 1.5;
    } else if (inUpperWick) {
      bidW = isBullish ? 1.15 : 0.85;
      askW = isBullish ? 0.85 : 1.15;
    } else {
      // Lower wick
      bidW = isBullish ? 1.3 : 0.9;
      askW = isBullish ? 0.7 : 1.1;
    }
    sampledRows.push({ price, bidW, askW });
    totalBidW += bidW;
    totalAskW += askW;
  }

  if (totalBidW <= 0 || totalAskW <= 0) return;

  for (const item of sampledRows) {
    const bidFrac = item.bidW / totalBidW;
    const askFrac = item.askW / totalAskW;
    const existing = levels.get(item.price) ?? { bid: 0, ask: 0, bidQuote: 0, askQuote: 0 };
    existing.bid += bidBase * bidFrac;
    existing.ask += askBase * askFrac;
    existing.bidQuote += bidQuote * bidFrac;
    existing.askQuote += askQuote * askFrac;
    levels.set(item.price, existing);
  }
}

export function mergeTradeIntoBuckets(
  trade: NormalizedTrade,
  barIntervalMs: number,
  tickSize: number,
  ticksPerRow: number,
  contractMultiplier: number,
  into: Map<number, Map<number, Level>>,
): void {
  if (!Number.isFinite(trade.price) || !Number.isFinite(trade.size) || trade.size <= 0) return;
  const { price } = bucketPrice(trade.price, tickSize, ticksPerRow);
  const barTime = Math.floor(trade.timestampMs / barIntervalMs) * barIntervalMs;
  let levels = into.get(barTime);
  if (!levels) {
    levels = new Map<number, Level>();
    into.set(barTime, levels);
  }
  const existing = levels.get(price) ?? { bid: 0, ask: 0, bidQuote: 0, askQuote: 0 };
  const mult = Number.isFinite(trade.contractMultiplier) ? trade.contractMultiplier : contractMultiplier;
  const size = trade.size * mult;
  const quote = trade.price * size;
  if (trade.aggressorSide === 'sell') {
    existing.bid += size;
    existing.bidQuote += quote;
  } else {
    existing.ask += size;
    existing.askQuote += quote;
  }
  levels.set(price, existing);
}

/**
 * Standard 70% Market Profile Value Area (VAH / VAL):
 * Expects `sortedDesc` ordered from highest price to lowest price.
 * Starts at POC and expands outward to the higher-volume adjacent level
 * until cumulative volume reaches `targetPct` (default 70%) of total volume.
 */
export function computeValueArea(
  sortedDesc: ReadonlyArray<{ price: number; vol: number }>,
  targetPct = VALUE_AREA_PCT,
): { vaHigh: number | null; vaLow: number | null } {
  if (!sortedDesc.length) return { vaHigh: null, vaLow: null };
  let total = 0;
  let pocIdx = 0;
  let maxVol = -1;
  for (let i = 0; i < sortedDesc.length; i++) {
    const v = sortedDesc[i].vol;
    total += v;
    if (v > maxVol) {
      maxVol = v;
      pocIdx = i;
    }
  }
  if (total <= 0) return { vaHigh: null, vaLow: null };

  const target = total * Math.max(0.1, Math.min(1, targetPct));
  let cum = sortedDesc[pocIdx].vol;
  let highIdx = pocIdx; // smaller index = higher price
  let lowIdx = pocIdx; // larger index = lower price

  while (cum < target && (highIdx > 0 || lowIdx < sortedDesc.length - 1)) {
    const upVol = highIdx > 0 ? sortedDesc[highIdx - 1].vol : -1;
    const downVol = lowIdx < sortedDesc.length - 1 ? sortedDesc[lowIdx + 1].vol : -1;
    if (upVol >= downVol && highIdx > 0) {
      highIdx--;
      cum += sortedDesc[highIdx].vol;
    } else if (lowIdx < sortedDesc.length - 1) {
      lowIdx++;
      cum += sortedDesc[lowIdx].vol;
    } else {
      break;
    }
  }

  return {
    vaHigh: sortedDesc[highIdx].price,
    vaLow: sortedDesc[lowIdx].price,
  };
}

export function computeBarFootprint(
  time: number,
  levelMap: Map<number, Level>,
): ComputedBarFootprint {
  const levels: ComputedLevel[] = [];
  let pocPrice: number | null = null;
  let pocPriceQuote: number | null = null;
  let maxLevelVol = 0;
  let maxLevelQuote = 0;
  let totalBid = 0;
  let totalAsk = 0;
  let totalBidQuote = 0;
  let totalAskQuote = 0;

  for (const [price, value] of levelMap.entries()) {
    const total = value.bid + value.ask;
    const totalQuote = value.bidQuote + value.askQuote;
    const delta = value.ask - value.bid;
    const deltaQuote = value.askQuote - value.bidQuote;
    totalBid += value.bid;
    totalAsk += value.ask;
    totalBidQuote += value.bidQuote;
    totalAskQuote += value.askQuote;
    if (total > maxLevelVol) {
      maxLevelVol = total;
      pocPrice = price;
    }
    if (totalQuote > maxLevelQuote) {
      maxLevelQuote = totalQuote;
      pocPriceQuote = price;
    }
    levels.push({
      price,
      bid: value.bid,
      ask: value.ask,
      bidQuote: value.bidQuote,
      askQuote: value.askQuote,
      total,
      totalQuote,
      delta,
      deltaQuote,
    });
  }

  levels.sort((a, b) => b.price - a.price);

  const vaBase = computeValueArea(levels.map((l) => ({ price: l.price, vol: l.total })));
  const vaQuote = computeValueArea(levels.map((l) => ({ price: l.price, vol: l.totalQuote })));

  return {
    time,
    levels,
    pocPrice,
    pocPriceQuote,
    vaHigh: vaBase.vaHigh,
    vaLow: vaBase.vaLow,
    vaHighQuote: vaQuote.vaHigh,
    vaLowQuote: vaQuote.vaLow,
    maxLevelVol,
    maxLevelQuote,
    totalBid,
    totalAsk,
    totalBidQuote,
    totalAskQuote,
    barDelta: totalAsk - totalBid,
    barDeltaQuote: totalAskQuote - totalBidQuote,
  };
}

export function finalizeFootprintBars(
  rawBars: Map<number, Map<number, Level>>,
): Map<number, ComputedBarFootprint> {
  const out = new Map<number, ComputedBarFootprint>();
  for (const [time, levelMap] of rawBars.entries()) {
    if (levelMap.size === 0) continue;
    out.set(time, computeBarFootprint(time, levelMap));
  }
  return out;
}

export function buildFootprintFromIntrabarCandles(
  candles: readonly IntrabarCandle[],
  barIntervalMs: number,
  tickSize: number,
  ticksPerRow: number,
): Map<number, ComputedBarFootprint> {
  const raw = new Map<number, Map<number, Level>>();
  for (const candle of candles) {
    distributeIntrabarCandle(candle, barIntervalMs, tickSize, ticksPerRow, raw);
  }
  return finalizeFootprintBars(raw);
}

/**
 * Diagonal Bid/Ask Imbalance Detection:
 * - Buy Imbalance:  ask[p] >= ratio * bid[p - step]
 * - Sell Imbalance: bid[p] >= ratio * ask[p + step]
 */
export function detectBarImbalances(
  bar: ComputedBarFootprint,
  step: number,
  ratioPct: number,
  minVolume: number,
  useQuote: boolean,
): BarImbalanceResult {
  const buyPrices = new Set<number>();
  const sellPrices = new Set<number>();
  const items: Array<{ price: number; side: 'buy' | 'sell'; volume: number }> = [];

  if (!bar.levels.length || step <= 0) {
    return { buyPrices, sellPrices, items };
  }

  const ratio = Math.max(1.1, ratioPct / 100);
  const byRow = new Map<number, ComputedLevel>();
  for (const level of bar.levels) {
    const row = Math.round((level.price - step / 2) / step);
    byRow.set(row, level);
  }

  for (const [row, level] of byRow.entries()) {
    const ask = useQuote ? level.askQuote : level.ask;
    const bid = useQuote ? level.bidQuote : level.bid;

    const below = byRow.get(row - 1);
    if (below) {
      const bidBelow = useQuote ? below.bidQuote : below.bid;
      if (
        ask >= minVolume &&
        ask > 0 &&
        (bidBelow === 0 ? ask > 0 : ask >= bidBelow * ratio)
      ) {
        buyPrices.add(level.price);
        items.push({ price: level.price, side: 'buy', volume: ask });
      }
    }

    const above = byRow.get(row + 1);
    if (above) {
      const askAbove = useQuote ? above.askQuote : above.ask;
      if (
        bid >= minVolume &&
        bid > 0 &&
        (askAbove === 0 ? bid > 0 : bid >= askAbove * ratio)
      ) {
        sellPrices.add(level.price);
        items.push({ price: level.price, side: 'sell', volume: bid });
      }
    }
  }

  return { buyPrices, sellPrices, items };
}

/**
 * Replay-Safe Horizontal Imbalance Rays:
 * Scans strictly within `bars` (never looks ahead past the replay cursor).
 * A ray extends rightward until a subsequent bar's [low, high] overlaps `price`.
 */
export function computeImbalanceRays(
  bars: readonly OHLCV[],
  barsByTime: ReadonlyMap<number, ComputedBarFootprint>,
  intervalMs: number,
  step: number,
  ratioPct: number,
  minVolume: number,
  useQuote: boolean,
  lookbackStartIdx = 0,
  endIdx = bars.length - 1,
): ImbalanceRay[] {
  if (!bars.length || !barsByTime.size || step <= 0) return [];
  const safeStart = Math.max(0, lookbackStartIdx);
  const safeEnd = Math.min(bars.length - 1, endIdx);
  if (safeEnd < safeStart) return [];

  const raysByKey = new Map<string, ImbalanceRay>();
  const halfStep = step * 0.5;

  for (let i = safeStart; i <= safeEnd; i++) {
    const barTime = Math.floor(bars[i].time / intervalMs) * intervalMs;
    const fp = barsByTime.get(barTime);
    if (!fp) continue;
    const detected = detectBarImbalances(fp, step, ratioPct, minVolume, useQuote);
    if (!detected.items.length) continue;

    // Identify institutional stacked imbalances (3+ consecutive rows of same side)
    const stackedRows = new Set<string>();
    for (const side of ['buy', 'sell'] as const) {
      const priceSet = side === 'buy' ? detected.buyPrices : detected.sellPrices;
      const rows = [...priceSet]
        .map((p) => Math.round((p - step / 2) / step))
        .sort((a, b) => a - b);
      let runStart = 0;
      for (let k = 1; k <= rows.length; k++) {
        if (k === rows.length || rows[k] !== rows[k - 1] + 1) {
          if (k - runStart >= 3) {
            for (let m = runStart; m < k; m++) stackedRows.add(`${side}:${rows[m]}`);
          }
          runStart = k;
        }
      }
    }

    for (const imb of detected.items) {
      let endIndex: number | null = null;
      let mitigated = false;
      for (let j = i + 1; j <= safeEnd; j++) {
        const future = bars[j];
        if (future.low <= imb.price + halfStep && future.high >= imb.price - halfStep) {
          endIndex = j;
          mitigated = true;
          break;
        }
      }
      const rowIdx = Math.round((imb.price - step / 2) / step);
      const stacked = stackedRows.has(`${imb.side}:${rowIdx}`);
      const key = `${imb.side}:${imb.price}`;
      const existing = raysByKey.get(key);
      if (
        !existing ||
        (!mitigated && existing.mitigated) ||
        (stacked && !existing.stacked) ||
        i > existing.startIndex
      ) {
        raysByKey.set(key, {
          price: imb.price,
          side: imb.side,
          startIndex: i,
          endIndex,
          mitigated,
          stacked,
        });
      }
    }
  }

  return [...raysByKey.values()];
}

/**
 * Visible-Range Volume Profile Aggregation:
 * Aggregates Bid/Ask volume across all bars in [fromIdx, toIdx] (Replay-safe).
 */
export function computeVisibleRangeProfile(
  bars: readonly OHLCV[],
  barsByTime: ReadonlyMap<number, ComputedBarFootprint>,
  intervalMs: number,
  fromIdx: number,
  toIdx: number,
  useQuote: boolean,
): VisibleProfile {
  const safeFrom = Math.max(0, fromIdx);
  const safeTo = Math.min(bars.length - 1, toIdx);
  if (safeTo < safeFrom || !barsByTime.size) {
    return { levels: [], maxTotal: 0, pocPrice: null, vaHigh: null, vaLow: null };
  }

  const buckets = new Map<number, { bid: number; ask: number }>();

  for (let i = safeFrom; i <= safeTo; i++) {
    const barTime = Math.floor(bars[i].time / intervalMs) * intervalMs;
    const fp = barsByTime.get(barTime);
    if (!fp) continue;
    for (const level of fp.levels) {
      const bid = useQuote ? level.bidQuote : level.bid;
      const ask = useQuote ? level.askQuote : level.ask;
      const existing = buckets.get(level.price);
      if (existing) {
        existing.bid += bid;
        existing.ask += ask;
      } else {
        buckets.set(level.price, { bid, ask });
      }
    }
  }

  const levels: VisibleProfileLevel[] = [];
  let maxTotal = 0;
  let pocPrice: number | null = null;

  for (const [price, value] of buckets.entries()) {
    const total = value.bid + value.ask;
    if (total <= 0) continue;
    if (total > maxTotal) {
      maxTotal = total;
      pocPrice = price;
    }
    levels.push({ price, bid: value.bid, ask: value.ask, total });
  }

  levels.sort((a, b) => b.price - a.price);
  const { vaHigh, vaLow } = computeValueArea(levels.map((l) => ({ price: l.price, vol: l.total })));

  return { levels, maxTotal, pocPrice, vaHigh, vaLow };
}
