import type { Level } from '../platform/types';

export type FootprintDisplayMode = 'split' | 'stacked' | 'stacked-delta' | 'cluster';
export type FootprintUnit = 'quote' | 'coin';
export type ProfileDisplayMode = 'split' | 'stacked';
export type ImbalanceSide = 'buy' | 'sell';

export type FootprintDataSourceKind =
  | 'trades'
  | 'taker-klines'
  | 'intrabar-ticks'
  | 'desktop-rust';

export interface FootprintColors {
  bidColor: string;
  askColor: string;
  deltaPosColor: string;
  deltaNegColor: string;
  pocBorderColor: string;
  textColor: string;
  buyImbalanceColor: string;
  sellImbalanceColor: string;
}

export interface FootprintSettings {
  mode: FootprintDisplayMode;
  unit: FootprintUnit;
  ticksPerRow: number;
  showPoc: boolean;
  showCandleSpine: boolean;
  showCrosshairTable: boolean;
  // Profile tab settings
  showProfile: boolean;
  profileMode: ProfileDisplayMode;
  profileWidthPct: number;
  showProfilePoc: boolean;
  // Imbalance tab settings
  showImbalances: boolean;
  imbalanceRatio: number;
  imbalanceMinVolume: number;
  showImbalanceRays: boolean;
  colors: FootprintColors;
}

export const FOOTPRINT_SETTINGS_KEY = 'deplyzefx.footprint.settings.v1';

export const DEFAULT_FOOTPRINT_COLORS: FootprintColors = {
  bidColor: '#F23645',
  askColor: '#089981',
  deltaPosColor: '#089981',
  deltaNegColor: '#F23645',
  pocBorderColor: '#e4e6eb',
  textColor: '#f0f2f5',
  buyImbalanceColor: '#26e0b5',
  sellImbalanceColor: '#ff6b78',
};

export const DEFAULT_FOOTPRINT_SETTINGS: FootprintSettings = {
  mode: 'split',
  unit: 'quote',
  ticksPerRow: 15,
  showPoc: true,
  showCandleSpine: true,
  showCrosshairTable: true,
  showProfile: true,
  profileMode: 'split',
  profileWidthPct: 18,
  showProfilePoc: true,
  showImbalances: true,
  imbalanceRatio: 300,
  imbalanceMinVolume: 0,
  showImbalanceRays: true,
  colors: { ...DEFAULT_FOOTPRINT_COLORS },
};

export interface IntrabarCandle {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  takerBuyBase?: number;
  takerBuyQuote?: number;
  quoteVolume?: number;
}

export interface ComputedLevel extends Level {
  price: number;
  total: number;
  totalQuote: number;
  delta: number;
  deltaQuote: number;
}

export interface ComputedBarFootprint {
  time: number;
  levels: ComputedLevel[];
  pocPrice: number | null;
  pocPriceQuote: number | null;
  vaHigh: number | null;
  vaLow: number | null;
  vaHighQuote: number | null;
  vaLowQuote: number | null;
  maxLevelVol: number;
  maxLevelQuote: number;
  totalBid: number;
  totalAsk: number;
  totalBidQuote: number;
  totalAskQuote: number;
  barDelta: number;
  barDeltaQuote: number;
}

export interface BarImbalanceResult {
  buyPrices: Set<number>;
  sellPrices: Set<number>;
  items: Array<{ price: number; side: ImbalanceSide; volume: number }>;
}

export interface ImbalanceRay {
  price: number;
  side: ImbalanceSide;
  startIndex: number;
  endIndex: number | null;
  mitigated: boolean;
  stacked: boolean;
}

export interface VisibleProfileLevel {
  price: number;
  bid: number;
  ask: number;
  total: number;
}

export interface VisibleProfile {
  levels: VisibleProfileLevel[];
  maxTotal: number;
  pocPrice: number | null;
  vaHigh: number | null;
  vaLow: number | null;
}

export interface FootprintPayload {
  barsByTime: Map<number, ComputedBarFootprint>;
  step: number;
  ticksPerRow: number;
  sourceKind: FootprintDataSourceKind;
  estimated: boolean;
  unitLabel: { base: string; quote: string };
  dataVersion: number;
  statusMessage?: string;
}
