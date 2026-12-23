// Pages, folders and pages with subpages used to start at seven different places, and a subpage
// further left than its parent. Every row of the tree must stand on the column of its level.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openApp, skip } from './app.mjs';

test('Names in the sidebar line up by level', { skip, timeout: 180000 }, async (t) => {
  const { browser, url } = await openApp(t);

  for (const [form, viewport] of [['desktop', { width: 1280, height: 900 }], ['phone', { width: 412, height: 900 }]]) {
    const page = await browser.newPage({ viewport });
    await page.goto(url, { waitUntil: 'networkidle' });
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
