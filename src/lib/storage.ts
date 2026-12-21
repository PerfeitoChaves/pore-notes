import {
  VALID_ICON_ACCENTS,
  VALID_PAGE_COVERS,
  VALID_PAGE_THEMES,
  VALID_SHEET_STYLES,
  VALID_SURFACE_TONES,
} from '../data/appearanceCatalog';
import { createSeedNotes, createSeedWorkspace } from '../data/seedNotes';
import type {
  EditorFont,
  EditorLineHeight,
  IconAccent,
  LockSecretMode,
  MotionLevel,
  MyDaySection,
  Note,
  NoteLockPayload,
  PageCoverId,
  PageTheme,
  PageType,
  PageWidth,
  RailItem,
  SideView,
  SheetStyle,
  SpellCheckLanguage,
  StartupView,
  SurfaceTone,
  ThemeMode,
  ThemePreference,
  TypingAnimationStyle,
  UiDensity,
  UserPrefs,
  ViewMode,
  WorkspaceCategory,
  WorkspaceFolder,
  WorkspaceStructure,
} from '../types/note';
import { parsePromptHeader } from './markdown';
import {
  VALID_PAGE_TYPES,
  createDefaultPageContent,
  exportPageToMarkdown,
  getNotePageType,
  getNoteSearchableText,
  parseChecklistData,
  parseKanbanData,
} from './pageTypes';
import { hasRecord, readRecord, writeRecord } from './persistence';
export { getPlainExcerpt } from './plainExcerpt';

export const PREFS_STORAGE_KEY = 'pore.prefs.v1';

/**
 * Bumped when the app's layout defaults change in a way existing users should
 * get once. Rev 1, the calm note page: the fixed formatting toolbar is off
 * (the selection toolbar and the "/" menu cover it); Settings turns it back on.
 */
const LAYOUT_REV = 1;

const DEFAULT_PREFS: UserPrefs = {
  theme: 'light',
  themePreference: 'light',
  surfaceTone: 'pure',
  iconAccent: 'theme',
  uiFont: 'inter',
  uiDensity: 'comfortable',
  font: 'inter',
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
  startupView: 'last',
  autoLockMinutes: 15,
  lockOnHide: false,
  customAccent: '#7c3aed',
  contrast: 'normal',
  reduceTransparency: false,
  caretAccent: false,
  railLabels: false,
  railHidden: [],
  railBadge: true,
  myDayHidden: [],
  sideView: 'pages',
  layoutRev: LAYOUT_REV,
};

const VALID_RAIL_ITEMS: ReadonlySet<RailItem> = new Set<RailItem>([
  'books', 'gallery', 'files', 'myday', 'calendar', 'graph', 'theme',
]);
const VALID_SIDE_VIEWS: ReadonlySet<SideView> = new Set<SideView>(['pages', 'search', 'books']);
const VALID_MY_DAY_SECTIONS: ReadonlySet<MyDaySection> = new Set<MyDaySection>([
  'overdue', 'reading', 'study', 'agenda', 'routine', 'matrix', 'highlights',
]);

/** Keeps only known, unique entries of a string list. */
function pickList<T extends string>(val: unknown, valid: ReadonlySet<T>): T[] {
  if (!Array.isArray(val)) return [];
  return [...new Set(val.filter((x): x is T => typeof x === 'string' && valid.has(x as T)))];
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

/**
 * Reads a settings file written by `serializePrefs` (or a full backup's
 * `prefs` object). Unknown keys are dropped and bad values fall back to
 * defaults, so a file from an older or newer version still loads.
 */
export function parsePrefsJson(text: string): UserPrefs | null {
  try {
    const parsed = JSON.parse(text) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    const obj = parsed as Record<string, unknown>;
    const raw =
      obj.prefs && typeof obj.prefs === 'object' && !Array.isArray(obj.prefs)
        ? (obj.prefs as Record<string, unknown>)
        : obj;
    return normalizeUserPrefs(raw);
  } catch {
    return null;
  }
}

export function serializePrefs(prefs: UserPrefs): string {
  return JSON.stringify({ app: 'pore.', kind: 'settings', version: 1, prefs }, null, 2);
}

export function resolveSystemTheme(): ThemeMode {
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  return 'light';
}

const VALID_FONTS = new Set<EditorFont>([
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
const VALID_VIEW_MODES = new Set<ViewMode>(['blocks', 'markdown']);

const VALID_LOCK_MODES = new Set<LockSecretMode>(['pin4', 'pin6', 'passphrase']);

const VALID_PAGE_WIDTHS = new Set<PageWidth>(['normal', 'wide', 'full']);

function normalizeLock(raw: unknown): NoteLockPayload | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const candidate = raw as Record<string, unknown>;
  if (
    (candidate.v === 'aes-gcm' || candidate.v === 'fallback') &&
    typeof candidate.salt === 'string' &&
    typeof candidate.iv === 'string' &&
    typeof candidate.ciphertext === 'string'
  ) {
    const mode =
      typeof candidate.mode === 'string' && VALID_LOCK_MODES.has(candidate.mode as LockSecretMode)
        ? (candidate.mode as LockSecretMode)
        : undefined;
    const iter =
      typeof candidate.iter === 'number' && Number.isFinite(candidate.iter) && candidate.iter > 0
        ? candidate.iter
        : undefined;
    const hideTitle = Boolean(candidate.hideTitle);
    return {
      v: candidate.v,
      salt: candidate.salt,
      iv: candidate.iv,
      ciphertext: candidate.ciphertext,
      ...(iter !== undefined ? { iter } : {}),
      ...(mode !== undefined ? { mode } : {}),
      ...(hideTitle ? { hideTitle: true } : {}),
    };
  }
  return undefined;
}

/** Pages from the removed web browser become plain notes: source URL + saved reading text. */
function legacyBrowserContentToMarkdown(raw: string): string {
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const url = typeof parsed.currentUrl === 'string' ? parsed.currentUrl.trim() : '';
    const body = typeof parsed.cachedMarkdown === 'string' ? parsed.cachedMarkdown.trim() : '';
    const bookmarks = Array.isArray(parsed.bookmarks)
      ? parsed.bookmarks
          .map((b) => (b && typeof b === 'object' ? (b as Record<string, unknown>) : null))
          .filter((b): b is Record<string, unknown> => Boolean(b) && typeof b?.url === 'string')
          .map((b) => `- [${String(b.title || b.url).replace(/[[\]]/g, '')}](${String(b.url)})`)
      : [];
    return [
      url ? `> Fonte: ${url}` : '',
      body,
      bookmarks.length ? `## Favoritos\n\n${bookmarks.join('\n')}` : '',
    ]
      .filter(Boolean)
      .join('\n\n');
  } catch {
    return raw;
  }
}

export function normalizeNote(item: unknown): Note | null {
  if (!item || typeof item !== 'object') return null;
  const candidate = item as Record<string, unknown>;
  if (
    typeof candidate.id !== 'string' ||
    typeof candidate.title !== 'string' ||
    typeof candidate.content !== 'string' ||
    typeof candidate.pinned !== 'boolean' ||
    typeof candidate.createdAt !== 'number' ||
    typeof candidate.updatedAt !== 'number'
  ) {
    return null;
  }

  const lock = normalizeLock(candidate.lock);
  const pageType: PageType =
    typeof candidate.pageType === 'string' &&
    VALID_PAGE_TYPES.has(candidate.pageType as PageType)
      ? (candidate.pageType as PageType)
      : 'note';
  const trashedAt =
    typeof candidate.trashedAt === 'number' && Number.isFinite(candidate.trashedAt)
      ? candidate.trashedAt
      : undefined;
  const pageWidth =
    typeof candidate.pageWidth === 'string' && VALID_PAGE_WIDTHS.has(candidate.pageWidth as PageWidth)
      ? (candidate.pageWidth as PageWidth)
      : undefined;
  const pageTheme =
    typeof candidate.pageTheme === 'string' && VALID_PAGE_THEMES.has(candidate.pageTheme as PageTheme)
      ? (candidate.pageTheme as PageTheme)
      : undefined;
  const pageSheet =
    typeof candidate.pageSheet === 'string' && VALID_SHEET_STYLES.has(candidate.pageSheet as SheetStyle)
      ? (candidate.pageSheet as SheetStyle)
      : undefined;
  const pageCover =
    typeof candidate.pageCover === 'string' && VALID_PAGE_COVERS.has(candidate.pageCover as PageCoverId)
      ? (candidate.pageCover as PageCoverId)
      : undefined;
  const pageFont =
    typeof candidate.pageFont === 'string' && VALID_FONTS.has(candidate.pageFont as EditorFont)
      ? (candidate.pageFont as EditorFont)
      : undefined;
  const lockedEdit = Boolean(candidate.lockedEdit);
  const content =
    candidate.pageType === 'browser'
      ? legacyBrowserContentToMarkdown(candidate.content)
      : candidate.content;

  return {
    id: candidate.id,
    title: lock?.hideTitle ? '' : candidate.title,
    content: lock ? '' : content,
    pageType,
    ...(pageWidth !== undefined ? { pageWidth } : {}),
    ...(pageTheme !== undefined ? { pageTheme } : {}),
    ...(pageSheet !== undefined ? { pageSheet } : {}),
    ...(pageCover !== undefined ? { pageCover } : {}),
    ...(pageFont !== undefined ? { pageFont } : {}),
    ...(lockedEdit ? { lockedEdit: true } : {}),
    pinned: candidate.pinned,
    parentId: typeof candidate.parentId === 'string' ? candidate.parentId : null,
    folderId: typeof candidate.folderId === 'string' ? candidate.folderId : null,
    categoryId: typeof candidate.categoryId === 'string' ? candidate.categoryId : null,
    icon: lock?.hideTitle
      ? undefined
      : typeof candidate.icon === 'string'
        ? candidate.icon
        : undefined,
    archived: Boolean(candidate.archived),
    ...(trashedAt !== undefined ? { trashedAt } : {}),
    lock,
    createdAt: candidate.createdAt,
    updatedAt: candidate.updatedAt,
  };
}

/**
 * Returns the notes loaded by `initPersistence()`. Seeds the sample workspace only when
 * nothing has ever been saved.
 */
export function loadNotes(): Note[] {
  try {
    if (!hasRecord('notes')) {
      const seed = createSeedWorkspace();
      void saveNotes(seed.notes);
      if (!hasRecord('workspace')) {
        void saveWorkspaceStructure(seed.structure);
      }
      return seed.notes;
    }
    const parsed = readRecord('notes');
    if (!Array.isArray(parsed)) {
      return [];
    }
    return parsed.map(normalizeNote).filter((n): n is Note => n !== null);
  } catch {
    return createSeedNotes();
  }
}

/**
 * Persists notes (IndexedDB, or localStorage where IndexedDB is unavailable).
 * Resolves true once stored; false if the browser refused the write (e.g. quota).
 */
export function saveNotes(notes: Note[], options?: { urgent?: boolean }): Promise<boolean> {
  return writeRecord('notes', notes, options);
}

function normalizeFolder(item: unknown): WorkspaceFolder | null {
  if (!item || typeof item !== 'object') return null;
  const candidate = item as Record<string, unknown>;
  if (typeof candidate.id !== 'string' || typeof candidate.name !== 'string') {
    return null;
  }
  const name = candidate.name.trim();
  if (!name) return null;
  return {
    id: candidate.id,
    name,
    icon: typeof candidate.icon === 'string' ? candidate.icon : undefined,
    parentId: typeof candidate.parentId === 'string' ? candidate.parentId : null,
    collapsed: Boolean(candidate.collapsed),
    archived: Boolean(candidate.archived),
    createdAt: typeof candidate.createdAt === 'number' ? candidate.createdAt : Date.now(),
  };
}

function normalizeCategory(item: unknown): WorkspaceCategory | null {
  if (!item || typeof item !== 'object') return null;
  const candidate = item as Record<string, unknown>;
  if (typeof candidate.id !== 'string' || typeof candidate.name !== 'string') {
    return null;
  }
  const name = candidate.name.trim();
  if (!name) return null;
  return {
    id: candidate.id,
    name,
    folderId: typeof candidate.folderId === 'string' ? candidate.folderId : null,
    collapsed: Boolean(candidate.collapsed),
    createdAt: typeof candidate.createdAt === 'number' ? candidate.createdAt : Date.now(),
  };
}

/**
 * Loads persisted workspace folders and categories safely without altering existing user notes.
 */
export function loadWorkspaceStructure(): WorkspaceStructure {
  try {
    if (!hasRecord('workspace')) {
      if (!hasRecord('notes')) {
        const seed = createSeedWorkspace();
        void saveWorkspaceStructure(seed.structure);
        return seed.structure;
      }
      return { folders: [], categories: [] };
    }
    return normalizeWorkspaceStructure(readRecord('workspace')) ?? { folders: [], categories: [] };
  } catch {
    return { folders: [], categories: [] };
  }
}

/** Validates folders/categories from storage, a backup or the cloud. */
export function normalizeWorkspaceStructure(raw: unknown): WorkspaceStructure | null {
  try {
    if (!raw || typeof raw !== 'object') return null;
    const parsed = raw as Record<string, unknown>;
    const folders = Array.isArray(parsed?.folders)
      ? parsed.folders.map(normalizeFolder).filter((f): f is WorkspaceFolder => f !== null)
      : [];
    const folderIds = new Set(folders.map((f) => f.id));
    const safeFolders = folders.map((f) => ({
      ...f,
      parentId: f.parentId && folderIds.has(f.parentId) && f.parentId !== f.id ? f.parentId : null,
    }));
    const categories = Array.isArray(parsed?.categories)
      ? parsed.categories
          .map(normalizeCategory)
          .filter((c): c is WorkspaceCategory => c !== null)
          .map((c) => ({
            ...c,
            folderId: c.folderId && folderIds.has(c.folderId) ? c.folderId : null,
          }))
      : [];
    return { folders: safeFolders, categories };
  } catch {
    return { folders: [], categories: [] };
  }
}

/**
 * Persists workspace folders and categories. Resolves true once stored.
 */
export function saveWorkspaceStructure(
  structure: WorkspaceStructure,
  options?: { urgent?: boolean },
): Promise<boolean> {
  return writeRecord('workspace', structure, options);
}

const BACKUP_STATE_KEY = 'pore.backup.v1';
const DAY_MS = 24 * 60 * 60 * 1000;

interface BackupState {
  lastExportAt: number | null;
  /** When reminder tracking started; stands in for the last export until the first one. */
  since: number;
}

function readBackupState(): BackupState {
  try {
    const parsed = JSON.parse(localStorage.getItem(BACKUP_STATE_KEY) ?? 'null') as
      | Partial<BackupState>
      | null;
    if (parsed && typeof parsed.since === 'number') {
      return {
        since: parsed.since,
        lastExportAt: typeof parsed.lastExportAt === 'number' ? parsed.lastExportAt : null,
      };
    }
  } catch {
    // Fall through to a fresh state
  }
  const fresh: BackupState = { lastExportAt: null, since: Date.now() };
  try {
    localStorage.setItem(BACKUP_STATE_KEY, JSON.stringify(fresh));
  } catch {
    // Ignore storage errors
  }
  return fresh;
}

/** Whole days since the last backup export (or since tracking started, if never exported). */
export function getDaysSinceBackup(): number {
  const state = readBackupState();
  return Math.floor((Date.now() - (state.lastExportAt ?? state.since)) / DAY_MS);
}

export function markBackupExported(): void {
  try {
    const state = readBackupState();
    localStorage.setItem(
      BACKUP_STATE_KEY,
      JSON.stringify({ ...state, lastExportAt: Date.now() } satisfies BackupState),
    );
  } catch {
    // Ignore storage errors
  }
}

export function createFolder(
  name: string,
  parentId: string | null = null,
  icon?: string,
): WorkspaceFolder {
  const now = Date.now();
  const id =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? `wsf_${crypto.randomUUID().slice(0, 8)}`
      : `wsf_${now}_${Math.random().toString(36).slice(2, 6)}`;
  return {
    id,
    name: name.trim() || 'Nova pasta',
    icon,
    parentId,
    collapsed: false,
    archived: false,
    createdAt: now,
  };
}

export function createCategory(
  name: string,
  folderId: string | null = null,
): WorkspaceCategory {
  const now = Date.now();
  const id =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? `wsc_${crypto.randomUUID().slice(0, 8)}`
      : `wsc_${now}_${Math.random().toString(36).slice(2, 6)}`;
  return {
    id,
    name: name.trim() || 'Nova categoria',
    folderId,
    collapsed: false,
    createdAt: now,
  };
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

const VALID_AUTO_LOCK_MINUTES = new Set([0, 5, 15, 30]);
const VALID_UI_DENSITIES = new Set<UiDensity>(['compact', 'comfortable', 'spacious']);
const VALID_LINE_HEIGHTS = new Set<EditorLineHeight>(['compact', 'relaxed', 'airy']);
const VALID_MOTION_LEVELS = new Set<MotionLevel>(['fluid', 'snappy', 'minimal']);
const VALID_TYPING_STYLES = new Set<TypingAnimationStyle>(['comet', 'glide']);
const VALID_STARTUP_VIEWS = new Set<StartupView>(['last', 'myday', 'new']);
const VALID_SPELL_LANGS = new Set<SpellCheckLanguage>(['pt-BR', 'en-US', 'es-ES', 'auto']);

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

function normalizeUserPrefs(raw: Record<string, unknown>): UserPrefs {
  const layoutRev = typeof raw.layoutRev === 'number' ? raw.layoutRev : 0;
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
      layoutRev >= 1 && typeof raw.showFormatToolbar === 'boolean'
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
    startupView:
      typeof raw.startupView === 'string' && VALID_STARTUP_VIEWS.has(raw.startupView as StartupView)
        ? (raw.startupView as StartupView)
        : DEFAULT_PREFS.startupView,
    autoLockMinutes: normalizeAutoLockMinutes(raw.autoLockMinutes),
    lockOnHide: Boolean(raw.lockOnHide),
    customAccent: normalizeHexColor(raw.customAccent) ?? DEFAULT_PREFS.customAccent,
    contrast: raw.contrast === 'high' ? 'high' : 'normal',
    reduceTransparency: raw.reduceTransparency === true,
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
 * Loads persisted UI preferences with safe migration and defaults.
 */
export function loadPrefs(): UserPrefs {
  try {
    const raw = localStorage.getItem(PREFS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_PREFS };
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    return normalizeUserPrefs(parsed);
  } catch {
    return { ...DEFAULT_PREFS };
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

/**
 * Creates a new Note entity with unique ID and current timestamps.
 */
export function createNote(
  partial?: Partial<
    Pick<
      Note,
      | 'title'
      | 'content'
      | 'pageType'
      | 'pageWidth'
      | 'pageTheme'
      | 'pageSheet'
      | 'pageCover'
      | 'pageFont'
      | 'lockedEdit'
      | 'pinned'
      | 'parentId'
      | 'folderId'
      | 'categoryId'
      | 'icon'
      | 'archived'
    >
  >,
): Note {
  const now = Date.now();
  const id =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `note-${now}-${Math.random().toString(36).slice(2, 8)}`;
  const pageType: PageType =
    partial?.pageType && VALID_PAGE_TYPES.has(partial.pageType)
      ? partial.pageType
      : 'note';
  const defaultContent =
    partial?.content !== undefined
      ? partial.content
      : pageType !== 'note'
        ? createDefaultPageContent(pageType)
        : '';
  const pageWidth =
    partial?.pageWidth && VALID_PAGE_WIDTHS.has(partial.pageWidth) ? partial.pageWidth : undefined;
  const pageTheme =
    partial?.pageTheme && VALID_PAGE_THEMES.has(partial.pageTheme) ? partial.pageTheme : undefined;
  const pageSheet =
    partial?.pageSheet && VALID_SHEET_STYLES.has(partial.pageSheet) ? partial.pageSheet : undefined;
  const pageCover =
    partial?.pageCover && VALID_PAGE_COVERS.has(partial.pageCover) ? partial.pageCover : undefined;
  const pageFont =
    partial?.pageFont && VALID_FONTS.has(partial.pageFont) ? partial.pageFont : undefined;

  return {
    id,
    title: partial?.title ?? '',
    content: defaultContent,
    pageType,
    ...(pageWidth !== undefined ? { pageWidth } : {}),
    ...(pageTheme !== undefined ? { pageTheme } : {}),
    ...(pageSheet !== undefined ? { pageSheet } : {}),
    ...(pageCover !== undefined ? { pageCover } : {}),
    ...(pageFont !== undefined ? { pageFont } : {}),
    ...(partial?.lockedEdit ? { lockedEdit: true } : {}),
    pinned: partial?.pinned ?? false,
    parentId: partial?.parentId ?? null,
    folderId: partial?.folderId ?? null,
    categoryId: partial?.categoryId ?? null,
    icon: partial?.icon,
    archived: Boolean(partial?.archived),
    createdAt: now,
    updatedAt: now,
  };
}

/**
 * Collects all descendant folder IDs for a workspace folder, cycle-safely.
 */
export function getFolderDescendantIds(
  folders: WorkspaceFolder[],
  rootFolderId: string,
): string[] {
  const childrenByParent = new Map<string, string[]>();
  for (const folder of folders) {
    if (folder.parentId) {
      const list = childrenByParent.get(folder.parentId) ?? [];
      list.push(folder.id);
      childrenByParent.set(folder.parentId, list);
    }
  }

  const descendants: string[] = [];
  const queue: string[] = [...(childrenByParent.get(rootFolderId) ?? [])];
  const seen = new Set<string>([rootFolderId]);

  while (queue.length > 0) {
    const id = queue.shift()!;
    if (seen.has(id)) continue;
    seen.add(id);
    descendants.push(id);
    const kids = childrenByParent.get(id);
    if (kids) queue.push(...kids);
  }
  return descendants;
}

/**
 * Returns the full path from root folder down to target folderId (inclusive).
 */
export function getFolderPath(
  folders: WorkspaceFolder[],
  folderId: string,
): WorkspaceFolder[] {
  const byId = new Map(folders.map((f) => [f.id, f]));
  const path: WorkspaceFolder[] = [];
  const visited = new Set<string>();

  let current = byId.get(folderId);
  while (current) {
    if (visited.has(current.id)) break;
    visited.add(current.id);
    path.unshift(current);
    current = current.parentId ? byId.get(current.parentId) : undefined;
  }
  return path;
}

/**
 * Returns the ancestor chain from root parent down to the immediate parent of folderId.
 */
export function getFolderAncestors(
  folders: WorkspaceFolder[],
  folderId: string,
): WorkspaceFolder[] {
  const path = getFolderPath(folders, folderId);
  return path.length > 0 ? path.slice(0, -1) : [];
}

/**
 * Collects all folder IDs that are directly archived or nested under an archived folder.
 */
export function getArchivedFolderIdSet(folders: WorkspaceFolder[]): Set<string> {
  const archivedIds = new Set<string>();
  for (const folder of folders) {
    if (folder.archived) {
      archivedIds.add(folder.id);
      for (const descId of getFolderDescendantIds(folders, folder.id)) {
        archivedIds.add(descId);
      }
    }
  }
  return archivedIds;
}

/**
 * Checks whether a note is archived directly or via an archived owning folder.
 */
export function isNoteEffectivelyArchived(
  note: Note,
  folders: WorkspaceFolder[],
  categories: WorkspaceCategory[],
  archivedFolderIds?: Set<string>,
): boolean {
  if (note.archived) return true;
  const archivedFolders = archivedFolderIds ?? getArchivedFolderIdSet(folders);
  if (archivedFolders.size === 0) return false;
  const cat = note.categoryId
    ? categories.find((c) => c.id === note.categoryId) ?? null
    : null;
  const effectiveFolderId = cat ? cat.folderId : note.folderId ?? null;
  return Boolean(effectiveFolderId && archivedFolders.has(effectiveFolderId));
}

/**
 * Returns top-level notes belonging to a folder (directly or via its categories),
 * optionally including descendant subfolders without duplicates.
 */
export function getNotesInFolder(
  notes: Note[],
  folders: WorkspaceFolder[],
  categories: WorkspaceCategory[],
  folderId: string,
  recursive = true,
  includeArchived = false,
): Note[] {
  const archivedFolderIds = includeArchived ? null : getArchivedFolderIdSet(folders);
  const targetFolderIds = new Set<string>();
  if (includeArchived || !archivedFolderIds?.has(folderId)) {
    targetFolderIds.add(folderId);
    if (recursive) {
      for (const descId of getFolderDescendantIds(folders, folderId)) {
        if (includeArchived || !archivedFolderIds?.has(descId)) {
          targetFolderIds.add(descId);
        }
      }
    }
  }

  const noteIdSet = new Set(notes.map((n) => n.id));
  const categoryFolderMap = new Map(categories.map((c) => [c.id, c.folderId]));
  const seenNoteIds = new Set<string>();
  const result: Note[] = [];

  for (const note of notes) {
    if (note.trashedAt) continue;
    if (!includeArchived && note.archived) continue;
    if (note.parentId && noteIdSet.has(note.parentId)) continue;
    const effectiveFolderId =
      note.categoryId && categoryFolderMap.has(note.categoryId)
        ? categoryFolderMap.get(note.categoryId) ?? null
        : note.folderId ?? null;
    if (effectiveFolderId && targetFolderIds.has(effectiveFolderId) && !seenNoteIds.has(note.id)) {
      seenNoteIds.add(note.id);
      result.push(note);
    }
  }
  return result;
}

/**
 * Returns top-level notes belonging directly to a category.
 */
export function getNotesInCategory(
  notes: Note[],
  categoryId: string,
  includeArchived = false,
): Note[] {
  const noteIdSet = new Set(notes.map((n) => n.id));
  return notes.filter(
    (note) =>
      !note.trashedAt &&
      (includeArchived || !note.archived) &&
      (!note.parentId || !noteIdSet.has(note.parentId)) &&
      note.categoryId === categoryId,
  );
}

/**
 * Returns the ancestor chain from root parent down to the immediate parent of noteId.
 */
export function getNoteAncestors(notes: Note[], noteId: string): Note[] {
  const byId = new Map(notes.map((n) => [n.id, n]));
  const ancestors: Note[] = [];
  const visited = new Set<string>([noteId]);

  let current = byId.get(noteId);
  while (current?.parentId) {
    if (visited.has(current.parentId)) break;
    visited.add(current.parentId);
    const parent = byId.get(current.parentId);
    if (!parent) break;
    ancestors.unshift(parent);
    current = parent;
  }
  return ancestors;
}

/**
 * Collects all descendant subpage IDs for a note.
 */
export function getDescendantIds(notes: Note[], rootId: string): string[] {
  const childrenByParent = new Map<string, string[]>();
  for (const note of notes) {
    if (note.parentId) {
      const list = childrenByParent.get(note.parentId) ?? [];
      list.push(note.id);
      childrenByParent.set(note.parentId, list);
    }
  }

  const descendants: string[] = [];
  const queue: string[] = [...(childrenByParent.get(rootId) ?? [])];
  const seen = new Set<string>([rootId]);

  while (queue.length > 0) {
    const id = queue.shift()!;
    if (seen.has(id)) continue;
    seen.add(id);
    descendants.push(id);
    const kids = childrenByParent.get(id);
    if (kids) queue.push(...kids);
  }
  return descendants;
}

/**
 * Extracts unique lowercase #tags from note content, ignoring code blocks, inline code, and headings.
 */
export function extractTags(content: string): string[] {
  if (!content) return [];
  const stripped = content
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`[^`\n]+`/g, ' ')
    .replace(/^\s{0,3}#{1,6}\s+/gm, ' ');

  const seen = new Set<string>();
  const regex = /(?:^|[\s([{"'])#([\p{L}\p{N}_-]{2,32})/gu;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(stripped)) !== null) {
    const tag = match[1].toLowerCase();
    if (/^[0-9a-f]{3,8}$/i.test(tag)) continue;
    seen.add(tag);
  }
  return Array.from(seen);
}

/**
 * Computes word count, character count, and estimated reading time in minutes.
 */
export function getTextStats(
  title: string,
  content: string,
): { words: number; chars: number; readingMinutes: number } {
  const combined = [title.trim(), content.trim()].filter(Boolean).join(' ');
  const chars = content.length + title.length;
  if (!combined) {
    return { words: 0, chars: 0, readingMinutes: 0 };
  }
  const words = combined.split(/\s+/).filter(Boolean).length;
  const readingMinutes = Math.max(1, Math.ceil(words / 200));
  return { words, chars, readingMinutes };
}

const SHORT_MONTHS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

/**
 * Formats a timestamp into a concise pt-BR relative date label.
 */
export function formatRelativeTime(timestamp: number): string {
  const now = Date.now();
  const diffMs = Math.max(0, now - timestamp);
  const diffMin = Math.floor(diffMs / 60_000);

  if (diffMin < 1) return 'agora';
  if (diffMin < 60) return `${diffMin} min`;

  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return `${diffHours} h`;

  const target = new Date(timestamp);
  const today = new Date(now);
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
  const targetDay = new Date(target.getFullYear(), target.getMonth(), target.getDate());

  if (targetDay.getTime() === yesterday.getTime()) {
    return 'ontem';
  }

  const day = target.getDate();
  const month = SHORT_MONTHS[target.getMonth()] ?? '';
  if (target.getFullYear() !== today.getFullYear()) {
    return `${day} ${month} ${target.getFullYear()}`;
  }
  return `${day} ${month}`;
}

function slugifyFilename(title: string): string {
  const normalized = title
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return normalized || 'nota';
}

/**
 * Triggers download of a note as a clean Markdown (.md) file.
 */
export function exportNoteAsMarkdown(note: Note): void {
  const titleLine = note.title.trim() ? `# ${note.title.trim()}\n\n` : '';
  const bodyContent =
    getNotePageType(note) !== 'note' ? exportPageToMarkdown(note) : note.content;
  const body = `${titleLine}${bodyContent}`;
  const blob = new Blob([body], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${slugifyFilename(note.title)}.md`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Extracts note title and body from an imported Markdown/text file.
 */
export function parseImportedMarkdown(filename: string, raw: string): { title: string; content: string } {
  const normalized = raw.replace(/\r\n/g, '\n');
  const lines = normalized.split('\n');
  const firstNonEmptyIdx = lines.findIndex((line) => line.trim().length > 0);

  if (firstNonEmptyIdx !== -1) {
    const h1Match = lines[firstNonEmptyIdx].match(/^#\s+(.+)$/);
    if (h1Match) {
      const title = h1Match[1].trim();
      const rest = lines.slice(firstNonEmptyIdx + 1);
      while (rest.length > 0 && rest[0].trim() === '') {
        rest.shift();
      }
      return { title, content: rest.join('\n') };
    }
  }

  const fallbackTitle = filename.replace(/\.(md|markdown|txt)$/i, '').trim() || 'Nota importada';
  return { title: fallbackTitle, content: normalized.trim() };
}

/* ─────────────────────────── Workspace Backup (.json) ─────────────────────────── */

export interface WorkspaceBackupPayload {
  app: 'pore.';
  version: 1;
  exportedAt: number;
  notes: Note[];
  structure: WorkspaceStructure;
  prefs: UserPrefs;
}

function getLocalDateStamp(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function redactLockedNotesForExport(notes: Note[]): Note[] {
  return notes.map((n) => {
    if (!n.lock) return n;
    return {
      ...n,
      content: '',
      ...(n.lock.hideTitle ? { title: '', icon: undefined } : {}),
    };
  });
}

export function exportWorkspaceBackup(
  notes: Note[],
  structure: WorkspaceStructure,
  prefs: UserPrefs,
): void {
  const payload: WorkspaceBackupPayload = {
    app: 'pore.',
    version: 1,
    exportedAt: Date.now(),
    notes: redactLockedNotesForExport(notes),
    structure,
    prefs,
  };
  const json = JSON.stringify(payload, null, 2);
  const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `pore-backup-${getLocalDateStamp()}.json`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function parseWorkspaceBackup(
  raw: string,
): { notes: Note[]; structure: WorkspaceStructure; prefs: UserPrefs } | null {
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') return null;

    if (!Array.isArray(parsed.notes) || !parsed.structure || typeof parsed.structure !== 'object') return null;
    const notes: Note[] = [];
    for (const item of parsed.notes) {
      const note = normalizeNote(item);
      if (!note || !note.id || (item.lock && !note.lock)) return null;
      notes.push(note);
    }

    const rawStruct = parsed.structure as Record<string, unknown>;
    if (!Array.isArray(rawStruct.folders) || !Array.isArray(rawStruct.categories)) return null;
    const rawFolders = Array.isArray(rawStruct.folders)
      ? rawStruct.folders.map(normalizeFolder).filter((f): f is WorkspaceFolder => f !== null)
      : [];
    const folderIds = new Set(rawFolders.map((f) => f.id));
    const safeFolders = rawFolders.map((f) => ({
      ...f,
      parentId:
        f.parentId && folderIds.has(f.parentId) && f.parentId !== f.id ? f.parentId : null,
    }));

    const rawCats = Array.isArray(rawStruct.categories)
      ? rawStruct.categories
          .map(normalizeCategory)
          .filter((c): c is WorkspaceCategory => c !== null)
          .map((c) => ({
            ...c,
            folderId: c.folderId && folderIds.has(c.folderId) ? c.folderId : null,
          }))
      : [];

    const noteIds = new Set(notes.map((n) => n.id));
    const catIds = new Set(rawCats.map((c) => c.id));
    if (noteIds.size !== notes.length || folderIds.size !== rawStruct.folders.length ||
        catIds.size !== rawStruct.categories.length) return null;
    const catFolderMap = new Map(rawCats.map((c) => [c.id, c.folderId]));
    const safeNotes = notes.map((n) => {
      const validCatId = n.categoryId && catIds.has(n.categoryId) ? n.categoryId : null;
      const validFolderId = validCatId
        ? catFolderMap.get(validCatId) ?? null
        : n.folderId && folderIds.has(n.folderId)
          ? n.folderId
          : null;
      const validParentId =
        n.parentId && noteIds.has(n.parentId) && n.parentId !== n.id ? n.parentId : null;
      return {
        ...n,
        parentId: validParentId,
        folderId: validFolderId,
        categoryId: validCatId,
      };
    });

    const rawPrefs =
      parsed.prefs && typeof parsed.prefs === 'object'
        ? (parsed.prefs as Record<string, unknown>)
        : {};
    const prefs: UserPrefs = normalizeUserPrefs(rawPrefs);

    return {
      notes: safeNotes,
      structure: { folders: safeFolders, categories: rawCats },
      prefs,
    };
  } catch {
    return null;
  }
}

/* ─────────────────────────── Wiki-links [[...]] ─────────────────────────── */

export function normalizeWikiTarget(str: string): string {
  return str
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

export function resolveWikiLinkNote(target: string, notes: Note[]): Note | null {
  const key = normalizeWikiTarget(target);
  if (!key) return null;
  let archivedMatch: Note | null = null;
  for (const n of notes) {
    if (n.trashedAt) continue;
    if (normalizeWikiTarget(n.title) === key) {
      if (!n.archived) return n;
      if (!archivedMatch) archivedMatch = n;
    }
  }
  return archivedMatch;
}

export function extractWikiLinks(text: string): string[] {
  if (!text) return [];
  const results: string[] = [];
  const seen = new Set<string>();
  const regex = /\[\[([^\]\n]{1,120})\]\]/g;
  let m: RegExpExecArray | null;
  while ((m = regex.exec(text)) !== null) {
    const raw = m[1].trim();
    if (!raw || /^subpage:/i.test(raw)) continue;
    const key = normalizeWikiTarget(raw);
    if (key && !seen.has(key)) {
      seen.add(key);
      results.push(raw);
    }
  }
  return results;
}

export function getNoteBacklinks(note: Note, allNotes: Note[]): Note[] {
  const targetKey = normalizeWikiTarget(note.title);
  if (!targetKey) return [];
  const results: Note[] = [];
  for (const candidate of allNotes) {
    if (candidate.id === note.id || candidate.archived || candidate.trashedAt) continue;
    if (candidate.lock && !candidate.content) continue;
    const links = extractWikiLinks(candidate.content);
    if (links.some((link) => normalizeWikiTarget(link) === targetKey)) {
      results.push(candidate);
    }
  }
  return results;
}

export function extractMediaIdsFromContent(content: string): string[] {
  if (!content) return [];
  const seen = new Set<string>();
  const regex = /media:([a-zA-Z0-9_-]+)/g;
  let m: RegExpExecArray | null;
  while ((m = regex.exec(content)) !== null) {
    seen.add(m[1]);
  }
  return Array.from(seen);
}

/**
 * Extracts all #tags across standard notes (including :::prompt[tags=...]), kanban cards,
 * and specialized pages. Locked notes without decrypted content return [].
 */
export function extractAllNoteTags(note: Note): string[] {
  if (note.lock && !note.content) return [];
  const pType = getNotePageType(note);
  const seen = new Set<string>();

  if (pType === 'note') {
    for (const tag of extractTags(note.content)) {
      seen.add(tag);
    }
    if (note.content.includes(':::prompt')) {
      for (const line of note.content.split('\n')) {
        if (!line.trimStart().startsWith(':::prompt')) continue;
        const ph = parsePromptHeader(line);
        if (!ph) continue;
        for (const t of ph.tags) {
          seen.add(t);
        }
      }
    }
    return Array.from(seen);
  }

  for (const tag of extractTags(getNoteSearchableText(note))) {
    seen.add(tag);
  }
  if (pType === 'kanban') {
    const kb = parseKanbanData(note.content);
    for (const col of kb.columns) {
      for (const card of col.cards) {
        if (card.tag?.trim()) {
          seen.add(card.tag.trim().toLowerCase());
        }
      }
    }
  }
  return Array.from(seen);
}

function rewriteWikiLinksInText(
  raw: string,
  oldKey: string,
  newTitle: string,
  skipCode: boolean,
): string {
  if (!raw || !raw.includes('[[')) return raw;
  const pattern = skipCode
    ? /(```[\s\S]*?```|`[^`\n]+`|\[\[([^\]\n]{1,120})\]\])/g
    : /(\[\[([^\]\n]{1,120})\]\])/g;

  return raw.replace(pattern, (fullMatch, _g1, innerTarget?: string) => {
    if (skipCode && fullMatch.startsWith('`')) return fullMatch;
    if (typeof innerTarget !== 'string') return fullMatch;
    const trimmed = innerTarget.trim();
    if (!trimmed || /^subpage:/i.test(trimmed)) return fullMatch;
    if (normalizeWikiTarget(trimmed) === oldKey) {
      return `[[${newTitle}]]`;
    }
    return fullMatch;
  });
}

/**
 * Rewrites `[[oldTitle]]` wiki-links inside a note to `[[newTitle]]`, skipping code spans/blocks.
 * Returns the updated note content string, or null if nothing changed.
 */
export function rewriteWikiLinksInNote(
  note: Note,
  oldTitle: string,
  newTitle: string,
): string | null {
  if (note.lock && !note.content) return null;
  const oldKey = normalizeWikiTarget(oldTitle);
  const cleanNew = newTitle.trim();
  if (!oldKey || !cleanNew || oldKey === normalizeWikiTarget(cleanNew)) return null;

  const pType = getNotePageType(note);
  if (pType === 'note') {
    const next = rewriteWikiLinksInText(note.content, oldKey, cleanNew, true);
    return next !== note.content ? next : null;
  }

  if (pType === 'checklist') {
    const data = parseChecklistData(note.content);
    let changed = false;
    const nextSections = data.sections.map((sec) => ({
      ...sec,
      items: sec.items.map((it) => {
        const nextText = rewriteWikiLinksInText(it.text, oldKey, cleanNew, false);
        if (nextText !== it.text) {
          changed = true;
          return { ...it, text: nextText };
        }
        return it;
      }),
    }));
    return changed ? JSON.stringify({ ...data, sections: nextSections }) : null;
  }

  if (pType === 'kanban') {
    const data = parseKanbanData(note.content);
    let changed = false;
    const nextCols = data.columns.map((col) => ({
      ...col,
      cards: col.cards.map((card) => {
        const nextTitle = rewriteWikiLinksInText(card.title, oldKey, cleanNew, false);
        const nextDesc = card.description
          ? rewriteWikiLinksInText(card.description, oldKey, cleanNew, false)
          : card.description;
        if (nextTitle !== card.title || nextDesc !== card.description) {
          changed = true;
          return { ...card, title: nextTitle, description: nextDesc };
        }
        return card;
      }),
    }));
    return changed ? JSON.stringify({ ...data, columns: nextCols }) : null;
  }

  return null;
}
