export interface AiQuantServerEnv {
  DEEPSEEK_API_KEY?: string;
  DEEPSEEK_BASE_URL?: string;
  DEEPSEEK_MODEL?: string;
}

export const DEFAULT_DEEPSEEK_BASE_URL = 'https://api.deepseek.com';
export const DEFAULT_DEEPSEEK_MODEL = 'deepseek-flash';
const MAX_IMAGE_DATA_URL_LENGTH = 15 * 1024 * 1024;
const MAX_IMAGES_PER_MESSAGE = 4;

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

export function redactAiSecrets(message: unknown, apiKey?: string): string {
  let text = String(message ?? '');
  if (apiKey && apiKey.trim()) {
    text = text.split(apiKey.trim()).join('[REDACTED]');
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

  if (request.method === 'GET' && (!action || action === 'status')) {
    try {
      const cfg = resolveConfig(env);
      return jsonResponse(200, {
        configured: true,
        model: cfg.model,
        baseUrl: cfg.baseUrl,
        error: null,
      });
    } catch (error) {
      return jsonResponse(200, {
        configured: false,
        model: DEFAULT_DEEPSEEK_MODEL,
        baseUrl: DEFAULT_DEEPSEEK_BASE_URL,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  if (request.method === 'POST' && action === 'cancel') {
    return jsonResponse(200, { ok: true });
  }

  if (request.method !== 'POST') {
    return jsonResponse(405, { error: 'Method not allowed' });
  }

  let apiKey = '';
  try {
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body || typeof body !== 'object') {
      return jsonResponse(400, { error: 'Invalid JSON request body.' });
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
      return jsonResponse(status, { error: redactAiSecrets(errMessage, apiKey) });
    }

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
          });
          controller.close();
        } catch (err) {
          const rawMsg =
            err instanceof Error && err.name === 'AbortError'
              ? 'Generation cancelled by user.'
              : err instanceof Error
                ? err.message
                : String(err);
          pushEvent({ type: 'error', error: redactAiSecrets(rawMsg, apiKey) });
          controller.close();
        }
      },
      cancel() {
        void upstreamReader?.cancel().catch(() => undefined);
      },
    });

    return new Response(stream, {
      status: 200,
      headers: {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Accel-Buffering': 'no',
      },
    });
  } catch (error) {
    const rawMsg =
      error instanceof Error && error.name === 'AbortError'
        ? 'Generation cancelled by user.'
        : error instanceof Error
          ? error.message
          : String(error);
    return jsonResponse(400, { error: redactAiSecrets(rawMsg, apiKey) });
  }
}
