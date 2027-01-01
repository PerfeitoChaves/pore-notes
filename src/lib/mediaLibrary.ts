/**
 * Pure manifest helpers for the internal system media library record.
 * Keeping standalone Galeria/Arquivos media IDs as `media:<id>` refs inside a
 * hidden system record lets Drive sync, backup/restore, and orphan checks track
 * them with zero database schema changes and zero fake user pages.
 */
import { extractAllMediaIdsFromText } from './mediaRefs.ts';

export const SYSTEM_MEDIA_LIBRARY_NOTE_ID = '__pore_system_media_library__';
export const MEDIA_LIBRARY_TITLE = 'Biblioteca de mídia';

const MEDIA_ID_RE = /^[a-zA-Z0-9_-]+$/;
const MEDIA_REF_PREFIX = 'media:';
/** Kept in place of a folder for a file put outside all of them. No folder has this id. */
const LIBRARY_ROOT = '/';

function toCleanMediaId(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  const id = trimmed.startsWith(MEDIA_REF_PREFIX)
    ? trimmed.slice(MEDIA_REF_PREFIX.length)
    : trimmed;
  return MEDIA_ID_RE.test(id) ? id : null;
}

function dedupeIds(ids: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of ids) {
    const id = toCleanMediaId(raw);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  return out;
}

export interface MediaLibraryManifest {
  ids: string[];
  /** Explicit folder override per bare media ID (no `media:` prefix to avoid false orphan-check hits). */
  folders: Record<string, string>;
  /** Custom display name override per bare media ID. */
  names: Record<string, string>;
}

function cleanRecordMap(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: Record<string, string> = {};
  for (const [key, val] of Object.entries(raw as Record<string, unknown>)) {
    const id = toCleanMediaId(key);
    if (!id || typeof val !== 'string') continue;
    const trimmed = val.trim();
    if (!trimmed) continue;
    out[id] = trimmed;
  }
  return out;
}

export function parseMediaLibraryManifest(content: string): MediaLibraryManifest {
  if (!content) return { ids: [], folders: {}, names: {} };
  try {
    const parsed = JSON.parse(content) as {
      version?: number;
      refs?: unknown;
      folders?: unknown;
      names?: unknown;
    } | null;
    if (parsed && typeof parsed === 'object') {
      const fromRefs: string[] = [];
      if (Array.isArray(parsed.refs)) {
        for (const entry of parsed.refs) {
          const id = toCleanMediaId(entry);
          if (id) fromRefs.push(id);
        }
      }
      return {
        ids: dedupeIds(fromRefs),
        folders: cleanRecordMap(parsed.folders),
        names: cleanRecordMap(parsed.names),
      };
    }
  } catch {
    // Fall back to scanning raw text for `media:<id>` refs
  }
  return {
    ids: dedupeIds(extractAllMediaIdsFromText(content)),
    folders: {},
    names: {},
  };
}

function serializeMediaLibraryManifest(manifest: MediaLibraryManifest): string {
  const unique = dedupeIds(manifest.ids);
  const folders = cleanRecordMap(manifest.folders);
  const names = cleanRecordMap(manifest.names);
  const out: {
    version: 1;
    refs: string[];
    folders?: Record<string, string>;
    names?: Record<string, string>;
  } = {
    version: 1,
    refs: unique.map((id) => `${MEDIA_REF_PREFIX}${id}`),
  };
  if (Object.keys(folders).length > 0) out.folders = folders;
  if (Object.keys(names).length > 0) out.names = names;
  return JSON.stringify(out);
}

export function parseMediaLibraryIds(content: string): string[] {
  return parseMediaLibraryManifest(content).ids;
}

export function serializeMediaLibraryIds(ids: readonly string[]): string {
  return serializeMediaLibraryManifest({ ids: [...ids], folders: {}, names: {} });
}

export function addLibraryMediaIds(content: string, idsToAdd: readonly string[]): string {
  const manifest = parseMediaLibraryManifest(content);
  return serializeMediaLibraryManifest({
    ...manifest,
    ids: [...manifest.ids, ...idsToAdd],
  });
}

export function removeLibraryMediaIds(content: string, idsToRemove: readonly string[]): string {
  const drop = new Set(dedupeIds(idsToRemove));
  const manifest = parseMediaLibraryManifest(content);
  const folders = { ...manifest.folders };
  const names = { ...manifest.names };
  for (const id of drop) {
    delete folders[id];
    delete names[id];
  }
  return serializeMediaLibraryManifest({
    ids: manifest.ids.filter((id) => !drop.has(id)),
    folders,
    names,
  });
}

export function setLibraryMediaFolder(
  content: string,
  mediaId: string,
  folderId: string | null,
): string {
  const id = toCleanMediaId(mediaId);
  if (!id) return content;
  const manifest = parseMediaLibraryManifest(content);
  const folders = { ...manifest.folders };
  // Just taking the folder out would send a file used by a page back to the folder of that page.
  folders[id] = folderId?.trim() || LIBRARY_ROOT;
  return serializeMediaLibraryManifest({ ...manifest, folders });
}

/** Puts back what had been chosen for each file: with nothing chosen, it goes where its page is. */
export function restoreLibraryMediaFolders(
  content: string,
  files: readonly { id: string; folder: string | null }[],
): string {
  const manifest = parseMediaLibraryManifest(content);
  const folders = { ...manifest.folders };
  for (const { id, folder } of files) {
    if (folder) folders[id] = folder;
    else delete folders[id];
  }
  return serializeMediaLibraryManifest({ ...manifest, folders });
}

/** The folder a file shows up in: the one chosen for it, or else the one of the page that uses it. */
export function resolveLibraryFolder(
  manifest: MediaLibraryManifest,
  mediaId: string,
  validFolderIds: ReadonlySet<string>,
  pageFolderId: string | null,
): string | null {
  const chosen = manifest.folders[mediaId];
  if (chosen === LIBRARY_ROOT) return null;
  return chosen && validFolderIds.has(chosen) ? chosen : pageFolderId;
}

export function setLibraryMediaName(
  content: string,
  mediaId: string,
  name: string | null,
): string {
  const id = toCleanMediaId(mediaId);
  if (!id) return content;
  const manifest = parseMediaLibraryManifest(content);
  const names = { ...manifest.names };
  const cleanName = name?.trim() || '';
  if (cleanName) {
    names[id] = cleanName;
  } else {
    delete names[id];
  }
  return serializeMediaLibraryManifest({ ...manifest, names });
}

export function pruneLibraryFolderIds(
  content: string,
  removedFolderIds: readonly string[],
): string {
  const drop = new Set(removedFolderIds.filter(Boolean));
  if (drop.size === 0) return content;
  const manifest = parseMediaLibraryManifest(content);
  let changed = false;
  const folders: Record<string, string> = {};
  for (const [id, folderId] of Object.entries(manifest.folders)) {
    if (drop.has(folderId)) {
      changed = true;
    } else {
      folders[id] = folderId;
    }
  }
  if (!changed) return content;
  return serializeMediaLibraryManifest({ ...manifest, folders });
}
