<script lang="ts">
  import { onMount, onDestroy } from 'svelte';
  import {
    ChevronDown,
    RefreshCw,
    X,
    Search,
    Plus,
    Check,
    ArrowUpDown,
    SlidersHorizontal,
    TrendingUp,
    TrendingDown,
  } from 'lucide-svelte';
  import { platform } from '@platform';
  import { fetchWatchlistQuote, type WatchlistQuote } from './watchlist-quotes';
  import {
    defaultScreenerItems,
    buildScreenerRows,
    filterAndSortScreenerRows,
    formatCompactVolume,
    formatScreenerPrice,
    type ScreenerMarketGroup,
    type ScreenerPreset,
    type ScreenerSortKey,
  } from './lib/screener';
  import type { WatchlistItem } from './watchlist';
  import { assetIconDataUri, displayAssetTitle, displayTicker } from './lib/asset-metadata';

  let {
    activeProvider,
    activeSymbol,
    savedIdentities = new Set<string>(),
    onSelect,
    onAddToWatchlist,
    onClose,
  }: {
    activeProvider: string;
    activeSymbol: string;
    savedIdentities?: Set<string>;
    onSelect: (item: WatchlistItem) => void;
    onAddToWatchlist?: (item: WatchlistItem) => void;
    onClose: () => void;
  } = $props();

  const items = defaultScreenerItems();

  let quotes = $state<Record<string, { quote?: WatchlistQuote; error?: string }>>({});
  let loading = $state(false);
  let lastUpdatedAt = $state<number | null>(null);
  let marketGroup = $state<ScreenerMarketGroup>('all');
  let preset = $state<ScreenerPreset>('all');
  let columnView = $state<'overview' | 'performance'>('overview');
  let query = $state('');
  let sortKey = $state<ScreenerSortKey>('changePercent');
  let sortDir = $state<'asc' | 'desc'>('desc');
  let switcherOpen = $state(false);
  let width = $state(470);
  let resizeDrag: { pointerId: number; startX: number; startWidth: number } | null = null;

  try {
    const stored = Number(platform.storage.getItem('deplyze.screener.width'));
    if (Number.isFinite(stored) && stored >= 360 && stored <= 720) width = stored;
  } catch {
    /* ignore */
  }

  const groupLabels: Record<ScreenerMarketGroup, { title: string; subtitle: string }> = {
    all: { title: 'Market Screener', subtitle: 'All markets' },
    forex: { title: 'Forex Screener', subtitle: 'Major & cross pairs' },
    commodities: { title: 'Commodities Screener', subtitle: 'Spot metals' },
    crypto: { title: 'Crypto Screener', subtitle: 'Binance Spot pairs' },
  };

  const presetChips: Array<{ id: ScreenerPreset; label: string }> = [
    { id: 'all', label: 'All' },
    { id: 'gainers', label: 'Top Gainers' },
    { id: 'losers', label: 'Top Losers' },
    { id: 'strong_buy', label: 'Buy Signals' },
    { id: 'strong_sell', label: 'Sell Signals' },
    { id: 'high_vol', label: 'Active Vol' },
  ];

  const rows = $derived(buildScreenerRows(items, quotes));
  const visibleRows = $derived(
    filterAndSortScreenerRows(rows, {
      group: marketGroup,
      preset,
      query,
      sortKey,
      sortDir,
    }),
  );

  let requestSeq = 0;
  let refreshTimer: ReturnType<typeof setInterval> | undefined;

  async function refreshQuotes() {
    const seq = ++requestSeq;
    loading = true;
    let cursor = 0;
    const workers = Array.from({ length: 4 }, async () => {
      while (cursor < items.length) {
        const item = items[cursor++];
        try {
          const quote = await fetchWatchlistQuote(item);
          if (seq !== requestSeq) return;
          if (quote) {
            quotes = { ...quotes, [item.identity]: { quote } };
          } else {
            quotes = { ...quotes, [item.identity]: { ...quotes[item.identity], error: 'Unavailable' } };
          }
        } catch (err) {
          if (seq === requestSeq) {
            quotes = { ...quotes, [item.identity]: { ...quotes[item.identity], error: String(err) } };
          }
        }
      }
    });
    await Promise.all(workers);
    if (seq === requestSeq) {
      loading = false;
      lastUpdatedAt = Date.now();
    }
  }

  onMount(() => {
    void refreshQuotes();
    refreshTimer = setInterval(() => {
      if (document.visibilityState === 'visible') void refreshQuotes();
    }, 30_000);
  });

  onDestroy(() => {
    requestSeq++;
    if (refreshTimer) clearInterval(refreshTimer);
  });

  function toggleSort(key: ScreenerSortKey) {
    if (sortKey === key) {
      sortDir = sortDir === 'desc' ? 'asc' : 'desc';
    } else {
      sortKey = key;
      sortDir = key === 'symbol' ? 'asc' : 'desc';
    }
  }

  function isActiveSymbol(item: WatchlistItem): boolean {
    return (
      item.provider.toLowerCase() === activeProvider.toLowerCase() &&
      item.symbol.replace(/_/g, '').toUpperCase() === activeSymbol.replace(/_/g, '').toUpperCase()
    );
  }

  function startResize(event: PointerEvent) {
    if (event.button !== 0) return;
    event.preventDefault();
    resizeDrag = { pointerId: event.pointerId, startX: event.clientX, startWidth: width };
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
  }

  function moveResize(event: PointerEvent) {
    if (!resizeDrag || resizeDrag.pointerId !== event.pointerId) return;
    const next = Math.max(360, Math.min(720, resizeDrag.startWidth + (resizeDrag.startX - event.clientX)));
    width = Math.round(next);
  }

  function endResize(event: PointerEvent) {
    if (!resizeDrag || resizeDrag.pointerId !== event.pointerId) return;
    resizeDrag = null;
    try {
      platform.storage.setItem('deplyze.screener.width', String(width));
    } catch {
      /* ignore */
    }
    const el = event.currentTarget as HTMLElement;
    if (el.hasPointerCapture(event.pointerId)) el.releasePointerCapture(event.pointerId);
  }

  function formatUpdatedTime(ts: number | null): string {
    if (!ts) return '';
    return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
  }
</script>

<svelte:window
  onclick={(e) => {
    if (switcherOpen && !(e.target as Element).closest('.scr-switcher')) switcherOpen = false;
  }}
  onkeydown={(e) => {
    if (e.key === 'Escape' && switcherOpen) switcherOpen = false;
  }}
/>

<aside
  class="scr-panel"
  style={`width:${width}px`}
  aria-label="Market Screener"
>
  <div
    class="scr-resizer"
    role="slider"
    aria-label="Resize screener panel"
    aria-orientation="vertical"
    aria-valuemin={360}
    aria-valuemax={720}
    aria-valuenow={width}
    tabindex="0"
    onpointerdown={startResize}
    onpointermove={moveResize}
    onpointerup={endResize}
    onpointercancel={endResize}
  ></div>

  <header class="scr-head">
    <div class="scr-switcher">
      <button
        type="button"
        class="scr-title-btn"
        aria-haspopup="menu"
        aria-expanded={switcherOpen}
        onclick={() => (switcherOpen = !switcherOpen)}
      >
        <SlidersHorizontal size={13} />
        <strong>{groupLabels[marketGroup].title}</strong>
        <ChevronDown size={13} />
      </button>
      {#if switcherOpen}
        <div class="scr-menu" role="menu" aria-label="Choose market screener">
          {#each (['all', 'forex', 'commodities', 'crypto'] as ScreenerMarketGroup[]) as grp}
            <button
              type="button"
              role="menuitem"
              class:active={marketGroup === grp}
              onclick={() => {
                marketGroup = grp;
                switcherOpen = false;
              }}
            >
              <span>
                <strong>{groupLabels[grp].title}</strong>
                <small>{groupLabels[grp].subtitle}</small>
              </span>
              {#if marketGroup === grp}<Check size={13} />{/if}
            </button>
          {/each}
        </div>
      {/if}
    </div>

    <div class="scr-head-actions">
      <button
        type="button"
        class="scr-icon-btn"
        class:spinning={loading}
        aria-label="Refresh screener quotes"
        title="Refresh quotes"
        onclick={() => void refreshQuotes()}
      >
        <RefreshCw size={13} />
      </button>
      <button type="button" class="scr-icon-btn" aria-label="Close screener" title="Close" onclick={onClose}>
        <X size={15} />
      </button>
    </div>
  </header>

  <div class="scr-subbar">
    <div class="scr-group-tabs" role="tablist" aria-label="Asset class">
      <button type="button" role="tab" aria-selected={marketGroup === 'all'} class:active={marketGroup === 'all'} onclick={() => (marketGroup = 'all')}>All</button>
      <button type="button" role="tab" aria-selected={marketGroup === 'forex'} class:active={marketGroup === 'forex'} onclick={() => (marketGroup = 'forex')}>Forex</button>
      <button type="button" role="tab" aria-selected={marketGroup === 'commodities'} class:active={marketGroup === 'commodities'} onclick={() => (marketGroup = 'commodities')}>Metals</button>
      <button type="button" role="tab" aria-selected={marketGroup === 'crypto'} class:active={marketGroup === 'crypto'} onclick={() => (marketGroup = 'crypto')}>Crypto</button>
    </div>

    <div class="scr-view-toggle" role="group" aria-label="Column view">
      <button type="button" class:active={columnView === 'overview'} onclick={() => (columnView = 'overview')}>Overview</button>
      <button type="button" class:active={columnView === 'performance'} onclick={() => (columnView = 'performance')}>Range</button>
    </div>
  </div>

  <div class="scr-pills" role="group" aria-label="Quick filters">
    {#each presetChips as chip}
      <button
        type="button"
        class="scr-pill"
        class:active={preset === chip.id}
        onclick={() => {
          preset = chip.id;
          if (chip.id === 'gainers') { sortKey = 'changePercent'; sortDir = 'desc'; }
          else if (chip.id === 'losers') { sortKey = 'changePercent'; sortDir = 'asc'; }
          else if (chip.id === 'high_vol') { sortKey = 'volume'; sortDir = 'desc'; }
          else if (chip.id === 'strong_buy') { sortKey = 'rating'; sortDir = 'desc'; }
          else if (chip.id === 'strong_sell') { sortKey = 'rating'; sortDir = 'asc'; }
        }}
      >
        {chip.label}
      </button>
    {/each}
  </div>

  <div class="scr-search-row">
    <div class="scr-search">
      <Search size={13} />
      <input
        type="text"
        bind:value={query}
        placeholder="Search symbol, pair, or exchange..."
        aria-label="Search screener"
        autocomplete="off"
      />
      {#if query}
        <button type="button" class="scr-clear" aria-label="Clear search" onclick={() => (query = '')}>
          <X size={11} />
        </button>
      {/if}
    </div>
    <span class="scr-count" title={lastUpdatedAt ? `Updated ${formatUpdatedTime(lastUpdatedAt)}` : ''}>
      {visibleRows.length} pairs
    </span>
  </div>

  <div class="scr-table-wrap">
    <table class="scr-table">
      <thead>
        <tr>
          <th class="col-sym">
            <button type="button" class:sorted={sortKey === 'symbol'} onclick={() => toggleSort('symbol')}>
              <span>Symbol</span>
              <span class="th-count">{visibleRows.length}</span>
            </button>
          </th>
          <th class="col-num">
            <button type="button" class:sorted={sortKey === 'price'} onclick={() => toggleSort('price')}>
              <span>Price</span>
              <ArrowUpDown size={10} />
            </button>
          </th>
          <th class="col-num">
            <button type="button" class:sorted={sortKey === 'changePercent'} onclick={() => toggleSort('changePercent')}>
              <span>Chg %</span>
              <ArrowUpDown size={10} />
            </button>
          </th>
          {#if columnView === 'overview'}
            <th class="col-num">
              <button type="button" class:sorted={sortKey === 'volume'} onclick={() => toggleSort('volume')}>
                <span>Vol</span>
                <ArrowUpDown size={10} />
              </button>
            </th>
            <th class="col-rating">
              <button type="button" class:sorted={sortKey === 'rating'} onclick={() => toggleSort('rating')}>
                <span>Rating</span>
                <ArrowUpDown size={10} />
              </button>
            </th>
          {:else}
            <th class="col-num"><span>High</span></th>
            <th class="col-num"><span>Low</span></th>
            <th class="col-range">
              <button type="button" class:sorted={sortKey === 'rangePos'} onclick={() => toggleSort('rangePos')}>
                <span>Day Pos</span>
              </button>
            </th>
          {/if}
          <th class="col-act" aria-label="Watchlist"></th>
        </tr>
      </thead>
      <tbody>
        {#if visibleRows.length === 0}
          <tr>
            <td colspan={columnView === 'overview' ? 6 : 7} class="scr-empty-cell">
              No markets match the current filter.
            </td>
          </tr>
        {:else}
          {#each visibleRows as row (row.item.identity)}
            {@const active = isActiveSymbol(row.item)}
            {@const saved = savedIdentities.has(row.item.identity)}
            {@const pct = row.quote?.changePercent ?? null}
            {@const icon = assetIconDataUri(row.item.symbol)}
            <tr
              class="scr-row"
              class:active-row={active}
              onclick={() => onSelect(row.item)}
              title={`Open ${displayTicker(row.item.symbol)} · ${displayAssetTitle(row.item.symbol)}`}
            >
              <td class="col-sym">
                <div class="sym-cell">
                  {#if icon}
                    <img src={icon} alt="" width="20" height="20" class="sym-ico" />
                  {:else}
                    <span class="sym-ico-fallback">{displayTicker(row.item.symbol).slice(0, 2)}</span>
                  {/if}
                  <div class="sym-meta">
                    <span class="sym-pill" class:active-pill={active}>{displayTicker(row.item.symbol)}</span>
                    <span class="sym-desc">{displayAssetTitle(row.item.symbol)}</span>
                  </div>
                </div>
              </td>

              <td class="col-num">
                <span class="price-val">{formatScreenerPrice(row.quote?.price, row.item.symbol)}</span>
                {#if row.item.quoteCurrency}
                  <span class="price-unit">{row.item.quoteCurrency}</span>
                {/if}
              </td>

              <td class="col-num">
                {#if pct !== null && Number.isFinite(pct)}
                  <span class="chg-val" class:up={pct > 0} class:down={pct < 0}>
                    {pct > 0 ? '+' : ''}{pct.toFixed(2)}%
                  </span>
                {:else}
                  <span class="muted">—</span>
                {/if}
              </td>

              {#if columnView === 'overview'}
                <td class="col-num">
                  <span class="vol-val">{formatCompactVolume(row.quote?.volume)}</span>
                </td>

                <td class="col-rating">
                  <span
                    class="rating-badge"
                    class:r-sbuy={row.rating === 'Strong Buy'}
                    class:r-buy={row.rating === 'Buy'}
                    class:r-sell={row.rating === 'Sell'}
                    class:r-ssell={row.rating === 'Strong Sell'}
                  >
                    {#if row.rating === 'Strong Buy' || row.rating === 'Buy'}
                      <TrendingUp size={10} />
                    {:else if row.rating === 'Strong Sell' || row.rating === 'Sell'}
                      <TrendingDown size={10} />
                    {/if}
                    <span>{row.rating}</span>
                  </span>
                </td>
              {:else}
                <td class="col-num"><span class="muted-mono">{formatScreenerPrice(row.quote?.high, row.item.symbol)}</span></td>
                <td class="col-num"><span class="muted-mono">{formatScreenerPrice(row.quote?.low, row.item.symbol)}</span></td>
                <td class="col-range">
                  {#if row.rangePos !== null}
                    <div class="range-bar" title={`${Math.round(row.rangePos * 100)}% of day range`}>
                      <span class="range-fill" style={`width:${Math.round(row.rangePos * 100)}%`}></span>
                    </div>
                  {:else}
                    <span class="muted">—</span>
                  {/if}
                </td>
              {/if}

              <td class="col-act">
                {#if onAddToWatchlist}
                  <button
                    type="button"
                    class="act-add"
                    class:saved
                    aria-label={saved ? `${displayTicker(row.item.symbol)} in watchlist` : `Add ${displayTicker(row.item.symbol)} to watchlist`}
                    title={saved ? 'In Watchlist' : 'Add to Watchlist'}
                    onclick={(e) => {
                      e.stopPropagation();
                      if (!saved) onAddToWatchlist(row.item);
                    }}
                  >
                    {#if saved}<Check size={12} />{:else}<Plus size={12} />{/if}
                  </button>
                {/if}
              </td>
            </tr>
          {/each}
        {/if}
      </tbody>
    </table>
  </div>

  <footer class="scr-foot">
    <span>Live feeds · OANDA & Binance Spot</span>
    {#if lastUpdatedAt}
      <span class="scr-ts">{formatUpdatedTime(lastUpdatedAt)}</span>
    {:else if loading}
      <span class="scr-ts">Loading quotes…</span>
    {/if}
  </footer>
</aside>

<style>
  .scr-panel {
    position: relative;
    min-width: 360px;
    max-width: 720px;
    height: 100%;
    display: flex;
    flex-direction: column;
    background: var(--tone-101114, #101114);
    border-left: 1px solid var(--tone-25272d, #25272d);
    color: var(--tone-d2d3d7, #d2d3d7);
    font-family: inherit;
    user-select: none;
  }

  .scr-resizer {
    position: absolute;
    left: -3px;
    top: 0;
    bottom: 0;
    width: 6px;
    cursor: ew-resize;
    z-index: 5;
  }
  .scr-resizer:hover {
    background: rgba(190, 83, 52, 0.35);
  }

  .scr-head {
    height: 44px;
    flex: none;
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0 10px 0 12px;
    border-bottom: 1px solid var(--tone-24262c, #24262c);
  }

  .scr-switcher {
    position: relative;
  }
  .scr-title-btn {
    height: 30px;
    display: inline-flex;
    align-items: center;
    gap: 7px;
    padding: 0 8px;
    border-radius: 6px;
    color: var(--tone-e0e1e4, #e0e1e4);
    font-size: 12.5px;
  }
  .scr-title-btn:hover {
    background: var(--tone-1b1c21, #1b1c21);
  }
  .scr-title-btn strong {
    font-weight: 600;
  }

  .scr-menu {
    position: absolute;
    left: 0;
    top: calc(100% + 4px);
    z-index: 30;
    width: 230px;
    padding: 5px;
    display: flex;
    flex-direction: column;
    gap: 2px;
    background: var(--tone-15161a, #15161a);
    border: 1px solid var(--tone-30323a, #30323a);
    border-radius: 7px;
    box-shadow: 0 14px 36px rgba(0, 0, 0, 0.65);
  }
  .scr-menu button {
    width: 100%;
    padding: 7px 9px;
    border-radius: 5px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    text-align: left;
    color: var(--tone-d2d3d7, #d2d3d7);
  }
  .scr-menu button:hover {
    background: var(--tone-202127, #202127);
  }
  .scr-menu button.active {
    background: var(--tone-24262b, #24262b);
    color: #ffffff;
  }
  .scr-menu button > span {
    display: flex;
    flex-direction: column;
    gap: 1px;
  }
  .scr-menu strong {
    font-size: 11.5px;
    font-weight: 550;
  }
  .scr-menu small {
    font-size: 9.5px;
    color: var(--tone-7d8089, #7d8089);
  }

  .scr-head-actions {
    display: flex;
    align-items: center;
    gap: 2px;
  }
  .scr-icon-btn {
    width: 28px;
    height: 28px;
    display: grid;
    place-items: center;
    border-radius: 6px;
    color: var(--tone-858791, #858791);
  }
  .scr-icon-btn:hover {
    background: var(--tone-202127, #202127);
    color: var(--tone-eee, #ffffff);
  }
  .scr-icon-btn.spinning :global(svg) {
    animation: scr-spin 0.9s linear infinite;
  }
  @keyframes scr-spin {
    to { transform: rotate(360deg); }
  }

  .scr-subbar {
    flex: none;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 9px 12px 6px;
  }
  .scr-group-tabs {
    display: flex;
    align-items: center;
    gap: 3px;
  }
  .scr-group-tabs button {
    height: 26px;
    padding: 0 9px;
    border-radius: 5px;
    font-size: 11px;
    font-weight: 500;
    color: var(--tone-858791, #858791);
  }
  .scr-group-tabs button:hover {
    color: var(--tone-e0e1e4, #e0e1e4);
    background: var(--tone-1b1c21, #1b1c21);
  }
  .scr-group-tabs button.active {
    background: var(--tone-24262b, #24262b);
    color: #ffffff;
    font-weight: 600;
  }

  .scr-view-toggle {
    display: inline-flex;
    padding: 2px;
    gap: 2px;
    background: var(--tone-15161a, #15161a);
    border: 1px solid var(--tone-25272d, #25272d);
    border-radius: 5px;
  }
  .scr-view-toggle button {
    height: 21px;
    padding: 0 8px;
    border-radius: 4px;
    font-size: 10px;
    font-weight: 500;
    color: var(--tone-858791, #858791);
  }
  .scr-view-toggle button.active {
    background: var(--tone-282a30, #282a30);
    color: #ffffff;
  }

  .scr-pills {
    flex: none;
    display: flex;
    align-items: center;
    gap: 5px;
    padding: 2px 12px 8px;
    overflow-x: auto;
    scrollbar-width: none;
  }
  .scr-pills::-webkit-scrollbar {
    display: none;
  }
  .scr-pill {
    flex: none;
    height: 24px;
    padding: 0 9px;
    border-radius: 12px;
    border: 1px solid var(--tone-2c2e35, #2c2e35);
    background: var(--tone-15161a, #15161a);
    color: var(--tone-94969e, #94969e);
    font-size: 10px;
    font-weight: 500;
    transition: background-color 0.12s, color 0.12s, border-color 0.12s;
  }
  .scr-pill:hover {
    color: #ffffff;
    border-color: var(--tone-41434b, #41434b);
  }
  .scr-pill.active {
    background: #e8eaef;
    border-color: #e8eaef;
    color: #101114;
    font-weight: 600;
  }

  .scr-search-row {
    flex: none;
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 0 12px 9px;
    border-bottom: 1px solid var(--tone-24262c, #24262c);
  }
  .scr-search {
    flex: 1;
    min-width: 0;
    height: 30px;
    display: flex;
    align-items: center;
    gap: 7px;
    padding: 0 9px;
    background: var(--tone-15161a, #15161a);
    border: 1px solid var(--tone-2c2e35, #2c2e35);
    border-radius: 6px;
    color: var(--tone-7d8089, #7d8089);
  }
  .scr-search input {
    flex: 1;
    min-width: 0;
    border: 0;
    outline: 0;
    background: transparent;
    color: var(--tone-e6e7eb, #e6e7eb);
    font-size: 11px;
  }
  .scr-search input::placeholder {
    color: var(--tone-70737c, #70737c);
  }
  .scr-clear {
    width: 18px;
    height: 18px;
    display: grid;
    place-items: center;
    color: var(--tone-858791, #858791);
  }
  .scr-count {
    flex: none;
    font-size: 10px;
    font-family: "Roboto Mono", monospace;
    color: var(--tone-7d8089, #7d8089);
  }

  .scr-table-wrap {
    flex: 1;
    min-height: 0;
    overflow: auto;
    scrollbar-width: thin;
    scrollbar-color: var(--tone-353740, #353740) transparent;
  }
  .scr-table {
    width: 100%;
    border-collapse: collapse;
    font-size: 11px;
  }
  .scr-table thead th {
    position: sticky;
    top: 0;
    z-index: 2;
    height: 32px;
    padding: 0 8px;
    background: var(--tone-121317, #121317);
    border-bottom: 1px solid var(--tone-25272d, #25272d);
    color: var(--tone-83858d, #83858d);
    font-size: 10px;
    font-weight: 500;
    text-align: left;
    white-space: nowrap;
  }
  .scr-table thead th button {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    color: inherit;
    font-size: inherit;
    font-weight: inherit;
  }
  .scr-table thead th button:hover,
  .scr-table thead th button.sorted {
    color: var(--tone-e0e1e4, #e0e1e4);
  }
  .th-count {
    font-family: "Roboto Mono", monospace;
    font-size: 9.5px;
    color: var(--tone-70737c, #70737c);
  }

  .col-sym { padding-left: 12px !important; }
  .col-num { text-align: right !important; white-space: nowrap; }
  .col-num button { justify-content: flex-end; }
  .col-rating { text-align: right !important; white-space: nowrap; }
  .col-range { width: 64px; text-align: right !important; }
  .col-act { width: 32px; padding-right: 10px !important; text-align: right !important; }

  .scr-row {
    height: 44px;
    border-bottom: 1px solid var(--tone-1b1c21, #1b1c21);
    cursor: pointer;
    transition: background-color 0.1s ease;
  }
  .scr-row:hover {
    background: var(--tone-191a1f, #191a1f);
  }
  .scr-row.active-row {
    background: var(--tone-202127, #202127);
  }
  .scr-row td {
    padding: 0 8px;
    vertical-align: middle;
  }

  .sym-cell {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 118px;
  }
  .sym-ico {
    width: 20px;
    height: 20px;
    border-radius: 50%;
    flex: none;
  }
  .sym-ico-fallback {
    width: 20px;
    height: 20px;
    border-radius: 50%;
    flex: none;
    display: grid;
    place-items: center;
    background: var(--tone-24262b, #24262b);
    color: var(--tone-d2d3d7, #d2d3d7);
    font-size: 9px;
    font-weight: 600;
  }
  .sym-meta {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }
  .sym-pill {
    display: inline-flex;
    align-items: center;
    align-self: flex-start;
    padding: 2px 6px;
    border-radius: 4px;
    background: var(--tone-202127, #202127);
    color: var(--tone-e6e7eb, #e6e7eb);
    font-size: 10.5px;
    font-weight: 600;
    line-height: 1.15;
    letter-spacing: 0.2px;
  }
  .sym-pill.active-pill {
    background: #BE5334;
    color: #ffffff;
  }
  .sym-desc {
    max-width: 120px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 9.5px;
    color: var(--tone-7d8089, #7d8089);
  }

  .price-val {
    font-family: "Roboto Mono", monospace;
    font-size: 11px;
    font-weight: 500;
    color: var(--tone-e2e3e6, #e2e3e6);
  }
  .price-unit {
    margin-left: 3px;
    font-size: 8.5px;
    color: var(--tone-70737c, #70737c);
  }
  .chg-val {
    font-family: "Roboto Mono", monospace;
    font-size: 11px;
    font-weight: 550;
  }
  .chg-val.up { color: #089981; }
  .chg-val.down { color: #f23645; }
  .vol-val,
  .muted-mono {
    font-family: "Roboto Mono", monospace;
    font-size: 10.5px;
    color: var(--tone-94969e, #94969e);
  }
  .muted { color: var(--tone-70737c, #70737c); }

  .rating-badge {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    padding: 2px 6px;
    border-radius: 4px;
    font-size: 9.5px;
    font-weight: 600;
    background: var(--tone-1b1c21, #1b1c21);
    color: var(--tone-94969e, #94969e);
  }
  .rating-badge.r-sbuy { background: rgba(8, 153, 129, 0.2); color: #16c49d; }
  .rating-badge.r-buy { background: rgba(8, 153, 129, 0.11); color: #089981; }
  .rating-badge.r-sell { background: rgba(242, 54, 69, 0.12); color: #f23645; }
  .rating-badge.r-ssell { background: rgba(242, 54, 69, 0.22); color: #ff5b69; }

  .range-bar {
    width: 52px;
    height: 5px;
    margin-left: auto;
    border-radius: 3px;
    background: var(--tone-24262b, #24262b);
    overflow: hidden;
  }
  .range-fill {
    display: block;
    height: 100%;
    border-radius: 3px;
    background: #BE5334;
  }

  .act-add {
    width: 22px;
    height: 22px;
    display: inline-grid;
    place-items: center;
    border-radius: 5px;
    color: var(--tone-858791, #858791);
  }
  .act-add:hover {
    background: var(--tone-26282e, #26282e);
    color: #ffffff;
  }
  .act-add.saved {
    color: #089981;
  }

  .scr-empty-cell {
    padding: 36px 14px !important;
    text-align: center;
    color: var(--tone-7d8089, #7d8089);
    font-size: 11px;
  }

  .scr-foot {
    height: 30px;
    flex: none;
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0 12px;
    border-top: 1px solid var(--tone-24262c, #24262c);
    font-size: 9.5px;
    color: var(--tone-7d8089, #7d8089);
  }
  .scr-ts {
    font-family: "Roboto Mono", monospace;
  }

  @media (max-width: 1024px) {
    .scr-panel {
      min-width: 320px;
      max-width: min(460px, 56vw);
    }
    .sym-desc {
      max-width: 84px;
    }
  }

  @media (max-width: 767px) {
    .scr-panel {
      position: fixed !important;
      top: 46px;
      left: 0;
      right: 0;
      bottom: calc(46px + env(safe-area-inset-bottom, 0px));
      width: 100% !important;
      max-width: 100% !important;
      min-width: 0 !important;
      height: auto !important;
      z-index: 65;
      border-left: 0;
    }
    .scr-resizer {
      display: none;
    }
    .sym-desc {
      max-width: 100px;
    }
  }
</style>
