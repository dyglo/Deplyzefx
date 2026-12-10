<script lang="ts">
  import { onMount } from 'svelte';
  import { Bell, X, Trash2, ChevronDown, Check } from 'lucide-svelte';
  import {
    conditionLabel,
    formatAlertPrice,
    type AlertCondition,
    type AlertFrequency,
    type PriceAlert,
  } from './lib/alerts/store';
  import { assetIconDataUri, displayAssetTitle, displayTicker } from './lib/asset-metadata';

  let {
    provider,
    symbol,
    currentPrice,
    editing = null,
    onSave,
    onDelete,
    close,
  }: {
    provider: string;
    symbol: string;
    currentPrice: number | null;
    editing?: PriceAlert | null;
    onSave: (draft: {
      id?: string;
      provider: string;
      symbol: string;
      displaySymbol: string;
      condition: AlertCondition;
      price: number;
      frequency: AlertFrequency;
      note: string;
    }) => void;
    onDelete?: (id: string) => void;
    close: () => void;
  } = $props();

  const targetProvider = $derived(editing?.provider ?? provider);
  const targetSymbol = $derived(editing?.symbol ?? symbol);
  const cleanTicker = $derived(displayTicker(targetSymbol));

  const conditionItems: Array<{ id: AlertCondition; label: string; hint: string }> = [
    { id: 'crossing', label: 'Crossing', hint: 'Crosses target in either direction' },
    { id: 'crossing_up', label: 'Crossing Up', hint: 'Breaks upward through target' },
    { id: 'crossing_down', label: 'Crossing Down', hint: 'Breaks downward through target' },
    { id: 'greater_than', label: 'Greater Than', hint: 'Trades strictly above target' },
    { id: 'less_than', label: 'Less Than', hint: 'Trades strictly below target' },
  ];

  // svelte-ignore state_referenced_locally
  let condition = $state<AlertCondition>(editing?.condition ?? 'crossing');
  let conditionMenuOpen = $state(false);
  // svelte-ignore state_referenced_locally
  let priceText = $state<string>(
    editing
      ? formatAlertPrice(editing.price, editing.symbol)
      : currentPrice !== null && Number.isFinite(currentPrice)
        ? formatAlertPrice(currentPrice, symbol)
        : '',
  );
  // svelte-ignore state_referenced_locally
  let frequency = $state<AlertFrequency>(editing?.frequency ?? 'once');
  // svelte-ignore state_referenced_locally
  let note = $state<string>(editing?.note ?? '');
  let error = $state('');
  let priceInput = $state<HTMLInputElement | undefined>(undefined);

  const selectedCondition = $derived(
    conditionItems.find((item) => item.id === condition) ?? conditionItems[0],
  );

  onMount(() => {
    priceInput?.focus();
    priceInput?.select();
  });

  function nudge(pct: number) {
    const base = Number(priceText) || currentPrice || 0;
    if (!Number.isFinite(base) || base <= 0) return;
    priceText = formatAlertPrice(base * (1 + pct), targetSymbol);
    error = '';
  }

  function pickCondition(id: AlertCondition) {
    condition = id;
    conditionMenuOpen = false;
  }

  function submit(event: Event) {
    event.preventDefault();
    const numeric = Number(priceText.trim());
    if (!Number.isFinite(numeric) || numeric <= 0) {
      error = 'Enter a valid target price.';
      return;
    }
    onSave({
      id: editing?.id,
      provider: targetProvider,
      symbol: targetSymbol,
      displaySymbol: cleanTicker,
      condition,
      price: numeric,
      frequency,
      note: note.trim(),
    });
    close();
  }
</script>

<div
  class="alm-scrim"
  role="presentation"
  onclick={(e) => {
    if (e.target === e.currentTarget) close();
    else if (!(e.target as Element).closest('.alm-select-wrap')) conditionMenuOpen = false;
  }}
>
  <div
    class="alm-dialog"
    role="dialog"
    aria-modal="true"
    aria-labelledby="alm-title"
    tabindex="-1"
    onkeydown={(e) => {
      if (e.key === 'Escape') {
        if (conditionMenuOpen) conditionMenuOpen = false;
        else close();
      }
    }}
  >
    <header class="alm-head">
      <div class="alm-head-left">
        <span class="alm-badge"><Bell size={14} /></span>
        <div>
          <h2 id="alm-title">{editing ? 'Edit Price Alert' : 'Create Price Alert'}</h2>
          <p>{cleanTicker} · {displayAssetTitle(targetSymbol)}</p>
        </div>
      </div>
      <button type="button" class="alm-close" aria-label="Close alert dialog" onclick={close}>
        <X size={15} />
      </button>
    </header>

    <form class="alm-body" onsubmit={submit}>
      <div class="alm-symbol-row">
        {#if assetIconDataUri(targetSymbol)}
          <img src={assetIconDataUri(targetSymbol)} alt="" width="22" height="22" />
        {/if}
        <strong>{cleanTicker}</strong>
        <span class="alm-provider">{targetProvider.toUpperCase()}</span>
        {#if currentPrice !== null && Number.isFinite(currentPrice)}
          <span class="alm-last">Last {formatAlertPrice(currentPrice, targetSymbol)}</span>
        {/if}
      </div>

      <div class="alm-field alm-select-wrap">
        <span id="alm-cond-label">Condition</span>
        <button
          type="button"
          class="alm-select-trigger"
          class:open={conditionMenuOpen}
          aria-haspopup="listbox"
          aria-expanded={conditionMenuOpen}
          aria-labelledby="alm-cond-label"
          onclick={() => (conditionMenuOpen = !conditionMenuOpen)}
        >
          <span class="alm-select-text">
            <strong>{selectedCondition.label}</strong>
            <small>{selectedCondition.hint}</small>
          </span>
          <ChevronDown size={14} class="alm-chevron" />
        </button>

        {#if conditionMenuOpen}
          <div class="alm-select-menu" role="listbox" aria-labelledby="alm-cond-label">
            {#each conditionItems as item (item.id)}
              <button
                type="button"
                role="option"
                aria-selected={condition === item.id}
                class="alm-select-option"
                class:selected={condition === item.id}
                onclick={() => pickCondition(item.id)}
              >
                <span class="alm-opt-text">
                  <strong>{conditionLabel(item.id)}</strong>
                  <small>{item.hint}</small>
                </span>
                {#if condition === item.id}
                  <Check size={13} class="alm-opt-check" />
                {/if}
              </button>
            {/each}
          </div>
        {/if}
      </div>

      <div class="alm-field">
        <label for="alm-price">Target Price</label>
        <input
          id="alm-price"
          bind:this={priceInput}
          bind:value={priceText}
          type="text"
          inputmode="decimal"
          autocomplete="off"
          placeholder="0.00"
        />
        <div class="alm-nudges">
          <button type="button" onclick={() => nudge(-0.005)}>-0.5%</button>
          <button type="button" onclick={() => nudge(-0.001)}>-0.1%</button>
          {#if currentPrice !== null && Number.isFinite(currentPrice)}
            <button type="button" onclick={() => { priceText = formatAlertPrice(currentPrice, targetSymbol); }}>Last</button>
          {/if}
          <button type="button" onclick={() => nudge(0.001)}>+0.1%</button>
          <button type="button" onclick={() => nudge(0.005)}>+0.5%</button>
        </div>
      </div>

      <div class="alm-field">
        <span>Trigger</span>
        <div class="alm-seg">
          <button type="button" class:active={frequency === 'once'} onclick={() => (frequency = 'once')}>Only once</button>
          <button type="button" class:active={frequency === 'every'} onclick={() => (frequency = 'every')}>Every time</button>
        </div>
      </div>

      <label class="alm-field">
        <span>Note (optional)</span>
        <input bind:value={note} type="text" maxlength="100" placeholder="e.g. London liquidity sweep level" />
      </label>

      {#if error}
        <div class="alm-error" role="alert">{error}</div>
      {/if}

      <footer class="alm-actions">
        {#if editing && onDelete}
          <button
            type="button"
            class="alm-btn-danger"
            onclick={() => { onDelete(editing.id); close(); }}
          >
            <Trash2 size={12} /> Delete
          </button>
        {/if}
        <div class="alm-actions-right">
          <button type="button" class="alm-btn-secondary" onclick={close}>Cancel</button>
          <button type="submit" class="alm-btn-primary">{editing ? 'Save Alert' : 'Create Alert'}</button>
        </div>
      </footer>
    </form>
  </div>
</div>

<style>
  .alm-scrim {
    position: fixed;
    inset: 0;
    z-index: 95;
    display: grid;
    place-items: start center;
    padding: 9vh 12px 24px;
    background: rgba(5, 6, 8, 0.74);
  }
  .alm-dialog {
    width: min(416px, 100%);
    background: var(--tone-15161a, #15161a);
    border: 1px solid var(--tone-30323a, #30323a);
    border-radius: 8px;
    box-shadow: 0 22px 60px rgba(0, 0, 0, 0.72);
    color: var(--tone-d2d3d7, #d2d3d7);
    overflow: visible;
  }
  .alm-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding: 13px 16px;
    background: var(--tone-121317, #121317);
    border-bottom: 1px solid var(--tone-24262c, #24262c);
    border-radius: 8px 8px 0 0;
  }
  .alm-head-left {
    display: flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
  }
  .alm-badge {
    width: 28px;
    height: 28px;
    flex: none;
    display: grid;
    place-items: center;
    border-radius: 6px;
    background: rgba(190, 83, 52, 0.14);
    border: 1px solid rgba(190, 83, 52, 0.3);
    color: #BE5334;
  }
  .alm-head h2 {
    margin: 0;
    font-size: 13px;
    font-weight: 600;
    color: var(--tone-dedfe3, #dedfe3);
  }
  .alm-head p {
    margin: 2px 0 0;
    font-size: 10px;
    color: var(--tone-83858d, #83858d);
  }
  .alm-close {
    width: 26px;
    height: 26px;
    display: grid;
    place-items: center;
    border-radius: 5px;
    color: var(--tone-858791, #858791);
  }
  .alm-close:hover {
    background: var(--tone-24262b, #24262b);
    color: var(--tone-eee, #eeeeee);
  }

  .alm-body {
    display: flex;
    flex-direction: column;
    gap: 13px;
    padding: 16px;
  }
  .alm-symbol-row {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 9px 11px;
    background: var(--tone-101114, #101114);
    border: 1px solid var(--tone-25272d, #25272d);
    border-radius: 6px;
  }
  .alm-symbol-row img {
    width: 22px;
    height: 22px;
    border-radius: 50%;
    flex: none;
  }
  .alm-symbol-row strong {
    font-size: 12px;
    font-weight: 600;
    color: var(--tone-e0e1e4, #e0e1e4);
  }
  .alm-provider {
    font-size: 9px;
    padding: 2px 6px;
    border-radius: 4px;
    background: var(--tone-1e2025, #1e2025);
    border: 1px solid var(--tone-2c2e35, #2c2e35);
    color: var(--tone-8b8d95, #8b8d95);
  }
  .alm-last {
    margin-left: auto;
    font-size: 11px;
    font-family: "Roboto Mono", monospace;
    color: var(--tone-b8bac1, #b8bac1);
  }

  .alm-field {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .alm-field > span,
  .alm-field > label {
    font-size: 10.5px;
    font-weight: 500;
    color: var(--tone-94969e, #94969e);
  }
  .alm-field input {
    height: 36px;
    padding: 0 11px;
    background: var(--tone-101114, #101114);
    border: 1px solid var(--tone-2c2e35, #2c2e35);
    border-radius: 6px;
    color: var(--tone-eceef0, #eceef0);
    font-size: 12px;
    outline: none;
    transition: border-color 0.12s ease;
  }
  .alm-field input:focus {
    border-color: #BE5334;
  }

  /* Custom Condition selector (replaces OS-clipped native select) */
  .alm-select-wrap {
    position: relative;
  }
  .alm-select-trigger {
    width: 100%;
    min-height: 44px;
    padding: 7px 11px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    text-align: left;
    background: var(--tone-101114, #101114);
    border: 1px solid var(--tone-2c2e35, #2c2e35);
    border-radius: 6px;
    color: var(--tone-eceef0, #eceef0);
    transition: border-color 0.12s ease, background-color 0.12s ease;
  }
  .alm-select-trigger:hover {
    border-color: var(--tone-41434b, #41434b);
  }
  .alm-select-trigger.open {
    border-color: #BE5334;
  }
  .alm-select-text {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }
  .alm-select-text strong {
    font-size: 12px;
    font-weight: 550;
    line-height: 1.2;
    color: var(--tone-eceef0, #eceef0);
  }
  .alm-select-text small {
    font-size: 10px;
    line-height: 1.25;
    color: var(--tone-7d8089, #7d8089);
  }
  :global(.alm-chevron) {
    flex: none;
    color: var(--tone-858791, #858791);
    transition: transform 0.14s ease;
  }
  .alm-select-trigger.open :global(.alm-chevron) {
    transform: rotate(180deg);
    color: var(--tone-e0e1e4, #e0e1e4);
  }

  .alm-select-menu {
    position: absolute;
    left: 0;
    right: 0;
    top: calc(100% + 5px);
    z-index: 25;
    padding: 5px;
    display: flex;
    flex-direction: column;
    gap: 2px;
    background: var(--tone-191a1f, #191a1f);
    border: 1px solid var(--tone-353740, #353740);
    border-radius: 7px;
    box-shadow: 0 14px 36px rgba(0, 0, 0, 0.65);
  }
  .alm-select-option {
    width: 100%;
    padding: 7px 9px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    text-align: left;
    border-radius: 5px;
    transition: background-color 0.1s ease;
  }
  .alm-select-option:hover {
    background: var(--tone-24262b, #24262b);
  }
  .alm-select-option.selected {
    background: var(--tone-272930, #272930);
  }
  .alm-opt-text {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }
  .alm-opt-text strong {
    font-size: 11.5px;
    font-weight: 550;
    color: var(--tone-e2e3e6, #e2e3e6);
  }
  .alm-opt-text small {
    font-size: 9.5px;
    color: var(--tone-83858d, #83858d);
  }
  :global(.alm-opt-check) {
    flex: none;
    color: #BE5334;
  }

  .alm-nudges {
    display: flex;
    gap: 5px;
    flex-wrap: wrap;
  }
  .alm-nudges button {
    height: 25px;
    padding: 0 9px;
    border-radius: 5px;
    background: var(--tone-1b1c21, #1b1c21);
    border: 1px solid var(--tone-2c2e35, #2c2e35);
    color: var(--tone-a4a6ad, #a4a6ad);
    font-size: 10px;
    font-family: "Roboto Mono", monospace;
    transition: background-color 0.1s ease, color 0.1s ease;
  }
  .alm-nudges button:hover {
    background: var(--tone-26282e, #26282e);
    color: var(--tone-eee, #ffffff);
  }

  .alm-seg {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 4px;
    padding: 3px;
    background: var(--tone-101114, #101114);
    border: 1px solid var(--tone-25272d, #25272d);
    border-radius: 6px;
  }
  .alm-seg button {
    height: 28px;
    border-radius: 4px;
    font-size: 11px;
    font-weight: 500;
    color: var(--tone-858791, #858791);
  }
  .alm-seg button:hover {
    color: var(--tone-d6d7db, #d6d7db);
  }
  .alm-seg button.active {
    background: var(--tone-282a30, #282a30);
    color: var(--tone-eee, #ffffff);
    font-weight: 600;
  }

  .alm-error {
    padding: 8px 10px;
    background: #241616;
    border: 1px solid #6b3127;
    border-radius: 6px;
    color: #e69d8b;
    font-size: 11px;
  }

  .alm-actions {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding-top: 4px;
  }
  .alm-actions-right {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-left: auto;
  }
  .alm-btn-secondary,
  .alm-btn-primary,
  .alm-btn-danger {
    height: 33px;
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 0 14px;
    border-radius: 6px;
    font-size: 11px;
    font-weight: 550;
  }
  .alm-btn-secondary {
    background: var(--tone-101114, #101114);
    border: 1px solid var(--tone-30323a, #30323a);
    color: var(--tone-b7b8bd, #b7b8bd);
  }
  .alm-btn-secondary:hover {
    background: var(--tone-202127, #202127);
    color: var(--tone-eee, #ffffff);
  }
  .alm-btn-primary {
    background: #BE5334;
    border: 1px solid #BE5334;
    color: #ffffff;
  }
  .alm-btn-primary:hover {
    background: #cf5c3b;
  }
  .alm-btn-danger {
    background: #241515;
    border: 1px solid #6b3127;
    color: #e69d8b;
  }
  .alm-btn-danger:hover {
    border-color: #f23645;
    color: #ffffff;
  }
</style>
