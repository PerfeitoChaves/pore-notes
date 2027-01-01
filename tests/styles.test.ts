// Mistakes in the styles that no tool complains about: something is just not drawn as it was meant to.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { PAGE_THEME_OPTIONS } from '../src/data/appearanceCatalog.ts';
import { APP_SHEETS, SCREEN_SHEETS, styles } from './appSheets.ts';

const src = fileURLToPath(new URL('../src/', import.meta.url));
const read = (kind: RegExp) => readdirSync(src, { recursive: true, encoding: 'utf8' })
  .filter((name) => kind.test(name)).map((name) => readFileSync(src + name, 'utf8')).join('\n');

/** Vite's own, which reads the styles of the app. */
const postcss = createRequire(import.meta.resolve('vite'))('postcss');

// A colour nobody defines paints nothing: the box loses its background or border.
it('the styles only use colours and sizes that exist', () => {
  const css = read(/\.css$/);
  const defined = new Set([...css.matchAll(/(--[\w-]+)\s*:/g), ...read(/\.tsx?$/).matchAll(/['"`](--[\w-]+)['"`]/g)].map((m) => m[1]));
  // One that comes with something to fall back on may be missing.
  const used = new Set([...css.matchAll(/var\(\s*(--[\w-]+)\s*\)/g)].map((m) => m[1]));
  assert.ok(used.size > 50);
  assert.deepEqual([...used].filter((name) => !defined.has(name)), []);
});

// One that is left out of the list would be a file full of rules that no screen has.
it('index.css brings every sheet of the app, once', () => {
  const there = readdirSync(`${src}styles/app`).map((name) => `styles/app/${name}`);
  assert.deepEqual([...APP_SHEETS].sort(), there.sort());
  // Anything else written there would come before all of them, or not at all.
  assert.deepEqual(postcss.parse(readFileSync(`${src}index.css`, 'utf8')).nodes.filter((node: any) => node.type !== 'comment' && node.name !== 'import').map(String), []);
});

// The sheet of a screen loads after those of the app and wins over them, even over what is only for phones.
it('the sheets of the app leave to that of a screen what it sets', () => {
  const sets = (...sheets: string[]) => {
    const found = new Set<string>();
    postcss.parse(styles(sheets)).walkRules((rule: any) => {
      if (rule.parent.name?.endsWith('keyframes')) return;
      rule.each((d: any) => {
        // border-color is a part of border, but border-radius is not.
        const what = d.prop?.replace(/^(border(?!.*radius)|background|padding|margin|inset|overflow|transition|animation|outline)-.*/, '$1');
        if (what) for (const selector of rule.selectors) found.add(`${selector} { ${what}${d.important ? ' !important' : ''} }`);
      });
    });
    return found;
  };
  const first = sets(...APP_SHEETS);
  assert.ok(first.size > 5000);
  const lost = SCREEN_SHEETS.flatMap((sheet) => [...sets(sheet)].filter((it) => first.has(it)).map((it) => `${sheet}: ${it}`));
  assert.deepEqual(lost, []);
});

// A page can be light in a dark app, and dark in a light one. What it does not set comes from the app.
it('a page with a theme of its own has every colour that the dark app changes', () => {
  const sets = new Map<string, Set<string>>();
  postcss.parse(styles(APP_SHEETS)).walkDecls(/^--/, (d: any) => {
    for (const selector of d.parent.selectors ?? []) sets.set(selector, (sets.get(selector) ?? new Set()).add(d.prop));
  });
  // Around the page, and behind a window, it is always the app.
  const ofTheApp = new Set(['--frame', '--bg-backdrop', '--shadow-elevated', '--shadow-floating']);
  const dark = [...sets.get("[data-theme='dark']") ?? []].filter((name) => !ofTheApp.has(name));
  assert.ok(dark.length > 40);
  const missing = PAGE_THEME_OPTIONS.filter(({ id }) => id !== 'system').flatMap(({ id }) => {
    const own = new Set([...sets.get(`.workspace[data-page-theme='${id}']`) ?? [], ...sets.get('.workspace[data-page-theme]') ?? []]);
    return dark.filter((name) => !own.has(name)).map((name) => `${id}: ${name}`);
  });
  assert.deepEqual(missing, []);
});

/** Every declaration of the app's own styles, with the selector and the media it is under. */
const declarations = (prop: RegExp) => [...APP_SHEETS, ...SCREEN_SHEETS].flatMap((sheet) => {
  const found: { at: string; selector: string; prop: string; value: string }[] = [];
  postcss.parse(readFileSync(src + sheet, 'utf8')).walkDecls(prop, (d: any) => {
    for (let up = d.parent; up; up = up.parent) if (up.name === 'media' && up.params === 'print') return;
    found.push({ at: `${sheet}:${d.source.start.line}`, selector: d.parent.selector ?? '', prop: d.prop, value: d.value });
  });
  return found;
});

// Small drawings of something else: the letters on them are part of the picture, not text to read.
const DRAWINGS = /\.(peek-|cofre-dial|ev-invite-|book-cover-fallback|fin-badge.*-mono|cal-color-dot|textLayer|note-icon-char)/;

// The app once had 42 sizes of text, half a pixel apart from each other. Now there is one ruler, and a phone
// takes the small ones a step up, as it does with the icons.
it('every text takes its size from the ruler, and none is too small to read', () => {
  const loose = declarations(/^font-size$/).filter(({ selector, value }) =>
    !/^var\(--text-\d+\)$/.test(value) && !/^(inherit|[\d.]+em)$/.test(value) && !/var\(--(editor-font-size|note-icon|icon-\d+|box|text-scale-factor)/.test(value) && !DRAWINGS.test(selector));
  assert.deepEqual(loose.map(({ at, selector, value }) => `${at} ${selector} ${value}`), []);

  const ruler = (phone: boolean) => {
    const sizes = new Map<string, number>();
    postcss.parse(styles(APP_SHEETS)).walkDecls(/^--text-\d+$/, (d: any) => {
      const inPhone = d.parent.parent.name === 'media';
      assert.ok(!inPhone || d.parent.parent.params === '(max-width: 767px)');
      if (!inPhone || phone) sizes.set(d.prop, parseFloat(d.value));
    });
    return [...sizes.values()];
  };
  const [pc, phone] = [ruler(false), ruler(true)];
  assert.ok(pc.length >= 8 && pc.length <= 10, `${pc.length} sizes`);
  assert.equal(Math.min(...pc), 11);
  assert.equal(Math.min(...phone), 12);
  for (const sizes of [pc, phone]) assert.deepEqual(sizes, [...sizes].sort((a, b) => a - b));
});

it('the space between things comes in even steps', () => {
  const odd = declarations(/^(row-|column-)?gap$/).filter(({ value }) => (value.match(/\d+(?=px)/g) ?? []).some((n) => Number(n) > 2 && Number(n) % 2));
  assert.deepEqual(odd.map(({ at, selector, value }) => `${at} ${selector} ${value}`), []);
});
