import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import {
  VALID_PAGE_COVERS,
  VALID_PAGE_THEMES,
  VALID_SHEET_STYLES,
} from '../data/appearanceCatalog.ts';
import type {
  EditorFont,
  LockSecretMode,
  Note,
  NoteLockPayload,
  PageCoverId,
  PageTheme,
  PageType,
  PageWidth,
  SheetStyle,
  WorkspaceCategory,
  WorkspaceFolder,
} from '../types/note.ts';
import {
  ENCRYPTED_MAGIC,
  PROJECT_ENCRYPTED_MAGIC,
  decryptArchiveEnvelope,
  encryptArchiveEnvelope,
  isArchiveWebCryptoAvailable,
  isEncryptedArchiveBytes,
  isZipMagic,
  toArrayBuffer,
} from './archiveCrypto.ts';
import { sha256, verifyArchive } from './archiveIntegrity.ts';
import { isSvgMedia } from './mediaSafety.ts';
import type { StoredMediaRecord } from './mediaStore.ts';
import { VALID_FONTS, VALID_PAGE_WIDTHS } from './userPrefs.ts';

export const PROJECT_FILE_EXTENSION_RE = /(?:\.pore-project\.(?:json|zip|pore)|\.poreproject)$/i;

export function isProjectFilename(name: string): boolean {
  return PROJECT_FILE_EXTENSION_RE.test(name.trim());
}

export function isEncryptedProjectBytes(bytes: Uint8Array): boolean {
  return isEncryptedArchiveBytes(bytes, PROJECT_ENCRYPTED_MAGIC);
}

const PROJECT_APP_ID = 'pore.' as const;
const PROJECT_KIND = 'project' as const;
const PROJECT_VERSION = 1 as const;
const MAX_ZIP_UNCOMPRESSED_BYTES = 250 * 1024 * 1024;
const MAX_ZIP_ENTRIES = 5_000;
const MAX_DATE_OFFSET_DAYS = 3_650;
const SAFE_MEDIA_ID_RE = /^[a-zA-Z0-9_-]+$/;
const RELATIVE_DATE_RE = /^\{\{today(?:([+-])(\d+))?\}\}$/;

const ALL_PAGE_TYPES = [
  'note',
  'database',
  'flashcards',
  'agenda',
  'kanban',
  'matrix',
  'checklist',
  'stream',
  'canvas',
  'routine',
  'calendar',
  'book',
] as const satisfies readonly PageType[];

const VALID_PROJECT_PAGE_TYPES = new Set<PageType>(ALL_PAGE_TYPES);
const VALID_LOCK_MODES = new Set<LockSecretMode>(['pin4', 'pin6', 'passphrase']);

export interface PoreProjectArea {
  name: string;
  icon?: string;
}

export interface PoreProjectMediaManifestItem {
  id: string;
  name: string;
  mime: string;
  size: number;
  createdAt: number;
  ownerNoteId?: string;
  encrypted?: {
    noteId: string;
    iv: string;
  };
}

export interface PoreProjectPayload {
  app: typeof PROJECT_APP_ID;
  kind: typeof PROJECT_KIND;
  version: typeof PROJECT_VERSION;
  exportedAt: number;
  /** Optional root area folder (e.g. `{ name: 'Estudos', icon: ':icon:graduation:' }`). */
  area?: PoreProjectArea;
  /** ID of the root project folder inside `folders`. */
  rootFolderId: string;
  /** Optional ID of the initial note to open right after import. */
  firstNoteId?: string;
  folders: WorkspaceFolder[];
  categories: WorkspaceCategory[];
  notes: Note[];
  mediaManifest?: PoreProjectMediaManifestItem[];
}

export interface ParsedProjectArchive {
  area?: PoreProjectArea;
  rootFolderId: string;
  firstNoteId?: string;
  folders: WorkspaceFolder[];
  categories: WorkspaceCategory[];
  notes: Note[];
  mediaRecords: StoredMediaRecord[];
}

export interface ProjectExportPreview {
  rootFolderName: string;
  folderCount: number;
  categoryCount: number;
  noteCount: number;
  mediaCount: number;
  totalMediaBytes: number;
  lockedNotesCount: number;
}

export interface PlannedProjectImport {
  /** Folders to append to the workspace (optional new area folder + imported project subtree). */
  folders: WorkspaceFolder[];
  categories: WorkspaceCategory[];
  notes: Note[];
  mediaRecords: StoredMediaRecord[];
  /** Existing parent/area folder ID to unfold in the sidebar, when reused. */
  expandFolderId: string | null;
  rootFolderId: string;
  rootFolderName: string;
  areaName?: string;
  firstNoteId: string | null;
}

function sameNamePt(a: string, b: string): boolean {
  return a.trim().localeCompare(b.trim(), 'pt-BR', { sensitivity: 'base' }) === 0;
}

function randomUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function makePrefixedId(prefix: string): string {
  return `${prefix}_${randomUuid().slice(0, 8)}`;
}

function makeMediaId(): string {
  return `media_${randomUuid().replace(/-/g, '').slice(0, 16)}`;
}

export function slugifyProjectFilename(name: string): string {
  const normalized = name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return normalized || 'projeto';
}

function formatLocalIsoDate(timestampMs: number): string {
  const date = new Date(timestampMs);
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Resolves `{{today}}`, `{{today+N}}`, or `{{today-N}}` into a local `YYYY-MM-DD` date string.
 * Any other string (including standard ISO dates) is returned unchanged.
 */
export function resolveRelativeDateToken(value: string, now = Date.now()): string {
  const match = RELATIVE_DATE_RE.exec(value.trim());
  if (!match) return value;
  const sign = match[1] === '-' ? -1 : 1;
  const rawOffset = match[2] ? Number.parseInt(match[2], 10) : 0;
  if (!Number.isFinite(rawOffset)) return value;
  const clamped = Math.min(rawOffset, MAX_DATE_OFFSET_DAYS) * sign;
  return formatLocalIsoDate(now + clamped * 86_400_000);
}

function normalizeLockPayload(raw: unknown): NoteLockPayload | undefined {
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

function redactLockedNote(note: Note): Note {
  if (!note.lock) return note;
  return {
    ...note,
    content: '',
    ...(note.lock.hideTitle ? { title: '', icon: undefined } : {}),
  };
}

function breakParentCycles<T extends { id: string; parentId: string | null }>(
  items: T[],
  fallbackParentId: string | null,
): T[] {
  const byId = new Map(items.map((item) => [item.id, item]));
  return items.map((item) => {
    let parentId =
      item.parentId && byId.has(item.parentId) && item.parentId !== item.id
        ? item.parentId
        : fallbackParentId;
    if (parentId === item.id) parentId = null;

    const visited = new Set<string>([item.id]);
    let cursor = parentId;
    while (cursor) {
      if (visited.has(cursor)) {
        parentId = fallbackParentId === item.id ? null : fallbackParentId;
        break;
      }
      visited.add(cursor);
      cursor = byId.get(cursor)?.parentId ?? null;
    }

    return parentId === item.parentId ? item : { ...item, parentId };
  });
}

function extractMediaIds(text: string): string[] {
  if (!text) return [];
  const matches = text.matchAll(/media:([a-zA-Z0-9_-]+)/g);
  const found = new Set<string>();
  for (const m of matches) {
    if (m[1]) found.add(m[1]);
  }
  return Array.from(found);
}

/**
 * Extracts all media IDs referenced across unlocked notes in a project.
 */
export function collectProjectMediaIds(notes: readonly Note[]): Set<string> {
  const ids = new Set<string>();
  for (const note of notes) {
    if (note.lock && !note.content) continue;
    for (const id of extractMediaIds(note.content)) {
      ids.add(id);
    }
  }
  return ids;
}

/**
 * Collects a folder subtree (root folder, subfolders, categories, and all pages including nested
 * subpages) ready to be serialized into a portable Pore project file.
 */
export function extractProjectSubtree(params: {
  rootFolderId: string;
  folders: readonly WorkspaceFolder[];
  categories: readonly WorkspaceCategory[];
  notes: readonly Note[];
  includeArchived?: boolean;
}): {
  folders: WorkspaceFolder[];
  categories: WorkspaceCategory[];
  notes: Note[];
  firstNoteId?: string;
} | null {
  const { rootFolderId, folders, categories, notes, includeArchived = false } = params;
  const root = folders.find((f) => f.id === rootFolderId && (includeArchived || !f.archived));
  if (!root) return null;

  const childrenByParent = new Map<string, WorkspaceFolder[]>();
  for (const folder of folders) {
    if (!includeArchived && folder.archived) continue;
    if (folder.parentId) {
      const list = childrenByParent.get(folder.parentId) ?? [];
      list.push(folder);
      childrenByParent.set(folder.parentId, list);
    }
  }

  const subtreeFolders: WorkspaceFolder[] = [{ ...root, parentId: null, archived: false }];
  const folderIdSet = new Set<string>([root.id]);
  const queue: WorkspaceFolder[] = [...(childrenByParent.get(root.id) ?? [])];

  while (queue.length > 0) {
    const current = queue.shift()!;
    if (folderIdSet.has(current.id)) continue;
    folderIdSet.add(current.id);
    subtreeFolders.push({ ...current, archived: false });
    const kids = childrenByParent.get(current.id);
    if (kids) queue.push(...kids);
  }

  const subtreeCategories = categories
    .filter((c) => c.folderId !== null && folderIdSet.has(c.folderId))
    .sort((a, b) => a.createdAt - b.createdAt)
    .map((c) => ({ ...c }));
  const categoryFolderMap = new Map(subtreeCategories.map((c) => [c.id, c.folderId]));

  // Include all non-trashed notes in the subtree folders/categories AND any descendant subpages.
  const eligibleNotes = notes.filter((n) => !n.trashedAt && (includeArchived || !n.archived));
  const includedNoteIds = new Set<string>();
  for (const note of eligibleNotes) {
    const effectiveFolderId =
      note.categoryId && categoryFolderMap.has(note.categoryId)
        ? categoryFolderMap.get(note.categoryId) ?? null
        : note.folderId ?? null;
    if (effectiveFolderId && folderIdSet.has(effectiveFolderId)) {
      includedNoteIds.add(note.id);
    }
  }

  // Pull in nested subpages whose parent is inside the subtree even if their folderId lagged.
  let grew = true;
  while (grew) {
    grew = false;
    for (const note of eligibleNotes) {
      if (!includedNoteIds.has(note.id) && note.parentId && includedNoteIds.has(note.parentId)) {
        includedNoteIds.add(note.id);
        grew = true;
      }
    }
  }

  const subtreeNotes = eligibleNotes
    .filter((n) => includedNoteIds.has(n.id))
    .map((n) => {
      const validCatId = n.categoryId && categoryFolderMap.has(n.categoryId) ? n.categoryId : null;
      const validFolderId = validCatId
        ? categoryFolderMap.get(validCatId) ?? root.id
        : n.folderId && folderIdSet.has(n.folderId)
          ? n.folderId
          : root.id;
      const validParentId = n.parentId && includedNoteIds.has(n.parentId) && n.parentId !== n.id
        ? n.parentId
        : null;
      return redactLockedNote({
        ...n,
        folderId: validFolderId,
        categoryId: validCatId,
        parentId: validParentId,
        archived: false,
      });
    });

  const firstTopLevel = subtreeNotes.find((n) => !n.parentId && !n.lock) ?? subtreeNotes[0];

  return {
    folders: subtreeFolders,
    categories: subtreeCategories,
    notes: subtreeNotes,
    ...(firstTopLevel ? { firstNoteId: firstTopLevel.id } : {}),
  };
}

/**
 * Parses and validates a `.pore-project.json` string into a normalized project structure.
 */
export function parseProjectJson(
  raw: string,
): Omit<ParsedProjectArchive, 'mediaRecords'> | null {
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    if (
      parsed.app !== PROJECT_APP_ID ||
      parsed.kind !== PROJECT_KIND ||
      parsed.version !== PROJECT_VERSION
    ) {
      return null;
    }

    if (!Array.isArray(parsed.folders) || parsed.folders.length === 0) return null;
    if (!Array.isArray(parsed.notes)) return null;
    if (parsed.categories !== undefined && !Array.isArray(parsed.categories)) return null;

    const baseTime = Date.now();

    let area: PoreProjectArea | undefined;
    if (parsed.area !== undefined) {
      if (!parsed.area || typeof parsed.area !== 'object' || Array.isArray(parsed.area)) {
        return null;
      }
      const rawArea = parsed.area as Record<string, unknown>;
      if (typeof rawArea.name !== 'string' || !rawArea.name.trim()) return null;
      area = {
        name: rawArea.name.trim(),
        ...(typeof rawArea.icon === 'string' && rawArea.icon.trim()
          ? { icon: rawArea.icon.trim() }
          : {}),
      };
    }

    const rawFolders: WorkspaceFolder[] = [];
    const folderIds = new Set<string>();
    for (let i = 0; i < parsed.folders.length; i += 1) {
      const item = parsed.folders[i];
      if (!item || typeof item !== 'object' || Array.isArray(item)) return null;
      const f = item as Record<string, unknown>;
      if (typeof f.id !== 'string' || !f.id.trim() || typeof f.name !== 'string' || !f.name.trim()) {
        return null;
      }
      if (folderIds.has(f.id)) return null;
      folderIds.add(f.id);
      rawFolders.push({
        id: f.id,
        name: f.name.trim(),
        ...(typeof f.icon === 'string' && f.icon.trim() ? { icon: f.icon.trim() } : {}),
        parentId: typeof f.parentId === 'string' && f.parentId ? f.parentId : null,
        collapsed: Boolean(f.collapsed),
        archived: false,
        createdAt:
          typeof f.createdAt === 'number' && Number.isFinite(f.createdAt)
            ? f.createdAt
            : baseTime + i,
      });
    }

    let rootFolderId: string;
    if (typeof parsed.rootFolderId === 'string' && parsed.rootFolderId.trim()) {
      if (!folderIds.has(parsed.rootFolderId)) return null;
      rootFolderId = parsed.rootFolderId;
    } else {
      const rootCandidates = rawFolders.filter((f) => !f.parentId || !folderIds.has(f.parentId));
      if (rootCandidates.length !== 1) return null;
      rootFolderId = rootCandidates[0].id;
    }

    // Ensure rootFolderId has parentId null and every other folder stays inside the root subtree.
    const foldersWithRoot = rawFolders.map((f) =>
      f.id === rootFolderId
        ? { ...f, parentId: null }
        : {
            ...f,
            parentId: f.parentId && folderIds.has(f.parentId) && f.parentId !== f.id
              ? f.parentId
              : rootFolderId,
          },
    );
    const safeFolders = breakParentCycles(foldersWithRoot, rootFolderId).map((f) =>
      f.id === rootFolderId ? { ...f, parentId: null } : f,
    );

    const rawCategoriesInput = Array.isArray(parsed.categories) ? parsed.categories : [];
    const safeCategories: WorkspaceCategory[] = [];
    const catIds = new Set<string>();
    for (let i = 0; i < rawCategoriesInput.length; i += 1) {
      const item = rawCategoriesInput[i];
      if (!item || typeof item !== 'object' || Array.isArray(item)) return null;
      const c = item as Record<string, unknown>;
      if (typeof c.id !== 'string' || !c.id.trim() || typeof c.name !== 'string' || !c.name.trim()) {
        return null;
      }
      if (catIds.has(c.id)) return null;
      catIds.add(c.id);
      const folderId =
        typeof c.folderId === 'string' && folderIds.has(c.folderId) ? c.folderId : rootFolderId;
      safeCategories.push({
        id: c.id,
        name: c.name.trim(),
        folderId,
        collapsed: Boolean(c.collapsed),
        createdAt:
          typeof c.createdAt === 'number' && Number.isFinite(c.createdAt)
            ? c.createdAt
            : baseTime + i,
      });
    }
    const catFolderMap = new Map(safeCategories.map((c) => [c.id, c.folderId]));

    const rawNotes: Note[] = [];
    const noteIds = new Set<string>();
    for (let i = 0; i < parsed.notes.length; i += 1) {
      const item = parsed.notes[i];
      if (!item || typeof item !== 'object' || Array.isArray(item)) return null;
      const n = item as Record<string, unknown>;
      if (typeof n.id !== 'string' || !n.id.trim() || typeof n.title !== 'string') return null;
      if (noteIds.has(n.id)) return null;
      noteIds.add(n.id);

      const lock = normalizeLockPayload(n.lock);
      if (n.lock !== undefined && !lock) return null;

      const pageType: PageType =
        typeof n.pageType === 'string' && VALID_PROJECT_PAGE_TYPES.has(n.pageType as PageType)
          ? (n.pageType as PageType)
          : 'note';

      let content: string;
      if (typeof n.content === 'string') {
        content = n.content;
      } else if (pageType !== 'note' && n.content && typeof n.content === 'object') {
        content = JSON.stringify(n.content);
      } else {
        return null;
      }

      const pageWidth =
        typeof n.pageWidth === 'string' && VALID_PAGE_WIDTHS.has(n.pageWidth as PageWidth)
          ? (n.pageWidth as PageWidth)
          : undefined;
      const pageTheme =
        typeof n.pageTheme === 'string' && VALID_PAGE_THEMES.has(n.pageTheme as PageTheme)
          ? (n.pageTheme as PageTheme)
          : undefined;
      const pageSheet =
        typeof n.pageSheet === 'string' && VALID_SHEET_STYLES.has(n.pageSheet as SheetStyle)
          ? (n.pageSheet as SheetStyle)
          : undefined;
      const pageCover =
        typeof n.pageCover === 'string' && VALID_PAGE_COVERS.has(n.pageCover as PageCoverId)
          ? (n.pageCover as PageCoverId)
          : undefined;
      const pageFont =
        typeof n.pageFont === 'string' && VALID_FONTS.has(n.pageFont as EditorFont)
          ? (n.pageFont as EditorFont)
          : undefined;

      const validCatId =
        typeof n.categoryId === 'string' && catIds.has(n.categoryId) ? n.categoryId : null;
      const validFolderId = validCatId
        ? catFolderMap.get(validCatId) ?? rootFolderId
        : typeof n.folderId === 'string' && folderIds.has(n.folderId)
          ? n.folderId
          : rootFolderId;

      const defaultStamp = baseTime - 60_000 * i;
      const createdAt =
        typeof n.createdAt === 'number' && Number.isFinite(n.createdAt) ? n.createdAt : defaultStamp;
      const updatedAt =
        typeof n.updatedAt === 'number' && Number.isFinite(n.updatedAt) ? n.updatedAt : createdAt;

      rawNotes.push({
        id: n.id,
        title: lock?.hideTitle ? '' : n.title,
        content: lock ? '' : content,
        pageType,
        ...(pageWidth !== undefined ? { pageWidth } : {}),
        ...(pageTheme !== undefined ? { pageTheme } : {}),
        ...(pageSheet !== undefined ? { pageSheet } : {}),
        ...(pageCover !== undefined ? { pageCover } : {}),
        ...(pageFont !== undefined ? { pageFont } : {}),
        ...(n.lockedEdit ? { lockedEdit: true } : {}),
        pinned: Boolean(n.pinned),
        parentId: typeof n.parentId === 'string' && n.parentId ? n.parentId : null,
        folderId: validFolderId,
        categoryId: validCatId,
        ...(lock?.hideTitle
          ? {}
          : typeof n.icon === 'string' && n.icon.trim()
            ? { icon: n.icon.trim() }
            : {}),
        archived: false,
        ...(lock ? { lock } : {}),
        createdAt,
        updatedAt,
      });
    }

    const safeNotes = breakParentCycles(rawNotes, null);

    const firstNoteId =
      typeof parsed.firstNoteId === 'string' && noteIds.has(parsed.firstNoteId)
        ? parsed.firstNoteId
        : undefined;

    return {
      ...(area ? { area } : {}),
      rootFolderId,
      ...(firstNoteId ? { firstNoteId } : {}),
      folders: safeFolders,
      categories: safeCategories,
      notes: safeNotes,
    };
  } catch {
    return null;
  }
}

function safeUnzipProject(zipBytes: Uint8Array): Record<string, Uint8Array> {
  let entries = 0;
  let total = 0;
  const names = new Set<string>();
  const unzipped = unzipSync(zipBytes, {
    filter(file) {
      if (file.compression !== 0 && file.compression !== 8) {
        throw new Error('Formato de compressão não suportado no projeto.');
      }
      total += Math.max(file.originalSize ?? 0, file.size ?? 0);
      if (++entries > MAX_ZIP_ENTRIES || total > MAX_ZIP_UNCOMPRESSED_BYTES || names.has(file.name)) {
        throw new Error('Arquivo de projeto duplicado ou acima do limite.');
      }
      names.add(file.name);
      return true;
    },
  });
  let actualTotal = 0;
  for (const bytes of Object.values(unzipped)) {
    actualTotal += bytes.byteLength;
    if (actualTotal > MAX_ZIP_UNCOMPRESSED_BYTES) {
      throw new Error('Arquivo de projeto acima do limite seguro.');
    }
  }
  return unzipped;
}

/**
 * Packs a Pore project payload + optional media binaries into a checksummed ZIP archive.
 */
export async function buildProjectZipBytes(
  payload: PoreProjectPayload,
  mediaBins: Record<string, Uint8Array> = {},
): Promise<Uint8Array> {
  const files: Record<string, Uint8Array> = {};
  let total = 0;

  for (const [id, bin] of Object.entries(mediaBins)) {
    if (!SAFE_MEDIA_ID_RE.test(id)) {
      throw new Error('Identificador de mídia inválido no projeto.');
    }
    total += bin.byteLength;
    files[`media/${id}.bin`] = bin;
  }

  const projectBytes = strToU8(JSON.stringify(payload, null, 2));
  files['project.json'] = projectBytes;
  total += projectBytes.byteLength;

  if (Object.keys(files).length + 1 > MAX_ZIP_ENTRIES || total > MAX_ZIP_UNCOMPRESSED_BYTES) {
    throw new Error('O projeto excede o limite de 250 MB ou 4.998 anexos.');
  }

  const hashes: Record<string, string> = {};
  for (const [name, bytes] of Object.entries(files)) {
    hashes[name] = await sha256(bytes);
  }
  const checksumBytes = strToU8(JSON.stringify(hashes));
  files['checksums.json'] = checksumBytes;

  if (total + checksumBytes.byteLength > MAX_ZIP_UNCOMPRESSED_BYTES) {
    throw new Error('O projeto excede o limite de 250 MB.');
  }

  return zipSync(files, { level: 6 });
}

/**
 * Parses and validates a `.pore-project.zip` archive (verifying SHA-256 checksums when present,
 * enforcing zip-bomb limits, validating media manifests, and sanitizing SVGs).
 */
export async function parseProjectZipBytes(
  zipBytes: Uint8Array,
  options?: { sanitizeSvg?: (blob: Blob) => Promise<Blob> },
): Promise<ParsedProjectArchive | null> {
  try {
    const unzipped = safeUnzipProject(zipBytes);
    if (!(await verifyArchive(unzipped))) return null;

    const projectBytes = unzipped['project.json'];
    if (!projectBytes) return null;

    const rawJson = strFromU8(projectBytes);
    const parsed = parseProjectJson(rawJson);
    if (!parsed) return null;

    const rawObj = JSON.parse(rawJson) as Partial<PoreProjectPayload>;
    const manifest = rawObj.mediaManifest ?? [];
    if (!Array.isArray(manifest)) return null;

    const seen = new Set<string>();
    const mediaRecords: StoredMediaRecord[] = [];
    for (const item of manifest) {
      if (!item || typeof item.id !== 'string' || !SAFE_MEDIA_ID_RE.test(item.id) || seen.has(item.id)) {
        return null;
      }
      seen.add(item.id);
      const bin = unzipped[`media/${item.id}.bin`];
      if (!bin) return null;
      if (item.encrypted !== undefined) {
        if (
          !item.encrypted ||
          typeof item.encrypted !== 'object' ||
          typeof item.encrypted.noteId !== 'string' ||
          !item.encrypted.noteId ||
          typeof item.encrypted.iv !== 'string' ||
          !item.encrypted.iv
        ) {
          return null;
        }
      }
      if (typeof item.size === 'number' && bin.length !== item.size + (item.encrypted ? 16 : 0)) {
        return null;
      }

      const buf = toArrayBuffer(bin);
      const name = typeof item.name === 'string' && item.name.trim() ? item.name : 'arquivo';
      const mime = typeof item.mime === 'string' && item.mime.trim() ? item.mime : 'application/octet-stream';
      const createdAt =
        typeof item.createdAt === 'number' && Number.isFinite(item.createdAt)
          ? item.createdAt
          : Date.now();

      if (item.encrypted) {
        mediaRecords.push({
          id: item.id,
          name,
          mime,
          size: typeof item.size === 'number' ? item.size : bin.byteLength,
          createdAt,
          ownerNoteId: item.ownerNoteId ?? item.encrypted.noteId,
          encrypted: {
            noteId: item.encrypted.noteId,
            iv: item.encrypted.iv,
            ciphertext: buf,
          },
        });
      } else {
        const rawBlob = new Blob([buf], { type: mime });
        const blob =
          isSvgMedia(mime, name) && options?.sanitizeSvg
            ? await options.sanitizeSvg(rawBlob)
            : rawBlob;
        mediaRecords.push({
          id: item.id,
          name,
          mime: blob.type || mime,
          size: blob.size,
          createdAt,
          ...(typeof item.ownerNoteId === 'string' ? { ownerNoteId: item.ownerNoteId } : {}),
          blob,
        });
      }
    }

    return { ...parsed, mediaRecords };
  } catch {
    return null;
  }
}

/**
 * Inspects raw file bytes and parses them as a Pore project (JSON or ZIP), returning `null` if
 * the file is not a valid Pore project archive.
 */
export async function inspectProjectBytes(
  input: Uint8Array | ArrayBuffer,
  options?: { sanitizeSvg?: (blob: Blob) => Promise<Blob> },
): Promise<ParsedProjectArchive | null> {
  try {
    const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
    if (bytes.byteLength === 0 || bytes.byteLength > MAX_ZIP_UNCOMPRESSED_BYTES) return null;

    if (isZipMagic(bytes)) {
      return await parseProjectZipBytes(bytes, options);
    }

    const rawText = new TextDecoder('utf-8').decode(bytes).replace(/^\uFEFF/, '');
    const parsed = parseProjectJson(rawText);
    if (!parsed) return null;
    return { ...parsed, mediaRecords: [] };
  } catch {
    return null;
  }
}

function rewriteNoteReferences(
  content: string,
  pageType: PageType,
  noteIdMap: ReadonlyMap<string, string>,
  mediaIdMap: ReadonlyMap<string, string>,
  now: number,
): string {
  let out = content;
  if (noteIdMap.size > 0 && out.includes('[[subpage:')) {
    out = out.replace(/\[\[subpage:([a-zA-Z0-9_-]+)\]\]/g, (full, oldId: string) => {
      const mapped = noteIdMap.get(oldId);
      return mapped ? `[[subpage:${mapped}]]` : full;
    });
  }
  if (mediaIdMap.size > 0 && out.includes('media:')) {
    out = out.replace(/media:([a-zA-Z0-9_-]+)/g, (full, oldId: string) => {
      const mapped = mediaIdMap.get(oldId);
      return mapped ? `media:${mapped}` : full;
    });
  }

  if ((pageType === 'agenda' || pageType === 'kanban') && out.includes('{{today')) {
    try {
      const parsed = JSON.parse(out) as Record<string, unknown>;
      if (pageType === 'agenda' && Array.isArray(parsed.events)) {
        let changed = false;
        const events = parsed.events.map((ev) => {
          if (!ev || typeof ev !== 'object') return ev;
          const record = ev as Record<string, unknown>;
          if (typeof record.date === 'string') {
            const nextDate = resolveRelativeDateToken(record.date, now);
            if (nextDate !== record.date) {
              changed = true;
              return { ...record, date: nextDate };
            }
          }
          return ev;
        });
        if (changed) out = JSON.stringify({ ...parsed, events });
      } else if (pageType === 'kanban' && Array.isArray(parsed.columns)) {
        let changed = false;
        const columns = parsed.columns.map((col) => {
          if (!col || typeof col !== 'object') return col;
          const c = col as Record<string, unknown>;
          if (!Array.isArray(c.cards)) return col;
          const cards = c.cards.map((card) => {
            if (!card || typeof card !== 'object') return card;
            const k = card as Record<string, unknown>;
            if (typeof k.dueDate === 'string') {
              const nextDate = resolveRelativeDateToken(k.dueDate, now);
              if (nextDate !== k.dueDate) {
                changed = true;
                return { ...k, dueDate: nextDate };
              }
            }
            return card;
          });
          return { ...c, cards };
        });
        if (changed) out = JSON.stringify({ ...parsed, columns });
      }
    } catch {
      // Leave malformed JSON as-is so page parsers handle fallback gracefully.
    }
  }

  if (pageType === 'database' && noteIdMap.size > 0 && out.includes('"linkedNoteId"')) {
    try {
      const parsed = JSON.parse(out) as Record<string, unknown>;
      if (Array.isArray(parsed.rows)) {
        let changed = false;
        const rows = parsed.rows.map((row) => {
          if (!row || typeof row !== 'object') return row;
          const r = row as Record<string, unknown>;
          if (typeof r.linkedNoteId === 'string') {
            const mapped = noteIdMap.get(r.linkedNoteId);
            if (mapped && mapped !== r.linkedNoteId) {
              changed = true;
              return { ...r, linkedNoteId: mapped };
            }
          }
          return row;
        });
        if (changed) out = JSON.stringify({ ...parsed, rows });
      }
    } catch {
      // Leave malformed JSON as-is so page parsers handle fallback gracefully.
    }
  }

  return out;
}

function deduplicateSiblingName(
  desiredName: string,
  parentId: string | null,
  existingFolders: readonly WorkspaceFolder[],
): string {
  const siblings = existingFolders.filter((f) => !f.archived && f.parentId === parentId);
  if (!siblings.some((f) => sameNamePt(f.name, desiredName))) {
    return desiredName;
  }
  let suffix = 2;
  while (siblings.some((f) => sameNamePt(f.name, `${desiredName} (${suffix})`))) {
    suffix += 1;
  }
  return `${desiredName} (${suffix})`;
}

/**
 * Prepares a parsed project for collision-free insertion into an existing workspace:
 * generates fresh IDs for every folder, category, note, and media item, rewrites all internal
 * subpage/media references, resolves relative study-plan dates, places the root folder inside
 * its target parent or area folder, and deduplicates sibling folder names.
 */
export function planProjectImport(
  parsed: ParsedProjectArchive,
  existingFolders: readonly WorkspaceFolder[],
  options?: { targetParentFolderId?: string | null; now?: number },
): PlannedProjectImport {
  const now = options?.now ?? Date.now();
  const liveExisting = existingFolders.filter((f) => !f.archived);

  let destinationParentId: string | null = null;
  let newAreaFolder: WorkspaceFolder | null = null;
  let expandFolderId: string | null = null;
  let areaName: string | undefined;

  if (options?.targetParentFolderId !== undefined) {
    const validTarget =
      options.targetParentFolderId &&
      liveExisting.some((f) => f.id === options.targetParentFolderId)
        ? options.targetParentFolderId
        : null;
    destinationParentId = validTarget;
    expandFolderId = validTarget;
  } else if (parsed.area) {
    areaName = parsed.area.name;
    const existingArea = liveExisting.find(
      (f) => !f.parentId && sameNamePt(f.name, parsed.area!.name),
    );
    if (existingArea) {
      destinationParentId = existingArea.id;
      expandFolderId = existingArea.id;
    } else {
      newAreaFolder = {
        id: makePrefixedId('wsf'),
        name: parsed.area.name,
        ...(parsed.area.icon ? { icon: parsed.area.icon } : {}),
        parentId: null,
        collapsed: false,
        archived: false,
        createdAt: now,
      };
      destinationParentId = newAreaFolder.id;
    }
  }

  const folderIdMap = new Map<string, string>();
  for (const folder of parsed.folders) {
    folderIdMap.set(folder.id, makePrefixedId('wsf'));
  }

  const categoryIdMap = new Map<string, string>();
  for (const cat of parsed.categories) {
    categoryIdMap.set(cat.id, makePrefixedId('wsc'));
  }

  const noteIdMap = new Map<string, string>();
  for (const note of parsed.notes) {
    noteIdMap.set(note.id, randomUuid());
  }

  const mediaIdMap = new Map<string, string>();
  for (const rec of parsed.mediaRecords) {
    mediaIdMap.set(rec.id, makeMediaId());
  }

  const newRootId = folderIdMap.get(parsed.rootFolderId)!;
  const originalRoot = parsed.folders.find((f) => f.id === parsed.rootFolderId)!;
  const rootFolderName = deduplicateSiblingName(
    originalRoot.name,
    destinationParentId,
    liveExisting,
  );

  const remappedFolders: WorkspaceFolder[] = parsed.folders.map((f, idx) => {
    const id = folderIdMap.get(f.id)!;
    if (f.id === parsed.rootFolderId) {
      return {
        ...f,
        id,
        name: rootFolderName,
        parentId: destinationParentId,
        collapsed: false,
        archived: false,
        createdAt: now + idx + 1,
      };
    }
    return {
      ...f,
      id,
      parentId: (f.parentId && folderIdMap.get(f.parentId)) || newRootId,
      archived: false,
      createdAt: now + idx + 1,
    };
  });

  // Preserve original relative category order (sidebar sorts categories by createdAt ascending).
  const orderedCategories = [...parsed.categories].sort((a, b) => a.createdAt - b.createdAt);
  const remappedCategories: WorkspaceCategory[] = orderedCategories.map((c, idx) => ({
    ...c,
    id: categoryIdMap.get(c.id)!,
    folderId: (c.folderId && folderIdMap.get(c.folderId)) || newRootId,
    createdAt: now + idx,
  }));
  const newCatFolderMap = new Map(remappedCategories.map((c) => [c.id, c.folderId]));

  const remappedNotes: Note[] = parsed.notes.map((n) => {
    const id = noteIdMap.get(n.id)!;
    const categoryId = n.categoryId ? (categoryIdMap.get(n.categoryId) ?? null) : null;
    const folderId = categoryId
      ? (newCatFolderMap.get(categoryId) ?? newRootId)
      : (n.folderId && folderIdMap.get(n.folderId)) || newRootId;
    const parentId = n.parentId && n.parentId !== n.id ? (noteIdMap.get(n.parentId) ?? null) : null;
    const pageType = n.pageType ?? 'note';
    const content = n.lock
      ? ''
      : rewriteNoteReferences(n.content, pageType, noteIdMap, mediaIdMap, now);

    return {
      ...n,
      id,
      content,
      folderId,
      categoryId,
      parentId,
      archived: false,
    };
  });

  const remappedMedia: StoredMediaRecord[] = parsed.mediaRecords.map((rec) => {
    const id = mediaIdMap.get(rec.id)!;
    const ownerNoteId = rec.ownerNoteId ? (noteIdMap.get(rec.ownerNoteId) ?? undefined) : undefined;
    if (rec.encrypted) {
      const remappedEncryptedNoteId = noteIdMap.get(rec.encrypted.noteId) ?? rec.encrypted.noteId;
      return {
        ...rec,
        id,
        ownerNoteId: ownerNoteId ?? remappedEncryptedNoteId,
        encrypted: {
          ...rec.encrypted,
          noteId: remappedEncryptedNoteId,
        },
      };
    }
    return {
      ...rec,
      id,
      ...(ownerNoteId ? { ownerNoteId } : {}),
    };
  });

  const mappedFirstNoteId =
    (parsed.firstNoteId && noteIdMap.get(parsed.firstNoteId)) ||
    remappedNotes.find((n) => !n.parentId && !n.lock)?.id ||
    remappedNotes[0]?.id ||
    null;

  return {
    folders: [...(newAreaFolder ? [newAreaFolder] : []), ...remappedFolders],
    categories: remappedCategories,
    notes: remappedNotes,
    mediaRecords: remappedMedia,
    expandFolderId,
    rootFolderId: newRootId,
    rootFolderName,
    ...(areaName ? { areaName } : {}),
    firstNoteId: mappedFirstNoteId,
  };
}

/**
 * Pure helper: encrypts a project ZIP archive into a password-protected `POREPRJ1` envelope.
 */
export async function encryptProjectZipBytes(
  zipped: Uint8Array,
  password: string,
  iterations?: number,
): Promise<Uint8Array> {
  if (!isArchiveWebCryptoAvailable()) {
    throw new Error('Criptografia indisponível: acesse via HTTPS ou localhost.');
  }
  return encryptArchiveEnvelope(zipped, password, {
    magic: PROJECT_ENCRYPTED_MAGIC,
    ...(iterations ? { iterations } : {}),
  });
}

/**
 * Pure helper: decrypts a `POREPRJ1` (or `POREENC1`) password-protected project archive and parses it.
 */
export async function decryptProjectBytes(
  input: ArrayBuffer | Uint8Array,
  password: string,
  options?: { sanitizeSvg?: (blob: Blob) => Promise<Blob> },
): Promise<ParsedProjectArchive | null> {
  const plainBytes = await decryptArchiveEnvelope(input, password, {
    acceptedMagics: [PROJECT_ENCRYPTED_MAGIC, ENCRYPTED_MAGIC],
  });
  if (!plainBytes) return null;
  return inspectProjectBytes(plainBytes, options);
}

/**
 * Browser helper: inspects a Blob/File/ArrayBuffer as a Pore project, returning whether it is
 * ready, password-encrypted, or invalid.
 */
export async function inspectProjectFileDetailed(
  input: Blob | ArrayBuffer,
): Promise<
  | { kind: 'encrypted'; buffer: ArrayBuffer }
  | { kind: 'ready'; parsed: ParsedProjectArchive }
  | { kind: 'invalid' }
> {
  try {
    const buffer = input instanceof ArrayBuffer ? input : await input.arrayBuffer();
    const bytes = new Uint8Array(buffer);
    if (isEncryptedProjectBytes(bytes) || isEncryptedArchiveBytes(bytes, ENCRYPTED_MAGIC)) {
      return { kind: 'encrypted', buffer };
    }
    const { sanitizeSvgBlob } = await import('./mediaStore');
    const parsed = await inspectProjectBytes(buffer, { sanitizeSvg: sanitizeSvgBlob });
    return parsed ? { kind: 'ready', parsed } : { kind: 'invalid' };
  } catch {
    return { kind: 'invalid' };
  }
}

/**
 * Browser helper: decrypts an encrypted Pore project archive with SVG sanitization.
 */
export async function decryptProjectFile(
  buffer: ArrayBuffer,
  password: string,
): Promise<ParsedProjectArchive | null> {
  const { sanitizeSvgBlob } = await import('./mediaStore');
  return decryptProjectBytes(buffer, password, { sanitizeSvg: sanitizeSvgBlob });
}

/**
 * Browser helper: inspects a Blob/File/ArrayBuffer as a Pore project, applying SVG sanitization.
 */
export async function inspectProjectFile(
  input: Blob | ArrayBuffer,
): Promise<ParsedProjectArchive | null> {
  const buffer = input instanceof ArrayBuffer ? input : await input.arrayBuffer();
  const { sanitizeSvgBlob } = await import('./mediaStore');
  return inspectProjectBytes(buffer, { sanitizeSvg: sanitizeSvgBlob });
}

/**
 * Browser helper: computes subtree stats (notes, subfolders, media count & size) before exporting.
 */
export async function previewProjectExportSubtree(params: {
  rootFolderId: string;
  folders: readonly WorkspaceFolder[];
  categories: readonly WorkspaceCategory[];
  notes: readonly Note[];
}): Promise<ProjectExportPreview | null> {
  const subtree = extractProjectSubtree(params);
  if (!subtree) return null;
  const referencedMediaIds = collectProjectMediaIds(subtree.notes);
  const exportedNoteIds = new Set(subtree.notes.map((n) => n.id));
  const lockedNotesCount = subtree.notes.filter((n) => Boolean(n.lock)).length;

  let mediaCount = 0;
  let totalMediaBytes = 0;
  if (referencedMediaIds.size > 0 || lockedNotesCount > 0) {
    const { listAllRawMediaRecords } = await import('./mediaStore');
    const allMedia = await listAllRawMediaRecords();
    for (const rec of allMedia) {
      const ownedByExported =
        (rec.ownerNoteId && exportedNoteIds.has(rec.ownerNoteId)) ||
        (rec.encrypted?.noteId && exportedNoteIds.has(rec.encrypted.noteId));
      if (!referencedMediaIds.has(rec.id) && !ownedByExported) continue;
      mediaCount += 1;
      totalMediaBytes += Math.max(0, rec.size || rec.blob?.size || rec.encrypted?.ciphertext.byteLength || 0);
    }
  }

  return {
    rootFolderName: subtree.folders[0].name,
    folderCount: subtree.folders.length,
    categoryCount: subtree.categories.length,
    noteCount: subtree.notes.length,
    mediaCount,
    totalMediaBytes,
    lockedNotesCount,
  };
}

/**
 * Browser helper: exports a single folder (with its subfolders, categories, pages, subpages, and
 * optional local media / password encryption) as `.pore-project.json`, `.pore-project.zip`, or `.pore-project.pore`.
 */
export async function createProjectArchiveBlob(params: {
  rootFolderId: string;
  folders: readonly WorkspaceFolder[];
  categories: readonly WorkspaceCategory[];
  notes: readonly Note[];
  area?: PoreProjectArea;
  includeMedia?: boolean;
  password?: string;
}): Promise<{
  blob: Blob;
  filename: string;
  folderCount: number;
  noteCount: number;
  mediaCount: number;
  encrypted: boolean;
}> {
  const subtree = extractProjectSubtree({
    rootFolderId: params.rootFolderId,
    folders: params.folders,
    categories: params.categories,
    notes: params.notes,
  });
  if (!subtree) {
    throw new Error('Projeto não encontrado para exportação.');
  }

  const includeMedia = params.includeMedia !== false;
  const password = params.password?.trim() || '';
  const rootFolder = subtree.folders[0];
  const slug = slugifyProjectFilename(rootFolder.name);

  const referencedMediaIds = collectProjectMediaIds(subtree.notes);
  const exportedNoteIds = new Set(subtree.notes.map((n) => n.id));
  const hasLockedNotes = subtree.notes.some((n) => Boolean(n.lock));

  const mediaManifest: PoreProjectMediaManifestItem[] = [];
  const mediaBins: Record<string, Uint8Array> = {};

  if (includeMedia && (referencedMediaIds.size > 0 || hasLockedNotes)) {
    const { listAllRawMediaRecords } = await import('./mediaStore');
    const allMedia = await listAllRawMediaRecords();
    for (const rec of allMedia) {
      const ownedByExported =
        (rec.ownerNoteId && exportedNoteIds.has(rec.ownerNoteId)) ||
        (rec.encrypted?.noteId && exportedNoteIds.has(rec.encrypted.noteId));
      if (!referencedMediaIds.has(rec.id) && !ownedByExported) continue;

      if (rec.encrypted) {
        mediaBins[rec.id] = new Uint8Array(rec.encrypted.ciphertext.slice(0));
        mediaManifest.push({
          id: rec.id,
          name: rec.name,
          mime: rec.mime,
          size: rec.size,
          createdAt: rec.createdAt,
          ownerNoteId: rec.ownerNoteId,
          encrypted: {
            noteId: rec.encrypted.noteId,
            iv: rec.encrypted.iv,
          },
        });
      } else if (rec.blob) {
        mediaBins[rec.id] = new Uint8Array(await rec.blob.arrayBuffer());
        mediaManifest.push({
          id: rec.id,
          name: rec.name,
          mime: rec.mime,
          size: rec.size,
          createdAt: rec.createdAt,
          ...(rec.ownerNoteId && exportedNoteIds.has(rec.ownerNoteId)
            ? { ownerNoteId: rec.ownerNoteId }
            : {}),
        });
      }
    }
  }

  const payload: PoreProjectPayload = {
    app: PROJECT_APP_ID,
    kind: PROJECT_KIND,
    version: PROJECT_VERSION,
    exportedAt: Date.now(),
    ...(params.area ? { area: params.area } : {}),
    rootFolderId: rootFolder.id,
    ...(subtree.firstNoteId ? { firstNoteId: subtree.firstNoteId } : {}),
    folders: subtree.folders,
    categories: subtree.categories,
    notes: subtree.notes,
    ...(mediaManifest.length > 0 ? { mediaManifest } : {}),
  };

  if (password) {
    const zipped = await buildProjectZipBytes(payload, mediaBins);
    const encrypted = await encryptProjectZipBytes(zipped, password);
    return {
      blob: new Blob([toArrayBuffer(encrypted)], { type: 'application/octet-stream' }),
      filename: `${slug}.pore-project.pore`,
      folderCount: subtree.folders.length,
      noteCount: subtree.notes.length,
      mediaCount: mediaManifest.length,
      encrypted: true,
    };
  }

  if (mediaManifest.length === 0) {
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json;charset=utf-8',
    });
    return {
      blob,
      filename: `${slug}.pore-project.json`,
      folderCount: subtree.folders.length,
      noteCount: subtree.notes.length,
      mediaCount: 0,
      encrypted: false,
    };
  }

  const zipped = await buildProjectZipBytes(payload, mediaBins);
  return {
    blob: new Blob([toArrayBuffer(zipped)], { type: 'application/zip' }),
    filename: `${slug}.pore-project.zip`,
    folderCount: subtree.folders.length,
    noteCount: subtree.notes.length,
    mediaCount: mediaManifest.length,
    encrypted: false,
  };
}
