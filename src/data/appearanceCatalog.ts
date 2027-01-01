import type {
  CalloutKind,
  IconAccent,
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
  /** What stands around the page on a computer, with the icons on it. */
  frame: string;
}

export interface SurfaceThemeOption {
  id: SurfaceTone;
  label: string;
  desc: string;
  light: PaletteTokens;
  dark: PaletteTokens;
}

/**
 * Nine curated studio palettes applied globally (supporting both Claro and Escuro modes).
 */
export const SURFACE_THEME_OPTIONS: SurfaceThemeOption[] = [
  {
    id: 'jabuticaba',
    label: 'Jabuticaba',
    desc: 'Casca escura, polpa clara e o suco no destaque',
    light: {
      bg: '#fefdfe',
      sidebar: '#f7f4f7',
      ink: '#22122a',
      muted: '#5b4b62',
      accent: '#3a1842',
      border: '#ece5ed',
      codeBg: '#f5f1f6',
      deskBg: '#ece6ed',
      ruleColor: 'rgba(58, 24, 66, 0.09)',
      marginColor: 'rgba(173, 26, 114, 0.26)',
      frame: '#200c27',
    },
    dark: {
      bg: '#19111c',
      sidebar: '#1e1522',
      ink: '#f5eff6',
      muted: '#bbaac1',
      accent: '#ecdcf0',
      border: '#2d2132',
      codeBg: '#231928',
      deskBg: '#0f0912',
      ruleColor: 'rgba(245, 239, 246, 0.09)',
      marginColor: 'rgba(243, 126, 186, 0.30)',
      frame: '#0d0710',
    },
  },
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
      frame: '#0c0c0d',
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
      frame: '#050505',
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
      muted: '#4f4c47',
      accent: '#171614',
      border: '#e4e1d8',
      codeBg: '#f0eee8',
      deskBg: '#eae6dc',
      ruleColor: 'rgba(42, 36, 26, 0.08)',
      marginColor: 'rgba(198, 76, 68, 0.28)',
      frame: '#211d17',
    },
    dark: {
      bg: '#141413',
      sidebar: '#1a1917',
      ink: '#f3f1ec',
      muted: '#ada9a0',
      accent: '#f3f1ec',
      border: '#282622',
      codeBg: '#1d1c19',
      deskBg: '#0c0c0b',
      ruleColor: 'rgba(243, 241, 236, 0.08)',
      marginColor: 'rgba(224, 106, 98, 0.30)',
      frame: '#0b0a09',
    },
  },
  {
    id: 'sepia',
    label: 'Sépia',
    desc: 'Pergaminho literário clássico',
    light: {
      bg: '#f5efe2',
      sidebar: '#ece3d0',
      ink: '#392c1e',
      muted: '#53422f',
      accent: '#4a3520',
      border: '#dfd3bc',
      codeBg: '#eae0cc',
      deskBg: '#e2d6be',
      ruleColor: 'rgba(92, 68, 40, 0.10)',
      marginColor: 'rgba(176, 72, 58, 0.32)',
      frame: '#33210f',
    },
    dark: {
      bg: '#1a1510',
      sidebar: '#211b14',
      ink: '#efe4d2',
      muted: '#bca98f',
      accent: '#e8d7bc',
      border: '#32291f',
      codeBg: '#251e16',
      deskBg: '#110d0a',
      ruleColor: 'rgba(239, 228, 210, 0.09)',
      marginColor: 'rgba(218, 104, 88, 0.32)',
      frame: '#0f0a05',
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
      muted: '#3f4e63',
      accent: '#2c425e',
      border: '#dce4ee',
      codeBg: '#e8eef5',
      deskBg: '#dfe7f0',
      ruleColor: 'rgba(30, 52, 80, 0.085)',
      marginColor: 'rgba(186, 84, 96, 0.28)',
      frame: '#17233a',
    },
    dark: {
      bg: '#161b24',
      sidebar: '#1c232e',
      ink: '#e5ecf4',
      muted: '#a5b5ca',
      accent: '#dbeafe',
      border: '#283242',
      codeBg: '#202734',
      deskBg: '#0f131a',
      ruleColor: 'rgba(216, 228, 244, 0.085)',
      marginColor: 'rgba(222, 104, 118, 0.30)',
      frame: '#0a0e15',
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
      muted: '#3d5144',
      accent: '#23422e',
      border: '#d7e3da',
      codeBg: '#e6eee8',
      deskBg: '#dce7df',
      ruleColor: 'rgba(28, 56, 38, 0.085)',
      marginColor: 'rgba(196, 82, 76, 0.28)',
      frame: '#12291b',
    },
    dark: {
      bg: '#111814',
      sidebar: '#161f1a',
      ink: '#e4efe7',
      muted: '#9eb5a5',
      accent: '#d6ebe0',
      border: '#233028',
      codeBg: '#19231d',
      deskBg: '#0b100d',
      ruleColor: 'rgba(228, 239, 231, 0.08)',
      marginColor: 'rgba(220, 102, 96, 0.28)',
      frame: '#070c09',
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
      muted: '#5e444d',
      accent: '#4a2230',
      border: '#ebd8dc',
      codeBg: '#f3e7ea',
      deskBg: '#eedee2',
      ruleColor: 'rgba(74, 34, 48, 0.085)',
      marginColor: 'rgba(184, 62, 88, 0.30)',
      frame: '#34131f',
    },
    dark: {
      bg: '#191316',
      sidebar: '#21191d',
      ink: '#f6eaee',
      muted: '#bda4ad',
      accent: '#f5dbe3',
      border: '#32252b',
      codeBg: '#251c20',
      deskBg: '#100b0d',
      ruleColor: 'rgba(246, 234, 238, 0.085)',
      marginColor: 'rgba(232, 108, 132, 0.32)',
      frame: '#0e0709',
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
      muted: '#424762',
      accent: '#232852',
      border: '#d6daeb',
      codeBg: '#e4e7f3',
      deskBg: '#dcdfef',
      ruleColor: 'rgba(30, 36, 78, 0.09)',
      marginColor: 'rgba(196, 76, 98, 0.28)',
      frame: '#141a42',
    },
    dark: {
      bg: '#0c101d',
      sidebar: '#111729',
      ink: '#eaeefc',
      muted: '#9da8c9',
      accent: '#dce4ff',
      border: '#1d2640',
      codeBg: '#141b30',
      deskBg: '#070a13',
      ruleColor: 'rgba(220, 228, 255, 0.085)',
      marginColor: 'rgba(232, 102, 120, 0.32)',
      frame: '#050812',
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
      muted: '#525252',
      accent: '#000000',
      border: '#e5e5e5',
      codeBg: '#f4f4f4',
      deskBg: '#efefef',
      ruleColor: 'rgba(0, 0, 0, 0.09)',
      marginColor: 'rgba(216, 68, 68, 0.32)',
      frame: '#000000',
    },
    dark: {
      bg: '#000000',
      sidebar: '#050505',
      ink: '#ffffff',
      muted: '#a3a3a3',
      accent: '#ffffff',
      border: '#171717',
      codeBg: '#0b0b0b',
      deskBg: '#000000',
      ruleColor: 'rgba(255, 255, 255, 0.09)',
      marginColor: 'rgba(240, 104, 104, 0.34)',
      frame: '#000000',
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
    swatch: { bg: '#f5efe2', ink: '#392c1e', border: '#d8c9ae' },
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
  category: 'theme' | 'classic';
  cssBackground: string;
}

/**
 * Proprietary theme-reactive vector covers + editorial gradient covers usable completely offline.
 */
export const PAGE_COVER_OPTIONS: PageCoverOption[] = [
  {
    id: 'pore-topography',
    label: 'Topografia',
    category: 'theme',
    cssBackground:
      'radial-gradient(circle at 22% 28%, var(--icon-accent-soft), transparent 58%), radial-gradient(circle at 82% 74%, var(--icon-accent-soft), transparent 52%), linear-gradient(135deg, var(--bg-sidebar) 0%, var(--bg-canvas) 100%)',
  },
  {
    id: 'pore-bauhaus',
    label: 'Estúdio Geométrico',
    category: 'theme',
    cssBackground:
      'radial-gradient(circle at 78% 26%, var(--icon-accent-soft), transparent 54%), linear-gradient(125deg, var(--bg-sidebar) 0%, var(--bg-canvas) 60%, var(--bg-sidebar) 100%)',
  },
  {
    id: 'pore-waves',
    label: 'Ondas Harmônicas',
    category: 'theme',
    cssBackground:
      'radial-gradient(ellipse at 50% 105%, var(--icon-accent-soft), transparent 65%), linear-gradient(180deg, var(--bg-canvas) 0%, var(--bg-sidebar) 100%)',
  },
  {
    id: 'pore-constellation',
    label: 'Constelação',
    category: 'theme',
    cssBackground:
      'radial-gradient(circle at 30% 42%, var(--icon-accent-soft), transparent 50%), radial-gradient(circle at 74% 36%, var(--icon-accent-soft), transparent 46%), linear-gradient(135deg, var(--bg-sidebar) 0%, var(--bg-canvas) 100%)',
  },
  {
    id: 'pore-grid-perspective',
    label: 'Malha Arquitetônica',
    category: 'theme',
    cssBackground:
      'radial-gradient(circle at 50% 35%, var(--icon-accent-soft), transparent 60%), linear-gradient(180deg, var(--bg-sidebar) 0%, var(--bg-canvas) 100%)',
  },
  {
    id: 'pore-botanical-line',
    label: 'Traço Botânico',
    category: 'theme',
    cssBackground:
      'radial-gradient(circle at 76% 32%, var(--icon-accent-soft), transparent 56%), radial-gradient(circle at 18% 78%, var(--icon-accent-soft), transparent 50%), linear-gradient(130deg, var(--bg-canvas) 0%, var(--bg-sidebar) 100%)',
  },
  {
    id: 'pore-zen-rings',
    label: 'Anéis Zen',
    category: 'theme',
    cssBackground:
      'radial-gradient(circle at 64% 50%, var(--icon-accent-soft), transparent 55%), linear-gradient(120deg, var(--bg-sidebar) 0%, var(--bg-canvas) 100%)',
  },
  {
    id: 'pore-editorial-arch',
    label: 'Arcos Editoriais',
    category: 'theme',
    cssBackground:
      'radial-gradient(circle at 36% 80%, var(--icon-accent-soft), transparent 58%), linear-gradient(135deg, var(--bg-sidebar) 0%, var(--bg-canvas) 100%)',
  },
  {
    id: 'graphite',
    label: 'Grafite',
    category: 'classic',
    cssBackground: 'linear-gradient(120deg, #18181b 0%, #3f3f46 55%, #18181b 100%)',
  },
  {
    id: 'paper-waves',
    label: 'Papel Ondas',
    category: 'classic',
    cssBackground:
      'radial-gradient(circle at 18% 20%, rgba(168, 162, 158, 0.28), transparent 55%), linear-gradient(135deg, #f5f3ef 0%, #e7e2d8 100%)',
  },
  {
    id: 'aurora',
    label: 'Aurora',
    category: 'classic',
    cssBackground:
      'radial-gradient(circle at 15% 30%, #34d399 0%, transparent 45%), radial-gradient(circle at 85% 25%, #60a5fa 0%, transparent 50%), linear-gradient(125deg, #0f172a 0%, #1e293b 100%)',
  },
  {
    id: 'blueprint',
    label: 'Projeto',
    category: 'classic',
    cssBackground:
      'linear-gradient(to right, rgba(255,255,255,0.12) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.12) 1px, transparent 1px), linear-gradient(135deg, #1d3557 0%, #0f1e36 100%)',
  },
  {
    id: 'sunset',
    label: 'Crepúsculo',
    category: 'classic',
    cssBackground: 'linear-gradient(125deg, #f59e0b 0%, #ef4444 52%, #7c3aed 100%)',
  },
  {
    id: 'botanical',
    label: 'Botânico',
    category: 'classic',
    cssBackground:
      'radial-gradient(circle at 75% 35%, rgba(134, 239, 172, 0.35), transparent 52%), linear-gradient(135deg, #143625 0%, #244f38 100%)',
  },
  {
    id: 'midnight-grid',
    label: 'Noturno',
    category: 'classic',
    cssBackground:
      'radial-gradient(circle at 30% 40%, rgba(129, 140, 248, 0.28), transparent 55%), linear-gradient(135deg, #090d16 0%, #172038 100%)',
  },
  {
    id: 'minimal-dots',
    label: 'Pontilhado',
    category: 'classic',
    cssBackground:
      'radial-gradient(circle, rgba(120, 120, 120, 0.32) 1.4px, transparent 1.5px), linear-gradient(120deg, #eceef2 0%, #dfe3ea 100%)',
  },
  {
    id: 'warm-sand',
    label: 'Deserto',
    category: 'classic',
    cssBackground: 'linear-gradient(125deg, #e7d7c1 0%, #c9a882 55%, #8c6a4a 100%)',
  },
  {
    id: 'noir',
    label: 'Obsidiana',
    category: 'classic',
    cssBackground:
      'radial-gradient(circle at 50% 0%, rgba(255, 255, 255, 0.14), transparent 65%), linear-gradient(180deg, #050505 0%, #161616 100%)',
  },
];

export const VALID_PAGE_COVERS: ReadonlySet<PageCoverId> = new Set(
  PAGE_COVER_OPTIONS.map((c) => c.id),
);

export interface IconAccentOption {
  id: IconAccent;
  label: string;
  desc: string;
  light: string;
  dark: string;
  lightSoft: string;
  darkSoft: string;
}

/** In the order of the rainbow, after the one that follows the palette. */
export const ICON_ACCENT_OPTIONS: IconAccentOption[] = [
  {
    id: 'theme',
    label: 'Da paleta',
    desc: 'Muda junto com a paleta',
    light: '#2563eb',
    dark: '#60a5fa',
    lightSoft: 'rgba(37, 99, 235, 0.14)',
    darkSoft: 'rgba(96, 165, 250, 0.18)',
  },
  {
    id: 'terracotta',
    label: 'Terracota',
    desc: 'Vermelhão editorial quente',
    light: '#d95338',
    dark: '#f27a63',
    lightSoft: 'rgba(217, 83, 56, 0.15)',
    darkSoft: 'rgba(242, 122, 99, 0.20)',
  },
  {
    id: 'amber',
    label: 'Âmbar',
    desc: 'Ocre dourado literário',
    light: '#b45309',
    dark: '#f59e0b',
    lightSoft: 'rgba(180, 83, 9, 0.15)',
    darkSoft: 'rgba(245, 158, 11, 0.20)',
  },
  {
    id: 'emerald',
    label: 'Esmeralda',
    desc: 'Verde botânico sereno',
    light: '#15803d',
    dark: '#34d399',
    lightSoft: 'rgba(21, 128, 61, 0.15)',
    darkSoft: 'rgba(52, 211, 153, 0.20)',
  },
  {
    id: 'cyan',
    label: 'Ciano',
    desc: 'Gelo ártico cristalino',
    light: '#0284c7',
    dark: '#38bdf8',
    lightSoft: 'rgba(2, 132, 199, 0.15)',
    darkSoft: 'rgba(56, 189, 248, 0.20)',
  },
  {
    id: 'cobalt',
    label: 'Cobalto',
    desc: 'Azul estúdio de precisão',
    light: '#2563eb',
    dark: '#60a5fa',
    lightSoft: 'rgba(37, 99, 235, 0.14)',
    darkSoft: 'rgba(96, 165, 250, 0.18)',
  },
  {
    id: 'violet',
    label: 'Violeta',
    desc: 'Íris noturno vibrante',
    light: '#6d28d9',
    dark: '#a78bfa',
    lightSoft: 'rgba(109, 40, 217, 0.14)',
    darkSoft: 'rgba(167, 139, 250, 0.20)',
  },
  {
    id: 'rose',
    label: 'Rosa',
    desc: 'Framboesa quartzo suave',
    light: '#db2777',
    dark: '#f472b6',
    lightSoft: 'rgba(219, 39, 119, 0.14)',
    darkSoft: 'rgba(244, 114, 182, 0.20)',
  },
  {
    id: 'mono',
    label: 'Mono',
    desc: 'Monocromático puro sem cor extra',
    light: '#0a0a0a',
    dark: '#fafafa',
    lightSoft: 'rgba(10, 10, 10, 0.10)',
    darkSoft: 'rgba(250, 250, 250, 0.14)',
  },
];

export const VALID_ICON_ACCENTS: ReadonlySet<IconAccent> = new Set<IconAccent>([
  ...ICON_ACCENT_OPTIONS.map((x) => x.id),
  'custom',
]);

export const SURFACE_DEFAULT_ICON_ACCENT: Record<SurfaceTone, { light: string; dark: string; lightSoft: string; darkSoft: string }> = {
  jabuticaba: { light: '#ad1a72', dark: '#f37eba', lightSoft: 'rgba(173, 26, 114, 0.12)', darkSoft: 'rgba(243, 126, 186, 0.20)' },
  pure: { light: '#2563eb', dark: '#60a5fa', lightSoft: 'rgba(37, 99, 235, 0.14)', darkSoft: 'rgba(96, 165, 250, 0.18)' },
  paper: { light: '#d95338', dark: '#f27a63', lightSoft: 'rgba(217, 83, 56, 0.15)', darkSoft: 'rgba(242, 122, 99, 0.20)' },
  sepia: { light: '#b45309', dark: '#f59e0b', lightSoft: 'rgba(180, 83, 9, 0.15)', darkSoft: 'rgba(245, 158, 11, 0.20)' },
  nord: { light: '#0284c7', dark: '#38bdf8', lightSoft: 'rgba(2, 132, 199, 0.15)', darkSoft: 'rgba(56, 189, 248, 0.20)' },
  sage: { light: '#15803d', dark: '#34d399', lightSoft: 'rgba(21, 128, 61, 0.15)', darkSoft: 'rgba(52, 211, 153, 0.20)' },
  rose: { light: '#db2777', dark: '#f472b6', lightSoft: 'rgba(219, 39, 119, 0.14)', darkSoft: 'rgba(244, 114, 182, 0.20)' },
  midnight: { light: '#4f46e5', dark: '#818cf8', lightSoft: 'rgba(79, 70, 229, 0.15)', darkSoft: 'rgba(129, 140, 248, 0.20)' },
  oled: { light: '#0d9488', dark: '#2dd4bf', lightSoft: 'rgba(13, 148, 136, 0.15)', darkSoft: 'rgba(45, 212, 191, 0.20)' },
};

export function resolveIconAccentColors(
  accent: IconAccent | undefined,
  surface: SurfaceTone,
  mode: ThemeMode,
  customAccent?: string,
): { accent: string; soft: string } {
  if (accent === 'custom' && typeof customAccent === 'string') {
    const m = /^#?([0-9a-f]{6}|[0-9a-f]{3})$/i.exec(customAccent.trim());
    if (m) {
      const hex = (m[1].length === 3 ? m[1].replace(/./g, (c) => c + c) : m[1]).toLowerCase();
      const r = Number.parseInt(hex.slice(0, 2), 16);
      const g = Number.parseInt(hex.slice(2, 4), 16);
      const b = Number.parseInt(hex.slice(4, 6), 16);
      return {
        accent: `#${hex}`,
        soft: `rgba(${r}, ${g}, ${b}, ${mode === 'dark' ? 0.2 : 0.15})`,
      };
    }
  }
  if (accent && accent !== 'theme') {
    const found = ICON_ACCENT_OPTIONS.find((x) => x.id === accent);
    if (found) {
      return mode === 'dark'
        ? { accent: found.dark, soft: found.darkSoft }
        : { accent: found.light, soft: found.lightSoft };
    }
  }
  const s = SURFACE_DEFAULT_ICON_ACCENT[surface] ?? SURFACE_DEFAULT_ICON_ACCENT.pure;
  return mode === 'dark'
    ? { accent: s.dark, soft: s.darkSoft }
    : { accent: s.light, soft: s.lightSoft };
}

export const CALLOUT_KIND_OPTIONS: { id: CalloutKind; label: string; icon: string }[] = [
  { id: 'destaque', label: 'Destaque', icon: ':icon:bolt:' },
  { id: 'info', label: 'Info', icon: ':icon:info-circle:' },
  { id: 'dica', label: 'Dica', icon: ':icon:lightbulb:' },
  { id: 'aviso', label: 'Aviso', icon: ':icon:alert-triangle:' },
  { id: 'importante', label: 'Importante', icon: ':icon:pin:' },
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
