// The sizes of the app, measured on the real screens: text from one ruler and big enough to read, the same
// frame around every page, and controls that a finger finds. tests/styles.test.ts watches the styles; this
// watches what they give on the screen.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openApp, skip } from './app.mjs';

const PHONE = { viewport: { width: 393, height: 851 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 };
const PC = { viewport: { width: 1920, height: 1040 } };

const page = (id, title, pageType, content = '') => ({ id, title, content, pageType, folderId: null, parentId: null, pinned: false, archived: false, createdAt: 1, updatedAt: 1 });
const PAGES = [
  page('s-note', 'Nota', 'note', 'Uma linha.\n\n'.repeat(60)),
  page('s-database', 'Tabela', 'database'), page('s-flashcards', 'Cartas', 'flashcards'), page('s-agenda', 'Agenda', 'agenda'),
  page('s-kanban', 'Quadro', 'kanban'), page('s-matrix', 'Matriz', 'matrix'), page('s-checklist', 'Lista', 'checklist'),
  page('s-routine', 'Rotina', 'routine'),
];
const SCREENS = [...PAGES.map(({ id }) => `note:${id}`), 'screen:myday', 'screen:finances', 'screen:events', 'screen:gallery', 'screen:files'];

/** The app with a page of each type, and a way to open any screen from the menu. */
async function start(t, options, before = async () => {}) {
  const { browser, url } = await openApp(t);
  const context = await browser.newContext({ locale: 'pt-BR', ...options });
  await before(context);
  const app = await context.newPage();
  app.on('dialog', (d) => d.dismiss().catch(() => {}));
  app.setDefaultTimeout(10_000);
  await app.goto(url, { waitUntil: 'load' });
  await app.locator('.title-input').first().waitFor();
  await app.locator('input[type="file"][accept^=".json,.zip,.pore"]').first().setInputFiles({
    name: 'sizes.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ version: 1, structure: { folders: [], categories: [] }, notes: PAGES })),
  });
  await app.locator('[role="dialog"] button', { hasText: /Restaurar|Importar/ }).last().click();
  await app.getByRole('dialog').waitFor({ state: 'detached' });
  await app.locator('[data-opens="note:s-routine"]').first().waitFor({ state: 'attached' });
  const open = async (id) => {
    await app.evaluate((id) => [...document.querySelectorAll(`[data-opens="${id}"]`)].find((x) => !x.closest('.stage-ghost')).click(), id);
    await app.waitForFunction(() => !document.querySelector('.stage-ghost'));
    await app.waitForTimeout(400);
  };
  return { app, open };
}

test('Sizes: text is readable on every screen, and takes few sizes', { skip, timeout: 180000 }, async (t) => {
  for (const [name, options, least] of [['PC', PC, 11], ['phone', PHONE, 12]]) {
    await t.test(name, async (t) => {
      const { app, open } = await start(t, options);
      const all = new Set();
      const small = [];
      for (const id of SCREENS) {
        await open(id);
        const found = await app.evaluate(() => [...document.querySelectorAll('body *')].flatMap((e) => {
          if (e.closest('svg, .stage-ghost, [inert]') || !e.checkVisibility() || ![...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) return [];
          return [{ px: parseFloat(getComputedStyle(e).fontSize), what: `${e.className} "${e.textContent.trim().slice(0, 20)}"` }];
        }));
        for (const { px, what } of found) {
          all.add(px);
          if (px < least) small.push(`${id} ${px}px ${what}`);
        }
      }
      assert.deepEqual(small, []);
      // The ruler has ten; the letters of a note follow the size that the person picks for it.
      assert.ok(all.size <= 14, `${all.size} sizes: ${[...all].sort((a, b) => a - b)}`);
    });
  }
});

test('Sizes: the title stays in place from one screen to the next', { skip, timeout: 120000 }, async (t) => {
  const { app, open } = await start(t, PC);
  const frame = {};
  for (const id of SCREENS) {
    await open(id);
    frame[id] = await app.evaluate(() => {
      const title = [...document.querySelectorAll('.workspace :is(.title-input, .spec-title-input, .day-title, .fin-hub-heading, .library-head-text h1, .ev-hub-page-title)')].find((e) => e.checkVisibility());
      const box = document.querySelector('.workspace :is(.spec-page-scroll, .editor-stage)').getBoundingClientRect();
      const r = title.getBoundingClientRect();
      return { left: Math.round(r.left - box.left), size: getComputedStyle(title).fontSize, top: Math.round(r.top + r.height / 2 - box.top), wide: Math.round(box.width) };
    });
  }
  const { 'note:s-note': note, ...others } = frame;
  // A note is a document: its name is a step bigger. Everything else is a screen of the app.
  assert.equal(note.size, '32px');
  assert.deepEqual([...new Set(Object.values(others).map((f) => f.size))], ['28px']);
  const tops = Object.values(others).map((f) => f.top);
  assert.ok(Math.max(...tops) - Math.min(...tops) <= 6, JSON.stringify(frame));
  // Text, screen and board: three widths, so three places for the left edge (and the boards that take it all).
  const same = (...ids) => assert.equal(new Set(ids.map((id) => frame[id].left)).size, 1, JSON.stringify(frame));
  same('note:s-note', 'note:s-checklist', 'note:s-routine');
  same('note:s-agenda', 'note:s-matrix', 'note:s-flashcards');
  same('screen:myday', 'screen:finances', 'screen:events');
  same('screen:gallery', 'screen:files');
  same('note:s-database', 'note:s-kanban');
});

test('Sizes: a finger finds every control of a page', { skip, timeout: 120000 }, async (t) => {
  const { app, open } = await start(t, PHONE);
  const tight = [];
  for (const id of SCREENS) {
    await open(id);
    tight.push(...(await app.evaluate(() => [...document.querySelectorAll('.workspace :is(button, select, [role=button], [role=switch])')].flatMap((e) => {
      const r = e.getBoundingClientRect();
      const x = r.left + r.width / 2;
      const y = r.top + r.height / 2;
      // The list of the system lies unseen over the label that stands for it.
      if (e.matches('.db-native-overlay-select') || !e.checkVisibility({ opacityProperty: false }) || e.disabled || e.closest('.stage-ghost') || x < 16 || x > innerWidth - 16 || y < 80 || y > innerHeight - 100) return [];
      // What a finger hits 15 px above and below the middle is the control, or what it is inside of.
      const hits = (dy) => { const at = document.elementFromPoint(x, y + dy); return at && (e.contains(at) || at.contains(e) && at.matches('button, label, [role=button], [role=row]')); };
      const shown = getComputedStyle(e).opacity !== '0' && e.checkVisibility({ opacityProperty: true });
      if (!shown) return [`${e.className} "${e.getAttribute('aria-label') ?? e.textContent}" takes the finger but is not seen`];
      return hits(-15) && hits(15) ? [] : [`${e.className} "${(e.getAttribute('aria-label') ?? e.textContent).slice(0, 24)}" ${Math.round(r.width)}x${Math.round(r.height)}`];
    }))).map((line) => `${id} ${line}`));
  }
  assert.deepEqual([...new Set(tight)], []);
});

test('Sizes: on a phone the bar takes the name of the page once the big one is gone', { skip, timeout: 60000 }, async (t) => {
  const { app, open } = await start(t, PHONE);
  await open('note:s-note');
  const inBar = app.locator('.mobile-topbar-title-text');
  await inBar.waitFor({ state: 'hidden' });
  await app.locator('.editor-stage').first().evaluate((e) => { e.scrollTop = 400; });
  await inBar.waitFor({ state: 'visible' });
  assert.equal(await inBar.textContent(), 'Nota');
  await app.locator('.editor-stage').first().evaluate((e) => { e.scrollTop = 0; });
  await inBar.waitFor({ state: 'hidden' });
  // A screen with no big name of its own keeps it in the bar.
  await open('screen:gallery');
  await inBar.waitFor({ state: 'visible' });
});

test('Sizes: on Android the strips around the page have the colour of both bars, on every screen', { skip, timeout: 90000 }, async (t) => {
  // Android paints the strip of the clock and the one under the page in the one colour the app tells it.
  let told = null;
  const { app, open } = await start(t, PHONE, async (context) => {
    await context.exposeFunction('paintFrame', ({ color }) => { told = color; });
    await context.addInitScript(() => {
      window.androidBridge = { postMessage() {} };
      window.Capacitor = {
        PluginHeaders: [{ name: 'PoreNative', methods: [{ name: 'setFrame', rtype: 'promise' }, { name: 'addListener' }, { name: 'removeListener' }] }],
        nativePromise: async (plugin, method, options) => (method === 'setFrame' ? window.paintFrame(options) : {}),
        nativeCallback: () => '1',
      };
    });
  });
  const wrong = [];
  const look = async (where) => {
    await app.waitForTimeout(500);
    const png = (await app.screenshot()).toString('base64');
    const seen = await app.evaluate(async (png) => {
      const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${png}`)).blob());
      const canvas = new OffscreenCanvas(image.width, image.height).getContext('2d');
      canvas.drawImage(image, 0, 0);
      return [2, image.height - 3].map((y) => [...canvas.getImageData(4, y, 1, 1).data].slice(0, 3));
    }, png);
    const strip = [1, 3, 5].map((i) => parseInt(told.slice(i, i + 2), 16));
    for (const [i, bar] of ['top', 'bottom'].entries()) {
      if (seen[i].some((n, c) => Math.abs(n - strip[c]) > 1)) wrong.push(`${where}: the strip is ${strip}, and the ${bar} bar ${seen[i]}`);
    }
  };
  const tour = async (theme) => {
    await open('note:s-note');
    await look(`${theme}, a note`);
    await app.locator('.editor-stage').first().evaluate((e) => { e.scrollTop = 400; });
    await look(`${theme}, further down the note`);
    for (const id of ['screen:myday', 'note:s-kanban', 'screen:gallery']) {
      await open(id);
      await look(`${theme}, ${id}`);
    }
  };
  await tour('light');
  await app.getByRole('button', { name: 'Pesquisar páginas e comandos' }).click();
  await app.locator('.palette-dialog input').fill('modo escuro');
  await app.locator('.palette-dialog').getByText('Ativar modo escuro').first().click();
  await app.locator('.palette-dialog').waitFor({ state: 'detached' });
  await look('just turned dark');
  await tour('dark');
  assert.deepEqual(wrong, []);
});
