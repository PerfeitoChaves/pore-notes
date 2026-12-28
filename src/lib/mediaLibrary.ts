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

export function parseMediaLibraryIds(content: string): string[] {
  if (!content) return [];
  try {
    const parsed = JSON.parse(content) as { version?: number; refs?: unknown } | null;
    if (parsed && typeof parsed === 'object' && Array.isArray(parsed.refs)) {
      const fromRefs: string[] = [];
      for (const entry of parsed.refs) {
        const id = toCleanMediaId(entry);
        if (id) fromRefs.push(id);
      }
      return dedupeIds(fromRefs);
    }
  } catch {
    // Fall back to scanning raw text for `media:<id>` refs
  }
  return dedupeIds(extractAllMediaIdsFromText(content));
}

export function serializeMediaLibraryIds(ids: readonly string[]): string {
  const unique = dedupeIds(ids);
  return JSON.stringify({
    version: 1,
    refs: unique.map((id) => `${MEDIA_REF_PREFIX}${id}`),
  });
}

export function addLibraryMediaIds(content: string, idsToAdd: readonly string[]): string {
  return serializeMediaLibraryIds([...parseMediaLibraryIds(content), ...idsToAdd]);
}

export function removeLibraryMediaIds(content: string, idsToRemove: readonly string[]): string {
  const drop = new Set(dedupeIds(idsToRemove));
  return serializeMediaLibraryIds(parseMediaLibraryIds(content).filter((id) => !drop.has(id)));
}
