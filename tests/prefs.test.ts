import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import vm from 'node:vm';
import { resolveIconAccentColors } from '../src/data/appearanceCatalog.ts';
import { DEFAULT_READER_PREFS } from '../src/lib/readerPrefs.ts';
import {
  getDefaultPrefs,
  getVisualResetPrefs,
  loadPrefs,
  normalizeUserPrefs,
  parsePrefsBundle,
  serializePrefs,
} from '../src/lib/userPrefs.ts';

function runThemeInit(
  storedPrefs: Record<string, unknown> | null,
  options?: { dark?: boolean; reducedMotion?: boolean },
) {
  const script = readFileSync(new URL('../public/theme-init.js', import.meta.url), 'utf8');
  const dataset: Record<string, string> = {};
  const styleProps = new Map<string, string>();
  const context = {
    localStorage: {
      getItem: (key: string) =>
        key === 'pore.prefs.v1' && storedPrefs ? JSON.stringify(storedPrefs) : null,
    },
    window: {
      location: { search: '' },
      matchMedia: (query: string) => ({
        matches:
          query === '(prefers-color-scheme: dark)'
            ? Boolean(options?.dark)
            : query === '(prefers-reduced-motion: reduce)'
              ? Boolean(options?.reducedMotion)
              : false,
      }),
    },
    document: {
      documentElement: {
        dataset,
        style: {
          setProperty: (k: string, v: string) => styleProps.set(k, v),
          removeProperty: (k: string) => styleProps.delete(k),
        },
      },
    },
  };
  vm.runInNewContext(script, context);
  return { dataset, styleProps };
}

describe('theme-init.js pre-paint bootstrap', () => {
  it('applies transparency, caret, custom accent, and font migration before React mounts', () => {
    const light = runThemeInit(
      {
        themePreference: 'system',
        surfaceTone: 'paper',
        iconAccent: 'custom',
        customAccent: '#0fA',
        font: 'serif',
        contrast: 'high',
        reduceTransparency: true,
        caretAccent: true,
        motionLevel: 'fluid',
        sidebarWidth: 999,
      },
      { dark: false, reducedMotion: true },
    );

    assert.equal(light.dataset.theme, 'light');
    assert.equal(light.dataset.surface, 'paper');
    assert.equal(light.dataset.iconAccent, 'custom');
    assert.equal(light.dataset.uiFont, 'newsreader');
    // A mode the app once had: what was chosen in it is left behind.
    assert.equal('contrast' in light.dataset, false);
    assert.equal(light.dataset.transparency, 'off');
    assert.equal(light.dataset.caret, 'accent');
    assert.equal(light.dataset.springs, 'off');
    assert.equal(light.styleProps.get('--sidebar-width'), '380px');
    assert.equal(light.styleProps.get('--icon-accent'), '#00ffaa');
    assert.equal(
      light.styleProps.get('--icon-accent-soft'),
      'color-mix(in srgb, #00ffaa 15%, transparent)',
    );

    const dark = runThemeInit(
      {
        themePreference: 'system',
        iconAccent: 'custom',
        customAccent: '#12ab34',
        motionLevel: 'snappy',
      },
      { dark: true, reducedMotion: false },
    );
    assert.equal(dark.dataset.theme, 'dark');
    assert.equal(dark.dataset.springs, 'on');
    assert.equal(dark.styleProps.get('--icon-accent'), '#12ab34');
    assert.equal(
      dark.styleProps.get('--icon-accent-soft'),
      'color-mix(in srgb, #12ab34 20%, transparent)',
    );
  });
});

describe('userPrefs normalization, visual reset, and settings bundle', () => {
  it('returns independent array copies from loadPrefs fallback', () => {
    const prev = (globalThis as { localStorage?: Storage }).localStorage;
    try {
      delete (globalThis as { localStorage?: Storage }).localStorage;
      const first = loadPrefs();
      first.railHidden.push('graph');
      first.myDayHidden.push('overdue');
      const second = loadPrefs();
      assert.deepEqual(second.railHidden, []);
      assert.deepEqual(second.myDayHidden, []);
      assert.deepEqual(getDefaultPrefs().railHidden, []);
    } finally {
      if (prev) (globalThis as { localStorage?: Storage }).localStorage = prev;
    }
  });

  it('clamps numeric bounds, validates hex colors, deduplicates lists, and drops unknown keys', () => {
    const normalized = normalizeUserPrefs({
      fontSize: 40,
      sidebarWidth: 100,
      wordGoal: 250000,
      autoLockMinutes: 7,
      customAccent: 'invalid-color',
      railHidden: ['books', 'books', 'unknown'],
      myDayHidden: ['study', 'study', 'nope'],
      contrast: 'high',
      extraUnknownKey: true,
    });
    assert.equal(normalized.fontSize, 24);
    assert.equal(normalized.sidebarWidth, 220);
    assert.equal(normalized.wordGoal, 0);
    assert.equal(normalized.autoLockMinutes, 15);
    assert.equal(normalized.customAccent, '#7c3aed');
    assert.deepEqual(normalized.railHidden, ['books']);
    assert.deepEqual(normalized.myDayHidden, ['study']);
    assert.equal('contrast' in normalized, false);
    assert.equal('extraUnknownKey' in normalized, false);
  });

  it('keeps the key sounds off until asked for, and repairs a bad pack or volume', () => {
    const fresh = normalizeUserPrefs({});
    assert.equal(fresh.keySound, false);
    const odd = normalizeUserPrefs({ keySound: true, keySoundPack: 'trovão', keySoundVolume: 900 });
    assert.deepEqual([odd.keySound, odd.keySoundPack, odd.keySoundVolume], [true, 'thock', 100]);
    const chosen = normalizeUserPrefs({ keySound: true, keySoundPack: 'kalimba', keySoundVolume: 35 });
    assert.deepEqual([chosen.keySoundPack, chosen.keySoundVolume], ['kalimba', 35]);
  });

  it('getVisualResetPrefs resets only Appearance settings and preserves privacy and behavior', () => {
    const custom = {
      ...getDefaultPrefs(),
      theme: 'dark' as const,
      themePreference: 'dark' as const,
      surfaceTone: 'oled' as const,
      iconAccent: 'custom' as const,
      customAccent: '#ff3366',
      uiFont: 'lora' as const,
      uiDensity: 'compact' as const,
      reduceTransparency: true,
      autoLockMinutes: 5,
      lockOnHide: true,
      blockExtensionsOnLockedNotes: false,
      spellLang: 'en-US' as const,
      startupView: 'new' as const,
      wordGoal: 1000,
      railHidden: ['graph' as const],
      myDayHidden: ['matrix' as const],
    };
    const reset = getVisualResetPrefs(custom);
    assert.equal(reset.themePreference, 'light');
    assert.equal(reset.surfaceTone, 'jabuticaba');
    assert.equal(reset.iconAccent, 'theme');
    assert.equal(reset.customAccent, '#7c3aed');
    assert.equal(reset.uiFont, 'figtree');
    assert.equal(reset.uiDensity, 'comfortable');
    assert.equal(reset.reduceTransparency, false);

    assert.equal(reset.autoLockMinutes, 5);
    assert.equal(reset.lockOnHide, true);
    assert.equal(reset.blockExtensionsOnLockedNotes, false);
    assert.equal(reset.spellLang, 'en-US');
    assert.equal(reset.startupView, 'new');
    assert.equal(reset.wordGoal, 1000);
    assert.deepEqual(reset.railHidden, ['graph']);
    assert.deepEqual(reset.myDayHidden, ['matrix']);
  });

  it('moves the old default look to the new one once, in the app and before first paint', () => {
    for (const layoutRev of [undefined, 1]) {
      const old = { theme: 'light', surfaceTone: 'pure', uiFont: 'inter', layoutRev };
      const moved = normalizeUserPrefs(old);
      assert.equal(moved.surfaceTone, 'jabuticaba');
      assert.equal(moved.uiFont, 'figtree');
      assert.equal(moved.layoutRev, 2);
      const painted = runThemeInit(old).dataset;
      assert.equal(painted.surface, 'jabuticaba');
      assert.equal(painted.uiFont, 'figtree');
    }
  });

  it('keeps a look the person chose', () => {
    const chosen = normalizeUserPrefs({ surfaceTone: 'nord', uiFont: 'lora', layoutRev: 1 });
    assert.equal(chosen.surfaceTone, 'nord');
    assert.equal(chosen.uiFont, 'lora');

    // Puro and Inter picked after the change are a choice, not the old default.
    const back = { theme: 'light', surfaceTone: 'pure', uiFont: 'inter', layoutRev: 2 };
    assert.equal(normalizeUserPrefs(back).surfaceTone, 'pure');
    assert.equal(normalizeUserPrefs(back).uiFont, 'inter');
    assert.equal(runThemeInit(back).dataset.surface, 'pure');
    assert.equal(runThemeInit(back).dataset.uiFont, 'inter');

    const imported = parsePrefsBundle(JSON.stringify({ surfaceTone: 'pure', uiFont: 'inter' }));
    assert.equal(imported?.prefs.surfaceTone, 'pure');
    assert.equal(imported?.prefs.uiFont, 'inter');
  });

  it('round-trips UserPrefs and ReaderPrefs bundles and preserves explicit toolbar flag on import', () => {
    const prefs = { ...getDefaultPrefs(), surfaceTone: 'nord' as const, showFormatToolbar: true };
    const readerPrefs = { ...DEFAULT_READER_PREFS, fontSize: 24, theme: 'sepia' as const };
    const bundle = parsePrefsBundle(serializePrefs(prefs, readerPrefs));
    assert.ok(bundle);
    assert.equal(bundle.prefs.surfaceTone, 'nord');
    assert.equal(bundle.prefs.showFormatToolbar, true);
    assert.deepEqual(bundle.readerPrefs, readerPrefs);

    const partialImport = parsePrefsBundle(JSON.stringify({ showFormatToolbar: true }));
    assert.ok(partialImport);
    assert.equal(partialImport.prefs.showFormatToolbar, true);
    assert.equal(partialImport.readerPrefs, undefined);

    const legacyLoad = normalizeUserPrefs({ showFormatToolbar: true });
    assert.equal(legacyLoad.showFormatToolbar, false);
  });
});

describe('resolveIconAccentColors custom accent', () => {
  it('supports custom hex accents in light and dark mode', () => {
    assert.deepEqual(resolveIconAccentColors('custom', 'pure', 'light', '#12ab34'), {
      accent: '#12ab34',
      soft: 'rgba(18, 171, 52, 0.15)',
    });
    assert.deepEqual(resolveIconAccentColors('custom', 'pure', 'dark', '#12ab34'), {
      accent: '#12ab34',
      soft: 'rgba(18, 171, 52, 0.2)',
    });
  });
});

describe('AppSettingsModal search index integrity', () => {
  it('maps every SETTINGS_INDEX entry to a rendered data-setting-id target', () => {
    const read = (name: string) => readFileSync(new URL(`../src/components/${name}.tsx`, import.meta.url), 'utf8');
    const src = read('AppSettingsModal');
    const aiTab = read('AiSettingsTab');
    const indexMatch = src.match(/const SETTINGS_INDEX[\s\S]*?\n\];/);
    assert.ok(indexMatch, 'SETTINGS_INDEX block not found');
    const entries = [...indexMatch[0].matchAll(/\['([^']+)',\s*'([^']+)'/g)].map((m) => [m[1], m[2]]);
    assert.ok(entries.length > 30, 'Expected full SETTINGS_INDEX entries');
    for (const [section, id] of entries) {
      const row = section === 'ai' ? `id="${id}"` : `settingRowProps('${id}')`;
      assert.ok((section === 'ai' ? aiTab : src).includes(row), `SETTINGS_INDEX id "${id}" of "${section}" has no row with ${row}`);
    }
  });
});
