// Phone layout check: opens the real app in Chrome at a phone's size and walks
// every screen a person reaches from the bottom bar, the drawer and settings. It fails when
// anything sticks out past the right edge of the screen (the bug that hid half of Meu Dia's
// cards), when a control is under the phone's own bars, when a finger that rests on a control
// would select its label, or when the page throws.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openApp, skip } from './app.mjs';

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

/** Controls whose label is text to select: on a phone, a long press brings Android's menu to copy it. */
function findLabelsToSelect() {
  const controls = ['button', 'label', ...['button', 'option', 'tab', 'radio', 'switch', 'checkbox', 'treeitem'].map((role) => `[role=${role}]`), '[role^=menuitem]'];
  const found = [...document.querySelectorAll(controls.join())].filter(
    (el) => el.offsetWidth && el.textContent.trim() && getComputedStyle(el).userSelect !== 'none',
  );
  return [...new Set(found.map((el) => `${el.tagName.toLowerCase()}.${el.className} has a label to select`))].slice(0, 8);
}

/** What a new Android leaves to the page: the clock's strip and the one of the gesture that goes home. */
const BARS = { top: 44, bottom: 24 };

/** Controls and titles under the clock or the gesture bar. What scrolls may pass there on its way. */
function findUnderBars({ top, bottom }) {
  const scrolls = (el, moved) => {
    for (let a = el.parentElement; a; a = a.parentElement) {
      if (/auto|scroll/.test(getComputedStyle(a).overflowY) && (moved ? a.scrollTop > 0 : a.scrollHeight > a.clientHeight)) return true;
    }
    return false;
  };
  const found = [];
  for (const el of document.querySelectorAll('button, a[href], input, textarea, select, h1, h2, [role=button], [role=tab]')) {
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) continue;
    const seen = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    if (!seen || !(el.contains(seen) || seen.contains(el))) continue;
    const name = `${el.tagName.toLowerCase()}.${el.className}`;
    if (r.top < top - 1 && !scrolls(el, true)) found.push(`${name} is ${Math.round(top - r.top)}px under the clock`);
    if (r.bottom > innerHeight - bottom + 1 && !scrolls(el, false)) {
      found.push(`${name} is ${Math.round(r.bottom - innerHeight + bottom)}px under the gesture bar`);
    }
  }
  return [...new Set(found)].slice(0, 8);
}

test('Phone layout: no screen runs off the right edge', { skip, timeout: 240000 }, async (t) => {
  const { browser, url } = await openApp(t);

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
    for (const find of [findOverflow, findLabelsToSelect, findUnderBars]) {
      for (const line of await page.evaluate(find, BARS)) problems.push(`${screen}: ${line}`);
    }
  };
  const bottomNav = (label) => page.locator('.mobile-bottom-nav button', { hasText: label }).click();
  const openDrawer = async () => {
    const closed = await page.evaluate(() => {
      const r = document.querySelector('.sidebar')?.getBoundingClientRect();
      return !r || r.right < 50 || r.left < -10;
    });
    if (closed) {
      await bottomNav('Menu');
      await settle();
    }
  };
  const closeOverlay = async () => {
    await page.keyboard.press('Escape');
    await settle();
  };

  const touch = await context.newCDPSession(page);
  await touch.send('Emulation.setSafeAreaInsetsOverride', { insets: BARS });
  await page.goto(url, { waitUntil: 'networkidle' });
  await page.locator('.mobile-bottom-nav').waitFor();
  for (const density of ['compact', 'spacious', 'comfortable']) {
    await page.evaluate((value) => { document.documentElement.dataset.density = value; }, density);
    await check(`Página inicial, ${density}`);
  }
  // There is no margin of handles on a phone for it to keep clear of.
  const [text, add] = await page.evaluate(() => ['.block-content', '.block-append-area svg']
    .map((s) => document.querySelector(s).getBoundingClientRect().left));
  assert.ok(Math.abs(add - text) <= 4, `the row that adds a line is ${Math.round(add - text)}px off the text`);

  await openDrawer();
  await check('Gaveta de páginas');

  // A flick closes it, even when a busy phone tells of the whole flick in one late move.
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
  for (const entry of ['Meu Dia', 'Livros', 'Calendário', 'Finanças', 'Eventos', 'Galeria', 'Arquivos']) {
    await openDrawer();
    await page.locator('.sidebar').getByText(entry, { exact: true }).first().click();
    await check(entry);
  }

  await bottomNav('Criar');
  await check('Criar página');
  await closeOverlay();
  await bottomNav('Pesquisar');
  await check('Pesquisar');
  await closeOverlay();

  await openDrawer();
  await page.locator('.sidebar .sidebar-cloud').click();
  await check('Sincronização');
  await closeOverlay();

  await openDrawer();
  await page.locator('.sidebar').getByText('Meu Dia', { exact: true }).first().click();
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
  assert.deepEqual(problems, [], 'something is out of place on a 412px-wide phone screen');
});

test('Phone layout: the study timer opens as a sheet inside the screen', { skip, timeout: 120000 }, async (t) => {
  const { browser, url } = await openApp(t);
  const context = await browser.newContext({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true });
  // With a session under way its button is in the header of every page.
  await context.addInitScript(() => localStorage.setItem('pore.study.timer.v1', JSON.stringify({
    mode: 'stopwatch', durationSec: 1500, isBreak: false, running: false, accumulatedSec: { pomodoro: 0, stopwatch: 90 }, subject: 'Redes',
  })));
  const page = await context.newPage();
  await page.goto(url, { waitUntil: 'networkidle' });
  await page.locator('.topbar--mobile').getByRole('button', { name: 'Timer de Estudo' }).click();
  const panel = page.getByRole('dialog', { name: 'Timer e métricas de estudo' });
  await panel.waitFor();
  await page.waitForTimeout(700);
  const box = await panel.boundingBox();
  assert.ok(box.y >= 0 && Math.round(box.y + box.height) === 915, `the panel is at ${JSON.stringify(box)}`);
  // It is in front of the bottom bar, and touching it does not close it.
  await panel.getByRole('button', { name: 'Retomar' }).click();
  assert.equal(await panel.isVisible(), true);
  await page.keyboard.press('Escape');
  await panel.waitFor({ state: 'detached' });
});
