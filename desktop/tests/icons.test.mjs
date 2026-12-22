// Icons were drawn in seventeen sizes with lines from 0.5 to 2 px, and an emoji was a quarter
// larger than the icon it replaced. This holds every drawing to one frame, and every kind of page
// icon to one box, with the emoji of the app's own font whatever the system has.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer as createVite } from 'vite';
import { createRequire } from 'node:module';
import { launch, openApp, skip } from './app.mjs';

test('Every icon fills the same frame, in its middle', { skip, timeout: 180000 }, async (t) => {
  const browser = await launch();
  t.after(() => browser.close());
  const load = createRequire(import.meta.url);
  const { createElement } = load('react');
  const { renderToStaticMarkup } = load('react-dom/server');
  const vite = await createVite({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'error' });
  const icons = await vite.ssrLoadModule('/src/components/Icons.tsx');
  const { NoteIcon } = await vite.ssrLoadModule('/src/components/NoteIcon.tsx');
  const { PORE_ICONS } = await vite.ssrLoadModule('/src/data/poreIconCatalog.ts');
  await vite.close();
  const drawings = [
    ...Object.entries(icons).map(([name, Icon]) => [name, createElement(Icon, { size: 20 })]),
    ...PORE_ICONS.map(({ id }) => [id, createElement(NoteIcon, { value: `:icon:${id}:`, size: 20 })]),
  ].map(([name, element]) => [name, renderToStaticMarkup(element)]);
  assert.ok(drawings.length > 200);

  const page = await browser.newPage();
  await page.setContent(drawings.map(([, markup]) => `<div>${markup}</div>`).join(''));
  const boxes = await page.evaluate(() => [...document.querySelectorAll('svg')].map((svg) => {
    const ink = svg.getBBox();
    const frame = svg.viewBox.baseVal;
    const line = parseFloat(svg.getAttribute('stroke-width'));
    return {
      side: (Math.max(ink.width, ink.height) + line) / frame.width,
      x: (ink.x + ink.width / 2 - frame.x) / frame.width - 0.5,
      y: (ink.y + ink.height / 2 - frame.y) / frame.height - 0.5,
    };
  }));
  drawings.forEach(([name], i) => {
    const { side, x, y } = boxes[i];
    assert.ok(side <= 0.93, `${name} fills ${Math.round(side * 100)}% of its frame`);
    assert.ok(Math.abs(x) <= 0.045 && Math.abs(y) <= 0.045,
      `${name} is ${Math.round(x * 100)}%, ${Math.round(y * 100)}% off the middle`);
  });
});

test('A page icon has one size, whatever it is made of', { skip, timeout: 180000 }, async (t) => {
  const { browser, url } = await openApp(t);

  for (const [form, viewport, size] of [['desktop', { width: 1280, height: 900 }, 14], ['phone', { width: 412, height: 900 }, 17]]) {
    const page = await browser.newPage({ viewport });
    await page.goto(url, { waitUntil: 'networkidle' });
    await page.locator('.sidebar-list .note-item-title').first().waitFor({ state: 'attached' });

    // The slot of the tree with each kind of icon in it, as NoteIcon writes them.
    const seen = await page.evaluate(async () => {
      const slot = document.querySelector('.sidebar-list .note-item--tree :is(.note-item-emoji, .note-item-type-icon)');
      const box = (inner, kind = '') => {
        const cell = slot.cloneNode(false);
        cell.innerHTML = `<span class="pore-note-icon-wrap${kind}" style="--note-icon: var(--icon-14)">${inner}</span>`;
        slot.after(cell);
        return cell;
      };
      const kinds = {
        drawn: box('<svg viewBox="0 0 24 24"></svg>'),
        animated: box('<span class="animated-emoji-wrap"><picture class="animated-emoji"><img></picture></span>'),
        emoji: box('🔥', ' pore-note-icon-emoji'),
        flag: box('🇧🇷', ' pore-note-icon-emoji'),
      };
      await document.fonts.load("16px 'Noto Color Emoji'", '🔥🇧🇷');
      const found = Object.entries(kinds).map(([kind, cell]) => {
        const inner = cell.firstElementChild;
        const { width, height } = (inner.firstElementChild ?? inner).getBoundingClientRect();
        return { kind, width: Math.round(width * 10) / 10, height: Math.round(height * 10) / 10 };
      });
      return {
        found,
        letter: parseFloat(getComputedStyle(kinds.emoji.firstElementChild).fontSize),
        fonts: [...document.fonts].filter((f) => f.status === 'loaded' && /Emoji/.test(f.family)).length,
        icons: [...document.querySelectorAll('svg.pore-icon')].map((svg) => svg.getAttribute('width')),
      };
    });
    for (const { kind, width, height } of seen.found) {
      assert.ok(Math.abs(width - size) < 0.2 && Math.abs(height - size) < 0.2, `${form}: ${kind} is ${width}x${height}, not ${size}`);
    }
    assert.ok(Math.abs(seen.letter * 1.11 - size * 0.94) < 0.4, `${form}: the emoji is set at ${seen.letter}px`);
    assert.ok(seen.fonts >= 2, `${form}: the emoji come from the system, not from the app`);
    assert.deepEqual(seen.icons.filter((w) => !['12', '14', '16', '20', '28', '36'].includes(w)), []);
    await page.close();
  }
});
