import { instrumentIdentity, type WatchlistItem } from '../watchlist.ts';
import type { WatchlistQuote } from '../watchlist-quote-math.ts';

export type ScreenerMarketGroup = 'all' | 'forex' | 'commodities' | 'crypto';
export type ScreenerPreset = 'all' | 'gainers' | 'losers' | 'strong_buy' | 'strong_sell' | 'high_vol';
export type ScreenerSortKey = 'symbol' | 'price' | 'changePercent' | 'change' | 'volume' | 'rangePos' | 'rating';
export type ScreenerRating = 'Strong Buy' | 'Buy' | 'Neutral' | 'Sell' | 'Strong Sell';

export interface ScreenerRow {
  item: WatchlistItem;
  category: 'forex' | 'commodities' | 'crypto';
  quote: WatchlistQuote | null;
  error?: string;
  rangePos: number | null;
  rating: ScreenerRating;
  ratingScore: number;
}

export function defaultScreenerItems(): WatchlistItem[] {
  const seeds: Array<Omit<WatchlistItem, 'identity'>> = [
    // Commodities / Metals
    { provider: 'oanda', symbol: 'XAU_USD', instrumentId: 'XAU_USD', name: 'Gold Spot / U.S. Dollar', assetClass: 'metals', instrumentType: 'cfd', exchange: 'OANDA', quoteCurrency: 'USD', contractExpiry: null, delayMs: 0, dataStatus: 'Live', aliases: ['XAUUSD', 'GOLD'] },
    { provider: 'oanda', symbol: 'XAG_USD', instrumentId: 'XAG_USD', name: 'Silver Spot / U.S. Dollar', assetClass: 'metals', instrumentType: 'cfd', exchange: 'OANDA', quoteCurrency: 'USD', contractExpiry: null, delayMs: 0, dataStatus: 'Live', aliases: ['XAGUSD', 'SILVER'] },

    // Forex Majors & Crosses
    { provider: 'oanda', symbol: 'EUR_USD', instrumentId: 'EUR_USD', name: 'Euro / U.S. Dollar', assetClass: 'forex', instrumentType: 'spot_forex', exchange: 'OANDA', quoteCurrency: 'USD', contractExpiry: null, delayMs: 0, dataStatus: 'Live', aliases: ['EURUSD'] },
    { provider: 'oanda', symbol: 'GBP_USD', instrumentId: 'GBP_USD', name: 'British Pound / U.S. Dollar', assetClass: 'forex', instrumentType: 'spot_forex', exchange: 'OANDA', quoteCurrency: 'USD', contractExpiry: null, delayMs: 0, dataStatus: 'Live', aliases: ['GBPUSD'] },
    { provider: 'oanda', symbol: 'USD_JPY', instrumentId: 'USD_JPY', name: 'U.S. Dollar / Japanese Yen', assetClass: 'forex', instrumentType: 'spot_forex', exchange: 'OANDA', quoteCurrency: 'JPY', contractExpiry: null, delayMs: 0, dataStatus: 'Live', aliases: ['USDJPY'] },
    { provider: 'oanda', symbol: 'AUD_USD', instrumentId: 'AUD_USD', name: 'Australian Dollar / U.S. Dollar', assetClass: 'forex', instrumentType: 'spot_forex', exchange: 'OANDA', quoteCurrency: 'USD', contractExpiry: null, delayMs: 0, dataStatus: 'Live', aliases: ['AUDUSD'] },
    { provider: 'oanda', symbol: 'USD_CAD', instrumentId: 'USD_CAD', name: 'U.S. Dollar / Canadian Dollar', assetClass: 'forex', instrumentType: 'spot_forex', exchange: 'OANDA', quoteCurrency: 'CAD', contractExpiry: null, delayMs: 0, dataStatus: 'Live', aliases: ['USDCAD'] },
    { provider: 'oanda', symbol: 'USD_CHF', instrumentId: 'USD_CHF', name: 'U.S. Dollar / Swiss Franc', assetClass: 'forex', instrumentType: 'spot_forex', exchange: 'OANDA', quoteCurrency: 'CHF', contractExpiry: null, delayMs: 0, dataStatus: 'Live', aliases: ['USDCHF'] },
    { provider: 'oanda', symbol: 'NZD_USD', instrumentId: 'NZD_USD', name: 'New Zealand Dollar / U.S. Dollar', assetClass: 'forex', instrumentType: 'spot_forex', exchange: 'OANDA', quoteCurrency: 'USD', contractExpiry: null, delayMs: 0, dataStatus: 'Live', aliases: ['NZDUSD'] },
    { provider: 'oanda', symbol: 'EUR_GBP', instrumentId: 'EUR_GBP', name: 'Euro / British Pound', assetClass: 'forex', instrumentType: 'spot_forex', exchange: 'OANDA', quoteCurrency: 'GBP', contractExpiry: null, delayMs: 0, dataStatus: 'Live', aliases: ['EURGBP'] },
    { provider: 'oanda', symbol: 'EUR_JPY', instrumentId: 'EUR_JPY', name: 'Euro / Japanese Yen', assetClass: 'forex', instrumentType: 'spot_forex', exchange: 'OANDA', quoteCurrency: 'JPY', contractExpiry: null, delayMs: 0, dataStatus: 'Live', aliases: ['EURJPY'] },
    { provider: 'oanda', symbol: 'GBP_JPY', instrumentId: 'GBP_JPY', name: 'British Pound / Japanese Yen', assetClass: 'forex', instrumentType: 'spot_forex', exchange: 'OANDA', quoteCurrency: 'JPY', contractExpiry: null, delayMs: 0, dataStatus: 'Live', aliases: ['GBPJPY'] },

    // Crypto Spot Majors
    { provider: 'binance', symbol: 'BTCUSDT', instrumentId: 'BTCUSDT', name: 'Bitcoin / TetherUS', assetClass: 'crypto', instrumentType: 'spot', exchange: 'Binance Spot', quoteCurrency: 'USDT', contractExpiry: null, delayMs: 0, dataStatus: 'Real-time', aliases: ['BTC'] },
    { provider: 'binance', symbol: 'ETHUSDT', instrumentId: 'ETHUSDT', name: 'Ethereum / TetherUS', assetClass: 'crypto', instrumentType: 'spot', exchange: 'Binance Spot', quoteCurrency: 'USDT', contractExpiry: null, delayMs: 0, dataStatus: 'Real-time', aliases: ['ETH'] },
    { provider: 'binance', symbol: 'SOLUSDT', instrumentId: 'SOLUSDT', name: 'Solana / TetherUS', assetClass: 'crypto', instrumentType: 'spot', exchange: 'Binance Spot', quoteCurrency: 'USDT', contractExpiry: null, delayMs: 0, dataStatus: 'Real-time', aliases: ['SOL'] },
    { provider: 'binance', symbol: 'XRPUSDT', instrumentId: 'XRPUSDT', name: 'XRP / TetherUS', assetClass: 'crypto', instrumentType: 'spot', exchange: 'Binance Spot', quoteCurrency: 'USDT', contractExpiry: null, delayMs: 0, dataStatus: 'Real-time', aliases: ['XRP'] },
    { provider: 'binance', symbol: 'BNBUSDT', instrumentId: 'BNBUSDT', name: 'BNB / TetherUS', assetClass: 'crypto', instrumentType: 'spot', exchange: 'Binance Spot', quoteCurrency: 'USDT', contractExpiry: null, delayMs: 0, dataStatus: 'Real-time', aliases: ['BNB'] },
    { provider: 'binance', symbol: 'DOGEUSDT', instrumentId: 'DOGEUSDT', name: 'Dogecoin / TetherUS', assetClass: 'crypto', instrumentType: 'spot', exchange: 'Binance Spot', quoteCurrency: 'USDT', contractExpiry: null, delayMs: 0, dataStatus: 'Real-time', aliases: ['DOGE'] },
    { provider: 'binance', symbol: 'AVAXUSDT', instrumentId: 'AVAXUSDT', name: 'Avalanche / TetherUS', assetClass: 'crypto', instrumentType: 'spot', exchange: 'Binance Spot', quoteCurrency: 'USDT', contractExpiry: null, delayMs: 0, dataStatus: 'Real-time', aliases: ['AVAX'] },
    { provider: 'binance', symbol: 'LINKUSDT', instrumentId: 'LINKUSDT', name: 'Chainlink / TetherUS', assetClass: 'crypto', instrumentType: 'spot', exchange: 'Binance Spot', quoteCurrency: 'USDT', contractExpiry: null, delayMs: 0, dataStatus: 'Real-time', aliases: ['LINK'] },
  ];
  return seeds.map((entry) => ({ ...entry, identity: instrumentIdentity(entry) }));
}

export function screenerCategory(item: WatchlistItem): 'forex' | 'commodities' | 'crypto' {
  if (/crypto/.test(item.assetClass)) return 'crypto';
  if (/metal|commodity|commodities|energy/.test(item.assetClass)) return 'commodities';
  return 'forex';
}

export function computeRangePosition(quote: WatchlistQuote | null | undefined): number | null {
  if (!quote || quote.high == null || quote.low == null) return null;
  const span = quote.high - quote.low;
  if (!Number.isFinite(span) || span <= 0) return 0.5;
  return Math.max(0, Math.min(1, (quote.price - quote.low) / span));
}

export function computeTechnicalRating(
  quote: WatchlistQuote | null | undefined,
  category: 'forex' | 'commodities' | 'crypto',
): { rating: ScreenerRating; score: number } {
  if (!quote || quote.changePercent == null || !Number.isFinite(quote.changePercent)) {
    return { rating: 'Neutral', score: 0 };
  }
  const pct = quote.changePercent;
  const rangePos = computeRangePosition(quote);
  // Forex moves in smaller percentages than crypto; scale thresholds by asset class
  const strongThreshold = category === 'forex' ? 0.45 : category === 'commodities' ? 0.9 : 2.5;
  const mildThreshold = category === 'forex' ? 0.12 : category === 'commodities' ? 0.25 : 0.6;

  let score = 0;
  if (pct >= strongThreshold) score += 2;
  else if (pct >= mildThreshold) score += 1;
  else if (pct <= -strongThreshold) score -= 2;
  else if (pct <= -mildThreshold) score -= 1;

  if (rangePos !== null) {
    if (rangePos >= 0.72) score += 1;
    else if (rangePos <= 0.28) score -= 1;
  }

  if (score >= 2) return { rating: 'Strong Buy', score };
  if (score === 1) return { rating: 'Buy', score };
  if (score <= -2) return { rating: 'Strong Sell', score };
  if (score === -1) return { rating: 'Sell', score };
  return { rating: 'Neutral', score: 0 };
}

export function formatCompactVolume(vol: number | null | undefined): string {
  if (vol == null || !Number.isFinite(vol) || vol <= 0) return '—';
  if (vol >= 1_000_000_000) return `${(vol / 1_000_000_000).toFixed(2)}B`;
  if (vol >= 1_000_000) return `${(vol / 1_000_000).toFixed(2)}M`;
  if (vol >= 1_000) return `${(vol / 1_000).toFixed(1)}K`;
  return String(Math.round(vol));
}

export function formatScreenerPrice(price: number | null | undefined, symbol: string): string {
  if (price == null || !Number.isFinite(price)) return '—';
  const upper = symbol.toUpperCase();
  if (/JPY/.test(upper)) return price.toFixed(3);
  if (/^(?:EUR|GBP|AUD|NZD|USD|CAD|CHF)[_-]?(?:USD|EUR|GBP|AUD|NZD|CAD|CHF)$/.test(upper)) {
    return price.toFixed(5);
  }
  if (/XAU|XAG/.test(upper)) return price.toFixed(2);
  if (Math.abs(price) < 1) return price.toFixed(4);
  if (Math.abs(price) >= 1000) {
    return price.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
  return price.toFixed(2);
}

export function buildScreenerRows(
  items: WatchlistItem[],
  quotes: Record<string, { quote?: WatchlistQuote; error?: string }>,
): ScreenerRow[] {
  return items.map((item) => {
    const entry = quotes[item.identity];
    const quote = entry?.quote ?? null;
    const category = screenerCategory(item);
    const rangePos = computeRangePosition(quote);
    const { rating, score } = computeTechnicalRating(quote, category);
    return {
      item,
      category,
      quote,
      error: entry?.error,
      rangePos,
      rating,
      ratingScore: score,
    };
  });
}

export function filterAndSortScreenerRows(
  rows: ScreenerRow[],
  options: {
    group: ScreenerMarketGroup;
    preset: ScreenerPreset;
    query: string;
    sortKey: ScreenerSortKey;
    sortDir: 'asc' | 'desc';
  },
): ScreenerRow[] {
  const q = options.query.trim().toLowerCase();
  const filtered = rows.filter((row) => {
    if (options.group !== 'all' && row.category !== options.group) return false;
    if (q) {
      const cleanSym = row.item.symbol.replace(/_/g, '').toLowerCase();
      const hit =
        cleanSym.includes(q) ||
        row.item.symbol.toLowerCase().includes(q) ||
        row.item.name.toLowerCase().includes(q) ||
        (row.item.exchange ?? '').toLowerCase().includes(q);
      if (!hit) return false;
    }
    switch (options.preset) {
      case 'gainers':
        return (row.quote?.changePercent ?? -Infinity) > 0;
      case 'losers':
        return (row.quote?.changePercent ?? Infinity) < 0;
      case 'strong_buy':
        return row.rating === 'Strong Buy' || row.rating === 'Buy';
      case 'strong_sell':
        return row.rating === 'Strong Sell' || row.rating === 'Sell';
      case 'high_vol':
        return (row.quote?.volume ?? 0) > 0;
      default:
        return true;
    }
  });

  const dir = options.sortDir === 'asc' ? 1 : -1;
  return [...filtered].sort((a, b) => {
    switch (options.sortKey) {
      case 'symbol':
        return a.item.symbol.localeCompare(b.item.symbol) * dir;
      case 'price':
        return ((a.quote?.price ?? -Infinity) - (b.quote?.price ?? -Infinity)) * dir;
      case 'change':
        return ((a.quote?.change ?? -Infinity) - (b.quote?.change ?? -Infinity)) * dir;
      case 'changePercent':
        return ((a.quote?.changePercent ?? -Infinity) - (b.quote?.changePercent ?? -Infinity)) * dir;
      case 'volume':
        return ((a.quote?.volume ?? -1) - (b.quote?.volume ?? -1)) * dir;
      case 'rangePos':
        return ((a.rangePos ?? -1) - (b.rangePos ?? -1)) * dir;
      case 'rating':
        return (a.ratingScore - b.ratingScore) * dir;
      default:
        return 0;
    }
  });
}
