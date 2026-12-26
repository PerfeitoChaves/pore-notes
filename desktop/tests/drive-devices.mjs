// The devices of one person: each a browser profile of its own, with the real app as built for
// release, and all with the same in-memory Google Drive.
//
// The Google sign-in itself cannot run here, so each profile starts in the state that signing in
// leaves behind: a valid token and sync switched on.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { setTimeout as wait } from 'node:timers/promises';
import { openApp } from './app.mjs';
import { makeDriveFixture } from './drive-fixture.mjs';

/** What sending a file in parts needs from each side. */
const TO_GOOGLE = ['content-range', 'x-upload-content-type', 'x-upload-content-length'];
const FROM_GOOGLE = ['location', 'range'];

/** A Drive of its own for a test. Tests that run side by side may share the `app`. */
export async function openDrive(t, app) {
  const { browser, url } = app ?? (await openApp(t));
  const handler = makeDriveFixture();
  const drive = {
    /** Everything that was sent, as text. */
    uploads: [],
    /** What the app threw, in any device. It should be empty. */
    errors: [],
    /** Says how an upload is refused, given its text and address: `{ status, message }`. */
    refuses: () => undefined,
    /** With a promise in it, the files of the pages only come once it resolves. */
    holds: null,
    /** What is there, as Google lists it. */
    files: async () => (await (await fetch(`${base}/drive/v3/files`)).json()).files,
    openDevice,
  };

  const server = createServer(async (req, res) => {
    if (req.method === 'GET' || req.method === 'DELETE') {
      const isFile = req.url.includes('alt=media') &&
        (await drive.files()).some((f) => f.appProperties?.k === 'media' && req.url.includes(`/${f.id}?`));
      if (isFile) await drive.holds;
      return handler(req, res);
    }
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = Buffer.concat(chunks);
    const text = body.toString('utf8');
    const refusal = drive.refuses(text, req.url);
    if (refusal) {
      res.writeHead(refusal.status, { 'content-type': 'application/json' });
      return res.end(JSON.stringify({ error: { code: refusal.status, message: refusal.message } }));
    }
    drive.uploads.push(text);
    const replay = (async function* () { yield body; })();
    return handler(Object.assign(replay, { method: req.method, url: req.url, headers: req.headers }), res);
  });
  t.after(() => {
    server.close();
    server.closeAllConnections();
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}`;

  // Connecting to Drive leaves pore-sync.json there: put it in place, as the first device would.
  const boundary = '--fixture';
  const meta = JSON.stringify({ v: 1, encrypted: false, createdAt: Date.now() });
  const metaRes = await fetch(`${base}/upload/drive/v3/files?uploadType=multipart`, {
    method: 'POST',
    body: `${boundary}\r\nContent-Type: application/json\r\n\r\n${JSON.stringify({ name: 'pore-sync.json', parents: ['appDataFolder'], appProperties: { k: 'meta' } })}\r\n` +
      `${boundary}\r\nContent-Type: application/json\r\n\r\n${meta}\r\n${boundary}--`,
  });
  const metaFileId = (await metaRes.json()).id;

  async function openDevice(name, options = {}) {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, ...options });
    t.after(() => context.close());
    await context.addInitScript((metaId) => {
      if (localStorage.getItem('pore.drive.state.v1')) return;
      localStorage.setItem('pore.drive.token.v1', JSON.stringify({ token: 'fixture', exp: Date.now() + 6 * 3600_000 }));
      localStorage.setItem('pore.drive.state.v1', JSON.stringify({
        enabled: true, encrypted: false, metaFileId: metaId, notes: {}, media: {},
      }));
    }, metaFileId);
    await context.route('https://www.googleapis.com/**', async (route) => {
      const req = route.request();
      const to = new URL(req.url());
      const res = await fetch(base + to.pathname + to.search, {
        method: req.method(),
        headers: Object.fromEntries(TO_GOOGLE.filter((h) => req.headers()[h]).map((h) => [h, req.headers()[h]])),
        body: ['GET', 'HEAD'].includes(req.method()) ? undefined : req.postDataBuffer(),
      }).catch(() => null);
      if (!res) return route.abort('connectionfailed');
      await route.fulfill({
        status: res.status,
        headers: {
          'content-type': res.headers.get('content-type') || 'application/octet-stream',
          'access-control-expose-headers': FROM_GOOGLE.join(),
          ...Object.fromEntries(FROM_GOOGLE.filter((h) => res.headers.get(h)).map((h) => [h, res.headers.get(h)])),
        },
        body: Buffer.from(await res.arrayBuffer()),
      });
    });
    const page = await context.newPage();
    page.setDefaultTimeout(15_000);
    page.on('pageerror', (e) => drive.errors.push(`${name}: ${e.message}`));
    // While a file is held, the network does not rest.
    await page.goto(url, { waitUntil: drive.holds ? 'load' : 'networkidle' });
    return { context, page };
  }
  return drive;
}

/** Nudges a device to sync now, as coming back to the app or regaining signal does. */
export const syncNow = (page) => page.evaluate(() => window.dispatchEvent(new Event('online')));

/** Waits for it to be so, and gives what it was. */
export async function until(what, isSo, ms = 30_000) {
  for (const end = Date.now() + ms; Date.now() < end; await wait(200)) {
    const so = await isSo();
    if (so) return so;
  }
  return assert.fail(what);
}

/** Waits until `text` is on screen, counting what sits inside inputs and editors too. */
export const waitForText = (page, text, label) =>
  page.waitForFunction(
    (wanted) => [document.body.innerText, ...[...document.querySelectorAll('input, textarea, [data-rich-line]')].map((e) => e.value)]
      .some((t) => t.includes(wanted)),
    text,
    { timeout: 30000, polling: 300 },
  ).catch((e) => assert.fail(`${label}: "${text}" never showed up (${e.message.split('\n')[0]})`));

export async function openNote(page, title) {
  const item = page.locator('.note-item-title', { hasText: title }).first();
  await item.waitFor({ timeout: 30000 }).catch(() => assert.fail(`"${title}" is not in the page list`));
  await item.click();
  await page.waitForTimeout(500);
}

/** The files of the pages on this device, as they are stored. */
export const filesHere = (page) => page.evaluate(() => new Promise((resolve, reject) => {
  const open = indexedDB.open('pore.media.v1');
  // The app makes it. One made here, before that, would lack what the app puts in it, for good.
  open.onupgradeneeded = () => open.transaction.abort();
  open.onerror = () => (open.error.name === 'AbortError' ? resolve([]) : reject(open.error));
  open.onsuccess = () => {
    const all = open.result.transaction('files').objectStore('files').getAll();
    all.onsuccess = () => {
      open.result.close();
      resolve(all.result.map((f) => ({ id: f.id, name: f.name, open: Boolean(f.blob), locked: Boolean(f.encrypted) })));
    };
  };
}));
