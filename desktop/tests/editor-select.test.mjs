// Dragging in the editor's empty margin selects whole lines (blocks). It must not also start
// the browser's own text selection, which used to paint the title, the "Adicionar linha"
// button and the floating toolbar ("5 selecionados", "Grifar", "Copiar"…) as selected text.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openApp, skip } from './app.mjs';
import { newPage } from './new-page.mjs';

test('Dragging across lines selects the lines, not the text around them', { skip, timeout: 180000 }, async (t) => {
  const { browser, url } = await openApp(t);

  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  await page.goto(url, { waitUntil: 'networkidle' });
  await newPage(page);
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
  // The row, not getByText: a line being edited holds its text in an editor where
  // getByText cannot see it, so clicking by text depended on which line was open.
  await page.locator('.block-row').nth(1).locator('.block-content').click();
  await page.locator('[data-rich-line]').first().waitFor();
  await page.keyboard.press('Home');
  await page.keyboard.press('Shift+End');
  const picked = await page.evaluate(() => {
    const el = document.activeElement;
    return el && 'selectionStart' in el ? el.value.slice(el.selectionStart, el.selectionEnd) : '';
  });
  assert.equal(picked, 'Teclado silencioso');
});

// A line closes a moment after it loses the focus: first the app asks for that, then the screen shows it.
// A click between the two used to land on a line about to go away, and what was typed next went nowhere.
test('A click on a line that is closing keeps it open', { skip, timeout: 60000 }, async (t) => {
  const { browser, url } = await openApp(t);
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  page.setDefaultTimeout(10_000);
  // React draws when a message to itself arrives. Holding those makes the screen as late as on a busy PC.
  await page.addInitScript(() => {
    const send = MessagePort.prototype.postMessage;
    let held = null;
    MessagePort.prototype.postMessage = function postMessage(...message) {
      if (held) held.push(() => send.apply(this, message));
      else send.apply(this, message);
    };
    window.holdTheScreen = () => { held = []; };
    window.letItDraw = () => { const late = held; held = null; for (const go of late) go(); };
  });
  await page.goto(url, { waitUntil: 'load' });
  await newPage(page);
  await page.keyboard.type('lista');
  await page.keyboard.press('Enter');
  await page.keyboard.type('capa poco');
  const line = page.locator('.editor-stage').getByText('capa poco', { exact: true });
  const { x, y, height } = await line.boundingBox();

  await page.evaluate(() => window.holdTheScreen());
  await page.locator('.title-input').first().click();
  await page.waitForTimeout(400); // It asks to close after 120 ms.
  await page.mouse.click(x + 30, y + height / 2);
  await page.evaluate(() => window.letItDraw());
  await page.evaluate(() => new Promise((drawn) => requestAnimationFrame(() => setTimeout(drawn))));

  await page.keyboard.press('End');
  await page.keyboard.type(' f7 pro');
  await page.locator('.editor-stage').getByText('capa poco f7 pro', { exact: true }).waitFor();
});

test('"Adicionar linha" goes on in the empty line that is open', { skip, timeout: 60000 }, async (t) => {
  const { browser, url } = await openApp(t);
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  page.setDefaultTimeout(10_000);
  await page.goto(url, { waitUntil: 'load' });
  await newPage(page);
  await page.keyboard.type('lista');
  await page.keyboard.press('Enter');
  // The button takes the focus, and is let go before the line closes: a tap always is, and most clicks are.
  await page.locator('.block-append-area:not(.stage-ghost *)').click();
  await page.waitForTimeout(400);
  await page.keyboard.type('capa poco');
  await page.locator('.editor-stage').getByText('capa poco', { exact: true }).waitFor({ timeout: 3000 });
});
