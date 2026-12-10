import { invoke } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import type { DataProvider, OHLCV } from '@luxalgo/vela';
import {
  type AiQuantStatusResponse,
  type AiQuantTransport,
  type DeepSeekToolCall,
  type StreamCompletionOptions,
  createDefaultAiQuantTransport,
  stripDeepSeekSafetyTags,
} from '../../ai-quant/deepseek-client';
import { RustMarketDataProvider } from '../../data-provider';
import { buildWatchlistQuote } from '../../watchlist-quote-math';
import type { WatchlistItem } from '../../watchlist';
import { LocalStorageAdapter } from './storage';
import type {
  FeedHealth,
  FeedInfo,
  FootprintHistory,
  MarketFeedAdapter,
  NormalizedTrade,
  PlatformAdapter,
  SearchPayload,
  TradeFeedSubscription,
  TradeVenue,
} from './types';

const DESKTOP_VENUES = ['binance', 'coinbase', 'hyperliquid', 'oanda', 'narwhal', 'finzdata'] as const;

const storage = new LocalStorageAdapter('deplyzeview');

const market: MarketFeedAdapter = {
  supportsFootprint: true,
  supportsLocalUpload: false,

  createDataProviders(): Record<string, () => DataProvider> {
    return Object.fromEntries(
      DESKTOP_VENUES.map((venue) => [venue, () => new RustMarketDataProvider(venue) as unknown as DataProvider]),
    );
  },

  async getBars(
    venue: TradeVenue,
    ticker: string,
    timeframe: string,
    range: { from?: number; to?: number; limit?: number },
  ): Promise<OHLCV[]> {
    return new RustMarketDataProvider(venue).getBars(ticker, timeframe, range);
  },

  async getSearchCatalog(): Promise<SearchPayload> {
    return invoke<SearchPayload>('get_market_search_catalog');
  },

  async searchInstruments(query: string): Promise<SearchPayload> {
    if (!('__TAURI_INTERNALS__' in window)) {
      throw new Error('Unified market search is available in the DeplyzeView desktop app.');
    }
    return invoke<SearchPayload>('search_market_instruments', { query });
  },

  async fetchWatchlistQuote(item: WatchlistItem) {
    const provider = new RustMarketDataProvider(item.provider as TradeVenue);
    const [bars, liveQuote] = await Promise.all([
      provider.getBars(item.symbol, '1D', { limit: 3 }).catch(() => []),
      provider.getQuote(item.symbol).catch(() => undefined),
    ]);
    return buildWatchlistQuote(item, bars, liveQuote);
  },

  async subscribeTradeFeed(request, handlers): Promise<TradeFeedSubscription> {
    if (!('__TAURI_INTERNALS__' in window)) {
      throw new Error('The Rust market-data service is available in the Tauri desktop app.');
    }
    const { venue, instrument, barIntervalMs, ticksPerRow } = request;
    const subscriberId = crypto.randomUUID();
    const matching = (v: string, s: string) =>
      v.toLowerCase() === venue && s.toUpperCase() === instrument;

    let unlistenTrades: UnlistenFn | undefined;
    let unlistenHealth: UnlistenFn | undefined;
    let subscriptionRequest: Promise<FeedInfo> | undefined;

    const cleanupListeners = () => {
      unlistenTrades?.();
      unlistenTrades = undefined;
      unlistenHealth?.();
      unlistenHealth = undefined;
    };

    try {
      unlistenTrades = await listen<NormalizedTrade>('normalized-trade', (event) => {
        handlers.onTrade(event.payload);
      });
      unlistenHealth = await listen<FeedHealth>('feed-health', (event) => {
        if (matching(event.payload.venue, event.payload.instrument)) {
          handlers.onHealth(event.payload);
        }
      });

      subscriptionRequest = invoke<FeedInfo>('subscribe_market_feed', {
        venue,
        instrument,
        barIntervalMs,
        ticksPerRow,
        subscriberId,
      });
      const info = await subscriptionRequest;
      const toMs = Date.now();
      const history = await invoke<FootprintHistory>('query_footprint_history', {
        venue,
        instrument,
        fromMs: toMs - 60 * 60_000,
        toMs,
        barIntervalMs,
        ticksPerRow,
      });

      const unsubscribe = async () => {
        cleanupListeners();
        const release = () =>
          invoke('unsubscribe_market_feed', { venue, instrument, subscriberId }).catch(() => undefined);
        if (subscriptionRequest) await subscriptionRequest.then(release, release);
        else await release();
      };

      return { info, history, unsubscribe };
    } catch (error) {
      cleanupListeners();
      if (subscriptionRequest) {
        void subscriptionRequest.then(
          () => invoke('unsubscribe_market_feed', { venue, instrument, subscriberId }).catch(() => undefined),
          () => undefined,
        );
      }
      throw error;
    }
  },
};

export const platform: PlatformAdapter = {
  target: 'desktop',
  appName: 'DeplyzeView',
  showVelaAttribution: true,
  hasNativeWindowControls: true,
  storage,
  market,

  async windowAction(action: 'minimize' | 'maximize' | 'close') {
    if (!('__TAURI_INTERNALS__' in window)) return;
    const { getCurrentWindow } = await import('@tauri-apps/api/window');
    const current = getCurrentWindow();
    if (action === 'minimize') await current.minimize();
    if (action === 'maximize') await current.toggleMaximize();
    if (action === 'close') await current.close();
  },

  onFeedHealth(handler: (health: FeedHealth) => void): () => void {
    if (!('__TAURI_INTERNALS__' in window)) return () => {};
    let disposed = false;
    let remove: UnlistenFn | undefined;
    void listen<FeedHealth>('feed-health', (event) => {
      if (!disposed) handler(event.payload);
    }).then((unlisten) => {
      if (disposed) unlisten();
      else remove = unlisten;
    });
    return () => {
      disposed = true;
      remove?.();
    };
  },

  createAiQuantTransport(): AiQuantTransport {
    if (!('__TAURI_INTERNALS__' in window)) {
      return createDefaultAiQuantTransport();
    }
    return {
      async getStatus(): Promise<AiQuantStatusResponse> {
        return invoke<AiQuantStatusResponse>('get_ai_quant_status');
      },
      async streamCompletion(options: StreamCompletionOptions): Promise<string> {
        const { requestId, messages, temperature = 0.2, tools, onDelta, onToolCalls, signal } = options;
        let accumulated = '';
        let unlisten: UnlistenFn | null = null;
        const abortHandler = () => {
          void invoke('cancel_ai_quant_stream', { requestId }).catch(() => {});
        };
        if (signal) {
          if (signal.aborted) throw new Error('Request cancelled');
          signal.addEventListener('abort', abortHandler, { once: true });
        }
        try {
          unlisten = await listen<{ requestId?: string; delta?: string | null; done?: boolean }>(
            'ai-quant-stream',
            (event) => {
              const payload = event.payload;
              if (!payload || payload.requestId !== requestId) return;
              if (typeof payload.delta === 'string' && payload.delta.length > 0 && !payload.done) {
                accumulated += payload.delta;
                onDelta?.(payload.delta, stripDeepSeekSafetyTags(accumulated));
              }
            },
          );
          const finalResult = await invoke<{ content?: string; toolCalls?: unknown[] } | string>(
            'stream_ai_quant_completion',
            { requestId, messages, tools: tools ?? null, temperature },
          );
          if (
            typeof finalResult === 'object' &&
            finalResult !== null &&
            Array.isArray(finalResult.toolCalls) &&
            finalResult.toolCalls.length > 0
          ) {
            onToolCalls?.(finalResult.toolCalls as DeepSeekToolCall[]);
          }
          const finalContent =
            typeof finalResult === 'string'
              ? finalResult
              : typeof finalResult?.content === 'string'
                ? finalResult.content
                : '';
          return stripDeepSeekSafetyTags(finalContent || accumulated);
        } finally {
          if (signal) signal.removeEventListener('abort', abortHandler);
          unlisten?.();
        }
      },
      async cancelCompletion(requestId: string): Promise<void> {
        await invoke('cancel_ai_quant_stream', { requestId }).catch(() => {});
      },
    };
  },
};
