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

test('Mobile text selection does not open desktop context menu or overlap the selected text', { skip, timeout: 90000 }, async (t) => {
  const { browser, url } = await openApp(t);

  const mobileCtx = await browser.newContext({
    viewport: { width: 412, height: 915 },
    deviceScaleFactor: 1,
    isMobile: true,
    hasTouch: true,
    userAgent:
      'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36',
  });
  const mobilePage = await mobileCtx.newPage();
  mobilePage.setDefaultTimeout(10_000);
  await mobilePage.goto(url, { waitUntil: 'networkidle' });
  await mobilePage.locator('.mobile-bottom-nav').waitFor();

  await newPage(mobilePage);
  await mobilePage.locator('.title-input').first().fill('Minha nota');
  await mobilePage.locator('.title-input').first().press('Enter');
  await mobilePage.keyboard.type('nn teste');

  const richLine = mobilePage.locator('[data-rich-line]').first();
  await richLine.waitFor();
  await richLine.evaluate((el) => {
    el.focus();
    el.setSelectionRange(0, 2);
    el.dispatchEvent(new Event('select', { bubbles: true }));
  });

  const toolbar = mobilePage.locator('.selection-toolbar');
  await toolbar.waitFor();

  // Dispatch both PointerEvent(pointerType: 'touch') and touchstart + MouseEvent fallback
  // on both the editable line and the title input.
  await mobilePage.evaluate(() => {
    const targets = [
      document.querySelector('[data-rich-line]'),
      document.querySelector('.title-input'),
    ].filter(Boolean);
    for (const el of targets) {
      el.dispatchEvent(
        new PointerEvent('contextmenu', { bubbles: true, cancelable: true, pointerType: 'touch' }),
      );
      if (typeof Touch === 'function' && typeof TouchEvent === 'function') {
        const touch = new Touch({ identifier: 1, target: el, clientX: 60, clientY: 160 });
        el.dispatchEvent(
          new TouchEvent('touchstart', { bubbles: true, cancelable: true, touches: [touch], targetTouches: [touch] }),
        );
        el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 60, clientY: 160 }));
        el.dispatchEvent(new TouchEvent('touchend', { bubbles: true, cancelable: true, touches: [], changedTouches: [touch] }));
      } else {
        el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 60, clientY: 160 }));
      }
    }
  });

  assert.equal(await mobilePage.locator('.ctx-menu').count(), 0, 'touch long-press must not open desktop .ctx-menu');

  const layout = await mobilePage.evaluate(() => {
    const bar = document.querySelector('.selection-toolbar');
    const line = document.querySelector('[data-rich-line]');
    const title = document.querySelector('.title-input');
    const nav = document.querySelector('.mobile-bottom-nav');
    const r = (el) => (el ? el.getBoundingClientRect() : null);
    const barR = r(bar);
    const lineR = r(line);
    const titleR = r(title);
    const navR = r(nav);
    const overlaps = (a, b) =>
      Boolean(a && b && a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top);
    return {
      position: bar ? getComputedStyle(bar).position : null,
      bar: barR ? { left: barR.left, right: barR.right, top: barR.top, bottom: barR.bottom } : null,
      navTop: navR ? navR.top : 915,
      overlapsLine: overlaps(barR, lineR),
      overlapsTitle: overlaps(barR, titleR),
    };
  });

  assert.equal(layout.position, 'fixed', 'selection toolbar must be docked fixed on mobile');
  assert.ok(layout.bar, 'selection toolbar bounds must exist');
  assert.ok(layout.bar.left >= 0 && layout.bar.right <= 412, `toolbar clipped horizontally: ${JSON.stringify(layout.bar)}`);
  assert.ok(layout.bar.bottom <= layout.navTop + 1, `toolbar overlaps bottom nav: ${layout.bar.bottom} > ${layout.navTop}`);
  assert.equal(layout.overlapsLine, false, 'selection toolbar must not overlap selected line');
  assert.equal(layout.overlapsTitle, false, 'selection toolbar must not overlap note title');

  await mobilePage.locator('.selection-toolbar-ai').click();
  const aiPopover = mobilePage.locator('.selection-popover--ai');
  await aiPopover.waitFor();
  const popBounds = await aiPopover.evaluate((el) => {
    const pop = el.getBoundingClientRect();
    const bar = document.querySelector('.selection-toolbar').getBoundingClientRect();
    return {
      popLeft: pop.left,
      popRight: pop.right,
      popBottom: pop.bottom,
      barTop: bar.top,
    };
  });
  assert.ok(
    popBounds.popBottom <= popBounds.barTop + 1,
    `AI popover must open above toolbar on mobile: ${JSON.stringify(popBounds)}`,
  );
  assert.ok(
    popBounds.popLeft >= 0 && popBounds.popRight <= 412,
    `AI popover must stay within mobile viewport: ${JSON.stringify(popBounds)}`,
  );
  await mobileCtx.close();

  // Desktop mouse right-click must continue opening the custom .ctx-menu.
  const desktopCtx = await browser.newContext({
    viewport: { width: 1280, height: 900 },
    hasTouch: false,
  });
  const desktopPage = await desktopCtx.newPage();
  desktopPage.setDefaultTimeout(10_000);
  await desktopPage.goto(url, { waitUntil: 'networkidle' });
  await newPage(desktopPage);
  await desktopPage.keyboard.type('Nota desktop');
  await desktopPage.keyboard.press('Enter');
  await desktopPage.keyboard.type('Linha para testar menu');
  await desktopPage.locator('.block-row:not(.stage-ghost *)').first().click({ button: 'right' });
  const ctxMenu = desktopPage.locator('.ctx-menu');
  await ctxMenu.waitFor();
  await ctxMenu.getByRole('menuitem', { name: /Recortar/i }).waitFor();
  await ctxMenu.getByRole('menuitem', { name: /Copiar/i }).first().waitFor();
  await ctxMenu.getByRole('menuitem', { name: /Transformar em/i }).waitFor();
  await desktopCtx.close();
});

