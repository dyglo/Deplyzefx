<script lang="ts">
  import {
    Bookmark, ChevronDown, Plus, X, MoreHorizontal, Search, RefreshCw,
    ListTree, Copy, Trash2, Check, ExternalLink, Edit2, Bell, Minus
  } from 'lucide-svelte';
  import { platform } from '@platform';
  import {
    watchlistCategory, reorderWatchlist, formatWatchlistNumber,
    formatWatchlistPriceParts, type WatchlistItem, type WatchlistCollection
  } from './watchlist';
  import { assetIconDataUri, displayAssetTitle, displayTicker } from './lib/asset-metadata';
  import type { WatchlistQuote } from './watchlist-quotes';

  export let items: WatchlistItem[];
  export let collection: WatchlistCollection;
  export let quotes: Record<string, { quote?: WatchlistQuote; error?: string }>;
  export let symbol: string;
  export let provider: string;
  export let loading = false;
  export let storageError = false;
  export let select: (item: WatchlistItem) => void;
  export let add: () => void;
  export let remove: (identity: string) => void;
  export let reorder: (items: WatchlistItem[]) => void;
  export let switchList: (id: string) => void;
  export let createList: (name: string) => void;
  export let renameList: ((id: string, name: string) => void) | undefined = undefined;
  export let deleteList: ((id: string) => void) | undefined = undefined;
  export let refresh: () => void;
  export let onClose: (() => void) | undefined = undefined;
  export let onCreateAlert: ((item: WatchlistItem, price?: number) => void) | undefined = undefined;

  let menu: 'lists' | 'options' | null = null;
  let newListName = '';
  let editingListId: string | null = null;
  let editingListName = '';
  let filterQuery = '';
  let filterTab: 'all' | 'gainers' | 'losers' = 'all';
  let collapsed: string[] = [];
  let detailCollapsed = false;
  let width = 330;
  let dragging: string | null = null;
  let dropTarget: string | null = null;
  let resize: { pointer: number; x: number; width: number } | null = null;

  type SortCol = 'symbol' | 'last' | 'chg' | 'chgPercent' | null;
  let sortColumn: SortCol = null;
  let sortDirection: 'asc' | 'desc' = 'asc';

  let contextMenu: { x: number; y: number; item: WatchlistItem } | null = null;
  let copiedToast: string | null = null;
  let copiedTimer: ReturnType<typeof setTimeout> | null = null;

  try {
    width = Math.max(290, Math.min(520, Number(platform.storage.getItem('deplyzeview.watchlist.width')) || 330));
    collapsed = JSON.parse(platform.storage.getItem('deplyzeview.watchlist.collapsed') ?? '[]');
    if (!Array.isArray(collapsed)) collapsed = [];
  } catch {
    /* Safe fallback. */
  }

  $: active = items.find(item => item.symbol === symbol && item.provider === provider) ?? items[0];
  $: activeQuote = active ? quotes[active.identity]?.quote : undefined;
  $: listName = collection.lists.find(list => list.id === collection.activeId)?.name ?? 'My Watchlist';

  $: filteredItems = items.filter(item => {
    const q = quotes[item.identity]?.quote;
    if (filterTab === 'gainers' && !(q && q.changePercent !== null && q.changePercent > 0)) return false;
    if (filterTab === 'losers' && !(q && q.changePercent !== null && q.changePercent < 0)) return false;
    if (!filterQuery.trim()) return true;
    const term = filterQuery.trim().toLowerCase();
    const clean = displayTicker(item.symbol).toLowerCase();
    const title = displayAssetTitle(item.symbol).toLowerCase();
    return clean.includes(term) || item.symbol.toLowerCase().includes(term) || item.name.toLowerCase().includes(term) || title.includes(term);
  });

  $: groups = [...new Set(filteredItems.map(watchlistCategory))].map(category => {
    let catItems = filteredItems.filter(item => watchlistCategory(item) === category);
    if (sortColumn) {
      catItems = [...catItems].sort((a, b) => {
        if (sortColumn === 'symbol') {
          return sortDirection === 'asc'
            ? displayTicker(a.symbol).localeCompare(displayTicker(b.symbol))
            : displayTicker(b.symbol).localeCompare(displayTicker(a.symbol));
        }
        const qa = quotes[a.identity]?.quote;
        const qb = quotes[b.identity]?.quote;
        const va = sortColumn === 'last' ? (qa?.price ?? -Infinity)
          : sortColumn === 'chg' ? (qa?.change ?? -Infinity)
          : (qa?.changePercent ?? -Infinity);
        const vb = sortColumn === 'last' ? (qb?.price ?? -Infinity)
          : sortColumn === 'chg' ? (qb?.change ?? -Infinity)
          : (qb?.changePercent ?? -Infinity);
        return sortDirection === 'asc' ? (va > vb ? 1 : va < vb ? -1 : 0) : (va < vb ? 1 : va > vb ? -1 : 0);
      });
    }
    return { category, items: catItems };
  });

  // Circular range gauge geometry (240° sweep from 150° to 390°)
  const GAUGE_R = 40;
  const GAUGE_CX = 52;
  const GAUGE_CY = 54;
  const START_DEG = 145;
  const SWEEP_DEG = 250;

  function polar(deg: number, r = GAUGE_R) {
    const rad = (deg * Math.PI) / 180;
    return { x: GAUGE_CX + r * Math.cos(rad), y: GAUGE_CY + r * Math.sin(rad) };
  }

  function arcPath(a0: number, a1: number, r = GAUGE_R): string {
    const start = polar(a0, r);
    const end = polar(a1, r);
    const delta = Math.abs(a1 - a0);
    const largeArc = delta > 180 ? 1 : 0;
    const sweep = a1 >= a0 ? 1 : 0;
    return `M ${start.x.toFixed(2)} ${start.y.toFixed(2)} A ${r} ${r} 0 ${largeArc} ${sweep} ${end.x.toFixed(2)} ${end.y.toFixed(2)}`;
  }

  const trackArc = arcPath(START_DEG, START_DEG + SWEEP_DEG);

  $: gaugeStats = (() => {
    const q = activeQuote;
    if (!q || q.low == null || q.high == null || q.high <= q.low) {
      const midDeg = START_DEG + SWEEP_DEG * 0.5;
      return {
        rangePct: 50,
        openDot: polar(midDeg),
        nowDot: polar(midDeg),
        progressArc: '',
        up: (q?.change ?? 0) >= 0,
      };
    }
    const span = q.high - q.low;
    const clamp = (v: number) => Math.max(0, Math.min(1, v));
    const nowFrac = clamp((q.price - q.low) / span);
    const openFrac = q.open != null ? clamp((q.open - q.low) / span) : nowFrac;
    const openDeg = START_DEG + openFrac * SWEEP_DEG;
    const nowDeg = START_DEG + nowFrac * SWEEP_DEG;
    const loDeg = Math.min(openDeg, nowDeg);
    const hiDeg = Math.max(openDeg, nowDeg);
    return {
      rangePct: Math.round(nowFrac * 100),
      openDot: polar(openDeg),
      nowDot: polar(nowDeg),
      progressArc: hiDeg - loDeg > 1 ? arcPath(loDeg, hiDeg) : '',
      up: (q.change ?? (q.open != null ? q.price - q.open : 0)) >= 0,
    };
  })();

  function formatCompactVolume(vol: number | null | undefined): string {
    if (vol == null || !Number.isFinite(vol)) return '—';
    if (vol >= 1_000_000) return `${(vol / 1_000_000).toFixed(2)}M`;
    if (vol >= 1_000) return `${(vol / 1_000).toFixed(1)}K`;
    return vol.toFixed(0);
  }

  function persist(key: string, value: unknown) {
    try {
      platform.storage.setItem(`deplyzeview.watchlist.${key}`, JSON.stringify(value));
    } catch {
      storageError = true;
    }
  }

  function toggleCategory(category: string) {
    collapsed = collapsed.includes(category) ? collapsed.filter(val => val !== category) : [...collapsed, category];
    persist('collapsed', collapsed);
  }

  function toggleAllCategories() {
    const all = groups.map(g => g.category);
    collapsed = all.every(c => collapsed.includes(c)) ? [] : all;
    persist('collapsed', collapsed);
  }

  function setWidth(next: number) {
    width = Math.max(290, Math.min(520, window.innerWidth - 350, next));
  }

  function finishResize() {
    resize = null;
    persist('width', width);
  }

  function drop(target: string) {
    if (dragging) {
      sortColumn = null;
      reorder(reorderWatchlist(items, dragging, target));
    }
    dragging = null;
    dropTarget = null;
  }

  function rowKey(event: KeyboardEvent, item: WatchlistItem) {
    const rows = groups.flatMap(group => collapsed.includes(group.category) ? [] : group.items);
    const index = rows.findIndex(row => row.identity === item.identity);
    if (event.key === 'Delete') {
      event.preventDefault();
      remove(item.identity);
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const next = rows[index + (event.key === 'ArrowDown' ? 1 : -1)];
      if (!next) return;
      if (event.altKey) {
        sortColumn = null;
        reorder(reorderWatchlist(items, item.identity, next.identity));
      } else {
        select(next);
        (event.currentTarget as HTMLElement).closest('.wl-items')?.querySelectorAll<HTMLButtonElement>('.wl-select')[rows.indexOf(next)]?.focus();
      }
    }
  }

  function toggleSort(col: 'symbol' | 'last' | 'chg' | 'chgPercent') {
    if (sortColumn === col) {
      if (sortDirection === 'asc') sortDirection = 'desc';
      else {
        sortColumn = null;
        sortDirection = 'asc';
      }
    } else {
      sortColumn = col;
      sortDirection = col === 'symbol' ? 'asc' : 'desc';
    }
  }

  function openContextMenu(event: MouseEvent, item: WatchlistItem) {
    event.preventDefault();
    event.stopPropagation();
    const x = Math.min(event.clientX, window.innerWidth - 190);
    const y = Math.min(event.clientY, window.innerHeight - 170);
    contextMenu = { x, y, item };
  }

  function copySymbol(sym: string) {
    navigator.clipboard?.writeText(displayTicker(sym)).catch(() => {});
    copiedToast = `Copied ${displayTicker(sym)}`;
    if (copiedTimer) clearTimeout(copiedTimer);
    copiedTimer = setTimeout(() => { copiedToast = null; }, 1600);
  }

  function startRename(id: string, currentName: string) {
    editingListId = id;
    editingListName = currentName;
  }

  function saveRename() {
    if (editingListId && editingListName.trim() && renameList) {
      renameList(editingListId, editingListName.trim());
    }
    editingListId = null;
    editingListName = '';
  }

  function clearCurrentWatchlist() {
    if (items.length && confirm(`Remove all ${items.length} symbols from "${listName}"?`)) {
      reorder([]);
      menu = null;
    }
  }

  function focusOnMount(node: HTMLInputElement) {
    node.focus();
  }

  function percent(value: number | null | undefined): string {
    if (value == null || !Number.isFinite(value)) return '—';
    return `${value > 0 ? '+' : value < 0 ? '-' : ''}${Math.abs(value).toFixed(2)}%`;
  }

  function tone(value: number | null | undefined): string {
    return value == null || value === 0 ? '' : value > 0 ? 'up' : 'down';
  }
</script>

<svelte:window
  onclick={() => {
    contextMenu = null;
  }}
  onkeydown={(e) => {
    if (e.key === 'Escape') {
      contextMenu = null;
      menu = null;
    }
  }}
/>

<section class="wl-panel" style={`width:${width}px`} aria-label="Watchlist">
  <!-- Drag Resizer -->
  <div
    class="wl-resizer"
    role="slider"
    aria-label="Resize watchlist panel"
    aria-orientation="vertical"
    aria-valuemin="290"
    aria-valuemax="520"
    aria-valuenow={Math.round(width)}
    tabindex="0"
    onpointerdown={(event) => {
      if (event.button !== 0) return;
      event.preventDefault();
      resize = { pointer: event.pointerId, x: event.clientX, width };
      (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    }}
    onpointermove={(event) => {
      if (resize?.pointer === event.pointerId) setWidth(resize.width + resize.x - event.clientX);
    }}
    onpointerup={finishResize}
    onpointercancel={finishResize}
    onlostpointercapture={finishResize}
    ondblclick={() => { width = 330; persist('width', width); }}
    onkeydown={(event) => {
      if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) {
        event.preventDefault();
        setWidth(event.key === 'Home' ? 290 : event.key === 'End' ? 520 : width + (event.key === 'ArrowLeft' ? 16 : -16));
        persist('width', width);
      }
    }}
  ></div>

  <!-- Watchlist Header -->
  <header class="wl-header">
    <button
      class="wl-title"
      aria-label="Switch watchlist"
      aria-expanded={menu === 'lists'}
      title="Watchlists"
      onclick={() => (menu = menu === 'lists' ? null : 'lists')}
    >
      <span class="wl-title-text">{listName}</span>
      <ChevronDown size={13} class={`wl-chevron ${menu === 'lists' ? 'open' : ''}`} />
    </button>

    <div class="wl-header-actions">
      <button class="wl-control" aria-label="Add symbol" title="Add symbol" onclick={add}>
        <Plus size={15} />
      </button>
      <button
        class="wl-control"
        aria-label="Watchlist options"
        aria-expanded={menu === 'options'}
        title="More options"
        onclick={() => (menu = menu === 'options' ? null : 'options')}
      >
        <MoreHorizontal size={15} />
      </button>
      {#if onClose}
        <button class="wl-control" aria-label="Close watchlist" title="Close" onclick={onClose}>
          <X size={15} />
        </button>
      {/if}
    </div>
  </header>

  <!-- Segmented Filter Pills (All / Gainers / Losers) -->
  <div class="wl-seg-bar">
    <div class="wl-seg-group" role="tablist" aria-label="Filter watchlist by performance">
      <button type="button" role="tab" aria-selected={filterTab === 'all'} class:active={filterTab === 'all'} onclick={() => (filterTab = 'all')}>All</button>
      <button type="button" role="tab" aria-selected={filterTab === 'gainers'} class:active={filterTab === 'gainers'} onclick={() => (filterTab = 'gainers')}>Gainers</button>
      <button type="button" role="tab" aria-selected={filterTab === 'losers'} class:active={filterTab === 'losers'} onclick={() => (filterTab = 'losers')}>Losers</button>
    </div>
    <button class="wl-refresh-pill" type="button" title="Refresh quotes" onclick={refresh}>
      <RefreshCw size={12} class={loading ? 'spinning' : ''} />
    </button>
  </div>

  <!-- Inline Search + Column Headers -->
  <div class="wl-search-header">
    <div class="wl-search-wrap">
      <Search size={13} class="wl-search-ico" />
      <input
        type="text"
        placeholder="Search symbol or name"
        bind:value={filterQuery}
        aria-label="Search symbol or name"
      />
      {#if filterQuery}
        <button class="wl-filter-clear" aria-label="Clear filter" onclick={() => (filterQuery = '')}>
          <X size={11} />
        </button>
      {/if}
    </div>
    <button class="wl-col-hd" onclick={() => toggleSort('last')} title="Sort by last price">
      Last{#if sortColumn === 'last'} <span>{sortDirection === 'asc' ? '▲' : '▼'}</span>{/if}
    </button>
    <button class="wl-col-hd" onclick={() => toggleSort('chgPercent')} title="Sort by day change %">
      Day %{#if sortColumn === 'chgPercent'} <span>{sortDirection === 'asc' ? '▲' : '▼'}</span>{/if}
    </button>
  </div>

  <!-- Watchlists Switcher Popover -->
  {#if menu === 'lists'}
    <button class="wl-dismiss" tabindex="-1" aria-label="Close watchlist menu" onclick={() => (menu = null)}></button>
    <div class="wl-popover wl-menu-lists" role="menu">
      <div class="wl-menu-header">WATCHLISTS</div>
      <div class="wl-menu-list">
        {#each collection.lists as list (list.id)}
          <div class="wl-menu-list-row" class:current={list.id === collection.activeId}>
            {#if editingListId === list.id}
              <form class="wl-rename-form" onsubmit={(e) => { e.preventDefault(); saveRename(); }}>
                <input bind:value={editingListName} maxlength="40" use:focusOnMount onblur={saveRename} />
                <button type="submit" aria-label="Save name"><Check size={13} /></button>
              </form>
            {:else}
              <button class="wl-menu-item" role="menuitem" onclick={() => { switchList(list.id); menu = null; }}>
                <span class="wl-check">{#if list.id === collection.activeId}<Check size={13} />{/if}</span>
                <span class="wl-item-name">{list.name}</span>
                <span class="wl-item-count">{list.items.length}</span>
              </button>
              {#if renameList && list.id === collection.activeId}
                <button class="wl-sub-action" title="Rename watchlist" aria-label={`Rename ${list.name}`} onclick={() => startRename(list.id, list.name)}>
                  <Edit2 size={12} />
                </button>
              {/if}
              {#if deleteList && collection.lists.length > 1 && list.id !== 'default'}
                <button class="wl-sub-action delete" title="Delete watchlist" aria-label={`Delete ${list.name}`} onclick={() => { if (confirm(`Delete watchlist "${list.name}"?`)) deleteList?.(list.id); }}>
                  <Trash2 size={12} />
                </button>
              {/if}
            {/if}
          </div>
        {/each}
      </div>
      <div class="wl-menu-divider"></div>
      <form class="wl-new-list-form" onsubmit={(event) => { event.preventDefault(); if (newListName.trim()) { createList(newListName.trim()); newListName = ''; menu = null; } }}>
        <input aria-label="New watchlist name" placeholder="+ New watchlist name" maxlength="40" bind:value={newListName} />
        <button aria-label="Create watchlist" disabled={!newListName.trim()} class="wl-create-btn"><Plus size={14} /></button>
      </form>
      {#if items.length > 0}
        <div class="wl-menu-divider"></div>
        <button class="wl-menu-action danger" onclick={clearCurrentWatchlist}><Trash2 size={13} /><span>Clear all symbols</span></button>
      {/if}
    </div>
  {/if}

  <!-- Watchlist Options Popover -->
  {#if menu === 'options'}
    <button class="wl-dismiss" tabindex="-1" aria-label="Close watchlist menu" onclick={() => (menu = null)}></button>
    <div class="wl-popover wl-menu-options" role="menu">
      <button class="wl-menu-action" onclick={() => { refresh(); menu = null; }}>
        <RefreshCw size={13} class={loading ? 'spinning' : ''} /><span>Refresh quotes</span>
      </button>
      <button class="wl-menu-action" onclick={() => { toggleAllCategories(); menu = null; }}>
        <ListTree size={13} /><span>Toggle all sections</span>
      </button>
      <div class="wl-menu-divider"></div>
      <div class="wl-menu-header">SORTING</div>
      <button class="wl-menu-action" onclick={() => { toggleSort('symbol'); menu = null; }}>
        <span>Symbol (A–Z)</span>{#if sortColumn === 'symbol'}<Check size={13} class="wl-opt-check" />{/if}
      </button>
      <button class="wl-menu-action" onclick={() => { sortColumn = 'chgPercent'; sortDirection = 'desc'; menu = null; }}>
        <span>Day % (High to Low)</span>{#if sortColumn === 'chgPercent' && sortDirection === 'desc'}<Check size={13} class="wl-opt-check" />{/if}
      </button>
      <button class="wl-menu-action" onclick={() => { sortColumn = 'chgPercent'; sortDirection = 'asc'; menu = null; }}>
        <span>Day % (Low to High)</span>{#if sortColumn === 'chgPercent' && sortDirection === 'asc'}<Check size={13} class="wl-opt-check" />{/if}
      </button>
      {#if sortColumn}
        <button class="wl-menu-action" onclick={() => { sortColumn = null; menu = null; }}>
          <span class="muted-text">Reset to custom order</span>
        </button>
      {/if}
    </div>
  {/if}

  <!-- Symbol Items List -->
  <div class="wl-items">
    {#each groups as group (group.category)}
      <button
        class="wl-section"
        aria-expanded={!collapsed.includes(group.category)}
        onclick={() => toggleCategory(group.category)}
      >
        <ChevronDown size={11} class={`wl-section-chevron ${collapsed.includes(group.category) ? 'folded' : ''}`} />
        <span class="wl-section-title">{group.category}</span>
        <span class="wl-section-count">{group.items.length}</span>
      </button>

      {#if !collapsed.includes(group.category)}
        {#each group.items as item (item.identity)}
          {@const snapshot = quotes[item.identity]}
          {@const quote = snapshot?.quote}
          {@const priceParts = formatWatchlistPriceParts(quote?.price, item)}
          {@const iconUri = assetIconDataUri(item.symbol)}
          <div
            class="wl-row"
            class:active={item.identity === active?.identity}
            class:dragging={dragging === item.identity}
            class:drop-target={dropTarget === item.identity}
          >
            <button
              class="wl-select"
              draggable="true"
              aria-pressed={item.identity === active?.identity}
              aria-label={`Select ${displayTicker(item.symbol)}`}
              title={`${displayAssetTitle(item.symbol)} · ${item.provider.toUpperCase()}`}
              onclick={() => select(item)}
              oncontextmenu={(event) => openContextMenu(event, item)}
              onkeydown={(event) => rowKey(event, item)}
              ondragstart={(event) => {
                dragging = item.identity;
                if (event.dataTransfer) {
                  event.dataTransfer.effectAllowed = 'move';
                  event.dataTransfer.setData('text/plain', item.identity);
                }
              }}
              ondragover={(event) => {
                if (dragging && group.items.some(r => r.identity === dragging)) {
                  event.preventDefault();
                  dropTarget = item.identity;
                }
              }}
              ondrop={(event) => { event.preventDefault(); drop(item.identity); }}
              ondragend={() => { dragging = null; dropTarget = null; }}
            >
              <span class="wl-asset-cell">
                {#if iconUri}
                  <img class="wl-asset-img" src={iconUri} alt="" width="24" height="24" />
                {:else}
                  <span class="wl-asset-fallback">{displayTicker(item.symbol).slice(0, 2)}</span>
                {/if}
                <span class="wl-asset-meta">
                  <strong class="wl-ticker">{displayTicker(item.symbol)}</strong>
                  <small class="wl-subtitle">{displayAssetTitle(item.symbol)}</small>
                </span>
              </span>

              <span class="wl-price-stack">
                <span class="wl-price" class:stale={!!snapshot?.error}>
                  {#if priceParts.pip}
                    <span class="wl-price-main">{priceParts.main}</span><sup class="wl-price-pip">{priceParts.pip}</sup>
                  {:else}
                    <span>{priceParts.main}</span>
                  {/if}
                </span>
                <span class="wl-delta {tone(quote?.change)}">
                  {formatWatchlistNumber(quote?.change, item, true)}
                </span>
              </span>

              <span class="wl-chgp {tone(quote?.changePercent)}">
                {percent(quote?.changePercent)}
              </span>
            </button>

            <button
              class="wl-remove"
              aria-label={`Remove ${displayTicker(item.symbol)}`}
              title="Remove symbol"
              onclick={(e) => { e.stopPropagation(); remove(item.identity); }}
            >
              <X size={12} />
            </button>
          </div>
        {/each}
      {/if}
    {/each}

    {#if !items.length}
      <div class="wl-empty">
        <Bookmark size={24} class="wl-empty-icon" />
        <strong>Your watchlist is empty</strong>
        <span>Add symbols to track real-time prices.</span>
        <button class="wl-empty-add-btn" onclick={add}><Plus size={14} /> Add symbol</button>
      </div>
    {:else if !groups.some(g => g.items.length > 0)}
      <div class="wl-empty">
        <Search size={20} class="wl-empty-icon" />
        <strong>{filterQuery ? `No symbols match "${filterQuery}"` : `No ${filterTab} right now`}</strong>
        <span>{filterQuery ? 'Try another ticker or asset name.' : 'Switch back to All to see every pair.'}</span>
      </div>
    {/if}
  </div>

  <!-- Compact Status Strip -->
  <div class="wl-status-strip">
    <span>{loading ? 'Updating quotes…' : 'Live · Auto-refresh'}</span>
    <span>{items.length} symbols</span>
  </div>

  <!-- Bottom Active-Asset Detail Card with Circular Today Range Gauge -->
  {#if active}
    <div class="wl-detail-card" class:detail-collapsed={detailCollapsed}>
      <button
        type="button"
        class="wl-detail-handle"
        aria-label={detailCollapsed ? 'Expand asset details' : 'Collapse asset details'}
        onclick={() => (detailCollapsed = !detailCollapsed)}
      >
        <span></span>
      </button>

      <div class="wl-detail-head">
        {#if assetIconDataUri(active.symbol)}
          <img class="wl-detail-icon" src={assetIconDataUri(active.symbol)} alt="" width="30" height="30" />
        {/if}
        <div class="wl-detail-titles">
          <strong>{displayAssetTitle(active.symbol)}</strong>
          <small>{displayTicker(active.symbol)} · {watchlistCategory(active)}</small>
        </div>
        {#if onCreateAlert}
          <button
            type="button"
            class="wl-detail-action"
            title="Set price alert"
            aria-label={`Set price alert on ${displayTicker(active.symbol)}`}
            onclick={() => active && onCreateAlert?.(active, activeQuote?.price)}
          >
            <Bell size={13} />
          </button>
        {/if}
        <button
          type="button"
          class="wl-detail-action"
          aria-label={detailCollapsed ? 'Expand details' : 'Collapse details'}
          onclick={() => (detailCollapsed = !detailCollapsed)}
        >
          {#if detailCollapsed}<Plus size={13} />{:else}<Minus size={13} />{/if}
        </button>
      </div>

      {#if !detailCollapsed}
        <div class="wl-detail-body">
          <div class="wl-gauge-wrap" aria-label="Today price range gauge">
            <svg viewBox="0 0 104 104" width="104" height="104">
              <path d={trackArc} fill="none" stroke="#242731" stroke-width="6.5" stroke-linecap="round" />
              {#if gaugeStats.progressArc}
                <path
                  d={gaugeStats.progressArc}
                  fill="none"
                  stroke={gaugeStats.up ? '#089981' : '#f23645'}
                  stroke-width="6.5"
                  stroke-linecap="round"
                />
              {/if}
              <circle cx={gaugeStats.openDot.x} cy={gaugeStats.openDot.y} r="4.2" fill="#f0f1f4" stroke="#101114" stroke-width="1.5" />
              <circle cx={gaugeStats.nowDot.x} cy={gaugeStats.nowDot.y} r="3.4" fill={gaugeStats.up ? '#089981' : '#f23645'} stroke="#101114" stroke-width="1.2" />
            </svg>
            <div class="wl-gauge-center">
              <span class="wl-gauge-kicker">TODAY</span>
              <strong class="wl-gauge-pct {tone(activeQuote?.changePercent)}">{percent(activeQuote?.changePercent)}</strong>
              <small class="wl-gauge-range">{gaugeStats.rangePct}% of range</small>
            </div>
          </div>

          <div class="wl-detail-metrics">
            <div class="wl-detail-price">{formatWatchlistNumber(activeQuote?.price, active, false)}</div>
            <div class="wl-detail-delta {tone(activeQuote?.change)}">
              {formatWatchlistNumber(activeQuote?.change, active, true)} today
            </div>
            <div class="wl-stat-grid">
              <span>Open</span><strong>{formatWatchlistNumber(activeQuote?.open, active, false)}</strong>
              <span>High</span><strong>{formatWatchlistNumber(activeQuote?.high, active, false)}</strong>
              <span>Low</span><strong>{formatWatchlistNumber(activeQuote?.low, active, false)}</strong>
              <span>Volume</span><strong>{formatCompactVolume(activeQuote?.volume)}</strong>
            </div>
          </div>
        </div>
        <div class="wl-detail-legend">
          <span class="wl-legend-bar" class:up={gaugeStats.up} class:down={!gaugeStats.up}></span>
          <span>Open to now, on today's range</span>
        </div>
      {/if}
    </div>
  {/if}

  <!-- Right-Click Context Menu -->
  {#if contextMenu}
    <div
      class="wl-context-menu"
      style:left={`${contextMenu.x}px`}
      style:top={`${contextMenu.y}px`}
      role="menu"
      tabindex="-1"
      onkeydown={(e) => { if (e.key === 'Escape') contextMenu = null; }}
      onclick={(e) => e.stopPropagation()}
    >
      <div class="wl-ctx-header">{displayTicker(contextMenu.item.symbol)} · {contextMenu.item.provider.toUpperCase()}</div>
      <button class="wl-ctx-item" role="menuitem" onclick={() => { if (contextMenu) select(contextMenu.item); contextMenu = null; }}>
        <ExternalLink size={13} /><span>Open in chart</span>
      </button>
      {#if onCreateAlert}
        <button class="wl-ctx-item" role="menuitem" onclick={() => { if (contextMenu) onCreateAlert?.(contextMenu.item, quotes[contextMenu.item.identity]?.quote?.price); contextMenu = null; }}>
          <Bell size={13} /><span>Create price alert</span>
        </button>
      {/if}
      <button class="wl-ctx-item" role="menuitem" onclick={() => { if (contextMenu) copySymbol(contextMenu.item.symbol); contextMenu = null; }}>
        <Copy size={13} /><span>Copy symbol</span>
      </button>
      <div class="wl-menu-divider"></div>
      <button class="wl-ctx-item danger" role="menuitem" onclick={() => { if (contextMenu) remove(contextMenu.item.identity); contextMenu = null; }}>
        <Trash2 size={13} /><span>Remove from watchlist</span>
      </button>
    </div>
  {/if}

  {#if copiedToast}<div class="wl-toast" role="status">{copiedToast}</div>{/if}
  {#if storageError}<div class="wl-error" role="status">Unable to save watchlist changes.</div>{/if}
</section>

<style>
  .wl-panel {
    position: relative;
    min-width: 290px;
    max-width: calc(100vw - 350px);
    height: 100%;
    display: flex;
    flex-direction: column;
    background: #101114;
    color: #d1d4dc;
    border-left: 1px solid #22252d;
    --wl-positive: #089981;
    --wl-negative: #f23645;
    user-select: none;
    font-family: inherit;
  }
  button { border-radius: 5px; cursor: pointer; font: inherit; }
  button:focus-visible, input:focus-visible { outline: 1px solid #BE5334; outline-offset: -1px; }

  .wl-resizer { position: absolute; z-index: 10; left: -3px; top: 0; bottom: 0; width: 6px; cursor: col-resize; touch-action: none; }
  .wl-resizer:hover { background: rgba(190, 83, 52, 0.5); }

  .wl-header {
    height: 44px; flex: none; display: flex; align-items: center; justify-content: space-between;
    padding: 0 10px 0 12px; border-bottom: 1px solid #1e2128;
  }
  .wl-title {
    display: inline-flex; align-items: center; gap: 5px; height: 28px; padding: 0 6px;
    font-size: 13px; font-weight: 600; color: #f0f1f4;
  }
  .wl-title:hover { background: #191c23; }
  .wl-title-text { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 170px; }
  .wl-header :global(.wl-chevron) { color: #8a8f98; transition: transform 0.14s ease; }
  .wl-header :global(.wl-chevron.open) { transform: rotate(180deg); }
  .wl-header-actions { display: flex; align-items: center; gap: 2px; }
  .wl-control {
    width: 28px; height: 28px; display: grid; place-items: center; color: #8a8f98; border-radius: 6px;
  }
  .wl-control:hover { background: #1b1e26; color: #ffffff; }

  /* Segmented Filter Bar */
  .wl-seg-bar {
    flex: none; display: flex; align-items: center; gap: 6px; padding: 8px 10px 6px;
  }
  .wl-seg-group {
    flex: 1; display: grid; grid-template-columns: repeat(3, 1fr); gap: 2px; padding: 2px;
    background: #14161b; border: 1px solid #22252d; border-radius: 7px;
  }
  .wl-seg-group button {
    height: 26px; font-size: 11px; font-weight: 500; color: #8a8f98; border-radius: 5px;
    transition: background-color 0.12s, color 0.12s;
  }
  .wl-seg-group button:hover { color: #e2e4ea; }
  .wl-seg-group button.active { background: #1f232d; color: #ffffff; font-weight: 600; }
  .wl-refresh-pill {
    width: 30px; height: 30px; flex: none; display: grid; place-items: center;
    background: #14161b; border: 1px solid #22252d; border-radius: 7px; color: #8a8f98;
  }
  .wl-refresh-pill:hover { color: #ffffff; border-color: #343844; }

  /* Inline Search + Column Header */
  .wl-search-header {
    flex: none; display: grid; grid-template-columns: minmax(0, 1fr) 74px 54px; align-items: center; gap: 6px;
    padding: 4px 10px 7px; border-bottom: 1px solid #1e2128;
  }
  .wl-search-wrap {
    display: flex; align-items: center; gap: 6px; min-width: 0; height: 26px;
  }
  .wl-search-wrap :global(.wl-search-ico) { color: #6e7380; flex: none; }
  .wl-search-wrap input {
    flex: 1; min-width: 0; border: 0; outline: 0; background: transparent;
    color: #e2e4ea; font-size: 11px;
  }
  .wl-search-wrap input::placeholder { color: #6e7380; }
  .wl-filter-clear { width: 18px; height: 18px; display: grid; place-items: center; color: #8a8f98; }
  .wl-col-hd {
    text-align: right; font-size: 10px; font-weight: 500; color: #787d8a; padding: 2px 0;
  }
  .wl-col-hd:hover { color: #d1d4dc; }

  /* List */
  .wl-items {
    flex: 1; min-height: 0; overflow-y: auto; scrollbar-width: thin; scrollbar-color: #2c303a transparent;
  }
  .wl-section {
    width: 100%; height: 28px; display: flex; align-items: center; gap: 6px; padding: 0 12px;
    background: #13151a; border-bottom: 1px solid #1c1f26; color: #9a9ea9; font-size: 11px; font-weight: 550;
  }
  .wl-section:hover { color: #e2e4ea; }
  .wl-section :global(.wl-section-chevron) { color: #787d8a; transition: transform 0.14s ease; }
  .wl-section :global(.wl-section-chevron.folded) { transform: rotate(-90deg); }
  .wl-section-count {
    font-size: 10px; padding: 1px 6px; border-radius: 4px; background: #1e212a; color: #8a8f98;
  }

  .wl-row { position: relative; border-bottom: 1px solid #181a20; }
  .wl-row:hover { background: #161920; }
  .wl-row.active { background: #181d2b; }
  .wl-row.dragging { opacity: 0.45; }
  .wl-row.drop-target { box-shadow: inset 0 2px 0 #BE5334; }

  .wl-select {
    width: 100%; min-height: 50px; display: grid; grid-template-columns: minmax(0, 1fr) 74px 54px;
    align-items: center; gap: 6px; padding: 7px 10px 7px 12px; text-align: left; border-radius: 0;
  }
  .wl-asset-cell { display: flex; align-items: center; gap: 9px; min-width: 0; }
  .wl-asset-img { width: 24px; height: 24px; flex: none; border-radius: 50%; object-fit: cover; }
  .wl-asset-fallback {
    width: 24px; height: 24px; flex: none; border-radius: 50%; display: grid; place-items: center;
    background: #1e222c; color: #d1d4dc; font-size: 9px; font-weight: 600;
  }
  .wl-asset-meta { display: flex; flex-direction: column; min-width: 0; gap: 1px; }
  .wl-ticker { font-size: 12px; font-weight: 600; color: #f0f1f4; line-height: 1.2; }
  .wl-subtitle {
    font-size: 10px; color: #7a7f8c; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
  }

  .wl-price-stack { display: flex; flex-direction: column; align-items: flex-end; gap: 1px; font-variant-numeric: tabular-nums; }
  .wl-price { font-size: 11.5px; font-weight: 550; color: #eceef2; font-family: "Roboto Mono", monospace; }
  .wl-price.stale { color: #787d8a; }
  .wl-price-pip { font-size: 8.5px; opacity: 0.78; margin-left: 0.5px; }
  .wl-delta { font-size: 10px; font-family: "Roboto Mono", monospace; color: #8a8f98; }
  .wl-chgp {
    text-align: right; font-size: 11px; font-weight: 550; font-family: "Roboto Mono", monospace;
    font-variant-numeric: tabular-nums; color: #8a8f98;
  }
  .up { color: var(--wl-positive) !important; }
  .down { color: var(--wl-negative) !important; }

  .wl-remove {
    position: absolute; right: 4px; top: 4px; width: 18px; height: 18px; display: grid; place-items: center;
    border-radius: 4px; background: #1e212b; color: #8a8f98; opacity: 0; transition: opacity 0.1s;
  }
  .wl-row:hover .wl-remove, .wl-remove:focus-visible { opacity: 1; }
  .wl-remove:hover { color: #ffffff; background: #2c303e; }

  /* Compact Status Strip */
  .wl-status-strip {
    flex: none; height: 24px; display: flex; align-items: center; justify-content: space-between;
    padding: 0 12px; border-top: 1px solid #1e2128; background: #0e1014;
    font-size: 9.5px; color: #737885;
  }

  /* Bottom Detail Card */
  .wl-detail-card {
    flex: none; display: flex; flex-direction: column; background: #111318;
    border-top: 1px solid #22252d;
  }
  .wl-detail-handle {
    width: 100%; height: 14px; display: grid; place-items: center; border-radius: 0;
  }
  .wl-detail-handle span { width: 32px; height: 3px; border-radius: 99px; background: #2d313d; }
  .wl-detail-handle:hover span { background: #4b5060; }

  .wl-detail-head {
    display: flex; align-items: center; gap: 9px; padding: 2px 12px 10px;
  }
  .wl-detail-icon { width: 30px; height: 30px; flex: none; border-radius: 50%; }
  .wl-detail-titles { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 1px; }
  .wl-detail-titles strong {
    font-size: 13px; font-weight: 600; color: #f0f1f4; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
  }
  .wl-detail-titles small { font-size: 10px; color: #7e8390; }
  .wl-detail-action {
    width: 26px; height: 26px; flex: none; display: grid; place-items: center; color: #8a8f98; border-radius: 6px;
  }
  .wl-detail-action:hover { background: #1c202a; color: #ffffff; }

  .wl-detail-body {
    display: flex; align-items: center; gap: 12px; padding: 2px 12px 10px;
  }
  .wl-gauge-wrap { position: relative; width: 104px; height: 104px; flex: none; }
  .wl-gauge-center {
    position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center;
    padding-top: 6px; text-align: center;
  }
  .wl-gauge-kicker { font-size: 8px; letter-spacing: 0.6px; color: #787d8a; }
  .wl-gauge-pct { font-size: 13px; font-weight: 700; font-family: "Roboto Mono", monospace; line-height: 1.25; }
  .wl-gauge-range { font-size: 8.5px; color: #787d8a; }

  .wl-detail-metrics { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 3px; }
  .wl-detail-price {
    font-size: 20px; font-weight: 700; color: #f4f5f8; font-family: "Roboto Mono", monospace;
    font-variant-numeric: tabular-nums; line-height: 1.15;
  }
  .wl-detail-delta { font-size: 11px; font-weight: 500; font-family: "Roboto Mono", monospace; margin-bottom: 5px; }
  .wl-stat-grid {
    display: grid; grid-template-columns: auto 1fr; gap: 3px 10px; align-items: center; font-size: 10.5px;
  }
  .wl-stat-grid span { color: #787d8a; }
  .wl-stat-grid strong {
    text-align: right; font-weight: 550; color: #d8dae0; font-family: "Roboto Mono", monospace;
    font-variant-numeric: tabular-nums;
  }
  .wl-detail-legend {
    display: flex; align-items: center; gap: 7px; padding: 0 12px 10px; font-size: 10px; color: #7a7f8c;
  }
  .wl-legend-bar { width: 12px; height: 3px; border-radius: 99px; background: #089981; }
  .wl-legend-bar.down { background: #f23645; }

  /* Popovers, Context Menu & Empty States */
  .wl-dismiss { position: fixed; inset: 0; z-index: 30; background: transparent; cursor: default; }
  .wl-popover {
    position: absolute; z-index: 40; top: 42px; right: 10px; min-width: 210px; padding: 6px;
    background: #15171e; border: 1px solid #2b2f3a; border-radius: 8px; box-shadow: 0 14px 36px rgba(0, 0, 0, 0.55);
  }
  .wl-menu-lists { left: 10px; right: auto; }
  .wl-menu-header { padding: 4px 8px 6px; font-size: 9px; font-weight: 600; letter-spacing: 0.6px; color: #787d8a; }
  .wl-menu-list-row { display: flex; align-items: center; gap: 2px; }
  .wl-menu-item, .wl-menu-action {
    width: 100%; display: flex; align-items: center; gap: 8px; height: 30px; padding: 0 8px;
    font-size: 11px; color: #d1d4dc; border-radius: 5px; text-align: left;
  }
  .wl-menu-item:hover, .wl-menu-action:hover { background: #20242f; color: #ffffff; }
  .wl-menu-action.danger { color: #f26c75; }
  .wl-check { width: 14px; display: grid; place-items: center; color: #BE5334; }
  .wl-item-name { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .wl-item-count { font-size: 10px; color: #787d8a; }
  .wl-sub-action { width: 24px; height: 24px; display: grid; place-items: center; color: #8a8f98; }
  .wl-sub-action:hover { background: #242834; color: #ffffff; }
  .wl-sub-action.delete:hover { color: #f23645; }
  .wl-menu-divider { height: 1px; margin: 5px 0; background: #242731; }
  .wl-new-list-form { display: flex; gap: 4px; padding: 2px; }
  .wl-new-list-form input, .wl-rename-form input {
    flex: 1; min-width: 0; height: 28px; padding: 0 8px; background: #0e1014;
    border: 1px solid #2b2f3a; border-radius: 5px; color: #f0f1f4; font-size: 11px;
  }
  .wl-rename-form { display: flex; gap: 4px; flex: 1; }
  .wl-create-btn { width: 28px; height: 28px; display: grid; place-items: center; background: #BE5334; color: #ffffff; border-radius: 5px; }
  .wl-create-btn:disabled { opacity: 0.4; cursor: default; }
  .wl-opt-check { margin-left: auto; color: #BE5334; }
  .muted-text { color: #8a8f98; }

  .wl-context-menu {
    position: fixed; z-index: 80; min-width: 178px; padding: 5px;
    background: #15171e; border: 1px solid #2c303c; border-radius: 8px; box-shadow: 0 14px 36px rgba(0, 0, 0, 0.6);
  }
  .wl-ctx-header { padding: 4px 8px 6px; font-size: 9.5px; font-weight: 600; color: #787d8a; border-bottom: 1px solid #22252d; margin-bottom: 4px; }
  .wl-ctx-item {
    width: 100%; height: 30px; display: flex; align-items: center; gap: 8px; padding: 0 8px;
    font-size: 11px; color: #d1d4dc; border-radius: 5px; text-align: left;
  }
  .wl-ctx-item:hover { background: #20242f; color: #ffffff; }
  .wl-ctx-item.danger { color: #f26c75; }

  .wl-empty {
    display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 7px;
    padding: 36px 18px; text-align: center; color: #7e8390;
  }
  .wl-empty strong { font-size: 12px; color: #d1d4dc; }
  .wl-empty span { font-size: 10.5px; }
  .wl-empty-add-btn {
    margin-top: 6px; height: 30px; display: inline-flex; align-items: center; gap: 5px; padding: 0 12px;
    background: #BE5334; color: #ffffff; font-size: 11px; font-weight: 550; border-radius: 6px;
  }
  .wl-toast, .wl-error {
    position: absolute; left: 12px; right: 12px; bottom: 12px; z-index: 50; padding: 7px 10px;
    border-radius: 6px; font-size: 11px; text-align: center;
  }
  .wl-toast { background: #1d222e; border: 1px solid #353b4a; color: #f0f1f4; }
  .wl-error { background: #261617; border: 1px solid #6b3127; color: #e69d8b; }

  .spinning { animation: wl-spin 1s linear infinite; }
  @keyframes wl-spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }

  @media (max-width: 1024px) {
    .wl-panel { min-width: 260px; max-width: min(340px, 45vw); }
  }
  @media (max-width: 767px) {
    .wl-panel {
      position: fixed !important;
      top: 46px; left: 0; right: 0;
      bottom: calc(46px + env(safe-area-inset-bottom, 0px));
      width: 100% !important; max-width: 100% !important; min-width: 0 !important;
      height: auto !important; z-index: 65; border-left: 0;
    }
    .wl-resizer { display: none; }
  }
</style>
