<script lang="ts">
  import { RotateCcw, X } from 'lucide-svelte';
  import type { FeedHealth, TradeVenue } from './lib/platform/types';
  import {
    DEFAULT_FOOTPRINT_COLORS,
    type FootprintColors,
    type FootprintDisplayMode,
    type FootprintSettings,
    type FootprintUnit,
    type ProfileDisplayMode,
  } from './lib/footprint/types';

  export let settings: FootprintSettings;
  export let venueId: TradeVenue;
  export let venueLabel: string;
  export let feedHealth: FeedHealth | undefined;
  export let coverageText: string = 'Coverage not available yet';
  export let onChange: (next: FootprintSettings) => void;
  export let onClose: () => void;

  const tabs = ['General', 'Profile', 'Imbalance', 'Color'] as const;
  type TabId = (typeof tabs)[number];
  let activeTab: TabId = 'General';

  const displayModes: Array<{ id: FootprintDisplayMode; name: string; hint: string }> = [
    { id: 'split', name: 'Split Bar', hint: 'Bid and ask volume side by side' },
    { id: 'stacked', name: 'Stacked Bar', hint: 'Combined bid/ask horizontal volume bar' },
    { id: 'stacked-delta', name: 'Stacked Bar Delta', hint: 'Net aggressor delta per price level' },
    { id: 'cluster', name: 'Cluster', hint: 'Heat-intensity grid by dominant side' },
  ];

  const colorFields: Array<{ key: keyof FootprintColors; label: string; hint: string }> = [
    { key: 'bidColor', label: 'Bid / Sell Volume', hint: 'Left side of Split Bar & sell clusters' },
    { key: 'askColor', label: 'Ask / Buy Volume', hint: 'Right side of Split Bar & buy clusters' },
    { key: 'deltaPosColor', label: 'Positive Delta', hint: 'Net buying levels in Stacked Bar Delta' },
    { key: 'deltaNegColor', label: 'Negative Delta', hint: 'Net selling levels in Stacked Bar Delta' },
    { key: 'buyImbalanceColor', label: 'Buy Imbalance', hint: 'Diagonal Ask imbalance highlight & rays' },
    { key: 'sellImbalanceColor', label: 'Sell Imbalance', hint: 'Diagonal Bid imbalance highlight & rays' },
    { key: 'pocBorderColor', label: 'POC Box Border', hint: 'Point of Control highlight frame' },
    { key: 'textColor', label: 'Cell Text', hint: 'Numeric volume labels inside cells' },
  ];

  let dialogPosition: { left: number; top: number } | undefined;
  let dialogDrag:
    | {
        pointerId: number;
        startX: number;
        startY: number;
        left: number;
        top: number;
        dialog: HTMLDialogElement;
        container: HTMLElement;
      }
    | undefined;

  $: isOandaTickFeed = venueId === 'oanda';
  $: quoteButtonLabel = isOandaTickFeed ? 'Est. USD' : feedHealth?.quoteCurrency ?? 'USD';
  $: baseButtonLabel = isOandaTickFeed ? 'Ticks' : 'Coin';

  function update(patch: Partial<FootprintSettings>) {
    onChange({
      ...settings,
      ...patch,
      colors: { ...settings.colors, ...(patch.colors ?? {}) },
    });
  }

  function setMode(mode: FootprintDisplayMode) {
    update({ mode });
  }

  function setUnit(unit: FootprintUnit) {
    update({ unit });
  }

  function setProfileMode(profileMode: ProfileDisplayMode) {
    update({ profileMode });
  }

  function setTicks(value: number) {
    const clamped = Math.max(1, Math.min(200, Math.round(Number(value) || 1)));
    update({ ticksPerRow: clamped });
  }

  function setProfileWidth(value: number) {
    const clamped = Math.max(10, Math.min(35, Math.round(Number(value) || 18)));
    update({ profileWidthPct: clamped });
  }

  function setImbalanceRatio(value: number) {
    const clamped = Math.max(110, Math.min(1000, Math.round(Number(value) || 300)));
    update({ imbalanceRatio: clamped });
  }

  function setImbalanceMinVolume(value: number) {
    const num = Number(value);
    update({ imbalanceMinVolume: Number.isFinite(num) && num >= 0 ? num : 0 });
  }

  function setColor(key: keyof FootprintColors, value: string) {
    update({ colors: { ...settings.colors, [key]: value } });
  }

  function resetColors() {
    update({ colors: { ...DEFAULT_FOOTPRINT_COLORS } });
  }

  function startDrag(event: PointerEvent) {
    if (event.button !== 0 || (event.target as HTMLElement).closest('button')) return;
    const titlebar = event.currentTarget as HTMLElement;
    const dialog = titlebar.closest('dialog');
    const container = dialog?.parentElement;
    if (!dialog || !container) return;
    const dialogRect = dialog.getBoundingClientRect();
    const containerRect = container.getBoundingClientRect();
    const left = dialogRect.left - containerRect.left;
    const top = dialogRect.top - containerRect.top;
    dialogPosition = { left, top };
    dialogDrag = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      left,
      top,
      dialog,
      container,
    };
    titlebar.setPointerCapture(event.pointerId);
    event.preventDefault();
  }

  function moveDrag(event: PointerEvent) {
    const drag = dialogDrag;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const containerRect = drag.container.getBoundingClientRect();
    const dialogRect = drag.dialog.getBoundingClientRect();
    const maxLeft = Math.max(8, containerRect.width - dialogRect.width - 8);
    const maxTop = Math.max(8, containerRect.height - dialogRect.height - 8);
    dialogPosition = {
      left: Math.min(maxLeft, Math.max(8, drag.left + event.clientX - drag.startX)),
      top: Math.min(maxTop, Math.max(8, drag.top + event.clientY - drag.startY)),
    };
  }

  function endDrag(event: PointerEvent) {
    if (!dialogDrag || dialogDrag.pointerId !== event.pointerId) return;
    dialogDrag = undefined;
  }
</script>

<div class="settings-scrim" role="presentation" onclick={onClose}></div>
<dialog
  open
  class="settings-dialog fp-settings-dialog"
  aria-modal="true"
  aria-labelledby="fp-settings-title"
  style={dialogPosition ? `left:${dialogPosition.left}px;top:${dialogPosition.top}px;transform:none` : undefined}
>
  <header
    class="dialog-titlebar"
    role="toolbar"
    aria-label="Move Volume Footprint settings dialog"
    tabindex="0"
    onpointerdown={startDrag}
    onpointermove={moveDrag}
    onpointerup={endDrag}
    onpointercancel={endDrag}
  >
    <div>
      <span class="dialog-kicker">ORDERFLOW SETTINGS</span>
      <h2 id="fp-settings-title">Volume Footprint</h2>
    </div>
    <button class="dialog-close" type="button" aria-label="Close settings" onclick={onClose}>
      <X size={14} />
    </button>
  </header>

  <nav class="dialog-tabs" aria-label="Volume Footprint settings tabs">
    {#each tabs as tab}
      <button
        type="button"
        class:tab-active={activeTab === tab}
        onclick={() => (activeTab = tab)}
      >
        {tab}
      </button>
    {/each}
  </nav>

  <div class="dialog-content">
    <div class="dialog-section-label">{activeTab.toUpperCase()}</div>

    {#if activeTab === 'General'}
      <div class="setting-row">
        <div class="setting-name">
          <strong>Unit</strong>
          <small>{isOandaTickFeed ? 'Tick count or estimated notional' : 'Volume denomination'}</small>
        </div>
        <div class="segmented">
          <button
            type="button"
            class:segment-active={settings.unit === 'quote'}
            onclick={() => setUnit('quote')}
          >
            {quoteButtonLabel}
          </button>
          <button
            type="button"
            class:segment-active={settings.unit === 'coin'}
            onclick={() => setUnit('coin')}
          >
            {baseButtonLabel}
          </button>
        </div>
      </div>

      <div class="setting-row">
        <div class="setting-name">
          <strong>Ticks per bar</strong>
          <small>Price levels aggregated per footprint row</small>
        </div>
        <div class="stepper">
          <button
            type="button"
            aria-label="Decrease ticks"
            onclick={() => setTicks(settings.ticksPerRow - 1)}
          >
            −
          </button>
          <input
            type="number"
            min="1"
            max="200"
            value={settings.ticksPerRow}
            oninput={(e) => setTicks(Number((e.currentTarget as HTMLInputElement).value))}
          />
          <span>ticks</span>
          <button
            type="button"
            aria-label="Increase ticks"
            onclick={() => setTicks(settings.ticksPerRow + 1)}
          >
            +
          </button>
        </div>
      </div>

      <div class="setting-row mode-row">
        <div class="setting-name">
          <strong>Display Mode</strong>
          <small>How intrabar volume is rendered</small>
        </div>
        <div class="mode-options">
          {#each displayModes as item}
            <button
              type="button"
              class:mode-active={settings.mode === item.id}
              onclick={() => setMode(item.id)}
            >
              <span>{item.name}</span>
              <small>{item.hint}</small>
              {#if settings.mode === item.id}
                <span class="selected-dot"></span>
              {/if}
            </button>
          {/each}
        </div>
      </div>

      <div class="setting-row">
        <div class="setting-name">
          <strong>POC Highlight Box</strong>
          <small>Outline the highest-volume level per bar</small>
        </div>
        <label class="fp-toggle">
          <input
            type="checkbox"
            checked={settings.showPoc}
            onchange={(e) => update({ showPoc: (e.currentTarget as HTMLInputElement).checked })}
          />
          <span></span>
        </label>
      </div>

      <div class="setting-row">
        <div class="setting-name">
          <strong>OHLC Candle Spine</strong>
          <small>Show slim open/high/low/close body on bar edge</small>
        </div>
        <label class="fp-toggle">
          <input
            type="checkbox"
            checked={settings.showCandleSpine}
            onchange={(e) =>
              update({ showCandleSpine: (e.currentTarget as HTMLInputElement).checked })}
          />
          <span></span>
        </label>
      </div>

      <div class="setting-row">
        <div class="setting-name">
          <strong>Crosshair Price Table</strong>
          <small>Floating Bid / Ask / Total matrix on bar hover</small>
        </div>
        <label class="fp-toggle">
          <input
            type="checkbox"
            checked={settings.showCrosshairTable}
            onchange={(e) =>
              update({ showCrosshairTable: (e.currentTarget as HTMLInputElement).checked })}
          />
          <span></span>
        </label>
      </div>

      <div class="data-note">
        <span
          class="live-indicator"
          class:health-error={feedHealth?.status === 'error' || (feedHealth?.gapsDetected ?? 0) > 0}
        ></span>
        <span>
          <strong>
            {feedHealth?.status === 'live'
              ? isOandaTickFeed
                ? 'Estimated intrabar feed'
                : 'Live orderflow feed'
              : feedHealth?.status === 'error'
                ? 'Feed needs attention'
                : 'Orderflow data engine'}
          </strong>
          <small>
            {feedHealth?.historyNote ?? `${venueLabel} intrabar footprint feed`}
          </small>
          {#if feedHealth?.coverageStartMs && feedHealth?.coverageEndMs}
            <small>{coverageText}</small>
          {/if}
          {#if feedHealth?.lastError}
            <small class="feed-error-text">{feedHealth.lastError}</small>
          {/if}
        </span>
      </div>
    {:else if activeTab === 'Profile'}
      <div class="setting-row">
        <div class="setting-name">
          <strong>Visible-Range Profile</strong>
          <small>Right-side volume histogram over visible bars</small>
        </div>
        <label class="fp-toggle">
          <input
            type="checkbox"
            checked={settings.showProfile}
            onchange={(e) => update({ showProfile: (e.currentTarget as HTMLInputElement).checked })}
          />
          <span></span>
        </label>
      </div>

      <div class="setting-row">
        <div class="setting-name">
          <strong>Profile Layout</strong>
          <small>Split Bid/Ask wings or stacked horizontal bars</small>
        </div>
        <div class="segmented">
          <button
            type="button"
            class:segment-active={settings.profileMode === 'split'}
            onclick={() => setProfileMode('split')}
          >
            Split
          </button>
          <button
            type="button"
            class:segment-active={settings.profileMode === 'stacked'}
            onclick={() => setProfileMode('stacked')}
          >
            Stacked
          </button>
        </div>
      </div>

      <div class="setting-row">
        <div class="setting-name">
          <strong>Profile Width</strong>
          <small>Percentage of plot width (10% – 35%)</small>
        </div>
        <div class="stepper">
          <button
            type="button"
            aria-label="Decrease profile width"
            onclick={() => setProfileWidth(settings.profileWidthPct - 2)}
          >
            −
          </button>
          <input
            type="number"
            min="10"
            max="35"
            value={settings.profileWidthPct}
            oninput={(e) => setProfileWidth(Number((e.currentTarget as HTMLInputElement).value))}
          />
          <span>%</span>
          <button
            type="button"
            aria-label="Increase profile width"
            onclick={() => setProfileWidth(settings.profileWidthPct + 2)}
          >
            +
          </button>
        </div>
      </div>

      <div class="setting-row">
        <div class="setting-name">
          <strong>Highlight Profile POC</strong>
          <small>Frame the highest-volume visible price level</small>
        </div>
        <label class="fp-toggle">
          <input
            type="checkbox"
            checked={settings.showProfilePoc}
            onchange={(e) =>
              update({ showProfilePoc: (e.currentTarget as HTMLInputElement).checked })}
          />
          <span></span>
        </label>
      </div>
    {:else if activeTab === 'Imbalance'}
      <div class="setting-row">
        <div class="setting-name">
          <strong>Diagonal Imbalances</strong>
          <small>Highlight aggressive Bid/Ask diagonal dominance</small>
        </div>
        <label class="fp-toggle">
          <input
            type="checkbox"
            checked={settings.showImbalances}
            onchange={(e) =>
              update({ showImbalances: (e.currentTarget as HTMLInputElement).checked })}
          />
          <span></span>
        </label>
      </div>

      <div class="setting-row">
        <div class="setting-name">
          <strong>Imbalance Ratio</strong>
          <small>Diagonal dominance threshold (300% = 3.0×)</small>
        </div>
        <div class="stepper">
          <button
            type="button"
            aria-label="Decrease imbalance ratio"
            onclick={() => setImbalanceRatio(settings.imbalanceRatio - 25)}
          >
            −
          </button>
          <input
            type="number"
            min="110"
            max="1000"
            step="25"
            value={settings.imbalanceRatio}
            oninput={(e) => setImbalanceRatio(Number((e.currentTarget as HTMLInputElement).value))}
          />
          <span>%</span>
          <button
            type="button"
            aria-label="Increase imbalance ratio"
            onclick={() => setImbalanceRatio(settings.imbalanceRatio + 25)}
          >
            +
          </button>
        </div>
      </div>

      <div class="setting-row">
        <div class="setting-name">
          <strong>Minimum Volume</strong>
          <small>Ignore imbalances below this level volume (0 = off)</small>
        </div>
        <div class="stepper">
          <input
            type="number"
            min="0"
            step="10"
            style="width:72px"
            value={settings.imbalanceMinVolume}
            oninput={(e) =>
              setImbalanceMinVolume(Number((e.currentTarget as HTMLInputElement).value))}
          />
        </div>
      </div>

      <div class="setting-row">
        <div class="setting-name">
          <strong>Horizontal Mitigation Rays</strong>
          <small>Extend imbalance levels until revisited by price</small>
        </div>
        <label class="fp-toggle">
          <input
            type="checkbox"
            checked={settings.showImbalanceRays}
            onchange={(e) =>
              update({ showImbalanceRays: (e.currentTarget as HTMLInputElement).checked })}
          />
          <span></span>
        </label>
      </div>
    {:else}
      {#each colorFields as field}
        <div class="setting-row">
          <div class="setting-name">
            <strong>{field.label}</strong>
            <small>{field.hint}</small>
          </div>
          <label class="fp-color-picker">
            <input
              type="color"
              value={settings.colors[field.key]}
              oninput={(e) => setColor(field.key, (e.currentTarget as HTMLInputElement).value)}
            />
            <code>{settings.colors[field.key]}</code>
          </label>
        </div>
      {/each}
      <div class="fp-color-reset-row">
        <button type="button" class="fp-reset-btn" onclick={resetColors}>
          <RotateCcw size={11} />
          <span>Reset Monochrome Defaults</span>
        </button>
      </div>
    {/if}
  </div>

  <footer class="dialog-footer">
    <span class="footer-hint">Applies live to active chart</span>
    <button type="button" class="done-button" onclick={onClose}>Done</button>
  </footer>
</dialog>
