// The background tones: in each of them, light and dark, what the app explains can be read, and it still
// looks fainter than the text, as the text does beside a title.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PAGE_THEME_OPTIONS, SURFACE_THEME_OPTIONS } from '../../src/data/appearanceCatalog.ts';
import { openApp, skip } from './app.mjs';

const PAGE_THEMES = PAGE_THEME_OPTIONS.map((theme) => theme.id).filter((id) => id !== 'system');
/** Every tone, light and dark, as the attributes that <html> has with it. */
const everyTone = (contrast) => ['light', 'dark'].flatMap((theme) => SURFACE_THEME_OPTIONS.map((tone) => (
  ['html', { 'data-theme': theme, 'data-surface': tone.id, 'data-contrast': contrast }]
)));

/**
 * How far a title, the text and an explanation stand out from what is behind them, as WCAG counts it.
 * In every one of `looks` (the attributes that an element gets) and of `places` (an element, and a
 * background that something in it has).
 */
function contrasts({ looks, places }) {
  const pixel = new OffscreenCanvas(1, 1).getContext('2d', { willReadFrequently: true });
  /** How light it is where these colours are painted one over the other. */
  const light = (colors) => {
    for (const color of colors) {
      pixel.fillStyle = color;
      pixel.fillRect(0, 0, 1, 1);
    }
    const [r, g, b] = [...pixel.getImageData(0, 0, 1, 1).data]
      .map((n) => (n <= 10 ? n / 3294.6 : ((n / 255 + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05;
  };
  return looks.flatMap(([selector, attributes]) => {
    for (const [name, value] of Object.entries(attributes)) document.querySelector(selector).setAttribute(name, value);
    return places.map(([place, background = 'transparent']) => {
      const probe = document.querySelector(place).appendChild(document.createElement('i'));
      probe.style.backgroundColor = background;
      const behind = [];
      for (let el = probe; el; el = el.parentElement) behind.unshift(getComputedStyle(el).backgroundColor);
      behind.unshift('white');
      const [title, text, explanation] = ['primary', 'secondary', 'muted'].map((ink) => {
        probe.style.color = `var(--ink-${ink})`;
        const [a, b] = [light(behind), light([...behind, getComputedStyle(probe).color])];
        return Math.max(a, b) / Math.min(a, b);
      });
      probe.remove();
      const where = `${Object.values(attributes).join(' ')}, ${place}${background === 'transparent' ? '' : ` with ${background}`}`;
      return { where, title, text, explanation };
    });
  });
}

/** What of it is too faint, or too much like what it should look fainter than. */
const faults = (found) => found.flatMap(({ where, title, text, explanation }) => [
  explanation < 4.5 && `${where}: an explanation has ${explanation.toFixed(2)}`,
  text < explanation * 1.5 && `${where}: the text has ${text.toFixed(2)}, and an explanation ${explanation.toFixed(2)}`,
  title < text * 1.4 && `${where}: a title has ${title.toFixed(2)}, and the text ${text.toFixed(2)}`,
].filter(Boolean));

test('the background tones', { skip, timeout: 60000 }, async (t) => {
  const { browser, url } = await openApp(t);
  const page = await browser.newPage({ viewport: { width: 1280, height: 860 } });
  page.setDefaultTimeout(10_000);
  await page.goto(url, { waitUntil: 'load' });
  await page.locator('.title-input').first().waitFor();
  await page.addStyleTag({ content: '* { transition: none !important }' });
  await page.keyboard.press('Control+,');
  await page.locator('.page-settings-card').first().waitFor();
  const places = [['.workspace'], ['.sidebar'], ['.page-settings-card']];

  await t.test('let an explanation be read, and told from the text', async () => {
    assert.deepEqual(faults(await page.evaluate(contrasts, { looks: everyTone('normal'), places })), []);
  });

  await t.test('do so in a page with a theme of its own', async () => {
    const looks = PAGE_THEMES.map((theme) => ['.workspace', { 'data-page-theme': theme }]);
    const inThePage = [['.workspace'], ['.workspace', 'var(--bg-sidebar)']];
    const found = await page.evaluate(contrasts, { looks, places: inThePage });
    await page.evaluate(() => document.querySelector('.workspace').removeAttribute('data-page-theme'));
    assert.deepEqual(faults(found), []);
  });

  await t.test('have stronger greys with the high contrast on', async () => {
    const [normal, high] = [
      await page.evaluate(contrasts, { looks: everyTone('normal'), places }),
      await page.evaluate(contrasts, { looks: everyTone('high'), places }),
    ];
    assert.deepEqual(high.flatMap((found, i) => ['text', 'explanation']
      .filter((ink) => found[ink] < normal[i][ink] * 1.15)
      .map((ink) => `${found.where}: ${ink} goes from ${normal[i][ink].toFixed(2)} to ${found[ink].toFixed(2)}`)), []);
  });

  await t.test('are the same in a page that is shared', async () => {
    const inTheApp = await page.evaluate((looks) => looks.map(([, look]) => {
      for (const [name, value] of Object.entries(look)) document.documentElement.setAttribute(name, value);
      const style = getComputedStyle(document.documentElement);
      const [bg, sidebar, ink, muted] = ['--bg-canvas', '--bg-sidebar', '--ink-primary', '--ink-secondary']
        .map((name) => style.getPropertyValue(name));
      return { theme: look['data-theme'], id: look['data-surface'], bg, sidebar, ink, muted };
    }), everyTone('normal'));
    assert.deepEqual(inTheApp, ['light', 'dark'].flatMap((theme) => SURFACE_THEME_OPTIONS.map(
      ({ id, [theme]: { bg, sidebar, ink, muted } }) => ({ theme, id, bg, sidebar, ink, muted }),
    )));
  });
});
