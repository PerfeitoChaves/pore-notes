import crypto from 'node:crypto';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { handleGrammarCheck, handleIcsFetch, handleLinkPreview, handlePlaceSearch } from './web-bridge.mjs';
import { handleGoogleAuthRoute, resolveVaultDir } from './google-auth.mjs';
import { createNeuralVoice } from './neural-voice.mjs';
import { handleAiRoute } from './ai-bridge.mjs';
import { createCofre } from './cofre.mjs';
import { createCopies } from './copies.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const DIST_DIR = path.join(ROOT_DIR, 'dist');

const PORT = Number(process.env.PORE_PORT || 45771);
const HOST = '127.0.0.1';
const MANAGED = process.argv.includes('--managed');
const MAX_JSON_BODY_BYTES = 32 * 1024 * 1024;
const MAX_DAILY_SNAPSHOTS = 14;

const VAULT_DIR = resolveVaultDir(ROOT_DIR);
const SNAPSHOTS_DIR = path.join(VAULT_DIR, 'snapshots');
const QUICK_CAPTURE_PATH = path.join(VAULT_DIR, 'quick-capture.json');
const neuralVoice = createNeuralVoice({ assets: path.join(DIST_DIR, 'voice') });
const cofre = createCofre({ dir: path.join(VAULT_DIR, 'cofre') });
const copies = createCopies({ dir: path.join(VAULT_DIR, 'copias') });

const ALLOWED_ORIGINS = new Set([
  `http://127.0.0.1:${PORT}`,
  `http://localhost:${PORT}`,
]);

const ALLOWED_HOSTS = new Set([
  `127.0.0.1:${PORT}`,
  `localhost:${PORT}`,
]);

const CSP_HEADER =
  "default-src 'self'; script-src 'self' 'wasm-unsafe-eval' https://accounts.google.com/gsi/client; style-src 'self' 'unsafe-inline' https://accounts.google.com/gsi/style; font-src 'self' data: blob:; img-src 'self' blob: data: https: http:; media-src 'self' blob: data: https: http:; frame-src 'self' blob: https://www.youtube-nocookie.com https://player.vimeo.com https://accounts.google.com; worker-src 'self' blob:; object-src 'none'; connect-src 'self' blob: data: https://api.github.com https://www.googleapis.com https://gmail.googleapis.com https://accounts.google.com https://generativelanguage.googleapis.com https://aiplatform.googleapis.com https://huggingface.co https://*.hf.co https://raw.githubusercontent.com https://*.supabase.co wss://*.supabase.co https://*.supabase.in wss://*.supabase.in; base-uri 'self'; frame-ancestors 'none'";

function findDesktopChromium() {
  if (process.platform === 'win32') {
    const localApp = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
    const pf = process.env.ProgramFiles || 'C:\\Program Files';
    const pf86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
    const candidates = [
      path.join(pf86, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
      path.join(pf, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
      path.join(pf, 'Google', 'Chrome', 'Application', 'chrome.exe'),
      path.join(pf86, 'Google', 'Chrome', 'Application', 'chrome.exe'),
      path.join(localApp, 'Google', 'Chrome', 'Application', 'chrome.exe'),
      path.join(pf, 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe'),
    ];
    for (const c of candidates) {
      try {
        if (c && fs.existsSync(c)) return c;
      } catch {
        // ignore fs errors
      }
    }
    return null;
  }

  if (process.platform === 'linux') {
    const linuxBins = [
      '/usr/bin/google-chrome',
      '/usr/bin/google-chrome-stable',
      '/usr/bin/chromium',
      '/usr/bin/chromium-browser',
      '/usr/bin/brave-browser',
      '/usr/bin/microsoft-edge',
      '/snap/bin/chromium',
    ];
    for (const c of linuxBins) {
      try {
        if (fs.existsSync(c)) return c;
      } catch {
        // ignore fs errors
      }
    }
  }
  return null;
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.txt': 'text/plain; charset=utf-8',
};

let lastHeartbeatAt = Date.now();
const startedAt = Date.now();
let byeReceivedAt = 0;

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(body);
}

function isTrustedLocalRequest(req, requireClientHeader = true, allowVerifiedOriginFallback = false) {
  const host = String(req.headers.host || '').toLowerCase();
  if (!ALLOWED_HOSTS.has(host)) {
    return false;
  }
  const rawOrigin = req.headers.origin;
  const origin = rawOrigin ? String(rawOrigin).toLowerCase() : '';
  if (origin && !ALLOWED_ORIGINS.has(origin)) {
    return false;
  }
  if (requireClientHeader) {
    const hasHeader = req.headers['x-pore-client'] === '1';
    const hasVerifiedOrigin = Boolean(allowVerifiedOriginFallback && origin && ALLOWED_ORIGINS.has(origin));
    if (!hasHeader && !hasVerifiedOrigin) {
      return false;
    }
  }
  return true;
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    let settled = false;
    req.on('data', (chunk) => {
      if (settled) return;
      total += chunk.length;
      if (total > MAX_JSON_BODY_BYTES) {
        settled = true;
        chunks.length = 0;
        req.resume();
        reject(new Error('PAYLOAD_TOO_LARGE'));
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (settled) return;
      try {
        const raw = Buffer.concat(chunks).toString('utf8');
        settled = true;
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        settled = true;
        reject(new Error('INVALID_JSON'));
      }
    });
    req.on('error', (err) => {
      if (!settled) {
        settled = true;
        reject(err);
      }
    });
  });
}

function writeJsonAtomic(filePath, payload) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.tmp-${process.pid}-${Date.now()}-${crypto.randomBytes(6).toString('hex')}`;
  const file = fs.openSync(tmpPath, 'w', 0o600);
  try {
    fs.writeFileSync(file, JSON.stringify(payload), 'utf8');
    // On the disk before it takes the name of the good one: with the power cut in between, neither would be.
    fs.fsyncSync(file);
  } finally {
    fs.closeSync(file);
  }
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

function readJsonSafe(filePath) {
  try {
    if (!fs.existsSync(filePath)) return null;
    const raw = fs.readFileSync(filePath, 'utf8');
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

const isRecord = (rec) => Boolean(rec) && typeof rec.savedAt === 'number' && 'data' in rec;

/**
 * The pages, or the folders, as they are on the disk. One that is there and does not open, as when
 * another program holds it, is an error and not an empty disk: the app would start anew over it. One
 * that is broken is put aside, and the copy of the last day that has one takes its place.
 */
function readVaultRecord(key) {
  const filePath = path.join(VAULT_DIR, `${key}.json`);
  let raw;
  try {
    raw = fs.readFileSync(filePath, 'utf8');
  } catch (err) {
    if (err.code === 'ENOENT') return null;
    throw err;
  }
  try {
    const record = JSON.parse(raw);
    if (isRecord(record)) return record;
  } catch {
    // Broken.
  }
  fs.renameSync(filePath, path.join(VAULT_DIR, `${key}-danificado-${Date.now()}.json`));
  if (key !== 'notes') return null;
  return listSnapshotFiles().reverse().map((name) => readJsonSafe(path.join(SNAPSHOTS_DIR, name))).find(isRecord) ?? null;
}

function listSnapshotFiles() {
  try {
    if (!fs.existsSync(SNAPSHOTS_DIR)) return [];
    return fs
      .readdirSync(SNAPSHOTS_DIR)
      .filter((name) => /^notes-\d{4}-\d{2}-\d{2}\.json$/.test(name))
      .sort();
  } catch {
    return [];
  }
}

function localDateKey(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function maybeWriteDailySnapshot(notesRecord) {
  // Local calendar day, so a late-evening save does not count as "tomorrow" (UTC).
  const today = localDateKey();
  const snapPath = path.join(SNAPSHOTS_DIR, `notes-${today}.json`);
  if (!fs.existsSync(snapPath)) {
    writeJsonAtomic(snapPath, notesRecord);
    const all = listSnapshotFiles();
    while (all.length > MAX_DAILY_SNAPSHOTS) {
      const oldest = all.shift();
      if (oldest) {
        try {
          fs.unlinkSync(path.join(SNAPSHOTS_DIR, oldest));
        } catch {
          // ignore cleanup failures
        }
      }
    }
  }
  return listSnapshotFiles().length;
}

function resolveSafeFile(urlPathname) {
  let cleanPath;
  try {
    cleanPath = decodeURIComponent(urlPathname.split('?')[0] || '/');
  } catch {
    // Malformed percent-encoding (e.g. "/%E0"): treat as not found instead of throwing.
    return null;
  }
  if (cleanPath.includes('\0')) {
    return null;
  }
  const rel = cleanPath === '/' ? 'index.html' : cleanPath.replace(/^\/+/, '');
  const resolved = path.resolve(DIST_DIR, rel);
  const relToDist = path.relative(DIST_DIR, resolved);
  if (relToDist.startsWith('..') || path.isAbsolute(relToDist)) {
    return null;
  }
  if (fs.existsSync(resolved) && fs.statSync(resolved).isFile()) {
    return resolved;
  }
  const indexHtml = path.join(DIST_DIR, 'index.html');
  return fs.existsSync(indexHtml) ? indexHtml : null;
}

/** Shows a folder in the system's own window of files. */
function openFolder(dir) {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const program = { win32: 'explorer.exe', darwin: 'open' }[process.platform] ?? 'xdg-open';
  const child = spawn(program, [dir], { detached: true, stdio: 'ignore' });
  child.on('error', () => {});
  child.unref();
}

function sendInternalError(res) {
  if (res.headersSent) {
    res.destroy();
    return;
  }
  sendJson(res, 500, { ok: false, error: 'Erro interno do servidor local' });
}

const server = http.createServer((req, res) => {
  // Any error in a handler must answer the request, never crash the process
  // (an unhandled rejection would stop the vault from saving until the app restarts).
  handleRequest(req, res).catch((err) => {
    console.error('[pore-server]', err);
    sendInternalError(res);
  });
});

// Node gives a request five minutes to arrive whole. A long film on its way to the Cofre may take more.
server.requestTimeout = 0;

async function handleRequest(req, res) {
  let url;
  try {
    url = new URL(req.url || '/', `http://${HOST}:${PORT}`);
  } catch {
    sendJson(res, 400, { ok: false, error: 'URL inválida' });
    return;
  }

  if (url.pathname === '/__pore_ping' && (req.method === 'GET' || req.method === 'HEAD')) {
    if (!isTrustedLocalRequest(req, false)) {
      sendJson(res, 403, { ok: false, error: 'Host ou origem não autorizada' });
      return;
    }
    if (req.method === 'HEAD') {
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      });
      res.end();
      return;
    }
    const isClient = req.headers['x-pore-client'] === '1';
    sendJson(
      res,
      200,
      isClient
        ? {
            ok: true,
            app: 'pore.',
            pid: process.pid,
            nativeVault: true,
            vaultDir: VAULT_DIR,
            capabilities: ['vault', 'extensions', 'web-reader', 'grammar', 'google-auth'],
          }
        : {
            ok: true,
            app: 'pore.',
            nativeVault: true,
            capabilities: ['vault', 'extensions', 'web-reader', 'grammar', 'google-auth'],
          },
    );
    return;
  }

  if (url.pathname === '/__pore_heartbeat' && req.method === 'POST') {
    if (!isTrustedLocalRequest(req, true)) {
      sendJson(res, 403, { ok: false, error: 'Não autorizado' });
      return;
    }
    lastHeartbeatAt = Date.now();
    byeReceivedAt = 0;
    sendJson(res, 200, { ok: true });
    return;
  }

  if (url.pathname === '/__pore_bye' && req.method === 'POST') {
    if (!isTrustedLocalRequest(req, true, true)) {
      sendJson(res, 403, { ok: false, error: 'Não autorizado' });
      return;
    }
    byeReceivedAt = Date.now();
    sendJson(res, 200, { ok: true });
    return;
  }

  if (url.pathname === '/__pore_vault/read' && req.method === 'GET') {
    if (!isTrustedLocalRequest(req, true)) {
      sendJson(res, 403, { ok: false, error: 'Origem não autorizada' });
      return;
    }
    try {
      const records = { notes: readVaultRecord('notes'), workspace: readVaultRecord('workspace') };
      sendJson(res, 200, { ok: true, vaultDir: VAULT_DIR, records, snapshots: listSnapshotFiles() });
    } catch {
      sendJson(res, 500, { ok: false, error: 'Não foi possível ler as notas no disco' });
    }
    return;
  }

  if (url.pathname === '/__pore_vault/write' && req.method === 'POST') {
    if (!isTrustedLocalRequest(req, true)) {
      sendJson(res, 403, { ok: false, error: 'Requisição sem cabeçalho X-Pore-Client' });
      return;
    }
    try {
      const body = await readJsonBody(req);
      const key = body?.key;
      const savedAt = body?.savedAt;
      if ((key !== 'notes' && key !== 'workspace') || typeof savedAt !== 'number' || !('data' in body)) {
        sendJson(res, 400, { ok: false, error: 'Payload inválido' });
        return;
      }
      const targetPath = path.join(VAULT_DIR, `${key}.json`);
      const existing = readVaultRecord(key);
      if (existing && existing.savedAt > savedAt) {
        sendJson(res, 200, {
          ok: true,
          skipped: true,
          savedAt: existing.savedAt,
          snapshotCount: listSnapshotFiles().length,
        });
        return;
      }
      const envelope = { savedAt, data: body.data };
      writeJsonAtomic(targetPath, envelope);
      const snapshotCount =
        key === 'notes' ? maybeWriteDailySnapshot(envelope) : listSnapshotFiles().length;
      sendJson(res, 200, { ok: true, savedAt, vaultDir: VAULT_DIR, snapshotCount });
    } catch (err) {
      const tooBig = err?.message === 'PAYLOAD_TOO_LARGE';
      sendJson(res, tooBig ? 413 : 400, {
        ok: false,
        error: tooBig ? 'PAYLOAD_TOO_LARGE' : 'Erro ao gravar as notas no disco',
      });
    }
    return;
  }

  if (url.pathname === '/__pore_vault/open-folder' && req.method === 'POST') {
    if (!isTrustedLocalRequest(req, true)) {
      sendJson(res, 403, { ok: false, error: 'Não autorizado' });
      return;
    }
    try {
      openFolder(VAULT_DIR);
      sendJson(res, 200, { ok: true, vaultDir: VAULT_DIR });
    } catch {
      sendJson(res, 500, { ok: false, error: 'Não foi possível abrir a pasta' });
    }
    return;
  }

  if (url.pathname === '/__pore_extensions/open' && req.method === 'POST') {
    if (!isTrustedLocalRequest(req, true)) {
      sendJson(res, 403, { ok: false, error: 'Não autorizado' });
      return;
    }
    try {
      const body = await readJsonBody(req);
      const target = body?.target;
      const targetUrl =
        target === 'store'
          ? 'https://chromewebstore.google.com'
          : 'https://chromewebstore.google.com/search/QuillBot';
      const browserExe = findDesktopChromium();
      if (browserExe) {
        const profileDir =
          process.platform === 'win32'
            ? path.join(
                process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'),
                'PoreNotes',
                'DesktopProfile',
              )
            : path.join(os.homedir(), '.config', 'pore-notes', 'DesktopProfile');
        fs.mkdirSync(profileDir, { recursive: true });
        const child = spawn(
          browserExe,
          [
            `--user-data-dir=${profileDir}`,
            '--lang=pt-BR',
            '--no-first-run',
            '--no-default-browser-check',
            targetUrl,
          ],
          { detached: true, stdio: 'ignore' },
        );
        child.on('error', () => {});
        child.unref();
        sendJson(res, 200, { ok: true, launchedInProfile: true, url: targetUrl });
        return;
      }
      sendJson(res, 200, { ok: true, launchedInProfile: false, url: targetUrl });
    } catch {
      sendJson(res, 400, { ok: false, error: 'Erro ao abrir loja de extensões' });
    }
    return;
  }

  if (url.pathname === '/__pore_quick_capture' && req.method === 'POST') {
    if (!isTrustedLocalRequest(req, true)) {
      sendJson(res, 403, { ok: false, error: 'Não autorizado' });
      return;
    }
    try {
      const body = await readJsonBody(req);
      const content = typeof body?.content === 'string' ? body.content.trim() : '';
      const title = typeof body?.title === 'string' ? body.title.trim() : '';
      if (!content && !title) {
        sendJson(res, 400, { ok: false, error: 'Captura vazia' });
        return;
      }
      const existing = readJsonSafe(QUICK_CAPTURE_PATH);
      const queue = Array.isArray(existing) ? existing : [];
      const item = {
        id: `qc-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`,
        title: title || 'Captura rápida',
        content,
        createdAt: Date.now(),
      };
      queue.push(item);
      writeJsonAtomic(QUICK_CAPTURE_PATH, queue);
      sendJson(res, 200, { ok: true, item, count: queue.length });
    } catch {
      sendJson(res, 400, { ok: false, error: 'Erro na captura rápida' });
    }
    return;
  }

  if (['/__pore_quick_capture/drain', '/__pore_quick_capture/pending', '/__pore_quick_capture/ack'].includes(url.pathname) && req.method === 'POST') {
    if (!isTrustedLocalRequest(req, true)) {
      sendJson(res, 403, { ok: false, error: 'Não autorizado' });
      return;
    }
    // Read the queue after awaiting the body so concurrent captures aren't lost.
    if (url.pathname.endsWith('/ack')) {
      const body = await readJsonBody(req).catch(() => null);
      if (!Array.isArray(body?.ids) || !body.ids.every(id => typeof id === 'string')) {
        sendJson(res, 400, { ok: false, error: 'IDs inválidos' });
        return;
      }
      const ids = new Set(body.ids);
      const queue = readJsonSafe(QUICK_CAPTURE_PATH);
      if (Array.isArray(queue)) {
        const remaining = queue.filter(item => !ids.has(item.id));
        if (queue.length !== remaining.length) writeJsonAtomic(QUICK_CAPTURE_PATH, remaining);
      }
      sendJson(res, 200, { ok: true });
      return;
    }
    const existing = readJsonSafe(QUICK_CAPTURE_PATH);
    const items = Array.isArray(existing) ? existing : [];
    sendJson(res, 200, { ok: true, items });
    return;
  }

  if (url.pathname === '/__pore_web/preview' && req.method === 'GET') {
    if (!isTrustedLocalRequest(req, true)) {
      sendJson(res, 403, { ok: false, error: 'Não autorizado' });
      return;
    }
    await handleLinkPreview(res, url.searchParams.get('url') || '', sendJson);
    return;
  }

  if (url.pathname === '/__pore_web/ics' && req.method === 'POST') {
    if (!isTrustedLocalRequest(req, true)) {
      sendJson(res, 403, { ok: false, error: 'Não autorizado' });
      return;
    }
    const body = await readJsonBody(req).catch(() => null);
    await handleIcsFetch(res, body?.url || '', sendJson);
    return;
  }
  if (url.pathname === '/__pore_web/places' && req.method === 'GET') {
    if (!isTrustedLocalRequest(req, true)) {
      sendJson(res, 403, { ok: false, error: 'Não autorizado' });
      return;
    }
    const p = url.searchParams;
    await handlePlaceSearch(res, p.get('q') || '', Number(p.get('lat') ?? NaN), Number(p.get('lon') ?? NaN), sendJson);
    return;
  }

  if (url.pathname === '/__pore_web/grammar' && req.method === 'POST') {
    if (!isTrustedLocalRequest(req, true)) {
      sendJson(res, 403, { ok: false, error: 'Não autorizado' });
      return;
    }
    await handleGrammarCheck(req, res, readJsonBody, sendJson);
    return;
  }

  if (url.pathname.startsWith('/__pore_google/')) {
    if (!isTrustedLocalRequest(req, true)) {
      sendJson(res, 403, { ok: false, error: 'Não autorizado' });
      return;
    }
    await handleGoogleAuthRoute(req, res, url, readJsonBody, sendJson, VAULT_DIR);
    return;
  }

  if (url.pathname.startsWith('/__pore_voice/')) {
    if (!isTrustedLocalRequest(req, true)) {
      sendJson(res, 403, { ok: false, error: 'Não autorizado' });
      return;
    }
    await neuralVoice.handle(req, res, url, readJsonBody, sendJson);
    return;
  }

  if (url.pathname.startsWith('/__pore_cofre/')) {
    // A picture or a film asks by its address alone. What lets it in is the key of the open Cofre, that goes in it.
    const byAddress =
      req.method === 'GET' &&
      /^\/__pore_cofre\/(?:file|thumb)\/[0-9a-f]{32}$/.test(url.pathname) &&
      url.searchParams.has('k');
    if (!isTrustedLocalRequest(req, !byAddress)) {
      sendJson(res, 403, { ok: false, error: 'Não autorizado' });
      return;
    }
    if (url.pathname === '/__pore_cofre/open-folder' && req.method === 'POST') {
      openFolder(cofre.dir);
      sendJson(res, 200, { ok: true });
      return;
    }
    await cofre.handle(req, res, url, readJsonBody, sendJson);
    return;
  }

  if (url.pathname.startsWith('/__pore_copies/')) {
    if (!isTrustedLocalRequest(req, true)) {
      sendJson(res, 403, { ok: false, error: 'Não autorizado' });
      return;
    }
    await copies.handle(req, res, url, readJsonBody, sendJson);
    return;
  }

  if (url.pathname.startsWith('/__pore_ai/')) {
    if (!isTrustedLocalRequest(req, true)) {
      sendJson(res, 403, { ok: false, error: 'Não autorizado' });
      return;
    }
    await handleAiRoute(req, res, url, readJsonBody, sendJson);
    return;
  }

  if (url.pathname.startsWith('/__pore_')) {
    if (!isTrustedLocalRequest(req, false)) {
      sendJson(res, 403, { ok: false, error: 'Não autorizado' });
      return;
    }
    sendJson(res, 404, { ok: false, error: 'Rota não encontrada' });
    return;
  }

  if (!isTrustedLocalRequest(req, false)) {
    sendJson(res, 403, { ok: false, error: 'Host ou origem não autorizada' });
    return;
  }

  const filePath = resolveSafeFile(url.pathname);
  if (!filePath) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('dist/ not built yet. Run npm run build first.');
    return;
  }

  const ext = path.extname(filePath).toLowerCase();
  const mime = MIME_TYPES[ext] || 'application/octet-stream';
  const isImmutableAsset = filePath.includes(`${path.sep}assets${path.sep}`);

  res.writeHead(200, {
    'Content-Type': mime,
    'Cache-Control': isImmutableAsset ? 'public, max-age=31536000, immutable' : 'no-cache',
    'Content-Security-Policy': CSP_HEADER,
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
  });
  const stream = fs.createReadStream(filePath);
  stream.on('error', () => res.destroy());
  stream.pipe(res);
}

if (MANAGED) {
  const watchdog = setInterval(() => {
    const now = Date.now();
    if (byeReceivedAt > 0 && now - byeReceivedAt >= 5000 && lastHeartbeatAt <= byeReceivedAt) {
      clearInterval(watchdog);
      server.close(() => process.exit(0));
      setTimeout(() => process.exit(0), 500).unref();
      return;
    }
    if (now - startedAt > 45000 && now - lastHeartbeatAt > 30000) {
      clearInterval(watchdog);
      server.close(() => process.exit(0));
      setTimeout(() => process.exit(0), 500).unref();
    }
  }, 2500);
  watchdog.unref();
}

server.on('error', (err) => {
  if (err && err.code === 'EADDRINUSE') {
    process.exit(0);
  }
  console.error(err);
  process.exit(1);
});

server.listen(PORT, HOST, () => {
  // A voice that was still arriving when the app closed goes on arriving.
  neuralVoice.status();
  if (process.argv.includes('--print-ready')) {
    console.log(`pore. desktop server listening on http://${HOST}:${PORT}`);
  }
});
