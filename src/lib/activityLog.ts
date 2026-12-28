import { randomToken } from './randomId.ts';
export type ActivityCategory = 'note' | 'edit' | 'media' | 'style' | 'workspace';

export interface ActivityLogEntry {
  id: string;
  timestamp: number;
  category: ActivityCategory;
  action: string;
  detail?: string;
  noteId?: string;
  noteTitle?: string;
}

export interface ActivityFilter {
  category?: ActivityCategory | 'all';
  noteId?: string;
  query?: string;
}

export interface DiffLine {
  type: 'same' | 'add' | 'del';
  text: string;
}

const ACTIVITY_DB_NAME = 'pore.activity.v1';
const ACTIVITY_STORE_NAME = 'events';
const ACTIVITY_DB_VERSION = 1;
const MAX_ACTIVITY_ENTRIES = 250;

let dbPromise: Promise<IDBDatabase> | null = null;
let loadedFromDb = false;
let loadPromise: Promise<void> | null = null;
let memoryEntries: ActivityLogEntry[] = [];
const listeners = new Set<() => void>();

function notifyListeners(): void {
  for (const listener of listeners) {
    try {
      listener();
    } catch {
      // Ignore subscriber errors
    }
  }
}

function makeActivityId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `act_${crypto.randomUUID()}`;
  }
  return `act_${Date.now().toString(36)}_${randomToken(6)}`;
}

function openActivityDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB indisponível.'));
      return;
    }
    const req = indexedDB.open(ACTIVITY_DB_NAME, ACTIVITY_DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(ACTIVITY_STORE_NAME)) {
        const store = db.createObjectStore(ACTIVITY_STORE_NAME, { keyPath: 'id' });
        store.createIndex('byTime', 'timestamp', { unique: false });
      }
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => {
        db.close();
        dbPromise = null;
      };
      db.onclose = () => {
        dbPromise = null;
      };
      resolve(db);
    };
    req.onerror = () => {
      dbPromise = null;
      reject(req.error ?? new Error('Erro ao abrir log de atividades.'));
    };
  });
  return dbPromise;
}

async function ensureLoaded(): Promise<void> {
  if (loadedFromDb) return;
  if (loadPromise) {
    await loadPromise;
    return;
  }
  loadPromise = (async () => {
    try {
      const db = await openActivityDb();
      const stored = await new Promise<ActivityLogEntry[]>((resolve, reject) => {
        const tx = db.transaction(ACTIVITY_STORE_NAME, 'readonly');
        const req = tx.objectStore(ACTIVITY_STORE_NAME).getAll();
        req.onsuccess = () => resolve((req.result as ActivityLogEntry[] | undefined) ?? []);
        req.onerror = () => reject(req.error);
      });
      const byId = new Map<string, ActivityLogEntry>();
      for (const item of stored) {
        if (item && typeof item.id === 'string') {
          byId.set(item.id, item);
        }
      }
      for (const item of memoryEntries) {
        byId.set(item.id, item);
      }
      const sorted = Array.from(byId.values()).sort((a, b) => b.timestamp - a.timestamp);
      const excessIds = sorted.slice(MAX_ACTIVITY_ENTRIES).map((item) => item.id);
      memoryEntries = sorted.slice(0, MAX_ACTIVITY_ENTRIES);
      loadedFromDb = true;
      if (excessIds.length > 0) {
        try {
          const tx = db.transaction(ACTIVITY_STORE_NAME, 'readwrite');
          const store = tx.objectStore(ACTIVITY_STORE_NAME);
          for (const oldId of excessIds) store.delete(oldId);
        } catch {
          // Ignore background pruning failure
        }
      }
    } catch {
      loadedFromDb = true;
    } finally {
      loadPromise = null;
    }
  })();
  await loadPromise;
}

async function persistEntryAndPrune(entry: ActivityLogEntry, pruneIds: string[]): Promise<void> {
  try {
    const db = await openActivityDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(ACTIVITY_STORE_NAME, 'readwrite');
      const store = tx.objectStore(ACTIVITY_STORE_NAME);
      store.put(entry);
      for (const oldId of pruneIds) {
        store.delete(oldId);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    });
  } catch {
    // Graceful fallback to in-memory history
  }
}

/**
 * Redacts previously recorded plaintext note titles in memory and IndexedDB
 * when PIN protection with `hideTitle: true` is enabled on a note.
 */
export async function redactNoteTitleInActivityLog(noteId: string): Promise<void> {
  if (!noteId) return;
  await ensureLoaded();
  let changed = false;
  const updated: ActivityLogEntry[] = [];
  memoryEntries = memoryEntries.map((entry) => {
    if (entry.noteId === noteId && entry.noteTitle && entry.noteTitle !== 'Página privada') {
      changed = true;
      const redacted: ActivityLogEntry = { ...entry, noteTitle: 'Página privada' };
      updated.push(redacted);
      return redacted;
    }
    return entry;
  });
  if (!changed) return;
  notifyListeners();
  try {
    const db = await openActivityDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(ACTIVITY_STORE_NAME, 'readwrite');
      const store = tx.objectStore(ACTIVITY_STORE_NAME);
      for (const entry of updated) store.put(entry);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    });
  } catch {
    // Ignore IDB redaction failure
  }
}

/**
 * Returns a privacy-safe label for note activity records so locked/hidden titles never leak.
 */
export function getSafeActivityNoteLabel(
  note: { id: string; title: string; lock?: { hideTitle?: boolean } } | null | undefined,
  unlockedIds?: Set<string>,
): string {
  if (!note) return '';
  if (note.lock && (note.lock.hideTitle || (unlockedIds && !unlockedIds.has(note.id)))) {
    return 'Página privada';
  }
  return note.title.trim() || 'Sem título';
}

/**
 * Records a user-visible activity event in memory and IndexedDB.
 */
export function recordActivity(input: {
  category: ActivityCategory;
  action: string;
  detail?: string;
  noteId?: string;
  noteTitle?: string;
}): ActivityLogEntry {
  const entry: ActivityLogEntry = {
    id: makeActivityId(),
    timestamp: Date.now(),
    category: input.category,
    action: input.action,
    ...(input.detail ? { detail: input.detail } : {}),
    ...(input.noteId ? { noteId: input.noteId } : {}),
    ...(input.noteTitle ? { noteTitle: input.noteTitle } : {}),
  };

  memoryEntries = [entry, ...memoryEntries];
  const pruneIds: string[] = [];
  if (memoryEntries.length > MAX_ACTIVITY_ENTRIES) {
    const removed = memoryEntries.slice(MAX_ACTIVITY_ENTRIES);
    for (const item of removed) {
      pruneIds.push(item.id);
    }
    memoryEntries = memoryEntries.slice(0, MAX_ACTIVITY_ENTRIES);
  }

  void persistEntryAndPrune(entry, pruneIds);
  notifyListeners();
  return entry;
}

/**
 * Lists activity log entries filtered by category, noteId, and text query (newest first).
 */
export async function listActivities(filter: ActivityFilter = {}): Promise<ActivityLogEntry[]> {
  await ensureLoaded();
  const { category = 'all', noteId, query = '' } = filter;
  const q = query.trim().toLowerCase();

  return memoryEntries.filter((entry) => {
    if (category !== 'all' && entry.category !== category) return false;
    if (noteId && entry.noteId !== noteId) return false;
    if (q) {
      const hay = `${entry.action} ${entry.detail ?? ''} ${entry.noteTitle ?? ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

/**
 * Clears all persisted and in-memory activity events.
 */
export async function clearActivities(): Promise<void> {
  memoryEntries = [];
  loadedFromDb = true;
  try {
    const db = await openActivityDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(ACTIVITY_STORE_NAME, 'readwrite');
      tx.objectStore(ACTIVITY_STORE_NAME).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    });
  } catch {
    // Ignore IDB clear failure
  }
  notifyListeners();
}

/**
 * Subscribes to live activity log changes.
 */
export function subscribeActivities(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * Computes a clean line-by-line diff using LCS for medium texts and bounded prefix/suffix matching for huge texts.
 */
export function computeLineDiff(beforeText: string, afterText: string): DiffLine[] {
  const oldLines = beforeText === '' ? [] : beforeText.split(/\r?\n/);
  const newLines = afterText === '' ? [] : afterText.split(/\r?\n/);

  if (oldLines.length === 0 && newLines.length === 0) return [];

  if (oldLines.length + newLines.length > 500) {
    let prefix = 0;
    while (
      prefix < oldLines.length &&
      prefix < newLines.length &&
      oldLines[prefix] === newLines[prefix]
    ) {
      prefix += 1;
    }
    let suffix = 0;
    while (
      suffix < oldLines.length - prefix &&
      suffix < newLines.length - prefix &&
      oldLines[oldLines.length - 1 - suffix] === newLines[newLines.length - 1 - suffix]
    ) {
      suffix += 1;
    }

    const out: DiffLine[] = [];
    for (let i = 0; i < prefix; i += 1) {
      out.push({ type: 'same', text: oldLines[i] });
    }
    for (let i = prefix; i < oldLines.length - suffix; i += 1) {
      out.push({ type: 'del', text: oldLines[i] });
    }
    for (let i = prefix; i < newLines.length - suffix; i += 1) {
      out.push({ type: 'add', text: newLines[i] });
    }
    for (let i = oldLines.length - suffix; i < oldLines.length; i += 1) {
      out.push({ type: 'same', text: oldLines[i] });
    }
    return out;
  }

  const m = oldLines.length;
  const n = newLines.length;
  const dp: Uint16Array[] = Array.from({ length: m + 1 }, () => new Uint16Array(n + 1));

  for (let i = m - 1; i >= 0; i -= 1) {
    for (let j = n - 1; j >= 0; j -= 1) {
      if (oldLines[i] === newLines[j]) {
        dp[i][j] = dp[i + 1][j + 1] + 1;
      } else {
        dp[i][j] = dp[i + 1][j] >= dp[i][j + 1] ? dp[i + 1][j] : dp[i][j + 1];
      }
    }
  }

  const diff: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (oldLines[i] === newLines[j]) {
      diff.push({ type: 'same', text: oldLines[i] });
      i += 1;
      j += 1;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      diff.push({ type: 'del', text: oldLines[i] });
      i += 1;
    } else {
      diff.push({ type: 'add', text: newLines[j] });
      j += 1;
    }
  }
  while (i < m) {
    diff.push({ type: 'del', text: oldLines[i] });
    i += 1;
  }
  while (j < n) {
    diff.push({ type: 'add', text: newLines[j] });
    j += 1;
  }

  return diff;
}
