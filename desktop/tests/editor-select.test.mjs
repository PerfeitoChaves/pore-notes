// Dragging in the editor's empty margin selects whole lines (blocks). It must not also start
// the browser's own text selection, which used to paint the title, the "Adicionar linha"
// button and the floating toolbar ("5 selecionados", "Grifar", "Copiar"…) as selected text.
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
};

test('Dragging across lines selects the lines, not the text around them', {
  skip: !chrome && !process.env.CI ? 'Install Chrome or set CHROME_BIN' : false, timeout: 180000,
}, async (t) => {
  assert.ok(chrome, 'Set CHROME_BIN to run browser tests');
  const { chromium } = await import('playwright-core');

  const outDir = mkdtempSync(join(tmpdir(), 'pore-select-'));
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

  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  await page.goto(`http://127.0.0.1:${server.address().port}/`, { waitUntil: 'networkidle' });
  await page.keyboard.press('Alt+n');
  await page.locator('.title-input').waitFor();
  await page.keyboard.type('lista');
  await page.keyboard.press('Enter');
  for (const line of ['capa poco f7 pro', 'Teclado silencioso', 'Cinto', 'Meia']) {
    await page.keyboard.type(line);
    await page.keyboard.press('Enter');
  }
  await page.keyboard.press('Escape');
  await page.mouse.click(1250, 860);

  const rows = await page.locator('.block-row').evaluateAll((els) =>
    els.map((e) => { const r = e.getBoundingClientRect(); return { top: r.top, right: r.right, bottom: r.bottom }; }));
  assert.ok(rows.length >= 4, 'the note has its lines');
  // From the empty space at the end of the first line down past the last one.
  const x = rows[0].right - 10;
  const y = (rows[0].top + rows[0].bottom) / 2;
  const endY = rows[rows.length - 1].bottom + 60;
  await page.mouse.move(x, y);
  await page.mouse.down();
  for (let i = 1; i <= 20; i++) await page.mouse.move(x - i * 2, y + ((endY - y) * i) / 20);
  await page.mouse.up();
  await page.locator('.group-action-bar').waitFor();

  const state = await page.evaluate(() => ({
    selectedLines: document.querySelectorAll('.block-row--selected').length,
    selectedText: window.getSelection()?.toString().trim() ?? '',
  }));
  assert.ok(state.selectedLines >= 4, `the drag selected ${state.selectedLines} lines`);
  assert.equal(state.selectedText, '', 'the drag also selected text on the page');

  // Text in a line can still be selected by hand afterwards.
  await page.keyboard.press('Escape');
  // The row, not getByText: a line being edited holds its text in a textarea, where
  // getByText cannot see it, so clicking by text depended on which line was open.
  await page.locator('.block-row').nth(1).locator('.block-content').click();
  await page.locator('textarea.block-line-textarea').first().waitFor();
  await page.keyboard.press('Home');
  await page.keyboard.press('Shift+End');
  const picked = await page.evaluate(() => {
    const el = document.activeElement;
    return el && 'selectionStart' in el ? el.value.slice(el.selectionStart, el.selectionEnd) : '';
  });
  assert.equal(picked, 'Teclado silencioso');
});
