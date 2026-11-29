import {
  deleteMediaRecordsByIds,
  extractAllMediaIdsFromText,
  listAllRawMediaRecords,
} from './mediaStore';
import { getSafeActivityNoteLabel } from './activityLog';
import type { Note } from '../types/note';

export type MediaDiagKind = 'image' | 'audio' | 'video' | 'document';

export interface MediaDiagnosticItem {
  id: string;
  src: string;
  name: string;
  mime: string;
  kind: MediaDiagKind;
  size: number;
  createdAt: number;
  encrypted: boolean;
  referencedByNotes: { id: string; title: string }[];
  referencedInSnapshots: boolean;
  isOrphan: boolean;
}

export interface MediaDiagnosticsReport {
  items: MediaDiagnosticItem[];
  totalCount: number;
  totalBytes: number;
  imageBytes: number;
  audioVideoBytes: number;
  docBytes: number;
  orphanCount: number;
  orphanBytes: number;
  hasLockedNotes: boolean;
  quotaUsedBytes?: number;
  quotaTotalBytes?: number;
}

function classifyMime(mime: string, name: string): MediaDiagKind {
  const m = mime.toLowerCase();
  const n = name.toLowerCase();
  if (m.startsWith('image/') || /\.(png|jpe?g|webp|gif|svg|bmp)$/i.test(n)) return 'image';
  if (m.startsWith('audio/') || m.startsWith('video/') || /\.(mp3|wav|ogg|m4a|mp4|webm|mov)$/i.test(n)) {
    return 'audio';
  }
  return 'document';
}

async function collectMediaIdsFromVersionHistory(): Promise<Set<string>> {
  const found = new Set<string>();
  if (typeof indexedDB === 'undefined') return found;
  try {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open('pore.versions.v1', 1);
      req.onupgradeneeded = () => {
        const d = req.result;
        if (!d.objectStoreNames.contains('snapshots')) {
          const store = d.createObjectStore('snapshots', { keyPath: 'id' });
          store.createIndex('byNote', 'noteId', { unique: false });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });

    const rows = await new Promise<{ content?: string }[]>((resolve, reject) => {
      const tx = db.transaction('snapshots', 'readonly');
      const req = tx.objectStore('snapshots').getAll();
      req.onsuccess = () => resolve((req.result as { content?: string }[]) ?? []);
      req.onerror = () => reject(req.error);
    });

    for (const row of rows) {
      if (typeof row?.content === 'string') {
        for (const id of extractAllMediaIdsFromText(row.content)) {
          found.add(id);
        }
      }
    }
  } catch {
    // Ignore IDB errors
  }
  return found;
}

/**
 * Inspects all persisted media blobs against active notes, trash/archive, locked notes, and version snapshots.
 */
export async function inspectWorkspaceMedia(
  notes: Note[],
  unlockedIds: Set<string>,
): Promise<MediaDiagnosticsReport> {
  const [rawRecords, snapshotMediaIds] = await Promise.all([
    listAllRawMediaRecords(),
    collectMediaIdsFromVersionHistory(),
  ]);

  const noteRefsByMedia = new Map<string, { id: string; title: string }[]>();
  let hasLockedNotes = false;

  for (const n of notes) {
    if (n.lock && !unlockedIds.has(n.id)) {
      hasLockedNotes = true;
      continue;
    }
    const label = getSafeActivityNoteLabel(n, unlockedIds);
    for (const mediaId of extractAllMediaIdsFromText(n.content)) {
      const arr = noteRefsByMedia.get(mediaId) ?? [];
      arr.push({ id: n.id, title: label });
      noteRefsByMedia.set(mediaId, arr);
    }
  }

  let totalBytes = 0;
  let imageBytes = 0;
  let audioVideoBytes = 0;
  let docBytes = 0;
  let orphanCount = 0;
  let orphanBytes = 0;

  const items: MediaDiagnosticItem[] = rawRecords
    .map((rec) => {
      const kind = classifyMime(rec.mime, rec.name);
      const refs = noteRefsByMedia.get(rec.id) ?? [];
      const inSnap = snapshotMediaIds.has(rec.id);
      const ownerId = rec.ownerNoteId ?? rec.encrypted?.noteId;
      const ownedByLocked = Boolean(ownerId && !unlockedIds.has(ownerId) && notes.some((n) => n.id === ownerId && Boolean(n.lock)));
      // Never flag an item as orphan if locked notes exist without clear ownership or if encrypted for locked note
      const isOrphan =
        refs.length === 0 &&
        !inSnap &&
        !ownedByLocked &&
        !(hasLockedNotes && !ownerId);

      totalBytes += rec.size;
      if (kind === 'image') imageBytes += rec.size;
      else if (kind === 'audio' || kind === 'video') audioVideoBytes += rec.size;
      else docBytes += rec.size;

      if (isOrphan) {
        orphanCount += 1;
        orphanBytes += rec.size;
      }

      return {
        id: rec.id,
        src: `media:${rec.id}`,
        name: rec.name,
        mime: rec.mime,
        kind,
        size: rec.size,
        createdAt: rec.createdAt,
        encrypted: Boolean(rec.encrypted),
        referencedByNotes: refs,
        referencedInSnapshots: inSnap,
        isOrphan,
      };
    })
    .sort((a, b) => b.size - a.size);

  let quotaUsedBytes: number | undefined;
  let quotaTotalBytes: number | undefined;
  try {
    if (typeof navigator !== 'undefined' && navigator.storage?.estimate) {
      const est = await navigator.storage.estimate();
      if (typeof est.usage === 'number') quotaUsedBytes = est.usage;
      if (typeof est.quota === 'number') quotaTotalBytes = est.quota;
    }
  } catch {
    // Ignore storage estimate failure
  }

  return {
    items,
    totalCount: items.length,
    totalBytes,
    imageBytes,
    audioVideoBytes,
    docBytes,
    orphanCount,
    orphanBytes,
    hasLockedNotes,
    quotaUsedBytes,
    quotaTotalBytes,
  };
}

export async function purgeOrphanMedia(ids: string[]): Promise<number> {
  return deleteMediaRecordsByIds(ids);
}
