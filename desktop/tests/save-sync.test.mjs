// What you write must not be lost: drives the real app, as built for release, in two
// separate browser profiles ("phone" and "PC") that share one in-memory Google Drive.
// Checks that a note typed in one survives a reload, reaches the other, comes back
// edited, and that an edit made offline is sent once the connection returns.
//
// The Google sign-in itself cannot run here, so each profile starts in the state that
// signing in leaves behind: a valid token and sync switched on (without the passphrase,
// whose encryption the lower-level Drive test in storage-browser.test.mjs covers).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'vite';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { extname, join, normalize } from 'node:path';
import { makeDriveFixture } from './drive-fixture.mjs';

const chrome = process.env.CHROME_BIN || ['/usr/bin/google-chrome', '/usr/bin/chromium',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  join(process.env.PROGRAMFILES || '', 'Google/Chrome/Application/chrome.exe')].find(existsSync);

const TYPES = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml',
};

const TITLE = 'Prompt de teste da sync';
const BODY = 'Texto que nao pode sumir 4821';
const FROM_PC = 'Editado no PC 7310';
const OFFLINE = 'Escrito sem internet 5594';


test('Save and sync: a note survives reload and travels between two devices', {
  skip: !chrome && !process.env.CI ? 'Install Chrome or set CHROME_BIN' : false, timeout: 300000,
}, async (t) => {
  assert.ok(chrome, 'Set CHROME_BIN to run browser tests');
  const { chromium } = await import('playwright-core');

  const outDir = mkdtempSync(join(tmpdir(), 'pore-sync-'));
  await build({ logLevel: 'error', build: { outDir, emptyOutDir: true } });

  // The app, served as the release build. Paths of the PC's local server answer 404,
  // as they would anywhere but the desktop app.
  const app = createServer((req, res) => {
    const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^(\.\.[/\\])+/, '');
    if (path.startsWith('/__')) return res.writeHead(404).end();
    let file = join(outDir, path);
    if (!file.startsWith(outDir) || !existsSync(file) || path.endsWith('/')) file = join(outDir, 'index.html');
    res.writeHead(200, { 'Content-Type': TYPES[extname(file)] || 'application/octet-stream' });
    res.end(readFileSync(file));
  });
  // The shared Drive, reached in place of www.googleapis.com.
  const driveHandler = makeDriveFixture();
  const uploads = [];
  const drive = createServer(async (req, res) => {
    if (req.method !== 'GET' && req.method !== 'DELETE') {
      const chunks = [];
      for await (const c of req) chunks.push(c);
      const body = Buffer.concat(chunks);
      uploads.push(body.toString('utf8'));
      const replay = Object.assign(
        (async function* () { yield body; })(),
        { method: req.method, url: req.url, headers: req.headers },
      );
      return driveHandler(replay, res);
    }
    return driveHandler(req, res);
  });
  for (const s of [app, drive]) {
    s.listen(0, '127.0.0.1');
    await once(s, 'listening');
  }
  const appUrl = `http://127.0.0.1:${app.address().port}/`;
  const driveUrl = `http://127.0.0.1:${drive.address().port}`;

  // Connecting to Drive leaves pore-sync.json there: put it in place, as the first device would.
  const boundary = '--fixture';
  const meta = JSON.stringify({ v: 1, encrypted: false, createdAt: Date.now() });
  const metaRes = await fetch(`${driveUrl}/upload/drive/v3/files?uploadType=multipart`, {
    method: 'POST',
    body: `${boundary}\r\nContent-Type: application/json\r\n\r\n${JSON.stringify({ name: 'pore-sync.json', parents: ['appDataFolder'], appProperties: { k: 'meta' } })}\r\n` +
      `${boundary}\r\nContent-Type: application/json\r\n\r\n${meta}\r\n${boundary}--`,
  });
  const metaFileId = (await metaRes.json()).id;

  const browser = await chromium.launch({ executablePath: chrome, headless: true });
  t.after(async () => {
    await browser.close();
    for (const s of [app, drive]) {
      s.close();
      s.closeAllConnections();
    }
    await rm(outDir, { recursive: true, force: true });
  });

  const errors = [];
  const openDevice = async (name) => {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    await context.addInitScript((metaId) => {
      if (localStorage.getItem('pore.drive.state.v1')) return;
      localStorage.setItem('pore.drive.token.v1', JSON.stringify({ token: 'fixture', exp: Date.now() + 6 * 3600_000 }));
      localStorage.setItem('pore.drive.state.v1', JSON.stringify({
        enabled: true, encrypted: false, metaFileId: metaId, notes: {}, media: {},
      }));
    }, metaFileId);
    await context.route('https://www.googleapis.com/**', async (route) => {
      const req = route.request();
      const u = new URL(req.url());
      const res = await fetch(driveUrl + u.pathname + u.search, {
        method: req.method(),
        body: ['GET', 'HEAD'].includes(req.method()) ? undefined : req.postDataBuffer(),
      }).catch(() => null);
      if (!res) return route.abort('connectionfailed');
      await route.fulfill({
        status: res.status,
        headers: { 'content-type': res.headers.get('content-type') || 'application/octet-stream' },
        body: Buffer.from(await res.arrayBuffer()),
      });
    });
    const page = await context.newPage();
    page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
    await page.goto(appUrl, { waitUntil: 'networkidle' });
    return { context, page };
  };
  /** Waits until `text` is on screen, counting what sits inside inputs and editors too. */
  const waitForText = (page, text, label) =>
    page.waitForFunction(
      (wanted) => [document.body.innerText, ...[...document.querySelectorAll('input, textarea')].map((e) => e.value)]
        .some((t) => t.includes(wanted)),
      text,
      { timeout: 30000, polling: 300 },
    ).catch((e) => assert.fail(`${label}: "${text}" never showed up (${e.message.split('\n')[0]})`));
  const driveHas = async (text, label) => {
    const until = Date.now() + 30000;
    while (Date.now() < until) {
      if (uploads.some((u) => u.includes(text))) return;
      await new Promise((r) => setTimeout(r, 300));
    }
    assert.fail(`${label}: "${text}" never reached Drive`);
  };
  /** Nudges a device to sync now, as coming back to the app or regaining signal does. */
  const syncNow = (page) => page.evaluate(() => window.dispatchEvent(new Event('online')));
  const openNote = async (page, title) => {
    const item = page.locator('.note-item-title', { hasText: title }).first();
    await item.waitFor({ timeout: 30000 }).catch(() => assert.fail(`"${title}" is not in the page list`));
    await item.click();
    await page.waitForTimeout(500);
  };
  /** Clicks the line holding `anchor` (only the focused line is a text box) and adds a line after it. */
  const typeAfter = async (page, anchor, text) => {
    await page.getByText(anchor).last().click();
    const field = page.locator('textarea.block-line-textarea, textarea.body-textarea').first();
    await field.waitFor({ timeout: 10000 });
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');
    await page.keyboard.type(text);
  };

  // 1. Phone: write a note. It is on screen, on disk (survives a reload) and on Drive.
  const phone = await openDevice('phone');
  await phone.page.keyboard.press('Alt+n');
  await phone.page.locator('.title-input').waitFor();
  await phone.page.keyboard.type(TITLE);
  await phone.page.keyboard.press('Enter');
  await phone.page.keyboard.type(BODY);
  await driveHas(BODY, 'phone → Drive');
  await phone.page.reload({ waitUntil: 'networkidle' });
  await waitForText(phone.page, BODY, 'phone after reload');

  // 2. PC: a fresh profile receives it.
  const pc = await openDevice('pc');
  await openNote(pc.page, TITLE);
  await waitForText(pc.page, BODY, 'PC receives the note');

  // 3. PC edits it, and the phone gets the edit.
  await typeAfter(pc.page, BODY, FROM_PC);
  await driveHas(FROM_PC, 'PC edit → Drive');
  await syncNow(phone.page);
  await waitForText(phone.page, FROM_PC, 'phone receives the PC edit');

  // 4. Phone loses signal, keeps writing, and the text goes out when signal returns.
  await phone.context.setOffline(true);
  await typeAfter(phone.page, FROM_PC, OFFLINE);
  await phone.page.waitForTimeout(3000);
  assert.ok(!uploads.some((u) => u.includes(OFFLINE)), 'nothing can be sent while offline');
  await phone.page.reload({ waitUntil: 'load' });
  await waitForText(phone.page, OFFLINE, 'offline text kept on the phone across a reload');
  await phone.context.setOffline(false);
  await syncNow(phone.page);
  await driveHas(OFFLINE, 'offline edit → Drive after reconnecting');
  await syncNow(pc.page);
  await waitForText(pc.page, OFFLINE, 'PC receives the offline edit');

  assert.deepEqual(errors, [], 'the app threw during the run');
});
