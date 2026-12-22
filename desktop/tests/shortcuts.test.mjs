// The everyday keys work like a text editor's: Ctrl+A selects the page and typing replaces
// it, a click away or Esc drops the selection, Ctrl+T opens a page, Ctrl+W closes it,
// Ctrl+Tab / Ctrl+N-digit switch pages, Ctrl+F finds.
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
  '.woff2': 'font/woff2', '.webp': 'image/webp',
};

test('Keyboard shortcuts select, replace, open, close and switch pages', {
  skip: !chrome && !process.env.CI ? 'Install Chrome or set CHROME_BIN' : false, timeout: 180000,
}, async (t) => {
  assert.ok(chrome, 'Set CHROME_BIN to run browser tests');
  const { chromium } = await import('playwright-core');

  const outDir = mkdtempSync(join(tmpdir(), 'pore-keys-'));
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
  await page.goto(`http://127.0.0.1:${server.address().port}/`, { waitUntil: 'networkidle' });

  // While pages change, the old one stays on screen for a moment as an inert copy (.stage-ghost).
  const live = (selector) => page.locator(`${selector}:not(.stage-ghost *)`);
  const selected = () => live('.block-row--selected').count();
  const rows = () => live('.block-row').count();
  const titleInput = live('.title-input');
  const title = () => titleInput.inputValue();
  const lineTexts = () => live('.block-row').evaluateAll((els) =>
    els.map((e) => (e.querySelector('[data-rich-line]')?.value ?? e.textContent ?? '').trim()));

  // Ctrl+T opens a new page.
  await newPage(page, 'Control+t');
  await page.keyboard.type('um');
  await page.keyboard.press('Enter');
  for (const line of ['primeira', 'segunda', 'terceira']) {
    await page.keyboard.type(line);
    await page.keyboard.press('Enter');
  }
  await page.keyboard.type('quarta');
  const total = await rows();
  assert.ok(total >= 4, `the page has ${total} lines`);

  // Ctrl+A from inside a line takes the whole page, not just that line.
  await page.keyboard.press('Control+a');
  await page.locator('.group-action-bar').waitFor();
  assert.equal(await selected(), total, 'Ctrl+A selected every line');

  // A plain click away drops the selection (it used to need the bar's X).
  await page.mouse.click(1250, 860);
  await page.locator('.group-action-bar').waitFor({ state: 'detached' });
  assert.equal(await selected(), 0, 'clicking away cleared the selection');

  // Ctrl+A with the focus on the page itself, then Esc drops it.
  await page.keyboard.press('Control+a');
  await page.locator('.group-action-bar').waitFor();
  assert.equal(await selected(), total, 'Ctrl+A from the page selected every line');
  await page.keyboard.press('Escape');
  await page.locator('.group-action-bar').waitFor({ state: 'detached' });

  // Clicking the bar itself keeps the selection.
  await page.keyboard.press('Control+a');
  await page.locator('.group-action-count').click();
  assert.equal(await selected(), total, 'clicking the bar kept the selection');

  // Typing replaces the whole selection with what was typed.
  await page.keyboard.type('novo');
  await page.locator('.group-action-bar').waitFor({ state: 'detached' });
  assert.deepEqual((await lineTexts()).filter(Boolean), ['novo'], 'typing replaced the selected lines');
  assert.equal(await title(), 'um', 'the title was left alone');

  // Ctrl+F opens the find bar on a note, and every key typed there stays there. It used
  // to move the caret into the note on the first hit, so the rest of the query was typed
  // over the note's text.
  await page.keyboard.press('Enter');
  await page.keyboard.type('outro novo aqui');
  const before = await lineTexts();
  await page.keyboard.press('Control+f');
  await page.locator('.note-find-bar').waitFor();
  await page.keyboard.type('novo', { delay: 40 });
  await page.waitForTimeout(300);
  assert.equal(await page.locator('.note-find-input').inputValue(), 'novo', 'the whole query is in the find field');
  assert.ok(await page.evaluate(() => document.activeElement?.classList.contains('note-find-input')), 'the find field kept the focus');
  assert.deepEqual(await lineTexts(), before, 'the note was not typed into');
  assert.equal(await page.locator('.note-find-count').textContent(), '1/2');
  const marks = () => page.evaluate(() => ({
    all: CSS.highlights.get('pore-find')?.size ?? 0,
    current: [...(CSS.highlights.get('pore-find-current') ?? [])].map((r) => r.toString()),
  }));
  assert.deepEqual(await marks(), { all: 2, current: ['novo'] }, 'both hits are marked on the page');
  // Enter goes to the next hit, still without leaving the field.
  await page.keyboard.press('Enter');
  assert.equal(await page.locator('.note-find-count').textContent(), '2/2');
  assert.deepEqual(await lineTexts(), before, 'Enter in the find field did not touch the note');
  // Esc closes, clears the marks and leaves the caret on the hit it was showing.
  await page.keyboard.press('Escape');
  await page.locator('.note-find-bar').waitFor({ state: 'detached' });
  assert.equal((await marks()).all, 0, 'closing cleared the marks');
  const picked = await page.evaluate(() => {
    const el = document.activeElement;
    return el && 'selectionStart' in el ? el.value.slice(el.selectionStart, el.selectionEnd) : null;
  });
  assert.equal(picked, 'novo', 'the caret went to the hit');

  // A second page, then switch pages. The welcome page is already open as the first tab.
  const showing = (want) => page.waitForFunction((w) => document.querySelector('.title-input')?.value === w, want);
  await page.keyboard.press('Control+t');
  await showing('');
  await page.keyboard.type('dois');
  await page.locator('.workspace-tab').nth(1).waitFor();
  const tabs = await page.locator('.workspace-tab .workspace-tab-label').allTextContents();
  assert.deepEqual(tabs.slice(-2), ['um', 'dois'], `tabs: ${tabs.join(' | ')}`);
  await page.keyboard.press('Control+Shift+Tab');
  await showing('um');
  await page.keyboard.press('Control+Tab');
  await showing('dois');
  await page.keyboard.press('Control+Tab'); // wraps around to the first tab
  await showing(tabs[0]);
  await page.keyboard.press(`Control+${tabs.length - 1}`);
  await showing('um');
  await page.keyboard.press('Control+9'); // the last tab
  await showing('dois');
  await page.keyboard.press('Control+PageUp');
  await showing('um');
  await page.keyboard.press('Control+PageDown');
  await showing('dois');

  // Ctrl+W closes the open page and shows the one beside it; closing the last shows Meu Dia.
  for (let left = tabs.length - 1; left >= 1; left--) {
    await page.keyboard.press('Control+w');
    await page.waitForFunction((n) => document.querySelectorAll('.workspace-tab').length === (n > 1 ? n : 0), left);
  }
  await titleInput.waitFor();
  const lastOne = await title();
  await page.keyboard.press('Control+w');
  await page.locator('.myday-view').waitFor();

  // Ctrl+Shift+T brings it back.
  await page.keyboard.press('Control+Shift+t');
  await showing(lastOne);
});
