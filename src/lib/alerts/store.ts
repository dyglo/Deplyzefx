export type AlertCondition =
  | 'crossing'
  | 'crossing_up'
  | 'crossing_down'
  | 'greater_than'
  | 'less_than';

export type AlertFrequency = 'once' | 'every';
export type AlertStatus = 'active' | 'triggered' | 'paused';

export interface PriceAlert {
  id: string;
  provider: string;
  symbol: string;
  displaySymbol: string;
  condition: AlertCondition;
  price: number;
  frequency: AlertFrequency;
  status: AlertStatus;
  note?: string;
  createdAt: string;
  triggeredAt?: string | null;
}

export interface AlertLogEntry {
  id: string;
  alertId: string;
  provider: string;
  symbol: string;
  displaySymbol: string;
  condition: AlertCondition;
  targetPrice: number;
  triggeredPrice: number;
  triggeredAt: string;
  message: string;
}

export interface AlertsState {
  version: 1;
  alerts: PriceAlert[];
  logs: AlertLogEntry[];
}

export const ALERTS_STORAGE_KEY = 'deplyze.alerts.v1';

const VALID_CONDITIONS = new Set<AlertCondition>([
  'crossing',
  'crossing_up',
  'crossing_down',
  'greater_than',
  'less_than',
]);

export function conditionLabel(condition: AlertCondition): string {
  switch (condition) {
    case 'crossing':
      return 'Crossing';
    case 'crossing_up':
      return 'Crossing Up';
    case 'crossing_down':
      return 'Crossing Down';
    case 'greater_than':
      return 'Greater Than';
    case 'less_than':
      return 'Less Than';
  }
}

export function conditionShortLabel(condition: AlertCondition): string {
  switch (condition) {
    case 'crossing':
      return 'Crossing';
    case 'crossing_up':
      return 'Cross Up';
    case 'crossing_down':
      return 'Cross Down';
    case 'greater_than':
      return 'Above';
    case 'less_than':
      return 'Below';
  }
}

export function formatAlertPrice(price: number, symbol: string): string {
  if (!Number.isFinite(price)) return '—';
  const upper = symbol.toUpperCase();
  const decimals = /JPY/.test(upper)
    ? 3
    : /^(?:EUR|GBP|AUD|NZD|USD|CAD|CHF)[_-]?(?:USD|EUR|GBP|AUD|NZD|CAD|CHF)$/.test(upper)
      ? 5
      : /XAU|XAG|GOLD|SILVER/.test(upper)
        ? 3
        : Math.abs(price) > 0 && Math.abs(price) < 1
          ? 5
          : 2;
  return price.toFixed(decimals);
}

export function normalizeAlertSymbolKey(provider: string, symbol: string): string {
  const cleanSym = symbol.toUpperCase().replace(/[^A-Z0-9]/g, '');
  return `${provider.toLowerCase()}:${cleanSym}`;
}

export function alertMatchesMarket(
  alert: Pick<PriceAlert, 'provider' | 'symbol'>,
  provider: string,
  symbol: string,
): boolean {
  return (
    normalizeAlertSymbolKey(alert.provider, alert.symbol) ===
    normalizeAlertSymbolKey(provider, symbol)
  );
}

/** Alerts that should be rendered as horizontal lines + pills on the chart (excludes triggered alerts). */
export function visibleChartAlerts(
  alerts: PriceAlert[],
  provider: string,
  symbol: string,
): PriceAlert[] {
  return alerts.filter(
    (a) =>
      (a.status === 'active' || a.status === 'paused') &&
      alertMatchesMarket(a, provider, symbol),
  );
}

export function evaluateAlertTrigger(
  alert: Pick<PriceAlert, 'condition' | 'price' | 'status'> & { frequency?: AlertFrequency },
  prevPrice: number | null,
  nextPrice: number,
): boolean {
  if (alert.status !== 'active') return false;
  if (!Number.isFinite(nextPrice) || !Number.isFinite(alert.price)) return false;
  const target = alert.price;
  const isOnce = alert.frequency !== 'every';

  switch (alert.condition) {
    case 'crossing':
      if (prevPrice == null || !Number.isFinite(prevPrice)) return false;
      return (prevPrice < target && nextPrice >= target) || (prevPrice > target && nextPrice <= target);
    case 'crossing_up':
      if (prevPrice == null || !Number.isFinite(prevPrice)) return false;
      return prevPrice < target && nextPrice >= target;
    case 'crossing_down':
      if (prevPrice == null || !Number.isFinite(prevPrice)) return false;
      return prevPrice > target && nextPrice <= target;
    case 'greater_than':
      return nextPrice > target && (isOnce || prevPrice == null || prevPrice <= target);
    case 'less_than':
      return nextPrice < target && (isOnce || prevPrice == null || prevPrice >= target);
  }
}

export function createAlertId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `alt-${crypto.randomUUID()}`;
  }
  return `alt-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export function readAlertsState(storage: Pick<Storage, 'getItem'> | null | undefined): AlertsState {
  try {
    const raw = storage?.getItem(ALERTS_STORAGE_KEY);
    if (!raw) return { version: 1, alerts: [], logs: [] };
    const parsed = JSON.parse(raw) as Partial<AlertsState>;
    if (!parsed || typeof parsed !== 'object') return { version: 1, alerts: [], logs: [] };
    const alerts: PriceAlert[] = Array.isArray(parsed.alerts)
      ? parsed.alerts.filter((a): a is PriceAlert => {
          return (
            Boolean(a) &&
            typeof a.id === 'string' &&
            typeof a.symbol === 'string' &&
            typeof a.provider === 'string' &&
            typeof a.price === 'number' &&
            Number.isFinite(a.price) &&
            VALID_CONDITIONS.has(a.condition)
          );
        })
      : [];
    const logs: AlertLogEntry[] = Array.isArray(parsed.logs)
      ? parsed.logs.slice(0, 100)
      : [];
    return { version: 1, alerts, logs };
  } catch {
    return { version: 1, alerts: [], logs: [] };
  }
}

export function writeAlertsState(
  storage: Pick<Storage, 'setItem'> | null | undefined,
  state: AlertsState,
): boolean {
  try {
    storage?.setItem(
      ALERTS_STORAGE_KEY,
      JSON.stringify({
        version: 1,
        alerts: state.alerts.slice(0, 100),
        logs: state.logs.slice(0, 100),
      }),
    );
    return true;
  } catch {
    return false;
  }
}

export function playAlertChime(): void {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(880, now);
    osc.frequency.exponentialRampToValueAtTime(1174.66, now + 0.12);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.exponentialRampToValueAtTime(0.08, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.32);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.34);
    setTimeout(() => void ctx.close().catch(() => {}), 500);
  } catch {
    // Ignore autoplay/audio restrictions
  }
}
