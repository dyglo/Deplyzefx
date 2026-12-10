import type { BarRange, DataProvider, OHLCV, SymbolDescriptor, SymbolInfo } from '@luxalgo/vela';
import { assetIconDataUri, displayAssetTitle, normalizeCleanSymbol } from '../asset-metadata.ts';
import type { LocalDataset, StorageAdapter } from './types.ts';

export const localDatasetsKey = 'deplyzeview.local.datasets.v1';

const MAX_LOCAL_DATASETS = 24;
const MAX_LOCAL_BARS = 100_000;

export function sanitizeLocalSymbol(raw: string): string {
  return normalizeCleanSymbol(raw);
}

export function timeframeToMs(timeframe: string): number {
  const tf = timeframe.trim();
  if (/^\d+[dD]$/.test(tf) || tf.toUpperCase() === 'D') {
    const n = Number.parseInt(tf, 10) || 1;
    return n * 86_400_000;
  }
  if (/^\d+[wW]$/.test(tf) || tf.toUpperCase() === 'W') {
    const n = Number.parseInt(tf, 10) || 1;
    return n * 7 * 86_400_000;
  }
  if (/^\d+[mM]$/.test(tf) || tf.toUpperCase() === 'M') {
    const n = Number.parseInt(tf, 10) || 1;
    return n * 30 * 86_400_000;
  }
  const minutes = Number.parseInt(tf, 10);
  return Number.isFinite(minutes) && minutes > 0 ? minutes * 60_000 : 3_600_000;
}

export function inferTimeframeCode(bars: OHLCV[]): string {
  if (bars.length < 2) return '60';
  const diffs: number[] = [];
  const limit = Math.min(bars.length - 1, 200);
  for (let i = 1; i <= limit; i++) {
    const delta = bars[i].time - bars[i - 1].time;
    if (delta > 0) diffs.push(delta);
  }
  if (!diffs.length) return '60';
  diffs.sort((a, b) => a - b);
  const median = diffs[Math.floor(diffs.length / 2)];
  const minutes = Math.round(median / 60_000);
  if (minutes <= 1) return '1';
  if (minutes <= 5) return '5';
  if (minutes <= 15) return '15';
  if (minutes <= 30) return '30';
  if (minutes <= 60) return '60';
  if (minutes <= 240) return '240';
  if (minutes <= 1440) return '1D';
  return '1W';
}

function parseTimestampMs(raw: unknown): number | null {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    // Values below 10^11 are Unix seconds; convert to milliseconds.
    return Math.abs(raw) < 1e11 ? Math.round(raw * 1000) : Math.round(raw);
  }
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/^-?\d+(?:\.\d+)?$/.test(trimmed)) {
    const num = Number(trimmed);
    if (!Number.isFinite(num)) return null;
    return Math.abs(num) < 1e11 ? Math.round(num * 1000) : Math.round(num);
  }
  // Support MT4/MT5 dot-separated dates: 2026.01.15 14:30(:00)
  const normalized = trimmed.replace(/^(\d{4})\.(\d{2})\.(\d{2})/, '$1-$2-$3').replace(' ', 'T');
  const hasZone = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(normalized);
  const parsed = Date.parse(hasZone ? normalized : `${normalized}Z`);
  if (Number.isFinite(parsed)) return parsed;
  const fallback = Date.parse(trimmed);
  return Number.isFinite(fallback) ? fallback : null;
}

function parseFinite(raw: unknown): number | null {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    const n = Number(trimmed);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function splitCsvLine(line: string, delimiter: string): string[] {
  const cells: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      cells.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  cells.push(current.trim());
  return cells;
}

function normalizeBars(rawBars: OHLCV[]): OHLCV[] {
  const deduped = new Map<number, OHLCV>();
  for (const bar of rawBars) {
    if (
      !Number.isFinite(bar.time) ||
      !Number.isFinite(bar.open) ||
      !Number.isFinite(bar.high) ||
      !Number.isFinite(bar.low) ||
      !Number.isFinite(bar.close)
    ) {
      continue;
    }
    const high = Math.max(bar.high, bar.open, bar.close, bar.low);
    const low = Math.min(bar.low, bar.open, bar.close, bar.high);
    const volume =
      typeof bar.volume === 'number' && Number.isFinite(bar.volume) && bar.volume >= 0
        ? bar.volume
        : undefined;
    deduped.set(bar.time, { time: bar.time, open: bar.open, high, low, close: bar.close, ...(volume !== undefined ? { volume } : {}) });
  }
  const sorted = [...deduped.values()].sort((a, b) => a.time - b.time);
  if (sorted.length === 0) {
    throw new Error('No valid OHLCV candles found in file.');
  }
  return sorted.length > MAX_LOCAL_BARS ? sorted.slice(-MAX_LOCAL_BARS) : sorted;
}

export function parseOhlcvCsv(text: string): OHLCV[] {
  const lines = text
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  if (lines.length < 2) {
    throw new Error('CSV must include a header row and at least one OHLC candle row.');
  }
  const headerLine = lines[0];
  const delimiter = headerLine.includes('\t')
    ? '\t'
    : headerLine.split(';').length > headerLine.split(',').length
      ? ';'
      : ',';
  const headers = splitCsvLine(headerLine, delimiter).map((h) =>
    h.toLowerCase().replace(/[^a-z0-9]/g, ''),
  );
  const findCol = (aliases: string[]) => headers.findIndex((h) => aliases.includes(h));

  const dateCol = findCol(['date', 'day']);
  const timeCol = findCol(['time', 'timestamp', 'datetime', 'unix', 'epoch', 'utc', 'opentime']);
  const openCol = findCol(['open', 'o', 'openprice']);
  const highCol = findCol(['high', 'h', 'highprice']);
  const lowCol = findCol(['low', 'l', 'lowprice']);
  const closeCol = findCol(['close', 'c', 'closeprice', 'adjclose']);
  const volumeCol = findCol(['volume', 'vol', 'v', 'tickvol', 'tickvolume']);

  const hasSeparateDateTime = dateCol >= 0 && timeCol >= 0 && dateCol !== timeCol;
  const timestampCol = timeCol >= 0 ? timeCol : dateCol;

  if (timestampCol < 0 || openCol < 0 || highCol < 0 || lowCol < 0 || closeCol < 0) {
    throw new Error(
      'CSV header must contain time/date, open, high, low, and close columns (e.g. time,open,high,low,close,volume).',
    );
  }

  const parsed: OHLCV[] = [];
  for (let i = 1; i < lines.length; i++) {
    const cols = splitCsvLine(lines[i], delimiter);
    const rawTime = hasSeparateDateTime ? `${cols[dateCol] ?? ''} ${cols[timeCol] ?? ''}` : cols[timestampCol];
    const time = parseTimestampMs(rawTime);
    const open = parseFinite(cols[openCol]);
    const high = parseFinite(cols[highCol]);
    const low = parseFinite(cols[lowCol]);
    const close = parseFinite(cols[closeCol]);
    if (time === null || open === null || high === null || low === null || close === null) continue;
    const vol = volumeCol >= 0 ? parseFinite(cols[volumeCol]) : null;
    parsed.push({
      time,
      open,
      high,
      low,
      close,
      ...(vol !== null && vol >= 0 ? { volume: vol } : {}),
    });
  }
  return normalizeBars(parsed);
}

export function parseOhlcvJson(text: string): { symbol?: string; name?: string; bars: OHLCV[] } {
  let raw: unknown;
  try {
    raw = JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch {
    throw new Error('Invalid JSON file.');
  }
  let rows: unknown[];
  let symbol: string | undefined;
  let name: string | undefined;
  if (Array.isArray(raw)) {
    rows = raw;
  } else if (raw && typeof raw === 'object' && Array.isArray((raw as Record<string, unknown>).bars)) {
    const obj = raw as Record<string, unknown>;
    rows = obj.bars as unknown[];
    if (typeof obj.symbol === 'string') symbol = obj.symbol;
    if (typeof obj.name === 'string') name = obj.name;
  } else if (raw && typeof raw === 'object' && Array.isArray((raw as Record<string, unknown>).candles)) {
    const obj = raw as Record<string, unknown>;
    rows = obj.candles as unknown[];
    if (typeof obj.symbol === 'string') symbol = obj.symbol;
  } else {
    throw new Error('JSON must be an array of OHLCV objects or { bars: [...] }.');
  }

  const parsed: OHLCV[] = [];
  for (const entry of rows) {
    if (!entry || typeof entry !== 'object') continue;
    const row = entry as Record<string, unknown>;
    const time = parseTimestampMs(row.time ?? row.timestamp ?? row.date ?? row.datetime ?? row.t);
    const open = parseFinite(row.open ?? row.o);
    const high = parseFinite(row.high ?? row.h);
    const low = parseFinite(row.low ?? row.l);
    const close = parseFinite(row.close ?? row.c);
    if (time === null || open === null || high === null || low === null || close === null) continue;
    const vol = parseFinite(row.volume ?? row.vol ?? row.v);
    parsed.push({
      time,
      open,
      high,
      low,
      close,
      ...(vol !== null && vol >= 0 ? { volume: vol } : {}),
    });
  }
  return { symbol, name, bars: normalizeBars(parsed) };
}

export function parseLocalOhlcvFile(filename: string, content: string): LocalDataset {
  const isJson = /\.json$/i.test(filename) || content.trimStart().startsWith('[') || content.trimStart().startsWith('{');
  let symbolHint = sanitizeLocalSymbol(filename);
  let nameHint: string | undefined;
  let bars: OHLCV[];

  if (isJson) {
    const parsed = parseOhlcvJson(content);
    bars = parsed.bars;
    if (parsed.symbol) symbolHint = sanitizeLocalSymbol(parsed.symbol);
    if (parsed.name) nameHint = parsed.name;
  } else {
    bars = parseOhlcvCsv(content);
  }

  const timeframe = inferTimeframeCode(bars);
  return {
    symbol: symbolHint,
    name: nameHint || displayAssetTitle(symbolHint),
    timeframe,
    bars,
    uploadedAt: new Date().toISOString(),
    sourceFile: filename,
  };
}

export function resampleBars(bars: OHLCV[], targetIntervalMs: number): OHLCV[] {
  if (!bars.length || targetIntervalMs <= 0) return bars;
  const buckets = new Map<number, OHLCV>();
  for (const bar of bars) {
    const bucketTime = Math.floor(bar.time / targetIntervalMs) * targetIntervalMs;
    const existing = buckets.get(bucketTime);
    if (!existing) {
      buckets.set(bucketTime, { ...bar, time: bucketTime });
    } else {
      existing.high = Math.max(existing.high, bar.high);
      existing.low = Math.min(existing.low, bar.low);
      existing.close = bar.close;
      if (existing.volume !== undefined && bar.volume !== undefined) {
        existing.volume += bar.volume;
      } else if (existing.volume === undefined || bar.volume === undefined) {
        delete existing.volume;
      }
    }
  }
  return [...buckets.values()].sort((a, b) => a.time - b.time);
}

export function inferMintick(bars: OHLCV[]): number {
  let maxDecimals = 2;
  const sample = bars.slice(-200);
  for (const bar of sample) {
    for (const value of [bar.open, bar.high, bar.low, bar.close]) {
      const match = /\.(\d+)$/.exec(String(value));
      if (match) maxDecimals = Math.max(maxDecimals, Math.min(6, match[1].length));
    }
  }
  return 10 ** -maxDecimals;
}

export class LocalMarketDataProvider implements DataProvider {
  private readonly datasets = new Map<string, LocalDataset>();
  private loaded = false;
  private readonly storage: StorageAdapter;

  constructor(storage: StorageAdapter) {
    this.storage = storage;
  }

  loadFromStorage(): void {
    if (this.loaded) return;
    this.loaded = true;
    const raw = this.storage.get(localDatasetsKey);
    if (!raw) return;
    try {
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return;
      for (const item of parsed) {
        if (item && typeof item.symbol === 'string' && Array.isArray(item.bars) && item.bars.length > 0) {
          const cleanSym = sanitizeLocalSymbol(item.symbol);
          const cleaned: LocalDataset = {
            ...(item as LocalDataset),
            symbol: cleanSym,
            name: displayAssetTitle(cleanSym),
          };
          this.datasets.set(cleanSym, cleaned);
        }
      }
    } catch {
      /* Ignore corrupt local dataset cache. */
    }
  }

  private persist(): void {
    const list = [...this.datasets.values()].slice(-MAX_LOCAL_DATASETS);
    this.storage.set(localDatasetsKey, JSON.stringify(list));
  }

  saveDataset(dataset: LocalDataset): LocalDataset {
    this.loadFromStorage();
    const key = sanitizeLocalSymbol(dataset.symbol);
    const normalized: LocalDataset = { ...dataset, symbol: key };
    this.datasets.set(key, normalized);
    while (this.datasets.size > MAX_LOCAL_DATASETS) {
      const oldest = this.datasets.keys().next().value;
      if (oldest) this.datasets.delete(oldest);
    }
    this.persist();
    return normalized;
  }

  removeDataset(symbol: string): void {
    this.loadFromStorage();
    this.datasets.delete(symbol.toUpperCase());
    this.persist();
  }

  listDatasets(): LocalDataset[] {
    this.loadFromStorage();
    return [...this.datasets.values()];
  }

  info() {
    return {
      name: 'local',
      displayName: 'Market Data',
      capabilities: { enumerate: true, stream: false, symbolInfo: true },
    };
  }

  resolveSymbolIcon(symbol: SymbolDescriptor): string | undefined {
    return assetIconDataUri(symbol.ticker);
  }

  async listSymbols(): Promise<SymbolDescriptor[]> {
    this.loadFromStorage();
    return [...this.datasets.values()].map((dataset) => ({
      ticker: dataset.symbol,
      description: displayAssetTitle(dataset.symbol),
      type: 'spot',
    }));
  }

  async getSymbolInfo(ticker: string): Promise<SymbolInfo | undefined> {
    this.loadFromStorage();
    const key = sanitizeLocalSymbol(ticker);
    const dataset = this.datasets.get(key) ?? this.datasets.get(ticker.toUpperCase());
    if (!dataset) return undefined;
    return {
      ticker: dataset.symbol,
      description: displayAssetTitle(dataset.symbol),
      type: 'spot',
      mintick: inferMintick(dataset.bars),
      prefix: '',
      timezone: 'Etc/UTC',
    };
  }

  async getBars(ticker: string, timeframe: string, range: BarRange): Promise<OHLCV[]> {
    this.loadFromStorage();
    const key = sanitizeLocalSymbol(ticker);
    const dataset = this.datasets.get(key) ?? this.datasets.get(ticker.toUpperCase());
    if (!dataset) {
      throw new Error(`Dataset "${key}" is not loaded. Use Import CSV to upload bars.`);
    }
    const baseMs = timeframeToMs(dataset.timeframe);
    const targetMs = timeframeToMs(timeframe);
    let bars = targetMs > baseMs ? resampleBars(dataset.bars, targetMs) : dataset.bars;
    if (typeof range.from === 'number') {
      bars = bars.filter((bar) => bar.time >= range.from!);
    }
    if (typeof range.to === 'number') {
      bars = bars.filter((bar) => bar.time <= range.to!);
    }
    if (typeof range.limit === 'number' && range.limit > 0 && bars.length > range.limit) {
      bars = bars.slice(-range.limit);
    }
    return bars;
  }

  subscribe(): () => void {
    return () => {};
  }
}
