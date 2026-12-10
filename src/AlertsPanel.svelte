<script lang="ts">
  import { Bell, Plus, Search, X, Pause, Play, Trash2, Edit2 } from 'lucide-svelte';
  import {
    conditionLabel,
    formatAlertPrice,
    type AlertLogEntry,
    type PriceAlert,
  } from './lib/alerts/store';

  let {
    alerts = [],
    logs = [],
    onNewAlert,
    onEditAlert,
    onTogglePause,
    onDeleteAlert,
    onSelectAlertMarket,
    onClearLogs,
    onClose,
  }: {
    alerts: PriceAlert[];
    logs: AlertLogEntry[];
    onNewAlert: () => void;
    onEditAlert: (alert: PriceAlert) => void;
    onTogglePause: (id: string) => void;
    onDeleteAlert: (id: string) => void;
    onSelectAlertMarket?: (provider: string, symbol: string) => void;
    onClearLogs?: () => void;
    onClose: () => void;
  } = $props();

  let tab = $state<'active' | 'triggered' | 'paused' | 'log'>('active');
  let query = $state('');

  const activeAlerts = $derived(alerts.filter((a) => a.status === 'active'));
  const triggeredAlerts = $derived(alerts.filter((a) => a.status === 'triggered'));
  const pausedAlerts = $derived(alerts.filter((a) => a.status === 'paused'));

  const visibleAlerts = $derived.by(() => {
    const base =
      tab === 'active'
        ? activeAlerts
        : tab === 'triggered'
          ? triggeredAlerts
          : tab === 'paused'
            ? pausedAlerts
            : [];
    const q = query.trim().toLowerCase();
    if (!q) return base;
    return base.filter(
      (a) =>
        a.displaySymbol.toLowerCase().includes(q) ||
        a.symbol.toLowerCase().includes(q) ||
        conditionLabel(a.condition).toLowerCase().includes(q) ||
        (a.note ?? '').toLowerCase().includes(q),
    );
  });

  const visibleLogs = $derived.by(() => {
    const q = query.trim().toLowerCase();
    if (!q) return logs;
    return logs.filter(
      (l) =>
        l.displaySymbol.toLowerCase().includes(q) ||
        l.message.toLowerCase().includes(q),
    );
  });

  function formatTime(iso?: string | null): string {
    if (!iso) return '';
    try {
      return new Date(iso).toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false,
      });
    } catch {
      return '';
    }
  }
</script>

<aside class="al-panel" aria-label="Price Alerts">
  <header class="al-head">
    <div class="al-head-title">
      <Bell size={14} />
      <strong>Alerts</strong>
    </div>
    <button type="button" class="al-icon-btn" aria-label="Close alerts panel" onclick={onClose}>
      <X size={15} />
    </button>
  </header>

  <div class="al-summary">
    <span class="al-summary-text">
      {activeAlerts.length} Price {activeAlerts.length === 1 ? 'Alert' : 'Alerts'} active
    </span>
    <button type="button" class="al-new-btn" onclick={onNewAlert}>
      <Plus size={13} />
      <span>New alert</span>
    </button>
  </div>

  <div class="al-tabs" role="tablist" aria-label="Alert status filter">
    <button type="button" role="tab" aria-selected={tab === 'active'} class:active={tab === 'active'} onclick={() => (tab = 'active')}>
      Active <span>{activeAlerts.length}</span>
    </button>
    <button type="button" role="tab" aria-selected={tab === 'triggered'} class:active={tab === 'triggered'} onclick={() => (tab = 'triggered')}>
      Triggered <span>{triggeredAlerts.length}</span>
    </button>
    <button type="button" role="tab" aria-selected={tab === 'paused'} class:active={tab === 'paused'} onclick={() => (tab = 'paused')}>
      Paused <span>{pausedAlerts.length}</span>
    </button>
    <button type="button" role="tab" aria-selected={tab === 'log'} class:active={tab === 'log'} onclick={() => (tab = 'log')}>
      Log
    </button>
  </div>

  <div class="al-search">
    <Search size={13} />
    <input
      type="text"
      bind:value={query}
      placeholder="Search alerts"
      aria-label="Search alerts"
      autocomplete="off"
    />
    {#if query}
      <button type="button" class="al-clear" aria-label="Clear search" onclick={() => (query = '')}>
        <X size={11} />
      </button>
    {/if}
  </div>

  <div class="al-body">
    {#if tab === 'log'}
      {#if visibleLogs.length > 0}
        {#if onClearLogs}
          <div class="al-log-bar">
            <span>{visibleLogs.length} triggered {visibleLogs.length === 1 ? 'event' : 'events'}</span>
            <button type="button" onclick={onClearLogs}>Clear log</button>
          </div>
        {/if}
        {#each visibleLogs as entry (entry.id)}
          <div class="al-card">
            <div class="al-card-top">
              <strong>{entry.displaySymbol} {conditionLabel(entry.condition)} {formatAlertPrice(entry.targetPrice, entry.symbol)}</strong>
              <span class="al-log-time">{formatTime(entry.triggeredAt)}</span>
            </div>
            <div class="al-card-sub">
              Triggered at {formatAlertPrice(entry.triggeredPrice, entry.symbol)} · {entry.provider.toUpperCase()}
            </div>
          </div>
        {/each}
      {:else}
        <div class="al-empty">
          <Bell size={22} />
          <strong>No alert events yet</strong>
          <span>Triggered price alerts will be recorded here.</span>
        </div>
      {/if}
    {:else if visibleAlerts.length > 0}
      {#each visibleAlerts as alert (alert.id)}
        <div class="al-card">
          <div class="al-card-main">
            <button
              type="button"
              class="al-card-click"
              onclick={() => onSelectAlertMarket?.(alert.provider, alert.symbol)}
              title={`Jump to ${alert.displaySymbol}`}
            >
              <div class="al-card-top">
                <strong>{alert.displaySymbol} {conditionLabel(alert.condition)} {formatAlertPrice(alert.price, alert.symbol)}</strong>
                <span
                  class="al-badge"
                  class:badge-live={alert.status === 'active'}
                  class:badge-paused={alert.status === 'paused'}
                  class:badge-triggered={alert.status === 'triggered'}
                >
                  {alert.status === 'active' ? 'Live' : alert.status === 'paused' ? 'Paused' : 'Triggered'}
                </span>
              </div>
              <div class="al-card-sub">
                {alert.provider.toUpperCase()}:{alert.displaySymbol} · {conditionLabel(alert.condition)} {formatAlertPrice(alert.price, alert.symbol)} · {alert.frequency === 'once' ? 'Only once' : 'Every time'}
              </div>
              {#if alert.note}
                <div class="al-card-note">{alert.note}</div>
              {/if}
            </button>

            <div class="al-card-actions">
              {#if alert.status !== 'triggered'}
                <button
                  type="button"
                  title={alert.status === 'paused' ? 'Resume alert' : 'Pause alert'}
                  aria-label={alert.status === 'paused' ? 'Resume alert' : 'Pause alert'}
                  onclick={() => onTogglePause(alert.id)}
                >
                  {#if alert.status === 'paused'}<Play size={12} />{:else}<Pause size={12} />{/if}
                </button>
              {/if}
              <button type="button" title="Edit alert" aria-label="Edit alert" onclick={() => onEditAlert(alert)}>
                <Edit2 size={12} />
              </button>
              <button type="button" class="danger" title="Delete alert" aria-label="Delete alert" onclick={() => onDeleteAlert(alert.id)}>
                <Trash2 size={12} />
              </button>
            </div>
          </div>
        </div>
      {/each}
    {:else}
      <div class="al-empty">
        <Bell size={22} />
        <strong>No {tab} alerts</strong>
        <span>
          {#if tab === 'active'}
            Set a price alert on any instrument to track real-time crossings on the chart.
          {:else}
            No alerts in {tab} right now.
          {/if}
        </span>
        {#if tab === 'active'}
          <button type="button" class="al-empty-btn" onclick={onNewAlert}>
            <Plus size={13} /> New alert
          </button>
        {/if}
      </div>
    {/if}
  </div>
</aside>

<style>
  .al-panel {
    width: 330px;
    min-width: 280px;
    max-width: 420px;
    height: 100%;
    display: flex;
    flex-direction: column;
    background: var(--tone-101114, #101114);
    border-left: 1px solid var(--tone-25272d, #25272d);
    color: var(--tone-d2d3d7, #d2d3d7);
    font-family: inherit;
  }
  .al-head {
    height: 44px; flex: none; display: flex; align-items: center; justify-content: space-between;
    padding: 0 10px 0 14px; border-bottom: 1px solid var(--tone-24262c, #24262c);
  }
  .al-head-title { display: flex; align-items: center; gap: 8px; font-size: 13px; color: var(--tone-e0e1e4, #e0e1e4); }
  .al-icon-btn {
    width: 28px; height: 28px; display: grid; place-items: center; border-radius: 6px; color: var(--tone-858791, #858791);
  }
  .al-icon-btn:hover { background: var(--tone-202127, #202127); color: var(--tone-eee, #ffffff); }

  .al-summary {
    flex: none; display: flex; align-items: center; justify-content: space-between; gap: 10px;
    padding: 12px 14px 10px;
  }
  .al-summary-text { font-size: 11px; color: var(--tone-8b8d95, #8b8d95); }
  .al-new-btn {
    height: 30px; display: inline-flex; align-items: center; gap: 5px; padding: 0 11px;
    border-radius: 6px; background: #e8eaef; color: #101114; font-size: 11px; font-weight: 600;
  }
  .al-new-btn:hover { background: #ffffff; }

  .al-tabs {
    flex: none; display: flex; align-items: center; gap: 4px; padding: 0 14px 10px;
  }
  .al-tabs button {
    height: 28px; padding: 0 9px; border-radius: 6px; border: 1px solid transparent;
    font-size: 11px; font-weight: 500; color: var(--tone-858791, #858791); display: inline-flex; align-items: center; gap: 4px;
  }
  .al-tabs button span { font-size: 10px; color: var(--tone-70737c, #70737c); }
  .al-tabs button:hover { color: var(--tone-e2e3e6, #e2e3e6); background: var(--tone-1b1c21, #1b1c21); }
  .al-tabs button.active {
    background: var(--tone-191a1f, #191a1f); border-color: var(--tone-30323a, #30323a); color: var(--tone-e0e1e4, #e0e1e4); font-weight: 600;
  }
  .al-tabs button.active span { color: var(--tone-b8bac1, #b8bac1); }

  .al-search {
    flex: none; margin: 0 14px 10px; height: 32px; display: flex; align-items: center; gap: 7px;
    padding: 0 10px; background: var(--tone-15161a, #15161a); border: 1px solid var(--tone-2c2e35, #2c2e35); border-radius: 6px; color: var(--tone-7d8089, #7d8089);
  }
  .al-search input {
    flex: 1; min-width: 0; border: 0; outline: 0; background: transparent; color: var(--tone-e6e7eb, #e6e7eb); font-size: 11px;
  }
  .al-search input::placeholder { color: var(--tone-70737c, #70737c); }
  .al-clear { width: 18px; height: 18px; display: grid; place-items: center; color: var(--tone-858791, #858791); }

  .al-body {
    flex: 1; min-height: 0; overflow-y: auto; padding: 0 10px 14px;
    scrollbar-width: thin; scrollbar-color: var(--tone-353740, #353740) transparent;
  }
  .al-log-bar {
    display: flex; align-items: center; justify-content: space-between; padding: 4px 6px 8px;
    font-size: 10px; color: var(--tone-7d8089, #7d8089);
  }
  .al-log-bar button { color: #BE5334; font-size: 10px; font-weight: 550; }
  .al-log-bar button:hover { text-decoration: underline; }

  .al-card {
    padding: 10px 10px; border-radius: 7px; border: 1px solid transparent; transition: background 0.12s, border-color 0.12s;
  }
  .al-card:hover { background: var(--tone-15161a, #15161a); border-color: var(--tone-25272d, #25272d); }
  .al-card-main { display: flex; align-items: flex-start; gap: 8px; }
  .al-card-click { flex: 1; min-width: 0; text-align: left; }
  .al-card-top { display: flex; align-items: center; gap: 7px; flex-wrap: wrap; }
  .al-card-top strong { font-size: 12px; font-weight: 600; color: var(--tone-e0e1e4, #e0e1e4); }
  .al-badge {
    font-size: 9.5px; font-weight: 600; padding: 1px 6px; border-radius: 4px; line-height: 1.4;
  }
  .badge-live { background: rgba(8, 153, 129, 0.16); color: #16c49d; }
  .badge-paused { background: rgba(138, 143, 152, 0.16); color: #9a9fa9; }
  .badge-triggered { background: rgba(190, 83, 52, 0.18); color: #e2866b; }
  .al-card-sub { margin-top: 3px; font-size: 10px; color: var(--tone-7d8089, #7d8089); line-height: 1.35; }
  .al-card-note { margin-top: 4px; font-size: 10.5px; color: var(--tone-b8bac1, #b8bac1); }
  .al-log-time { margin-left: auto; font-size: 10px; font-family: "Roboto Mono", monospace; color: var(--tone-7d8089, #7d8089); }

  .al-card-actions {
    display: flex; align-items: center; gap: 2px; flex: none; opacity: 0.72; transition: opacity 0.12s;
  }
  .al-card:hover .al-card-actions { opacity: 1; }
  .al-card-actions button {
    width: 24px; height: 24px; display: grid; place-items: center; border-radius: 5px; color: var(--tone-858791, #858791);
  }
  .al-card-actions button:hover { background: var(--tone-24262b, #24262b); color: var(--tone-eee, #ffffff); }
  .al-card-actions button.danger:hover { color: #f23645; }

  .al-empty {
    display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px;
    padding: 44px 18px; text-align: center; color: #7e8390;
  }
  .al-empty strong { font-size: 12px; color: #d1d4dc; }
  .al-empty span { font-size: 10.5px; line-height: 1.45; max-width: 220px; }
  .al-empty-btn {
    margin-top: 6px; height: 30px; display: inline-flex; align-items: center; gap: 5px; padding: 0 12px;
    background: #BE5334; color: #ffffff; font-size: 11px; font-weight: 550; border-radius: 6px;
  }

  @media (max-width: 1024px) {
    .al-panel { min-width: 260px; max-width: min(340px, 45vw); }
  }
  @media (max-width: 767px) {
    .al-panel {
      position: fixed !important;
      top: 46px; left: 0; right: 0;
      bottom: calc(46px + env(safe-area-inset-bottom, 0px));
      width: 100% !important; max-width: 100% !important; min-width: 0 !important;
      height: auto !important; z-index: 65; border-left: 0;
    }
  }
</style>
