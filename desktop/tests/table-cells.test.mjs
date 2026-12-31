// A table is written in plain fields. What is not being written shows as the page will read.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openApp, skip } from './app.mjs';

test('A table cell shows its formatting, and its marks only while it is written', { skip, timeout: 60000 }, async (t) => {
  const { browser, url } = await openApp(t);
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await page.goto(url);
  // The first page anyone sees has a table of shortcuts, each written between backticks.
  const cell = page.locator('td:has(> .pore-table-cell):has(input[value="`Ctrl+K`"])').first();
  const field = page.locator('input[value="`Ctrl+K`"]').first();
  await field.waitFor();
  const look = () => field.evaluate((el) => ({
    marks: getComputedStyle(el).color !== 'rgba(0, 0, 0, 0)',
    shown: [...el.parentElement.querySelectorAll('.pore-table-shown')].filter((s) => getComputedStyle(s).visibility === 'visible').map((s) => s.textContent),
  }));
  assert.deepEqual(await look(), { marks: false, shown: ['Ctrl+K'] });

  // Code letters are wider than the field's: the cell makes room instead of cutting the text.
  for (const width of [1440, 393]) {
    await page.setViewportSize({ width, height: 900 });
    await page.waitForTimeout(300);
    const cut = await page.locator('.pore-table-shown, .pore-table-input').evaluateAll((all) => all.filter((el) => el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1)
      .map((el) => el.value ?? el.textContent));
    assert.deepEqual(cut, [], `cut at ${width}`);
  }
  await page.setViewportSize({ width: 1440, height: 900 });

  // A click where the formatted text is still lands in the field.
  await cell.click();
  assert.equal(await field.evaluate((el) => el === document.activeElement), true);
  assert.deepEqual(await look(), { marks: true, shown: [] });

  // Plain text is drawn by the field itself, as before.
  const plain = page.locator('input.pore-table-input[value="Global"]').first();
  assert.equal(await plain.evaluate((el) => getComputedStyle(el).color !== 'rgba(0, 0, 0, 0)' && !el.parentElement.querySelector('.pore-table-shown')), true);
});
