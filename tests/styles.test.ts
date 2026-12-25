// Mistakes in the styles that no tool complains about: something is just not drawn as it was meant to.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { PAGE_THEME_OPTIONS } from '../src/data/appearanceCatalog.ts';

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

// The sheet of a screen loads after index.css and wins over it, even over what is only for phones.
it('index.css leaves to the sheet of a screen what that sheet sets', () => {
  const sets = (sheet: string) => {
    const found = new Set<string>();
    postcss.parse(readFileSync(src + sheet, 'utf8')).walkRules((rule: any) => {
      if (rule.parent.name?.endsWith('keyframes')) return;
      rule.each((d: any) => {
        // border-color is a part of border, but border-radius is not.
        const what = d.prop?.replace(/^(border(?!.*radius)|background|padding|margin|inset|overflow|transition|animation|outline)-.*/, '$1');
        if (what) for (const selector of rule.selectors) found.add(`${selector} { ${what}${d.important ? ' !important' : ''} }`);
      });
    });
    return found;
  };
  const first = sets('index.css');
  assert.ok(first.size > 5000);
  const lost = readdirSync(`${src}styles`).flatMap((sheet) => [...sets(`styles/${sheet}`)].filter((it) => first.has(it)).map((it) => `${sheet}: ${it}`));
  assert.deepEqual(lost, []);
});

// A page can be light in a dark app, and dark in a light one. What it does not set comes from the app.
it('a page with a theme of its own has every colour that the dark app changes', () => {
  const sets = new Map<string, Set<string>>();
  postcss.parse(readFileSync(`${src}index.css`, 'utf8')).walkDecls(/^--/, (d: any) => {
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
