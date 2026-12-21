import type { Note, NoteLockPayload, PageType } from '../types/note';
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

export type VersionSnapshotReason = 'auto' | 'manual' | 'pre-restore' | 'pre-image-edit';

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
  return `ver_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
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
    };

    const toDelete =
      existing.length >= MAX_SNAPSHOTS_PER_NOTE
        ? existing.slice(MAX_SNAPSHOTS_PER_NOTE - 1).map((item) => item.id)
        : [];

    return await new Promise<boolean>((resolve) => {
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
          title = decrypted.title;
          content = decrypted.content;
          wordCount = countWords(decrypted.title, decrypted.content);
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
      });
    }

    return out;
  } catch {
    return [];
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
      const title = res?.title ?? '';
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

function collectMediaIdsFromPlainText(text: string, out: Set<string>): void {
  if (!text) return;
  const matches = text.matchAll(/media:([a-zA-Z0-9_-]+)/g);
  for (const m of matches) {
    if (m[1]) out.add(m[1]);
  }
}

/** Read history through the same connection used by the editor. If the scan
 * fails, callers must not conclude that an attachment is unreferenced. */
export async function readMediaHistory() {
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
      if (row.lock) protectedOwners.add(row.noteId);
      else collectMediaIdsFromPlainText(row.content, references);
      cursor.continue();
    };
    tx.oncomplete = () => resolve({ count, references, protectedOwners });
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
    collectMediaIdsFromPlainText(item.content, foundMedia);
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
