// The app's fonts and animated emoji ship with it: with Google's font servers unreachable
// (offline, or blocked), the interface, the book reader and the emoji look the same, and
// the app never asks those servers for anything it ships.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { openApp, skip } from './app.mjs';
import { newPage } from './new-page.mjs';

// The chapter frame's policy, read from the reader itself so this test follows any change.
const bookSource = readFileSync(new URL('../../src/components/pages/BookPage.tsx', import.meta.url), 'utf8');
const frameCsp = /const FRAME_CSP =\s*"([^"]*)"\s*\+\s*"([^"]*)"/.exec(bookSource).slice(1).join('');

test('Fonts and animated emoji load from the app, never from Google', { skip, timeout: 180000 }, async (t) => {
  const { browser, url } = await openApp(t);

  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' });
  const asked = [];
  await context.route(/^https:\/\/fonts\.(googleapis|gstatic)\.com\//, (route) => {
    asked.push(route.request().url());
    return route.abort('internetdisconnected');
  });
  const page = await context.newPage();
  await page.goto(url, { waitUntil: 'networkidle' });

  // An animated emoji in a note plays from the app's own copy.
  await newPage(page);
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

  // With text on screen, the interface font is the app's own Figtree.
  const uiFonts = await page.evaluate(async () => {
    await document.fonts.ready;
    return [...document.fonts].filter((f) => f.status === 'loaded').map((f) => f.family.replace(/["']/g, ''));
  });
  assert.ok(uiFonts.includes('Figtree'), `the interface font loaded from the app (loaded: ${uiFonts.join(', ')})`);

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
