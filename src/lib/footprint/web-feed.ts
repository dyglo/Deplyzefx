import type { OHLCV } from '@luxalgo/vela';
import { canonicalOandaTicker } from '../platform/oanda-web';
import type { FeedHealth, NormalizedTrade, TradeVenue } from '../platform/types';
import { selectSubGranularity } from './aggregator';
import type { FootprintDataSourceKind, IntrabarCandle } from './types';

export interface WebIntrabarFetchResult {
  candles: IntrabarCandle[];
  sourceKind: FootprintDataSourceKind;
  estimated: boolean;
  quoteCurrency: string;
  historyNote: string;
}

const BINANCE_SPOT_BASES = ['https://api.binance.com', 'https://api.binance.us'] as const;
let resolvedBinanceSpotBase: string | null = null;

function inferQuoteCurrency(venue: TradeVenue, symbol: string): string {
  const sym = symbol.toUpperCase();
  if (venue === 'oanda') {
    const canonical = canonicalOandaTicker(sym);
    return canonical.split('_').pop() ?? 'USD';
  }
  if (venue === 'coinbase') {
    return sym.split('-')[1] ?? 'USD';
  }
  if (venue === 'hyperliquid') {
    return sym.includes('/') ? sym.split('/')[1] ?? 'USDC' : 'USDC';
  }
  const base = sym.endsWith('.P') ? sym.slice(0, -2) : sym;
  for (const suffix of ['USDT', 'USDC', 'FDUSD', 'BUSD', 'USD', 'BTC', 'ETH', 'EUR']) {
    if (base.endsWith(suffix)) return suffix;
  }
  return 'USDT';
}

async function fetchOandaIntrabarRange(
  symbol: string,
  granularity: string,
  subIntervalMs: number,
  fromMs: number,
  toMs: number,
  signal?: AbortSignal,
): Promise<IntrabarCandle[]> {
  const instrument = canonicalOandaTicker(symbol);
  const maxSpanPerCall = 4_800 * subIntervalMs;
  const candles: IntrabarCandle[] = [];
  let cursorTo = toMs;
  let pages = 0;
  const maxPages = 2;

  while (cursorTo > fromMs && pages < maxPages) {
    pages++;
    const chunkFrom = Math.max(fromMs, cursorTo - maxSpanPerCall);
    const params = new URLSearchParams({
      action: 'candles',
      instrument,
      granularity,
      price: 'M',
      from: String(Math.floor(chunkFrom)),
      to: String(Math.ceil(cursorTo)),
    });
    const res = await fetch(`/api/oanda?${params.toString()}`, {
      method: 'GET',
      cache: 'no-store',
      signal,
    });
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
      throw new Error(body.error?.message || `OANDA intrabar request failed (HTTP ${res.status})`);
    }
    const data = (await res.json()) as {
      candles?: Array<{
        time: number;
        open: number;
        high: number;
        low: number;
        close: number;
        volume?: number;
        tickCount?: number;
      }>;
    };
    const rows = Array.isArray(data.candles) ? data.candles : [];
    for (const row of rows) {
      candles.push({
        time: Number(row.time),
        open: Number(row.open),
        high: Number(row.high),
        low: Number(row.low),
        close: Number(row.close),
        volume: Number(row.volume ?? row.tickCount ?? 0),
      });
    }
    if (rows.length === 0) break;
    cursorTo = chunkFrom - subIntervalMs;
  }

  return candles.sort((a, b) => a.time - b.time);
}

async function fetchBinanceKlinesChunk(
  isPerp: boolean,
  apiSymbol: string,
  interval: string,
  startTime: number,
  endTime: number,
  signal?: AbortSignal,
): Promise<IntrabarCandle[]> {
  const bases = isPerp
    ? ['https://fapi.binance.com']
    : resolvedBinanceSpotBase
      ? [resolvedBinanceSpotBase]
      : [...BINANCE_SPOT_BASES];

  let lastError: unknown;
  for (const base of bases) {
    const path = isPerp ? '/fapi/v1/klines' : '/api/v3/klines';
    const params = new URLSearchParams({
      symbol: apiSymbol,
      interval,
      startTime: String(Math.floor(startTime)),
      endTime: String(Math.ceil(endTime)),
      limit: '1000',
    });
    try {
      const res = await fetch(`${base}${path}?${params.toString()}`, { signal });
      if (!res.ok) {
        lastError = new Error(`Binance klines HTTP ${res.status}`);
        continue;
      }
      if (!isPerp) resolvedBinanceSpotBase = base;
      const rows = (await res.json()) as unknown[];
      if (!Array.isArray(rows)) return [];
      const out: IntrabarCandle[] = [];
      for (const entry of rows) {
        if (!Array.isArray(entry) || entry.length < 11) continue;
        out.push({
          time: Number(entry[0]),
          open: Number(entry[1]),
          high: Number(entry[2]),
          low: Number(entry[3]),
          close: Number(entry[4]),
          volume: Number(entry[5]),
          quoteVolume: Number(entry[7]),
          takerBuyBase: Number(entry[9]),
          takerBuyQuote: Number(entry[10]),
        });
      }
      return out;
    } catch (error) {
      if (signal?.aborted) throw error;
      lastError = error;
    }
  }
  throw lastError instanceof Error ? lastError : new Error('Unable to fetch Binance intrabar klines');
}

async function fetchBinanceIntrabarRange(
  symbol: string,
  interval: string,
  subIntervalMs: number,
  fromMs: number,
  toMs: number,
  signal?: AbortSignal,
): Promise<IntrabarCandle[]> {
  const upper = symbol.toUpperCase();
  const isPerp = upper.endsWith('.P');
  const apiSymbol = isPerp ? upper.slice(0, -2) : upper;
  const maxSpanPerCall = 950 * subIntervalMs;
  const candles: IntrabarCandle[] = [];
  let cursorTo = toMs;
  let pages = 0;
  const maxPages = 3;

  while (cursorTo > fromMs && pages < maxPages) {
    pages++;
    const chunkFrom = Math.max(fromMs, cursorTo - maxSpanPerCall);
    const rows = await fetchBinanceKlinesChunk(
      isPerp,
      apiSymbol,
      interval,
      chunkFrom,
      cursorTo,
      signal,
    );
    candles.push(...rows);
    if (rows.length === 0) break;
    cursorTo = chunkFrom - subIntervalMs;
  }

  return candles.sort((a, b) => a.time - b.time);
}

export async function fetchWebIntrabarCandles(options: {
  venue: TradeVenue;
  symbol: string;
  barIntervalMs: number;
  fromMs: number;
  toMs: number;
  fallbackGetBars?: (timeframe: string, fromMs: number, toMs: number) => Promise<OHLCV[]>;
  signal?: AbortSignal;
}): Promise<WebIntrabarFetchResult> {
  const { venue, symbol, barIntervalMs, fromMs, toMs, fallbackGetBars, signal } = options;
  const { granularity, subIntervalMs } = selectSubGranularity(barIntervalMs, venue);
  const quoteCurrency = inferQuoteCurrency(venue, symbol);

  if (venue === 'oanda') {
    const candles = await fetchOandaIntrabarRange(
      symbol,
      granularity,
      subIntervalMs,
      fromMs,
      toMs,
      signal,
    );
    return {
      candles,
      sourceKind: 'intrabar-ticks',
      estimated: true,
      quoteCurrency,
      historyNote: `Estimated intrabar footprint from OANDA ${granularity} tick-volume candles.`,
    };
  }

  if (venue === 'binance') {
    const candles = await fetchBinanceIntrabarRange(
      symbol,
      granularity,
      subIntervalMs,
      fromMs,
      toMs,
      signal,
    );
    return {
      candles,
      sourceKind: 'taker-klines',
      estimated: false,
      quoteCurrency,
      historyNote: `Binance ${granularity} exact taker-buy/sell volume + live aggTrade stream.`,
    };
  }

  if ((venue === 'coinbase' || venue === 'hyperliquid' || venue === 'local') && fallbackGetBars) {
    const tfCode = granularity === '5m' ? '5' : '1';
    const raw = await fallbackGetBars(tfCode, fromMs, toMs);
    const candles: IntrabarCandle[] = raw.map((bar) => ({
      time: bar.time,
      open: bar.open,
      high: bar.high,
      low: bar.low,
      close: bar.close,
      volume: typeof bar.volume === 'number' && Number.isFinite(bar.volume) ? bar.volume : 1,
    }));
    return {
      candles,
      sourceKind: 'intrabar-ticks',
      estimated: true,
      quoteCurrency,
      historyNote: `Intrabar footprint reconstructed from ${venue.toUpperCase()} ${granularity} candles.`,
    };
  }

  return {
    candles: [],
    sourceKind: 'intrabar-ticks',
    estimated: true,
    quoteCurrency,
    historyNote: `Volume Footprint is not available for ${venue.toUpperCase()} on web.`,
  };
}

export function subscribeBinanceAggTrades(
  symbol: string,
  onTrade: (trade: NormalizedTrade) => void,
  onHealth?: (partial: Partial<FeedHealth>) => void,
): () => void {
  if (typeof WebSocket === 'undefined') return () => {};
  const upper = symbol.toUpperCase();
  const isPerp = upper.endsWith('.P');
  const streamSym = (isPerp ? upper.slice(0, -2) : upper).toLowerCase();
  const wsHost = isPerp
    ? 'wss://fstream.binance.com'
    : resolvedBinanceSpotBase?.includes('.us')
      ? 'wss://stream.binance.us:9443'
      : 'wss://stream.binance.com:9443';

  let active = true;
  let socket: WebSocket | null = null;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  let attempt = 0;

  const connect = () => {
    if (!active) return;
    try {
      socket = new WebSocket(`${wsHost}/ws/${streamSym}@aggTrade`);
    } catch {
      return;
    }

    socket.onopen = () => {
      attempt = 0;
      onHealth?.({ status: 'live', lastMessageMs: Date.now() });
    };

    socket.onmessage = (event) => {
      if (!active) return;
      try {
        const msg = JSON.parse(String(event.data)) as {
          a?: number;
          p?: string;
          q?: string;
          T?: number;
          m?: boolean;
        };
        const price = Number(msg.p);
        const size = Number(msg.q);
        const timestampMs = Number(msg.T);
        if (!Number.isFinite(price) || !Number.isFinite(size) || !Number.isFinite(timestampMs)) {
          return;
        }
        onTrade({
          venue: 'binance',
          instrument: upper,
          timestampMs,
          price,
          size,
          // m === true means buyer was the market maker -> aggressive seller hit the bid
          aggressorSide: msg.m ? 'sell' : 'buy',
          sourceEventId: `binance:${upper}:${msg.a ?? `${timestampMs}-${price}`}`,
          contractMultiplier: 1,
        });
      } catch {
        // Ignore malformed frame
      }
    };

    socket.onclose = () => {
      if (!active) return;
      const delay = Math.min(15_000, 1_000 * 2 ** Math.min(attempt++, 4));
      reconnectTimer = setTimeout(connect, delay);
    };

    socket.onerror = () => {
      socket?.close();
    };
  };

  connect();

  return () => {
    active = false;
    if (reconnectTimer) clearTimeout(reconnectTimer);
    socket?.close();
    socket = null;
  };
}

export function subscribeCoinbaseMatches(
  symbol: string,
  onTrade: (trade: NormalizedTrade) => void,
  onHealth?: (partial: Partial<FeedHealth>) => void,
): () => void {
  if (typeof WebSocket === 'undefined') return () => {};
  const productId = symbol.toUpperCase();
  let active = true;
  let socket: WebSocket | null = null;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  let attempt = 0;

  const connect = () => {
    if (!active) return;
    try {
      socket = new WebSocket('wss://ws-feed.exchange.coinbase.com');
    } catch {
      return;
    }

    socket.onopen = () => {
      attempt = 0;
      socket?.send(
        JSON.stringify({
          type: 'subscribe',
          product_ids: [productId],
          channels: ['matches'],
        }),
      );
      onHealth?.({ status: 'live', lastMessageMs: Date.now() });
    };

    socket.onmessage = (event) => {
      if (!active) return;
      try {
        const msg = JSON.parse(String(event.data)) as {
          type?: string;
          product_id?: string;
          trade_id?: number;
          price?: string;
          size?: string;
          side?: string;
          time?: string;
        };
        if ((msg.type !== 'match' && msg.type !== 'last_match') || msg.product_id !== productId) {
          return;
        }
        const price = Number(msg.price);
        const size = Number(msg.size);
        const timestampMs = msg.time ? Date.parse(msg.time) : Date.now();
        if (!Number.isFinite(price) || !Number.isFinite(size) || !Number.isFinite(timestampMs)) {
          return;
        }
        // In Coinbase Exchange matches, `side` is the maker side -> invert for aggressor side
        const aggressorSide: 'buy' | 'sell' = msg.side === 'buy' ? 'sell' : 'buy';
        onTrade({
          venue: 'coinbase',
          instrument: productId,
          timestampMs,
          price,
          size,
          aggressorSide,
          sourceEventId: `coinbase:${productId}:${msg.trade_id ?? `${timestampMs}-${price}`}`,
          contractMultiplier: 1,
        });
      } catch {
        // Ignore malformed frame
      }
    };

    socket.onclose = () => {
      if (!active) return;
      const delay = Math.min(15_000, 1_000 * 2 ** Math.min(attempt++, 4));
      reconnectTimer = setTimeout(connect, delay);
    };

    socket.onerror = () => {
      socket?.close();
    };
  };

  connect();

  return () => {
    active = false;
    if (reconnectTimer) clearTimeout(reconnectTimer);
    socket?.close();
    socket = null;
  };
}

export function subscribeHyperliquidTrades(
  symbol: string,
  onTrade: (trade: NormalizedTrade) => void,
  onHealth?: (partial: Partial<FeedHealth>) => void,
): () => void {
  if (typeof WebSocket === 'undefined') return () => {};
  const upper = symbol.toUpperCase();
  const coin = upper.includes('/') ? upper.split('/')[0] : upper;
  let active = true;
  let socket: WebSocket | null = null;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  let attempt = 0;

  const connect = () => {
    if (!active) return;
    try {
      socket = new WebSocket('wss://api.hyperliquid.xyz/ws');
    } catch {
      return;
    }

    socket.onopen = () => {
      attempt = 0;
      socket?.send(
        JSON.stringify({
          method: 'subscribe',
          subscription: { type: 'trades', coin },
        }),
      );
      onHealth?.({ status: 'live', lastMessageMs: Date.now() });
    };

    socket.onmessage = (event) => {
      if (!active) return;
      try {
        const msg = JSON.parse(String(event.data)) as {
          channel?: string;
          data?: Array<{
            coin?: string;
            side?: string;
            px?: string;
            sz?: string;
            time?: number;
            tid?: number;
          }>;
        };
        if (msg.channel !== 'trades' || !Array.isArray(msg.data)) return;
        for (const row of msg.data) {
          const price = Number(row.px);
          const size = Number(row.sz);
          const timestampMs = Number(row.time);
          if (!Number.isFinite(price) || !Number.isFinite(size) || !Number.isFinite(timestampMs)) {
            continue;
          }
          onTrade({
            venue: 'hyperliquid',
            instrument: upper,
            timestampMs,
            price,
            size,
            aggressorSide: row.side === 'A' ? 'sell' : 'buy',
            sourceEventId: `hyperliquid:${upper}:${row.tid ?? `${timestampMs}-${price}-${size}`}`,
            contractMultiplier: 1,
          });
        }
      } catch {
        // Ignore malformed frame
      }
    };

    socket.onclose = () => {
      if (!active) return;
      const delay = Math.min(15_000, 1_000 * 2 ** Math.min(attempt++, 4));
      reconnectTimer = setTimeout(connect, delay);
    };

    socket.onerror = () => {
      socket?.close();
    };
  };

  connect();

  return () => {
    active = false;
    if (reconnectTimer) clearTimeout(reconnectTimer);
    socket?.close();
    socket = null;
  };
}
