#!/usr/bin/env node
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { resolveVaultDir } from './google-auth.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const DIST_INDEX = path.join(ROOT_DIR, 'dist', 'index.html');
const SERVER_SCRIPT = path.join(__dirname, 'pore-server.mjs');
const PORT = Number(process.env.PORE_PORT || 45771);
const HOST = '127.0.0.1';
const APP_URL = `http://${HOST}:${PORT}/?desktop=1`;

const HOME = os.homedir();
const PROFILE_DIR = path.join(HOME, '.config', 'pore-notes', 'DesktopProfile');
const DESKTOP_ENTRY_PATH = path.join(HOME, '.local', 'share', 'applications', 'pore-notes.desktop');
const ICON_SCALABLE_PATH = path.join(HOME, '.local', 'share', 'icons', 'hicolor', 'scalable', 'apps', 'pore-notes.svg');
const ICON_192_PATH = path.join(HOME, '.local', 'share', 'icons', 'hicolor', '192x192', 'apps', 'pore-notes.png');
const ICON_512_PATH = path.join(HOME, '.local', 'share', 'icons', 'hicolor', '512x512', 'apps', 'pore-notes.png');
const LOCAL_BIN_PATH = path.join(HOME, '.local', 'bin', 'pore');

const PORE_DESKTOP_SVG = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256">
  <defs>
    <linearGradient id="bg" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#14161b" />
      <stop offset="100%" stop-color="#0a0b0e" />
    </linearGradient>
    <linearGradient id="accent" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#60a5fa" />
      <stop offset="100%" stop-color="#2563eb" />
    </linearGradient>
  </defs>
  <rect x="12" y="12" width="232" height="232" rx="62" fill="url(#bg)" stroke="#272a33" stroke-width="4" />
  <rect x="58" y="54" width="140" height="148" rx="34" fill="#181b22" stroke="#f4f4f6" stroke-width="9" />
  <rect x="78" y="76" width="52" height="30" rx="15" fill="url(#accent)" />
  <line x1="80" y1="130" x2="174" y2="130" stroke="#f4f4f6" stroke-width="10" stroke-linecap="round" />
  <line x1="80" y1="158" x2="146" y2="158" stroke="#9ca3af" stroke-width="10" stroke-linecap="round" />
  <circle cx="172" cy="158" r="10" fill="#60a5fa" />
</svg>
`;

function notifyDesktop(title, body) {
  try {
    const child = spawn('notify-send', ['-a', 'pore.', '-i', 'pore-notes', '--', String(title), String(body)], {
      detached: true,
      stdio: 'ignore',
    });
    child.on('error', () => {});
    child.unref();
  } catch {
    // Optional Linux notification
  }
}

function pingServer(timeoutMs = 700) {
  return new Promise((resolve) => {
    const req = http.request(
      {
        hostname: HOST,
        port: PORT,
        path: '/__pore_ping',
        method: 'GET',
        headers: { 'X-Pore-Client': '1' },
        timeout: timeoutMs,
      },
      (res) => {
        let raw = '';
        res.on('data', (c) => {
          raw += c;
        });
        res.on('end', () => {
          resolve(res.statusCode === 200 && raw.includes('"pore."'));
        });
      },
    );
    req.on('error', () => resolve(false));
    req.on('timeout', () => {
      req.destroy();
      resolve(false);
    });
    req.end();
  });
}

async function ensureServerRunning() {
  if (await pingServer()) return true;

  if (!fs.existsSync(DIST_INDEX)) {
    console.log('Compilando bundle web de producao do pore. pela primeira vez...');
    const buildRes = spawnSync('npm', ['run', 'build'], {
      cwd: ROOT_DIR,
      stdio: 'inherit',
    });
    if (buildRes.status !== 0) {
      console.error('Falha ao compilar dist/.');
      return false;
    }
  }

  const child = spawn(process.execPath, [SERVER_SCRIPT, '--managed'], {
    cwd: ROOT_DIR,
    detached: true,
    stdio: 'ignore',
    env: { ...process.env, PORE_PORT: String(PORT) },
  });
  child.on('error', () => {});
  child.unref();

  for (let i = 0; i < 25; i += 1) {
    await new Promise((r) => setTimeout(r, 140));
    if (await pingServer()) return true;
  }
  return false;
}

function findLinuxAppBrowser() {
  const chromiumCandidates = [
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/usr/bin/brave-browser',
    '/usr/bin/microsoft-edge',
    '/snap/bin/chromium',
  ];
  for (const bin of chromiumCandidates) {
    if (fs.existsSync(bin)) return { kind: 'chromium', bin };
  }
  const firefoxCandidates = ['/usr/bin/firefox', '/snap/bin/firefox'];
  for (const bin of firefoxCandidates) {
    if (fs.existsSync(bin)) return { kind: 'firefox', bin };
  }
  return { kind: 'xdg', bin: 'xdg-open' };
}

async function launchDesktopWindow(routeHash = '') {
  const ok = await ensureServerRunning();
  if (!ok) {
    console.error('Nao foi possivel iniciar o servidor local do pore.');
    process.exit(1);
  }

  const targetUrl = routeHash ? `${APP_URL}#${routeHash}` : APP_URL;
  const browser = findLinuxAppBrowser();

  if (browser.kind === 'chromium') {
    fs.mkdirSync(PROFILE_DIR, { recursive: true });
    const args = [
      `--user-data-dir=${PROFILE_DIR}`,
      `--app=${targetUrl}`,
      '--class=pore-notes',
      '--window-size=1280,840',
      '--no-first-run',
      '--no-default-browser-check',
    ];
    const child = spawn(browser.bin, args, {
      cwd: ROOT_DIR,
      detached: true,
      stdio: 'ignore',
    });
    child.on('error', () => {});
    child.unref();
    console.log(`pore. desktop iniciado (${path.basename(browser.bin)}) -> ${targetUrl}`);
    return;
  }

  if (browser.kind === 'firefox') {
    const child = spawn(browser.bin, ['--new-window', targetUrl], {
      cwd: ROOT_DIR,
      detached: true,
      stdio: 'ignore',
    });
    child.on('error', () => {});
    child.unref();
    console.log(`pore. desktop iniciado (Firefox) -> ${targetUrl}`);
    return;
  }

  const child = spawn('xdg-open', [targetUrl], {
    cwd: ROOT_DIR,
    detached: true,
    stdio: 'ignore',
  });
  child.on('error', () => {});
  child.unref();
  console.log(`pore. aberto -> ${targetUrl}`);
}

function promptInteractiveCapture() {
  const guiPrompts = [
    {
      bin: '/usr/bin/zenity',
      args: ['--entry', '--title=pore. · Captura Rápida', '--text=Digite sua nota rápida:'],
    },
    {
      bin: '/usr/bin/kdialog',
      args: ['--title', 'pore. · Captura Rápida', '--inputbox', 'Digite sua nota rápida:'],
    },
  ];
  for (const tool of guiPrompts) {
    if (fs.existsSync(tool.bin)) {
      const res = spawnSync(tool.bin, tool.args, { encoding: 'utf8' });
      if (res.status === 0 && res.stdout.trim()) {
        return res.stdout.trim();
      }
      return '';
    }
  }
  return '';
}

/**
 * Hands a capture to the running pore-server, which owns quick-capture.json while
 * the app drains it — writing the file from here at the same time could lose or
 * duplicate captures. Resolves the queue size, or null when the server can't take it.
 */
function postQuickCapture(content, title = '', timeoutMs = 1500) {
  return new Promise((resolve) => {
    const body = JSON.stringify({ content, title });
    const req = http.request(
      {
        hostname: HOST,
        port: PORT,
        path: '/__pore_quick_capture',
        method: 'POST',
        headers: {
          'X-Pore-Client': '1',
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(body),
        },
        timeout: timeoutMs,
      },
      (res) => {
        let raw = '';
        res.on('data', (c) => {
          raw += c;
        });
        res.on('end', () => {
          try {
            const parsed = JSON.parse(raw);
            resolve(res.statusCode === 200 && parsed?.ok ? Number(parsed.count) || 1 : null);
          } catch {
            resolve(null);
          }
        });
      },
    );
    req.on('timeout', () => req.destroy());
    req.on('error', () => resolve(null));
    req.end(body);
  });
}

function saveQuickCaptureOffline(content, title = '') {
  const vaultDir = resolveVaultDir(ROOT_DIR);
  const qcPath = path.join(vaultDir, 'quick-capture.json');
  let queue = [];
  try {
    if (fs.existsSync(qcPath)) {
      const parsed = JSON.parse(fs.readFileSync(qcPath, 'utf8'));
      if (Array.isArray(parsed)) queue = parsed;
    }
  } catch {
    queue = [];
  }
  const item = {
    id: `qc-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`,
    title: title || 'Captura rápida',
    content,
    createdAt: Date.now(),
  };
  queue.push(item);
  fs.mkdirSync(path.dirname(qcPath), { recursive: true });
  const tmp = `${qcPath}.tmp-${process.pid}-${Date.now()}`;
  fs.writeFileSync(tmp, JSON.stringify(queue, null, 2), { encoding: 'utf8', mode: 0o600 });
  try {
    fs.chmodSync(tmp, 0o600);
  } catch {}
  fs.renameSync(tmp, qcPath);
  try {
    fs.chmodSync(qcPath, 0o600);
  } catch {}
  return { vaultDir, count: queue.length };
}

function escapeShDoubleQuoted(val) {
  return String(val).replace(/([\\"$`])/g, '\\$1');
}

const DESKTOP_EXEC_ESCAPES = {
  '\\': '\\\\\\\\',
  '"': '\\\\"',
  '$': '\\\\$',
  '`': '\\\\`',
  '%': '%%',
};

function escapeDesktopExecArg(val) {
  return String(val)
    .replace(/[\r\n\u0000-\u001f\u007f]+/g, '')
    .replace(/[\\"$`%]/g, (ch) => DESKTOP_EXEC_ESCAPES[ch]);
}

function installLinuxDesktop() {
  fs.mkdirSync(path.dirname(ICON_SCALABLE_PATH), { recursive: true });
  fs.writeFileSync(ICON_SCALABLE_PATH, PORE_DESKTOP_SVG, 'utf8');

  const src192 = path.join(ROOT_DIR, 'public', 'icon-192.png');
  const src512 = path.join(ROOT_DIR, 'public', 'icon-512.png');
  if (fs.existsSync(src192)) {
    fs.mkdirSync(path.dirname(ICON_192_PATH), { recursive: true });
    fs.copyFileSync(src192, ICON_192_PATH);
  }
  if (fs.existsSync(src512)) {
    fs.mkdirSync(path.dirname(ICON_512_PATH), { recursive: true });
    fs.copyFileSync(src512, ICON_512_PATH);
  }

  fs.mkdirSync(path.dirname(LOCAL_BIN_PATH), { recursive: true });
  const cliWrapper = `#!/usr/bin/env bash
exec "${escapeShDoubleQuoted(process.execPath)}" "${escapeShDoubleQuoted(__filename)}" "$@"
`;
  fs.writeFileSync(LOCAL_BIN_PATH, cliWrapper, { mode: 0o755 });
  fs.chmodSync(LOCAL_BIN_PATH, 0o755);

  const vaultDir = resolveVaultDir(ROOT_DIR);
  fs.mkdirSync(path.dirname(DESKTOP_ENTRY_PATH), { recursive: true });
  const safeBin = escapeDesktopExecArg(LOCAL_BIN_PATH);
  const safeVault = escapeDesktopExecArg(vaultDir);
  const desktopFile = `[Desktop Entry]
Version=1.0
Type=Application
Name=pore.
GenericName=Notas, Base de Dados e Rotina
Comment=Espaço minimalista de escrita, bases de dados, rotina e sincronização criptografada
Exec="${safeBin}"
Icon=pore-notes
Terminal=false
Categories=Office;Utility;TextEditor;ProjectManagement;
Keywords=notes;markdown;kanban;database;calendar;pore;notas;
StartupNotify=true
StartupWMClass=pore-notes
Actions=QuickCapture;OpenVault;

[Desktop Action QuickCapture]
Name=Nova Captura Rápida
Exec="${safeBin}" --capture

[Desktop Action OpenVault]
Name=Abrir Pasta das Notas
Exec=xdg-open "${safeVault}"
`;
  fs.writeFileSync(DESKTOP_ENTRY_PATH, desktopFile, { encoding: 'utf8', mode: 0o644 });

  try {
    spawnSync('update-desktop-database', [path.dirname(DESKTOP_ENTRY_PATH)], { stdio: 'ignore' });
  } catch {
    // optional
  }
  try {
    spawnSync('gtk-update-icon-cache', ['-f', '-t', path.join(HOME, '.local', 'share', 'icons', 'hicolor')], {
      stdio: 'ignore',
    });
  } catch {
    // optional
  }

  console.log('✓ App Desktop Linux do pore. instalado com sucesso!');
  console.log(`  • Atalho no menu do sistema: ${DESKTOP_ENTRY_PATH}`);
  console.log(`  • Comando de terminal/atalho global: ${LOCAL_BIN_PATH}`);
  console.log(`  • Copia das notas neste PC: ${vaultDir}`);
}

function uninstallLinuxDesktop() {
  for (const target of [
    DESKTOP_ENTRY_PATH,
    ICON_SCALABLE_PATH,
    ICON_192_PATH,
    ICON_512_PATH,
    LOCAL_BIN_PATH,
  ]) {
    try {
      if (fs.existsSync(target)) fs.unlinkSync(target);
    } catch {
      // ignore
    }
  }
  console.log('✓ Integracao Linux Desktop do pore. removida.');
}

async function printStatus() {
  const running = await pingServer();
  const vaultDir = resolveVaultDir(ROOT_DIR);
  const browser = findLinuxAppBrowser();
  console.log('pore. Linux Desktop Status');
  console.log(`  • Servidor ativo (127.0.0.1:${PORT}): ${running ? 'SIM' : 'NAO'}`);
  console.log(`  • Atalho .desktop instalado: ${fs.existsSync(DESKTOP_ENTRY_PATH) ? 'SIM' : 'NAO'}`);
  console.log(`  • CLI ~/.local/bin/pore: ${fs.existsSync(LOCAL_BIN_PATH) ? 'SIM' : 'NAO'}`);
  console.log(`  • Motor de janela: ${browser.kind} (${browser.bin})`);
  console.log(`  • Pasta das notas: ${vaultDir}`);
}

async function main() {
  const args = process.argv.slice(2);

  if (args.includes('--install')) {
    installLinuxDesktop();
    return;
  }
  if (args.includes('--uninstall')) {
    uninstallLinuxDesktop();
    return;
  }
  if (args.includes('--status')) {
    await printStatus();
    return;
  }
  if (args.includes('--open-vault')) {
    const vaultDir = resolveVaultDir(ROOT_DIR);
    const child = spawn('xdg-open', [vaultDir], { detached: true, stdio: 'ignore' });
    child.on('error', () => {});
    child.unref();
    return;
  }

  const capIdx = args.indexOf('--capture');
  if (capIdx !== -1) {
    let text = args.slice(capIdx + 1).join(' ').trim();
    if (!text) {
      text = promptInteractiveCapture();
    }
    if (!text) {
      console.log('Uso: pore --capture "Sua ideia ou lembrete aqui"');
      process.exit(0);
    }
    const viaServer = (await pingServer()) ? await postQuickCapture(text) : null;
    const count = viaServer ?? saveQuickCaptureOffline(text).count;
    notifyDesktop('Captura salva no pore.', text.slice(0, 120));
    console.log(`✓ Captura salva na fila (${count} pendente(s)).`);
    return;
  }

  await launchDesktopWindow();
}

void main();
