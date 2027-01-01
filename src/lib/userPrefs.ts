import {
  VALID_ICON_ACCENTS,
  VALID_SHEET_STYLES,
  VALID_SURFACE_TONES,
} from '../data/appearanceCatalog.ts';
import { KEY_SOUND_PACKS } from './keySound/voices.ts';
import { normalizeReaderPrefs, type ReaderPrefs } from './readerPrefs.ts';
import type {
  EditorFont,
  EditorLineHeight,
  IconAccent,
  MotionLevel,
  MyDaySection,
  PageWidth,
  RailItem,
  SheetStyle,
  SideView,
  SpellCheckLanguage,
  StartupView,
  SurfaceTone,
  ThemeMode,
  ThemePreference,
  TypingAnimationStyle,
  UiDensity,
  UserPrefs,
  ViewMode,
} from '../types/note.ts';

export const PREFS_STORAGE_KEY = 'pore.prefs.v1';

/**
 * Bumped when the app's layout defaults change in a way existing users should
 * get once. Rev 1, the calm note page: the fixed formatting toolbar is off
 * (the selection toolbar and the "/" menu cover it); Settings turns it back on.
 * Rev 2, the jabuticaba look: whoever was on the old default palette (Puro) and
 * font (Inter) moves to the new defaults once. Any other choice stays, and both
 * old ones are still in Settings.
 */
export const LAYOUT_REV = 2;

const DEFAULT_PREFS: Readonly<UserPrefs> = {
  theme: 'light',
  themePreference: 'light',
  surfaceTone: 'jabuticaba',
  iconAccent: 'theme',
  uiFont: 'figtree',
  uiDensity: 'comfortable',
  font: 'figtree',
  fontSize: 16,
  lineHeight: 'relaxed',
  defaultPageWidth: 'normal',
  defaultSheetStyle: 'plain',
  viewMode: 'blocks',
  sidebarOpen: true,
  sidebarWidth: 268,
  showTabsBar: true,
  wordGoal: 0,
  onlineGrammar: false,
  spellCheck: true,
  spellLang: 'pt-BR',
  blockExtensionsOnLockedNotes: true,
  dimChromeWhenTyping: true,
  showFormatToolbar: false,
  showFooterBar: true,
  motionLevel: 'fluid',
  typingAnimation: true,
  typingAnimationStyle: 'comet',
  keySound: false,
  keySoundPack: 'thock',
  keySoundVolume: 50,
  startupView: 'last',
  autoLockMinutes: 15,
  lockOnHide: false,
  customAccent: '#7c3aed',
  reduceTransparency: false,
  widgetColors: 'device',
  caretAccent: false,
  railLabels: false,
  railHidden: [],
  railBadge: true,
  myDayHidden: [],
  sideView: 'pages',
  layoutRev: LAYOUT_REV,
};

/** Appearance-tab keys reset by "Restaurar aparência padrão" (leaves privacy/behavior intact). */
export const VISUAL_PREF_KEYS: ReadonlyArray<keyof UserPrefs> = [
  'theme',
  'themePreference',
  'surfaceTone',
  'iconAccent',
  'customAccent',
  'uiFont',
  'uiDensity',
  'reduceTransparency',
  'widgetColors',
];

export const VALID_FONTS: ReadonlySet<EditorFont> = new Set<EditorFont>([
  'figtree',
  'inter',
  'plex',
  'space',
  'jetbrains',
  'fira',
  'newsreader',
  'lora',
  'caveat',
]);

// Old 'read' / 'split' prefs fall back to the default ('blocks').
export const VALID_VIEW_MODES: ReadonlySet<ViewMode> = new Set<ViewMode>(['blocks', 'markdown']);

export const VALID_PAGE_WIDTHS: ReadonlySet<PageWidth> = new Set<PageWidth>([
  'normal',
  'wide',
  'full',
]);

const VALID_RAIL_ITEMS: ReadonlySet<RailItem> = new Set<RailItem>([
  'books', 'gallery', 'files', 'cofre', 'myday', 'calendar', 'finances', 'events', 'graph', 'theme',
]);
const VALID_SIDE_VIEWS: ReadonlySet<SideView> = new Set<SideView>(['pages', 'search', 'books']);
const VALID_MY_DAY_SECTIONS: ReadonlySet<MyDaySection> = new Set<MyDaySection>([
  'overdue', 'reading', 'study', 'agenda', 'routine', 'matrix', 'highlights', 'finances', 'events',
]);
const VALID_AUTO_LOCK_MINUTES = new Set([0, 5, 15, 30]);
const VALID_UI_DENSITIES = new Set<UiDensity>(['compact', 'comfortable', 'spacious']);
const VALID_LINE_HEIGHTS = new Set<EditorLineHeight>(['compact', 'relaxed', 'airy']);
const VALID_MOTION_LEVELS = new Set<MotionLevel>(['fluid', 'calm', 'snappy', 'minimal']);
const VALID_TYPING_STYLES = new Set<TypingAnimationStyle>(['comet', 'glide']);
const VALID_STARTUP_VIEWS = new Set<StartupView>(['last', 'myday', 'new']);
const VALID_SPELL_LANGS = new Set<SpellCheckLanguage>(['pt-BR', 'en-US', 'es-ES', 'auto']);

/** Keeps only known, unique entries of a string list. */
function pickList<T extends string>(val: unknown, valid: ReadonlySet<T>): T[] {
  if (!Array.isArray(val)) return [];
  return [...new Set(val.filter((x): x is T => typeof x === 'string' && valid.has(x as T)))];
}

function isPlainObject(val: unknown): val is Record<string, unknown> {
  return Boolean(val) && typeof val === 'object' && !Array.isArray(val);
}

/** A 6-digit hex colour, lower-cased, or null. */
export function normalizeHexColor(val: unknown): string | null {
  if (typeof val !== 'string') return null;
  const m = /^#?([0-9a-f]{6}|[0-9a-f]{3})$/i.exec(val.trim());
  if (!m) return null;
  const hex = m[1].length === 3 ? m[1].replace(/./g, (c) => c + c) : m[1];
  return `#${hex.toLowerCase()}`;
}

export function getDefaultPrefs(): UserPrefs {
  return { ...DEFAULT_PREFS, railHidden: [], myDayHidden: [] };
}

export function resolveSystemTheme(): ThemeMode {
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  return 'light';
}

function isThemeMode(val: unknown): val is ThemeMode {
  return val === 'light' || val === 'dark';
}

function migrateFont(val: unknown): EditorFont {
  if (val === 'sans') return 'inter';
  if (val === 'mono') return 'jetbrains';
  if (val === 'serif') return 'newsreader';
  if (typeof val === 'string' && VALID_FONTS.has(val as EditorFont)) {
    return val as EditorFont;
  }
  return DEFAULT_PREFS.font;
}

function migrateViewMode(val: unknown): ViewMode {
  if (val === 'write') return 'blocks';
  if (typeof val === 'string' && VALID_VIEW_MODES.has(val as ViewMode)) {
    return val as ViewMode;
  }
  return DEFAULT_PREFS.viewMode;
}

export function clampFontSize(size: number): number {
  if (!Number.isFinite(size)) return DEFAULT_PREFS.fontSize;
  return Math.max(13, Math.min(24, Math.round(size)));
}

export function clampSidebarWidth(width: number): number {
  if (!Number.isFinite(width)) return DEFAULT_PREFS.sidebarWidth;
  return Math.max(220, Math.min(380, Math.round(width)));
}

export function normalizeAutoLockMinutes(val: unknown): number {
  if (typeof val === 'number' && Number.isFinite(val) && VALID_AUTO_LOCK_MINUTES.has(val)) {
    return val;
  }
  return DEFAULT_PREFS.autoLockMinutes;
}

export function normalizeUserPrefs(
  raw: Record<string, unknown>,
  opts?: { preserveToolbarWithoutRev?: boolean },
): UserPrefs {
  const layoutRev = typeof raw.layoutRev === 'number' ? raw.layoutRev : 0;
  if (layoutRev < 2 && !opts?.preserveToolbarWithoutRev) {
    raw = {
      ...raw,
      ...(raw.surfaceTone === 'pure' && { surfaceTone: DEFAULT_PREFS.surfaceTone }),
      ...((raw.uiFont ?? raw.font) === 'inter' && { uiFont: DEFAULT_PREFS.uiFont }),
      ...(raw.font === 'inter' && { font: DEFAULT_PREFS.font }),
    };
  }
  const themePref: ThemePreference =
    raw.themePreference === 'system' || raw.themePreference === 'light' || raw.themePreference === 'dark'
      ? raw.themePreference
      : isThemeMode(raw.theme)
        ? raw.theme
        : DEFAULT_PREFS.themePreference;
  const resolvedTheme: ThemeMode =
    themePref === 'system'
      ? resolveSystemTheme()
      : themePref;

  return {
    theme: resolvedTheme,
    themePreference: themePref,
    surfaceTone:
      typeof raw.surfaceTone === 'string' && VALID_SURFACE_TONES.has(raw.surfaceTone as SurfaceTone)
        ? (raw.surfaceTone as SurfaceTone)
        : DEFAULT_PREFS.surfaceTone,
    iconAccent:
      typeof raw.iconAccent === 'string' && VALID_ICON_ACCENTS.has(raw.iconAccent as IconAccent)
        ? (raw.iconAccent as IconAccent)
        : DEFAULT_PREFS.iconAccent,
    uiFont: migrateFont(raw.uiFont ?? raw.font),
    uiDensity:
      typeof raw.uiDensity === 'string' && VALID_UI_DENSITIES.has(raw.uiDensity as UiDensity)
        ? (raw.uiDensity as UiDensity)
        : DEFAULT_PREFS.uiDensity,
    font: migrateFont(raw.font),
    fontSize:
      typeof raw.fontSize === 'number' ? clampFontSize(raw.fontSize) : DEFAULT_PREFS.fontSize,
    lineHeight:
      typeof raw.lineHeight === 'string' && VALID_LINE_HEIGHTS.has(raw.lineHeight as EditorLineHeight)
        ? (raw.lineHeight as EditorLineHeight)
        : DEFAULT_PREFS.lineHeight,
    defaultPageWidth:
      typeof raw.defaultPageWidth === 'string' && VALID_PAGE_WIDTHS.has(raw.defaultPageWidth as PageWidth)
        ? (raw.defaultPageWidth as PageWidth)
        : DEFAULT_PREFS.defaultPageWidth,
    defaultSheetStyle:
      typeof raw.defaultSheetStyle === 'string' && VALID_SHEET_STYLES.has(raw.defaultSheetStyle as SheetStyle)
        ? (raw.defaultSheetStyle as SheetStyle)
        : DEFAULT_PREFS.defaultSheetStyle,
    viewMode: migrateViewMode(raw.viewMode),
    sidebarOpen:
      typeof raw.sidebarOpen === 'boolean' ? raw.sidebarOpen : DEFAULT_PREFS.sidebarOpen,
    sidebarWidth:
      typeof raw.sidebarWidth === 'number'
        ? clampSidebarWidth(raw.sidebarWidth)
        : DEFAULT_PREFS.sidebarWidth,
    showTabsBar:
      typeof raw.showTabsBar === 'boolean' ? raw.showTabsBar : DEFAULT_PREFS.showTabsBar,
    wordGoal:
      typeof raw.wordGoal === 'number' &&
      Number.isFinite(raw.wordGoal) &&
      raw.wordGoal >= 0 &&
      raw.wordGoal <= 100000
        ? Math.round(raw.wordGoal)
        : DEFAULT_PREFS.wordGoal,
    onlineGrammar: raw.onlineGrammar === true,
    spellCheck: typeof raw.spellCheck === 'boolean' ? raw.spellCheck : DEFAULT_PREFS.spellCheck,
    spellLang:
      typeof raw.spellLang === 'string' && VALID_SPELL_LANGS.has(raw.spellLang as SpellCheckLanguage)
        ? (raw.spellLang as SpellCheckLanguage)
        : DEFAULT_PREFS.spellLang,
    blockExtensionsOnLockedNotes:
      typeof raw.blockExtensionsOnLockedNotes === 'boolean'
        ? raw.blockExtensionsOnLockedNotes
        : DEFAULT_PREFS.blockExtensionsOnLockedNotes,
    dimChromeWhenTyping:
      typeof raw.dimChromeWhenTyping === 'boolean'
        ? raw.dimChromeWhenTyping
        : DEFAULT_PREFS.dimChromeWhenTyping,
    showFormatToolbar:
      (layoutRev >= 1 || opts?.preserveToolbarWithoutRev) && typeof raw.showFormatToolbar === 'boolean'
        ? raw.showFormatToolbar
        : DEFAULT_PREFS.showFormatToolbar,
    showFooterBar:
      typeof raw.showFooterBar === 'boolean' ? raw.showFooterBar : DEFAULT_PREFS.showFooterBar,
    motionLevel:
      typeof raw.motionLevel === 'string' && VALID_MOTION_LEVELS.has(raw.motionLevel as MotionLevel)
        ? (raw.motionLevel as MotionLevel)
        : DEFAULT_PREFS.motionLevel,
    typingAnimation:
      typeof raw.typingAnimation === 'boolean'
        ? raw.typingAnimation
        : DEFAULT_PREFS.typingAnimation,
    typingAnimationStyle:
      typeof raw.typingAnimationStyle === 'string' &&
      VALID_TYPING_STYLES.has(raw.typingAnimationStyle as TypingAnimationStyle)
        ? (raw.typingAnimationStyle as TypingAnimationStyle)
        : DEFAULT_PREFS.typingAnimationStyle,
    keySound: raw.keySound === true,
    keySoundPack:
      KEY_SOUND_PACKS.find((pack) => pack.id === raw.keySoundPack)?.id ?? DEFAULT_PREFS.keySoundPack,
    keySoundVolume:
      typeof raw.keySoundVolume === 'number' && Number.isFinite(raw.keySoundVolume)
        ? Math.max(0, Math.min(100, Math.round(raw.keySoundVolume)))
        : DEFAULT_PREFS.keySoundVolume,
    startupView:
      typeof raw.startupView === 'string' && VALID_STARTUP_VIEWS.has(raw.startupView as StartupView)
        ? (raw.startupView as StartupView)
        : DEFAULT_PREFS.startupView,
    autoLockMinutes: normalizeAutoLockMinutes(raw.autoLockMinutes),
    lockOnHide: Boolean(raw.lockOnHide),
    customAccent: normalizeHexColor(raw.customAccent) ?? DEFAULT_PREFS.customAccent,
    reduceTransparency: raw.reduceTransparency === true,
    widgetColors: raw.widgetColors === 'app' ? 'app' : 'device',
    caretAccent: raw.caretAccent === true,
    railLabels: raw.railLabels === true,
    railHidden: pickList(raw.railHidden, VALID_RAIL_ITEMS),
    railBadge: typeof raw.railBadge === 'boolean' ? raw.railBadge : DEFAULT_PREFS.railBadge,
    myDayHidden: pickList(raw.myDayHidden, VALID_MY_DAY_SECTIONS),
    sideView:
      typeof raw.sideView === 'string' && VALID_SIDE_VIEWS.has(raw.sideView as SideView)
        ? (raw.sideView as SideView)
        : DEFAULT_PREFS.sideView,
    layoutRev: LAYOUT_REV,
  };
}

/**
 * Resets only the Appearance-tab visual settings while preserving privacy,
 * security, writing, navigation, and motion settings.
 */
export function getVisualResetPrefs(current: UserPrefs): UserPrefs {
  const defaults = getDefaultPrefs();
  const next: UserPrefs = { ...current };
  for (const key of VISUAL_PREF_KEYS) {
    (next as unknown as Record<string, unknown>)[key] = defaults[key];
  }
  return normalizeUserPrefs(next as unknown as Record<string, unknown>);
}

export function serializePrefs(prefs: UserPrefs, readerPrefs?: ReaderPrefs): string {
  return JSON.stringify(
    {
      app: 'pore.',
      kind: 'settings',
      version: 1,
      prefs,
      ...(readerPrefs ? { readerPrefs } : {}),
    },
    null,
    2,
  );
}

/**
 * Reads a settings bundle written by `serializePrefs` (or a full backup's
 * `prefs` + optional `readerPrefs` objects). Unknown keys are dropped and bad
 * values fall back to defaults.
 */
export function parsePrefsBundle(
  text: string,
): { prefs: UserPrefs; readerPrefs?: ReaderPrefs } | null {
  try {
    const parsed = JSON.parse(text) as unknown;
    if (!isPlainObject(parsed)) return null;
    const raw = isPlainObject(parsed.prefs) ? parsed.prefs : parsed;
    const prefs = normalizeUserPrefs(raw, { preserveToolbarWithoutRev: true });
    const readerPrefs = isPlainObject(parsed.readerPrefs)
      ? normalizeReaderPrefs(parsed.readerPrefs)
      : undefined;
    return {
      prefs,
      ...(readerPrefs ? { readerPrefs } : {}),
    };
  } catch {
    return null;
  }
}

/**
 * Reads a settings file written by `serializePrefs` (or a full backup's
 * `prefs` object). Unknown keys are dropped and bad values fall back to
 * defaults, so a file from an older or newer version still loads.
 */
export function parsePrefsJson(text: string): UserPrefs | null {
  return parsePrefsBundle(text)?.prefs ?? null;
}

/**
 * Loads persisted UI preferences with safe migration and defaults.
 */
export function loadPrefs(): UserPrefs {
  try {
    const raw = localStorage.getItem(PREFS_STORAGE_KEY);
    if (!raw) return getDefaultPrefs();
    const parsed = JSON.parse(raw) as unknown;
    if (!isPlainObject(parsed)) return getDefaultPrefs();
    return normalizeUserPrefs(parsed);
  } catch {
    return getDefaultPrefs();
  }
}

/**
 * Saves UI preferences to localStorage.
 */
export function savePrefs(prefs: UserPrefs): void {
  try {
    localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}
