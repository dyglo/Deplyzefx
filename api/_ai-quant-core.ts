import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

export interface AiQuantServerEnv {
  DEEPSEEK_API_KEY?: string;
  DEEPSEEK_BASE_URL?: string;
  DEEPSEEK_MODEL?: string;
  AI_ADMIN_PIN?: string;
  AI_QUOTA_SECRET?: string;
}

export interface AiQuantQuota {
  used: number;
  remaining: number;
  limit: number;
  month: string;
  resetAt: string;
  exhausted: boolean;
  unlimited: boolean;
}

export const DEFAULT_DEEPSEEK_BASE_URL = 'https://api.deepseek.com';
export const DEFAULT_DEEPSEEK_MODEL = 'deepseek-flash';
export const AI_QUOTA_LIMIT = 3;
export const AI_QUOTA_COOKIE_NAME = 'deplyze_ai_quota';
const MAX_IMAGE_DATA_URL_LENGTH = 15 * 1024 * 1024;
const MAX_IMAGES_PER_MESSAGE = 4;
const MAX_IP_BUCKETS = 10_000;

interface IpQuotaBucket {
  month: string;
  used: number;
  genIds: string[];
}

interface CookieQuotaPayload {
  m: string;
  u: number;
  g: string[];
}

const ipQuotaBuckets = new Map<string, IpQuotaBucket>();

export function resetAiQuotaBucketsForTests(): void {
  ipQuotaBuckets.clear();
}

function currentMonthWindow(now = new Date()): { month: string; resetAt: string } {
  const year = now.getUTCFullYear();
  const monthIndex = now.getUTCMonth(); // 0-based
  const month = `${year}-${String(monthIndex + 1).padStart(2, '0')}`;
  const nextMonthDate = new Date(Date.UTC(year, monthIndex + 1, 1, 0, 0, 0, 0));
  return { month, resetAt: nextMonthDate.toISOString() };
}

function sha256Buf(value: string): Buffer {
  return createHash('sha256').update(value, 'utf8').digest();
}

function constantTimeMatch(a: string, b: string): boolean {
  if (!a || !b) return false;
  return timingSafeEqual(sha256Buf(a), sha256Buf(b));
}

function quotaSigningKey(env: AiQuantServerEnv): string {
  return (
    env.AI_QUOTA_SECRET?.trim() ||
    env.DEEPSEEK_API_KEY?.trim() ||
    'deplyze-ai-quota-signing-fallback'
  );
}

function signQuotaPayload(payload: CookieQuotaPayload, secret: string): string {
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = createHmac('sha256', secret).update(encoded, 'utf8').digest('base64url');
  return `${encoded}.${sig}`;
}

function parseCookies(headerValue: string | null): Record<string, string> {
  if (!headerValue) return {};
  const result: Record<string, string> = {};
  for (const part of headerValue.split(';')) {
    const eq = part.indexOf('=');
    if (eq <= 0) continue;
    const key = part.slice(0, eq).trim();
    const val = part.slice(eq + 1).trim();
    if (key) result[key] = val;
  }
  return result;
}

function readSignedQuotaCookie(
  request: Request,
  secret: string,
  expectedMonth: string,
): { used: number; genIds: string[] } {
  const cookies = parseCookies(request.headers.get('cookie'));
  const raw = cookies[AI_QUOTA_COOKIE_NAME];
  if (!raw) return { used: 0, genIds: [] };
  const dot = raw.indexOf('.');
  if (dot <= 0) return { used: 0, genIds: [] };
  const encoded = raw.slice(0, dot);
  const sig = raw.slice(dot + 1);
  const expectedSig = createHmac('sha256', secret).update(encoded, 'utf8').digest('base64url');
  if (!constantTimeMatch(sig, expectedSig)) {
    return { used: 0, genIds: [] };
  }
  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as Partial<CookieQuotaPayload>;
    if (parsed?.m !== expectedMonth) return { used: 0, genIds: [] };
    const used =
      typeof parsed.u === 'number' && Number.isFinite(parsed.u)
        ? Math.max(0, Math.min(AI_QUOTA_LIMIT, Math.floor(parsed.u)))
        : 0;
    const genIds = Array.isArray(parsed.g)
      ? parsed.g.filter((id): id is string => typeof id === 'string' && id.length > 0).slice(-AI_QUOTA_LIMIT)
      : [];
    return { used, genIds };
  } catch {
    return { used: 0, genIds: [] };
  }
}

function buildQuotaCookieHeader(
  request: Request,
  payload: CookieQuotaPayload,
  secret: string,
): string {
  const token = signQuotaPayload(payload, secret);
  const url = new URL(request.url, 'http://localhost');
  const forwardedProto = (request.headers.get('x-forwarded-proto') ?? '').split(',')[0]?.trim().toLowerCase();
  const isSecure = url.protocol === 'https:' || forwardedProto === 'https';
  const attrs = [
    `${AI_QUOTA_COOKIE_NAME}=${token}`,
    'Path=/api/ai-quant',
    'HttpOnly',
    'SameSite=Lax',
    'Max-Age=2764800',
  ];
  if (isSecure) attrs.push('Secure');
  return attrs.join('; ');
}

function resolveClientIpKey(request: Request): string | null {
  const raw =
    request.headers.get('x-vercel-forwarded-for') ||
    request.headers.get('x-real-ip') ||
    request.headers.get('x-forwarded-for');
  if (!raw) return null;
  const firstIp = raw.split(',')[0]?.trim();
  if (!firstIp) return null;
  return createHash('sha256').update(`deplyze-ip:${firstIp}`, 'utf8').digest('hex').slice(0, 32);
}

function readIpBucket(ipKey: string | null, expectedMonth: string): { used: number; genIds: string[] } {
  if (!ipKey) return { used: 0, genIds: [] };
  const entry = ipQuotaBuckets.get(ipKey);
  if (!entry || entry.month !== expectedMonth) return { used: 0, genIds: [] };
  return { used: entry.used, genIds: [...entry.genIds] };
}

function writeIpBucket(ipKey: string | null, month: string, used: number, genIds: string[]): void {
  if (!ipKey) return;
  if (ipQuotaBuckets.size >= MAX_IP_BUCKETS && !ipQuotaBuckets.has(ipKey)) {
    const oldestKey = ipQuotaBuckets.keys().next().value;
    if (oldestKey) ipQuotaBuckets.delete(oldestKey);
  }
  ipQuotaBuckets.set(ipKey, {
    month,
    used: Math.max(0, Math.min(AI_QUOTA_LIMIT, used)),
    genIds: genIds.slice(-AI_QUOTA_LIMIT),
  });
}

function isAdminBypass(request: Request, env: AiQuantServerEnv): boolean {
  const configuredPin = env.AI_ADMIN_PIN?.trim() ?? '';
  if (!configuredPin) return false;
  const providedPin = request.headers.get('x-ai-admin-pin')?.trim() ?? '';
  if (!providedPin) return false;
  return constantTimeMatch(providedPin, configuredPin);
}

function buildQuotaObject(
  used: number,
  month: string,
  resetAt: string,
  unlimited: boolean,
): AiQuantQuota {
  const clampedUsed = Math.max(0, Math.min(AI_QUOTA_LIMIT, used));
  const remaining = unlimited ? AI_QUOTA_LIMIT : Math.max(0, AI_QUOTA_LIMIT - clampedUsed);
  return {
    used: unlimited ? 0 : clampedUsed,
    remaining,
    limit: AI_QUOTA_LIMIT,
    month,
    resetAt,
    exhausted: !unlimited && remaining <= 0,
    unlimited,
  };
}

function jsonResponse(
  status: number,
  body: unknown,
  extraHeaders?: Record<string, string>,
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      ...(extraHeaders ?? {}),
    },
  });
}

export function validateDeepSeekBaseUrl(rawUrl?: string): string {
  const trimmed = String(rawUrl || DEFAULT_DEEPSEEK_BASE_URL).trim().replace(/\/+$/, '');
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('Invalid DEEPSEEK_BASE_URL');
  }
  const loopback = ['127.0.0.1', 'localhost', '[::1]'].includes(parsed.hostname);
  if (
    (parsed.protocol !== 'https:' && !(loopback && parsed.protocol === 'http:')) ||
    parsed.username ||
    parsed.password ||
    parsed.search ||
    parsed.hash
  ) {
    throw new Error('DEEPSEEK_BASE_URL requires HTTPS without embedded credentials');
  }
  return trimmed;
}

export function validateDeepSeekModel(rawModel?: string): string {
  const trimmed = String(rawModel || DEFAULT_DEEPSEEK_MODEL).trim();
  if (!trimmed) return DEFAULT_DEEPSEEK_MODEL;
  if (trimmed !== 'deepseek-flash' && !trimmed.startsWith('deepseek-flash')) {
    throw new Error(`Unsupported model "${trimmed}". AI Quant exclusively uses deepseek-flash.`);
  }
  return trimmed;
}

export function redactAiSecrets(message: unknown, apiKey?: string, adminPin?: string): string {
  let text = String(message ?? '');
  if (apiKey && apiKey.trim()) {
    text = text.split(apiKey.trim()).join('[REDACTED]');
  }
  if (adminPin && adminPin.trim()) {
    text = text.split(adminPin.trim()).join('[REDACTED]');
  }
  return text.replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED]');
}

function validateMessages(messages: unknown): void {
  if (!Array.isArray(messages) || messages.length === 0) {
    throw new Error('AI Quant request requires at least one message.');
  }
  if (messages.length > 60) {
    throw new Error('Conversation history exceeds the maximum allowed message count.');
  }
  for (const msg of messages) {
    if (!msg || typeof msg !== 'object') throw new Error('Invalid message payload.');
    const rec = msg as Record<string, unknown>;
    if (!['system', 'user', 'assistant', 'tool'].includes(String(rec.role))) {
      throw new Error(`Unsupported message role: ${String(rec.role)}`);
    }
    if (Array.isArray(rec.content)) {
      let imageCount = 0;
      for (const part of rec.content as Array<Record<string, unknown>>) {
        if (part?.type === 'image_url') {
          imageCount++;
          if (imageCount > MAX_IMAGES_PER_MESSAGE) {
            throw new Error(`Maximum ${MAX_IMAGES_PER_MESSAGE} images per message.`);
          }
          const url = String((part.image_url as Record<string, unknown> | undefined)?.url ?? '');
          if (!url.startsWith('data:image/') || url.length > MAX_IMAGE_DATA_URL_LENGTH) {
            throw new Error('Invalid or oversized image attachment.');
          }
        }
      }
    }
  }
}

function resolveConfig(env: AiQuantServerEnv): {
  apiKey: string;
  baseUrl: string;
  model: string;
} {
  const baseUrl = validateDeepSeekBaseUrl(env.DEEPSEEK_BASE_URL);
  const model = validateDeepSeekModel(env.DEEPSEEK_MODEL);
  const apiKey = env.DEEPSEEK_API_KEY?.trim() ?? '';
  if (!apiKey) {
    throw new Error('DeepSeek API key is not configured on this server.');
  }
  return { apiKey, baseUrl, model };
}

export async function handleAiQuantRequest(
  request: Request,
  env: AiQuantServerEnv = process.env,
  fetcher: typeof fetch = fetch,
): Promise<Response> {
  const url = new URL(request.url, 'http://localhost');
  const action = (url.searchParams.get('action') ?? '').trim().toLowerCase();
  const { month, resetAt } = currentMonthWindow();
  const signingSecret = quotaSigningKey(env);
  const adminUnlimited = isAdminBypass(request, env);
  const ipKey = resolveClientIpKey(request);
  const cookieState = readSignedQuotaCookie(request, signingSecret, month);
  const ipState = readIpBucket(ipKey, month);
  const currentUsed = Math.max(cookieState.used, ipState.used);
  const currentGenIds = Array.from(new Set([...cookieState.genIds, ...ipState.genIds])).slice(
    -AI_QUOTA_LIMIT,
  );
  const currentQuota = buildQuotaObject(currentUsed, month, resetAt, adminUnlimited);

  if (request.method === 'GET' && (!action || action === 'status')) {
    const quotaHeaders = {
      'X-AI-Quota-Remaining': String(currentQuota.remaining),
      'X-AI-Quota-Limit': String(currentQuota.limit),
    };
    try {
      const cfg = resolveConfig(env);
      return jsonResponse(
        200,
        {
          configured: true,
          model: cfg.model,
          baseUrl: cfg.baseUrl,
          error: null,
          remaining: currentQuota.remaining,
          limit: currentQuota.limit,
          resetAt: currentQuota.resetAt,
          quota: currentQuota,
        },
        quotaHeaders,
      );
    } catch (error) {
      return jsonResponse(
        200,
        {
          configured: false,
          model: DEFAULT_DEEPSEEK_MODEL,
          baseUrl: DEFAULT_DEEPSEEK_BASE_URL,
          error: error instanceof Error ? error.message : String(error),
          remaining: currentQuota.remaining,
          limit: currentQuota.limit,
          resetAt: currentQuota.resetAt,
          quota: currentQuota,
        },
        quotaHeaders,
      );
    }
  }

  if (request.method === 'POST' && action === 'cancel') {
    return jsonResponse(200, {
      ok: true,
      remaining: currentQuota.remaining,
      limit: currentQuota.limit,
      quota: currentQuota,
    });
  }

  if (request.method !== 'POST') {
    return jsonResponse(405, {
      error: 'Method not allowed',
      remaining: currentQuota.remaining,
      limit: currentQuota.limit,
      quota: currentQuota,
    });
  }

  let apiKey = '';
  const adminPin = env.AI_ADMIN_PIN?.trim() ?? '';
  try {
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body || typeof body !== 'object') {
      return jsonResponse(400, {
        error: 'Invalid JSON request body.',
        remaining: currentQuota.remaining,
        limit: currentQuota.limit,
        quota: currentQuota,
      });
    }

    const generationId =
      typeof body.generationId === 'string' ? body.generationId.trim().slice(0, 64) : '';
    const isContinuation = Boolean(generationId && currentGenIds.includes(generationId));

    if (!adminUnlimited && !isContinuation && currentUsed >= AI_QUOTA_LIMIT) {
      const exhaustedQuota = buildQuotaObject(AI_QUOTA_LIMIT, month, resetAt, false);
      const setCookie = buildQuotaCookieHeader(
        request,
        { m: month, u: AI_QUOTA_LIMIT, g: currentGenIds },
        signingSecret,
      );
      return jsonResponse(
        429,
        {
          error:
            'You have reached your 3 free AI indicator limit for this month. Your limit resets next month.',
          remaining: 0,
          limit: AI_QUOTA_LIMIT,
          resetAt,
          quota: exhaustedQuota,
        },
        {
          'Set-Cookie': setCookie,
          'X-AI-Quota-Remaining': '0',
          'X-AI-Quota-Limit': String(AI_QUOTA_LIMIT),
        },
      );
    }

    const messages = body.messages;
    const tools = Array.isArray(body.tools) && body.tools.length > 0 ? body.tools : undefined;
    const temperature = typeof body.temperature === 'number' ? body.temperature : 0.2;
    const maxTokens =
      typeof body.maxTokens === 'number' && Number.isFinite(body.maxTokens)
        ? Math.max(256, Math.min(8192, Math.round(body.maxTokens)))
        : 8192;

    validateMessages(messages);
    const cfg = resolveConfig(env);
    apiKey = cfg.apiKey;

    const endpoint = `${cfg.baseUrl}/chat/completions`;
    const payload = {
      model: cfg.model,
      messages,
      stream: true,
      thinking: { type: 'disabled' },
      max_tokens: maxTokens,
      temperature,
      ...(tools ? { tools } : {}),
    };

    let upstream: Response | null = null;
    for (let attempt = 0; attempt <= 2; attempt++) {
      upstream = await fetcher(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'text/event-stream',
          'Accept-Encoding': 'identity',
          Authorization: `Bearer ${cfg.apiKey}`,
        },
        body: JSON.stringify(payload),
        signal: request.signal,
        redirect: 'error',
      });
      if ([429, 502, 503, 504].includes(upstream.status) && attempt < 2 && !request.signal.aborted) {
        await new Promise((r) => setTimeout(r, 350 * (attempt + 1)));
        continue;
      }
      break;
    }

    if (!upstream || !upstream.ok) {
      const status = upstream?.status ?? 502;
      const errText = upstream ? await upstream.text().catch(() => '') : '';
      let errMessage = '';
      try {
        const parsed = JSON.parse(errText) as { error?: { message?: string } };
        errMessage = parsed?.error?.message || '';
      } catch {
        // ignore
      }
      if (!errMessage) {
        if (status === 401 || status === 403) {
          errMessage = 'DeepSeek API authentication failed. Verify DEEPSEEK_API_KEY on the server.';
        } else if (status === 429) {
          errMessage = 'DeepSeek API rate limit reached. Please wait a moment and try again.';
        } else {
          errMessage = `DeepSeek API returned HTTP ${status}`;
        }
      }
      return jsonResponse(status, {
        error: redactAiSecrets(errMessage, apiKey, adminPin),
        remaining: currentQuota.remaining,
        limit: currentQuota.limit,
        resetAt: currentQuota.resetAt,
        quota: currentQuota,
      });
    }

    // Charge 1 quota unit for a new generation (deduplicated per generationId across tool/repair rounds)
    let nextUsed = currentUsed;
    let nextGenIds = currentGenIds;
    if (!adminUnlimited && !isContinuation) {
      nextUsed = Math.min(AI_QUOTA_LIMIT, currentUsed + 1);
      if (generationId) {
        nextGenIds = [...currentGenIds, generationId].slice(-AI_QUOTA_LIMIT);
      }
      writeIpBucket(ipKey, month, nextUsed, nextGenIds);
    }
    const updatedQuota = buildQuotaObject(nextUsed, month, resetAt, adminUnlimited);
    const setCookieHeader = adminUnlimited
      ? null
      : buildQuotaCookieHeader(
          request,
          { m: month, u: nextUsed, g: nextGenIds },
          signingSecret,
        );

    const upstreamReader = upstream.body?.getReader();
    const encoder = new TextEncoder();
    const decoder = new TextDecoder();

    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        let buffer = '';
        let fullContent = '';
        let fullReasoning = '';
        let sawDone = false;
        const toolCalls: Array<{
          id: string;
          type: 'function';
          function: { name: string; arguments: string };
        }> = [];

        const pushEvent = (eventObj: Record<string, unknown>) => {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(eventObj)}\n\n`));
        };

        try {
          if (upstreamReader) {
            try {
              streamLoop: while (!request.signal.aborted) {
                const { done, value } = await upstreamReader.read();
                if (done) break;
                buffer += decoder.decode(value, { stream: true });
                let newlineIdx: number;
                while ((newlineIdx = buffer.indexOf('\n')) >= 0) {
                  const line = buffer.slice(0, newlineIdx).trim();
                  buffer = buffer.slice(newlineIdx + 1);
                  if (!line || line.startsWith(':') || !line.startsWith('data:')) continue;
                  const dataStr = line.slice(5).trim();
                  if (dataStr === '[DONE]') {
                    sawDone = true;
                    break streamLoop;
                  }
                  try {
                    const frame = JSON.parse(dataStr) as {
                      choices?: Array<{
                        delta?: {
                          content?: string;
                          reasoning_content?: string;
                          tool_calls?: Array<{
                            index?: number;
                            id?: string;
                            function?: { name?: string; arguments?: string };
                          }>;
                        };
                      }>;
                    };
                    const delta = frame?.choices?.[0]?.delta;
                    if (!delta) continue;
                    const contentDelta = typeof delta.content === 'string' ? delta.content : '';
                    const reasoningDelta =
                      typeof delta.reasoning_content === 'string' ? delta.reasoning_content : '';
                    if (contentDelta) fullContent += contentDelta;
                    if (reasoningDelta) fullReasoning += reasoningDelta;
                    if (Array.isArray(delta.tool_calls)) {
                      for (const tc of delta.tool_calls) {
                        const idx = Number(tc.index ?? 0);
                        while (toolCalls.length <= idx) {
                          toolCalls.push({
                            id: '',
                            type: 'function',
                            function: { name: '', arguments: '' },
                          });
                        }
                        if (tc.id) toolCalls[idx].id = tc.id;
                        if (tc.function?.name) toolCalls[idx].function.name += tc.function.name;
                        if (tc.function?.arguments) {
                          toolCalls[idx].function.arguments += tc.function.arguments;
                        }
                      }
                    }
                    if (contentDelta || reasoningDelta) {
                      pushEvent({ type: 'delta', delta: contentDelta, reasoningDelta });
                    }
                  } catch {
                    // ignore malformed SSE chunk
                  }
                }
              }
            } catch (readErr) {
              const fenceCount = (fullContent.match(/```/g) || []).length;
              const hasCompleteCode = sawDone || (fenceCount >= 2 && fullContent.includes('indicator('));
              if (!hasCompleteCode && !request.signal.aborted) {
                const fbRes = await fetcher(endpoint, {
                  method: 'POST',
                  headers: {
                    'Content-Type': 'application/json',
                    Accept: 'application/json',
                    'Accept-Encoding': 'identity',
                    Authorization: `Bearer ${cfg.apiKey}`,
                  },
                  body: JSON.stringify({ ...payload, stream: false }),
                  signal: request.signal,
                  redirect: 'error',
                }).catch(() => null);

                let recovered = false;
                if (fbRes && fbRes.ok) {
                  const fbJson = (await fbRes.json().catch(() => null)) as {
                    choices?: Array<{ message?: { content?: string } }>;
                  } | null;
                  const fbContent = fbJson?.choices?.[0]?.message?.content;
                  if (typeof fbContent === 'string' && fbContent.trim()) {
                    fullContent = fbContent;
                    pushEvent({ type: 'delta', delta: fbContent, reasoningDelta: '' });
                    recovered = true;
                  }
                }
                if (!recovered) throw readErr;
              }
            } finally {
              upstreamReader.releaseLock();
            }
          }

          const cleanedContent = fullContent.replace(/<ds_safety>[\s\S]*$/i, '').trim();
          pushEvent({
            type: 'done',
            content: cleanedContent,
            reasoning: fullReasoning,
            toolCalls,
            model: cfg.model,
            remaining: updatedQuota.remaining,
            limit: updatedQuota.limit,
            resetAt: updatedQuota.resetAt,
            quota: updatedQuota,
          });
          controller.close();
        } catch (err) {
          const rawMsg =
            err instanceof Error && err.name === 'AbortError'
              ? 'Generation cancelled by user.'
              : err instanceof Error
                ? err.message
                : String(err);
          pushEvent({ type: 'error', error: redactAiSecrets(rawMsg, apiKey, adminPin) });
          controller.close();
        }
      },
      cancel() {
        void upstreamReader?.cancel().catch(() => undefined);
      },
    });

    const responseHeaders: Record<string, string> = {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Accel-Buffering': 'no',
      'X-AI-Quota-Remaining': String(updatedQuota.remaining),
      'X-AI-Quota-Limit': String(updatedQuota.limit),
    };
    if (setCookieHeader) {
      responseHeaders['Set-Cookie'] = setCookieHeader;
    }

    return new Response(stream, {
      status: 200,
      headers: responseHeaders,
    });
  } catch (error) {
    const rawMsg =
      error instanceof Error && error.name === 'AbortError'
        ? 'Generation cancelled by user.'
        : error instanceof Error
          ? error.message
          : String(error);
    return jsonResponse(400, {
      error: redactAiSecrets(rawMsg, apiKey, adminPin),
      remaining: currentQuota.remaining,
      limit: currentQuota.limit,
      resetAt: currentQuota.resetAt,
      quota: currentQuota,
    });
  }
}
