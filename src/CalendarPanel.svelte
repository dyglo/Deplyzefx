<script lang="ts">
  import { onMount } from 'svelte';
  import {
    CalendarDays,
    ChevronLeft,
    ChevronRight,
    Clock,
    RefreshCw,
    SlidersHorizontal,
    Star,
    X,
  } from 'lucide-svelte';

  export interface CalendarEventItem {
    id: string;
    eventId: string | null;
    title: string;
    currency: string;
    countryName: string;
    date: string;
    timestamp: number;
    impact: 'High' | 'Medium' | 'Low' | 'Holiday';
    actual: string | null;
    forecast: string | null;
    previous: string | null;
    period: string | null;
    category: 'Economic' | 'Holidays';
    source: 'jblanked' | 'forexfactory';
  }

  interface HistoryPoint {
    date: string;
    label: string;
    actual: number | null;
    forecast: number | null;
    previous: number | null;
    actualText: string | null;
    forecastText: string | null;
  }

  let {
    timezone = 'Africa/Nairobi',
    clock = new Date(),
    onSelectMarket,
    onClose,
  }: {
    timezone?: string;
    clock?: Date;
    onSelectMarket?: (provider: string, symbol: string) => void;
    onClose: () => void;
  } = $props();

  let events = $state<CalendarEventItem[]>([]);
  let loading = $state(true);
  let error = $state('');
  let categoryTab = $state<'Economic' | 'High Impact' | 'Holidays'>('Economic');
  let filterOpen = $state(false);
  let selectedCurrency = $state('ALL');
  let selectedImpact = $state<'all' | 'High' | 'Medium' | 'Low'>('all');
  let selectedDayKey = $state(dayKeyInTz(Date.now()));
  let weekOffset = $state(0);
  let selectedEvent = $state<CalendarEventItem | null>(null);
  let historyPoints = $state<HistoryPoint[]>([]);
  let historyLoading = $state(false);
  let historyNote = $state<string | null>(null);
  let hoveredBarIndex = $state<number | null>(null);

  const CURRENCIES = ['ALL', 'USD', 'EUR', 'GBP', 'JPY', 'AUD', 'CAD', 'NZD', 'CHF', 'CNY'];

  function dayKeyInTz(ms: number): string {
    try {
      const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: timezone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).formatToParts(new Date(ms));
      const y = parts.find((p) => p.type === 'year')?.value ?? '2026';
      const m = parts.find((p) => p.type === 'month')?.value ?? '01';
      const d = parts.find((p) => p.type === 'day')?.value ?? '01';
      return `${y}-${m}-${d}`;
    } catch {
      return new Date(ms).toISOString().slice(0, 10);
    }
  }

  function formatTimeInTz(ms: number): string {
    try {
      return new Intl.DateTimeFormat('en-US', {
        timeZone: timezone,
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      }).format(new Date(ms));
    } catch {
      return new Date(ms).toISOString().slice(11, 16);
    }
  }

  function formatDayHeading(dayKey: string): string {
    const [y, m, d] = dayKey.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
    return dt.toLocaleDateString('en-US', {
      weekday: 'long',
      month: 'short',
      day: 'numeric',
      timeZone: 'UTC',
    });
  }

  function formatShortDay(dayKey: string): string {
    const [y, m, d] = dayKey.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
    return dt.toLocaleDateString('en-US', {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      timeZone: 'UTC',
    });
  }

  const todayKey = $derived(dayKeyInTz(clock.getTime()));

  const stripDays = $derived.by(() => {
    const [ty, tm, td] = todayKey.split('-').map(Number);
    const anchor = new Date(Date.UTC(ty, tm - 1, td + weekOffset * 7, 12, 0, 0));
    const dow = anchor.getUTCDay(); // 0=Sun
    const sunday = new Date(anchor.getTime() - dow * 86_400_000);
    return Array.from({ length: 7 }, (_, i) => {
      const dt = new Date(sunday.getTime() + i * 86_400_000);
      const key = dt.toISOString().slice(0, 10);
      const weekday = dt.toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' });
      const dayNum = dt.getUTCDate();
      const dayEvents = events.filter((e) => dayKeyInTz(e.timestamp) === key);
      const hasHigh = dayEvents.some((e) => e.impact === 'High');
      return { key, weekday, dayNum, count: dayEvents.length, hasHigh };
    });
  });

  const stripMonthLabel = $derived.by(() => {
    const mid = stripDays[3]?.key ?? todayKey;
    const [y, m, d] = mid.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, d, 12, 0, 0)).toLocaleDateString('en-US', {
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC',
    });
  });

  const filteredDayEvents = $derived.by(() => {
    return events.filter((e) => {
      if (dayKeyInTz(e.timestamp) !== selectedDayKey) return false;
      if (categoryTab === 'Holidays' && e.category !== 'Holidays') return false;
      if (categoryTab === 'Economic' && e.category === 'Holidays') return false;
      if (categoryTab === 'High Impact' && e.impact !== 'High') return false;
      if (selectedCurrency !== 'ALL' && e.currency !== selectedCurrency) return false;
      if (selectedImpact !== 'all' && e.impact !== selectedImpact) return false;
      return true;
    });
  });

  async function loadCalendar() {
    loading = true;
    error = '';
    try {
      const res = await fetch('/api/calendar', { cache: 'no-store' });
      const data = (await res.json()) as {
        events?: CalendarEventItem[];
        error?: { message?: string };
      };
      if (!res.ok) {
        throw new Error(data.error?.message || `Calendar request failed (HTTP ${res.status})`);
      }
      events = Array.isArray(data.events) ? data.events : [];
    } catch (err) {
      error = err instanceof Error ? err.message : 'Unable to load economic calendar.';
    } finally {
      loading = false;
    }
  }

  onMount(() => {
    void loadCalendar();
  });

  function jumpToToday() {
    weekOffset = 0;
    selectedDayKey = todayKey;
  }

  function shiftWeek(dir: -1 | 1) {
    weekOffset += dir;
    const nextStrip = stripDays;
    if (nextStrip.length > 0) {
      selectedDayKey = nextStrip[dir > 0 ? 1 : 5]?.key ?? nextStrip[0].key;
    }
  }

  async function openEventDetail(item: CalendarEventItem) {
    selectedEvent = item;
    historyPoints = [];
    historyNote = null;
    hoveredBarIndex = null;
    if (item.eventId) {
      historyLoading = true;
      try {
        const res = await fetch(`/api/calendar?action=history&id=${encodeURIComponent(item.eventId)}`);
        if (res.ok) {
          const data = (await res.json()) as { history?: HistoryPoint[]; note?: string | null };
          historyPoints = Array.isArray(data.history) ? data.history : [];
          historyNote = data.note ?? null;
        }
      } catch {
        // Fallback to current vs prior bars
      } finally {
        historyLoading = false;
      }
    }
  }

  function parseNum(v: string | null): number | null {
    if (!v) return null;
    const m = /-?\d+(?:\.\d+)?/.exec(v.replace(/,/g, ''));
    return m ? Number(m[0]) : null;
  }

  function actualTone(ev: CalendarEventItem): 'up' | 'down' | '' {
    const a = parseNum(ev.actual);
    if (a === null) return '';
    const ref = parseNum(ev.forecast) ?? parseNum(ev.previous);
    if (ref === null || a === ref) return '';
    return a > ref ? 'up' : 'down';
  }

  function describeEvent(ev: CalendarEventItem): { headline: string; body: string } {
    const t = ev.title.toLowerCase();
    if (t.includes('cpi') || t.includes('consumer price')) {
      return {
        headline: 'Primary gauge of consumer inflation and household purchasing power.',
        body: 'Hotter-than-expected CPI prints typically boost central bank hawkishness, strengthening the domestic currency and pressuring Gold.',
      };
    }
    if (t.includes('ppi') || t.includes('producer price')) {
      return {
        headline: 'Prices businesses receive for their goods, an early read on inflation in the pipeline.',
        body: 'Rising producer prices often feed through to consumer inflation later, influencing rate expectations and bond yields.',
      };
    }
    if (t.includes('interest rate') || t.includes('rate statement') || t.includes('fomc') || t.includes('monetary policy')) {
      return {
        headline: 'Central bank benchmark policy rate decision and forward rate guidance.',
        body: 'Rate surprises and guidance shifts drive immediate repricing across FX pairs, Treasury yields, and Gold Spot.',
      };
    }
    if (t.includes('non-farm') || t.includes('nonfarm') || t.includes('payroll') || t.includes('employment') || t.includes('unemployment')) {
      return {
        headline: 'Key measure of labor market momentum and wage pressure.',
        body: 'Stronger job growth supports hawkish monetary policy and currency strength, while softer prints increase rate-cut odds.',
      };
    }
    if (t.includes('gdp')) {
      return {
        headline: 'Broadest measure of total economic output and growth momentum.',
        body: 'Upward revisions signal economic resilience and higher yield support; contractions weigh on domestic risk assets.',
      };
    }
    if (t.includes('pmi') || t.includes('manufacturing') || t.includes('services')) {
      return {
        headline: 'Leading diffusion index of purchasing manager business activity.',
        body: 'Readings above 50 indicate sector expansion while prints below 50 signal contraction, making PMI an early macro turning-point indicator.',
      };
    }
    if (t.includes('retail sales')) {
      return {
        headline: 'Direct read on consumer spending, the largest engine of GDP growth.',
        body: 'Strong retail demand supports growth and inflation expectations, lifting yields and domestic currency demand.',
      };
    }
    if (t.includes('trade balance') || t.includes('export') || t.includes('import')) {
      return {
        headline: 'Net balance of cross-border goods and services flows.',
        body: 'Sustained trade surpluses generate structural demand for the domestic currency over time.',
      };
    }
    return {
      headline: `Scheduled ${ev.countryName} macroeconomic release tracked by institutional FX desks.`,
      body: `Deviations between the Actual release and consensus Forecast can trigger short-term repricing across ${ev.currency} pairs and correlated metals.`,
    };
  }

  function relatedMarkets(currency: string): Array<{ label: string; provider: string; symbol: string }> {
    switch (currency) {
      case 'USD':
        return [
          { label: 'XAUUSD', provider: 'oanda', symbol: 'XAU_USD' },
          { label: 'EURUSD', provider: 'oanda', symbol: 'EUR_USD' },
          { label: 'GBPUSD', provider: 'oanda', symbol: 'GBP_USD' },
          { label: 'USDJPY', provider: 'oanda', symbol: 'USD_JPY' },
        ];
      case 'EUR':
        return [
          { label: 'EURUSD', provider: 'oanda', symbol: 'EUR_USD' },
          { label: 'XAUUSD', provider: 'oanda', symbol: 'XAU_USD' },
          { label: 'GBPUSD', provider: 'oanda', symbol: 'GBP_USD' },
        ];
      case 'GBP':
        return [
          { label: 'GBPUSD', provider: 'oanda', symbol: 'GBP_USD' },
          { label: 'EURUSD', provider: 'oanda', symbol: 'EUR_USD' },
        ];
      case 'JPY':
        return [
          { label: 'USDJPY', provider: 'oanda', symbol: 'USD_JPY' },
          { label: 'XAUUSD', provider: 'oanda', symbol: 'XAU_USD' },
        ];
      case 'AUD':
        return [
          { label: 'AUDUSD', provider: 'oanda', symbol: 'AUD_USD' },
          { label: 'XAUUSD', provider: 'oanda', symbol: 'XAU_USD' },
        ];
      case 'CAD':
        return [
          { label: 'USDCAD', provider: 'oanda', symbol: 'USD_CAD' },
          { label: 'XAUUSD', provider: 'oanda', symbol: 'XAU_USD' },
        ];
      default:
        return [
          { label: 'XAUUSD', provider: 'oanda', symbol: 'XAU_USD' },
          { label: 'EURUSD', provider: 'oanda', symbol: 'EUR_USD' },
        ];
    }
  }

  const chartSeries = $derived.by(() => {
    if (historyPoints.length > 0) return historyPoints;
    if (!selectedEvent) return [];
    const pts: HistoryPoint[] = [];
    const priorVal = parseNum(selectedEvent.previous);
    const forecastVal = parseNum(selectedEvent.forecast);
    const actualVal = parseNum(selectedEvent.actual);
    if (priorVal !== null) {
      pts.push({
        date: 'prior',
        label: 'Prior',
        actual: priorVal,
        forecast: null,
        previous: null,
        actualText: selectedEvent.previous,
        forecastText: null,
      });
    }
    if (actualVal !== null || forecastVal !== null) {
      pts.push({
        date: selectedEvent.date,
        label: selectedEvent.period || 'Current',
        actual: actualVal ?? forecastVal,
        forecast: forecastVal,
        previous: priorVal,
        actualText: selectedEvent.actual ?? selectedEvent.forecast,
        forecastText: selectedEvent.forecast,
      });
    }
    return pts;
  });

  const chartBounds = $derived.by(() => {
    const vals: number[] = [];
    for (const p of chartSeries) {
      if (p.actual !== null) vals.push(p.actual);
      if (p.forecast !== null) vals.push(p.forecast);
    }
    if (!vals.length) return { min: 0, max: 10 };
    const lo = Math.min(0, ...vals);
    const hi = Math.max(0.01, ...vals);
    const pad = Math.max((hi - lo) * 0.18, 0.5);
    return { min: lo < 0 ? lo - pad : 0, max: hi + pad };
  });

  function barY(val: number): number {
    const span = Math.max(0.0001, chartBounds.max - chartBounds.min);
    const ratio = (val - chartBounds.min) / span;
    return 112 - ratio * 96;
  }

  function flagSvgUri(currency: string): string {
    const c = currency.toUpperCase();
    let body = `<circle cx="12" cy="12" r="12" fill="#253047"/><text x="12" y="15.5" text-anchor="middle" fill="#e6e8ee" font-family="Inter,sans-serif" font-size="8.5" font-weight="700">${c.slice(0, 2)}</text>`;
    if (c === 'USD') {
      body = `<clipPath id="fc"><circle cx="12" cy="12" r="12"/></clipPath><g clip-path="url(#fc)"><rect width="24" height="24" fill="#b22234"/><path d="M0 3.5h24M0 7.5h24M0 11.5h24M0 15.5h24M0 19.5h24" stroke="#fff" stroke-width="2"/><rect width="11.5" height="12" fill="#3c3b6e"/></g>`;
    } else if (c === 'EUR') {
      body = `<circle cx="12" cy="12" r="12" fill="#003399"/><circle cx="12" cy="12" r="6" fill="none" stroke="#ffcc00" stroke-width="1.8" stroke-dasharray="1.4 3.3"/>`;
    } else if (c === 'GBP') {
      body = `<clipPath id="fc"><circle cx="12" cy="12" r="12"/></clipPath><g clip-path="url(#fc)"><rect width="24" height="24" fill="#012169"/><path d="M0 0l24 24M24 0L0 24" stroke="#fff" stroke-width="4"/><path d="M0 0l24 24M24 0L0 24" stroke="#c8102e" stroke-width="2"/><path d="M12 0v24M0 12h24" stroke="#fff" stroke-width="6"/><path d="M12 0v24M0 12h24" stroke="#c8102e" stroke-width="3.5"/></g>`;
    } else if (c === 'JPY') {
      body = `<circle cx="12" cy="12" r="12" fill="#f5f5f7"/><circle cx="12" cy="12" r="5.2" fill="#bc002d"/>`;
    } else if (c === 'AUD' || c === 'NZD') {
      body = `<clipPath id="fc"><circle cx="12" cy="12" r="12"/></clipPath><g clip-path="url(#fc)"><rect width="24" height="24" fill="#012169"/><rect width="12" height="11" fill="#012169"/><path d="M6 0v11M0 5.5h12" stroke="#fff" stroke-width="2.5"/><path d="M6 0v11M0 5.5h12" stroke="#c8102e" stroke-width="1.3"/><circle cx="17.5" cy="9" r="1.4" fill="${c === 'NZD' ? '#ef4444' : '#ffffff'}"/><circle cx="17.5" cy="16.5" r="1.6" fill="${c === 'NZD' ? '#ef4444' : '#ffffff'}"/></g>`;
    } else if (c === 'CAD') {
      body = `<clipPath id="fc"><circle cx="12" cy="12" r="12"/></clipPath><g clip-path="url(#fc)"><rect width="24" height="24" fill="#ffffff"/><rect width="6.5" height="24" fill="#d80621"/><rect x="17.5" width="6.5" height="24" fill="#d80621"/><path d="M12 6.5l1.5 3.5 2.5-.5-1.4 2.5 1.4 1.2-3 .5V17h-2v-3.3l-3-.5 1.4-1.2-1.4-2.5 2.5.5z" fill="#d80621"/></g>`;
    } else if (c === 'CHF') {
      body = `<circle cx="12" cy="12" r="12" fill="#d52b1e"/><path d="M12 6v12M6 12h12" stroke="#ffffff" stroke-width="3.6"/>`;
    } else if (c === 'CNY' || c === 'CNH') {
      body = `<circle cx="12" cy="12" r="12" fill="#de2910"/><circle cx="8" cy="8.5" r="2.6" fill="#ffde00"/><circle cx="13" cy="6" r="0.9" fill="#ffde00"/><circle cx="14.5" cy="8.5" r="0.9" fill="#ffde00"/><circle cx="13.5" cy="11.2" r="0.9" fill="#ffde00"/>`;
    } else if (c === 'BRL') {
      body = `<circle cx="12" cy="12" r="12" fill="#009c3b"/><polygon points="12,4 21,12 12,20 3,12" fill="#ffdf00"/><circle cx="12" cy="12" r="4" fill="#002776"/>`;
    }
    return `data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">${body}</svg>`)}`;
  }

  const footerClockText = $derived.by(() => {
    try {
      const time = new Intl.DateTimeFormat('en-US', {
        timeZone: timezone,
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      }).format(clock);
      const city = timezone.split('/').pop()?.replace(/_/g, ' ') ?? timezone;
      return `${time} ${city}`;
    } catch {
      return clock.toISOString().slice(11, 16);
    }
  });
</script>

<aside class="cal-panel" aria-label="Economic Calendar">
  <header class="cal-head">
    <div class="cal-head-left">
      <CalendarDays size={14} />
      <strong>Calendar</strong>
    </div>
    <div class="cal-head-actions">
      <button type="button" class="cal-icon-btn" title="Refresh calendar" aria-label="Refresh calendar" onclick={() => void loadCalendar()}>
        <RefreshCw size={13} class={loading ? 'spinning' : ''} />
      </button>
      <button type="button" class="cal-icon-btn" title="Close calendar" aria-label="Close calendar" onclick={onClose}>
        <X size={15} />
      </button>
    </div>
  </header>

  {#if selectedEvent}
    {@const ev = selectedEvent}
    {@const info = describeEvent(ev)}
    {@const isReleased = ev.actual !== null || ev.timestamp < clock.getTime()}
    <div class="cal-detail-nav">
      <button type="button" class="cal-back-btn" onclick={() => (selectedEvent = null)}>
        <ChevronLeft size={14} />
        <span>Back</span>
      </button>
    </div>

    <div class="cal-detail-body">
      <div class="cal-detail-header">
        <img class="cal-detail-flag" src={flagSvgUri(ev.currency)} alt={ev.currency} width="26" height="26" />
        <div class="cal-detail-title-col">
          <div class="cal-detail-title-row">
            <strong>{ev.title}</strong>
            <span class="cal-status-pill" class:released={isReleased}>{isReleased ? 'Released' : 'Upcoming'}</span>
          </div>
          <small>{ev.countryName} · {formatShortDay(dayKeyInTz(ev.timestamp))} · {formatTimeInTz(ev.timestamp)}</small>
        </div>
      </div>

      <div class="cal-detail-metrics-box">
        <div class="cal-dm-cell">
          <span>Actual</span>
          <strong class={actualTone(ev)}>{ev.actual ?? '—'}</strong>
        </div>
        <div class="cal-dm-cell">
          <span>Forecast</span>
          <strong>{ev.forecast ?? '—'}</strong>
        </div>
        <div class="cal-dm-cell">
          <span>Prior</span>
          <strong>{ev.previous ?? '—'}</strong>
        </div>
      </div>

      <section class="cal-detail-section">
        <h3>ABOUT THIS EVENT</h3>
        <p class="cal-about-lead">{info.headline}</p>
        <p class="cal-about-sub">{info.body}</p>
      </section>

      <section class="cal-detail-section">
        <div class="cal-chart-hd">
          <h3>{historyPoints.length > 0 ? 'LAST 12 RELEASES' : 'RELEASE COMPARISON'}</h3>
          {#if hoveredBarIndex !== null && chartSeries[hoveredBarIndex]}
            {@const hp = chartSeries[hoveredBarIndex]}
            <span class="cal-hover-readout">
              {hp.label}: {hp.actualText ?? hp.actual ?? '—'}{hp.forecastText ? ` vs ${hp.forecastText}` : ''}
            </span>
          {/if}
        </div>

        {#if historyLoading}
          <div class="cal-chart-empty">Loading release history…</div>
        {:else if chartSeries.length > 0}
          <div class="cal-bar-chart">
            <svg viewBox="0 0 300 132" width="100%" height="132" role="img" aria-label="Release comparison chart">
              <line x1="28" y1="16" x2="294" y2="16" stroke="#1f232e" stroke-dasharray="2 3" />
              <line x1="28" y1="64" x2="294" y2="64" stroke="#1f232e" stroke-dasharray="2 3" />
              <line x1="28" y1="112" x2="294" y2="112" stroke="#262a36" />
              <text x="24" y="19" text-anchor="end" fill="#6f7482" font-size="8">{chartBounds.max.toFixed(1)}</text>
              <text x="24" y="67" text-anchor="end" fill="#6f7482" font-size="8">{((chartBounds.max + chartBounds.min) / 2).toFixed(1)}</text>
              <text x="24" y="115" text-anchor="end" fill="#6f7482" font-size="8">{chartBounds.min.toFixed(1)}</text>

              {#each chartSeries as pt, idx}
                {@const slotW = (262 / Math.max(chartSeries.length, 4))}
                {@const barW = Math.min(26, Math.max(10, slotW * 0.54))}
                {@const cx = 32 + slotW * idx + slotW / 2}
                {@const baseLineY = barY(0)}
                {#if pt.actual !== null}
                  {@const yVal = barY(pt.actual)}
                  {@const rectY = Math.min(yVal, baseLineY)}
                  {@const rectH = Math.max(3, Math.abs(baseLineY - yVal))}
                  <!-- svelte-ignore a11y_no_static_element_interactions -->
                  <g
                    onmouseenter={() => (hoveredBarIndex = idx)}
                    onmouseleave={() => (hoveredBarIndex = null)}
                  >
                    <rect
                      x={cx - barW / 2}
                      y={rectY}
                      width={barW}
                      height={rectH}
                      rx="2.5"
                      fill={idx === chartSeries.length - 1 ? '#2962ff' : '#26438f'}
                      opacity={hoveredBarIndex === null || hoveredBarIndex === idx ? 1 : 0.6}
                    />
                    {#if pt.forecast !== null}
                      {@const fy = barY(pt.forecast)}
                      <line
                        x1={cx - barW / 2 - 2}
                        y1={fy}
                        x2={cx + barW / 2 + 2}
                        y2={fy}
                        stroke="#e5e8f0"
                        stroke-width="1.8"
                        stroke-linecap="round"
                      />
                    {/if}
                    <text x={cx} y="126" text-anchor="middle" fill="#7d8290" font-size="8.5">{pt.label}</text>
                  </g>
                {/if}
              {/each}
            </svg>
            <div class="cal-chart-legend">
              <span><i class="leg-actual"></i> Actual</span>
              <span><i class="leg-forecast"></i> Forecast</span>
              <span class="cal-hover-hint">Hover for readings</span>
            </div>
          </div>
        {:else}
          <div class="cal-chart-empty">No numeric print data for this release.</div>
        {/if}
        {#if historyNote}
          <p class="cal-history-note">{historyNote}</p>
        {/if}
      </section>

      <div class="cal-meta-table">
        <div><span>Period</span><strong>{ev.period ?? '—'}</strong></div>
        <div>
          <span>Impact</span>
          <strong class={`imp-txt-${ev.impact.toLowerCase()}`}>{ev.impact}</strong>
        </div>
        <div><span>Currency</span><strong>{ev.currency}</strong></div>
      </div>

      <section class="cal-detail-section">
        <h3>MARKETS IT MOVES</h3>
        <div class="cal-market-chips">
          {#each relatedMarkets(ev.currency) as m}
            <button
              type="button"
              class="cal-market-chip"
              onclick={() => onSelectMarket?.(m.provider, m.symbol)}
            >
              {m.label}
            </button>
          {/each}
        </div>
      </section>
    </div>
  {:else}
    <!-- Top Segmented Tabs + Filter Button -->
    <div class="cal-tabs-row">
      <div class="cal-seg" role="tablist" aria-label="Calendar category">
        {#each ['Economic', 'High Impact', 'Holidays'] as item}
          <button
            type="button"
            role="tab"
            aria-selected={categoryTab === item}
            class:active={categoryTab === item}
            onclick={() => (categoryTab = item as 'Economic' | 'High Impact' | 'Holidays')}
          >
            {item}
          </button>
        {/each}
      </div>
      <button
        type="button"
        class="cal-filter-btn"
        class:active={filterOpen || selectedCurrency !== 'ALL' || selectedImpact !== 'all'}
        title="Filter by currency or impact"
        aria-label="Filter calendar"
        onclick={() => (filterOpen = !filterOpen)}
      >
        <SlidersHorizontal size={13} />
      </button>
    </div>

    {#if filterOpen}
      <div class="cal-filter-drawer">
        <div class="cal-filter-row">
          <span>Impact</span>
          <div class="cal-chips">
            {#each ['all', 'High', 'Medium', 'Low'] as imp}
              <button
                type="button"
                class:active={selectedImpact === imp}
                onclick={() => (selectedImpact = imp as 'all' | 'High' | 'Medium' | 'Low')}
              >
                {imp === 'all' ? 'All' : imp}
              </button>
            {/each}
          </div>
        </div>
        <div class="cal-filter-row">
          <span>Currency</span>
          <div class="cal-chips">
            {#each CURRENCIES as cur}
              <button
                type="button"
                class:active={selectedCurrency === cur}
                onclick={() => (selectedCurrency = cur)}
              >
                {cur === 'ALL' ? 'All' : cur}
              </button>
            {/each}
          </div>
        </div>
      </div>
    {/if}

    <!-- Month + Today + Arrows -->
    <div class="cal-month-row">
      <span class="cal-month-label">{stripMonthLabel}</span>
      <div class="cal-month-controls">
        <button type="button" class="cal-today-btn" onclick={jumpToToday}>Today</button>
        <button type="button" class="cal-nav-btn" aria-label="Previous week" onclick={() => shiftWeek(-1)}>
          <ChevronLeft size={14} />
        </button>
        <button type="button" class="cal-nav-btn" aria-label="Next week" onclick={() => shiftWeek(1)}>
          <ChevronRight size={14} />
        </button>
      </div>
    </div>

    <!-- Horizontal 7-Day Date Strip -->
    <div class="cal-day-strip" role="tablist" aria-label="Select calendar date">
      {#each stripDays as day (day.key)}
        <button
          type="button"
          role="tab"
          aria-selected={selectedDayKey === day.key}
          class="cal-day-cell"
          class:selected={selectedDayKey === day.key}
          class:is-today={day.key === todayKey}
          onclick={() => (selectedDayKey = day.key)}
        >
          <span class="cal-day-name">{day.weekday}</span>
          <strong class="cal-day-num">{day.dayNum}</strong>
          <span
            class="cal-day-dot"
            class:has-events={day.count > 0}
            class:has-high={day.hasHigh}
          ></span>
        </button>
      {/each}
    </div>

    <!-- Active Day Header -->
    <div class="cal-day-header">
      <div class="cal-day-header-left">
        <strong>{formatDayHeading(selectedDayKey)}</strong>
        {#if selectedDayKey === todayKey}
          <span class="cal-today-pill">Today</span>
        {/if}
      </div>
      <span class="cal-day-count">{filteredDayEvents.length} {filteredDayEvents.length === 1 ? 'event' : 'events'}</span>
    </div>

    <!-- Events Feed -->
    <div class="cal-feed">
      {#if loading && events.length === 0}
        <div class="cal-state">Loading economic calendar…</div>
      {:else if error && events.length === 0}
        <div class="cal-state cal-state-err">
          <span>{error}</span>
          <button type="button" onclick={() => void loadCalendar()}>Retry</button>
        </div>
      {:else if filteredDayEvents.length === 0}
        <div class="cal-state">
          No {categoryTab.toLowerCase()} events scheduled for {formatShortDay(selectedDayKey)}.
        </div>
      {:else}
        {#each filteredDayEvents as ev (ev.id)}
          <button type="button" class="cal-event-card" onclick={() => void openEventDetail(ev)}>
            <div class="cal-event-time">{formatTimeInTz(ev.timestamp)}</div>
            <div class="cal-event-content">
              <div class="cal-event-top">
                <img class="cal-flag" src={flagSvgUri(ev.currency)} alt={ev.currency} width="16" height="16" />
                <span class="cal-event-title">
                  <strong>{ev.title}</strong>
                  {#if ev.period}<small>{ev.period}</small>{/if}
                </span>
                {#if ev.impact === 'High'}
                  <span class="cal-impact-badge imp-high">High</span>
                {:else if ev.impact === 'Medium'}
                  <span class="cal-impact-badge imp-med">Medium</span>
                {:else if ev.impact === 'Holiday'}
                  <span class="cal-impact-badge imp-hol">Holiday</span>
                {:else}
                  <span class="cal-impact-star" title="Low impact"><Star size={11} fill="currentColor" /></span>
                {/if}
              </div>

              {#if ev.impact !== 'Holiday'}
                <div class="cal-metrics">
                  <div class="cal-metric-col">
                    <span>ACTUAL</span>
                    <strong class={actualTone(ev)}>{ev.actual ?? '—'}</strong>
                  </div>
                  <div class="cal-metric-col">
                    <span>FORECAST</span>
                    <strong>{ev.forecast ?? '—'}</strong>
                  </div>
                  <div class="cal-metric-col">
                    <span>PRIOR</span>
                    <strong>{ev.previous ?? '—'}</strong>
                  </div>
                </div>
              {/if}
            </div>
          </button>
        {/each}
      {/if}
    </div>
  {/if}

  <footer class="cal-footer">
    <Clock size={12} />
    <span>{footerClockText}</span>
  </footer>
</aside>

<style>
  .cal-panel {
    width: 344px;
    min-width: 290px;
    max-width: 420px;
    height: 100%;
    display: flex;
    flex-direction: column;
    background: #101114;
    border-left: 1px solid #22252d;
    color: #d1d4dc;
    font-family: inherit;
  }
  .cal-head {
    height: 44px; flex: none; display: flex; align-items: center; justify-content: space-between;
    padding: 0 10px 0 14px; border-bottom: 1px solid #1e2128;
  }
  .cal-head-left { display: flex; align-items: center; gap: 8px; font-size: 13px; color: #f0f1f4; }
  .cal-head-actions { display: flex; align-items: center; gap: 2px; }
  .cal-icon-btn {
    width: 28px; height: 28px; display: grid; place-items: center; border-radius: 6px; color: #8a8f98;
  }
  .cal-icon-btn:hover { background: #1c202a; color: #ffffff; }

  .cal-tabs-row {
    flex: none; display: flex; align-items: center; gap: 6px; padding: 10px 12px 8px;
  }
  .cal-seg {
    flex: 1; display: grid; grid-template-columns: repeat(3, 1fr); gap: 2px; padding: 3px;
    background: #14161c; border: 1px solid #22252f; border-radius: 7px;
  }
  .cal-seg button {
    height: 26px; font-size: 11px; font-weight: 500; color: #8a8f98; border-radius: 5px;
    white-space: nowrap;
  }
  .cal-seg button:hover { color: #e2e4ea; }
  .cal-seg button.active { background: #222632; color: #ffffff; font-weight: 600; }
  .cal-filter-btn {
    width: 32px; height: 32px; flex: none; display: grid; place-items: center;
    background: #14161c; border: 1px solid #22252f; border-radius: 7px; color: #8a8f98;
  }
  .cal-filter-btn:hover, .cal-filter-btn.active { border-color: #BE5334; color: #ffffff; }

  .cal-filter-drawer {
    flex: none; display: flex; flex-direction: column; gap: 8px;
    padding: 8px 12px 10px; border-bottom: 1px solid #1e2128; background: #0e1014;
  }
  .cal-filter-row { display: flex; flex-direction: column; gap: 5px; }
  .cal-filter-row > span { font-size: 9.5px; text-transform: uppercase; letter-spacing: 0.5px; color: #787d8a; }
  .cal-chips { display: flex; flex-wrap: wrap; gap: 4px; }
  .cal-chips button {
    height: 22px; padding: 0 7px; border-radius: 4px; background: #161922; border: 1px solid #242834;
    font-size: 10px; color: #9a9ea9;
  }
  .cal-chips button:hover { color: #ffffff; border-color: #3a3f4e; }
  .cal-chips button.active { background: #BE5334; border-color: #BE5334; color: #ffffff; font-weight: 600; }

  .cal-month-row {
    flex: none; display: flex; align-items: center; justify-content: space-between;
    padding: 4px 12px 8px;
  }
  .cal-month-label { font-size: 12px; font-weight: 500; color: #9a9fa9; }
  .cal-month-controls { display: flex; align-items: center; gap: 4px; }
  .cal-today-btn {
    height: 26px; padding: 0 10px; border-radius: 6px; border: 1px solid #2a2e3a;
    background: #15171e; color: #d4d6dc; font-size: 11px; font-weight: 500;
  }
  .cal-today-btn:hover { background: #1f232e; color: #ffffff; }
  .cal-nav-btn {
    width: 26px; height: 26px; display: grid; place-items: center; border-radius: 6px; color: #8a8f98;
  }
  .cal-nav-btn:hover { background: #1c202a; color: #ffffff; }

  .cal-day-strip {
    flex: none; display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 3px;
    padding: 0 10px 10px; border-bottom: 1px solid #1e2128;
  }
  .cal-day-cell {
    display: flex; flex-direction: column; align-items: center; gap: 3px; padding: 6px 2px 5px;
    border-radius: 7px; border: 1px solid transparent; color: #8a8f98;
  }
  .cal-day-cell:hover { background: #161921; color: #e2e4ea; }
  .cal-day-cell.selected { background: #1a1f2d; border-color: #2f384e; color: #ffffff; }
  .cal-day-name { font-size: 9.5px; color: #787d8a; }
  .cal-day-num { font-size: 12px; font-weight: 600; color: inherit; }
  .cal-day-dot { width: 4px; height: 4px; border-radius: 50%; background: transparent; }
  .cal-day-dot.has-events { background: #3898ff; }
  .cal-day-dot.has-high { background: #f23645; }

  .cal-day-header {
    flex: none; display: flex; align-items: center; justify-content: space-between;
    padding: 10px 12px 9px; border-bottom: 1px solid #1e2128; background: #121419;
  }
  .cal-day-header-left { display: flex; align-items: center; gap: 8px; }
  .cal-day-header-left strong { font-size: 12.5px; font-weight: 600; color: #f0f1f4; }
  .cal-today-pill {
    font-size: 9.5px; font-weight: 600; padding: 2px 7px; border-radius: 4px;
    background: #2962ff; color: #ffffff;
  }
  .cal-day-count { font-size: 11px; color: #7e8390; }

  .cal-feed {
    flex: 1; min-height: 0; overflow-y: auto; scrollbar-width: thin; scrollbar-color: #2c303a transparent;
  }
  .cal-event-card {
    width: 100%; display: grid; grid-template-columns: 42px minmax(0, 1fr); gap: 8px; align-items: start;
    padding: 11px 12px; border-bottom: 1px solid #1a1d24; text-align: left; border-radius: 0;
  }
  .cal-event-card:hover { background: #151820; }
  .cal-event-time {
    font-size: 11px; font-family: "Roboto Mono", monospace; color: #7e8390; padding-top: 2px;
  }
  .cal-event-content { display: flex; flex-direction: column; gap: 8px; min-width: 0; }
  .cal-event-top { display: flex; align-items: flex-start; gap: 7px; }
  .cal-flag { width: 16px; height: 16px; border-radius: 50%; flex: none; margin-top: 1px; }
  .cal-event-title { flex: 1; min-width: 0; line-height: 1.3; }
  .cal-event-title strong { font-size: 12px; font-weight: 550; color: #eef0f4; }
  .cal-event-title small { margin-left: 5px; font-size: 10.5px; color: #787d8a; }
  .cal-impact-badge {
    flex: none; font-size: 9.5px; font-weight: 600; padding: 2px 6px; border-radius: 4px;
  }
  .imp-high { background: rgba(242, 54, 69, 0.16); color: #f25c68; }
  .imp-med { background: rgba(245, 158, 11, 0.14); color: #e2a43b; }
  .imp-hol { background: rgba(138, 143, 152, 0.16); color: #9a9fa9; }
  .cal-impact-star { color: #d4a12a; flex: none; padding-top: 2px; }

  .cal-metrics {
    display: grid; grid-template-columns: repeat(3, minmax(0, 1fr));
  }
  .cal-metric-col {
    display: flex; flex-direction: column; gap: 2px; padding-right: 8px;
  }
  .cal-metric-col + .cal-metric-col {
    padding-left: 8px; border-left: 1px solid #222631;
  }
  .cal-metric-col span { font-size: 8.5px; letter-spacing: 0.45px; color: #707582; }
  .cal-metric-col strong {
    font-size: 11.5px; font-weight: 600; font-family: "Roboto Mono", monospace; color: #e4e6ec;
  }
  .up { color: #089981 !important; }
  .down { color: #f23645 !important; }

  .cal-state {
    padding: 40px 16px; text-align: center; font-size: 11.5px; color: #7e8390;
    display: flex; flex-direction: column; align-items: center; gap: 10px;
  }
  .cal-state-err button {
    height: 28px; padding: 0 12px; border-radius: 5px; background: #BE5334; color: #ffffff; font-size: 11px;
  }

  /* Event Detail View */
  .cal-detail-nav {
    flex: none; padding: 8px 10px; border-bottom: 1px solid #1e2128;
  }
  .cal-back-btn {
    display: inline-flex; align-items: center; gap: 4px; height: 26px; padding: 0 6px;
    border-radius: 5px; font-size: 12px; font-weight: 550; color: #d4d6dc;
  }
  .cal-back-btn:hover { background: #191d26; color: #ffffff; }

  .cal-detail-body {
    flex: 1; min-height: 0; overflow-y: auto; padding: 14px; display: flex; flex-direction: column; gap: 16px;
    scrollbar-width: thin; scrollbar-color: #2c303a transparent;
  }
  .cal-detail-header { display: flex; align-items: flex-start; gap: 10px; }
  .cal-detail-flag { width: 26px; height: 26px; border-radius: 50%; flex: none; margin-top: 2px; }
  .cal-detail-title-col { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 3px; }
  .cal-detail-title-row { display: flex; align-items: flex-start; justify-content: space-between; gap: 8px; }
  .cal-detail-title-row strong { font-size: 14px; font-weight: 600; color: #f4f5f8; line-height: 1.25; }
  .cal-status-pill {
    flex: none; font-size: 10px; padding: 2px 7px; border-radius: 4px; background: #1c202a; color: #9a9fa9;
  }
  .cal-status-pill.released { color: #b6bac6; }
  .cal-detail-title-col small { font-size: 11px; color: #7e8390; }

  .cal-detail-metrics-box {
    display: grid; grid-template-columns: repeat(3, 1fr);
    background: #13151b; border: 1px solid #222631; border-radius: 8px; overflow: hidden;
  }
  .cal-dm-cell { display: flex; flex-direction: column; gap: 4px; padding: 10px 11px; }
  .cal-dm-cell + .cal-dm-cell { border-left: 1px solid #222631; }
  .cal-dm-cell span { font-size: 10px; color: #7e8390; }
  .cal-dm-cell strong { font-size: 14px; font-weight: 650; font-family: "Roboto Mono", monospace; color: #f0f1f4; }

  .cal-detail-section { display: flex; flex-direction: column; gap: 7px; }
  .cal-detail-section h3 {
    margin: 0; font-size: 9.5px; font-weight: 600; letter-spacing: 0.65px; color: #787d8a;
  }
  .cal-about-lead { margin: 0; font-size: 12px; font-weight: 550; line-height: 1.45; color: #e4e6ec; }
  .cal-about-sub { margin: 0; font-size: 11px; line-height: 1.5; color: #8c919e; }

  .cal-chart-hd { display: flex; align-items: center; justify-content: space-between; gap: 6px; }
  .cal-hover-readout { font-size: 10px; font-family: "Roboto Mono", monospace; color: #d8dce6; }
  .cal-bar-chart {
    background: #12141a; border: 1px solid #1f232e; border-radius: 8px; padding: 8px 8px 6px;
  }
  .cal-chart-legend {
    display: flex; align-items: center; gap: 12px; padding: 4px 4px 0; font-size: 10px; color: #8a8f98;
  }
  .cal-chart-legend span { display: inline-flex; align-items: center; gap: 5px; }
  .leg-actual { width: 8px; height: 8px; border-radius: 2px; background: #2962ff; display: inline-block; }
  .leg-forecast { width: 10px; height: 2px; background: #e5e8f0; display: inline-block; }
  .cal-hover-hint { margin-left: auto; font-size: 9.5px; color: #6e7380; }
  .cal-chart-empty {
    padding: 18px 10px; text-align: center; font-size: 11px; color: #787d8a;
    background: #12141a; border: 1px solid #1f232e; border-radius: 8px;
  }
  .cal-history-note { margin: 0; font-size: 10px; color: #727785; }

  .cal-meta-table {
    display: flex; flex-direction: column; border-top: 1px solid #1e2128; border-bottom: 1px solid #1e2128;
  }
  .cal-meta-table > div {
    display: flex; align-items: center; justify-content: space-between; padding: 8px 2px;
    font-size: 11.5px;
  }
  .cal-meta-table > div + div { border-top: 1px solid #191c24; }
  .cal-meta-table span { color: #828794; }
  .cal-meta-table strong { color: #eef0f4; font-weight: 600; }
  .imp-txt-high { color: #f25c68 !important; }
  .imp-txt-medium { color: #e2a43b !important; }

  .cal-market-chips { display: flex; flex-wrap: wrap; gap: 6px; }
  .cal-market-chip {
    height: 28px; padding: 0 11px; border-radius: 6px; background: #161922; border: 1px solid #282c38;
    font-size: 11px; font-weight: 600; color: #dce0e8;
  }
  .cal-market-chip:hover { background: #1f2431; border-color: #BE5334; color: #ffffff; }

  .cal-footer {
    height: 30px; flex: none; display: flex; align-items: center; gap: 6px; padding: 0 12px;
    border-top: 1px solid #1e2128; background: #0e1014; font-size: 10.5px; color: #828794;
  }

  .spinning { animation: cal-spin 1s linear infinite; }
  @keyframes cal-spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }

  @media (max-width: 1024px) {
    .cal-panel { min-width: 270px; max-width: min(350px, 46vw); }
  }
  @media (max-width: 767px) {
    .cal-panel {
      position: fixed !important;
      top: 46px; left: 0; right: 0;
      bottom: calc(46px + env(safe-area-inset-bottom, 0px));
      width: 100% !important; max-width: 100% !important; min-width: 0 !important;
      height: auto !important; z-index: 65; border-left: 0;
    }
  }
</style>
