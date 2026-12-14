/**
 * How books look in the reader. One set of preferences for every book, kept
 * on this device, like the settings of an e-reader.
 */

export type ReaderTheme = 'auto' | 'light' | 'sepia' | 'dark' | 'black';
export type ReaderFont =
  | 'book'
  | 'literata'
  | 'newsreader'
  | 'lora'
  | 'inter'
  | 'plex'
  | 'atkinson';
export type ReaderLayout = 'paged' | 'spread' | 'scroll';
export type ReaderAlign = 'book' | 'left' | 'justify';
export type ReaderWidth = 'narrow' | 'medium' | 'wide';
export type RulerMode = 'off' | 'line' | 'focus';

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
};

export const READER_LIMITS = {
  fontSize: [13, 34] as const,
  lineHeight: [1.2, 2.2] as const,
  paragraphSpacing: [0, 1.6] as const,
  margin: [12, 120] as const,
  rulerLines: [1, 4] as const,
};

const STORAGE_KEY = 'pore.reader.prefs.v1';

const pick = <T extends string>(v: unknown, allowed: readonly T[], fallback: T): T =>
  allowed.includes(v as T) ? (v as T) : fallback;

const range = (v: unknown, [lo, hi]: readonly [number, number], fallback: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fallback;

export function normalizeReaderPrefs(raw: unknown): ReaderPrefs {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const d = DEFAULT_READER_PREFS;
  return {
    theme: pick(r.theme, ['auto', 'light', 'sepia', 'dark', 'black'], d.theme),
    font: pick(
      r.font,
      ['book', 'literata', 'newsreader', 'lora', 'inter', 'plex', 'atkinson'],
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
  };
}

export function loadReaderPrefs(): ReaderPrefs {
  try {
    return normalizeReaderPrefs(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null'));
  } catch {
    return DEFAULT_READER_PREFS;
  }
}

export function saveReaderPrefs(prefs: ReaderPrefs): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // storage full or blocked: the prefs still apply for this session
  }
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

export const READER_PALETTES: Record<Exclude<ReaderTheme, 'auto'>, ReaderPalette> = {
  light: { bg: '#ffffff', fg: '#1d1d1f', muted: '#86868b', link: '#2563eb', forceColors: false, dark: false },
  sepia: { bg: '#f5edda', fg: '#4a3b2a', muted: '#9a8467', link: '#8a4b14', forceColors: true, dark: false },
  dark: { bg: '#1c1c1e', fg: '#d9d9de', muted: '#8e8e93', link: '#7aa7ff', forceColors: true, dark: true },
  black: { bg: '#000000', fg: '#c7c7cc', muted: '#7c7c80', link: '#7aa7ff', forceColors: true, dark: true },
};

export function resolveReaderPalette(theme: ReaderTheme, appIsDark: boolean): ReaderPalette {
  if (theme === 'auto') return READER_PALETTES[appIsDark ? 'dark' : 'light'];
  return READER_PALETTES[theme];
}

export const READER_FONTS: Record<ReaderFont, { label: string; stack: string; google?: string }> = {
  book: { label: 'Original do livro', stack: '' },
  literata: {
    label: 'Literata',
    stack: "'Literata', Georgia, serif",
    google: 'Literata:ital,opsz,wght@0,7..72,400;0,7..72,600;1,7..72,400',
  },
  newsreader: {
    label: 'Newsreader',
    stack: "'Newsreader', Georgia, serif",
    google: 'Newsreader:ital,opsz,wght@0,6..72,400;0,6..72,600;1,6..72,400',
  },
  lora: {
    label: 'Lora',
    stack: "'Lora', Georgia, serif",
    google: 'Lora:ital,wght@0,400;0,600;1,400',
  },
  inter: {
    label: 'Inter',
    stack: "'Inter', system-ui, sans-serif",
    google: 'Inter:wght@400;600',
  },
  plex: {
    label: 'IBM Plex Sans',
    stack: "'IBM Plex Sans', system-ui, sans-serif",
    google: 'IBM+Plex+Sans:ital,wght@0,400;0,600;1,400',
  },
  atkinson: {
    label: 'Atkinson (legibilidade)',
    stack: "'Atkinson Hyperlegible', Verdana, sans-serif",
    google: 'Atkinson+Hyperlegible:ital,wght@0,400;0,700;1,400',
  },
};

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
  const out: string[] = [];

  out.push(`
html { background: ${palette.bg} !important; color: ${palette.fg}; -webkit-text-size-adjust: 100%; text-size-adjust: 100%; }
html, body { margin: 0 !important; }
body {
  box-sizing: border-box !important;
  padding: ${geo.topPad}px ${geo.sidePad}px !important;
  color: ${palette.fg};
  background: transparent !important;
  overflow-wrap: break-word;
  ${prefs.hyphenate ? 'hyphens: auto; -webkit-hyphens: auto;' : 'hyphens: manual;'}
  ${custom ? `font-size: ${prefs.fontSize}px !important; line-height: ${lh} !important;` : ''}
}
a { color: ${palette.link} !important; text-decoration-thickness: 1px; text-underline-offset: 2px; }
img, svg, video { max-width: 100% !important; height: auto; object-fit: contain; }
img { cursor: zoom-in; }
table { max-width: 100%; }
pre { white-space: pre-wrap; }
::selection { background: color-mix(in srgb, ${palette.link} 28%, transparent); }
::highlight(pore-search) { background: #ffd54a; color: #111; }
::-webkit-scrollbar { width: 8px; }
::-webkit-scrollbar-thumb { background: color-mix(in srgb, ${palette.fg} 18%, transparent); border-radius: 4px; }
.pore-chapter-end { margin: 3em 0 2em; text-align: center; font: 500 14px/1.4 system-ui, sans-serif; text-indent: 0; }
.pore-chapter-end a { display: inline-block; padding: 10px 18px; border: 1px solid color-mix(in srgb, ${palette.fg} 22%, transparent); border-radius: 999px; text-decoration: none; color: ${palette.fg} !important; }
`);

  if (font.stack) {
    out.push(`
body, p, div, span, li, blockquote, a, em, strong, i, b, td, th, dd, dt, cite, small, h1, h2, h3, h4, h5, h6, section, article {
  font-family: ${font.stack} !important;
}`);
  }

  if (custom) {
    out.push(`
p, li, blockquote, dd, dt {
  font-size: ${prefs.fontSize}px !important;
  line-height: ${lh} !important;
}
p { margin-top: 0 !important; margin-bottom: ${prefs.paragraphSpacing.toFixed(2)}em !important; }
div, section, article, span { line-height: inherit; }`);
    if (prefs.align !== 'book') {
      out.push(`p, li, blockquote { text-align: ${prefs.align} !important; }`);
    }
  }

  if (palette.forceColors) {
    out.push(`
body *:not(a):not(svg *):not(img) { color: inherit !important; background-color: transparent !important; border-color: color-mix(in srgb, ${palette.fg} 20%, transparent) !important; }`);
  }
  if (palette.dark) {
    out.push(`img { filter: brightness(0.92); }`);
  }

  if (paged) {
    const innerHeight = Math.max(100, geo.height - geo.topPad * 2);
    out.push(`
html { height: ${geo.height}px !important; overflow: hidden !important; }
body {
  height: ${geo.height}px !important;
  width: ${geo.width}px !important;
  max-width: none !important;
  column-count: ${geo.columns} !important;
  column-gap: ${geo.sidePad * 2}px !important;
  column-fill: auto !important;
}
img, svg, video { max-height: ${innerHeight}px !important; break-inside: avoid; }
h1, h2, h3, h4 { break-after: avoid; }
p { orphans: 2; widows: 2; }`);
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
