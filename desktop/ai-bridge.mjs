/**
 * Local streaming proxy for Pore's AI Studio (`/__pore_ai/*`).
 *
 * Keeps Desktop (`Pore.exe`) and Vite dev sessions free of browser CORS issues
 * (especially for Ollama on 127.0.0.1:11434 and LM Studio on 127.0.0.1:1234)
 * while enforcing strict URL safety and never persisting user API keys on disk.
 * Gemini is not here: Google answers the app's page itself, on every platform.
 */

const DEFAULT_OLLAMA_BASE = 'http://127.0.0.1:11434';
const DEFAULT_LMSTUDIO_BASE = 'http://127.0.0.1:1234/v1';
const DEFAULT_OPENAI_BASE = 'https://api.openai.com/v1';

const BLOCKED_HOSTS = new Set([
  '169.254.169.254',
  'metadata.google.internal',
  'metadata.goog',
  '100.100.100.200',
]);

function isLocalHostname(hostname) {
  const h = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (h === 'localhost' || h === '127.0.0.1' || h === '::1') return true;
  if (/^10\.\d+\.\d+\.\d+$/.test(h)) return true;
  if (/^192\.168\.\d+\.\d+$/.test(h)) return true;
  if (/^172\.(1[6-9]|2\d|3[01])\.\d+\.\d+$/.test(h)) return true;
  if (h.endsWith('.local')) return true;
  return false;
}

export function validateAiBaseUrl(rawUrl, allowLocalHttp) {
  let parsed;
  try {
    parsed = new URL(String(rawUrl || '').trim());
  } catch {
    return { ok: false, error: 'URL da API inválida.' };
  }
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!host || BLOCKED_HOSTS.has(host) || host.startsWith('169.254.')) {
    return { ok: false, error: 'Endereço de destino bloqueado por segurança.' };
  }
  if (parsed.protocol === 'https:') {
    return { ok: true, url: parsed.toString().replace(/\/+$/, '') };
  }
  if (parsed.protocol === 'http:' && allowLocalHttp && isLocalHostname(host)) {
    return { ok: true, url: parsed.toString().replace(/\/+$/, '') };
  }
  return {
    ok: false,
    error: allowLocalHttp
      ? 'Use https:// ou um endereço local (localhost / rede local) em http://.'
      : 'Provedores na nuvem exigem conexão https://.',
  };
}

/** Said of an answer that stopped coming with nobody telling it was over. */
const INTERRUPTED = 'A resposta da IA foi interrompida. Tente de novo.';

function writeNdjson(res, payload) {
  if (!res.writableEnded) {
    res.write(JSON.stringify(payload) + '\n');
  }
}

function normalizeMessages(messages) {
  if (!Array.isArray(messages)) return [];
  return messages
    .filter((m) => m && typeof m.content === 'string' && m.content.trim().length > 0)
    .map((m) => ({
      role: m.role === 'system' || m.role === 'assistant' ? m.role : 'user',
      content: m.content,
    }));
}

/** What a provider says went wrong: a sentence, or an object with one in it. */
const errorSaid = (error) => (typeof error === 'string' ? error : error?.message);

async function streamOpenAiCompat(res, body, signal, allowLocalHttp, defaultBase) {
  const baseCheck = validateAiBaseUrl(body.baseUrl || defaultBase, allowLocalHttp);
  if (!baseCheck.ok) {
    writeNdjson(res, { t: 'error', v: baseCheck.error });
    return;
  }
  const apiKey = typeof body.apiKey === 'string' ? body.apiKey.trim() : '';
  const model = typeof body.model === 'string' ? body.model.trim() : '';
  const messages = normalizeMessages(body.messages);
  if (messages.length === 0) {
    writeNdjson(res, { t: 'error', v: 'Nenhuma mensagem enviada.' });
    return;
  }

  const endpoint = baseCheck.url.endsWith('/chat/completions')
    ? baseCheck.url
    : `${baseCheck.url}/chat/completions`;
  const headers = { 'Content-Type': 'application/json' };
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
  if (baseCheck.url.includes('openrouter.ai')) {
    headers['HTTP-Referer'] = 'https://pore.notes';
    headers['X-Title'] = 'pore.';
  }

  const ask = (settings) => fetch(endpoint, {
    method: 'POST',
    headers,
    body: JSON.stringify({ model, messages, stream: true, ...settings }),
    signal,
  });
  let upstream = await ask(typeof body.temperature === 'number' && Number.isFinite(body.temperature)
    ? { temperature: Math.max(0, Math.min(2, body.temperature)) }
    : {});
  let errText = upstream.ok ? '' : await upstream.text().catch(() => '');
  // Models that reason, as OpenAI's now do, refuse any temperature but their own.
  if (upstream.status === 400 && errText.includes('temperature')) {
    upstream = await ask({});
    errText = upstream.ok ? '' : await upstream.text().catch(() => '');
  }

  if (!upstream.ok || !upstream.body) {
    let msg = `Erro HTTP ${upstream.status} do servidor de IA.`;
    try {
      const parsed = JSON.parse(errText);
      msg = errorSaid(parsed?.error) || msg;
    } catch {
      if (errText.trim()) msg = `${msg} ${errText.trim().slice(0, 220)}`;
    }
    writeNdjson(res, { t: 'error', v: msg });
    return;
  }

  const reader = upstream.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let ended = false;
  let cut = false;
  while (true) {
    const { done, value } = await reader.read();
    if (done || signal.aborted) break;
    buffer += decoder.decode(value, { stream: true });
    let nl;
    while ((nl = buffer.indexOf('\n')) !== -1) {
      const line = buffer.slice(0, nl).trim();
      buffer = buffer.slice(nl + 1);
      if (!line.startsWith('data:')) continue;
      const data = line.slice(5).trim();
      if (data === '[DONE]') ended = true;
      if (!data || data === '[DONE]') continue;
      try {
        const json = JSON.parse(data);
        if (json?.error) {
          writeNdjson(res, { t: 'error', v: errorSaid(json.error) || 'Erro no provedor de IA.' });
          return;
        }
        const delta = json?.choices?.[0]?.delta?.content ?? json?.choices?.[0]?.message?.content;
        if (typeof delta === 'string' && delta) {
          writeNdjson(res, { t: 'token', v: delta });
        }
        const reason = json?.choices?.[0]?.finish_reason;
        if (reason) ended = true;
        if (reason === 'length') cut = true;
      } catch {
        // Ignore partial / keepalive lines
      }
    }
  }
  writeNdjson(res, ended ? { t: 'done', ...(cut && { cut }) } : { t: 'error', v: INTERRUPTED });
}

async function streamOllama(res, body, signal) {
  const baseCheck = validateAiBaseUrl(body.baseUrl || DEFAULT_OLLAMA_BASE, true);
  if (!baseCheck.ok) {
    writeNdjson(res, { t: 'error', v: baseCheck.error });
    return;
  }
  const model = typeof body.model === 'string' && body.model.trim() ? body.model.trim() : 'llama3.2';
  const messages = normalizeMessages(body.messages);
  if (messages.length === 0) {
    writeNdjson(res, { t: 'error', v: 'Nenhuma mensagem enviada.' });
    return;
  }

  const endpoint = `${baseCheck.url}/api/chat`;
  const upstream = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model,
      messages,
      stream: true,
      options: {
        ...(typeof body.temperature === 'number' && Number.isFinite(body.temperature)
          ? { temperature: Math.max(0, Math.min(2, body.temperature)) }
          : {}),
      },
    }),
    signal,
  });

  if (!upstream.ok || !upstream.body) {
    const errText = await upstream.text().catch(() => '');
    writeNdjson(res, {
      t: 'error',
      v: errText.trim()
        ? `Ollama (${upstream.status}): ${errText.trim().slice(0, 220)}`
        : `Não foi possível falar com o Ollama em ${baseCheck.url} (HTTP ${upstream.status}).`,
    });
    return;
  }

  const reader = upstream.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let ended = false;
  let cut = false;
  while (true) {
    const { done, value } = await reader.read();
    if (done || signal.aborted) break;
    buffer += decoder.decode(value, { stream: true });
    let nl;
    while ((nl = buffer.indexOf('\n')) !== -1) {
      const line = buffer.slice(0, nl).trim();
      buffer = buffer.slice(nl + 1);
      if (!line) continue;
      try {
        const json = JSON.parse(line);
        if (json?.error) {
          writeNdjson(res, { t: 'error', v: String(json.error) });
          return;
        }
        const chunk = json?.message?.content;
        if (typeof chunk === 'string' && chunk) {
          writeNdjson(res, { t: 'token', v: chunk });
        }
        if (json?.done) ended = true;
        if (json?.done_reason === 'length') cut = true;
      } catch {
        // Ignore malformed NDJSON chunk
      }
    }
  }
  writeNdjson(res, ended ? { t: 'done', ...(cut && { cut }) } : { t: 'error', v: INTERRUPTED });
}

async function handleModelsList(body, sendJson, res) {
  const provider = String(body?.provider || '');
  const signal = AbortSignal.timeout(8000);

  try {
    if (provider === 'ollama') {
      const baseCheck = validateAiBaseUrl(body.baseUrl || DEFAULT_OLLAMA_BASE, true);
      if (!baseCheck.ok) return sendJson(res, 400, { ok: false, error: baseCheck.error });
      const r = await fetch(`${baseCheck.url}/api/tags`, { signal });
      if (!r.ok) return sendJson(res, 502, { ok: false, error: `Ollama retornou HTTP ${r.status}.` });
      const data = await r.json();
      const models = Array.isArray(data?.models)
        ? data.models.map((m) => String(m?.name || '')).filter(Boolean)
        : [];
      return sendJson(res, 200, { ok: true, models });
    }

    if (provider === 'lmstudio' || provider === 'openai') {
      const allowLocal = provider === 'lmstudio';
      const baseCheck = validateAiBaseUrl(
        body.baseUrl || (allowLocal ? DEFAULT_LMSTUDIO_BASE : DEFAULT_OPENAI_BASE),
        allowLocal,
      );
      if (!baseCheck.ok) return sendJson(res, 400, { ok: false, error: baseCheck.error });
      const headers = {};
      if (typeof body.apiKey === 'string' && body.apiKey.trim()) {
        headers.Authorization = `Bearer ${body.apiKey.trim()}`;
      }
      const endpoint = baseCheck.url.endsWith('/models') ? baseCheck.url : `${baseCheck.url}/models`;
      const r = await fetch(endpoint, { headers, signal });
      if (!r.ok) {
        return sendJson(res, 502, { ok: false, error: `Servidor retornou HTTP ${r.status}.` });
      }
      const data = await r.json();
      const list = Array.isArray(data?.data) ? data.data : Array.isArray(data?.models) ? data.models : [];
      const models = list
        .map((m) => String(m?.id || m?.name || ''))
        .filter(Boolean)
        .slice(0, 80);
      return sendJson(res, 200, { ok: true, models });
    }

    return sendJson(res, 400, { ok: false, error: 'Provedor de IA desconhecido.' });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return sendJson(res, 502, { ok: false, error: message || 'Falha ao conectar ao provedor de IA.' });
  }
}

export async function handleAiRoute(req, res, url, readJsonBody, sendJson) {
  if (url.pathname === '/__pore_ai/models' && req.method === 'POST') {
    const body = await readJsonBody(req).catch(() => null);
    if (!body) {
      sendJson(res, 400, { ok: false, error: 'Corpo JSON inválido.' });
      return;
    }
    await handleModelsList(body, sendJson, res);
    return;
  }

  if (url.pathname === '/__pore_ai/stream' && req.method === 'POST') {
    const body = await readJsonBody(req).catch(() => null);
    if (!body) {
      sendJson(res, 400, { ok: false, error: 'Corpo JSON inválido.' });
      return;
    }

    res.writeHead(200, {
      'Content-Type': 'application/x-ndjson; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    });

    const ac = new AbortController();
    // The answer's own end, not the request's: that one is over as soon as its body has been read.
    res.on('close', () => {
      if (!res.writableFinished) ac.abort();
    });

    try {
      const provider = String(body.provider || '');
      if (provider === 'ollama') {
        await streamOllama(res, body, ac.signal);
      } else if (provider === 'lmstudio') {
        await streamOpenAiCompat(res, body, ac.signal, true, DEFAULT_LMSTUDIO_BASE);
      } else if (provider === 'openai') {
        await streamOpenAiCompat(res, body, ac.signal, false, DEFAULT_OPENAI_BASE);
      } else {
        writeNdjson(res, { t: 'error', v: 'Provedor de IA não suportado pelo proxy.' });
      }
    } catch (err) {
      if (!ac.signal.aborted) {
        const msg = err instanceof Error ? err.message : String(err);
        writeNdjson(res, { t: 'error', v: msg || 'Erro durante a resposta da IA.' });
      }
    } finally {
      if (!res.writableEnded) res.end();
    }
    return;
  }

  sendJson(res, 404, { ok: false, error: 'Rota de IA não encontrada.' });
}
