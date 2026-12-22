// Typing has a drawn caret, letters that grow in, and optional key sounds. None of it may touch
// the text: accents, emoji and keyboards that rewrite whole words must come out as typed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'vite';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { extname, join, normalize } from 'node:path';
import { newPage } from './new-page.mjs';

const chrome = process.env.CHROME_BIN || ['/usr/bin/google-chrome', '/usr/bin/chromium',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  join(process.env.PROGRAMFILES || '', 'Google/Chrome/Application/chrome.exe')].find(existsSync);

const TYPES = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml',
};

test('Typing moves and sounds without touching the text', {
  skip: !chrome && !process.env.CI ? 'Install Chrome or set CHROME_BIN' : false, timeout: 180000,
}, async (t) => {
  assert.ok(chrome, 'Set CHROME_BIN to run browser tests');
  const { chromium } = await import('playwright-core');

  const outDir = mkdtempSync(join(tmpdir(), 'pore-typing-'));
  await build({ logLevel: 'error', build: { outDir, emptyOutDir: true } });
  const server = createServer((req, res) => {
    const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^(\.\.[/\\])+/, '');
    if (path.startsWith('/__')) return res.writeHead(404).end();
    let file = join(outDir, path);
    if (!file.startsWith(outDir) || !existsSync(file) || /[\\/]$/.test(path)) file = join(outDir, 'index.html');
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

  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(() => {
    window.sounds = [];
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (when) {
      window.sounds.push(this.playbackRate.value);
      return start.call(this, when);
    };
  });
  await page.goto(`http://127.0.0.1:${server.address().port}/`, { waitUntil: 'networkidle' });
  const keyboard = await page.context().newCDPSession(page);

  const line = () => page.evaluate(() => document.activeElement.textContent);
  /** Everything has landed: no copy left behind, no letter still hidden, the caret on its place. */
  const settled = async (what) => {
    await page.waitForFunction(() => !document.querySelector('.pore-letter'));
    await page.waitForTimeout(200);
    const at = await page.evaluate(() => {
      const caret = document.querySelector('.pore-typing-caret').getBoundingClientRect();
      const real = getSelection().getRangeAt(0).getClientRects()[0];
      return {
        hidden: CSS.highlights.get('pore-typing')?.size ?? 0,
        off: real ? Math.hypot(caret.left - real.left, caret.top - real.top) : 0,
      };
    });
    assert.equal(at.hidden, 0, `${what}: a letter stayed hidden`);
    assert.ok(at.off < 1, `${what}: the caret is ${at.off}px away from the text`);
  };

  await newPage(page);
  await page.keyboard.type('Compras');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.activeElement?.dataset.richLine === '1');

  // A letter is gone in a third of a second, so they are counted as they are born.
  await page.evaluate(() => {
    window.born = '';
    new MutationObserver((records) => {
      for (const { addedNodes } of records) {
        for (const node of addedNodes) if (node.classList?.contains('pore-letter--new')) window.born += node.textContent;
      }
    }).observe(document.body, { childList: true, subtree: true });
  });
  await page.keyboard.press('a');
  await page.waitForFunction(() => window.born === 'a');
  await page.keyboard.type('rroz, feijão');
  await settled('typed at once');
  assert.equal(await line(), 'arroz, feijão');

  // An Android keyboard sends the whole word again on every touch.
  await page.keyboard.press('Space');
  for (const text of ['c', 'ca', 'caf', 'cafe', 'café']) {
    await keyboard.send('Input.imeSetComposition', { text, selectionStart: text.length, selectionEnd: text.length });
    await page.waitForTimeout(40);
  }
  await keyboard.send('Input.insertText', { text: 'café' });
  await settled('composed');
  assert.equal(await line(), 'arroz, feijão café');

  await keyboard.send('Input.insertText', { text: '👩‍🚀' });
  await page.keyboard.press('Backspace');
  await settled('emoji taken back');
  assert.equal(await line(), 'arroz, feijão café');

  // A line must not move when it stops being edited.
  await page.keyboard.press('Enter');
  for (const [text, kind] of [['- item', 'list'], ['- [ ] tarefa', 'task'], ['## Título', 'heading']]) {
    await page.keyboard.type(text);
    await page.waitForTimeout(120);
    const box = (index) => page.locator('.block-row').nth(index).evaluate((row) => {
      const walker = document.createTreeWalker(row, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const at = node.data.search(/item|tarefa|Título/);
        if (at < 0) continue;
        const range = document.createRange();
        range.setStart(node, at);
        range.setEnd(node, node.data.length);
        const { left, width } = range.getBoundingClientRect();
        return [left, width, row.offsetHeight].map(Math.round);
      }
      return null;
    });
    const index = (await page.locator('.block-row').count()) - 1;
    const editing = await box(index);
    await page.keyboard.press('Enter');
    await page.waitForTimeout(120);
    assert.deepEqual(await box(index), editing, `the ${kind} line moved when it lost the focus`);
    if (kind !== 'heading') await page.keyboard.press('Backspace');
  }

  // Chrome counts the padding of a one-line field as border; the caret must not.
  await page.evaluate(() => {
    const field = document.createElement('input');
    field.style.cssText = 'position:fixed;left:40px;top:40px;width:300px;padding:6px 10px 6px 34px;border:2px solid';
    document.body.append(field);
    field.focus();
  });
  await page.keyboard.type('i');
  await page.waitForTimeout(250);
  const inField = await page.evaluate(() => {
    const at = document.querySelector('.pore-typing-caret').getBoundingClientRect().left - 40;
    document.activeElement.remove();
    return at;
  });
  assert.ok(inField > 36 && inField < 44, `the caret is ${inField}px into a field whose text starts at 36px`);

  // Sounds: none until asked for.
  assert.equal(await page.evaluate(() => window.sounds.length), 0);
  await page.evaluate(() => {
    const key = 'pore.prefs.v1';
    localStorage.setItem(key, JSON.stringify({ ...JSON.parse(localStorage.getItem(key)), keySound: true, keySoundPack: 'click' }));
  });
  await page.reload({ waitUntil: 'networkidle' });
  await newPage(page);
  const heard = async (act) => {
    await page.evaluate(() => { window.sounds.length = 0; });
    await act();
    await page.waitForTimeout(80);
    return page.evaluate(() => window.sounds);
  };
  assert.equal((await heard(() => page.keyboard.press('a'))).length, 2, 'the key goes down and comes back');
  await page.evaluate(() => window.addEventListener('keydown', () => {
    for (const from = performance.now(); performance.now() - from < 120;);
  }, { once: true }));
  assert.equal((await heard(() => page.keyboard.press('s'))).length, 2, 'the same when the app is busy');
  assert.equal((await heard(() => page.keyboard.press('Control+b'))).length, 0, 'a shortcut types nothing');
  const touch = (text) => keyboard.send('Input.imeSetComposition', { text, selectionStart: text.length, selectionEnd: text.length });
  assert.equal((await heard(async () => {
    for (const text of ['o', 'ol', 'olá']) { await touch(text); await page.waitForTimeout(60); }
    await keyboard.send('Input.insertText', { text: 'olá' });
  })).length, 3, 'one sound for each touch, and none for confirming the word');

  // In a password field every key must sound alike.
  await page.evaluate(() => {
    const field = document.createElement('input');
    field.type = 'password';
    document.body.append(field);
    field.focus();
  });
  const secret = await heard(async () => { for (const key of 'q7zp') await page.keyboard.press(key); });
  assert.equal(secret.length, 4);
  assert.ok(secret.every((rate) => Math.abs(rate - 1) <= 0.016), `the pitch gives the key away: ${secret}`);

  assert.deepEqual(errors, []);
});
