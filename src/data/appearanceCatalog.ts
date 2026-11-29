import type {
  CalloutKind,
  Note,
  PageCoverId,
  PageTheme,
  SheetStyle,
  SurfaceTone,
  ThemeMode,
} from '../types/note';

export interface PaletteTokens {
  bg: string;
  sidebar: string;
  ink: string;
  muted: string;
  accent: string;
  border: string;
  codeBg: string;
  deskBg: string;
  ruleColor: string;
  marginColor: string;
}

export interface SurfaceThemeOption {
  id: SurfaceTone;
  label: string;
  desc: string;
  light: PaletteTokens;
  dark: PaletteTokens;
}

/**
 * Eight curated studio palettes applied globally (supporting both Claro and Escuro modes).
 */
export const SURFACE_THEME_OPTIONS: SurfaceThemeOption[] = [
  {
    id: 'pure',
    label: 'Puro',
    desc: 'Monocromático neutro de estúdio',
    light: {
      bg: '#ffffff',
      sidebar: '#fafafa',
      ink: '#0a0a0a',
      muted: '#525252',
      accent: '#0a0a0a',
      border: '#eaeaea',
      codeBg: '#f5f5f5',
      deskBg: '#f2f2f2',
      ruleColor: 'rgba(10, 10, 10, 0.08)',
      marginColor: 'rgba(210, 72, 72, 0.30)',
    },
    dark: {
      bg: '#0a0a0a',
      sidebar: '#0f0f0f',
      ink: '#fafafa',
      muted: '#a3a3a3',
      accent: '#fafafa',
      border: '#1f1f1f',
      codeBg: '#141414',
      deskBg: '#050505',
      ruleColor: 'rgba(250, 250, 250, 0.08)',
      marginColor: 'rgba(232, 106, 106, 0.32)',
    },
  },
  {
    id: 'paper',
    label: 'Marfim',
    desc: 'Papel editorial quente e suave',
    light: {
      bg: '#faf9f6',
      sidebar: '#f3f1ec',
      ink: '#171614',
      muted: '#5c5952',
      accent: '#171614',
      border: '#e4e1d8',
      codeBg: '#f0eee8',
      deskBg: '#eae6dc',
      ruleColor: 'rgba(42, 36, 26, 0.08)',
      marginColor: 'rgba(198, 76, 68, 0.28)',
    },
    dark: {
      bg: '#141413',
      sidebar: '#1a1917',
      ink: '#f3f1ec',
      muted: '#a6a29a',
      accent: '#f3f1ec',
      border: '#282622',
      codeBg: '#1d1c19',
      deskBg: '#0c0c0b',
      ruleColor: 'rgba(243, 241, 236, 0.08)',
      marginColor: 'rgba(224, 106, 98, 0.30)',
    },
  },
  {
    id: 'sepia',
    label: 'Sépia',
    desc: 'Pergaminho literário clássico',
    light: {
      bg: '#f5efe2',
      sidebar: '#ece3d0',
      ink: '#3a2d1f',
      muted: '#6e5c48',
      accent: '#4a3520',
      border: '#dfd3bc',
      codeBg: '#eae0cc',
      deskBg: '#e2d6be',
      ruleColor: 'rgba(92, 68, 40, 0.10)',
      marginColor: 'rgba(176, 72, 58, 0.32)',
    },
    dark: {
      bg: '#1a1510',
      sidebar: '#211b14',
      ink: '#efe4d2',
      muted: '#b3a188',
      accent: '#e8d7bc',
      border: '#32291f',
      codeBg: '#251e16',
      deskBg: '#110d0a',
      ruleColor: 'rgba(239, 228, 210, 0.09)',
      marginColor: 'rgba(218, 104, 88, 0.32)',
    },
  },
  {
    id: 'nord',
    label: 'Ártico',
    desc: 'Ardósia fria de inspiração nórdica',
    light: {
      bg: '#f4f7fa',
      sidebar: '#eaf0f6',
      ink: '#1e293b',
      muted: '#55657a',
      accent: '#2c425e',
      border: '#dce4ee',
      codeBg: '#e8eef5',
      deskBg: '#dfe7f0',
      ruleColor: 'rgba(30, 52, 80, 0.085)',
      marginColor: 'rgba(186, 84, 96, 0.28)',
    },
    dark: {
      bg: '#161b24',
      sidebar: '#1c232e',
      ink: '#e5ecf4',
      muted: '#94a3b8',
      accent: '#dbeafe',
      border: '#283242',
      codeBg: '#202734',
      deskBg: '#0f131a',
      ruleColor: 'rgba(216, 228, 244, 0.085)',
      marginColor: 'rgba(222, 104, 118, 0.30)',
    },
  },
  {
    id: 'sage',
    label: 'Sálvia',
    desc: 'Verde botânico sereno para leitura',
    light: {
      bg: '#f3f7f4',
      sidebar: '#e8f0ea',
      ink: '#1c2b21',
      muted: '#53685a',
      accent: '#23422e',
      border: '#d7e3da',
      codeBg: '#e6eee8',
      deskBg: '#dce7df',
      ruleColor: 'rgba(28, 56, 38, 0.085)',
      marginColor: 'rgba(196, 82, 76, 0.28)',
    },
    dark: {
      bg: '#111814',
      sidebar: '#161f1a',
      ink: '#e4efe7',
      muted: '#93a89a',
      accent: '#d6ebe0',
      border: '#233028',
      codeBg: '#19231d',
      deskBg: '#0b100d',
      ruleColor: 'rgba(228, 239, 231, 0.08)',
      marginColor: 'rgba(220, 102, 96, 0.28)',
    },
  },
  {
    id: 'rose',
    label: 'Rosé',
    desc: 'Quartzo suave e tinta ameixa',
    light: {
      bg: '#fbf5f6',
      sidebar: '#f5ebed',
      ink: '#2d1c22',
      muted: '#735660',
      accent: '#4a2230',
      border: '#ebd8dc',
      codeBg: '#f3e7ea',
      deskBg: '#eedee2',
      ruleColor: 'rgba(74, 34, 48, 0.085)',
      marginColor: 'rgba(184, 62, 88, 0.30)',
    },
    dark: {
      bg: '#191316',
      sidebar: '#21191d',
      ink: '#f6eaee',
      muted: '#b49ba4',
      accent: '#f5dbe3',
      border: '#32252b',
      codeBg: '#251c20',
      deskBg: '#100b0d',
      ruleColor: 'rgba(246, 234, 238, 0.085)',
      marginColor: 'rgba(232, 108, 132, 0.32)',
    },
  },
  {
    id: 'midnight',
    label: 'Meia-noite',
    desc: 'Índigo profundo para foco noturno',
    light: {
      bg: '#f2f3f9',
      sidebar: '#e7e9f4',
      ink: '#181b30',
      muted: '#535875',
      accent: '#232852',
      border: '#d6daeb',
      codeBg: '#e4e7f3',
      deskBg: '#dcdfef',
      ruleColor: 'rgba(30, 36, 78, 0.09)',
      marginColor: 'rgba(196, 76, 98, 0.28)',
    },
    dark: {
      bg: '#0c101d',
      sidebar: '#111729',
      ink: '#eaeefc',
      muted: '#8e97b8',
      accent: '#dce4ff',
      border: '#1d2640',
      codeBg: '#141b30',
      deskBg: '#070a13',
      ruleColor: 'rgba(220, 228, 255, 0.085)',
      marginColor: 'rgba(232, 102, 120, 0.32)',
    },
  },
  {
    id: 'oled',
    label: 'OLED',
    desc: 'Contraste absoluto e preto puro',
    light: {
      bg: '#ffffff',
      sidebar: '#ffffff',
      ink: '#000000',
      muted: '#4a4a4a',
      accent: '#000000',
      border: '#e5e5e5',
      codeBg: '#f4f4f4',
      deskBg: '#efefef',
      ruleColor: 'rgba(0, 0, 0, 0.09)',
      marginColor: 'rgba(216, 68, 68, 0.32)',
    },
    dark: {
      bg: '#000000',
      sidebar: '#050505',
      ink: '#ffffff',
      muted: '#9a9a9a',
      accent: '#ffffff',
      border: '#171717',
      codeBg: '#0b0b0b',
      deskBg: '#000000',
      ruleColor: 'rgba(255, 255, 255, 0.09)',
      marginColor: 'rgba(240, 104, 104, 0.34)',
    },
  },
];

export interface PageThemeOption {
  id: 'system' | PageTheme;
  label: string;
  desc: string;
  polarity?: ThemeMode;
  swatch?: { bg: string; ink: string; border: string };
}

/**
 * Per-page theme options (follow workspace OR override with one of 9 curated themes).
 */
export const PAGE_THEME_OPTIONS: PageThemeOption[] = [
  { id: 'system', label: 'Espaço', desc: 'Segue o tema global do aplicativo' },
  {
    id: 'light',
    label: 'Claro',
    desc: 'Branco puro iluminado',
    polarity: 'light',
    swatch: { bg: '#ffffff', ink: '#0a0a0a', border: '#dcdcdc' },
  },
  {
    id: 'paper',
    label: 'Marfim',
    desc: 'Papel quente editorial',
    polarity: 'light',
    swatch: { bg: '#faf9f6', ink: '#171614', border: '#dcd7ca' },
  },
  {
    id: 'sepia',
    label: 'Sépia',
    desc: 'Pergaminho literário clássico',
    polarity: 'light',
    swatch: { bg: '#f5efe2', ink: '#3a2d1f', border: '#d8c9ae' },
  },
  {
    id: 'sage',
    label: 'Sálvia',
    desc: 'Folha botânica suave',
    polarity: 'light',
    swatch: { bg: '#f3f7f4', ink: '#1c2b21', border: '#cde0d2' },
  },
  {
    id: 'nord',
    label: 'Ártico',
    desc: 'Ardósia clara limpa',
    polarity: 'light',
    swatch: { bg: '#f4f7fa', ink: '#1e293b', border: '#d0dce9' },
  },
  {
    id: 'rose',
    label: 'Rosé',
    desc: 'Quartzo suave',
    polarity: 'light',
    swatch: { bg: '#fbf5f6', ink: '#2d1c22', border: '#e7ced3' },
  },
  {
    id: 'dark',
    label: 'Escuro',
    desc: 'Grafite fosco monocromático',
    polarity: 'dark',
    swatch: { bg: '#0a0a0a', ink: '#fafafa', border: '#2e2e2e' },
  },
  {
    id: 'midnight',
    label: 'Meia-noite',
    desc: 'Índigo profundo noturno',
    polarity: 'dark',
    swatch: { bg: '#0c101d', ink: '#eaeefc', border: '#232f52' },
  },
  {
    id: 'oled',
    label: 'OLED',
    desc: 'Preto absoluto de alto contraste',
    polarity: 'dark',
    swatch: { bg: '#000000', ink: '#ffffff', border: '#383838' },
  },
];

export interface SheetStyleOption {
  id: SheetStyle;
  label: string;
  desc: string;
}

/**
 * Eight tactile paper/sheet styles applicable globally or per page.
 */
export const SHEET_STYLE_OPTIONS: SheetStyleOption[] = [
  { id: 'plain', label: 'Lisa', desc: 'Superfície limpa sem pauta' },
  { id: 'lined', label: 'Pautada', desc: 'Linhas horizontais de caderno' },
  { id: 'dotted', label: 'Pontilhada', desc: 'Grade de pontos estilo Bullet Journal' },
  { id: 'grid', label: 'Quadriculada', desc: 'Malha técnica milimetrada' },
  { id: 'legal', label: 'Universitária', desc: 'Pauta horizontal com margem vertical' },
  { id: 'cornell', label: 'Cornell', desc: 'Coluna de tópicos à esquerda e pauta de estudo' },
  { id: 'elevated', label: 'Folha A4', desc: 'Folha física destacada sobre a mesa' },
  { id: 'bordered', label: 'Editorial', desc: 'Moldura dupla fina de monografia' },
];

export const VALID_SURFACE_TONES: ReadonlySet<SurfaceTone> = new Set(
  SURFACE_THEME_OPTIONS.map((t) => t.id),
);

export const VALID_PAGE_THEMES: ReadonlySet<PageTheme> = new Set(
  PAGE_THEME_OPTIONS.filter((t): t is PageThemeOption & { id: PageTheme } => t.id !== 'system').map(
    (t) => t.id,
  ),
);

export const VALID_SHEET_STYLES: ReadonlySet<SheetStyle> = new Set(
  SHEET_STYLE_OPTIONS.map((s) => s.id),
);

export interface PageCoverOption {
  id: PageCoverId;
  label: string;
  cssBackground: string;
}

/**
 * Editorial gradient & geometric covers usable completely offline.
 */
export const PAGE_COVER_OPTIONS: PageCoverOption[] = [
  {
    id: 'graphite',
    label: 'Grafite',
    cssBackground: 'linear-gradient(120deg, #18181b 0%, #3f3f46 55%, #18181b 100%)',
  },
  {
    id: 'paper-waves',
    label: 'Papel Ondas',
    cssBackground:
      'radial-gradient(circle at 18% 20%, rgba(168, 162, 158, 0.28), transparent 55%), linear-gradient(135deg, #f5f3ef 0%, #e7e2d8 100%)',
  },
  {
    id: 'aurora',
    label: 'Aurora',
    cssBackground:
      'radial-gradient(circle at 15% 30%, #34d399 0%, transparent 45%), radial-gradient(circle at 85% 25%, #60a5fa 0%, transparent 50%), linear-gradient(125deg, #0f172a 0%, #1e293b 100%)',
  },
  {
    id: 'blueprint',
    label: 'Projeto',
    cssBackground:
      'linear-gradient(to right, rgba(255,255,255,0.12) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.12) 1px, transparent 1px), linear-gradient(135deg, #1d3557 0%, #0f1e36 100%)',
  },
  {
    id: 'sunset',
    label: 'Crepúsculo',
    cssBackground: 'linear-gradient(125deg, #f59e0b 0%, #ef4444 52%, #7c3aed 100%)',
  },
  {
    id: 'botanical',
    label: 'Botânico',
    cssBackground:
      'radial-gradient(circle at 75% 35%, rgba(134, 239, 172, 0.35), transparent 52%), linear-gradient(135deg, #143625 0%, #244f38 100%)',
  },
  {
    id: 'midnight-grid',
    label: 'Noturno',
    cssBackground:
      'radial-gradient(circle at 30% 40%, rgba(129, 140, 248, 0.28), transparent 55%), linear-gradient(135deg, #090d16 0%, #172038 100%)',
  },
  {
    id: 'minimal-dots',
    label: 'Pontilhado',
    cssBackground:
      'radial-gradient(circle, rgba(120, 120, 120, 0.32) 1.4px, transparent 1.5px), linear-gradient(120deg, #eceef2 0%, #dfe3ea 100%)',
  },
  {
    id: 'warm-sand',
    label: 'Deserto',
    cssBackground: 'linear-gradient(125deg, #e7d7c1 0%, #c9a882 55%, #8c6a4a 100%)',
  },
  {
    id: 'noir',
    label: 'Obsidiana',
    cssBackground:
      'radial-gradient(circle at 50% 0%, rgba(255, 255, 255, 0.14), transparent 65%), linear-gradient(180deg, #050505 0%, #161616 100%)',
  },
];

export const VALID_PAGE_COVERS: ReadonlySet<PageCoverId> = new Set(
  PAGE_COVER_OPTIONS.map((c) => c.id),
);

export const CALLOUT_KIND_OPTIONS: { id: CalloutKind; label: string; icon: string }[] = [
  { id: 'destaque', label: 'Destaque', icon: '⚡' },
  { id: 'info', label: 'Info', icon: 'ℹ️' },
  { id: 'dica', label: 'Dica', icon: '💡' },
  { id: 'aviso', label: 'Aviso', icon: '⚠️' },
  { id: 'importante', label: 'Importante', icon: '📌' },
];

export const VALID_CALLOUT_KINDS: ReadonlySet<CalloutKind> = new Set(
  CALLOUT_KIND_OPTIONS.map((k) => k.id),
);

/**
 * Resolves whether a given page theme acts as dark or light for caret/overlay/HTML export.
 */
export function resolveEffectiveThemePolarity(
  pageTheme: PageTheme | undefined,
  globalTheme: ThemeMode,
): ThemeMode {
  if (!pageTheme) return globalTheme;
  const found = PAGE_THEME_OPTIONS.find((item) => item.id === pageTheme);
  return found?.polarity ?? globalTheme;
}

const SURFACE_MAP = new Map<SurfaceTone, SurfaceThemeOption>(
  SURFACE_THEME_OPTIONS.map((opt) => [opt.id, opt]),
);

/**
 * Computes concrete palette colors and sheet style for standalone HTML exports.
 */
export function resolveShareAppearance(
  note: Note,
  globalTheme: ThemeMode,
  globalSurface: SurfaceTone = 'pure',
  globalSheet: SheetStyle = 'plain',
): PaletteTokens & { colorScheme: ThemeMode; sheet: SheetStyle } {
  const colorScheme = resolveEffectiveThemePolarity(note.pageTheme, globalTheme);
  let paletteKey: SurfaceTone = globalSurface;

  if (note.pageTheme === 'light' || note.pageTheme === 'dark') {
    paletteKey = 'pure';
  } else if (note.pageTheme) {
    paletteKey = note.pageTheme;
  }

  const opt = SURFACE_MAP.get(paletteKey) ?? SURFACE_THEME_OPTIONS[0];
  const tokens = colorScheme === 'dark' ? opt.dark : opt.light;
  return {
    ...tokens,
    colorScheme,
    sheet: note.pageSheet ?? globalSheet,
  };
}
