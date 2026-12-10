import { createHash, timingSafeEqual } from 'node:crypto';

export type OandaEnv = 'practice' | 'live';

export interface OandaServerEnv {
  OANDA_API_TOKEN?: string;
  OANDA_ACCOUNT_ID?: string;
  OANDA_ENV?: string;
  OANDA_ENVIRONMENT?: string;
  OANDA_ACCESS_PIN?: string;
}

export interface NormalizedOandaInstrument {
  provider: 'oanda';
  symbol: string;
  instrumentId: string;
  name: string;
  assetClass: 'forex' | 'metals' | 'commodity_or_index';
  instrumentType: 'spot_forex' | 'cfd';
  providerInstrumentType: string;
  exchange: null;
  contractExpiry: null;
  priceSource: 'midpoint';
  volumeType: 'unavailable';
  quoteCurrency: string;
  tickSize?: number;
  tags: unknown[];
  delayMs: number;
  listedInAccountDirectory?: boolean;
  marketDataAccess?: string;
}

export interface NormalizedOandaCandle {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  tickCount: number;
  complete: boolean;
}

export interface NormalizedOandaPrice {
  instrument: string;
  time: number;
  bid: number;
  ask: number;
  mid: number;
  status: string;
  tradeable: boolean;
}

/** Matches gateway/providers.mjs timeframe -> OANDA v20 granularity mapping. */
export const OANDA_TIMEFRAME_TO_GRANULARITY: Readonly<Record<string, string>> = {
  '1': 'M1',
  '2': 'M2',
  '3': 'M3',
  '4': 'M4',
  '5': 'M5',
  '10': 'M10',
  '15': 'M15',
  '30': 'M30',
  '60': 'H1',
  '120': 'H2',
  '180': 'H3',
  '240': 'H4',
  '360': 'H6',
  '480': 'H8',
  '720': 'H12',
  '1D': 'D',
  '1W': 'W',
  '1M': 'M',
};

export const ALLOWED_GRANULARITIES: ReadonlySet<string> = new Set([
  'S5', 'S10', 'S15', 'S30',
  'M1', 'M2', 'M3', 'M4', 'M5', 'M10', 'M15', 'M30',
  'H1', 'H2', 'H3', 'H4', 'H6', 'H8', 'H12',
  'D', 'W', 'M',
]);

const ALLOWED_PRICES: ReadonlySet<string> = new Set(['M', 'B', 'A', 'BA', 'MBA']);
const INSTRUMENT_RE = /^[A-Z0-9_]{3,24}$/;
const INSTRUMENTS_CACHE_TTL_MS = 5 * 60_000;
const CANDLES_CACHE_TTL_MS = 3_000;
const PRICING_CACHE_TTL_MS = 1_500;

interface CachedEntry<T> {
  until: number;
  value: T;
}

interface CachedInstruments {
  key: string;
  until: number;
  instruments: NormalizedOandaInstrument[];
}

let cachedInstruments: CachedInstruments | null = null;
const shortResponseCache = new Map<string, CachedEntry<unknown>>();

export function clearOandaServerCache(): void {
  cachedInstruments = null;
  shortResponseCache.clear();
}

async function getShortCached<T>(key: string, ttlMs: number, loader: () => Promise<T>): Promise<T> {
  const now = Date.now();
  const hit = shortResponseCache.get(key);
  if (hit && hit.until > now) {
    return hit.value as T;
  }
  const value = await loader();
  shortResponseCache.set(key, { value, until: now + ttlMs });
  if (shortResponseCache.size > 256) {
    const oldest = shortResponseCache.keys().next().value;
    if (oldest !== undefined) shortResponseCache.delete(oldest);
  }
  return value;
}

class OandaHttpError extends Error {
  status: number;
  code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function fail(status: number, code: string, message: string): never {
  throw new OandaHttpError(status, code, message);
}

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

function sha256(value: string): Buffer {
  return createHash('sha256').update(value, 'utf8').digest();
}

export function verifyAccessPin(provided: string | null, expected: string): boolean {
  if (!provided || !expected) return false;
  return timingSafeEqual(sha256(provided), sha256(expected));
}

export function canonicalOandaInstrument(raw: string): string {
  const value = raw.trim().toUpperCase().replace(/[/-]/g, '_');
  const normalized = /^[A-Z]{6}$/.test(value) ? `${value.slice(0, 3)}_${value.slice(3)}` : value;
  if (!INSTRUMENT_RE.test(normalized)) {
    fail(400, 'invalid_instrument', 'Invalid OANDA instrument identifier');
  }
  return normalized;
}

export function resolveOandaGranularity(raw: string | null): string {
  const value = (raw ?? '').trim().toUpperCase();
  if (!value) return 'H1';
  const mapped = OANDA_TIMEFRAME_TO_GRANULARITY[value] ?? value;
  if (!ALLOWED_GRANULARITIES.has(mapped)) {
    fail(400, 'invalid_granularity', 'Unsupported OANDA granularity');
  }
  return mapped;
}

function parseFiniteNumeric(value: unknown): number {
  if (value === null || value === undefined || value === '' || typeof value === 'boolean') {
    fail(502, 'invalid_data', 'Provider returned a missing numeric field');
  }
  const n = Number(value);
  if (!Number.isFinite(n)) {
    fail(502, 'invalid_data', 'Provider returned a non-finite number');
  }
  return n;
}

function parseTimestampParam(raw: string | null, name: string): string | null {
  if (raw === null || raw.trim() === '') return null;
  const trimmed = raw.trim();
  if (/^\d{10,16}$/.test(trimmed)) {
    const num = Number(trimmed);
    const ms = trimmed.length <= 10 ? num * 1000 : num;
    if (!Number.isFinite(ms) || ms < 0) fail(400, `invalid_${name}`, `Invalid ${name} timestamp`);
    return new Date(ms).toISOString();
  }
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(trimmed)) {
    fail(400, `invalid_${name}`, `Invalid ${name} timestamp`);
  }
  const ms = Date.parse(trimmed);
  if (!Number.isFinite(ms)) fail(400, `invalid_${name}`, `Invalid ${name} timestamp`);
  return new Date(ms).toISOString();
}

function resolveConfig(env: OandaServerEnv): {
  token: string;
  accountId: string;
  oandaEnv: OandaEnv;
  pin: string | null;
  baseUrl: string;
} {
  const token = env.OANDA_API_TOKEN?.trim() ?? '';
  const accountId = env.OANDA_ACCOUNT_ID?.trim() ?? '';
  const pin = env.OANDA_ACCESS_PIN?.trim() || null;
  const rawEnv = (env.OANDA_ENV ?? env.OANDA_ENVIRONMENT ?? 'practice').trim().toLowerCase();

  if (!token || !accountId) {
    fail(503, 'not_configured', 'OANDA proxy is not configured on this server');
  }
  if (rawEnv !== 'practice' && rawEnv !== 'live') {
    fail(503, 'invalid_server_config', 'OANDA server environment must be practice or live');
  }

  const baseUrl = rawEnv === 'live' ? 'https://api-fxtrade.oanda.com' : 'https://api-fxpractice.oanda.com';
  return { token, accountId, oandaEnv: rawEnv, pin, baseUrl };
}

async function oandaFetchJson(
  fetcher: typeof fetch,
  baseUrl: string,
  token: string,
  path: string,
): Promise<Record<string, unknown>> {
  let response: Response;
  try {
    response = await fetcher(`${baseUrl}${path}`, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${token}`,
        'Accept-Datetime-Format': 'RFC3339',
      },
      signal: AbortSignal.timeout(15_000),
      redirect: 'error',
    });
  } catch {
    fail(502, 'upstream_unavailable', 'OANDA upstream request failed');
  }

  if (!response.ok) {
    await response.body?.cancel().catch(() => undefined);
    const status = [400, 401, 403, 404, 429].includes(response.status) ? response.status : 502;
    fail(
      status,
      `upstream_${response.status}`,
      `OANDA upstream returned HTTP ${response.status}`,
    );
  }

  try {
    return (await response.json()) as Record<string, unknown>;
  } catch {
    fail(502, 'invalid_data', 'OANDA returned unreadable JSON');
  }
}

function normalizeCandleRow(
  row: Record<string, unknown>,
  priceKey: 'mid' | 'bid' | 'ask',
): NormalizedOandaCandle {
  const timestamp = row.time;
  if (typeof timestamp !== 'string' || !/T.*(?:Z|[+-]\d{2}:\d{2})$/.test(timestamp)) {
    fail(502, 'invalid_data', 'Provider timestamp must include an explicit timezone');
  }
  const time = Date.parse(timestamp);
  const bucket = (row[priceKey] ?? row.mid ?? row.bid ?? row.ask) as Record<string, unknown> | undefined;
  const open = parseFiniteNumeric(bucket?.o);
  const high = parseFiniteNumeric(bucket?.h);
  const low = parseFiniteNumeric(bucket?.l);
  const close = parseFiniteNumeric(bucket?.c);
  if (!Number.isFinite(time) || high < Math.max(open, close, low) || low > Math.min(open, close)) {
    fail(502, 'invalid_data', 'Provider returned invalid OHLC or time');
  }
  const tickCount = parseFiniteNumeric(row.volume);
  if (!Number.isSafeInteger(tickCount) || tickCount < 0 || typeof row.complete !== 'boolean') {
    fail(502, 'invalid_data', 'OANDA candle has invalid tick count or completion state');
  }
  return {
    time,
    open,
    high,
    low,
    close,
    volume: tickCount,
    tickCount,
    complete: row.complete,
  };
}

async function fetchInstruments(
  fetcher: typeof fetch,
  baseUrl: string,
  token: string,
  accountId: string,
  oandaEnv: OandaEnv,
): Promise<NormalizedOandaInstrument[]> {
  const cacheKey = `${oandaEnv}:${createHash('sha256').update(accountId).digest('hex').slice(0, 12)}`;
  if (cachedInstruments && cachedInstruments.key === cacheKey && cachedInstruments.until > Date.now()) {
    return cachedInstruments.instruments;
  }

  const data = await oandaFetchJson(
    fetcher,
    baseUrl,
    token,
    `/v3/accounts/${encodeURIComponent(accountId)}/instruments`,
  );
  if (!Array.isArray(data.instruments)) {
    fail(502, 'invalid_data', 'Missing OANDA instrument directory');
  }

  const instruments: NormalizedOandaInstrument[] = (data.instruments as Array<Record<string, unknown>>).map((i) => {
    const name = String(i.name ?? '');
    const type = String(i.type ?? '');
    const displayPrecision = typeof i.displayPrecision === 'number' ? i.displayPrecision : 5;
    return {
      provider: 'oanda',
      symbol: name,
      instrumentId: name,
      name: String(i.displayName ?? name),
      assetClass: type === 'CURRENCY' ? 'forex' : type === 'METAL' ? 'metals' : 'commodity_or_index',
      instrumentType: type === 'CURRENCY' ? 'spot_forex' : 'cfd',
      providerInstrumentType: type,
      exchange: null,
      contractExpiry: null,
      priceSource: 'midpoint',
      volumeType: 'unavailable',
      quoteCurrency: name.split('_').pop() ?? 'USD',
      tickSize: 10 ** -displayPrecision,
      tags: Array.isArray(i.tags) ? i.tags : [],
      delayMs: 0,
    };
  });

  // Mirror gateway/providers.mjs: OANDA account directories can omit XAU_USD
  // even while candle/pricing endpoints serve it. Probe once before listing it.
  if (!instruments.some((i) => i.symbol === 'XAU_USD')) {
    try {
      const gold = await oandaFetchJson(
        fetcher,
        baseUrl,
        token,
        `/v3/accounts/${encodeURIComponent(accountId)}/instruments/XAU_USD/candles?granularity=H1&price=M&count=1`,
      );
      const candles = Array.isArray(gold.candles) ? (gold.candles as Array<Record<string, unknown>>) : [];
      const latest = candles.length > 0 ? candles[candles.length - 1] : undefined;
      if (gold.instrument === 'XAU_USD' && latest) {
        normalizeCandleRow(latest, 'mid');
        const mid = (latest.mid ?? {}) as Record<string, unknown>;
        const precision = Math.max(
          0,
          ...Object.values(mid).map((value) =>
            typeof value === 'string' ? (/^\d+\.(\d+)$/.exec(value)?.[1].length ?? 0) : 0,
          ),
        );
        instruments.push({
          provider: 'oanda',
          symbol: 'XAU_USD',
          instrumentId: 'XAU_USD',
          name: 'Gold / US Dollar',
          assetClass: 'metals',
          instrumentType: 'cfd',
          providerInstrumentType: 'METAL',
          exchange: null,
          contractExpiry: null,
          priceSource: 'midpoint',
          volumeType: 'unavailable',
          quoteCurrency: 'USD',
          ...(precision > 0 ? { tickSize: 10 ** -precision } : {}),
          tags: [],
          delayMs: 0,
          listedInAccountDirectory: false,
          marketDataAccess: 'verified_candles',
        });
      }
    } catch {
      // Optional gold probe failure must not remove healthy forex instruments.
    }
  }

  cachedInstruments = {
    key: cacheKey,
    until: Date.now() + INSTRUMENTS_CACHE_TTL_MS,
    instruments,
  };
  return instruments;
}

async function fetchCandles(
  fetcher: typeof fetch,
  baseUrl: string,
  token: string,
  accountId: string,
  params: URLSearchParams,
): Promise<{ instrument: string; granularity: string; candles: NormalizedOandaCandle[] }> {
  const rawInstrument = params.get('instrument');
  if (!rawInstrument) fail(400, 'missing_instrument', 'Missing required instrument parameter');
  const instrument = canonicalOandaInstrument(rawInstrument);
  const granularity = resolveOandaGranularity(params.get('granularity') ?? params.get('timeframe'));

  const price = (params.get('price') ?? 'M').trim().toUpperCase();
  if (!ALLOWED_PRICES.has(price)) {
    fail(400, 'invalid_price', 'Allowed price values: M, B, A, BA, MBA');
  }

  const fromIso = parseTimestampParam(params.get('from'), 'from');
  const toIso = parseTimestampParam(params.get('to'), 'to');
  if (fromIso && toIso && Date.parse(toIso) < Date.parse(fromIso)) {
    fail(400, 'invalid_range', 'to must be greater than or equal to from');
  }

  const rawCount = params.get('count');
  let count = 500;
  if (rawCount !== null && rawCount.trim() !== '') {
    if (!/^\d{1,4}$/.test(rawCount.trim())) {
      fail(400, 'invalid_count', 'count must be an integer between 1 and 5000');
    }
    count = Number.parseInt(rawCount.trim(), 10);
    if (!Number.isSafeInteger(count) || count < 1 || count > 5000) {
      fail(400, 'invalid_count', 'count must be an integer between 1 and 5000');
    }
  }

  const query = new URLSearchParams({
    granularity,
    price,
    smooth: 'false',
    dailyAlignment: '0',
    alignmentTimezone: 'UTC',
    weeklyAlignment: 'Monday',
  });

  // OANDA v20 forbids specifying count alongside both from AND to.
  if (fromIso && toIso) {
    query.set('from', fromIso);
    query.set('to', toIso);
  } else if (fromIso) {
    query.set('from', fromIso);
    query.set('count', String(count));
  } else if (toIso) {
    query.set('to', toIso);
    query.set('count', String(count));
  } else {
    query.set('count', String(count));
  }

  const includeFirst = params.get('includeFirst');
  if (fromIso && (includeFirst === 'true' || includeFirst === 'false')) {
    query.set('includeFirst', includeFirst);
  }

  const data = await oandaFetchJson(
    fetcher,
    baseUrl,
    token,
    `/v3/accounts/${encodeURIComponent(accountId)}/instruments/${encodeURIComponent(instrument)}/candles?${query}`,
  );
  if (!Array.isArray(data.candles)) {
    fail(502, 'invalid_data', 'Missing OANDA candles');
  }

  const priceKey: 'mid' | 'bid' | 'ask' = price.includes('M') ? 'mid' : price.includes('B') ? 'bid' : 'ask';
  const normalized = (data.candles as Array<Record<string, unknown>>).map((row) =>
    normalizeCandleRow(row, priceKey),
  );
  const deduped = [...new Map(normalized.map((bar) => [bar.time, bar])).values()].sort(
    (a, b) => a.time - b.time,
  );
  return { instrument, granularity, candles: deduped };
}

async function fetchPricing(
  fetcher: typeof fetch,
  baseUrl: string,
  token: string,
  accountId: string,
  params: URLSearchParams,
): Promise<{ prices: NormalizedOandaPrice[]; time: number }> {
  const raw = params.get('instruments') ?? params.get('instrument') ?? '';
  const list = raw
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);
  if (list.length === 0 || list.length > 25) {
    fail(400, 'invalid_instruments', 'Provide between 1 and 25 comma-separated instruments');
  }
  const canonicalList = [...new Set(list.map(canonicalOandaInstrument))];
  const query = new URLSearchParams({ instruments: canonicalList.join(',') });
  const data = await oandaFetchJson(
    fetcher,
    baseUrl,
    token,
    `/v3/accounts/${encodeURIComponent(accountId)}/pricing?${query}`,
  );
  if (!Array.isArray(data.prices)) {
    fail(502, 'invalid_data', 'Missing OANDA pricing payload');
  }

  const prices: NormalizedOandaPrice[] = [];
  for (const row of data.prices as Array<Record<string, unknown>>) {
    const instrument = typeof row.instrument === 'string' ? row.instrument : '';
    const bids = Array.isArray(row.bids) ? (row.bids as Array<Record<string, unknown>>) : [];
    const asks = Array.isArray(row.asks) ? (row.asks as Array<Record<string, unknown>>) : [];
    const bid = Number(bids[0]?.price ?? row.closeoutBid);
    const ask = Number(asks[0]?.price ?? row.closeoutAsk);
    const time = typeof row.time === 'string' ? Date.parse(row.time) : NaN;
    if (!instrument || !Number.isFinite(bid) || !Number.isFinite(ask) || !Number.isFinite(time) || ask < bid) {
      continue;
    }
    prices.push({
      instrument,
      time,
      bid,
      ask,
      mid: (bid + ask) / 2,
      status: String(row.status ?? 'unknown'),
      tradeable: Boolean(row.tradeable ?? row.status === 'tradeable'),
    });
  }

  const serverTime = typeof data.time === 'string' && Number.isFinite(Date.parse(data.time))
    ? Date.parse(data.time)
    : Date.now();
  return { prices, time: serverTime };
}

export async function handleOandaRequest(
  request: Request,
  env: OandaServerEnv = process.env,
  fetcher: typeof fetch = fetch,
): Promise<Response> {
  try {
    if (request.method !== 'GET') {
      fail(405, 'method_not_allowed', 'Only GET requests are allowed');
    }

    const config = resolveConfig(env);
    if (config.pin) {
      const providedPin = request.headers.get('x-oanda-pin');
      if (!verifyAccessPin(providedPin, config.pin)) {
        fail(401, 'unauthorized', 'Invalid or missing OANDA access PIN');
      }
    }

    const url = new URL(request.url, 'http://localhost');
    const action = (url.searchParams.get('action') ?? '').trim().toLowerCase();

    if (action === 'verify') {
      return jsonResponse(200, { ok: true, env: config.oandaEnv, pinRequired: Boolean(config.pin) });
    }
    if (action === 'instruments') {
      const instruments = await fetchInstruments(
        fetcher,
        config.baseUrl,
        config.token,
        config.accountId,
        config.oandaEnv,
      );
      return jsonResponse(200, { instruments, env: config.oandaEnv });
    }
    if (action === 'candles') {
      const cacheKey = `candles:${config.oandaEnv}:${url.searchParams.toString()}`;
      const payload = await getShortCached(cacheKey, CANDLES_CACHE_TTL_MS, () =>
        fetchCandles(fetcher, config.baseUrl, config.token, config.accountId, url.searchParams),
      );
      return jsonResponse(200, payload);
    }
    if (action === 'pricing') {
      const cacheKey = `pricing:${config.oandaEnv}:${url.searchParams.toString()}`;
      const payload = await getShortCached(cacheKey, PRICING_CACHE_TTL_MS, () =>
        fetchPricing(fetcher, config.baseUrl, config.token, config.accountId, url.searchParams),
      );
      return jsonResponse(200, payload);
    }

    fail(400, 'invalid_action', 'Allowed actions: verify, instruments, candles, pricing');
  } catch (error) {
    if (error instanceof OandaHttpError) {
      return jsonResponse(error.status, {
        error: { code: error.code, message: error.message },
      });
    }
    return jsonResponse(500, {
      error: { code: 'internal_error', message: 'OANDA proxy request failed' },
    });
  }
}
