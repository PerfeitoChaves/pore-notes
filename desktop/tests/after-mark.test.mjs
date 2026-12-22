// "Escrever" hides the Markdown marks, so "still in bold" and "after the bold" are the same place
// on screen. What is typed after a closed mark must stay out of it, on any keyboard.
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

test('Text typed after a closed mark stays out of it', {
  skip: !chrome && !process.env.CI ? 'Install Chrome or set CHROME_BIN' : false, timeout: 180000,
}, async (t) => {
  assert.ok(chrome, 'Set CHROME_BIN to run browser tests');
  const { chromium } = await import('playwright-core');

  const outDir = mkdtempSync(join(tmpdir(), 'pore-mark-'));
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
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`http://127.0.0.1:${server.address().port}/`, { waitUntil: 'networkidle' });
  const keyboard = await page.context().newCDPSession(page);
  const type = (text) => page.keyboard.type(text);
  const press = async (...keys) => { for (const key of keys) await page.keyboard.press(key); };
  /** One word the way an Android keyboard sends it: rewritten whole on every touch. */
  const compose = async (word) => {
    for (let n = 1; n <= word.length; n++) {
      await keyboard.send('Input.imeSetComposition', { text: word.slice(0, n), selectionStart: n, selectionEnd: n });
    }
    await keyboard.send('Input.insertText', { text: word });
  };
  const line = () => page.evaluate(() => document.activeElement.textContent);

  await newPage(page);
  await type('Marcas');
  await press('Enter');
  await page.waitForFunction(() => document.activeElement?.dataset.richLine === '1');
  /** Each case starts on an empty line. */
  const check = (name, act, expected) => t.test(name, async () => {
    await press('End', 'Enter');
    if (await line()) await press('Enter'); // a new list item: the second Enter ends the list
    await page.waitForFunction(() => document.activeElement?.textContent === '');
    await act();
    assert.equal(await line(), expected);
  });

  for (const mark of ['**x**', '__x__', '*x*', '_x_', '~~x~~', '==x==', '==[verde]x==', '`x`', '::x::', '++x++',
    '||x||', '!!x!!', '{cor:azul}x{/cor}', '{size:lg}x{/size}', '{sup}x{/sup}', '[[Pagina]]',
    '[site](https://exemplo.com)', '==**x**==', '**a ==x==**']) {
    await check(`typed after ${mark}`, () => type(`a ${mark} b`), `a ${mark} b`);
  }
  await check('one mark right after another', () => type('**a**==b==, c'), '**a**==b==, c');
  await check('in a list', () => type('- **a** b'), '- **a** b');
  await check('composed after a mark', async () => {
    await type('**a**');
    await press('Space');
    await compose('café');
  }, '**a** café');
  await check('composed with no space', async () => {
    await type('`a`');
    await compose('mente');
  }, '`a`mente');

  // The side the caret came from is the side it is on.
  await check('the end of the line is after the mark', async () => {
    await type('a **b**');
    await press('Home', 'End');
    await type(' c');
  }, 'a **b** c');
  await check('a click at the end of the line too', async () => {
    await type('a **bcd**');
    await press('Home');
    const box = await page.evaluate(() => {
      const { left, top, height, width } = document.activeElement.getBoundingClientRect();
      return { x: left + width - 60, y: top + height / 2 };
    });
    await page.mouse.click(box.x, box.y);
    await type(' e');
  }, 'a **bcd** e');
  await check('walking to the end of the word stays in it', async () => {
    await type('**ab**');
    await press('ArrowLeft', 'ArrowRight');
    await type('c');
  }, '**abc**');
  await check('one more step at the end of the line leaves it', async () => {
    await type('**ab**');
    await press('ArrowLeft', 'ArrowRight', 'ArrowRight');
    await type(' c');
  }, '**ab** c');
  await check('walking back from the text after it stays out', async () => {
    await type('**ab** c');
    await press('ArrowLeft', 'ArrowLeft');
    await type(',');
  }, '**ab**, c');
  await check('no step is lost crossing it', async () => {
    await type('**ab** c');
    await press('ArrowLeft', 'ArrowLeft', 'ArrowLeft');
    await type('X');
    await press('ArrowRight', 'ArrowRight', 'ArrowRight');
    await type('Y');
  }, '**aXb** cY');

  await check('a shortcut opens and closes the mark', async () => {
    await type('a ');
    await press('Control+b');
    await type('muito bom');
    await press('Control+b');
    await type(' b');
  }, 'a **muito bom** b');

  await check('Backspace takes the last letter shown', async () => {
    await type('a **bcd**');
    await press('Backspace');
    await type('e');
  }, 'a **bce**');
  await check('Delete takes the letter after it', async () => {
    await type('**a** b');
    await press('ArrowLeft', 'ArrowLeft', 'Delete');
  }, '**a**b');
  await check('Enter splits after the mark', async () => {
    await type('**a** b');
    await press('ArrowLeft', 'ArrowLeft', 'Enter', 'ArrowUp');
    await press('End');
    await type('!');
  }, '**a**!');
  await check('undo goes back through it', async () => {
    await type('**a**');
    await page.waitForTimeout(900);
    await type(' b');
    await press('Control+z');
  }, '**a**');
  await check('the slash menu opens after it', async () => {
    await type('**a** /');
    await page.waitForTimeout(100);
    await press('Escape');
  }, '**a** /');

  // Nothing of this may reach the note.
  const stored = await page.evaluate(() => document.querySelector('.block-row [data-rich-line]').textContent);
  assert.ok(!/[\u200b\u200c\u200d\ufeff\ufffc]/.test(stored));
  assert.deepEqual(errors, []);
});
