import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import postcss from 'postcss';
import { ICON_ACCENT_OPTIONS, resolveIconAccentColors, SURFACE_THEME_OPTIONS } from '../src/data/appearanceCatalog.ts';
import { accentHue, withHue } from '../src/lib/accentColor.ts';
import { contrast, DEVICE_WIDGETS } from '../src/lib/widgetTheme.ts';
import type { ThemeMode } from '../src/types/note.ts';
import { APP_SHEETS, styles } from './appSheets.ts';

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const MODES: ThemeMode[] = ['light', 'dark'];

/** What the app's stylesheet gives to the page in a look: the later rule wins, and the one that asks for more. */
const rules: Array<{ asks: Record<string, string>; weight: number; sets: Record<string, string> }> = [];
postcss.parse(styles(APP_SHEETS)).each((node) => {
  if (node.type !== 'rule') return;
  for (const selector of node.selectors) {
    if (!/^(:root|html|\[data-theme='dark'\])(\[data-(theme|surface|icon-accent)='\w+'\])*$/.test(selector)) continue;
    const asks = Object.fromEntries([...selector.matchAll(/data-([\w-]+)='(\w+)'/g)].map((m) => [m[1], m[2]]));
    const sets: Record<string, string> = {};
    node.each((decl) => { if (decl.type === 'decl') sets[decl.prop] = decl.value; });
    rules.push({ asks, weight: Object.keys(asks).length, sets });
  }
});
const styled = (look: Record<string, string>) => Object.assign({}, ...rules
  .filter(({ asks }) => Object.entries(asks).every(([name, value]) => look[name] === value))
  .sort((a, b) => a.weight - b.weight)
  .map(({ sets }) => sets)) as Record<string, string>;

describe('the palettes', () => {
  it('are in the catalogue as the app paints them, or the cards that show them would not be true', () => {
    for (const { id, ...palette } of SURFACE_THEME_OPTIONS) {
      for (const theme of MODES) {
        const real = styled({ theme, surface: id, 'icon-accent': 'theme' });
        const shown = palette[theme];
        assert.deepEqual({
          bg: shown.bg, sidebar: shown.sidebar, ink: shown.ink, border: shown.border, solid: shown.accent,
          accent: resolveIconAccentColors('theme', id, theme).accent, frame: shown.frame, frameAccent: resolveIconAccentColors('theme', id, 'dark').accent,
        }, {
          bg: real['--bg-canvas'], sidebar: real['--bg-sidebar'], ink: real['--ink-primary'], border: real['--border-hairline'], solid: real['--accent-solid'],
          accent: real['--icon-accent'], frame: real['--frame'], frameAccent: real['--frame-accent'],
        }, `${id} ${theme}`);
      }
    }
  });

  it('have each a frame of its own, dark enough for what is written on it', () => {
    for (const theme of MODES) {
      const frames = SURFACE_THEME_OPTIONS.map((palette) => palette[theme].frame);
      assert.equal(new Set(frames).size, frames.length, `${theme}: ${frames}`);
      for (const { id, [theme]: { frame } } of SURFACE_THEME_OPTIONS) {
        const frameAccent = resolveIconAccentColors('theme', id, 'dark').accent;
        // The icons of the rail are white, at 56%.
        const quiet = `#${[1, 3, 5].map((at) => Math.round(255 * 0.56 + Number.parseInt(frame.slice(at, at + 2), 16) * 0.44).toString(16).padStart(2, '0')).join('')}`;
        assert.ok(contrast(quiet, frame) >= 4.5, `${id} ${theme}: ${contrast(quiet, frame)}`);
        assert.ok(contrast(frameAccent, frame) >= 4.5, `${id} ${theme} accent: ${contrast(frameAccent, frame)}`);
      }
    }
  });
});

describe('the accents', () => {
  it('are in the catalogue as the app paints them', () => {
    for (const { id, light, dark } of ICON_ACCENT_OPTIONS) {
      if (id === 'theme' || id === 'mono') continue;
      assert.deepEqual([light, dark], MODES.map((theme) => styled({ theme, surface: 'nord', 'icon-accent': id })['--icon-accent']), id);
    }
  });

  it('go round the wheel, and each keeps how strong it is', () => {
    assert.equal(accentHue('#ff0000'), 0);
    assert.equal(accentHue('#00ff00'), 120);
    assert.equal(withHue('#ff0000', 240), '#0000ff');
    for (const hex of ['#7c3aed', '#2563eb', '#d95338', '#15803d']) {
      assert.equal(withHue(hex, accentHue(hex)), hex);
      for (let hue = 0; hue < 360; hue += 15) assert.ok(Math.abs(accentHue(withHue(hex, hue)) - hue) <= 1, `${hex} at ${hue}`);
    }
  });

  it('leave grey, black and white as soon as they are turned', () => {
    for (const hex of ['#808080', '#000000', '#ffffff']) {
      const turned = withHue(hex, 200);
      assert.ok(Math.abs(accentHue(turned) - 200) <= 1, `${hex}: ${turned}`);
      assert.ok(contrast(turned, '#ffffff') > 1.5 && contrast(turned, '#000000') > 1.5, `${hex}: ${turned}`);
    }
  });
});

describe('the widgets that go by the phone', () => {
  it('are shown in the colours that Android has for them', () => {
    for (const [theme, folder] of [['light', 'values'], ['dark', 'values-night']] as const) {
      const xml = read(`android/app/src/main/res/${folder}/widget_colors.xml`);
      const colours = Object.fromEntries([...xml.matchAll(/name="widget_(\w+)">(#\w{6})</g)].map((m) => [m[1], m[2].toLowerCase()]));
      assert.deepEqual(DEVICE_WIDGETS[theme], colours);
    }
  });
});
