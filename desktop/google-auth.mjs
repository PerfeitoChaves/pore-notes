import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';

const SCOPE = 'https://www.googleapis.com/auth/drive.appdata openid email';
const AUTH_ENDPOINT = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_ENDPOINT = 'https://oauth2.googleapis.com/token';
const REVOKE_ENDPOINT = 'https://oauth2.googleapis.com/revoke';
const USERINFO_ENDPOINT = 'https://www.googleapis.com/oauth2/v3/userinfo';
const CLIENT_ID_RE = /^[\w-]+\.apps\.googleusercontent\.com$/;
const FLOW_TIMEOUT_MS = 3 * 60 * 1000;
const WAIT_POLL_MS = 20_000;
const TOKEN_REFRESH_MARGIN_MS = 120_000;

export function resolveVaultDir(rootDir) {
  const configured = process.env.PORE_VAULT_DIR;
  const primary =
    configured && configured.trim()
      ? path.resolve(configured.trim())
      : path.join(os.homedir(), 'Documents', 'PoreVault');
  try {
    fs.mkdirSync(path.join(primary, 'snapshots'), { recursive: true });
    return primary;
  } catch {
    const fallback = path.join(rootDir, '.pore-vault');
    fs.mkdirSync(path.join(fallback, 'snapshots'), { recursive: true });
    return fallback;
  }
}

function authFilePath(vaultDir) {
  return path.join(vaultDir, 'google-auth.json');
}

function readAuthRecord(vaultDir) {
  try {
    const p = authFilePath(vaultDir);
    if (!fs.existsSync(p)) return null;
    const raw = JSON.parse(fs.readFileSync(p, 'utf8'));
    if (!raw || typeof raw !== 'object') return null;
    return {
      v: 1,
      clientId: typeof raw.clientId === 'string' ? raw.clientId.trim() : '',
      clientSecret: typeof raw.clientSecret === 'string' ? raw.clientSecret.trim() : '',
      refreshToken: typeof raw.refreshToken === 'string' && raw.refreshToken ? raw.refreshToken : undefined,
      accessToken: typeof raw.accessToken === 'string' && raw.accessToken ? raw.accessToken : undefined,
      expiresAt: typeof raw.expiresAt === 'number' && Number.isFinite(raw.expiresAt) ? raw.expiresAt : undefined,
      accountEmail: typeof raw.accountEmail === 'string' && raw.accountEmail ? raw.accountEmail : undefined,
      updatedAt: typeof raw.updatedAt === 'number' ? raw.updatedAt : Date.now(),
    };
  } catch {
    return null;
  }
}

function writeAuthRecord(vaultDir, record) {
  const filePath = authFilePath(vaultDir);
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.tmp-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const payload = JSON.stringify({ ...record, v: 1, updatedAt: Date.now() }, null, 2);
  fs.writeFileSync(tmpPath, payload, { encoding: 'utf8', mode: 0o600 });
  try {
    fs.chmodSync(tmpPath, 0o600);
  } catch {
    // Windows / restricted FS
  }
  fs.renameSync(tmpPath, filePath);
  try {
    fs.chmodSync(filePath, 0o600);
  } catch {
    // ignore
  }
}

export function parseGoogleCredentialsInput(input) {
  if (!input || typeof input !== 'object') {
    throw new Error('Dados de credenciais inválidos.');
  }

  let clientId = '';
  let clientSecret = '';

  if (input.credentialsJson !== undefined && input.credentialsJson !== null && input.credentialsJson !== '') {
    let parsed = input.credentialsJson;
    if (typeof parsed === 'string') {
      try {
        parsed = JSON.parse(parsed);
      } catch {
        throw new Error('Arquivo JSON do Google Cloud inválido.');
      }
    }
    if (!parsed || typeof parsed !== 'object') {
      throw new Error('Estrutura do arquivo JSON do Google Cloud inválida.');
    }
    const section =
      (parsed.installed && typeof parsed.installed === 'object' ? parsed.installed : null) ||
      (parsed.web && typeof parsed.web === 'object' ? parsed.web : null) ||
      parsed;
    clientId = String(section.client_id ?? section.clientId ?? '').trim();
    clientSecret = String(section.client_secret ?? section.clientSecret ?? '').trim();
  } else {
    clientId = String(input.clientId ?? input.client_id ?? '').trim();
    clientSecret = String(input.clientSecret ?? input.client_secret ?? '').trim();
  }

  if (!CLIENT_ID_RE.test(clientId)) {
    throw new Error('O ID do cliente deve terminar em .apps.googleusercontent.com.');
  }
  if (!clientSecret || clientSecret.length < 8) {
    throw new Error('Informe a chave secreta do cliente (Client Secret) do Google Cloud.');
  }
  return { clientId, clientSecret };
}

function decodeEmailFromIdToken(idToken) {
  if (typeof idToken !== 'string') return undefined;
  const parts = idToken.split('.');
  if (parts.length < 2) return undefined;
  try {
    const json = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
    if (json && typeof json.email === 'string' && json.email.includes('@')) {
      return json.email;
    }
  } catch {
    // ignore
  }
  return undefined;
}

async function fetchEmailFromUserInfo(accessToken) {
  try {
    const res = await fetch(USERINFO_ENDPOINT, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!res.ok) return undefined;
    const data = await res.json();
    return typeof data?.email === 'string' && data.email.includes('@') ? data.email : undefined;
  } catch {
    return undefined;
  }
}

function openSystemBrowser(url) {
  if (process.env.PORE_NO_OPEN_BROWSER === '1') return false;
  try {
    let child;
    if (process.platform === 'win32') {
      child = spawn(
        'powershell.exe',
        [
          '-NoProfile',
          '-NonInteractive',
          '-WindowStyle',
          'Hidden',
          '-Command',
          'Start-Process -FilePath $env:PORE_AUTH_URL',
        ],
        {
          env: { ...process.env, PORE_AUTH_URL: url },
          detached: true,
          stdio: 'ignore',
          windowsHide: true,
        },
      );
    } else if (process.platform === 'darwin') {
      child = spawn('open', [url], { detached: true, stdio: 'ignore' });
    } else {
      child = spawn('xdg-open', [url], { detached: true, stdio: 'ignore' });
    }
    child.on('error', () => {
      // ignore missing browser launcher
    });
    child.unref();
    return true;
  } catch {
    return false;
  }
}

function escapeHtml(text) {
  return String(text ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function renderCallbackPage({ ok, title, subtitle }) {
  const safeTitle = escapeHtml(title);
  const safeSubtitle = escapeHtml(subtitle);
  return `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>pore. — ${safeTitle}</title>
  <style>
    :root { color-scheme: light dark; }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      min-height: 100vh;
      display: grid;
      place-items: center;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      background: #fafafa;
      color: #111;
      padding: 24px;
    }
    @media (prefers-color-scheme: dark) {
      body { background: #0e0e0f; color: #f2f2f3; }
      .card { background: #161618; border-color: rgba(255,255,255,0.12); }
      .sub { color: #a1a1aa; }
      .dot { background: ${ok ? '#34d399' : '#f87171'}; }
    }
    .card {
      width: 100%;
      max-width: 420px;
      padding: 28px 26px;
      border-radius: 16px;
      border: 1px solid rgba(0,0,0,0.1);
      background: #fff;
      box-shadow: 0 12px 32px rgba(0,0,0,0.08);
    }
    .brand { display: flex; align-items: center; gap: 10px; font-weight: 700; font-size: 16px; margin-bottom: 14px; }
    .dot { width: 9px; height: 9px; border-radius: 50%; background: ${ok ? '#1e8e3e' : '#d93025'}; }
    h1 { margin: 0 0 8px; font-size: 18px; font-weight: 600; }
    .sub { margin: 0; font-size: 14px; line-height: 1.5; color: #52525b; }
  </style>
</head>
<body>
  <main class="card">
    <div class="brand"><span class="dot"></span><span>pore.</span></div>
    <h1>${safeTitle}</h1>
    <p class="sub">${safeSubtitle}</p>
  </main>
  ${ok ? '<script>setTimeout(function(){ try { window.close(); } catch(e){} }, 1200);</script>' : ''}
</body>
</html>`;
}

let activeFlow = null;
const refreshPromisesByVault = new Map();

function wakeFlowWaiters(flow) {
  if (!flow) return;
  for (const fn of flow.waiters) {
    try {
      fn();
    } catch {
      // ignore
    }
  }
  flow.waiters.clear();
}

function closeFlowServer(flow) {
  if (!flow) return;
  if (flow.timer) {
    clearTimeout(flow.timer);
    flow.timer = null;
  }
  if (flow.server) {
    try {
      flow.server.close();
    } catch {
      // ignore
    }
    flow.server = null;
  }
}

function cancelActiveFlow(reason = 'Login cancelado.') {
  if (!activeFlow) return;
  const flow = activeFlow;
  if (flow.status === 'pending') {
    flow.status = 'cancelled';
    flow.error = reason;
  }
  closeFlowServer(flow);
  wakeFlowWaiters(flow);
}

function buildPublicStatus(vaultDir) {
  const stored = readAuthRecord(vaultDir);
  return {
    ok: true,
    available: true,
    configured: Boolean(stored?.clientId && stored?.clientSecret),
    connected: Boolean(stored?.refreshToken),
    clientId: stored?.clientId || '',
    hasClientSecret: Boolean(stored?.clientSecret),
    accountEmail: stored?.accountEmail || null,
    expiresAt: stored?.expiresAt || null,
    flow: activeFlow
      ? {
          flowId: activeFlow.id,
          status: activeFlow.status,
          error: activeFlow.error || null,
          authUrl: activeFlow.authUrl,
        }
      : null,
  };
}

function configureCredentials(vaultDir, input) {
  const { clientId, clientSecret } = parseGoogleCredentialsInput(input);
  const existing = readAuthRecord(vaultDir);
  const sameCredentials =
    existing && existing.clientId === clientId && existing.clientSecret === clientSecret;
  const next = sameCredentials
    ? { ...existing, clientId, clientSecret }
    : { v: 1, clientId, clientSecret };
  writeAuthRecord(vaultDir, next);
  return buildPublicStatus(vaultDir);
}

async function exchangeAuthCode({ clientId, clientSecret, code, codeVerifier, redirectUri }) {
  const params = new URLSearchParams({
    client_id: clientId,
    client_secret: clientSecret,
    code,
    code_verifier: codeVerifier,
    redirect_uri: redirectUri,
    grant_type: 'authorization_code',
  });
  const res = await fetch(TOKEN_ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: params.toString(),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.access_token) {
    const desc = data.error_description || data.error || `HTTP ${res.status}`;
    throw new Error(`Falha ao concluir login no Google: ${desc}`);
  }
  return data;
}

async function startConnectFlow(vaultDir, optionalCredentials) {
  if (
    optionalCredentials &&
    (optionalCredentials.credentialsJson ||
      optionalCredentials.clientId ||
      optionalCredentials.clientSecret)
  ) {
    configureCredentials(vaultDir, optionalCredentials);
  }

  const stored = readAuthRecord(vaultDir);
  if (!stored?.clientId || !stored?.clientSecret) {
    throw new Error('Configure o ID do cliente e a chave secreta do Google Cloud primeiro.');
  }

  cancelActiveFlow('Novo login iniciado.');

  const flowId = crypto.randomBytes(12).toString('hex');
  const codeVerifier = crypto.randomBytes(32).toString('base64url');
  const codeChallenge = crypto.createHash('sha256').update(codeVerifier).digest('base64url');
  const state = crypto.randomBytes(18).toString('base64url');

  const flow = {
    id: flowId,
    state,
    codeVerifier,
    status: 'pending',
    error: null,
    authUrl: '',
    server: null,
    port: 0,
    timer: null,
    waiters: new Set(),
  };

  const server = http.createServer(async (req, res) => {
    try {
    const reqUrl = new URL(req.url || '/', `http://127.0.0.1:${flow.port || 80}`);
    if (reqUrl.pathname === '/favicon.ico') {
      res.writeHead(204);
      res.end();
      return;
    }

    if (flow.status !== 'pending') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(
        renderCallbackPage({
          ok: flow.status === 'done',
          title: flow.status === 'done' ? 'Já conectado' : 'Sessão encerrada',
          subtitle: 'Você pode fechar esta aba e voltar para o pore.',
        }),
      );
      return;
    }

    const returnedState = reqUrl.searchParams.get('state') || '';
    const oauthError = reqUrl.searchParams.get('error');
    const oauthErrorDesc = reqUrl.searchParams.get('error_description');
    const code = reqUrl.searchParams.get('code');

    if (returnedState !== flow.state) {
      res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(
        renderCallbackPage({
          ok: false,
          title: 'Verificação inválida',
          subtitle: 'O código de segurança (state) não confere. Feche esta aba e tente conectar de novo pelo pore.',
        }),
      );
      return;
    }

    if (oauthError || !code) {
      const msg =
        oauthError === 'access_denied'
          ? 'Acesso negado no Google.'
          : oauthErrorDesc || oauthError || 'O Google não retornou o código de autorização.';
      flow.status = 'error';
      flow.error = msg;
      res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(
        renderCallbackPage({
          ok: false,
          title: 'Login não concluído',
          subtitle: msg,
        }),
      );
      closeFlowServer(flow);
      wakeFlowWaiters(flow);
      return;
    }

    try {
      const redirectUri = `http://127.0.0.1:${flow.port}`;
      const tokenData = await exchangeAuthCode({
        clientId: stored.clientId,
        clientSecret: stored.clientSecret,
        code,
        codeVerifier: flow.codeVerifier,
        redirectUri,
      });

      const current = readAuthRecord(vaultDir) || stored;
      const refreshToken = tokenData.refresh_token || current.refreshToken;
      if (!refreshToken) {
        throw new Error(
          'O Google não enviou um token permanente (refresh_token). Remova o acesso do pore. na sua Conta Google e conecte novamente.',
        );
      }

      const email =
        decodeEmailFromIdToken(tokenData.id_token) ||
        (await fetchEmailFromUserInfo(tokenData.access_token)) ||
        current.accountEmail;

      const expiresIn = Number(tokenData.expires_in) || 3600;
      writeAuthRecord(vaultDir, {
        v: 1,
        clientId: stored.clientId,
        clientSecret: stored.clientSecret,
        refreshToken,
        accessToken: tokenData.access_token,
        expiresAt: Date.now() + expiresIn * 1000,
        accountEmail: email,
      });

      flow.status = 'done';
      flow.error = null;
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(
        renderCallbackPage({
          ok: true,
          title: 'Conectado ao Google',
          subtitle: email
            ? `Conta ${email} conectada com renovação automática. Você já pode fechar esta aba e voltar para o pore.`
            : 'Sessão contínua ativada. Você já pode fechar esta aba e voltar para o pore.',
        }),
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Falha ao trocar código de login com o Google.';
      flow.status = 'error';
      flow.error = msg;
      res.writeHead(500, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(
        renderCallbackPage({
          ok: false,
          title: 'Erro ao conectar',
          subtitle: msg,
        }),
      );
    } finally {
      closeFlowServer(flow);
      wakeFlowWaiters(flow);
    }
    } catch {
      if (!res.headersSent) {
        res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
      }
      res.end('Erro interno no callback de autenticação.');
    }
  });

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      server.removeListener('error', reject);
      resolve();
    });
  });

  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  if (!port) {
    server.close();
    throw new Error('Não foi possível abrir porta local para o login do Google.');
  }

  flow.server = server;
  flow.port = port;
  const redirectUri = `http://127.0.0.1:${port}`;
  const authParams = new URLSearchParams({
    client_id: stored.clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: SCOPE,
    code_challenge: codeChallenge,
    code_challenge_method: 'S256',
    access_type: 'offline',
    prompt: 'consent',
    state,
  });
  flow.authUrl = `${AUTH_ENDPOINT}?${authParams.toString()}`;

  flow.timer = setTimeout(() => {
    if (flow.status === 'pending') {
      flow.status = 'error';
      flow.error = 'Tempo limite de login esgotado. Tente conectar novamente.';
      closeFlowServer(flow);
      wakeFlowWaiters(flow);
    }
  }, FLOW_TIMEOUT_MS);
  if (typeof flow.timer.unref === 'function') flow.timer.unref();

  activeFlow = flow;
  openSystemBrowser(flow.authUrl);

  return { ok: true, flowId: flow.id, authUrl: flow.authUrl };
}

async function refreshAccessToken(vaultDir) {
  const existingPromise = refreshPromisesByVault.get(vaultDir);
  if (existingPromise) return existingPromise;

  const task = (async () => {
    const stored = readAuthRecord(vaultDir);
    if (!stored?.refreshToken || !stored?.clientId || !stored?.clientSecret) {
      return {
        statusCode: 401,
        payload: { ok: false, needsAuth: true, error: 'Conecte sua conta do Google.' },
      };
    }

    let res;
    try {
      const params = new URLSearchParams({
        client_id: stored.clientId,
        client_secret: stored.clientSecret,
        refresh_token: stored.refreshToken,
        grant_type: 'refresh_token',
      });
      res = await fetch(TOKEN_ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: params.toString(),
      });
    } catch {
      return {
        statusCode: 502,
        payload: {
          ok: false,
          needsAuth: false,
          error: 'Falha temporária de rede ao renovar sessão do Google.',
        },
      };
    }

    const data = await res.json().catch(() => ({}));
    if (res.ok && data.access_token) {
      const expiresIn = Number(data.expires_in) || 3600;
      const expiresAt = Date.now() + expiresIn * 1000;
      const nextEmail = decodeEmailFromIdToken(data.id_token) || stored.accountEmail;
      writeAuthRecord(vaultDir, {
        ...stored,
        accessToken: data.access_token,
        expiresAt,
        refreshToken: data.refresh_token || stored.refreshToken,
        accountEmail: nextEmail,
      });
      return {
        statusCode: 200,
        payload: {
          ok: true,
          accessToken: data.access_token,
          expiresAt,
          accountEmail: nextEmail || null,
        },
      };
    }

    const errCode = String(data.error || '');
    if (
      (res.status === 400 || res.status === 401) &&
      (errCode === 'invalid_grant' || errCode === 'unauthorized_client' || errCode === 'invalid_client')
    ) {
      writeAuthRecord(vaultDir, {
        v: 1,
        clientId: stored.clientId,
        clientSecret: stored.clientSecret,
      });
      return {
        statusCode: 401,
        payload: {
          ok: false,
          needsAuth: true,
          error:
            'Acesso ao Google expirado ou revogado. Reconecte sua conta (dica: publique o app no Google Cloud para não expirar em 7 dias).',
        },
      };
    }

    return {
      statusCode: 502,
      payload: {
        ok: false,
        needsAuth: false,
        error: data.error_description || data.error || 'Falha temporária ao renovar sessão do Google.',
      },
    };
  })().finally(() => {
    refreshPromisesByVault.delete(vaultDir);
  });

  refreshPromisesByVault.set(vaultDir, task);
  return task;
}

async function disconnectGoogle(vaultDir) {
  cancelActiveFlow('Desconectado.');
  const stored = readAuthRecord(vaultDir);
  const tokenToRevoke = stored?.refreshToken || stored?.accessToken;
  if (tokenToRevoke) {
    try {
      await fetch(REVOKE_ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ token: tokenToRevoke }).toString(),
      });
    } catch {
      // best-effort revoke
    }
  }
  if (stored?.clientId && stored?.clientSecret) {
    writeAuthRecord(vaultDir, {
      v: 1,
      clientId: stored.clientId,
      clientSecret: stored.clientSecret,
    });
  } else {
    try {
      const p = authFilePath(vaultDir);
      if (fs.existsSync(p)) fs.unlinkSync(p);
    } catch {
      // ignore
    }
  }
  return buildPublicStatus(vaultDir);
}

export async function handleGoogleAuthRoute(req, res, urlObj, readJsonBody, sendJson, vaultDir) {
  const pathname = urlObj.pathname;

  if (pathname === '/__pore_google/status' && req.method === 'GET') {
    sendJson(res, 200, buildPublicStatus(vaultDir));
    return true;
  }

  if (pathname === '/__pore_google/configure' && req.method === 'POST') {
    try {
      const body = await readJsonBody(req);
      const status = configureCredentials(vaultDir, body);
      sendJson(res, 200, status);
    } catch (err) {
      sendJson(res, 400, { ok: false, error: err instanceof Error ? err.message : 'Credenciais inválidas.' });
    }
    return true;
  }

  if (pathname === '/__pore_google/connect' && req.method === 'POST') {
    try {
      const body = await readJsonBody(req).catch(() => ({}));
      const result = await startConnectFlow(vaultDir, body);
      sendJson(res, 200, result);
    } catch (err) {
      sendJson(res, 400, { ok: false, error: err instanceof Error ? err.message : 'Erro ao iniciar login.' });
    }
    return true;
  }

  if (pathname === '/__pore_google/cancel' && req.method === 'POST') {
    cancelActiveFlow('Login cancelado pelo usuário.');
    sendJson(res, 200, { ok: true });
    return true;
  }

  if (pathname === '/__pore_google/wait' && req.method === 'GET') {
    const flowId = urlObj.searchParams.get('flowId') || '';
    const flow = activeFlow;
    if (!flow || (flowId && flow.id !== flowId)) {
      const stored = readAuthRecord(vaultDir);
      sendJson(res, 200, {
        ok: true,
        status: stored?.refreshToken ? 'done' : 'cancelled',
        error: stored?.refreshToken ? null : 'Nenhum login em andamento.',
        connected: Boolean(stored?.refreshToken),
        accountEmail: stored?.accountEmail || null,
      });
      return true;
    }

    if (flow.status === 'pending') {
      await new Promise((resolve) => {
        let settled = false;
        const done = () => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          flow.waiters.delete(done);
          req.removeListener('close', done);
          resolve();
        };
        const timer = setTimeout(done, WAIT_POLL_MS);
        flow.waiters.add(done);
        req.once('close', done);
      });
    }

    if (res.writableEnded || res.destroyed) return true;
    const stored = readAuthRecord(vaultDir);
    sendJson(res, 200, {
      ok: true,
      status: flow.status,
      error: flow.error || null,
      connected: Boolean(stored?.refreshToken),
      accountEmail: stored?.accountEmail || null,
    });
    return true;
  }

  if (pathname === '/__pore_google/token' && req.method === 'POST') {
    const body = await readJsonBody(req).catch(() => ({}));
    const forceRefresh = Boolean(body?.forceRefresh);
    const stored = readAuthRecord(vaultDir);

    if (!stored?.refreshToken) {
      sendJson(res, 401, { ok: false, needsAuth: true, error: 'Conecte sua conta do Google.' });
      return true;
    }

    if (
      !forceRefresh &&
      stored.accessToken &&
      typeof stored.expiresAt === 'number' &&
      stored.expiresAt > Date.now() + TOKEN_REFRESH_MARGIN_MS
    ) {
      sendJson(res, 200, {
        ok: true,
        accessToken: stored.accessToken,
        expiresAt: stored.expiresAt,
        accountEmail: stored.accountEmail || null,
      });
      return true;
    }

    const result = await refreshAccessToken(vaultDir);
    sendJson(res, result.statusCode, result.payload);
    return true;
  }

  if (pathname === '/__pore_google/disconnect' && req.method === 'POST') {
    const status = await disconnectGoogle(vaultDir);
    sendJson(res, 200, status);
    return true;
  }

  sendJson(res, 404, { ok: false, error: 'Rota Google Auth não encontrada.' });
  return true;
}
