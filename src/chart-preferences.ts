import { defaultDrawingTools, readDrawingTools, type DrawingToolPreferences } from './drawing-catalog.ts';
import type { AppTheme } from './chart-theme';
import { parseColor } from './color-utils.ts';
import type { ChartConfig } from '@luxalgo/vela';
import { isChartStyle } from './chart-style-catalog.ts';

export const preferenceKey = 'deplyzeview.workspace.chart.appearance.v1';
// Apply before saved preferences; explicit user colors always take precedence.
export const defaultCandleColors = {
  upColor: '#089981', downColor: '#F23645',
  wickUpColor: '#089981', wickDownColor: '#F23645',
  borderUpColor: '#089981', borderDownColor: '#F23645',
} satisfies Partial<ChartConfig['candles']>;
// Read the previous key once; all subsequent saves use the new app namespace.
const legacyPreferenceKey = 'vela.workspace.chart.appearance.v1';
export type ChartExtras = {
  drawingTools: DrawingToolPreferences;
  theme: AppTheme;
  volume: { visible: boolean; upColor: string; downColor: string; heightPct: number };
  crosshair: 'both' | 'vertical' | 'horizontal' | 'hidden';
};
const LEGACY_VOLUME_UP = '#8a746e';
const LEGACY_VOLUME_DOWN = '#c16f61';

export const defaultExtras: ChartExtras = {
  drawingTools: defaultDrawingTools(),
  theme: 'dark',
  volume: { visible: true, upColor: '#089981', downColor: '#F23645', heightPct: 20 },
  crosshair: 'both',
};

export function upgradeLegacyVolumeColors(volume: ChartExtras['volume']): ChartExtras['volume'] {
  if (
    volume.upColor.toLowerCase() === LEGACY_VOLUME_UP &&
    volume.downColor.toLowerCase() === LEGACY_VOLUME_DOWN
  ) {
    return {
      ...volume,
      upColor: defaultExtras.volume.upColor,
      downColor: defaultExtras.volume.downColor,
    };
  }
  return volume;
}
export type Preferences = { version: 1; config: unknown; extras: ChartExtras };
export function readPreferences(storage: Pick<Storage, 'getItem'>): Preferences | undefined {
  try {
    const saved = JSON.parse(storage.getItem(preferenceKey) ?? storage.getItem(legacyPreferenceKey) ?? 'null');
    if (saved?.version !== 1 || !saved.config || typeof saved.config !== 'object') return;
    const config = saved.config;
    if (!isChartStyle(config.series?.style)) config.series = { ...config.series, style: 'candles' };
    // Upgrade the previous Light template's paper canvas without changing
    // custom canvas colors, dark layouts, or any other chart preferences.
    if (saved.extras?.theme === 'light' && config.layout?.background?.toLowerCase?.() === '#f6f7f9') {
      config.layout.background = '#ffffff';
    }
    const v = saved.extras?.volume;
    const color = (value: unknown, fallback: string) => typeof value === 'string' && parseColor(value) ? value : fallback;
    return { version: 1, config, extras: {
      drawingTools: readDrawingTools(saved.extras?.drawingTools),
      theme: saved.extras?.theme === 'light' ? 'light' : 'dark',
      crosshair: ['both', 'vertical', 'horizontal', 'hidden'].includes(saved.extras?.crosshair) ? saved.extras.crosshair : 'both',
      volume: upgradeLegacyVolumeColors({ visible: typeof v?.visible === 'boolean' ? v.visible : true,
        upColor: color(v?.upColor, defaultExtras.volume.upColor), downColor: color(v?.downColor, defaultExtras.volume.downColor),
        heightPct: typeof v?.heightPct === 'number' && Number.isFinite(v.heightPct) ? Math.max(5, Math.min(50, v.heightPct)) : 20 }),
    } };
  } catch { return; }
}
export function writePreferences(storage: Pick<Storage, 'setItem'>, config: ChartConfig, extras: ChartExtras): boolean {
  try { storage.setItem(preferenceKey, JSON.stringify({ version: 1, config, extras })); return true; }
  catch { return false; }
}

export type CellStateSeed = {
  symbol?: string;
  provider?: string;
  timeframe?: string;
  priceStyle?: string;
  bars?: number;
  session?: string;
  rendererConfig?: unknown;
  indicators?: {
    natives: Array<{ type: string; inputs?: Record<string, unknown>; hidden?: boolean }>;
    manifest: unknown[];
  };
  watermark?: boolean;
  replayWatermark?: boolean;
  indicatorTitles?: boolean;
  indicatorValues?: boolean;
  statuslineParts?: Record<string, boolean>;
};

export type ActiveChartSnapshot = {
  symbol?: string;
  provider?: string;
  timeframe?: string;
  priceStyle?: string;
  bars?: number;
  session?: string;
  watermark?: boolean;
  replayWatermark?: boolean;
  indicatorTitles?: boolean;
  indicatorValues?: boolean;
  statuslineParts?: Record<string, boolean>;
};

export function createInheritedCellSeed(
  activeSnapshot: ActiveChartSnapshot,
  activeConfig: ChartConfig,
  activeExtras: ChartExtras
): { seed: CellStateSeed; extras: ChartExtras } {
  const clonedConfig = structuredClone(activeConfig);
  const clonedExtras = structuredClone(activeExtras);
  const { visible, ...volumeInputs } = clonedExtras.volume;

  const seed: CellStateSeed = {
    symbol: activeSnapshot.symbol || 'BINANCE:BTCUSDT',
    provider: activeSnapshot.provider || 'binance',
    timeframe: activeSnapshot.timeframe || '60',
    priceStyle: activeSnapshot.priceStyle || (isChartStyle(clonedConfig.series?.style) ? clonedConfig.series.style : 'candles'),
    bars: activeSnapshot.bars ?? 500,
    session: activeSnapshot.session ?? 'regular',
    rendererConfig: clonedConfig,
    indicators: {
      natives: [
        {
          type: 'volume',
          inputs: volumeInputs,
          hidden: !visible,
        },
      ],
      manifest: [],
    },
    watermark: activeSnapshot.watermark,
    replayWatermark: activeSnapshot.replayWatermark,
    indicatorTitles: activeSnapshot.indicatorTitles,
    indicatorValues: activeSnapshot.indicatorValues,
    statuslineParts: activeSnapshot.statuslineParts ? structuredClone(activeSnapshot.statuslineParts) : undefined,
  };

  return { seed, extras: clonedExtras };
}

export function syncWorkspaceThemeExtras(
  cellExtrasById: Record<string, ChartExtras>,
  knownCellIds: string[],
  nextTheme: AppTheme
): Record<string, ChartExtras> {
  const updated: Record<string, ChartExtras> = {};
  for (const [id, extra] of Object.entries(cellExtrasById)) {
    updated[id] = { ...extra, theme: nextTheme };
  }
  for (const id of knownCellIds) {
    if (!updated[id]) {
      updated[id] = { ...structuredClone(defaultExtras), theme: nextTheme };
    }
  }
  return updated;
}

