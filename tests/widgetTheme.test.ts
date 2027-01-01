import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { ICON_ACCENT_OPTIONS, SURFACE_THEME_OPTIONS } from '../src/data/appearanceCatalog.ts';
import { contrast, widgetTheme, type WidgetColors } from '../src/lib/widgetTheme.ts';
import { getDefaultPrefs } from '../src/lib/userPrefs.ts';
import type { UserPrefs } from '../src/types/note.ts';

const res = (folder: string) => readFileSync(new URL(`../android/app/src/main/res/${folder}/widget_colors.xml`, import.meta.url), 'utf8');
/** The two looks that the widgets have by themselves. */
const own = (folder: string) =>
  Object.fromEntries([...res(folder).matchAll(/name="widget_(\w+)">(#\w{6})</g)].map((m) => [m[1], m[2].toLowerCase()])) as unknown as WidgetColors;
const prefs = (more: Partial<UserPrefs>): UserPrefs => ({ ...getDefaultPrefs(), widgetColors: 'app', ...more });

describe('the colours of the home-screen widgets', () => {
  it('are the ones of the phone unless asked to be the ones of the app', () => {
    assert.equal(getDefaultPrefs().widgetColors, 'device');
    assert.equal(widgetTheme(getDefaultPrefs()), undefined);
  });

  it('have a name for each colour that the widgets use, on both sides', () => {
    const { light, dark } = widgetTheme(prefs({}))!;
    for (const look of [light, dark]) {
      assert.deepEqual(Object.keys(look).sort(), Object.keys(own('values')).sort());
      for (const [name, colour] of Object.entries(look)) assert.match(colour, /^#[0-9a-f]{6}$/, name);
    }
    assert.deepEqual(Object.keys(own('values-night')).sort(), Object.keys(own('values')).sort());
  });

  it('in the palette that the app comes with, are as good as the ones the widgets come with', () => {
    const { light, dark } = widgetTheme(prefs({ themePreference: 'system', surfaceTone: 'jabuticaba' }))!;
    for (const [look, folder] of [[light, 'values'], [dark, 'values-night']] as const) {
      const mine = own(folder);
      for (const name of ['canvas', 'ink', 'accent', 'solid'] as const) assert.equal(look[name], mine[name], `${folder} ${name}`);
      for (const name of ['chip', 'track', 'line', 'soft'] as const) assert.ok(contrast(look[name], mine[name]) < 1.12, `${folder} ${name}: ${look[name]} ${mine[name]}`);
    }
  });

  it('follow the choice of light and dark of the app, and the phone only when the app does', () => {
    const fixed = widgetTheme(prefs({ themePreference: 'dark', theme: 'dark', surfaceTone: 'nord' }))!;
    assert.deepEqual(fixed.light, fixed.dark);
    assert.equal(fixed.light.canvas, '#161b24');
    const both = widgetTheme(prefs({ themePreference: 'system', theme: 'dark', surfaceTone: 'nord' }))!;
    assert.deepEqual([both.light.canvas, both.dark.canvas], ['#f4f7fa', '#161b24']);
    assert.notEqual(widgetTheme(prefs({ iconAccent: 'custom', customAccent: '#0a5f38' }))!.light.accent, widgetTheme(prefs({}))!.light.accent);
  });

  it('are the ones that the Android tests draw with (after a change: WRITE_SAMPLE=1 node --test tests/widgetTheme.test.ts)', () => {
    const file = new URL('../android/app/src/test/resources/widget-theme.json', import.meta.url);
    const theme = JSON.stringify(widgetTheme(prefs({ themePreference: 'system', surfaceTone: 'nord' })), null, 1) + '\n';
    if (process.env.WRITE_SAMPLE) writeFileSync(file, theme);
    assert.equal(theme, readFileSync(file, 'utf8').replaceAll('\r\n', '\n'));
  });

  it('can be read in every palette and with every accent', () => {
    const pairs: [keyof WidgetColors, keyof WidgetColors][] = [
      ['ink', 'canvas'], ['muted', 'canvas'], ['accent', 'canvas'], ['on_accent', 'accent'], ['on_solid', 'solid'], ['ink', 'chip'], ['ink', 'soft'],
    ];
    const poor: string[] = [];
    for (const { id: surfaceTone } of SURFACE_THEME_OPTIONS) {
      for (const accent of [...ICON_ACCENT_OPTIONS.map((a) => a.id), '#ffff00', '#000000', '#808080']) {
        const look = widgetTheme(prefs({
          surfaceTone, themePreference: 'system', ...(accent.startsWith('#') ? { iconAccent: 'custom', customAccent: accent } : { iconAccent: accent as UserPrefs['iconAccent'] }),
        }))!;
        for (const mode of ['light', 'dark'] as const) {
          for (const [text, behind] of pairs) {
            const seen = contrast(look[mode][text], look[mode][behind]);
            if (seen < 4.5) poor.push(`${surfaceTone} ${mode} ${accent}: ${text} on ${behind} ${seen.toFixed(2)}`);
          }
          const box = contrast(look[mode].box, look[mode].canvas);
          if (box < 3) poor.push(`${surfaceTone} ${mode}: box ${box.toFixed(2)}`);
        }
      }
    }
    assert.deepEqual(poor, []);
  });
});
