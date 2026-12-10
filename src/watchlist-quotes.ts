import { platform } from '@platform';
import type { WatchlistItem } from './watchlist';
import type { WatchlistQuote } from './watchlist-quote-math';

export { buildWatchlistQuote } from './watchlist-quote-math';
export type { DailyBar, WatchlistQuote } from './watchlist-quote-math';

export async function fetchWatchlistQuote(item: WatchlistItem): Promise<WatchlistQuote | null> {
  return platform.market.fetchWatchlistQuote(item);
}
