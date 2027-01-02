import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

/**
 * What the app asks Google for. Each has a key of its own, in a file of its own, so that whoever only
 * wants the notes in the Drive is never asked for the calendar, and each goes on without the others.
 */
const SERVICES = {
  // Alone, it is one screen to accept. With 'email' too, Google shows another, with a box to tick
  // for the Drive, and whoever leaves it unticked comes in without the permission.
  drive: {
    scope: 'https://www.googleapis.com/auth/drive.appdata',
    file: 'google-auth.json',
    account: 'https://www.googleapis.com/drive/v3/about?fields=user(emailAddress)',
    emailIn: (body) => body?.user?.emailAddress,
  },
  calendar: {
    scope: 'https://www.googleapis.com/auth/calendar.readonly',
    file: 'google-calendar.json',
    // The main calendar of an account goes by its e-mail.
    account: 'https://www.googleapis.com/calendar/v3/calendars/primary?fields=id',
    emailIn: (body) => body?.id,
    whose: 'Agenda de',
    refused: 'O Google não deixou o pore. ler a sua agenda. Conecte de novo e permita na página dele.',
  },
  mail: {
    // Who wrote, the subject and the date. With it, Google never hands over what a message says.
    scope: 'https://www.googleapis.com/auth/gmail.metadata',
    file: 'google-mail.json',
    account: 'https://gmail.googleapis.com/gmail/v1/users/me/profile?fields=emailAddress',
    emailIn: (body) => body?.emailAddress,
    whose: 'Gmail de',
    refused: 'O Google não deixou o pore. ver a lista dos seus e-mails. Conecte de novo e permita na página dele.',
  },
};
const serviceOf = (name) => (name === 'calendar' || name === 'mail' ? name : 'drive');
/** What says who the person is. Only asked for to open an account, never for the Drive alone. */
const WHO = 'openid email';
const AUTH_ENDPOINT = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_ENDPOINT = 'https://oauth2.googleapis.com/token';
const REVOKE_ENDPOINT = 'https://oauth2.googleapis.com/revoke';
const CLIENT_ID_RE = /^[\w-]+\.apps\.googleusercontent\.com$/;
const FLOW_TIMEOUT_MS = 3 * 60 * 1000;
const WAIT_POLL_MS = 20_000;
const TOKEN_REFRESH_MARGIN_MS = 120_000;
const OAUTH_FETCH_TIMEOUT_MS = 15_000;
/** The registration that comes with the app, put there by google-client.mjs when it is built. */
const BUILT_IN_CLIENT = path.join(path.dirname(fileURLToPath(import.meta.url)), 'google-client.json');

/** `code` tells the page what to do about it. */
class SignInError extends Error {
  constructor(message, code) {
    super(message);
    this.code = code;
  }
}

class GoogleConfigError extends Error {
  constructor(message) {
    super(message);
    this.name = 'GoogleConfigError';
  }
}

const OAUTH_CALLBACK_ERRORS = {
  access_denied: 'O acesso não foi permitido na página do Google.',
  invalid_request: 'O pedido de login enviado ao Google foi inválido.',
  unauthorized_client: 'O Google não autorizou este cliente OAuth.',
  server_error: 'O Google encontrou um erro temporário ao autenticar.',
  temporarily_unavailable: 'O serviço de login do Google está temporariamente indisponível.',
};

const OAUTH_DEFAULT_ERROR =
  'O Google não concluiu a autorização. Feche esta aba e tente novamente pelo pore.';

function stateMatches(returnedState, expectedState) {
  const a = Buffer.from(String(returnedState || ''), 'utf8');
  const b = Buffer.from(String(expectedState || ''), 'utf8');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function sendCallbackHtml(res, statusCode, opts) {
  const csp = opts.ok
    ? "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'"
    : "default-src 'none'; style-src 'unsafe-inline'";
  res.writeHead(statusCode, {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': csp,
  });
  res.end(renderCallbackPage(opts));
}

export function resolveVaultDir(rootDir) {
  const configured = process.env.PORE_VAULT_DIR;
  const primary =
    configured && configured.trim()
      ? path.resolve(configured.trim())
      : path.join(os.homedir(), 'Documents', 'PoreVault');
  try {
    fs.mkdirSync(primary, { recursive: true, mode: 0o700 });
    fs.mkdirSync(path.join(primary, 'snapshots'), { recursive: true, mode: 0o700 });
    return primary;
  } catch {
    const fallback = path.join(rootDir, '.pore-vault');
    fs.mkdirSync(fallback, { recursive: true, mode: 0o700 });
    fs.mkdirSync(path.join(fallback, 'snapshots'), { recursive: true, mode: 0o700 });
    return fallback;
  }
}

function authFilePath(vaultDir, service) {
  return path.join(vaultDir, SERVICES[service].file);
}

function readStoredCredentials(vaultDir, service = 'drive') {
  try {
    const p = authFilePath(vaultDir, service);
    if (!fs.existsSync(p)) return null;
    const raw = JSON.parse(fs.readFileSync(p, 'utf8'));
    if (!raw || typeof raw !== 'object') return null;
    return {
      v: 1,
      clientId: typeof raw.clientId === 'string' ? raw.clientId.trim() : '',
      clientSecret: typeof raw.clientSecret === 'string' ? raw.clientSecret.trim() : '',
      builtIn: raw.builtIn === true,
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

function saveStoredCredentials(vaultDir, record, service = 'drive') {
  const filePath = authFilePath(vaultDir, service);
  fs.mkdirSync(path.dirname(filePath), { recursive: true, mode: 0o700 });
  const tmpPath = `${filePath}.tmp-${process.pid}-${Date.now()}-${crypto.randomBytes(6).toString('hex')}`;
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
    throw new GoogleConfigError('Dados de credenciais inválidos.');
  }

  let clientId = '';
  let clientSecret = '';

  if (input.credentialsJson !== undefined && input.credentialsJson !== null && input.credentialsJson !== '') {
    let parsed = input.credentialsJson;
    if (typeof parsed === 'string') {
      try {
        parsed = JSON.parse(parsed);
      } catch {
        throw new GoogleConfigError('Arquivo JSON do Google Cloud inválido.');
      }
    }
    if (!parsed || typeof parsed !== 'object') {
      throw new GoogleConfigError('Estrutura do arquivo JSON do Google Cloud inválida.');
    }
    if (parsed.web) {
      throw new GoogleConfigError('Esse arquivo é de um app da Web. Na página do Google, crie um do tipo App para computador.');
    }
    const section = parsed.installed && typeof parsed.installed === 'object' ? parsed.installed : parsed;
    clientId = String(section.client_id ?? section.clientId ?? '').trim();
    clientSecret = String(section.client_secret ?? section.clientSecret ?? '').trim();
  } else {
    clientId = String(input.clientId ?? input.client_id ?? '').trim();
    clientSecret = String(input.clientSecret ?? input.client_secret ?? '').trim();
  }

  if (!CLIENT_ID_RE.test(clientId)) {
    throw new GoogleConfigError('O ID do cliente deve terminar em .apps.googleusercontent.com.');
  }
  if (!clientSecret || clientSecret.length < 8) {
    throw new GoogleConfigError('Informe a chave secreta do cliente (Client Secret) do Google Cloud.');
  }
  return { clientId, clientSecret };
}

function builtInClient() {
  try {
    const file = process.env.PORE_GOOGLE_CLIENT_FILE || BUILT_IN_CLIENT;
    return { ...parseGoogleCredentialsInput({ credentialsJson: fs.readFileSync(file, 'utf8') }), builtIn: true };
  } catch {
    return null;
  }
}

/** What to sign in with: the registration the person brought, or else the one of the app. */
function clientFor(stored) {
  const kept =
    stored?.clientId && stored?.clientSecret
      ? { clientId: stored.clientId, clientSecret: stored.clientSecret, builtIn: stored.builtIn }
      : null;
  return kept && !kept.builtIn ? kept : builtInClient() ?? kept;
}

async function fetchAccountEmail(accessToken, service) {
  try {
    const res = await fetch(SERVICES[service].account, {
      headers: { Authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(OAUTH_FETCH_TIMEOUT_MS),
    });
    if (!res.ok) return undefined;
    const email = SERVICES[service].emailIn(await res.json());
    return typeof email === 'string' && email.includes('@') ? email : undefined;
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

const HTML_ESCAPE_MAP = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

function escapeHtml(text) {
  return String(text ?? '').replace(/[&<>"']/g, (ch) => HTML_ESCAPE_MAP[ch]);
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
const refreshPromises = new Map();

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

function buildPublicStatus(vaultDir, service = 'drive') {
  const stored = readStoredCredentials(vaultDir, service);
  const client = clientFor(readStoredCredentials(vaultDir));
  const ownClient = Boolean(client && !client.builtIn);
  return {
    ok: true,
    available: true,
    configured: Boolean(client),
    connected: Boolean(stored?.refreshToken),
    ownClient,
    builtIn: Boolean(builtInClient()),
    clientId: ownClient ? client.clientId : '',
    accountEmail: stored?.accountEmail || null,
  };
}

function removeStoredCredentials(vaultDir, service = 'drive') {
  try {
    fs.rmSync(authFilePath(vaultDir, service), { force: true });
  } catch {
    // Held by another program: what is in it no longer opens anything.
  }
}

function configureCredentials(vaultDir, input) {
  if (input?.builtIn) {
    if (!builtInClient()) throw new GoogleConfigError('Este app não veio registrado no Google.');
    removeStoredCredentials(vaultDir);
    return buildPublicStatus(vaultDir);
  }
  const { clientId, clientSecret } = parseGoogleCredentialsInput(input);
  const existing = readStoredCredentials(vaultDir);
  const sameCredentials =
    existing && existing.clientId === clientId && existing.clientSecret === clientSecret;
  const next = sameCredentials
    ? { ...existing, builtIn: false }
    : { v: 1, clientId, clientSecret };
  saveStoredCredentials(vaultDir, next);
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
    signal: AbortSignal.timeout(OAUTH_FETCH_TIMEOUT_MS),
  });
  const data = await res.json().catch(() => ({}));
  if (data.error === 'invalid_client' || data.error === 'unauthorized_client') {
    throw new SignInError('O Google não reconhece o registro do pore.: foi apagado, ou a chave está errada.', 'unregistered');
  }
  if (!res.ok || !data.access_token) {
    const desc = data.error_description || data.error || `HTTP ${res.status}`;
    throw new Error(`Falha ao concluir login no Google: ${desc}`);
  }
  return data;
}

/** The e-mail in the proof. It came from Google itself, so there is nothing to check in it. */
function emailInProof(idToken) {
  try {
    const { email } = JSON.parse(Buffer.from(idToken.split('.')[1], 'base64url').toString('utf8'));
    return typeof email === 'string' && email.includes('@') ? email : undefined;
  } catch {
    return undefined;
  }
}

/**
 * `chooseAccount`: shows every account of the browser, instead of going back to the last one.
 * `nonce`: brings back the proof of who it is too, with this number in it. Only with the Drive.
 */
async function startConnectFlow(vaultDir, { chooseAccount = false, nonce, service: asked } = {}) {
  const service = serviceOf(asked);
  const { scope } = SERVICES[service];
  const proves = service === 'drive' && typeof nonce === 'string' && /^[0-9a-f]{64}$/.test(nonce);
  const stored = readStoredCredentials(vaultDir, service);
  // A registration that the person brought is kept with the Drive, and serves for all.
  const main = service === 'drive' ? stored : readStoredCredentials(vaultDir);
  const client = clientFor(main);
  if (!client) throw new SignInError('Falta registrar o pore. no Google.', 'unregistered');

  cancelActiveFlow('Novo login iniciado.');

  const flowId = crypto.randomBytes(12).toString('hex');
  const codeVerifier = crypto.randomBytes(32).toString('base64url');
  const codeChallenge = crypto.createHash('sha256').update(codeVerifier).digest('base64url');
  const state = crypto.randomBytes(18).toString('base64url');

  const flow = {
    id: flowId,
    service,
    state,
    codeVerifier,
    status: 'pending',
    error: null,
    code: null,
    authUrl: '',
    server: null,
    port: 0,
    timer: null,
    /** Only here, in memory, until the page takes it. */
    idToken: undefined,
    drive: true,
    accountEmail: undefined,
    waiters: new Set(),
  };

  const finishCallbackError = (res, oauthError) => {
    const msg =
      (oauthError && Object.prototype.hasOwnProperty.call(OAUTH_CALLBACK_ERRORS, oauthError)
        ? OAUTH_CALLBACK_ERRORS[oauthError]
        : null) || OAUTH_DEFAULT_ERROR;
    flow.status = 'error';
    flow.error = msg;
    sendCallbackHtml(res, 400, {
      ok: false,
      title: 'Login não concluído',
      subtitle: msg,
    });
    closeFlowServer(flow);
    wakeFlowWaiters(flow);
  };

  const handleCallbackRequest = async (req, res) => {
    const reqUrl = new URL(req.url || '/', `http://127.0.0.1:${flow.port || 80}`);
    if (reqUrl.pathname === '/favicon.ico') {
      res.writeHead(204);
      res.end();
      return;
    }

    if (flow.status !== 'pending') {
      sendCallbackHtml(res, 200, {
        ok: flow.status === 'done',
        title: flow.status === 'done' ? 'Já conectado' : 'Sessão encerrada',
        subtitle: 'Você pode fechar esta aba e voltar para o pore.',
      });
      return;
    }

    const returnedState = reqUrl.searchParams.get('state') || '';
    const oauthError = reqUrl.searchParams.get('error');
    const code = reqUrl.searchParams.get('code');

    if (!stateMatches(returnedState, flow.state)) {
      sendCallbackHtml(res, 400, {
        ok: false,
        title: 'Verificação inválida',
        subtitle: 'O código de segurança (state) não confere. Feche esta aba e tente conectar de novo pelo pore.',
      });
      return;
    }

    if (oauthError) {
      finishCallbackError(res, oauthError);
      return;
    }

    if (!code) {
      finishCallbackError(res, '');
      return;
    }

    try {
      const redirectUri = `http://127.0.0.1:${flow.port}`;
      const tokenData = await exchangeAuthCode({
        clientId: client.clientId,
        clientSecret: client.clientSecret,
        code,
        codeVerifier: flow.codeVerifier,
        redirectUri,
      });

      const granted = String(tokenData.scope ?? '').split(' ').includes(scope);
      if (service !== 'drive' && !granted) throw new SignInError(SERVICES[service].refused);

      if (proves) {
        if (!tokenData.id_token) throw new SignInError('O Google não disse qual é a conta. Tente entrar de novo.');
        flow.idToken = tokenData.id_token;
        flow.accountEmail = emailInProof(tokenData.id_token);
        // With more than one thing asked for, Google lets the person leave the Drive out.
        flow.drive = granted;
        if (!flow.drive) {
          // What is kept is of whoever was in before.
          if (stored && !stored.builtIn) saveStoredCredentials(vaultDir, client);
          else removeStoredCredentials(vaultDir);
          flow.status = 'done';
          sendCallbackHtml(res, 200, {
            ok: true,
            title: 'Você entrou no pore.',
            subtitle: 'As fotos e os arquivos ficam só neste PC, porque o Drive não foi permitido. Você já pode fechar esta aba.',
          });
          return;
        }
      }

      // The old one only serves the account and the registration it was given to.
      const same = !chooseAccount && stored?.clientId === client.clientId;
      const refreshToken = tokenData.refresh_token || (same && stored.refreshToken);
      if (!refreshToken) {
        throw new SignInError(
          'O Google não enviou um token permanente (refresh_token). Remova o acesso do pore. na sua Conta Google e conecte novamente.',
          'no_refresh_token',
        );
      }

      const email = flow.accountEmail || (await fetchAccountEmail(tokenData.access_token, service)) || (same ? stored.accountEmail : undefined);

      const expiresIn = Number(tokenData.expires_in) || 3600;
      saveStoredCredentials(vaultDir, {
        ...client,
        refreshToken,
        accessToken: tokenData.access_token,
        expiresAt: Date.now() + expiresIn * 1000,
        accountEmail: email,
      }, service);

      flow.status = 'done';
      flow.error = null;
      sendCallbackHtml(res, 200, {
        ok: true,
        title: 'Conectado ao Google',
        subtitle: email
          ? `${SERVICES[service].whose ?? 'Conta'} ${email} conectada com renovação automática. Você já pode fechar esta aba e voltar para o pore.`
          : 'Sessão contínua ativada. Você já pode fechar esta aba e voltar para o pore.',
      });
    } catch (err) {
      const msg = err instanceof SignInError ? err.message : 'Falha ao trocar código de login com o Google.';
      flow.status = 'error';
      flow.error = msg;
      flow.code = err?.code ?? null;
      sendCallbackHtml(res, 500, {
        ok: false,
        title: 'Erro ao conectar',
        subtitle: msg,
      });
    } finally {
      closeFlowServer(flow);
      wakeFlowWaiters(flow);
    }
  };

  const server = http.createServer((req, res) => {
    void handleCallbackRequest(req, res).catch(() => {
      if (!res.headersSent) {
        res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
      }
      if (!res.writableEnded) {
        res.end('Erro interno no callback de autenticação.');
      }
    });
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
    client_id: client.clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: proves ? `${WHO} ${scope}` : scope,
    ...(proves ? { nonce } : {}),
    code_challenge: codeChallenge,
    code_challenge_method: 'S256',
    access_type: 'offline',
    prompt: chooseAccount ? 'select_account consent' : 'consent',
    state,
  });
  const known = stored?.accountEmail || main?.accountEmail;
  if (!chooseAccount && known) authParams.set('login_hint', known);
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

async function refreshAccessToken(vaultDir, service) {
  const key = authFilePath(vaultDir, service);
  const existingPromise = refreshPromises.get(key);
  if (existingPromise) return existingPromise;

  const task = (async () => {
    const stored = readStoredCredentials(vaultDir, service);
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
        signal: AbortSignal.timeout(OAUTH_FETCH_TIMEOUT_MS),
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
      saveStoredCredentials(vaultDir, {
        ...stored,
        accessToken: data.access_token,
        expiresAt,
        refreshToken: data.refresh_token || stored.refreshToken,
      }, service);
      return {
        statusCode: 200,
        payload: {
          ok: true,
          accessToken: data.access_token,
          expiresAt,
          accountEmail: stored.accountEmail || null,
        },
      };
    }

    const errCode = String(data.error || '');
    if (
      (res.status === 400 || res.status === 401) &&
      (errCode === 'invalid_grant' || errCode === 'unauthorized_client' || errCode === 'invalid_client')
    ) {
      // Who it was stays, so that signing in again is with the same account.
      const { clientId, clientSecret, builtIn, accountEmail } = stored;
      saveStoredCredentials(vaultDir, { clientId, clientSecret, builtIn, accountEmail }, service);
      return {
        statusCode: 401,
        payload: {
          ok: false,
          needsAuth: true,
          error:
            'A sessão com o Google terminou. Se isso acontece toda semana, o registro do app está em modo de teste no Google Cloud: publique-o lá.',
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
    refreshPromises.delete(key);
  });

  refreshPromises.set(key, task);
  return task;
}

/**
 * Out of the calendar or of the mail alone, its key is only forgotten here: for Google a permission
 * taken back is all of them, and the notes of every device of the person would stop too.
 */
function disconnectOne(vaultDir, service) {
  if (activeFlow?.service === service) cancelActiveFlow('Desconectado.');
  removeStoredCredentials(vaultDir, service);
  return buildPublicStatus(vaultDir, service);
}

async function disconnectGoogle(vaultDir) {
  cancelActiveFlow('Desconectado.');
  for (const service of Object.keys(SERVICES)) if (service !== 'drive') removeStoredCredentials(vaultDir, service);
  const stored = readStoredCredentials(vaultDir);
  const tokenToRevoke = stored?.refreshToken || stored?.accessToken;
  if (tokenToRevoke) {
    try {
      await fetch(REVOKE_ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ token: tokenToRevoke }).toString(),
        signal: AbortSignal.timeout(OAUTH_FETCH_TIMEOUT_MS),
      });
    } catch {
      // best-effort revoke
    }
  }
  if (stored?.clientId && stored?.clientSecret && !stored.builtIn) {
    saveStoredCredentials(vaultDir, { clientId: stored.clientId, clientSecret: stored.clientSecret });
  } else {
    removeStoredCredentials(vaultDir);
  }
  return buildPublicStatus(vaultDir);
}

export async function handleGoogleAuthRoute(req, res, urlObj, readJsonBody, sendJson, vaultDir) {
  const pathname = urlObj.pathname;

  if (pathname === '/__pore_google/status' && req.method === 'GET') {
    sendJson(res, 200, buildPublicStatus(vaultDir, serviceOf(urlObj.searchParams.get('service'))));
    return true;
  }

  if (pathname === '/__pore_google/configure' && req.method === 'POST') {
    try {
      const body = await readJsonBody(req);
      const status = configureCredentials(vaultDir, body);
      sendJson(res, 200, status);
    } catch (err) {
      const msg = err instanceof GoogleConfigError || err instanceof SignInError
        ? err.message
        : 'Credenciais inválidas.';
      sendJson(res, 400, { ok: false, error: msg });
    }
    return true;
  }

  if (pathname === '/__pore_google/connect' && req.method === 'POST') {
    try {
      const body = await readJsonBody(req).catch(() => ({}));
      const result = await startConnectFlow(vaultDir, body);
      sendJson(res, 200, result);
    } catch (err) {
      const msg = err instanceof SignInError || err instanceof GoogleConfigError
        ? err.message
        : 'Erro ao iniciar login.';
      sendJson(res, 400, {
        ok: false,
        error: msg,
        code: err instanceof SignInError ? (err.code ?? null) : null,
      });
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
      const stored = readStoredCredentials(vaultDir, serviceOf(urlObj.searchParams.get('service')));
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
    const stored = readStoredCredentials(vaultDir, flow.service);
    const { idToken } = flow;
    flow.idToken = undefined;
    sendJson(res, 200, {
      ok: true,
      status: flow.status,
      error: flow.error || null,
      code: flow.code,
      connected: Boolean(stored?.refreshToken),
      accountEmail: flow.accountEmail || stored?.accountEmail || null,
      drive: flow.drive,
      idToken,
    });
    return true;
  }

  if (pathname === '/__pore_google/token' && req.method === 'POST') {
    const body = await readJsonBody(req).catch(() => ({}));
    const forceRefresh = Boolean(body?.forceRefresh);
    const service = serviceOf(body?.service);
    const stored = readStoredCredentials(vaultDir, service);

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

    const result = await refreshAccessToken(vaultDir, service);
    sendJson(res, result.statusCode, result.payload);
    return true;
  }

  if (pathname === '/__pore_google/disconnect' && req.method === 'POST') {
    const body = await readJsonBody(req).catch(() => ({}));
    const service = serviceOf(body?.service);
    const status = service === 'drive' ? await disconnectGoogle(vaultDir) : disconnectOne(vaultDir, service);
    sendJson(res, 200, status);
    return true;
  }

  sendJson(res, 404, { ok: false, error: 'Rota Google Auth não encontrada.' });
  return true;
}
