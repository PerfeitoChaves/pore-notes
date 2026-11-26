/**
 * Durable storage for notes and workspace structure.
 *
 * Data lives in IndexedDB (no ~5 MB localStorage cap, async writes). `initPersistence()`
 * runs once before React renders and loads everything into memory, so the rest of the
 * app can keep reading synchronously. Existing localStorage data is migrated on first run
 * and the old keys are removed only after IndexedDB has committed the copy.
 *
 * IndexedDB writes are async, so a write started while the page is closing may not land.
 * `writeRecord(..., { urgent: true })` also stores a synchronous snapshot in localStorage;
 * on the next start the newer of that snapshot and the IndexedDB copy wins.
 */

const DB_NAME = 'pore.data.v1';
const STORE_NAME = 'kv';
const DB_VERSION = 1;

export type RecordKey = 'notes' | 'workspace';

interface StoredRecord {
  savedAt: number;
  data: unknown;
}

/** Pre-IndexedDB location of each record (plain JSON, no envelope). */
const LEGACY_KEYS: Record<RecordKey, string> = {
  notes: 'pore.notes.v1',
  workspace: 'pore.workspace.v1',
};

/** Synchronous snapshot written on page hide/unload, in a `StoredRecord` envelope. */
const PENDING_KEYS: Record<RecordKey, string> = {
  notes: 'pore.notes.pending.v1',
  workspace: 'pore.workspace.pending.v1',
};

type Backend = 'idb' | 'local';

let backend: Backend = 'local';
let db: IDBDatabase | null = null;
let initPromise: Promise<void> | null = null;
let lastSavedAt = 0;
const loaded: Partial<Record<RecordKey, unknown>> = {};
const pendingSavedAt: Partial<Record<RecordKey, number>> = {};

function nextSavedAt(): number {
  lastSavedAt = Math.max(Date.now(), lastSavedAt + 1);
  return lastSavedAt;
}

function readLocal(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function removeLocal(key: string): void {
  try {
    localStorage.removeItem(key);
  } catch {
    // Ignore storage errors
  }
}

function parseJson(raw: string | null): { ok: true; value: unknown } | { ok: false } {
  if (raw === null) return { ok: false };
  try {
    return { ok: true, value: JSON.parse(raw) as unknown };
  } catch {
    return { ok: false };
  }
}

function parsePending(raw: string | null): StoredRecord | null {
  const parsed = parseJson(raw);
  if (!parsed.ok || !parsed.value || typeof parsed.value !== 'object') return null;
  const rec = parsed.value as Partial<StoredRecord>;
  return typeof rec.savedAt === 'number' && 'data' in rec
    ? { savedAt: rec.savedAt, data: rec.data }
    : null;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB indisponível neste navegador.'));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE_NAME)) {
        request.result.createObjectStore(STORE_NAME);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Erro ao abrir o banco de notas.'));
  });
}

function idbGet(database: IDBDatabase, key: RecordKey): Promise<StoredRecord | undefined> {
  return new Promise((resolve, reject) => {
    const request = database.transaction(STORE_NAME, 'readonly').objectStore(STORE_NAME).get(key);
    request.onsuccess = () => resolve(request.result as StoredRecord | undefined);
    request.onerror = () => reject(request.error);
  });
}

/** Resolves true once the transaction commits; false on error or abort (e.g. quota). */
function idbPut(database: IDBDatabase, entries: [RecordKey, StoredRecord][]): Promise<boolean> {
  return new Promise((resolve) => {
    try {
      const tx = database.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      for (const [key, record] of entries) store.put(record, key);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
      tx.onabort = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

async function initIdb(): Promise<void> {
  const database = await openDb();
  const keys: RecordKey[] = ['notes', 'workspace'];
  const stored = await Promise.all(keys.map((key) => idbGet(database, key)));

  const toWrite: [RecordKey, StoredRecord][] = [];
  const legacyToRemove: string[] = [];
  const pendingToRemove: string[] = [];

  keys.forEach((key, i) => {
    let current = stored[i];

    // First run on IndexedDB: copy the localStorage data over.
    if (current === undefined) {
      const legacy = parseJson(readLocal(LEGACY_KEYS[key]));
      if (legacy.ok) {
        current = { savedAt: 0, data: legacy.value };
        toWrite.push([key, current]);
      }
    }
    // Legacy keys are dropped only once IndexedDB holds a copy (now, or from an earlier run).
    if (current !== undefined && readLocal(LEGACY_KEYS[key]) !== null) {
      legacyToRemove.push(LEGACY_KEYS[key]);
    }

    // A snapshot left by an unfinished write on page close wins if it is newer.
    const pending = parsePending(readLocal(PENDING_KEYS[key]));
    if (pending && (current === undefined || pending.savedAt > current.savedAt)) {
      current = pending;
      toWrite.push([key, pending]);
    }
    if (readLocal(PENDING_KEYS[key]) !== null) pendingToRemove.push(PENDING_KEYS[key]);

    if (current !== undefined) {
      loaded[key] = current.data;
      lastSavedAt = Math.max(lastSavedAt, current.savedAt);
    }
  });

  if (toWrite.length > 0 && !(await idbPut(database, toWrite))) {
    // Could not copy into IndexedDB: keep every localStorage key and keep using them.
    throw new Error('Falha ao migrar notas para o IndexedDB.');
  }
  legacyToRemove.forEach(removeLocal);
  pendingToRemove.forEach(removeLocal);

  db = database;
  backend = 'idb';
}

function initLocal(): void {
  backend = 'local';
  for (const key of ['notes', 'workspace'] as RecordKey[]) {
    // A pending snapshot only exists if IndexedDB was used before, so it is the newest copy.
    // It is left in place; the next successful save writes the legacy key.
    const pending = parsePending(readLocal(PENDING_KEYS[key]));
    const legacy = parseJson(readLocal(LEGACY_KEYS[key]));
    if (pending) loaded[key] = pending.data;
    else if (legacy.ok) loaded[key] = legacy.value;
    else delete loaded[key];
  }
}

/** Loads notes and workspace into memory. Call once and await it before rendering. */
export function initPersistence(): Promise<void> {
  if (!initPromise) {
    initPromise = initIdb().catch(() => initLocal());
  }
  return initPromise;
}

/** Whether a record has ever been saved. */
export function hasRecord(key: RecordKey): boolean {
  return loaded[key] !== undefined;
}

/** The in-memory copy loaded at startup (or last written), as raw untyped data. */
export function readRecord(key: RecordKey): unknown {
  return loaded[key];
}

/**
 * Saves a record. Resolves true once it is durably stored.
 * `urgent` is for page hide/unload: it also writes a synchronous localStorage snapshot
 * in case the page dies before IndexedDB commits.
 */
export function writeRecord(
  key: RecordKey,
  data: unknown,
  options: { urgent?: boolean } = {},
): Promise<boolean> {
  loaded[key] = data;

  if (backend === 'local' || !db) {
    try {
      localStorage.setItem(LEGACY_KEYS[key], JSON.stringify(data));
      removeLocal(PENDING_KEYS[key]);
      return Promise.resolve(true);
    } catch {
      return Promise.resolve(false);
    }
  }

  const record: StoredRecord = { savedAt: nextSavedAt(), data };

  if (options.urgent) {
    try {
      localStorage.setItem(PENDING_KEYS[key], JSON.stringify(record));
      pendingSavedAt[key] = record.savedAt;
    } catch {
      // Best effort only: IndexedDB is still the real write below.
    }
  }

  return idbPut(db, [[key, record]]).then((ok) => {
    const pending = pendingSavedAt[key];
    if (ok && pending !== undefined && record.savedAt >= pending) {
      removeLocal(PENDING_KEYS[key]);
      delete pendingSavedAt[key];
    }
    return ok;
  });
}

/** Asks the browser not to evict this site's data under storage pressure. */
export function requestPersistentStorage(): void {
  try {
    void navigator.storage?.persist?.().catch(() => {
      // Ignore: the browser decides, and data is still stored either way.
    });
  } catch {
    // Ignore unsupported environments
  }
}
