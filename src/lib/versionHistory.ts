import { randomToken } from './randomId.ts';
import type { Note, NoteLockPayload, PageType } from '../types/note';
import { extractAllMediaIdsFromText } from './mediaRefs.ts';
import {
  decryptNotePayload,
  encryptWithSessionKey,
  getActiveSessionKey,
  type SessionNoteKey,
} from './noteLock';

const VERSION_DB_NAME = 'pore.versions.v1';
const VERSION_STORE_NAME = 'snapshots';
const VERSION_DB_VERSION = 1;
const MAX_SNAPSHOTS_PER_NOTE = 25;

export type VersionSnapshotReason =
  | 'auto'
  | 'manual'
  | 'pre-restore'
  | 'pre-image-edit'
  | 'drive-conflict';

export const VERSION_CONFLICTS_EVENT = 'pore-drive-conflicts-changed';

function emitDriveConflictsChanged(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(VERSION_CONFLICTS_EVENT));
  }
}

export interface StoredVersionSnapshot {
  id: string;
  noteId: string;
  createdAt: number;
  reason: VersionSnapshotReason;
  pageType?: PageType;
  wordCount: number;
  title: string;
  content: string;
  lock?: NoteLockPayload;
  /** Which side of a Google Drive conflict this preserved copy holds. */
  conflictSide?: 'local' | 'remote';
  /** Original `note.updatedAt` of the losing copy when a conflict occurred. */
  noteUpdatedAt?: number;
}

export interface DecodedVersionSnapshot {
  id: string;
  noteId: string;
  createdAt: number;
  reason: VersionSnapshotReason;
  pageType: PageType;
  wordCount: number;
  title: string;
  content: string;
  lockedUnavailable: boolean;
  conflictSide?: 'local' | 'remote';
  noteUpdatedAt?: number;
}

let dbPromise: Promise<IDBDatabase> | null = null;

function openVersionDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB indisponível.'));
      return;
    }
    const req = indexedDB.open(VERSION_DB_NAME, VERSION_DB_VERSION);
    req.onupgradeneeded = () => {
      const database = req.result;
      if (!database.objectStoreNames.contains(VERSION_STORE_NAME)) {
        const store = database.createObjectStore(VERSION_STORE_NAME, { keyPath: 'id' });
        store.createIndex('byNote', 'noteId', { unique: false });
      }
    };
    req.onblocked = () => {
      dbPromise = null;
      reject(new Error('Feche outras abas para atualizar o histórico de versões.'));
    };
    req.onsuccess = () => {
      const database = req.result;
      database.onversionchange = () => {
        database.close();
        dbPromise = null;
      };
      resolve(database);
    };
    req.onerror = () => {
      dbPromise = null;
      reject(req.error ?? new Error('Erro ao abrir histórico de versões.'));
    };
  });
  return dbPromise;
}

function makeSnapshotId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `ver_${crypto.randomUUID()}`;
  }
  return `ver_${Date.now().toString(36)}_${randomToken(6)}`;
}

function countWords(title: string, content: string): number {
  const clean = `${title} ${content}`.trim();
  if (!clean) return 0;
  return clean.split(/\s+/).filter(Boolean).length;
}

async function getRawSnapshotsForNote(
  database: IDBDatabase,
  noteId: string,
): Promise<StoredVersionSnapshot[]> {
  return new Promise((resolve, reject) => {
    const tx = database.transaction(VERSION_STORE_NAME, 'readonly');
    const index = tx.objectStore(VERSION_STORE_NAME).index('byNote');
    const req = index.getAll(noteId);
    req.onsuccess = () => {
      const items = (req.result as StoredVersionSnapshot[] | undefined) ?? [];
      items.sort((a, b) => b.createdAt - a.createdAt);
      resolve(items);
    };
    req.onerror = () => reject(req.error);
  });
}

/**
 * Saves a local snapshot of the note. Protected notes are always encrypted
 * with their active non-extractable Web Crypto session key before persistence.
 */
export async function saveNoteVersionSnapshot(
  note: Note,
  reason: VersionSnapshotReason = 'auto',
  serialized = false,
  meta?: { conflictSide?: 'local' | 'remote'; noteUpdatedAt?: number },
): Promise<boolean> {
  try {
    const database = await openVersionDb();
    let storedTitle = note.title;
    let storedContent = note.content;
    let storedLock: NoteLockPayload | undefined;

    if (serialized && note.lock) {
      storedLock = note.lock;
      storedContent = '';
    } else if (note.lock) {
      const sk = getActiveSessionKey(note.id);
      if (!sk) {
        // Never persist plaintext or unverified snapshot for a locked note
        return false;
      }
      const encSk = { ...sk, hideTitle: true };
      storedLock = await encryptWithSessionKey(
        { content: note.content, title: note.title, icon: note.icon },
        encSk,
      );
      storedTitle = '';
      storedContent = '';
    }

    const existing = await getRawSnapshotsForNote(database, note.id);
    const snap: StoredVersionSnapshot = {
      id: makeSnapshotId(),
      noteId: note.id,
      createdAt: Date.now(),
      reason,
      pageType: note.pageType,
      wordCount: storedLock ? 0 : countWords(note.title, note.content),
      title: storedTitle,
      content: storedContent,
      ...(storedLock ? { lock: storedLock } : {}),
      ...(meta?.conflictSide ? { conflictSide: meta.conflictSide } : {}),
      ...(typeof meta?.noteUpdatedAt === 'number' ? { noteUpdatedAt: meta.noteUpdatedAt } : {}),
    };

    // Never auto-prune unresolved Google Drive conflict copies.
    const prunable = existing.filter((item) => item.reason !== 'drive-conflict');
    const toDelete =
      prunable.length >= MAX_SNAPSHOTS_PER_NOTE
        ? prunable.slice(MAX_SNAPSHOTS_PER_NOTE - 1).map((item) => item.id)
        : [];

    const saved = await new Promise<boolean>((resolve) => {
      const tx = database.transaction(VERSION_STORE_NAME, 'readwrite');
      const store = tx.objectStore(VERSION_STORE_NAME);
      store.put(snap);
      for (const oldId of toDelete) {
        store.delete(oldId);
      }
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
      tx.onabort = () => resolve(false);
    });
    if (saved && reason === 'drive-conflict') {
      emitDriveConflictsChanged();
    }
    return saved;
  } catch {
    return false;
  }
}

function base64ToArrayBuffer(b64: string): ArrayBuffer {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

async function decryptSnapshotWithKey(
  lock: NoteLockPayload,
  sk: SessionNoteKey,
): Promise<{ title: string; content: string } | null> {
  if (lock.v !== 'aes-gcm' || typeof crypto === 'undefined' || !crypto.subtle) {
    return null;
  }
  try {
    const iv = base64ToArrayBuffer(lock.iv);
    const cipher = base64ToArrayBuffer(lock.ciphertext);
    const plain = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv },
      sk.key,
      cipher,
    );
    const parsed = JSON.parse(new TextDecoder().decode(plain)) as {
      ok?: string;
      content?: string;
      title?: string;
    };
    if (parsed.ok !== 'pore' || typeof parsed.content !== 'string') return null;
    return {
      title: typeof parsed.title === 'string' ? parsed.title : '',
      content: parsed.content,
    };
  } catch {
    return null;
  }
}

async function decryptSnapshotWithSessionKey(
  lock: NoteLockPayload,
  noteId: string,
): Promise<{ title: string; content: string } | null> {
  const sk = getActiveSessionKey(noteId);
  if (!sk) return null;
  return decryptSnapshotWithKey(lock, sk);
}

export async function listNoteVersionSnapshots(
  noteId: string,
): Promise<DecodedVersionSnapshot[]> {
  try {
    const database = await openVersionDb();
    const rawList = await getRawSnapshotsForNote(database, noteId);
    const out: DecodedVersionSnapshot[] = [];

    for (const item of rawList) {
      let title = item.title;
      let content = item.content;
      let wordCount = item.wordCount;
      let lockedUnavailable = false;

      if (item.lock) {
        const decrypted = await decryptSnapshotWithSessionKey(item.lock, noteId);
        if (decrypted) {
          title = item.lock.hideTitle ? decrypted.title : (decrypted.title || item.title);
          content = decrypted.content;
          wordCount = countWords(title, content);
        } else {
          lockedUnavailable = true;
          wordCount = 0;
        }
      }

      out.push({
        id: item.id,
        noteId: item.noteId,
        createdAt: item.createdAt,
        reason: item.reason,
        pageType: item.pageType ?? 'note',
        wordCount,
        title,
        content,
        lockedUnavailable,
        ...(item.conflictSide ? { conflictSide: item.conflictSide } : {}),
        ...(typeof item.noteUpdatedAt === 'number' ? { noteUpdatedAt: item.noteUpdatedAt } : {}),
      });
    }

    return out;
  } catch {
    return [];
  }
}

/**
 * Lists all unresolved Google Drive conflict snapshots across the workspace (newest first).
 */
export async function listPendingDriveConflicts(): Promise<DecodedVersionSnapshot[]> {
  try {
    const database = await openVersionDb();
    const allRaw = await new Promise<StoredVersionSnapshot[]>((resolve, reject) => {
      const tx = database.transaction(VERSION_STORE_NAME, 'readonly');
      const req = tx.objectStore(VERSION_STORE_NAME).getAll();
      req.onsuccess = () => resolve((req.result as StoredVersionSnapshot[] | undefined) ?? []);
      req.onerror = () => reject(req.error);
    });
    const conflictRaw = allRaw
      .filter((item) => item.reason === 'drive-conflict')
      .sort((a, b) => b.createdAt - a.createdAt);

    const out: DecodedVersionSnapshot[] = [];
    for (const item of conflictRaw) {
      let title = item.title;
      let content = item.content;
      let wordCount = item.wordCount;
      let lockedUnavailable = false;
      if (item.lock) {
        const decrypted = await decryptSnapshotWithSessionKey(item.lock, item.noteId);
        if (decrypted) {
          title = item.lock.hideTitle ? decrypted.title : (decrypted.title || item.title);
          content = decrypted.content;
          wordCount = countWords(title, content);
        } else {
          lockedUnavailable = true;
          wordCount = 0;
        }
      }
      out.push({
        id: item.id,
        noteId: item.noteId,
        createdAt: item.createdAt,
        reason: item.reason,
        pageType: item.pageType ?? 'note',
        wordCount,
        title,
        content,
        lockedUnavailable,
        ...(item.conflictSide ? { conflictSide: item.conflictSide } : {}),
        ...(typeof item.noteUpdatedAt === 'number' ? { noteUpdatedAt: item.noteUpdatedAt } : {}),
      });
    }
    return out;
  } catch {
    return [];
  }
}

/** Deletes a single version snapshot (used when resolving and dismissing a Drive conflict copy). */
export async function deleteVersionSnapshot(snapshotId: string): Promise<boolean> {
  if (!snapshotId) return false;
  try {
    const database = await openVersionDb();
    const ok = await new Promise<boolean>((resolve) => {
      const tx = database.transaction(VERSION_STORE_NAME, 'readwrite');
      tx.objectStore(VERSION_STORE_NAME).delete(snapshotId);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
      tx.onabort = () => resolve(false);
    });
    if (ok) emitDriveConflictsChanged();
    return ok;
  } catch {
    return false;
  }
}

/** Clears all stored version snapshots when restoring a full workspace backup. */
export async function clearAllVersionSnapshots(): Promise<void> {
  try {
    const database = await openVersionDb();
    await new Promise<void>((resolve) => {
      const tx = database.transaction(VERSION_STORE_NAME, 'readwrite');
      tx.objectStore(VERSION_STORE_NAME).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    });
    emitDriveConflictsChanged();
  } catch {
    // Ignore clear failure
  }
}

export async function unlockVersionSnapshotsWithSecret(
  noteId: string,
  secret: string,
): Promise<DecodedVersionSnapshot[]> {
  try {
    const database = await openVersionDb();
    const rawList = await getRawSnapshotsForNote(database, noteId);
    const out: DecodedVersionSnapshot[] = [];
    for (const item of rawList) {
      if (!item.lock) {
        out.push({
          id: item.id,
          noteId: item.noteId,
          createdAt: item.createdAt,
          reason: item.reason,
          pageType: item.pageType ?? 'note',
          wordCount: item.wordCount,
          title: item.title,
          content: item.content,
          lockedUnavailable: false,
        });
        continue;
      }
      const res = await decryptNotePayload(item.lock, secret);
      const title = res
        ? item.lock.hideTitle
          ? (res.title ?? '')
          : (res.title || item.title)
        : item.title;
      const content = res?.content ?? '';
      out.push({
        id: item.id,
        noteId: item.noteId,
        createdAt: item.createdAt,
        reason: item.reason,
        pageType: item.pageType ?? 'note',
        wordCount: res ? countWords(title, content) : 0,
        title,
        content,
        lockedUnavailable: !res,
      });
    }
    return out;
  } catch {
    return [];
  }
}

/**
 * What the versions of these pages show. The ones of a page that a sync took away stay stored, but
 * nobody can reach them. `protectedOwners`: pages with a locked version that does not say what it shows.
 *
 * It reads through the same connection as the editor. If the scan fails, callers must not conclude
 * that an attachment is unreferenced.
 */
export async function readMediaHistory(pages: { has: (id: string) => boolean }) {
  const db = await openVersionDb();
  return new Promise<{ count: number; references: Set<string>; protectedOwners: Set<string> }>((resolve, reject) => {
    const tx = db.transaction(VERSION_STORE_NAME, 'readonly');
    const req = tx.objectStore(VERSION_STORE_NAME).openCursor();
    const protectedOwners = new Set<string>();
    const references = new Set<string>();
    let count = 0;
    req.onsuccess = () => {
      const cursor = req.result;
      if (!cursor) return;
      const row = cursor.value as StoredVersionSnapshot;
      count++;
      if (pages.has(row.noteId)) {
        const shown = row.lock ? row.lock.media : extractAllMediaIdsFromText(row.content);
        if (!shown) protectedOwners.add(row.noteId);
        for (const id of shown ?? []) references.add(id);
      }
      cursor.continue();
    };
    tx.oncomplete = () => resolve({ count, references, protectedOwners });
    tx.onabort = () => reject(tx.error ?? new Error('Histórico indisponível.'));
  });
}

/**
 * Versions locked by one up to 1.0.132 do not say which files they show, and any might be in them.
 * With their page open they are read, once, and say it from then on.
 */
export async function listFilesOfLockedVersions(noteId: string, sk: SessionNoteKey): Promise<void> {
  const database = await openVersionDb();
  const lists = new Map<string, { iv: string; media: string[] }>();
  for (const { id, lock } of await getRawSnapshotsForNote(database, noteId)) {
    if (!lock || lock.media) continue;
    const version = await decryptSnapshotWithKey(lock, sk);
    if (version) lists.set(id, { iv: lock.iv, media: extractAllMediaIdsFromText(version.content) });
  }
  if (!lists.size) return;
  await new Promise<void>((resolve, reject) => {
    const tx = database.transaction(VERSION_STORE_NAME, 'readwrite');
    const store = tx.objectStore(VERSION_STORE_NAME);
    for (const [id, { iv, media }] of lists) {
      const req = store.get(id);
      req.onsuccess = () => {
        // Not over a version that was locked again, or deleted, in the meantime.
        const row = req.result as StoredVersionSnapshot | undefined;
        if (row?.lock?.iv === iv) store.put({ ...row, lock: { ...row.lock, media } });
      };
    }
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error ?? new Error('Histórico indisponível.'));
  });
}

export async function originalsForSnapshots(updated: StoredVersionSnapshot[]) {
  if (!updated.length) return [];
  const database = await openVersionDb();
  const ids = new Set(updated.map(s => s.id));
  const notes = [...new Set(updated.map(s => s.noteId))];
  const originals = (await Promise.all(notes.map(id => getRawSnapshotsForNote(database, id)))).flat();
  return originals.filter(s => ids.has(s.id));
}

export async function putUpdatedSnapshots(updated: StoredVersionSnapshot[]): Promise<void> {
  if (!updated.length) return;
  const database = await openVersionDb();
  await new Promise<void>((resolve, reject) => {
    const tx = database.transaction(VERSION_STORE_NAME, 'readwrite');
    const store = tx.objectStore(VERSION_STORE_NAME);
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error ?? new Error('Não foi possível atualizar o histórico.'));
    try {
      for (const snap of updated) store.put(snap);
    } catch (error) {
      tx.abort();
      reject(error);
    }
  });
}

/**
 * Encrypts all plaintext snapshots belonging to a note when PIN protection is enabled,
 * returning any media:<id> tokens found inside those historical snapshots.
 */
export async function encryptNoteVersionSnapshots(
  noteId: string,
  sk: SessionNoteKey,
  updated: StoredVersionSnapshot[],
): Promise<string[]> {
  const foundMedia = new Set<string>();
  const database = await openVersionDb();
  const rawList = await getRawSnapshotsForNote(database, noteId);
  const encSk: SessionNoteKey = { ...sk, hideTitle: true };

  for (const item of rawList) {
    if (item.lock) continue;
    for (const id of extractAllMediaIdsFromText(item.content)) foundMedia.add(id);
    const lock = await encryptWithSessionKey(
      { content: item.content, title: item.title },
      encSk,
    );
    updated.push({
      ...item,
      wordCount: 0,
      title: '',
      content: '',
      lock,
    });
  }

  return Array.from(foundMedia);
}

/**
 * Re-encrypts all version snapshots for a note under a rotated PIN/passphrase key.
 */
export async function reencryptNoteVersionSnapshots(
  noteId: string,
  oldSk: SessionNoteKey,
  newSk: SessionNoteKey,
  updated: StoredVersionSnapshot[],
): Promise<void> {
  const database = await openVersionDb();
  const rawList = await getRawSnapshotsForNote(database, noteId);
  const encSk: SessionNoteKey = { ...newSk, hideTitle: true };

  for (const item of rawList) {
    let plainTitle = item.title;
    let plainContent = item.content;
    if (item.lock) {
      const decrypted = await decryptSnapshotWithKey(item.lock, oldSk);
      if (!decrypted) throw new Error('Uma versão não pôde ser aberta. A proteção foi mantida.');
      plainTitle = decrypted.title;
      plainContent = decrypted.content;
    }
    const lock = await encryptWithSessionKey(
      { content: plainContent, title: plainTitle },
      encSk,
    );
    updated.push({
      ...item,
      wordCount: 0,
      title: '',
      content: '',
      lock,
    });
  }

}

/**
 * Decrypts protected version snapshots back to plaintext when PIN protection is removed.
 */
export async function decryptNoteVersionSnapshotsToPlain(
  noteId: string,
  sk: SessionNoteKey,
  updated: StoredVersionSnapshot[],
): Promise<void> {
  const database = await openVersionDb();
  const rawList = await getRawSnapshotsForNote(database, noteId);

  for (const item of rawList) {
    if (!item.lock) continue;
    const decrypted = await decryptSnapshotWithKey(item.lock, sk);
    if (!decrypted) throw new Error('Uma versão não pôde ser aberta. A proteção foi mantida.');
    const cleanSnap: StoredVersionSnapshot = {
      id: item.id,
      noteId: item.noteId,
      createdAt: item.createdAt,
      reason: item.reason,
      pageType: item.pageType,
      wordCount: countWords(decrypted.title, decrypted.content),
      title: decrypted.title,
      content: decrypted.content,
    };
    updated.push(cleanSnap);
  }

}

export async function deleteVersionSnapshotsForNotes(
  noteIds: Iterable<string>,
): Promise<void> {
  const idList = Array.from(noteIds);
  if (idList.length === 0) return;
  try {
    const database = await openVersionDb();
    const keysToDelete: string[] = [];
    for (const noteId of idList) {
      const list = await getRawSnapshotsForNote(database, noteId);
      for (const item of list) keysToDelete.push(item.id);
    }
    if (keysToDelete.length === 0) return;
    await new Promise<void>((resolve) => {
      const tx = database.transaction(VERSION_STORE_NAME, 'readwrite');
      const store = tx.objectStore(VERSION_STORE_NAME);
      for (const id of keysToDelete) store.delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    });
  } catch {
    // Ignore cleanup errors
  }
}
