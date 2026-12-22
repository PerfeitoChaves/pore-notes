// Phone layout check: builds the real app, opens it in Chrome at a phone's size and walks
// every screen a person reaches from the bottom bar, the drawer and settings. It fails when
// anything sticks out past the right edge of the screen (the bug that hid half of Meu Dia's
// cards) or when the page throws.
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
  '.woff2': 'font/woff2',
};

/**
 * Elements that reach past the right edge of the screen. Content inside a box that is meant
 * to scroll sideways (a row of tabs or chips, kanban columns, a wide table) or that clips on
 * purpose is fine. A page that scrolls down is not such a box: if a card is wider than it,
 * the card is cut off or the page slides sideways, which is the bug.
 */
function findOverflow() {
  const vw = document.documentElement.clientWidth;
  const sideways = (box, child) => {
    const cs = getComputedStyle(box);
    if (cs.display.includes('flex') && !cs.flexDirection.startsWith('column') && cs.flexWrap === 'nowrap') return true;
    if (cs.display.includes('grid') && cs.gridAutoFlow.includes('column')) return true;
    if (cs.whiteSpace === 'nowrap' || box.tagName === 'PRE') return true;
    return ['TABLE', 'PRE', 'CODE', 'IMG', 'VIDEO', 'CANVAS', 'svg'].includes(child.tagName);
  };
  const isFine = (el) => {
    for (let child = el, a = el.parentElement; a && a !== document.body; child = a, a = a.parentElement) {
      const ox = getComputedStyle(a).overflowX;
      if (ox === 'visible') continue;
      if (a.getBoundingClientRect().right > vw + 1) return true; // the box itself gets reported
      if (ox === 'hidden' || ox === 'clip') {
        // A small box clipping its content is a choice (ellipsis, thumbnails). A screen-wide
        // layout box clipping it is the page edge cutting a card off.
        const b = a.getBoundingClientRect();
        return !(b.width >= vw - 2 && b.height >= window.innerHeight * 0.5);
      }
      return sideways(a, child);
    }
    return false;
  };
  const found = [];
  for (const el of document.querySelectorAll('body *')) {
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height || r.right <= vw + 1 || r.left >= vw) continue;
    if (getComputedStyle(el).position === 'fixed' && r.left >= vw - 2) continue;
    if (isFine(el)) continue;
    // Report the outermost offender only: its children stick out because it does.
    const parent = el.parentElement;
    if (parent && parent !== document.body && parent.getBoundingClientRect().right > vw + 1 && !isFine(parent)) continue;
    const cls = typeof el.className === 'string' && el.className ? '.' + el.className.trim().split(/\s+/).join('.') : '';
    found.push(`${el.tagName.toLowerCase()}${cls} reaches ${Math.round(r.right)}px of ${vw}px`);
  }
  return [...new Set(found)].slice(0, 8);
}

test('Phone layout: no screen runs off the right edge', {
  skip: !chrome && !process.env.CI ? 'Install Chrome or set CHROME_BIN' : false, timeout: 240000,
}, async (t) => {
  assert.ok(chrome, 'Set CHROME_BIN to run browser tests');
  const { chromium } = await import('playwright-core');

  const outDir = mkdtempSync(join(tmpdir(), 'pore-phone-'));
  await build({ logLevel: 'error', build: { outDir, emptyOutDir: true } });

  const server = createServer((req, res) => {
    const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^(\.\.[/\\])+/, '');
    let file = join(outDir, path);
    if (!file.startsWith(outDir) || !existsSync(file) || /[\\/]$/.test(path)) file = join(outDir, 'index.html');
    res.writeHead(200, { 'Content-Type': TYPES[extname(file)] || 'application/octet-stream' });
    res.end(readFileSync(file));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const url = `http://127.0.0.1:${server.address().port}/`;

  const browser = await chromium.launch({ executablePath: chrome, headless: true });
  t.after(async () => {
    await browser.close();
    server.close();
    server.closeAllConnections();
    await rm(outDir, { recursive: true, force: true });
  });

  const context = await browser.newContext({
    viewport: { width: 412, height: 915 },
    deviceScaleFactor: 1,
    isMobile: true,
    hasTouch: true,
    userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36',
  });
  // Sync switched on, so the header's cloud button and the sync panel are part of the walk.
  await context.addInitScript(() => {
    if (!localStorage.getItem('pore.drive.state.v1')) {
      localStorage.setItem('pore.drive.state.v1', JSON.stringify({ enabled: true, encrypted: false, notes: {}, media: {} }));
    }
  });
  const page = await context.newPage();
  const pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(e.message));

  const problems = [];
  const settle = () => page.waitForTimeout(700);
  const check = async (screen) => {
    await settle();
    for (const line of await page.evaluate(findOverflow)) problems.push(`${screen}: ${line}`);
  };
  const bottomNav = (label) => page.locator('.mobile-bottom-nav button', { hasText: label }).click();
  const openDrawer = async () => {
    const closed = await page.evaluate(() => {
      const r = document.querySelector('.sidebar')?.getBoundingClientRect();
      return !r || r.right < 50 || r.left < -10;
    });
    if (closed) {
      await bottomNav('Páginas');
      await settle();
    }
  };
  const closeOverlay = async () => {
    await page.keyboard.press('Escape');
    await settle();
  };

  await page.goto(url, { waitUntil: 'networkidle' });
  await page.locator('.mobile-bottom-nav').waitFor();
  await check('Página inicial');

  await openDrawer();
  await check('Gaveta de páginas');

  // A flick closes it, even when a busy phone tells of the whole flick in one late move.
  const touch = await context.newCDPSession(page);
  const finger = (type, x) => touch.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y: 500 }] });
  const drawer = await page.locator('.sidebar').boundingBox();
  await finger('touchStart', drawer.x + drawer.width * 0.8);
  await page.waitForTimeout(250);
  await finger('touchMove', drawer.x + drawer.width * 0.4);
  await finger('touchEnd');
  await settle();
  const left = await page.locator('.sidebar').boundingBox();
  assert.ok(left.x + left.width < 5, `the drawer stayed open: ${JSON.stringify(left)}`);

  const titles = await page.$$eval('.sidebar .note-item-title', (els) =>
    [...new Set(els.map((e) => e.textContent.trim()).filter(Boolean))]);
  assert.ok(titles.length >= 3, `expected the sample pages in the drawer, got ${titles.length}`);
  for (const title of titles) {
    await openDrawer();
    await page.locator('.sidebar .note-item-title', { hasText: title }).first().click();
    await check(`Página "${title}"`);
  }
  for (const entry of ['Livros', 'Calendário']) {
    await openDrawer();
    await page.locator('.sidebar').getByText(entry, { exact: true }).first().click();
    await check(entry);
  }

  await bottomNav('Meu Dia');
  await check('Meu Dia');
  await bottomNav('Estudos');
  await check('Estudos');
  await bottomNav('Criar');
  await check('Criar página');
  await closeOverlay();
  await bottomNav('Buscar');
  await check('Buscar');
  await closeOverlay();

  await page.locator('.mobile-cloud').click();
  await check('Sincronização');
  await closeOverlay();

  await bottomNav('Meu Dia');
  await settle();
  await page.locator('.topbar--mobile').getByRole('button', { name: 'Configurações' }).click();
  await page.locator('.app-settings-nav-btn').first().waitFor();
  const tabs = await page.$$eval('.app-settings-nav-btn', (els) => els.map((e) => e.textContent.trim()));
  assert.ok(tabs.length >= 5, 'settings tabs should render');
  for (const tab of tabs) {
    await page.locator('.app-settings-nav-btn', { hasText: tab }).first().click();
    await check(`Configurações → ${tab}`);
  }

  assert.deepEqual(pageErrors, [], 'the page threw while walking the screens');
  assert.deepEqual(problems, [], 'something runs past the right edge of a 412px-wide phone screen');
});
