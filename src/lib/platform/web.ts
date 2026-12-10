import type { BarRange, DataProvider, OHLCV, SymbolDescriptor } from '@luxalgo/vela';
import { BinanceProvider } from '@luxalgo/vela/providers/binance';
import { CoinbaseProvider } from '@luxalgo/vela/providers/coinbase';
import { HyperliquidProvider } from '@luxalgo/vela/providers/hyperliquid';
import { instrumentIdentity, type InstrumentSearchResult, type WatchlistItem } from '../../watchlist';
import { buildWatchlistQuote } from '../../watchlist-quote-math';
import { matchesInstrumentQuery } from '../../market-search';
import { displayAssetTitle } from '../asset-metadata';
import { LocalMarketDataProvider } from './local-bars';
import { OandaWebProvider } from './oanda-web';
import { IndexedDbStorageAdapter } from './storage';
import type {
  LocalDataset,
  MarketFeedAdapter,
  PlatformAdapter,
  ProviderStatus,
  SearchPayload,
  TradeVenue,
} from './types';

const CATALOG_TTL_MS = 10 * 60_000;

const storage = new IndexedDbStorageAdapter('deplyzefx');

const binanceProvider = new BinanceProvider();
const coinbaseProvider = new CoinbaseProvider();
const hyperliquidProvider = new HyperliquidProvider();
const localProvider = new LocalMarketDataProvider(storage);
const oandaProvider = new OandaWebProvider();

function createUnavailableGatewayProvider(name: string): DataProvider {
  return {
    info: () => ({
      name,
      displayName: `${name.toUpperCase()} (Desktop only)`,
      capabilities: { enumerate: false, stream: false, symbolInfo: false },
    }),
    async getBars() {
      throw new Error(
        `${name.toUpperCase()} requires private gateway credentials and is unavailable on web. Use Import CSV for FX/Gold replay, or switch to Binance, Coinbase, or Hyperliquid.`,
      );
    },
    subscribe() {
      return () => {};
    },
  };
}

const gatewayFallbacks: Record<'narwhal' | 'finzdata', DataProvider> = {
  narwhal: createUnavailableGatewayProvider('narwhal'),
  finzdata: createUnavailableGatewayProvider('finzdata'),
};

function providerForVenue(venue: TradeVenue): DataProvider {
  switch (venue) {
    case 'binance':
      return binanceProvider;
    case 'coinbase':
      return coinbaseProvider;
    case 'hyperliquid':
      return hyperliquidProvider;
    case 'local':
      return localProvider;
    case 'oanda':
      return oandaProvider;
    case 'narwhal':
    case 'finzdata':
      return gatewayFallbacks[venue];
  }
}

function inferBinanceQuote(ticker: string): string {
  const base = ticker.endsWith('.P') ? ticker.slice(0, -2) : ticker;
  for (const suffix of ['USDT', 'USDC', 'FDUSD', 'BUSD', 'USD', 'BTC', 'ETH', 'BNB', 'EUR']) {
    if (base.endsWith(suffix)) return suffix;
  }
  return 'USDT';
}

function inferLocalAssetClass(symbol: string): string {
  const s = symbol.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (/^(XAU|XAG|GOLD|SILVER|WTI|BRENT|USOIL|UKOIL|NGAS|COPPER|CL|GC|SI)/.test(s)) return 'commodities';
  if (/^(SPX|SPY|NDX|NAS100|US100|US30|DJI|US500|GER40|DAX|UK100|JP225|DXY|ES|NQ|YM)/.test(s)) return 'indices';
  if (/^(EUR|USD|GBP|JPY|CHF|CAD|AUD|NZD){2}$/.test(s)) return 'forex';
  return 'other';
}

function descriptorToSearchResult(
  provider: 'binance' | 'coinbase' | 'hyperliquid',
  item: SymbolDescriptor,
): InstrumentSearchResult {
  const symbol = item.ticker;
  const isPerp =
    provider === 'binance'
      ? symbol.endsWith('.P')
      : provider === 'hyperliquid'
        ? !symbol.includes('/')
        : false;
  const instrumentType = isPerp ? 'perpetual' : 'spot';
  const exchange =
    provider === 'binance'
      ? isPerp
        ? 'Binance Futures'
        : 'Binance Spot'
      : provider === 'coinbase'
        ? 'Coinbase Exchange'
        : 'Hyperliquid';
  const quoteCurrency =
    provider === 'coinbase'
      ? symbol.split('-')[1] ?? 'USD'
      : provider === 'hyperliquid'
        ? symbol.includes('/')
          ? symbol.split('/')[1]
          : 'USDC'
        : inferBinanceQuote(symbol);

  const result: InstrumentSearchResult = {
    provider,
    symbol,
    instrumentId: symbol,
    name: item.description || (isPerp ? `${symbol} Perpetual` : symbol),
    assetClass: 'crypto',
    instrumentType,
    exchange,
    quoteCurrency,
    contractExpiry: null,
    delayMs: 0,
    dataStatus: 'Real-time',
    aliases: [],
    identity: '',
  };
  result.identity = instrumentIdentity(result);
  return result;
}

function datasetToSearchResult(dataset: LocalDataset): InstrumentSearchResult {
  const assetClass = inferLocalAssetClass(dataset.symbol);
  const result: InstrumentSearchResult = {
    provider: 'local',
    symbol: dataset.symbol,
    instrumentId: dataset.symbol,
    name: displayAssetTitle(dataset.symbol),
    assetClass,
    instrumentType: assetClass === 'forex' ? 'spot_forex' : assetClass === 'commodities' ? 'spot_metal' : 'historical',
    exchange: null,
    quoteCurrency: null,
    contractExpiry: null,
    delayMs: null,
    dataStatus: `${dataset.bars.length.toLocaleString()} bars`,
    aliases: dataset.sourceFile ? [dataset.sourceFile] : [],
    identity: '',
  };
  result.identity = instrumentIdentity(result);
  return result;
}

type CachedCatalog = {
  fetchedAt: number;
  results: InstrumentSearchResult[];
  providers: ProviderStatus[];
};

let remoteCatalogCache: CachedCatalog | null = null;
let remoteCatalogPromise: Promise<CachedCatalog> | null = null;

async function loadRemoteCryptoCatalog(): Promise<CachedCatalog> {
  if (remoteCatalogCache && Date.now() - remoteCatalogCache.fetchedAt < CATALOG_TTL_MS) {
    return remoteCatalogCache;
  }
  if (remoteCatalogPromise) return remoteCatalogPromise;

  remoteCatalogPromise = (async () => {
    const sources: Array<['binance' | 'coinbase' | 'hyperliquid', DataProvider]> = [
      ['binance', binanceProvider],
      ['coinbase', coinbaseProvider],
      ['hyperliquid', hyperliquidProvider],
    ];
    const settled = await Promise.all(
      sources.map(async ([name, provider]) => {
        try {
          const raw = (await provider.listSymbols?.()) ?? [];
          const items = raw
            .filter((entry) => entry && typeof entry.ticker === 'string' && !entry.group)
            .map((entry) => descriptorToSearchResult(name, entry));
          return { name, ok: true as const, items };
        } catch (error) {
          return {
            name,
            ok: false as const,
            error: error instanceof Error ? error.message : String(error),
          };
        }
      }),
    );

    const results: InstrumentSearchResult[] = [];
    const providers: ProviderStatus[] = [];
    const seen = new Set<string>();

    for (const outcome of settled) {
      if (outcome.ok) {
        providers.push({ provider: outcome.name, status: 'ok', error: null });
        for (const item of outcome.items) {
          if (!seen.has(item.identity)) {
            seen.add(item.identity);
            results.push(item);
          }
        }
      } else {
        providers.push({ provider: outcome.name, status: 'error', error: outcome.error });
      }
    }

    results.sort(
      (a, b) => a.symbol.localeCompare(b.symbol) || a.provider.localeCompare(b.provider),
    );

    const snapshot: CachedCatalog = { fetchedAt: Date.now(), results, providers };
    if (results.length > 0) {
      remoteCatalogCache = snapshot;
    }
    return snapshot;
  })().finally(() => {
    remoteCatalogPromise = null;
  });

  return remoteCatalogPromise;
}

const market: MarketFeedAdapter = {
  supportsFootprint: false,
  supportsLocalUpload: false,

  createDataProviders(): Record<string, () => DataProvider> {
    return {
      binance: () => binanceProvider,
      coinbase: () => coinbaseProvider,
      hyperliquid: () => hyperliquidProvider,
      local: () => localProvider,
      oanda: () => oandaProvider,
      narwhal: () => gatewayFallbacks.narwhal,
      finzdata: () => gatewayFallbacks.finzdata,
    };
  },

  async getBars(
    venue: TradeVenue,
    ticker: string,
    timeframe: string,
    range: BarRange,
  ): Promise<OHLCV[]> {
    return providerForVenue(venue).getBars(ticker, timeframe, range);
  },

  async getSearchCatalog(): Promise<SearchPayload> {
    const [remote, oandaOutcome] = await Promise.all([
      loadRemoteCryptoCatalog(),
      oandaProvider
        .listSearchResults()
        .then((items) => ({ ok: true as const, items }))
        .catch((error) => ({
          ok: false as const,
          error: error instanceof Error ? error.message : String(error),
        })),
    ]);

    const providers: ProviderStatus[] = [...remote.providers];
    const oandaResults: InstrumentSearchResult[] = [];
    if (oandaOutcome.ok) {
      providers.unshift({ provider: 'oanda', status: 'ok', error: null });
      oandaResults.push(...oandaOutcome.items);
    } else {
      providers.unshift({ provider: 'oanda', status: 'error', error: oandaOutcome.error });
    }
    return {
      results: [...oandaResults, ...remote.results],
      providers,
    };
  },

  async searchInstruments(query: string): Promise<SearchPayload> {
    const catalog = await this.getSearchCatalog();
    const filtered = catalog.results
      .filter((item) => matchesInstrumentQuery(item, query))
      .slice(0, 250);
    return { results: filtered, providers: catalog.providers };
  },

  async fetchWatchlistQuote(item: WatchlistItem) {
    const venue = item.provider as TradeVenue;
    if (venue === 'narwhal' || venue === 'finzdata') {
      return null;
    }
    if (venue === 'oanda') {
      const [bars, liveQuote] = await Promise.all([
        oandaProvider.getBars(item.symbol, '1D', { limit: 3 }).catch(() => []),
        oandaProvider.getWatchlistQuote(item.symbol).catch(() => undefined),
      ]);
      return buildWatchlistQuote(item, bars, liveQuote);
    }
    const bars = await providerForVenue(venue)
      .getBars(item.symbol, '1D', { limit: 3 })
      .catch(() => []);
    return buildWatchlistQuote(item, bars);
  },

  async registerLocalDataset(dataset: LocalDataset): Promise<InstrumentSearchResult> {
    const saved = localProvider.saveDataset(dataset);
    await storage.flush();
    return datasetToSearchResult(saved);
  },

  listLocalDatasets(): LocalDataset[] {
    return localProvider.listDatasets();
  },

  async removeLocalDataset(symbol: string): Promise<void> {
    localProvider.removeDataset(symbol);
    await storage.flush();
  },
};

export const platform: PlatformAdapter = {
  target: 'web',
  appName: 'DeplyzeFX',
  showVelaAttribution: false,
  hasNativeWindowControls: false,
  storage,
  market,
};
