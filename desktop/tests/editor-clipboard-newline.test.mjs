// Desktop editor regression tests for Enter / Shift+Enter splits, blur-timer races,
// single-line copy/cut/paste (including after inline marks), multi-line CRLF paste caret
// placement with undo, and Ctrl+A / Ctrl+C / Ctrl+V block replacement.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openApp, skip } from './app.mjs';
import { newPage } from './new-page.mjs';

const readLines = (page) =>
  page.locator('.block-row:not(.stage-ghost *):not([data-ghost])').evaluateAll((rows) =>
    rows.map((row) => {
      const rich = row.querySelector('[data-rich-line="1"]');
      if (rich) return rich.textContent ?? '';
      return row.querySelector('.block-content')?.textContent ?? '';
    }),
  );

const readActiveLineState = (page) =>
  page.evaluate(() => {
    const el = document.activeElement;
    if (!el || el.dataset?.richLine !== '1') return null;
    return {
      value: el.value,
      start: el.selectionStart,
      end: el.selectionEnd,
    };
  });

const pastePlain = (page, text) =>
  page.evaluate((payload) => {
    const target = document.activeElement;
    if (!target) throw new Error('No active element for paste');
    const data = new DataTransfer();
    data.setData('text/plain', payload);
    const ev = new ClipboardEvent('paste', {
      bubbles: true,
      cancelable: true,
      clipboardData: data,
    });
    target.dispatchEvent(ev);
  }, text);

test('Desktop editor copy/paste and newline flows', { skip, timeout: 120000 }, async (t) => {
  const { browser, url } = await openApp(t);
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  t.after(() => context.close());

  const page = await context.newPage();
  page.setDefaultTimeout(10_000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(url, { waitUntil: 'load' });

  await t.test('Enter splits a line and typing after split survives the 120ms blur timer', async () => {
    await newPage(page);
    await page.keyboard.type('Teste Enter');
    await page.keyboard.press('Enter');
    await page.keyboard.type('abcdef');
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('Enter');
    await page.keyboard.type('123');
    await page.waitForTimeout(300);

    const lines = await readLines(page);
    assert.deepEqual(lines.slice(0, 2), ['abc', '123def']);
  });

  await t.test('Shift+Enter inside a list item opens a plain line without list marker', async () => {
    await newPage(page);
    await page.keyboard.type('Teste Shift+Enter');
    await page.keyboard.press('Enter');
    await page.keyboard.type('- item fim');
    // Move caret right before " fim"
    for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('Shift+Enter');
    await page.keyboard.type('nota ');
    await page.waitForTimeout(250);

    const lines = await readLines(page);
    assert.deepEqual(lines.slice(0, 2), ['•item', 'nota  fim']);
    await page.locator('.block-row:not(.stage-ghost *):not([data-ghost])').nth(0).locator('.block-content').click();
    await page.locator('[data-rich-line="1"]').first().waitFor();
    assert.equal((await readActiveLineState(page))?.value, '- item');
  });

  await t.test('single-line copy, cut, and paste work cleanly including after bold marks', async () => {
    await newPage(page);
    await page.keyboard.type('Teste clipboard');
    await page.keyboard.press('Enter');
    await page.keyboard.type('**negrito** ');
    await page.keyboard.press('Enter');
    await page.keyboard.type('alvo');
    await page.keyboard.press('Home');
    await page.keyboard.press('Shift+End');
    await page.keyboard.press('Control+c');
    await page.keyboard.press('Control+x');
    await page.waitForTimeout(80);
    assert.equal((await readActiveLineState(page))?.value, '');

    // Move up to line 0 right after "**negrito** "
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('End');
    await page.keyboard.press('Control+v');
    await page.waitForTimeout(100);

    const state = await readActiveLineState(page);
    assert.equal(state?.value, '**negrito** alvo');
    assert.equal(state?.start, '**negrito** alvo'.length);
  });

  await t.test('multi-line CRLF paste in the middle of a line preserves suffix caret and undoes atomically', async () => {
    await newPage(page);
    await page.keyboard.type('Teste multi-linha');
    await page.keyboard.press('Enter');
    await page.keyboard.type('Hello world');
    // Place caret between "Hello" and " world" (6 chars left from end)
    for (let i = 0; i < 6; i++) await page.keyboard.press('ArrowLeft');
    await pastePlain(page, 'AAA\r\nBBB');
    await page.waitForTimeout(150);

    const lines = await readLines(page);
    assert.deepEqual(lines.slice(0, 2), ['HelloAAA', 'BBB world']);
    const caret = await readActiveLineState(page);
    assert.equal(caret?.value, 'BBB world');
    assert.equal(caret?.start, 3, 'caret should sit right after BBB and before " world"');

    // Undo restores the original single line
    await page.keyboard.press('Control+z');
    await page.waitForTimeout(150);
    assert.deepEqual((await readLines(page)).slice(0, 1), ['Hello world']);
  });

  await t.test('Ctrl+A -> Ctrl+C -> Ctrl+V replaces selected blocks instead of duplicating them', async () => {
    await newPage(page);
    await page.keyboard.type('Teste bloco');
    await page.keyboard.press('Enter');
    await page.keyboard.type('linha um');
    await page.keyboard.press('Enter');
    await page.keyboard.type('linha dois');
    await page.keyboard.press('Control+a');
    await page.locator('.group-action-bar').waitFor();
    await page.keyboard.press('Control+c');
    await page.waitForTimeout(100);
    await page.keyboard.press('Control+v');
    await page.waitForTimeout(150);

    const lines = await readLines(page);
    assert.deepEqual(lines, ['linha um', 'linha dois']);
  });

  assert.deepEqual(errors, []);
});
