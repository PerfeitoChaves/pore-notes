/**
 * The colours of the phone's home-screen widgets when they are to look like the app: its palette and
 * its accent, in the names that the widgets use (android/app/src/main/res/values/widget_colors.xml).
 */
import { resolveIconAccentColors, SURFACE_THEME_OPTIONS } from '../data/appearanceCatalog.ts';
import type { ThemeMode, UserPrefs } from '../types/note';
import { mixHex } from './readerPrefs.ts';

export interface WidgetColors {
  canvas: string;
  ink: string;
  muted: string;
  line: string;
  /** The edge of what can be ticked. */
  box: string;
  accent: string;
  on_accent: string;
  /** The accent, faint, behind something. */
  soft: string;
  /** The round button. */
  solid: string;
  on_solid: string;
  chip: string;
  track: string;
}

/** For a phone in light mode and for one in dark mode: the same twice when the app does not follow it. */
export interface WidgetTheme {
  light: WidgetColors;
  dark: WidgetColors;
}

/** The two looks that the widgets come with, for a phone in light and in dark mode (widget_colors.xml). */
export const DEVICE_WIDGETS: WidgetTheme = {
  light: {
    canvas: '#fefdfe',
    ink: '#22122a',
    muted: '#75667c',
    line: '#ece6ee',
    box: '#8f7d96',
    accent: '#ad1a72',
    on_accent: '#fefdfe',
    soft: '#f9e4f0',
    solid: '#3a1842',
    on_solid: '#fefdfe',
    chip: '#f4eef5',
    track: '#ece6ee',
  },
  dark: {
    canvas: '#19111c',
    ink: '#f5eff6',
    muted: '#a795ad',
    line: '#302635',
    box: '#86738d',
    accent: '#f37eba',
    on_accent: '#19111c',
    soft: '#3a1f33',
    solid: '#f37eba',
    on_solid: '#19111c',
    chip: '#2b2130',
    track: '#372c3c',
  },
};

type Look = Pick<UserPrefs, 'widgetColors' | 'theme' | 'themePreference' | 'surfaceTone' | 'iconAccent' | 'customAccent'>;

const channels = (hex: string) => [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16));

function luminance(hex: string): number {
  const [r, g, b] = channels(hex).map((c) => (c / 255 <= 0.04045 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** From 1 (the same) to 21; text needs 4.5. */
export function contrast(a: string, b: string): number {
  const [dark, light] = [luminance(a), luminance(b)].sort((x, y) => x - y);
  return (light + 0.05) / (dark + 0.05);
}

/** The colour, or the nearest to it on the way to the ink that can be read over all of these. */
function legible(colour: string, ink: string, least: number, ...behind: string[]): string {
  for (let share = 0; share < 1; share += 0.05) {
    const tried = mixHex(colour, ink, share);
    if (behind.every((b) => contrast(tried, b) >= least)) return tried;
  }
  return ink;
}

function colorsOf(prefs: Look, mode: ThemeMode): WidgetColors {
  const palette = (SURFACE_THEME_OPTIONS.find((t) => t.id === prefs.surfaceTone) ?? SURFACE_THEME_OPTIONS[0])[mode];
  const { bg: canvas, ink } = palette;
  const dark = mode === 'dark';
  const accent = legible(resolveIconAccentColors(prefs.iconAccent, prefs.surfaceTone, mode, prefs.customAccent).accent, ink, 4.5, canvas);
  return {
    canvas,
    ink,
    muted: legible(mixHex(palette.muted, canvas, dark ? 0.12 : 0.16), ink, 4.5, canvas),
    line: palette.border,
    box: legible(mixHex(palette.muted, canvas, dark ? 0.35 : 0.3), ink, 3.2, canvas),
    accent,
    on_accent: canvas,
    soft: mixHex(canvas, accent, dark ? 0.15 : 0.12),
    solid: dark ? accent : palette.accent,
    on_solid: canvas,
    chip: dark ? mixHex(palette.codeBg, ink, 0.04) : palette.codeBg,
    track: dark ? mixHex(palette.border, ink, 0.05) : palette.border,
  };
}

/** Nothing when the widgets go by the phone, in the two looks that they come with. */
export function widgetTheme(prefs: Look): WidgetTheme | undefined {
  if (prefs.widgetColors !== 'app') return undefined;
  const follows = prefs.themePreference === 'system';
  return { light: colorsOf(prefs, follows ? 'light' : prefs.theme), dark: colorsOf(prefs, follows ? 'dark' : prefs.theme) };
}
