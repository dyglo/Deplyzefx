export interface CalendarServerEnv {
  JBLANKED_API_KEY?: string;
}

export type CalendarImpact = 'High' | 'Medium' | 'Low' | 'Holiday';

export interface CalendarEvent {
  id: string;
  eventId: string | null;
  title: string;
  currency: string;
  countryName: string;
  date: string;
  timestamp: number;
  impact: CalendarImpact;
  actual: string | null;
  forecast: string | null;
  previous: string | null;
  period: string | null;
  category: 'Economic' | 'Holidays';
  source: 'jblanked' | 'forexfactory';
}

export interface CalendarHistoryPoint {
  date: string;
  label: string;
  actual: number | null;
  forecast: number | null;
  previous: number | null;
  actualText: string | null;
  forecastText: string | null;
}

const CURRENCY_TO_COUNTRY: Record<string, string> = {
  USD: 'United States',
  EUR: 'Euro Area',
  GBP: 'United Kingdom',
  JPY: 'Japan',
  AUD: 'Australia',
  CAD: 'Canada',
  NZD: 'New Zealand',
  CHF: 'Switzerland',
  CNY: 'China',
  CNH: 'China',
  BRL: 'Brazil',
  MXN: 'Mexico',
  ZAR: 'South Africa',
  SEK: 'Sweden',
  NOK: 'Norway',
  SGD: 'Singapore',
  HKD: 'Hong Kong',
  INR: 'India',
  ALL: 'Global',
};

const CALENDAR_CACHE_TTL_MS = 10 * 60_000;
const HISTORY_CACHE_TTL_MS = 30 * 60_000;

interface CachedCalendarPayload {
  until: number;
  events: CalendarEvent[];
  provider: 'jblanked' | 'forexfactory';
  providerNote: string | null;
}

let cachedCalendar: CachedCalendarPayload | null = null;
const historyCache = new Map<string, { until: number; points: CalendarHistoryPoint[]; note: string | null }>();

export function clearCalendarServerCache(): void {
  cachedCalendar = null;
  historyCache.clear();
}

function jsonResponse(status: number, body: unknown, cacheSeconds = 0): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': cacheSeconds > 0 ? `public, max-age=${cacheSeconds}, s-maxage=${cacheSeconds * 2}` : 'no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

function redactKey(text: unknown, apiKey?: string): string {
  let str = String(text ?? '');
  if (apiKey && apiKey.trim()) {
    str = str.split(apiKey.trim()).join('[REDACTED]');
  }
  return str.replace(/Api-Key\s+[A-Za-z0-9._-]+/gi, 'Api-Key [REDACTED]');
}

function normalizeImpact(raw: unknown): CalendarImpact {
  const s = String(raw ?? '').trim().toLowerCase();
  if (s.includes('high') || s === '3' || s === 'red') return 'High';
  if (s.includes('med') || s.includes('mod') || s === '2' || s === 'orange') return 'Medium';
  if (s.includes('hol') || s.includes('bank')) return 'Holiday';
  return 'Low';
}

function cleanVal(raw: unknown): string | null {
  if (raw === null || raw === undefined) return null;
  const s = String(raw).trim();
  if (!s || s === '-' || s === '—' || s.toLowerCase() === 'null' || s.toLowerCase() === 'nan') return null;
  return s;
}

function parseNumericPrint(raw: unknown): number | null {
  const cleaned = cleanVal(raw);
  if (!cleaned) return null;
  const match = /-?\d+(?:\.\d+)?/.exec(cleaned.replace(/,/g, ''));
  if (!match) return null;
  const num = Number(match[0]);
  return Number.isFinite(num) ? num : null;
}

function extractPeriod(title: string): string | null {
  const m = /\b(Q[1-4]|Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)(?:\s*\/\s*\d{2}|\s+\d{4})?\b/i.exec(title);
  return m ? m[0] : null;
}

function parseDateMs(raw: unknown): { iso: string; ms: number } | null {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  const trimmed = raw.trim();
  // JBlanked sometimes formats as "2026.12.10 13:30:00" (UTC) or ISO string
  const normalized = /^\d{4}\.\d{2}\.\d{2}\s+\d{2}:\d{2}/.test(trimmed)
    ? `${trimmed.replace(/\./g, '-').replace(/\s+/, 'T')}Z`
    : /^\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}/.test(trimmed)
      ? `${trimmed.replace(/\s+/, 'T')}Z`
      : trimmed;
  const ms = Date.parse(normalized);
  if (!Number.isFinite(ms)) return null;
  return { iso: new Date(ms).toISOString(), ms };
}

export function normalizeJBlankedEvents(rawList: unknown): CalendarEvent[] {
  if (!Array.isArray(rawList)) return [];
  const out: CalendarEvent[] = [];
  for (let i = 0; i < rawList.length; i++) {
    const row = rawList[i] as Record<string, unknown>;
    if (!row || typeof row !== 'object') continue;
    const title = String(row.Name ?? row.Title ?? row.title ?? row.name ?? '').trim();
    const parsedDate = parseDateMs(row.Date ?? row.date ?? row.Time ?? row.time);
    if (!title || !parsedDate) continue;
    const currency = String(row.Currency ?? row.currency ?? row.Country ?? row.country ?? 'USD')
      .trim()
      .toUpperCase()
      .slice(0, 4);
    const impact = normalizeImpact(row.Impact ?? row.impact ?? row.Volatility ?? row.Importance);
    const eventId = row.Event_ID != null ? String(row.Event_ID) : row.event_id != null ? String(row.event_id) : null;
    const isHoliday = impact === 'Holiday' || /\bholiday\b/i.test(title);
    out.push({
      id: eventId ? `jb-${eventId}-${parsedDate.ms}` : `jb-${i}-${parsedDate.ms}`,
      eventId,
      title,
      currency,
      countryName: CURRENCY_TO_COUNTRY[currency] ?? currency,
      date: parsedDate.iso,
      timestamp: parsedDate.ms,
      impact: isHoliday ? 'Holiday' : impact,
      actual: cleanVal(row.Actual ?? row.actual),
      forecast: cleanVal(row.Forecast ?? row.forecast),
      previous: cleanVal(row.Previous ?? row.previous ?? row.Prior),
      period: cleanVal(row.Period) ?? extractPeriod(title),
      category: isHoliday ? 'Holidays' : 'Economic',
      source: 'jblanked',
    });
  }
  return out.sort((a, b) => a.timestamp - b.timestamp);
}

export function normalizeForexFactoryEvents(rawList: unknown): CalendarEvent[] {
  if (!Array.isArray(rawList)) return [];
  const out: CalendarEvent[] = [];
  for (let i = 0; i < rawList.length; i++) {
    const row = rawList[i] as Record<string, unknown>;
    if (!row || typeof row !== 'object') continue;
    const title = String(row.title ?? '').trim();
    const parsedDate = parseDateMs(row.date);
    if (!title || !parsedDate) continue;
    const currency = String(row.country ?? 'USD').trim().toUpperCase().slice(0, 4);
    const impact = normalizeImpact(row.impact);
    const isHoliday = impact === 'Holiday' || /\bholiday\b/i.test(title);
    out.push({
      id: `ff-${currency}-${parsedDate.ms}-${i}`,
      eventId: null,
      title,
      currency,
      countryName: CURRENCY_TO_COUNTRY[currency] ?? currency,
      date: parsedDate.iso,
      timestamp: parsedDate.ms,
      impact: isHoliday ? 'Holiday' : impact,
      actual: cleanVal(row.actual),
      forecast: cleanVal(row.forecast),
      previous: cleanVal(row.previous),
      period: extractPeriod(title),
      category: isHoliday ? 'Holidays' : 'Economic',
      source: 'forexfactory',
    });
  }
  return out.sort((a, b) => a.timestamp - b.timestamp);
}

async function fetchJBlankedWeek(
  apiKey: string,
  fetcher: typeof fetch,
): Promise<{ ok: true; events: CalendarEvent[] } | { ok: false; note: string }> {
  const endpoints = [
    'https://www.jblanked.com/news/api/mql5/calendar/week/',
    'https://www.jblanked.com/news/api/forex-factory/calendar/week/',
  ];
  let lastNote = 'JBlanked calendar unavailable';

  for (const url of endpoints) {
    try {
      const res = await fetcher(url, {
        method: 'GET',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          Authorization: `Api-Key ${apiKey}`,
          'User-Agent': 'DeplyzeFX/1.0',
        },
        signal: AbortSignal.timeout(12_000),
      });
      if (!res.ok) {
        const text = await res.text().catch(() => '');
        if (res.status === 401 || res.status === 402 || text.toLowerCase().includes('credits')) {
          lastNote = 'JBlanked account has no active API credits; serving live Forex Factory calendar feed.';
          return { ok: false, note: lastNote };
        }
        lastNote = `JBlanked returned HTTP ${res.status}`;
        continue;
      }
      const data = (await res.json()) as unknown;
      const list = Array.isArray(data)
        ? data
        : data && typeof data === 'object' && Array.isArray((data as Record<string, unknown>).events)
          ? (data as Record<string, unknown>).events
          : [];
      const events = normalizeJBlankedEvents(list);
      if (events.length > 0) {
        return { ok: true, events };
      }
    } catch (err) {
      lastNote = redactKey(err instanceof Error ? err.message : String(err), apiKey);
    }
  }
  return { ok: false, note: lastNote };
}

async function fetchForexFactoryWeek(fetcher: typeof fetch): Promise<CalendarEvent[]> {
  const res = await fetcher('https://nfs.faireconomy.media/ff_calendar_thisweek.json', {
    method: 'GET',
    headers: {
      Accept: 'application/json',
      'User-Agent': 'Mozilla/5.0 (compatible; DeplyzeFX/1.0)',
    },
    signal: AbortSignal.timeout(12_000),
  });
  if (!res.ok) {
    throw new Error(`Calendar feed returned HTTP ${res.status}`);
  }
  const contentType = res.headers.get('content-type') ?? '';
  const text = await res.text();
  if (!contentType.includes('json') && text.trim().startsWith('<')) {
    throw new Error('Calendar feed temporarily rate-limited; retry shortly.');
  }
  const parsed = JSON.parse(text) as unknown;
  return normalizeForexFactoryEvents(parsed);
}

async function loadCalendarEvents(
  env: CalendarServerEnv,
  fetcher: typeof fetch,
): Promise<CachedCalendarPayload> {
  if (cachedCalendar && cachedCalendar.until > Date.now()) {
    return cachedCalendar;
  }

  const apiKey = env.JBLANKED_API_KEY?.trim() ?? '';
  let jblankedNote: string | null = null;

  if (apiKey) {
    const jb = await fetchJBlankedWeek(apiKey, fetcher);
    if (jb.ok) {
      cachedCalendar = {
        until: Date.now() + CALENDAR_CACHE_TTL_MS,
        events: jb.events,
        provider: 'jblanked',
        providerNote: null,
      };
      return cachedCalendar;
    }
    jblankedNote = jb.note;
  }

  try {
    const ffEvents = await fetchForexFactoryWeek(fetcher);
    cachedCalendar = {
      until: Date.now() + CALENDAR_CACHE_TTL_MS,
      events: ffEvents,
      provider: 'forexfactory',
      providerNote: jblankedNote,
    };
    return cachedCalendar;
  } catch (err) {
    if (cachedCalendar) {
      return cachedCalendar;
    }
    throw new Error(redactKey(err instanceof Error ? err.message : String(err), apiKey));
  }
}

async function loadEventHistory(
  eventId: string,
  env: CalendarServerEnv,
  fetcher: typeof fetch,
): Promise<{ points: CalendarHistoryPoint[]; note: string | null }> {
  const safeId = eventId.trim();
  if (!/^[A-Za-z0-9_-]{1,40}$/.test(safeId)) {
    return { points: [], note: 'Invalid event ID' };
  }
  const cached = historyCache.get(safeId);
  if (cached && cached.until > Date.now()) {
    return { points: cached.points, note: cached.note };
  }
  const apiKey = env.JBLANKED_API_KEY?.trim() ?? '';
  if (!apiKey) {
    return { points: [], note: 'Historical release series requires JBlanked API access.' };
  }
  try {
    const res = await fetcher(`https://www.jblanked.com/news/api/mql5/${encodeURIComponent(safeId)}/history/`, {
      method: 'GET',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Authorization: `Api-Key ${apiKey}`,
        'User-Agent': 'DeplyzeFX/1.0',
      },
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) {
      const note =
        res.status === 401 || res.status === 402
          ? 'Historical 12-release chart unlocks automatically with JBlanked API credits.'
          : `Historical feed returned HTTP ${res.status}`;
      historyCache.set(safeId, { until: Date.now() + 5 * 60_000, points: [], note });
      return { points: [], note };
    }
    const raw = (await res.json()) as unknown;
    const list = Array.isArray(raw)
      ? raw
      : raw && typeof raw === 'object' && Array.isArray((raw as Record<string, unknown>).History)
        ? (raw as Record<string, unknown>).History
        : [];
    const points: CalendarHistoryPoint[] = [];
    for (const item of list as Array<Record<string, unknown>>) {
      const parsedDate = parseDateMs(item.Date ?? item.date);
      if (!parsedDate) continue;
      const d = new Date(parsedDate.ms);
      const label = d.toLocaleDateString('en-US', { month: 'short', timeZone: 'UTC' });
      points.push({
        date: parsedDate.iso,
        label,
        actual: parseNumericPrint(item.Actual ?? item.actual),
        forecast: parseNumericPrint(item.Forecast ?? item.forecast),
        previous: parseNumericPrint(item.Previous ?? item.previous),
        actualText: cleanVal(item.Actual ?? item.actual),
        forecastText: cleanVal(item.Forecast ?? item.forecast),
      });
    }
    const last12 = points.sort((a, b) => Date.parse(a.date) - Date.parse(b.date)).slice(-12);
    historyCache.set(safeId, { until: Date.now() + HISTORY_CACHE_TTL_MS, points: last12, note: null });
    return { points: last12, note: null };
  } catch (err) {
    return { points: [], note: redactKey(err instanceof Error ? err.message : String(err), apiKey) };
  }
}

export async function handleCalendarRequest(
  request: Request,
  env: CalendarServerEnv = process.env,
  fetcher: typeof fetch = fetch,
): Promise<Response> {
  if (request.method !== 'GET') {
    return jsonResponse(405, { error: { code: 'method_not_allowed', message: 'Only GET is allowed' } });
  }

  try {
    const url = new URL(request.url, 'http://localhost');
    const action = (url.searchParams.get('action') ?? 'events').trim().toLowerCase();

    if (action === 'history') {
      const id = url.searchParams.get('id') ?? '';
      const result = await loadEventHistory(id, env, fetcher);
      return jsonResponse(200, { history: result.points, note: result.note }, 300);
    }

    const payload = await loadCalendarEvents(env, fetcher);
    const currencyFilter = (url.searchParams.get('currency') ?? '').trim().toUpperCase();
    const impactFilter = (url.searchParams.get('impact') ?? '').trim().toLowerCase();

    let events = payload.events;
    if (currencyFilter && currencyFilter !== 'ALL') {
      events = events.filter((e) => e.currency === currencyFilter);
    }
    if (impactFilter && impactFilter !== 'all') {
      events = events.filter((e) => e.impact.toLowerCase() === impactFilter);
    }

    return jsonResponse(
      200,
      {
        events,
        provider: payload.provider,
        note: payload.providerNote,
        fetchedAt: Date.now(),
      },
      300,
    );
  } catch (error) {
    const msg = redactKey(error instanceof Error ? error.message : String(error), env.JBLANKED_API_KEY);
    return jsonResponse(502, {
      error: { code: 'calendar_unavailable', message: msg || 'Economic calendar is temporarily unavailable' },
    });
  }
}
