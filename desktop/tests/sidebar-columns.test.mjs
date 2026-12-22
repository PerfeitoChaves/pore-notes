// Pages, folders and pages with subpages used to start at seven different places, and a subpage
// further left than its parent. Every row of the tree must stand on the column of its level.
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

test('Names in the sidebar line up by level', {
  skip: !chrome && !process.env.CI ? 'Install Chrome or set CHROME_BIN' : false, timeout: 180000,
}, async (t) => {
  assert.ok(chrome, 'Set CHROME_BIN to run browser tests');
  const { chromium } = await import('playwright-core');

  const outDir = mkdtempSync(join(tmpdir(), 'pore-columns-'));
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

  for (const [form, viewport] of [['desktop', { width: 1280, height: 900 }], ['phone', { width: 412, height: 900 }]]) {
    const page = await browser.newPage({ viewport });
    await page.goto(`http://127.0.0.1:${server.address().port}/`, { waitUntil: 'networkidle' });
    await page.locator('.sidebar-list .note-item-title').first().waitFor({ state: 'attached' });

    const rows = () => page.evaluate(() => {
      const from = document.querySelector('.sidebar').getBoundingClientRect().left;
      return [...document.querySelectorAll('.sidebar-list :is(.ws-tree-row, .note-item--tree)')]
        .filter((row) => row.offsetHeight)
        .map((row) => {
          const name = row.querySelector('.ws-tree-label, .note-item-title');
          return {
            name: name.textContent,
            level: Number(getComputedStyle(row).getPropertyValue('--depth')),
            left: Math.round(name.getBoundingClientRect().left - from),
            height: row.offsetHeight,
            size: getComputedStyle(name).fontSize,
          };
        });
    });
    const lined = async (when) => {
      const all = await rows();
      const columns = new Map();
      for (const { name, level, left } of all) {
        columns.set(level, columns.get(level) ?? left);
        assert.equal(left, columns.get(level), `${form}, ${when}: "${name}" is off the column of level ${level}`);
      }
      const ordered = [...columns].sort(([a], [b]) => a - b).map(([, left]) => left);
      assert.ok(ordered.length >= 3, `${form}: the example notes have ${ordered.length} levels`);
      ordered.reduce((outer, inner) => (assert.ok(inner >= outer + 12, `${form}: ${ordered}`), inner));
      assert.equal(new Set(all.map((row) => row.height)).size, 1, `${form}, ${when}: rows of different heights`);
      assert.equal(new Set(all.map((row) => row.size)).size, 1, `${form}, ${when}: names of different sizes`);
      return all;
    };

    const before = await lined('at rest');
    for (const density of ['compact', 'spacious', 'comfortable']) {
      await page.evaluate((value) => { document.documentElement.dataset.density = value; }, density);
      await lined(density);
    }
    if (form === 'desktop') {
      await page.locator('.sidebar-header-actions .icon-btn').nth(1).click();
      await page.locator('.note-batch-check').first().waitFor();
      assert.deepEqual((await lined('choosing pages')).map((row) => row.left), before.map((row) => row.left));
    }
    await page.close();
  }
});
