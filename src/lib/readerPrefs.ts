/**
 * How books look in the reader. One set of preferences for every book, kept
 * on this device, like the settings of an e-reader.
 */
import type { LightMotion, PageLightKind } from './pageLight.ts';

export type ReaderTheme = 'auto' | 'light' | 'paper' | 'sepia' | 'slate' | 'dark' | 'black';
export type ReaderFont =
  | 'book'
  | 'literata'
  | 'newsreader'
  | 'lora'
  | 'charter'
  | 'palatino'
  | 'inter'
  | 'plex'
  | 'atkinson';
export type ReaderLayout = 'paged' | 'spread' | 'scroll';
export type ReaderAlign = 'book' | 'left' | 'justify';
export type ReaderWidth = 'narrow' | 'medium' | 'wide';
export type RulerMode = 'off' | 'line' | 'focus';
export type PageTurnAnimation = 'slide' | 'curl' | 'none';
export type ReaderLight = 'none' | PageLightKind;
export type ReaderFooterMode = 'chapter-pages' | 'book-pages' | 'time' | 'percent' | 'none';

export interface ReaderPrefs {
  theme: ReaderTheme;
  font: ReaderFont;
  fontSize: number;
  lineHeight: number;
  /** Space after each paragraph, in em. */
  paragraphSpacing: number;
  /** Side margin of the page, in px. */
  margin: number;
  width: ReaderWidth;
  align: ReaderAlign;
  hyphenate: boolean;
  layout: ReaderLayout;
  /** Keep the book's own fonts, sizes and spacing instead of the ones above. */
  publisherStyles: boolean;
  ruler: RulerMode;
  /** Lines the ruler covers. */
  rulerLines: number;
  /** Page turn animation in paged/spread modes. */
  turnAnimation: PageTurnAnimation;
  /** Slightly heavier text weight for legibility. */
  boldText: boolean;
  /** Screen brightness dimmer for the reading canvas (0.5 … 1.0). */
  brightness: number;
  /** Extra tracking in em (0 … 0.1). */
  letterSpacing: number;
  /** What the quiet running footer shows. */
  footerMode: ReaderFooterMode;
  /** Automatically hide top/bottom bars while turning pages. */
  autoHideChrome: boolean;
  /** The light that falls on the page, if any. */
  light: ReaderLight;
  /** How strong its light and shadow are (0.3 … 1.0). */
  lightStrength: number;
  lightMotion: LightMotion;
}

export const DEFAULT_READER_PREFS: ReaderPrefs = {
  theme: 'auto',
  font: 'literata',
  fontSize: 19,
  lineHeight: 1.6,
  paragraphSpacing: 0.4,
  margin: 48,
  width: 'medium',
  align: 'justify',
  hyphenate: true,
  layout: 'paged',
  publisherStyles: false,
  ruler: 'off',
  rulerLines: 1,
  turnAnimation: 'slide',
  boldText: false,
  brightness: 1,
  letterSpacing: 0,
  footerMode: 'chapter-pages',
  autoHideChrome: true,
  light: 'none',
  lightStrength: 0.7,
  lightMotion: 'turns',
};

export const READER_LIMITS = {
  fontSize: [13, 34] as const,
  lineHeight: [1.2, 2.2] as const,
  paragraphSpacing: [0, 1.6] as const,
  margin: [12, 120] as const,
  rulerLines: [1, 4] as const,
  brightness: [0.5, 1] as const,
  letterSpacing: [0, 0.1] as const,
  lightStrength: [0.3, 1] as const,
};

export const READER_PREFS_STORAGE_KEY = 'pore.reader.prefs.v1';
export const READER_PREFS_EVENT = 'pore:reader-prefs-updated';

const pick = <T extends string>(v: unknown, allowed: readonly T[], fallback: T): T =>
  allowed.includes(v as T) ? (v as T) : fallback;

const range = (v: unknown, [lo, hi]: readonly [number, number], fallback: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fallback;

export function normalizeReaderPrefs(raw: unknown): ReaderPrefs {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const d = DEFAULT_READER_PREFS;
  return {
    theme: pick(r.theme, ['auto', 'light', 'paper', 'sepia', 'slate', 'dark', 'black'], d.theme),
    font: pick(
      r.font,
      ['book', 'literata', 'newsreader', 'lora', 'charter', 'palatino', 'inter', 'plex', 'atkinson'],
      d.font,
    ),
    fontSize: range(r.fontSize, READER_LIMITS.fontSize, d.fontSize),
    lineHeight: range(r.lineHeight, READER_LIMITS.lineHeight, d.lineHeight),
    paragraphSpacing: range(r.paragraphSpacing, READER_LIMITS.paragraphSpacing, d.paragraphSpacing),
    margin: range(r.margin, READER_LIMITS.margin, d.margin),
    width: pick(r.width, ['narrow', 'medium', 'wide'], d.width),
    align: pick(r.align, ['book', 'left', 'justify'], d.align),
    hyphenate: typeof r.hyphenate === 'boolean' ? r.hyphenate : d.hyphenate,
    layout: pick(r.layout, ['paged', 'spread', 'scroll'], d.layout),
    publisherStyles: typeof r.publisherStyles === 'boolean' ? r.publisherStyles : d.publisherStyles,
    ruler: pick(r.ruler, ['off', 'line', 'focus'], d.ruler),
    rulerLines: Math.round(range(r.rulerLines, READER_LIMITS.rulerLines, d.rulerLines)),
    turnAnimation: pick(r.turnAnimation, ['slide', 'curl', 'none'], d.turnAnimation),
    boldText: typeof r.boldText === 'boolean' ? r.boldText : d.boldText,
    brightness: Math.round(range(r.brightness, READER_LIMITS.brightness, d.brightness) * 100) / 100,
    letterSpacing: Math.round(range(r.letterSpacing, READER_LIMITS.letterSpacing, d.letterSpacing) * 100) / 100,
    footerMode: pick(r.footerMode, ['chapter-pages', 'book-pages', 'time', 'percent', 'none'], d.footerMode),
    autoHideChrome: typeof r.autoHideChrome === 'boolean' ? r.autoHideChrome : d.autoHideChrome,
    light: pick(r.light, ['none', 'sun', 'moon', 'rain', 'candle', 'lamp'], d.light),
    lightStrength: Math.round(range(r.lightStrength, READER_LIMITS.lightStrength, d.lightStrength) * 100) / 100,
    lightMotion: pick(r.lightMotion, ['still', 'turns', 'always'], d.lightMotion),
  };
}

export function loadReaderPrefs(): ReaderPrefs {
  try {
    return normalizeReaderPrefs(JSON.parse(localStorage.getItem(READER_PREFS_STORAGE_KEY) ?? 'null'));
  } catch {
    return { ...DEFAULT_READER_PREFS };
  }
}

export function saveReaderPrefs(prefs: ReaderPrefs): void {
  const normalized = normalizeReaderPrefs(prefs);
  try {
    localStorage.setItem(READER_PREFS_STORAGE_KEY, JSON.stringify(normalized));
  } catch {
    // storage full or blocked: the prefs still apply for this session
  }
  try {
    if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
      window.dispatchEvent(new CustomEvent<ReaderPrefs>(READER_PREFS_EVENT, { detail: normalized }));
    }
  } catch {
    // Non-browser environment or blocked CustomEvent
  }
}

export function resetReaderPrefs(): ReaderPrefs {
  const defaults: ReaderPrefs = { ...DEFAULT_READER_PREFS };
  saveReaderPrefs(defaults);
  return defaults;
}

export interface ReaderPalette {
  bg: string;
  fg: string;
  muted: string;
  link: string;
  /** True when the book's own colours should be replaced. */
  forceColors: boolean;
  dark: boolean;
}

/** The app's own colours, as `#rrggbb` but for the accent, for the theme that follows it. */
export interface AppColors {
  bg: string;
  fg: string;
  muted: string;
  accent: string;
}

const hexParts = (hex: string): number[] | null => {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex.trim());
  return m ? [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)] : null;
};

/** `share` of the way from one colour to another. */
export function mixHex(from: string, to: string, share: number): string {
  const a = hexParts(from);
  const b = hexParts(to);
  if (!a || !b) return from;
  return `#${a.map((v, i) => Math.round(v + (b[i] - v) * share).toString(16).padStart(2, '0')).join('')}`;
}

export const READER_PALETTES: Record<Exclude<ReaderTheme, 'auto'>, ReaderPalette> = {
  light: { bg: '#ffffff', fg: '#1a1a1c', muted: '#626267', link: '#0069dc', forceColors: false, dark: false },
  paper: { bg: '#f8f5ef', fg: '#24211e', muted: '#645d56', link: '#9a5216', forceColors: true, dark: false },
  sepia: { bg: '#f2e7d3', fg: '#3f3122', muted: '#675541', link: '#8a4b14', forceColors: true, dark: false },
  slate: { bg: '#2c2c2f', fg: '#d8d8dc', muted: '#b0b0b6', link: '#7aa7ff', forceColors: true, dark: true },
  dark: { bg: '#18181a', fg: '#d8d8dc', muted: '#9a9aa1', link: '#6ea8fe', forceColors: true, dark: true },
  black: { bg: '#000000', fg: '#c4c4c9', muted: '#838388', link: '#6ea8fe', forceColors: true, dark: true },
};

export const READER_THEMES: Array<{
  id: ReaderTheme;
  label: string;
  previewBg: string;
  previewFg: string;
}> = [
  { id: 'auto', label: 'Do app', previewBg: 'var(--bg-canvas)', previewFg: 'var(--ink-primary)' },
  { id: 'light', label: 'Original', previewBg: '#ffffff', previewFg: '#1a1a1c' },
  { id: 'paper', label: 'Papel', previewBg: '#f8f5ef', previewFg: '#24211e' },
  { id: 'sepia', label: 'Calmo', previewBg: '#f2e7d3', previewFg: '#3f3122' },
  { id: 'slate', label: 'Cinza', previewBg: '#2c2c2f', previewFg: '#d8d8dc' },
  { id: 'dark', label: 'Noite', previewBg: '#18181a', previewFg: '#d8d8dc' },
  { id: 'black', label: 'OLED', previewBg: '#000000', previewFg: '#c4c4c9' },
];

/**
 * `auto` wears the app's own colours, light or dark, so opening a book does
 * not feel like leaving the app. White text on a dark page is toned down: it
 * glares over a whole chapter.
 */
export function resolveReaderPalette(theme: ReaderTheme, appIsDark: boolean, app?: AppColors): ReaderPalette {
  if (theme !== 'auto') return READER_PALETTES[theme];
  const base = READER_PALETTES[appIsDark ? 'dark' : 'light'];
  if (!app || ![app.bg, app.fg, app.muted].every(hexParts)) return base;
  const fg = appIsDark ? mixHex(app.fg, app.bg, 0.14) : app.fg;
  return {
    ...base,
    bg: app.bg,
    fg,
    // The panels of the reader go a shade deeper than any the app has its grey on.
    muted: mixHex(app.muted, fg, 0.17),
    link: app.accent,
  };
}

/** `file`: the font's stylesheet in public/fonts, shipped with the app (scripts/vendor-fonts.mjs). */
export const READER_FONTS: Record<ReaderFont, { label: string; stack: string; file?: string }> = {
  book: { label: 'Original do livro', stack: '' },
  literata: {
    label: 'Literata',
    stack: "'Literata', Georgia, serif",
    file: 'literata',
  },
  newsreader: {
    label: 'Newsreader',
    stack: "'Newsreader', Georgia, serif",
    file: 'newsreader',
  },
  lora: {
    label: 'Lora',
    stack: "'Lora', Georgia, serif",
    file: 'lora',
  },
  charter: {
    label: 'Charter',
    stack: "'Charter', 'Bitstream Charter', 'Iowan Old Style', Georgia, serif",
  },
  palatino: {
    label: 'Palatino',
    stack: "'Palatino Linotype', 'Book Antiqua', Palatino, Georgia, serif",
  },
  inter: {
    label: 'Inter',
    stack: "'Inter', system-ui, sans-serif",
    file: 'inter',
  },
  plex: {
    label: 'IBM Plex Sans',
    stack: "'IBM Plex Sans', system-ui, sans-serif",
    file: 'ibm-plex-sans',
  },
  atkinson: {
    label: 'Atkinson',
    stack: "'Atkinson Hyperlegible', Verdana, sans-serif",
    file: 'atkinson-hyperlegible',
  },
};

/** The families the reader brings, as opposed to the ones a book embeds. */
export const READER_FACES: string[] = Object.values(READER_FONTS).flatMap((f) =>
  f.stack ? [f.stack.split(',')[0].trim().replace(/^'|'$/g, '')] : [],
);

export const READER_WIDTHS: Record<ReaderWidth, number> = {
  narrow: 600,
  medium: 720,
  wide: 900,
};

export interface FrameGeometry {
  /** Columns shown at once: 1, or 2 for a two-page spread. 0 in scroll mode. */
  columns: number;
  width: number;
  height: number;
  /** Side padding of each page, px. */
  sidePad: number;
  /** Top and bottom padding, px. */
  topPad: number;
  /** Bottom padding when it differs from the top (a phone's gesture bar). */
  bottomPad?: number;
}

/**
 * The stylesheet the reader adds after the book's own CSS. In paged mode it
 * lays the chapter out in CSS columns exactly one page (or one spread) wide,
 * so moving `scrollLeft` by the frame width turns the page.
 */
export function buildReaderCss(
  prefs: ReaderPrefs,
  palette: ReaderPalette,
  geo: FrameGeometry,
): string {
  const font = READER_FONTS[prefs.font];
  const custom = !prefs.publisherStyles;
  const paged = geo.columns > 0;
  const lh = prefs.lineHeight.toFixed(2);
  const bottomPad = geo.bottomPad ?? geo.topPad;
  const out: string[] = [];

  out.push(`
html {
  background: ${palette.bg} !important;
  color: ${palette.fg};
  -webkit-text-size-adjust: 100%;
  text-size-adjust: 100%;
  -webkit-font-smoothing: antialiased;
  -moz-osx-font-smoothing: grayscale;
  text-rendering: optimizeLegibility;
  font-kerning: normal;
  font-variant-ligatures: common-ligatures;
  ${custom ? `font-size: ${prefs.fontSize}px !important;` : ''}
}
html, body { margin: 0 !important; }
body {
  box-sizing: border-box !important;
  padding: ${geo.topPad}px ${geo.sidePad}px ${bottomPad}px !important;
  color: ${palette.fg};
  background: transparent !important;
  overflow-wrap: break-word;
  ${prefs.hyphenate ? 'hyphens: auto; -webkit-hyphens: auto; hyphenate-limit-chars: 6 3 3;' : 'hyphens: manual;'}
  ${custom ? `font-size: 1rem !important; line-height: ${lh} !important;` : ''}
  ${prefs.letterSpacing > 0 ? `letter-spacing: ${prefs.letterSpacing.toFixed(2)}em !important;` : ''}
  ${prefs.boldText ? 'font-weight: 500;' : ''}
}
a { color: inherit !important; text-decoration: none; }
a[href] { color: ${palette.link} !important; text-decoration-thickness: 1px; text-underline-offset: 2px; }
/* Titles that link back to the contents are still titles. */
h1 a[href], h2 a[href], h3 a[href], h4 a[href], h5 a[href], h6 a[href] { color: inherit !important; text-decoration: none; }
${prefs.align === 'justify' ? '' : 'p, li, blockquote { text-wrap: pretty; }\n'}h1, h2, h3, h4, h5, h6 { hyphens: manual !important; -webkit-hyphens: manual !important; text-wrap: balance; }
sup, sub { font-size: 0.72em !important; line-height: 0 !important; position: relative; vertical-align: baseline; }
sup { top: -0.4em; }
sub { bottom: -0.2em; }
img, svg, video { max-width: 100% !important; height: auto; object-fit: contain; }
img { cursor: zoom-in; }
table { max-width: 100%; }
pre { white-space: pre-wrap; }
::selection { background: color-mix(in srgb, ${palette.link} 28%, transparent); }
::highlight(pore-search) { background: #ffd54a; color: #111; }
::highlight(pore-voice) { background: color-mix(in srgb, ${palette.link} 13%, transparent); }
::highlight(pore-voice-word) { background: color-mix(in srgb, ${palette.link} 34%, transparent); }
::-webkit-scrollbar { width: 8px; }
::-webkit-scrollbar-thumb { background: color-mix(in srgb, ${palette.fg} 18%, transparent); border-radius: 4px; }
.pore-chapter-nav { margin: 1.5em 0 2.5em; display: flex; justify-content: center; text-align: center; font: 500 13.5px/1.4 system-ui, -apple-system, sans-serif; text-indent: 0; }
.pore-chapter-nav--top { margin: 0 0 2em; }
.pore-chapter-nav a { display: inline-flex; align-items: center; gap: 8px; max-width: 100%; padding: 9px 18px; border: 1px solid color-mix(in srgb, ${palette.fg} 18%, transparent); border-radius: 999px; text-decoration: none; color: ${palette.fg} !important; background: color-mix(in srgb, ${palette.fg} 4%, transparent); }
.pore-chapter-nav a:hover { background: color-mix(in srgb, ${palette.fg} 9%, transparent); }
.pore-chapter-nav-end { color: ${palette.muted}; font-size: 13px; letter-spacing: 0.02em; }
`);

  if (font.stack) {
    out.push(`
:is(body, p, div, span, li, blockquote, a, em, strong, i, b, td, th, dd, dt, cite, small, h1, h2, h3, h4, h5, h6, section, article):not([data-pore-face]) {
  font-family: ${font.stack} !important;
}`);
  }

  if (custom) {
    out.push(`
p, li, blockquote, dd, dt {
  font-size: 1rem !important;
  line-height: ${lh} !important;
  ${prefs.boldText ? 'font-weight: 500 !important;' : ''}
}
${prefs.boldText ? 'strong, b { font-weight: 700 !important; }' : ''}
p { margin-top: 0 !important; margin-bottom: ${prefs.paragraphSpacing.toFixed(2)}em !important; }
p[data-pore-space~="before"] { margin-top: ${(prefs.paragraphSpacing + 1.2).toFixed(2)}em !important; }
p[data-pore-space~="after"] { margin-bottom: ${(prefs.paragraphSpacing + 1.2).toFixed(2)}em !important; }
div, section, article, span { line-height: inherit; }
h1 { font-size: 1.55em !important; line-height: 1.25 !important; }
h2 { font-size: 1.30em !important; line-height: 1.3 !important; }
h3 { font-size: 1.14em !important; line-height: 1.35 !important; }`);
    if (prefs.align !== 'book') {
      out.push(`:is(p, li, blockquote):not([data-pore-align]) { text-align: ${prefs.align} !important; }`);
    }
  } else if (prefs.boldText) {
    out.push(`
body, p, li, blockquote { font-weight: 500; }
strong, b { font-weight: 700; }`);
  }

  if (palette.forceColors) {
    out.push(`
body *:not(a):not(svg *):not(img) { color: inherit !important; background-color: transparent !important; border-color: color-mix(in srgb, ${palette.fg} 20%, transparent) !important; }`);
  }
  if (palette.dark) {
    out.push(`img { filter: brightness(0.92); }`);
  }

  if (paged) {
    const innerHeight = Math.max(100, geo.height - geo.topPad - bottomPad);
    out.push(`
/* Sideways drags turn the page (bookTurn.ts); the browser must not claim them. */
html { height: ${geo.height}px !important; overflow: hidden !important; touch-action: pan-y; }
body {
  height: ${geo.height}px !important;
  width: ${geo.width}px !important;
  max-width: none !important;
  column-count: ${geo.columns} !important;
  column-gap: ${geo.sidePad * 2}px !important;
  column-fill: auto !important;
}
figure, img, svg, video, pre { max-height: ${innerHeight}px !important; break-inside: avoid; page-break-inside: avoid; }
h1, h2, h3, h4, h5, h6 { break-after: avoid; page-break-after: avoid; }
p { orphans: 2; widows: 2; }
[data-pore-joined] { break-before: auto !important; }
[data-pore-start] { break-before: column !important; margin-top: 0 !important; }
[data-pore-gap] { display: none !important; }
body.pore-picture { padding: 0 !important; column-count: auto !important; display: flex !important; align-items: center; justify-content: center; }
body.pore-picture * { background: transparent !important; margin: 0 !important; padding: 0 !important; border: 0 !important; }
body.pore-picture > * { width: 100%; text-align: center; }
body.pore-picture img, body.pore-picture svg { display: block; width: auto !important; height: auto !important; max-width: 100% !important; max-height: ${geo.height}px !important; margin: 0 auto !important; }
body.pore-picture svg { width: 100% !important; }`);
  } else {
    out.push(`
html { overflow-x: hidden; overflow-y: auto; }
body { max-width: ${geo.width}px; margin: 0 auto !important; }
img, svg, video { max-height: 88vh !important; }`);
  }
  return out.join('\n');
}

/** Pages a paged chapter spans, from its scroll width and the frame width. */
export function countPages(scrollWidth: number, frameWidth: number): number {
  if (frameWidth <= 0) return 1;
  return Math.max(1, Math.ceil((scrollWidth - 2) / frameWidth));
}

/** The page a saved position falls on; 1 means the last page. */
export function pageForFraction(fraction: number, pageCount: number): number {
  if (pageCount <= 1) return 0;
  if (fraction >= 1) return pageCount - 1;
  return Math.min(pageCount - 1, Math.max(0, Math.floor(fraction * pageCount + 1e-6)));
}

export function fractionForPage(page: number, pageCount: number): number {
  if (pageCount <= 1) return 0;
  return Math.min(1, Math.max(0, page / pageCount));
}
