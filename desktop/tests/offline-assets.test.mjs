// The app's fonts and animated emoji ship with it: with Google's font servers unreachable
// (offline, or blocked), the interface, the book reader and the emoji look the same, and
// the app never asks those servers for anything it ships.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'vite';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { extname, join, normalize } from 'node:path';

const chrome = process.env.CHROME_BIN || ['/usr/bin/google-chrome', '/usr/bin/chromium',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  join(process.env.PROGRAMFILES || '', 'Google/Chrome/Application/chrome.exe')].find(existsSync);

const TYPES = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2', '.webp': 'image/webp',
};

// The chapter frame's policy, read from the reader itself so this test follows any change.
const bookSource = readFileSync(new URL('../../src/components/pages/BookPage.tsx', import.meta.url), 'utf8');
const frameCsp = /const FRAME_CSP =\s*"([^"]*)"\s*\+\s*"([^"]*)"/.exec(bookSource).slice(1).join('');

test('Fonts and animated emoji load from the app, never from Google', {
  skip: !chrome && !process.env.CI ? 'Install Chrome or set CHROME_BIN' : false, timeout: 180000,
}, async (t) => {
  assert.ok(chrome, 'Set CHROME_BIN to run browser tests');
  const { chromium } = await import('playwright-core');

  const outDir = mkdtempSync(join(tmpdir(), 'pore-offline-'));
  await build({ logLevel: 'error', build: { outDir, emptyOutDir: true } });
  const server = createServer((req, res) => {
    const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^(\.\.[/\\])+/, '');
    if (path.startsWith('/__')) return res.writeHead(404).end();
    let file = join(outDir, path);
    if (!file.startsWith(outDir) || !existsSync(file) || path.endsWith('/')) file = join(outDir, 'index.html');
    res.writeHead(200, { 'Content-Type': TYPES[extname(file)] || 'application/octet-stream' });
    res.end(readFileSync(file));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const browser = await chromium.launch({ executablePath: chrome, headless: true });
  t.after(async () => {
    await browser.close();
    server.close();
    server.closeAllConnections();
    await rm(outDir, { recursive: true, force: true });
  });

  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' });
  const asked = [];
  await context.route(/^https:\/\/fonts\.(googleapis|gstatic)\.com\//, (route) => {
    asked.push(route.request().url());
    return route.abort('internetdisconnected');
  });
  const page = await context.newPage();
  await page.goto(`http://127.0.0.1:${server.address().port}/`, { waitUntil: 'networkidle' });

  // An animated emoji in a note plays from the app's own copy.
  await page.keyboard.press('Alt+n');
  await page.locator('.title-input').waitFor();
  await page.keyboard.type('emoji');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Lancamento :anim:1f680:🚀: hoje');
  await page.keyboard.press('Escape');
  await page.mouse.click(1250, 860);
  const emoji = page.locator('img[src="/emoji/1f680.webp"]');
  await emoji.waitFor();
  await page.waitForFunction(() => {
    const img = document.querySelector('img[src="/emoji/1f680.webp"]');
    return img && img.complete && img.naturalWidth > 0;
  });
  assert.equal(await emoji.evaluate((img) => img.naturalWidth), 96, 'the bundled emoji is the small copy');

  // With text on screen, the interface font is the app's own Inter.
  const uiFonts = await page.evaluate(async () => {
    await document.fonts.ready;
    return [...document.fonts].filter((f) => f.status === 'loaded').map((f) => f.family.replace(/["']/g, ''));
  });
  assert.ok(uiFonts.includes('Inter'), `the interface font loaded from the app (loaded: ${uiFonts.join(', ')})`);

  // The book reader's chapter frame, under its own policy, gets a reading font from the app.
  const readerFont = await page.evaluate(async (csp) => {
    const frame = document.createElement('iframe');
    frame.setAttribute('sandbox', 'allow-same-origin');
    frame.srcdoc = `<!DOCTYPE html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${csp}"><link id="pore-font" rel="stylesheet" href="/fonts/literata.css"></head><body><p style="font-family: Literata">Capitulo um, ação e reflexão.</p></body></html>`;
    const loaded = new Promise((resolve) => frame.addEventListener('load', resolve, { once: true }));
    document.body.appendChild(frame);
    await loaded;
    const doc = frame.contentDocument;
    await doc.fonts.load('16px Literata', 'ação');
    await doc.fonts.ready;
    const faces = [...doc.fonts].filter((f) => f.status === 'loaded').map((f) => f.family.replace(/["']/g, ''));
    frame.remove();
    return faces;
  }, frameCsp);
  assert.ok(readerFont.includes('Literata'), `the reader font loaded inside the chapter frame (loaded: ${readerFont.join(', ')})`);

  assert.deepEqual(asked, [], 'the app asked Google for fonts or emoji it ships');
});
