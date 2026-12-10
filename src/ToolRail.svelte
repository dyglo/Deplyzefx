<script lang="ts">
  import './tool-rail.css';
  import designIcons from '../design/tool-icons.json';
  import { RAIL_ICON_BODY, getDrawingToolIcon, type RailIconKey } from './lib/icons/drawing-tools';
  import { customToolType } from './custom-drawing-tools';
  import { setPositionToolPreferredDirection } from './drawing-tv-style';

  type Tool = { id: string | null; key: string; label: string; labelText: string; icon: string; shortcut: string; section: string };
  type Group = { id: string; label: string; railKey: RailIconKey; tools: Tool[]; sections: { title: string; tools: Tool[] }[] };
  type Prefs = {
    favorites: string[];
    lastUsed: Record<string, string>;
    visible?: boolean;
    position?: { x: number; y: number };
  };

  let {
    chart,
    groups: rawGroups,
    prefs = $bindable({ favorites: [], lastUsed: {} } as Prefs),
    onClear = () => {},
    onLockAll = (_on: boolean) => {},
    onHideAll = (_on: boolean) => {},
    modeOff = null,
    disabled = false
  }: {
    chart: any;
    groups: any[];
    prefs?: Prefs;
    onClear?: () => void;
    onLockAll?: (on: boolean) => void;
    onHideAll?: (on: boolean) => void;
    modeOff?: string | null;
    disabled?: boolean;
  } = $props();

  const DESIGN_GROUPS: Record<string, string> = {
    Lines: 'lines-channels-pitchforks', Fib: 'fibonacci-gann', Patterns: 'patterns-waves-harmonics',
    Forecasting: 'measurements', Shapes: 'brushes-arrows-shapes', Text: 'text'
  };
  const GROUP_TITLES: Record<string, string> = {
    'lines-channels-pitchforks': 'Lines & Channels',
    'fibonacci-gann': 'Fibonacci & Gann',
    'patterns-waves-harmonics': 'Patterns & Waves',
    measurements: 'Forecasting & Range',
    'brushes-arrows-shapes': 'Brushes & Shapes',
    text: 'Text & Notes',
    icons: 'Markers & Pins'
  };
  const RAIL_KEYS: Record<string, RailIconKey> = {
    'lines-channels-pitchforks': 'trend', 'fibonacci-gann': 'fib',
    'patterns-waves-harmonics': 'pattern', measurements: 'proj',
    'brushes-arrows-shapes': 'brush', text: 'text', icons: 'marker'
  };

  function plainLabel(label: string): string {
    return label.replace(/<[^>]*>/g, '').replace(/&amp;/g, '&').replace(/\?+$/, '').trim();
  }
  function labelKey(label: string): string {
    return plainLabel(label).replace(/&/g, ' and ').toLowerCase().replace(/[^a-z0-9]/g, '');
  }

  const NATIVE_ALIASES: Record<string, string> = {
    regressiontrend: 'regressionchannel', fibtimezone: 'fibtimezones',
    gannsquarefixed: 'gannsquare', cypherpattern: 'cypher',
    elliottimpulsewave12345: 'elliottimpulse', longposition: 'position',
    shortposition: 'position', pricerange: 'datepricerange', daterange: 'datepricerange',
    flagmark: 'flagmark', iconmarker: 'iconstamp'
  };

  const MARKER_GROUP_TOOLS: Array<{ id: string; label: string; section: string; iconKey: string }> = [
    { id: 'tv_pin', label: 'Chart pin', section: 'Markers', iconKey: 'pin' },
    { id: 'flagmark', label: 'Flag mark', section: 'Markers', iconKey: 'flagmark' },
    { id: 'arrowmarkup', label: 'Arrow mark up', section: 'Markers', iconKey: 'arrowmarkup' },
    { id: 'arrowmarkdown', label: 'Arrow mark down', section: 'Markers', iconKey: 'arrowmarkdown' },
    { id: 'signpost', label: 'Signpost', section: 'Markers', iconKey: 'signpost' },
    { id: 'pricelabel', label: 'Price label', section: 'Markers', iconKey: 'pricelabel' },
    { id: 'iconstamp', label: 'Symbol marker', section: 'Markers', iconKey: 'pin' },
  ];

  function buildGroups(gs: any[]): Group[] {
    const catalog = new Map<string, string[]>();
    const registeredIds = new Set<string>();
    for (const group of gs ?? []) for (const tool of group.tools ?? []) {
      const key = labelKey(tool.label);
      catalog.set(key, [...(catalog.get(key) ?? []), tool.type]);
      registeredIds.add(tool.type);
    }
    const built: Group[] = Object.entries(designIcons as Record<string, any[]>).map(([designGroup, entries]) => {
      const groupId = DESIGN_GROUPS[designGroup] ?? designGroup.toLowerCase();
      const railKey = RAIL_KEYS[groupId] ?? 'trend';
      const tools: Tool[] = entries.map((entry, index) => {
        const cleanText = plainLabel(entry.label);
        const key = labelKey(cleanText);
        const ids = catalog.get(key) ?? [];
        const resolvedId = ids.length === 1 ? ids[0] : ids.length ? ids[0] : NATIVE_ALIASES[key] ?? customToolType(cleanText) ?? null;
        return {
          id: resolvedId,
          key: `${designGroup}:${index}`,
          label: cleanText,
          labelText: cleanText,
          icon: getDrawingToolIcon(key, railKey),
          shortcut: entry.shortcut ?? '',
          section: entry.section
        };
      });
      const sections = [...new Set(tools.map((tool) => tool.section))].map((title) => ({
        title,
        tools: tools.filter((tool) => tool.section === title)
      }));
      return { id: groupId, label: GROUP_TITLES[groupId] ?? designGroup, railKey, tools, sections };
    });

    const markerTools: Tool[] = MARKER_GROUP_TOOLS
      .filter((item) => registeredIds.size === 0 || registeredIds.has(item.id) || item.id.startsWith('tv_'))
      .map((item, index) => ({
        id: item.id,
        key: `Markers:${index}`,
        label: item.label,
        labelText: item.label,
        icon: getDrawingToolIcon(item.iconKey, 'marker'),
        shortcut: '',
        section: item.section
      }));
    built.push({
      id: 'icons',
      label: GROUP_TITLES.icons,
      railKey: 'marker',
      tools: markerTools,
      sections: [{ title: 'Markers', tools: markerTools }]
    });
    return built;
  }

  const groups = $derived(buildGroups(rawGroups));
  const byId = $derived(new Map(groups.flatMap((g) => g.tools.filter((t) => t.id).map((t) => [t.id!, { tool: t, group: g }] as const))));
  const favTools = $derived((prefs.favorites ?? []).map((id) => byId.get(id)?.tool).filter((t): t is Tool => !!t));

  let active = $state<string | null>(null);
  let measure = $state(false);
  let stay = $state(false);
  let locked = $state(false);
  let hidden = $state(false);
  let openId = $state<string | null>(null);
  let root: HTMLElement;

  function sync() {
    active = chart.drawings.getTool();
  }

  $effect(() => {
    sync();
    const handler = ({ type }: { type: string | null }) => { sync(); active = type; };
    const off = chart.on?.('drawing:tool', handler);
    return () => (typeof off === 'function' ? off() : chart.off?.('drawing:tool', handler));
  });

  function toggleGroup(id: string) {
    openId = openId === id ? null : id;
  }

  function closeFlyout() {
    openId = null;
  }

  function leaveMeasure() {
    if (measure) {
      measure = false;
      chart.drawings.setMode(modeOff);
    }
  }

  function cursor() {
    leaveMeasure();
    chart.drawings.setTool(null);
    closeFlyout();
    sync();
  }

  function pick(t: Tool, g: Group) {
    if (!t.id) return;
    leaveMeasure();
    const lbl = t.labelText.toLowerCase();
    if (lbl.includes('short')) {
      setPositionToolPreferredDirection('short');
    } else if (lbl.includes('long')) {
      setPositionToolPreferredDirection('long');
    }
    chart.drawings.setTool(t.id);
    prefs = { ...prefs, lastUsed: { ...prefs.lastUsed, [g.id]: t.id } };
    closeFlyout();
    sync();
  }

  function toggleFav(id: string | null) {
    if (!id) return;
    const fav = prefs.favorites ?? [];
    prefs = { ...prefs, favorites: fav.includes(id) ? fav.filter((x) => x !== id) : [...fav, id], visible: true };
  }

  function toggleMeasure() {
    if (measure) return leaveMeasure();
    chart.drawings.setTool(null);
    chart.drawings.setMode('measure');
    measure = true;
    closeFlyout();
    sync();
  }

  function magnifier() {
    leaveMeasure();
    closeFlyout();
    chart.drawings.setTool(active === 'magnifier' ? null : 'magnifier');
    sync();
  }

  function toggleStay() {
    stay = !stay;
    chart.drawings.setStayMode(stay);
  }

  function toggleLock() {
    locked = !locked;
    onLockAll(locked);
  }

  function toggleHide() {
    hidden = !hidden;
    onHideAll(hidden);
  }

  const groupActive = (g: Group) => !!active && g.tools.some((t) => t.id === active);

  // favorites bar drag
  let drag: { dx: number; dy: number } | null = null;
  const pos = $derived(prefs.position ?? { x: 420, y: 12 });
  function gripDown(e: PointerEvent) {
    drag = { dx: e.clientX - pos.x, dy: e.clientY - pos.y };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  }
  function gripMove(e: PointerEvent) {
    if (drag) prefs = { ...prefs, position: { x: e.clientX - drag.dx, y: e.clientY - drag.dy } };
  }
  function gripUp() {
    drag = null;
  }

  function outside(e: PointerEvent) {
    if (openId && root && !root.contains(e.target as Node)) closeFlyout();
  }
</script>

<svelte:window onpointerdown={outside} onkeydown={(e) => e.key === 'Escape' && closeFlyout()} />

<div class="tr" class:tr-off={disabled} bind:this={root}>
  <div class="tr-rail" role="toolbar" aria-label="Drawing tools" aria-orientation="vertical">
    <button class="tr-btn" class:on={active === null && !measure} aria-label="Cursor" title="Cursor" aria-pressed={active === null && !measure} onclick={cursor}>
      <span class="tr-tile"><svg viewBox="0 0 24 24" aria-hidden="true">{@html RAIL_ICON_BODY.cursor}</svg></span>
    </button>

    {#each groups as g (g.id)}
      <button
        class="tr-btn"
        class:on={groupActive(g)}
        class:open={openId === g.id}
        disabled={!g.tools.length}
        aria-label={g.label}
        title={g.label}
        aria-haspopup="menu"
        aria-expanded={openId === g.id}
        onclick={() => g.tools.length && toggleGroup(g.id)}
      >
        <span class="tr-tile"><svg viewBox="0 0 24 24" aria-hidden="true">{@html RAIL_ICON_BODY[g.railKey]}</svg></span>
      </button>
    {/each}

    <div class="tr-div"></div>
    <button class="tr-btn" class:on={measure} aria-label="Measure" title="Measure" aria-pressed={measure} onclick={toggleMeasure}>
      <span class="tr-tile"><svg viewBox="0 0 24 24" aria-hidden="true">{@html RAIL_ICON_BODY.measure}</svg></span>
    </button>
    <button class="tr-btn" class:on={active === 'magnifier'} aria-label="Zoom in" title="Zoom in" aria-pressed={active === 'magnifier'} onclick={magnifier}>
      <span class="tr-tile"><svg viewBox="0 0 24 24" aria-hidden="true">{@html RAIL_ICON_BODY.magnifier}</svg></span>
    </button>

    <div class="tr-div"></div>
    <button class="tr-btn" class:on={stay} aria-label="Stay in drawing mode" title="Stay in drawing mode" aria-pressed={stay} onclick={toggleStay}>
      <span class="tr-tile"><svg viewBox="0 0 24 24" aria-hidden="true">{@html RAIL_ICON_BODY.stay}</svg></span>
    </button>
    <button class="tr-btn" class:on={locked} aria-label={locked ? 'Unlock all drawings' : 'Lock all drawings'} title={locked ? 'Unlock all drawings' : 'Lock all drawings'} aria-pressed={locked} onclick={toggleLock}>
      <span class="tr-tile"><svg viewBox="0 0 24 24" aria-hidden="true">{@html locked ? RAIL_ICON_BODY['lock-closed'] : RAIL_ICON_BODY.lock}</svg></span>
    </button>
    <button class="tr-btn" class:on={hidden} aria-label={hidden ? 'Show all drawings' : 'Hide all drawings'} title={hidden ? 'Show all drawings' : 'Hide all drawings'} aria-pressed={hidden} onclick={toggleHide}>
      <span class="tr-tile"><svg viewBox="0 0 24 24" aria-hidden="true">{@html hidden ? RAIL_ICON_BODY['eye-off'] : RAIL_ICON_BODY.eye}</svg></span>
    </button>

    <div class="tr-div"></div>
    <button class="tr-btn" aria-label="Remove drawings" title="Remove all drawings" onclick={onClear}>
      <span class="tr-tile"><svg viewBox="0 0 24 24" aria-hidden="true">{@html RAIL_ICON_BODY.trash}</svg></span>
    </button>
  </div>

  {#each groups as g (g.id)}
    {#if openId === g.id && !disabled}
      <div class="tr-fly" role="menu" aria-label={g.label}>
        <div class="tr-fly-body">
          {#each g.sections as s, secIdx (s.title)}
            {#if secIdx > 0}<div class="tr-sec-sep" role="separator"></div>{/if}
            <div class="tr-sec">
              {#if s.title}<div class="tr-hd">{s.title}</div>{/if}
              <div class="tr-list">
                {#each s.tools as t (t.key)}
                  <div class="tr-row" class:on={!!t.id && active === t.id} class:unavailable={!t.id}>
                    <button class="tr-pick" role="menuitem" disabled={!t.id} title={t.labelText} onclick={() => pick(t, g)}>
                      <span class="tr-ico">{@html t.icon}</span>
                      <span class="tr-lbl">{t.labelText}</span>
                      {#if t.shortcut}<span class="tr-key">{t.shortcut}</span>{/if}
                    </button>
                    <button
                      class="tr-star"
                      disabled={!t.id}
                      class:fav={!!t.id && prefs.favorites?.includes(t.id)}
                      aria-label="Favorite {t.labelText}"
                      aria-pressed={!!t.id && prefs.favorites?.includes(t.id)}
                      title={prefs.favorites?.includes(t.id ?? '') ? 'Remove favorite' : 'Pin to favorites'}
                      onclick={() => toggleFav(t.id)}
                    ></button>
                  </div>
                {/each}
              </div>
            </div>
          {/each}
        </div>
      </div>
    {/if}
  {/each}
</div>

{#if favTools.length && prefs.visible !== false}
  <div class="tr-favs" style="left:{pos.x}px;top:{pos.y}px" role="toolbar" aria-label="Favorite drawing tools">
    <div class="tr-grip" role="presentation" onpointerdown={gripDown} onpointermove={gripMove} onpointerup={gripUp}>
      <svg width="16" height="28" viewBox="0 0 16 28" aria-hidden="true" fill="currentColor"><circle cx="6" cy="9" r="1.1"/><circle cx="10" cy="9" r="1.1"/><circle cx="6" cy="14" r="1.1"/><circle cx="10" cy="14" r="1.1"/><circle cx="6" cy="19" r="1.1"/><circle cx="10" cy="19" r="1.1"/></svg>
    </div>
    {#each favTools as t (t.key)}
      <button class="tr-fv" class:on={active === t.id} aria-label={t.labelText} title={t.labelText} onclick={() => {
        if (!t.id) return;
        const lbl = t.labelText.toLowerCase();
        if (lbl.includes('short')) setPositionToolPreferredDirection('short');
        else if (lbl.includes('long')) setPositionToolPreferredDirection('long');
        chart.drawings.setTool(t.id);
      }}>
        {@html t.icon}
      </button>
    {/each}
  </div>
{/if}
