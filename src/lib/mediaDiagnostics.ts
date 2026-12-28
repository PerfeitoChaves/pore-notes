import { deleteMediaRecordsByIds, listAllRawMediaRecords } from './mediaStore';
import { mediaInUse } from './mediaRefs.ts';
import { readMediaHistory } from './versionHistory';
import { getSafeActivityNoteLabel } from './activityLog';
import { isMediaLibraryNote, isSystemNote } from './pageTypes';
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
  inLibrary?: boolean;
  inSystem?: boolean;
  isOrphan: boolean;
}

export interface MediaDiagnosticsReport {
  items: MediaDiagnosticItem[];
  historyCount: number;
  totalCount: number;
  totalBytes: number;
  imageBytes: number;
  audioVideoBytes: number;
  docBytes: number;
  orphanCount: number;
  orphanBytes: number;
  hasLockedNotes: boolean;
  /** A page or a version with a PIN does not say which files it uses, so none is known to be unused. */
  unsaid: boolean;
  /** Media IDs cited by visible notes/library that are not currently stored locally. */
  missingIds: string[];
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

/**
 * Inspects all persisted media blobs against active notes, trash/archive, locked notes, and version snapshots.
 */
export async function inspectWorkspaceMedia(
  notes: Note[],
  unlockedIds: Set<string>,
): Promise<MediaDiagnosticsReport> {
  const [rawRecords, history] = await Promise.all([
    listAllRawMediaRecords(),
    readMediaHistory(new Set(notes.map((n) => n.id))),
  ]);

  const noteRefsByMedia = new Map<string, { id: string; title: string }[]>();
  const libraryMediaIds = new Set<string>();
  const systemMediaIds = new Set<string>();
  const referencedMediaIds = new Set<string>();
  const canRead = (n: Note) => !n.lock || unlockedIds.has(n.id);
  const hasLockedNotes = !notes.every(canRead);
  let unsaid = history.protectedOwners.size > 0;

  for (const n of notes) {
    const { open, locked, silent } = mediaInUse([n], canRead);
    if (silent.size) unsaid = true;
    const allIds = [...open, ...locked];
    for (const mediaId of allIds) referencedMediaIds.add(mediaId);
    if (isMediaLibraryNote(n)) {
      for (const mediaId of allIds) libraryMediaIds.add(mediaId);
      continue;
    }
    if (isSystemNote(n)) {
      for (const mediaId of allIds) systemMediaIds.add(mediaId);
      continue;
    }
    const label = getSafeActivityNoteLabel(n, unlockedIds);
    for (const mediaId of allIds) {
      const arr = noteRefsByMedia.get(mediaId) ?? [];
      arr.push({ id: n.id, title: label });
      noteRefsByMedia.set(mediaId, arr);
    }
  }

  const storedIds = new Set(rawRecords.map((rec) => rec.id));
  const missingIds = [...referencedMediaIds].filter((id) => !storedIds.has(id));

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
      const inLibrary = libraryMediaIds.has(rec.id);
      const inSystem = systemMediaIds.has(rec.id);
      const inSnap = history.references.has(rec.id);
      const ownerId = rec.ownerNoteId ?? rec.encrypted?.noteId;
      const isOrphan = refs.length === 0 && !inLibrary && !inSystem && !inSnap && !rec.encrypted && !unsaid;
      const hidden = Boolean(rec.encrypted && (!ownerId || !unlockedIds.has(ownerId)));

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
        name: hidden ? 'Anexo protegido' : rec.name,
        mime: rec.mime,
        kind,
        size: rec.size,
        createdAt: rec.createdAt,
        encrypted: Boolean(rec.encrypted),
        referencedByNotes: refs,
        referencedInSnapshots: inSnap,
        inLibrary,
        inSystem,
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
    historyCount: history.count,
    totalCount: items.length,
    totalBytes,
    imageBytes,
    audioVideoBytes,
    docBytes,
    orphanCount,
    orphanBytes,
    hasLockedNotes,
    unsaid,
    missingIds,
    quotaUsedBytes,
    quotaTotalBytes,
  };
}

export async function purgeOrphanMedia(
  ids: string[], notes: Note[], unlocked: Set<string>, stillCurrent: () => boolean,
): Promise<number> {
  // Never delete based only on the report that was visible when the panel opened.
  const report = await inspectWorkspaceMedia(notes, unlocked);
  const selected = new Set(ids);
  const safe = report.items.filter(item => item.isOrphan && selected.has(item.id));
  if (!stillCurrent() || safe.length !== selected.size) {
    throw new Error('O uso dos anexos mudou. Confira a lista novamente.');
  }
  const count = await deleteMediaRecordsByIds(safe.map(item => item.id));
  if (count !== safe.length) throw new Error('Não foi possível remover os anexos.');
  return count;
}
