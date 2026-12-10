import type { AiQuantTransport } from '../../ai-quant/deepseek-client';
import type { DataProvider, OHLCV } from '@luxalgo/vela';
import type { WorkspaceStorage } from '@luxalgo/vela/workspace';
import type { InstrumentSearchResult, WatchlistItem } from '../../watchlist';
import type { WatchlistQuote } from '../../watchlist-quote-math';

export type TradeVenue =
  | 'binance'
  | 'coinbase'
  | 'hyperliquid'
  | 'oanda'
  | 'narwhal'
  | 'finzdata'
  | 'local';

export const isGatewayVenue = (venue: TradeVenue) =>
  venue === 'oanda' || venue === 'narwhal' || venue === 'finzdata';

export type FeedHealth = {
  venue: string;
  instrument: string;
  status: string;
  lastMessageMs?: number | null;
  coverageStartMs?: number | null;
  coverageEndMs?: number | null;
  tradesStored: number;
  gapsDetected: number;
  gapDetectionAvailable: boolean;
  quoteCurrency?: string;
  historyNote: string;
  lastError?: string | null;
};

export type Level = { bid: number; ask: number; bidQuote: number; askQuote: number };

export type FootprintHistory = {
  venue: string;
  instrument: string;
  bars: Array<{ time: number; levels: Array<Level & { price: number }> }>;
  step: number;
  ticksPerRow: number;
  coverageStartMs?: number | null;
  coverageEndMs?: number | null;
  trades: number;
  sourceEventIds: string[];
  gapsDetected: number;
  historyNote: string;
  quoteCurrency: string;
};

export type NormalizedTrade = {
  venue: string;
  instrument: string;
  timestampMs: number;
  price: number;
  size: number;
  aggressorSide: 'buy' | 'sell';
  sourceEventId: string;
  contractMultiplier: number;
};

export type FeedInfo = {
  venue: string;
  instrument: string;
  tickSize: number;
  contractType: string;
  contractMultiplier: number;
  quoteCurrency: string;
  historyNote: string;
  gapDetectionAvailable: boolean;
};

export type ProviderStatus = {
  provider: string;
  status: string;
  error?: string | null;
};

export type SearchPayload = {
  results: InstrumentSearchResult[];
  providers: ProviderStatus[];
};

export type GatewayQuote = {
  price: number;
  time: number;
  delayMs?: number;
  freshness: 'stale' | 'delayed' | 'live' | 'market_closed';
  marketSession?: string;
};

export type LocalDataset = {
  symbol: string;
  name: string;
  timeframe: string;
  bars: OHLCV[];
  uploadedAt: string;
  sourceFile?: string;
};

export type WorkspaceBackupSnapshot = {
  version: 1;
  app: 'deplyzefx' | 'deplyzeview';
  exportedAt: string;
  entries: Record<string, string>;
};

export interface StorageAdapter extends WorkspaceStorage {
  readonly backend: 'indexeddb' | 'localStorage' | 'memory';
  hydrate(): Promise<void>;
  get(key: string): string | null;
  set(key: string, value: string): void;
  remove(key: string): void;
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
  keys(prefix?: string): string[];
  flush(): Promise<void>;
  exportSnapshot(): Promise<WorkspaceBackupSnapshot>;
  importSnapshot(snapshot: unknown): Promise<{ importedKeys: number }>;
}

export interface TradeFeedSubscription {
  info: FeedInfo;
  history: FootprintHistory;
  unsubscribe: () => Promise<void>;
}

export type OandaAuthState = {
  unlocked: boolean;
  env: 'practice' | 'live' | null;
};

export interface OandaAuthController {
  getState(): OandaAuthState;
  subscribe(listener: (state: OandaAuthState) => void): () => void;
  unlock(pin: string): Promise<OandaAuthState>;
  lock(): void;
}

export interface MarketFeedAdapter {
  readonly supportsFootprint: boolean;
  readonly supportsLocalUpload: boolean;
  readonly oandaAuth?: OandaAuthController;
  createDataProviders(): Record<string, () => DataProvider>;
  getBars(venue: TradeVenue, ticker: string, timeframe: string, range: { from?: number; to?: number; limit?: number }): Promise<OHLCV[]>;
  getSearchCatalog(): Promise<SearchPayload>;
  searchInstruments(query: string): Promise<SearchPayload>;
  fetchWatchlistQuote(item: WatchlistItem): Promise<WatchlistQuote | null>;
  subscribeTradeFeed?(
    request: { venue: TradeVenue; instrument: string; barIntervalMs: number; ticksPerRow: number },
    handlers: { onTrade: (trade: NormalizedTrade) => void; onHealth: (health: FeedHealth) => void },
  ): Promise<TradeFeedSubscription>;
  registerLocalDataset?(dataset: LocalDataset): Promise<InstrumentSearchResult>;
  listLocalDatasets?(): LocalDataset[];
  removeLocalDataset?(symbol: string): Promise<void>;
}

export interface PlatformAdapter {
  readonly target: 'desktop' | 'web';
  readonly appName: string;
  readonly showVelaAttribution: boolean;
  readonly hasNativeWindowControls: boolean;
  readonly storage: StorageAdapter;
  readonly market: MarketFeedAdapter;
  windowAction?(action: 'minimize' | 'maximize' | 'close'): Promise<void>;
  onFeedHealth?(handler: (health: FeedHealth) => void): () => void;
  createAiQuantTransport?(): AiQuantTransport;
}
