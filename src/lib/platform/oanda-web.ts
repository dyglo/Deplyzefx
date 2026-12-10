import type { BarRange, DataProvider, OHLCV, SymbolDescriptor, SymbolInfo } from '@luxalgo/vela';
import { instrumentIdentity, type InstrumentSearchResult } from '../../watchlist.ts';
import { displayAssetTitle } from '../asset-metadata.ts';
import type { GatewayQuote } from './types.ts';

const INSTRUMENTS_TTL_MS = 5 * 60_000;
const PRICING_POLL_MS = 2_500;
const CANDLE_SYNC_EVERY_N_POLLS = 6;

const TIMEFRAME_TO_GRANULARITY: Record<string, string> = {
  '1': 'M1',
  '2': 'M2',
  '3': 'M3',
  '4': 'M4',
  '5': 'M5',
  '10': 'M10',
  '15': 'M15',
  '30': 'M30',
  '60': 'H1',
  '120': 'H2',
  '180': 'H3',
  '240': 'H4',
  '360': 'H6',
  '480': 'H8',
  '720': 'H12',
  '1D': 'D',
  '1W': 'W',
  '1M': 'M',
};

interface ProxyInstrument {
  symbol: string;
  instrumentId: string;
  name: string;
  assetClass: string;
  instrumentType: string;
  quoteCurrency?: string;
  tickSize?: number;
  delayMs?: number;
}

interface ProxyCandle {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
  complete?: boolean;
}

interface ProxyPrice {
  instrument: string;
  time: number;
  bid: number;
  ask: number;
  mid: number;
  status: string;
  tradeable: boolean;
}

export function canonicalOandaTicker(ticker: string): string {
  const cleaned = ticker.trim().toUpperCase().replace(/[/-]/g, '_');
  return /^[A-Z]{6}$/.test(cleaned) ? `${cleaned.slice(0, 3)}_${cleaned.slice(3)}` : cleaned;
}

function intervalMs(timeframe: string): number {
  const upper = timeframe.trim().toUpperCase();
  if (/^\d+D$/.test(upper)) return Number.parseInt(upper, 10) * 86_400_000;
  if (/^\d+W$/.test(upper)) return Number.parseInt(upper, 10) * 7 * 86_400_000;
  if (/^\d+M$/.test(upper)) return Number.parseInt(upper, 10) * 30 * 86_400_000;
  return Math.max(1, Number.parseInt(upper, 10) || 60) * 60_000;
}

function mapGranularity(timeframe: string): string {
  const upper = timeframe.trim().toUpperCase();
  return TIMEFRAME_TO_GRANULARITY[upper] ?? (upper || 'H1');
}

export class OandaWebProvider implements DataProvider {
  private env: 'practice' | 'live' | null = null;
  private instrumentsCache: { fetchedAt: number; items: ProxyInstrument[] } | null = null;
  private instrumentsPending: Promise<ProxyInstrument[]> | null = null;
  private latestBars = new Map<string, OHLCV>();
  private fetcher: typeof fetch;
  private endpoint: string;

  constructor(options?: { fetcher?: typeof fetch; endpoint?: string }) {
    this.fetcher = options?.fetcher ?? ((input, init) => fetch(input, init));
    this.endpoint = options?.endpoint ?? '/api/oanda';
  }

  private async requestJson<T>(
    params: Record<string, string>,
    signal?: AbortSignal,
  ): Promise<T> {
    const query = new URLSearchParams(params);
    const res = await this.fetcher(`${this.endpoint}?${query.toString()}`, {
      method: 'GET',
      cache: 'no-store',
      signal,
    });

    const body = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
    if (!res.ok) {
      throw new Error(body.error?.message || `OANDA request failed (HTTP ${res.status})`);
    }
    return body as T;
  }

  info() {
    return {
      name: 'oanda',
      displayName: 'OANDA (FX & Metals)',
      capabilities: { enumerate: true, stream: true, symbolInfo: true },
    };
  }

  async fetchInstruments(): Promise<ProxyInstrument[]> {
    if (this.instrumentsCache && Date.now() - this.instrumentsCache.fetchedAt < INSTRUMENTS_TTL_MS) {
      return this.instrumentsCache.items;
    }
    if (this.instrumentsPending) return this.instrumentsPending;

    this.instrumentsPending = (async () => {
      const data = await this.requestJson<{ instruments?: ProxyInstrument[]; env?: 'practice' | 'live' }>({
        action: 'instruments',
      });
      if (data.env === 'live' || data.env === 'practice') {
        this.env = data.env;
      }
      const items = Array.isArray(data.instruments) ? data.instruments : [];
      this.instrumentsCache = { fetchedAt: Date.now(), items };
      return items;
    })().finally(() => {
      this.instrumentsPending = null;
    });

    return this.instrumentsPending;
  }

  async listSearchResults(): Promise<InstrumentSearchResult[]> {
    const items = await this.fetchInstruments();
    return items.map((item) => {
      const result: InstrumentSearchResult = {
        provider: 'oanda',
        symbol: item.symbol,
        instrumentId: item.instrumentId || item.symbol,
        name: displayAssetTitle(item.symbol) || item.name,
        assetClass: item.assetClass || 'forex',
        instrumentType: item.instrumentType || 'spot_forex',
        exchange: this.env === 'live' ? 'OANDA Live' : 'OANDA',
        quoteCurrency: item.quoteCurrency ?? item.symbol.split('_').pop() ?? 'USD',
        contractExpiry: null,
        delayMs: 0,
        dataStatus: 'Live',
        aliases: [item.symbol.replace(/_/g, ''), item.name],
        identity: '',
      };
      result.identity = instrumentIdentity(result);
      return result;
    });
  }

  async listSymbols(): Promise<SymbolDescriptor[]> {
    const items = await this.fetchInstruments();
    return items.map((item) => ({
      ticker: item.symbol,
      description: displayAssetTitle(item.symbol) || item.name,
      type: item.assetClass === 'metals' ? 'commodity' : 'forex',
    }));
  }

  async getSymbolInfo(ticker: string): Promise<SymbolInfo | undefined> {
    const canonical = canonicalOandaTicker(ticker);
    const items = await this.fetchInstruments().catch(() => []);
    const match = items.find((i) => i.symbol === canonical);
    return {
      ticker: canonical,
      description: displayAssetTitle(canonical) || match?.name || canonical,
      type: match?.assetClass === 'metals' ? 'commodity' : 'forex',
      currency: match?.quoteCurrency ?? canonical.split('_').pop(),
      mintick: match?.tickSize ?? (canonical.startsWith('XAU_') ? 0.01 : canonical.endsWith('_JPY') ? 0.001 : 0.00001),
      prefix: 'OANDA',
      timezone: 'Etc/UTC',
    };
  }

  async getBars(ticker: string, timeframe: string, range: BarRange): Promise<OHLCV[]> {
    const instrument = canonicalOandaTicker(ticker);
    const granularity = mapGranularity(timeframe);
    const limit = Math.max(1, Math.min(5000, Math.round(range.limit ?? 500)));

    const params: Record<string, string> = {
      action: 'candles',
      instrument,
      granularity,
      price: 'M',
    };

    if (range.from !== undefined && range.to !== undefined) {
      params.from = String(Math.round(range.from));
      params.to = String(Math.round(range.to));
    } else if (range.to !== undefined) {
      params.to = String(Math.round(range.to));
      params.count = String(limit);
    } else if (range.from !== undefined) {
      params.from = String(Math.round(range.from));
      params.count = String(limit);
    } else {
      params.count = String(limit);
    }

    const data = await this.requestJson<{ candles?: ProxyCandle[] }>(params);
    const candles = Array.isArray(data.candles) ? data.candles : [];
    const bars: OHLCV[] = candles.map((c) => ({
      time: Number(c.time),
      open: Number(c.open),
      high: Number(c.high),
      low: Number(c.low),
      close: Number(c.close),
      volume: typeof c.volume === 'number' && Number.isFinite(c.volume) ? c.volume : undefined,
    }));

    const latest = bars.length > 0 ? bars[bars.length - 1] : undefined;
    if (latest) {
      this.latestBars.set(`${instrument}|${timeframe}`, { ...latest });
    }
    return bars;
  }

  async fetchPricing(instruments: string[], signal?: AbortSignal): Promise<ProxyPrice[]> {
    if (!instruments.length) return [];
    const canonical = [...new Set(instruments.map(canonicalOandaTicker))].slice(0, 25);
    const data = await this.requestJson<{ prices?: ProxyPrice[] }>(
      { action: 'pricing', instruments: canonical.join(',') },
      signal,
    );
    return Array.isArray(data.prices) ? data.prices : [];
  }

  async getWatchlistQuote(ticker: string): Promise<GatewayQuote | undefined> {
    const prices = await this.fetchPricing([ticker]).catch(() => []);
    const row = prices[0];
    if (!row) return undefined;
    return {
      price: row.mid,
      time: row.time,
      delayMs: 0,
      freshness: row.tradeable ? 'live' : 'market_closed',
      marketSession: row.status,
    };
  }

  subscribe(ticker: string, timeframe: string, onBar: (bar: OHLCV) => void): () => void {
    const instrument = canonicalOandaTicker(ticker);
    const duration = intervalMs(timeframe);
    const cacheKey = `${instrument}|${timeframe}`;
    let active = true;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let controller: AbortController | null = null;
    let pollCount = 0;
    let failures = 0;

    const scheduleNext = () => {
      if (!active) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      const delay = Math.min(30_000, PRICING_POLL_MS * 2 ** Math.min(failures, 3));
      timer = setTimeout(() => void tick(), delay);
    };

    const tick = async () => {
      if (!active) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;

      controller?.abort();
      controller = new AbortController();
      const { signal } = controller;

      try {
        pollCount++;
        const prices = await this.fetchPricing([instrument], signal);
        if (!active || signal.aborted) return;

        const price = prices[0];
        let crossedBarBoundary = false;

        if (price && Number.isFinite(price.mid)) {
          const barTime = Math.floor(price.time / duration) * duration;
          const prev = this.latestBars.get(cacheKey);
          if (prev && barTime > prev.time) {
            crossedBarBoundary = true;
          }
          const next: OHLCV =
            prev && prev.time === barTime
              ? {
                  time: barTime,
                  open: prev.open,
                  high: Math.max(prev.high, price.mid),
                  low: Math.min(prev.low, price.mid),
                  close: price.mid,
                  volume: prev.volume,
                }
              : {
                  time: barTime,
                  open: price.mid,
                  high: price.mid,
                  low: price.mid,
                  close: price.mid,
                  volume: undefined,
                };
          this.latestBars.set(cacheKey, next);
          onBar(next);
        }

        if (crossedBarBoundary || pollCount % CANDLE_SYNC_EVERY_N_POLLS === 0) {
          const synced = await this.getBars(instrument, timeframe, { limit: 2 }).catch(() => []);
          if (!active || signal.aborted) return;
          for (const bar of synced) {
            onBar(bar);
          }
        }

        failures = 0;
      } catch {
        if (!active || signal.aborted) return;
        failures = Math.min(failures + 1, 4);
      }

      scheduleNext();
    };

    const onVisibilityChange = () => {
      if (!active) return;
      if (document.visibilityState === 'hidden') {
        if (timer) {
          clearTimeout(timer);
          timer = null;
        }
        controller?.abort();
      } else if (!timer) {
        void tick();
      }
    };

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onVisibilityChange);
    }

    scheduleNext();

    return () => {
      active = false;
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      controller?.abort();
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVisibilityChange);
      }
    };
  }
}
