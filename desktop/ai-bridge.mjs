/**
 * Local streaming proxy for Pore's AI Studio (`/__pore_ai/*`).
 *
 * Keeps Desktop (`Pore.exe`) and Vite dev sessions free of browser CORS issues
 * (especially for Ollama on 127.0.0.1:11434 and LM Studio on 127.0.0.1:1234)
 * while enforcing strict URL safety and never persisting user API keys on disk.
 * Gemini is not here: Google answers the app's page itself, on every platform.
 */

import dns from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import { Readable } from 'node:stream';
import { canonicalizeIpLiteral, isPrivateOrReservedIp } from './web-bridge.mjs';

const DEFAULT_OLLAMA_BASE = 'http://127.0.0.1:11434';
const DEFAULT_LMSTUDIO_BASE = 'http://127.0.0.1:1234/v1';
const DEFAULT_OPENAI_BASE = 'https://api.openai.com/v1';

const AI_CONNECT_TIMEOUT_MS = 60_000;
const AI_IDLE_TIMEOUT_MS = 60_000;
const MAX_ERR_BODY_CHARS = 16_384;
const MAX_STREAM_BUFFER_CHARS = 512 * 1024;
const MAX_MODELS_BODY_BYTES = 2 * 1024 * 1024;

const BLOCKED_HOSTS = new Set([
  '169.254.169.254',
  'metadata.google.internal',
  'metadata.goog',
  '100.100.100.200',
  'fd00:ec2::254',
]);

function normalizeHost(rawHost) {
  return String(rawHost || '').trim().toLowerCase().replace(/^\[|\]$/g, '').replace(/\.+$/, '');
}

function isAlwaysBlockedIp(rawIp) {
  const ip = normalizeHost(rawIp).split('%')[0];
  if (!ip) return true;
  if (ip === '0.0.0.0' || ip === '::' || ip === 'fd00:ec2::254') return true;
  if (ip.startsWith('169.254.') || ip.startsWith('100.100.100.200')) return true;
  if (/^fe[89ab][0-9a-f]:/i.test(ip) || ip.startsWith('ff')) return true;
  const mapped = ip.match(/^::ffff:(?:(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})|([0-9a-f]{1,4}):([0-9a-f]{1,4}))$/);
  if (mapped) {
    const v4 = mapped[1] ?? `${parseInt(mapped[2], 16) >> 8}.${parseInt(mapped[2], 16) & 255}.${parseInt(mapped[3], 16) >> 8}.${parseInt(mapped[3], 16) & 255}`;
    return isAlwaysBlockedIp(v4);
  }
  if (net.isIP(ip) === 4) {
    const first = Number(ip.split('.')[0]);
    if (first === 0 || first >= 224) return true;
  }
  return false;
}

function isPoreSelfPort(parsed, host) {
  const porePort = Number(process.env.PORE_PORT || 45771);
  const port = parsed.port ? Number(parsed.port) : parsed.protocol === 'https:' ? 443 : 80;
  return port === porePort && (host === 'localhost' || host === '127.0.0.1' || host === '::1');
}

function isLocalHostname(hostname) {
  const h = normalizeHost(hostname);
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
  if (parsed.username || parsed.password) {
    return { ok: false, error: 'Credenciais embutidas na URL não são permitidas.' };
  }
  const host = normalizeHost(parsed.hostname);
  if (
    !host ||
    BLOCKED_HOSTS.has(host) ||
    host.endsWith('.metadata.google.internal') ||
    isAlwaysBlockedIp(host) ||
    isPoreSelfPort(parsed, host)
  ) {
    return { ok: false, error: 'Endereço de destino bloqueado por segurança.' };
  }
  if (parsed.protocol === 'https:') {
    if (!allowLocalHttp) {
      if (
        host === 'localhost' ||
        host.endsWith('.localhost') ||
        host.endsWith('.local') ||
        host.endsWith('.internal') ||
        (net.isIP(host) !== 0 && isPrivateOrReservedIp(host))
      ) {
        return { ok: false, error: 'Endereço de destino bloqueado por segurança.' };
      }
    }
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

function makeBlockedAiError() {
  const err = new Error('Endereço de destino bloqueado por segurança.');
  err.code = 'EPORE_BLOCKED';
  return err;
}

async function resolveAiPinnedEndpoint(parsed, allowLocalHttp) {
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw makeBlockedAiError();
  }
  const isHttps = parsed.protocol === 'https:';
  const port = parsed.port ? Number(parsed.port) : isHttps ? 443 : 80;
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw makeBlockedAiError();
  }
  const host = normalizeHost(parsed.hostname);
  if (
    !host ||
    BLOCKED_HOSTS.has(host) ||
    host.endsWith('.metadata.google.internal') ||
    isAlwaysBlockedIp(host) ||
    isPoreSelfPort(parsed, host)
  ) {
    throw makeBlockedAiError();
  }

  let pinned;
  const isLiteral = net.isIP(host) !== 0;
  if (isLiteral) {
    if (!allowLocalHttp && isPrivateOrReservedIp(host)) {
      throw makeBlockedAiError();
    }
    pinned = canonicalizeIpLiteral(host);
  } else {
    const records = await dns.promises.lookup(host, { all: true });
    const list = Array.isArray(records) ? records : [];
    if (list.length === 0) {
      const notFound = new Error('Endereço de IA não encontrado.');
      notFound.code = 'ENOTFOUND';
      throw notFound;
    }
    for (const rec of list) {
      const resolvedHost = normalizeHost(rec.address);
      if (
        isAlwaysBlockedIp(rec.address) ||
        (!allowLocalHttp && isPrivateOrReservedIp(rec.address)) ||
        isPoreSelfPort(parsed, resolvedHost)
      ) {
        throw makeBlockedAiError();
      }
    }
    pinned = canonicalizeIpLiteral(list[0].address);
  }
  if (!pinned) throw makeBlockedAiError();

  return {
    isHttps,
    ip: pinned.ip,
    family: pinned.family,
    port,
    servername: isLiteral ? undefined : host,
    hostHeader: parsed.host,
    path: `${parsed.pathname}${parsed.search}`,
  };
}

/**
 * Single outbound HTTP/HTTPS helper for AI providers with DNS-pinned IP validation
 * (closes DNS-rebinding TOCTOU) and strict redirect refusal.
 */
async function safeAiRequest(endpoint, { method = 'GET', headers = {}, body, signal, allowLocalHttp }) {
  let parsed;
  try {
    parsed = new URL(endpoint);
  } catch {
    throw makeBlockedAiError();
  }
  const target = await resolveAiPinnedEndpoint(parsed, allowLocalHttp);
  if (signal?.aborted) {
    throw signal.reason ?? Object.assign(new Error('Aborted'), { name: 'AbortError' });
  }

  return new Promise((resolve, reject) => {
    const reqHeaders = { ...headers, Host: target.hostHeader };
    if (typeof body === 'string') {
      reqHeaders['Content-Length'] = String(Buffer.byteLength(body));
    }

    const client = target.isHttps ? https : http;
    let settled = false;
    const finish = (fn, value) => {
      if (settled) return;
      settled = true;
      fn(value);
    };

    const req = client.request(
      {
        host: target.ip,
        port: target.port,
        family: target.family,
        path: target.path,
        method,
        agent: false,
        ...(target.isHttps && target.servername ? { servername: target.servername } : {}),
        headers: reqHeaders,
        signal,
      },
      (res) => {
        const status = res.statusCode || 0;
        if (status >= 300 && status < 400) {
          res.destroy();
          const redirErr = new Error('Redirecionamento bloqueado por segurança.');
          redirErr.code = 'EPORE_REDIRECT';
          finish(reject, redirErr);
          return;
        }
        finish(resolve, {
          ok: status >= 200 && status < 300,
          status,
          body: Readable.toWeb(res),
        });
      },
    );
    req.on('error', (err) => finish(reject, err));
    if (typeof body === 'string') req.end(body);
    else req.end();
  });
}

function safeAiErrorMessage(err) {
  if (err?.code === 'EPORE_BLOCKED') return 'Endereço de destino bloqueado por segurança.';
  if (err?.code === 'EPORE_REDIRECT') return 'Redirecionamento bloqueado por segurança.';
  if (err?.name === 'TimeoutError' || err?.name === 'AbortError' || err?.code === 'ABORT_ERR') {
    return 'The operation was aborted due to timeout';
  }
  if (
    err?.code === 'ECONNRESET' ||
    err?.code === 'ERR_STREAM_PREMATURE_CLOSE' ||
    err?.message === 'aborted' ||
    err?.message === 'terminated'
  ) {
    return 'terminated';
  }
  if (
    err?.code === 'ECONNREFUSED' ||
    err?.code === 'ENOTFOUND' ||
    err?.code === 'EHOSTUNREACH' ||
    err?.code === 'ETIMEDOUT' ||
    err?.message === 'fetch failed'
  ) {
    return 'fetch failed';
  }
  return 'Falha ao conectar ao provedor de IA.';
}

async function readBoundedText(response, maxBytes) {
  if (!response.body) return '';
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let out = '';
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        out += decoder.decode(value.subarray(0, Math.max(0, maxBytes - (total - value.byteLength))), { stream: false });
        break;
      }
      out += decoder.decode(value, { stream: true });
    }
    out += decoder.decode();
  } finally {
    await reader.cancel().catch(() => {});
  }
  return out;
}

async function readWithIdleTimeout(reader, idleMs, parentSignal) {
  let timer;
  try {
    return await Promise.race([
      reader.read(),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('Tempo limite aguardando resposta da IA.')), idleMs);
        parentSignal?.addEventListener('abort', () => reject(new Error('Abortado')), { once: true });
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

function withConnectTimeout(parentSignal) {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(new Error('Tempo limite ao conectar ao servidor de IA.')), AI_CONNECT_TIMEOUT_MS);
  const onAbort = () => ac.abort(parentSignal.reason);
  if (parentSignal?.aborted) ac.abort(parentSignal.reason);
  else parentSignal?.addEventListener('abort', onAbort, { once: true });
  return {
    signal: ac.signal,
    clear: () => {
      clearTimeout(timer);
      parentSignal?.removeEventListener('abort', onAbort);
    },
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
  const parsedHost = normalizeHost(new URL(baseCheck.url).hostname);
  if (parsedHost === 'openrouter.ai' || parsedHost.endsWith('.openrouter.ai')) {
    headers['HTTP-Referer'] = 'https://pore.notes';
    headers['X-Title'] = 'pore.';
  }

  const ask = async (settings) => {
    const conn = withConnectTimeout(signal);
    try {
      return await safeAiRequest(endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify({ model, messages, stream: true, ...settings }),
        signal: conn.signal,
        allowLocalHttp,
      });
    } finally {
      conn.clear();
    }
  };
  let upstream = await ask(typeof body.temperature === 'number' && Number.isFinite(body.temperature)
    ? { temperature: Math.max(0, Math.min(2, body.temperature)) }
    : {});
  let errText = upstream.ok ? '' : await readBoundedText(upstream, MAX_ERR_BODY_CHARS).catch(() => '');
  // Models that reason, as OpenAI's now do, refuse any temperature but their own.
  if (upstream.status === 400 && errText.includes('temperature')) {
    upstream = await ask({});
    errText = upstream.ok ? '' : await readBoundedText(upstream, MAX_ERR_BODY_CHARS).catch(() => '');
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
  const processLine = (rawLine) => {
    const line = rawLine.trim();
    if (!line.startsWith('data:')) return true;
    const data = line.slice(5).trim();
    if (data === '[DONE]') ended = true;
    if (!data || data === '[DONE]') return true;
    try {
      const json = JSON.parse(data);
      if (json?.error) {
        writeNdjson(res, { t: 'error', v: errorSaid(json.error) || 'Erro no provedor de IA.' });
        return false;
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
    return true;
  };

  try {
    while (true) {
      const { done, value } = await readWithIdleTimeout(reader, AI_IDLE_TIMEOUT_MS, signal);
      if (done || signal.aborted) break;
      buffer += decoder.decode(value, { stream: true });
      if (buffer.length > MAX_STREAM_BUFFER_CHARS) {
        writeNdjson(res, { t: 'error', v: 'Resposta do provedor de IA excedeu o limite seguro de linha.' });
        return;
      }
      let nl;
      while ((nl = buffer.indexOf('\n')) !== -1) {
        const rawLine = buffer.slice(0, nl);
        buffer = buffer.slice(nl + 1);
        if (!processLine(rawLine)) return;
      }
    }
    buffer += decoder.decode();
    if (buffer.trim() && !processLine(buffer)) return;
  } finally {
    await reader.cancel().catch(() => {});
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
  const conn = withConnectTimeout(signal);
  let upstream;
  try {
    upstream = await safeAiRequest(endpoint, {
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
      signal: conn.signal,
      allowLocalHttp: true,
    });
  } finally {
    conn.clear();
  }

  if (!upstream.ok || !upstream.body) {
    const errText = await readBoundedText(upstream, MAX_ERR_BODY_CHARS).catch(() => '');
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
  const processLine = (rawLine) => {
    const line = rawLine.trim();
    if (!line) return true;
    try {
      const json = JSON.parse(line);
      if (json?.error) {
        writeNdjson(res, { t: 'error', v: String(json.error) });
        return false;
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
    return true;
  };

  try {
    while (true) {
      const { done, value } = await readWithIdleTimeout(reader, AI_IDLE_TIMEOUT_MS, signal);
      if (done || signal.aborted) break;
      buffer += decoder.decode(value, { stream: true });
      if (buffer.length > MAX_STREAM_BUFFER_CHARS) {
        writeNdjson(res, { t: 'error', v: 'Resposta do Ollama excedeu o limite seguro de linha.' });
        return;
      }
      let nl;
      while ((nl = buffer.indexOf('\n')) !== -1) {
        const rawLine = buffer.slice(0, nl);
        buffer = buffer.slice(nl + 1);
        if (!processLine(rawLine)) return;
      }
    }
    buffer += decoder.decode();
    if (buffer.trim() && !processLine(buffer)) return;
  } finally {
    await reader.cancel().catch(() => {});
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
      const r = await safeAiRequest(`${baseCheck.url}/api/tags`, { signal, allowLocalHttp: true });
      if (!r.ok) return sendJson(res, 502, { ok: false, error: `Ollama retornou HTTP ${r.status}.` });
      const data = JSON.parse(await readBoundedText(r, MAX_MODELS_BODY_BYTES));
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
      const r = await safeAiRequest(endpoint, { headers, signal, allowLocalHttp: allowLocal });
      if (!r.ok) {
        return sendJson(res, 502, { ok: false, error: `Servidor retornou HTTP ${r.status}.` });
      }
      const data = JSON.parse(await readBoundedText(r, MAX_MODELS_BODY_BYTES));
      const list = Array.isArray(data?.data) ? data.data : Array.isArray(data?.models) ? data.models : [];
      const models = list
        .map((m) => String(m?.id || m?.name || ''))
        .filter(Boolean)
        .slice(0, 80);
      return sendJson(res, 200, { ok: true, models });
    }

    return sendJson(res, 400, { ok: false, error: 'Provedor de IA desconhecido.' });
  } catch (err) {
    return sendJson(res, 502, { ok: false, error: safeAiErrorMessage(err) });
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
        writeNdjson(res, { t: 'error', v: safeAiErrorMessage(err) });
      }
    } finally {
      if (!res.writableEnded) res.end();
    }
    return;
  }

  sendJson(res, 404, { ok: false, error: 'Rota de IA não encontrada.' });
}
