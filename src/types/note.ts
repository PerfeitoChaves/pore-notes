import type { KeySoundPack } from '../lib/keySound/voices.ts';

export type LockSecretMode = 'pin4' | 'pin6' | 'passphrase';

export interface NoteLockPayload {
  v: 'aes-gcm' | 'fallback';
  salt: string;
  iv: string;
  ciphertext: string;
  iter?: number;
  mode?: LockSecretMode;
  hideTitle?: boolean;
  /** Ids of the files the locked text uses. Missing when a version up to 1.0.132 locked it. */
  media?: string[];
}

export type PageType =
  | 'note'
  | 'database'
  | 'flashcards'
  | 'agenda'
  | 'kanban'
  | 'matrix'
  | 'checklist'
  | 'stream'
  | 'canvas'
  | 'routine'
  | 'calendar'
  | 'book'
  | 'finances'
  | 'events'
  | 'library';

export type PageWidth = 'normal' | 'wide' | 'full';

export type CalloutKind = 'destaque' | 'info' | 'dica' | 'aviso' | 'importante';

export type PageCoverId =
  | 'pore-topography'
  | 'pore-bauhaus'
  | 'pore-waves'
  | 'pore-constellation'
  | 'pore-grid-perspective'
  | 'pore-botanical-line'
  | 'pore-zen-rings'
  | 'pore-editorial-arch'
  | 'aurora'
  | 'graphite'
  | 'paper-waves'
  | 'blueprint'
  | 'sunset'
  | 'botanical'
  | 'midnight-grid'
  | 'minimal-dots'
  | 'warm-sand'
  | 'noir';

export interface WorkspaceFolder {
  id: string;
  name: string;
  icon?: string;
  parentId: string | null;
  collapsed?: boolean;
  archived?: boolean;
  createdAt: number;
}

export interface WorkspaceCategory {
  id: string;
  name: string;
  folderId: string | null;
  collapsed?: boolean;
  createdAt: number;
}

export interface WorkspaceStructure {
  folders: WorkspaceFolder[];
  categories: WorkspaceCategory[];
}

export interface Note {
  id: string;
  title: string;
  content: string;
  pageType?: PageType;
  pageWidth?: PageWidth;
  pageTheme?: PageTheme;
  pageSheet?: SheetStyle;
  pageCover?: PageCoverId;
  pageFont?: EditorFont;
  lockedEdit?: boolean;
  pinned: boolean;
  parentId: string | null;
  folderId?: string | null;
  categoryId?: string | null;
  icon?: string;
  archived?: boolean;
  trashedAt?: number;
  lock?: NoteLockPayload;
  createdAt: number;
  updatedAt: number;
}

/** Note editing modes: "Escrever" (WYSIWYG blocks) and raw "Markdown". */
export type ViewMode = 'blocks' | 'markdown';

export type EditorFont =
  | 'figtree'
  | 'inter'
  | 'plex'
  | 'space'
  | 'jetbrains'
  | 'fira'
  | 'newsreader'
  | 'lora'
  | 'caveat';

export type ThemeMode = 'light' | 'dark';

export type ThemePreference = 'light' | 'dark' | 'system';

export type SurfaceTone =
  | 'jabuticaba'
  | 'pure'
  | 'paper'
  | 'oled'
  | 'sepia'
  | 'nord'
  | 'sage'
  | 'rose'
  | 'midnight';

export type IconAccent =
  | 'theme'
  | 'cobalt'
  | 'terracotta'
  | 'amber'
  | 'emerald'
  | 'violet'
  | 'rose'
  | 'cyan'
  | 'mono'
  | 'custom';

export type PageTheme =
  | 'light'
  | 'dark'
  | 'paper'
  | 'sepia'
  | 'oled'
  | 'nord'
  | 'sage'
  | 'rose'
  | 'midnight';

export type SheetStyle =
  | 'plain'
  | 'lined'
  | 'dotted'
  | 'grid'
  | 'legal'
  | 'cornell'
  | 'elevated'
  | 'bordered';

export type UiDensity = 'compact' | 'comfortable' | 'spacious';

export type EditorLineHeight = 'compact' | 'relaxed' | 'airy';

/**
 * fluid: spring physics (the default); calm: short fades only; snappy: the
 * same springs, stiffer; minimal: no animation.
 */
export type MotionLevel = 'fluid' | 'calm' | 'snappy' | 'minimal';

/** comet: letters grow in and the caret leaves a trail; glide: only the caret moves. */
export type TypingAnimationStyle = 'comet' | 'glide';

export type StartupView = 'last' | 'myday' | 'new';

/** Rail destinations that can be hidden from the desktop icon rail. */
export type RailItem = 'books' | 'gallery' | 'files' | 'cofre' | 'myday' | 'calendar' | 'finances' | 'events' | 'mail' | 'graph' | 'theme';

/** Full-page system screens that are not user pages. */
export type LibraryScreen = 'books' | 'gallery' | 'files' | 'cofre' | 'finances' | 'events' | 'mail';

/** What the side panel shows next to the icon rail, as in an editor's activity bar. */
export type SideView = 'pages' | 'search' | 'books';

/** Cards of the Meu Dia overview that can be hidden. */
export type MyDaySection =
  | 'overdue'
  | 'reading'
  | 'study'
  | 'agenda'
  | 'routine'
  | 'matrix'
  | 'highlights'
  | 'finances'
  | 'events'
  | 'mail';

export type HighlightColor =
  | 'amarelo'
  | 'laranja'
  | 'vermelho'
  | 'rosa'
  | 'roxo'
  | 'azul'
  | 'verde'
  | 'marrom'
  | 'cinza';

export type TextColor =
  | 'cinza'
  | 'marrom'
  | 'vermelho'
  | 'laranja'
  | 'amarelo'
  | 'verde'
  | 'azul'
  | 'roxo'
  | 'rosa';

export type UnderlineStyle = 'solido' | 'ondulado' | 'duplo' | 'tracejado' | 'grifo';

export type InlineDecoration = 'sup' | 'sub' | 'kbd' | 'caps';

export type PostitColor = 'amarelo' | 'cinza' | 'preto' | 'verde' | 'rosa' | 'azul';

export type InlineSize = 'sm' | 'md' | 'lg' | 'xl' | '2xl';

export type InlineFont = 'sans' | 'mono' | 'serif' | 'hand';

export type GifSize = 'sm' | 'md' | 'lg';

export type MediaAlignment = 'left' | 'center' | 'right';

/** `file` is any other format; its name tells how it opens. */
export type AttachmentKind = 'pdf' | 'docx' | 'excel' | 'md' | 'file';

export type TableAlignment = 'left' | 'center' | 'right';

export type SpellCheckLanguage = 'pt-BR' | 'en-US' | 'es-ES' | 'auto';

/** Where the home-screen widgets of the phone take their colours from: the phone (light or dark) or the app. */
export type WidgetColorSource = 'device' | 'app';

export interface UserPrefs {
  theme: ThemeMode;
  themePreference: ThemePreference;
  surfaceTone: SurfaceTone;
  iconAccent: IconAccent;
  widgetColors: WidgetColorSource;
  uiFont: EditorFont;
  uiDensity: UiDensity;
  font: EditorFont;
  fontSize: number;
  lineHeight: EditorLineHeight;
  defaultPageWidth: PageWidth;
  defaultSheetStyle: SheetStyle;
  viewMode: ViewMode;
  sidebarOpen: boolean;
  sidebarWidth: number;
  showTabsBar: boolean;
  wordGoal: number;
  onlineGrammar: boolean;
  spellCheck: boolean;
  spellLang: SpellCheckLanguage;
  blockExtensionsOnLockedNotes: boolean;
  dimChromeWhenTyping: boolean;
  showFormatToolbar: boolean;
  showFooterBar: boolean;
  motionLevel: MotionLevel;
  typingAnimation: boolean;
  typingAnimationStyle: TypingAnimationStyle;
  /** A sound for each key typed into a text field. Off unless the person asks for it. */
  keySound: boolean;
  keySoundPack: KeySoundPack;
  /** 0 to 100. */
  keySoundVolume: number;
  startupView: StartupView;
  autoLockMinutes: number;
  lockOnHide: boolean;
  /** Hex colour used when iconAccent is 'custom'. */
  customAccent: string;
  /** Solid menus and panels instead of frosted glass. */
  reduceTransparency: boolean;
  /** Text cursor in the accent colour instead of the ink colour. */
  caretAccent: boolean;
  /** Short names under the rail icons. */
  railLabels: boolean;
  railHidden: RailItem[];
  /** Pending-count badge on the Meu Dia rail icon. */
  railBadge: boolean;
  myDayHidden: MyDaySection[];
  sideView: SideView;
  /** Layout defaults revision already applied to these prefs (see storage.ts). */
  layoutRev: number;
}

export type SaveState = 'idle' | 'saving' | 'saved' | 'error';
