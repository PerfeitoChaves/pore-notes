/**
 * Durable storage for notes and workspace structure.
 *
 * Data lives in IndexedDB (no ~5 MB localStorage cap, async writes). `initPersistence()`
 * runs once before React renders and loads everything into memory, so the rest of the
 * app can keep reading synchronously. Existing localStorage data is migrated on first run
 * and the old keys are removed only after IndexedDB has committed the copy.
 *
 * IndexedDB writes are async, so a write started while the page is closing may not land.
 * `writeRecord(..., { urgent: true })` also stores a synchronous snapshot in localStorage.
 * Where IndexedDB is unavailable, records are saved to the legacy localStorage keys instead.
 *
 * Every copy carries a `savedAt` version. On start, the newest of the IndexedDB record, the
 * legacy key and the close snapshot wins, and the localStorage copies are removed only once
 * IndexedDB holds the winner.
 */

import { Capacitor } from '@capacitor/core';
import { getRawMediaRecordsByIds, putRawMediaRecords, type StoredMediaRecord } from './mediaStore';
import { originalsForSnapshots, putUpdatedSnapshots, type StoredVersionSnapshot } from './versionHistory';
import { notifyWorkspaceUpdated } from './tabLock';

import { commitRecords, DatabaseUnavailable, openDb, readWorkspace,
  type RecordKey, type StoredRecord } from './noteDatabase';
export type { RecordKey } from './noteDatabase';
import type { SavedMark } from './driveSync';

const STORE_NAME = 'kv';

/**
 * Pre-IndexedDB location of each record (plain JSON, format unchanged). Also where the
 * localStorage fallback saves.
 */
const LEGACY_KEYS: Record<RecordKey, string> = {
  notes: 'pore.notes.v1',
  workspace: 'pore.workspace.v1',
};

/** `savedAt` of the legacy key's data, written by the fallback. Absent = pre-IndexedDB data (0). */
const LEGACY_VERSION_KEYS: Record<RecordKey, string> = {
  notes: 'pore.notes.savedAt.v1',
  workspace: 'pore.workspace.savedAt.v1',
};

/** Synchronous snapshot written on page hide/unload, in a `StoredRecord` envelope. */
const PENDING_KEYS: Record<RecordKey, string> = {
  notes: 'pore.notes.pending.v1',
  workspace: 'pore.workspace.pending.v1',
};

/**
 * Set once IndexedDB holds the workspace. If a later start cannot open IndexedDB, the real data
 * exists but is unreachable: the app must not seed or save, or that new data would later
 * replace the real workspace.
 */
const IDB_MARKER_KEY = 'pore.idb.v1';

/** `unavailable`: saved data exists in IndexedDB but cannot be opened right now. */
export type PersistenceStatus = 'idb' | 'local' | 'unavailable';

export interface NativeVaultInfo {
  active: boolean;
  vaultDir: string | null;
  snapshotCount: number;
}

export interface QuickCaptureItem {
  id: string;
  title: string;
  content: string;
  createdAt: number;
}

let backend: PersistenceStatus = 'local';
let markerWritten = false;
let suspended = false;
const inFlightWrites = new Set<Promise<unknown>>();
export function trackPendingWrite(task: Promise<unknown>) {
  inFlightWrites.add(task);
  const done = () => inFlightWrites.delete(task);
  void task.then(done, done);
}
let nativeVaultInfo: NativeVaultInfo = {
  active: false,
  vaultDir: null,
  snapshotCount: 0,
};

/** Whether the page came from the app's local server on the PC. */
export function canUseNativeVaultOrigin(): boolean {
  if (typeof window === 'undefined') return false;
  if (Capacitor.isNativePlatform()) return false;
  return (
    window.location.hostname === '127.0.0.1' ||
    window.location.hostname === 'localhost'
  );
}

interface VaultReadResponse {
  ok: boolean;
  vaultDir?: string;
  records?: {
    notes?: StoredRecord | null;
    workspace?: StoredRecord | null;
  };
  snapshots?: string[];
}

/** The disk of a busy PC may take a while. Who has no local server gets its 404 at once. */
const VAULT_TIMEOUT_MS = 10_000;
/** The local server should have answered with the pages on the disk, and did not. */
let vaultSilent = false;

async function fetchNativeVaultRecords(): Promise<VaultReadResponse | null> {
  if (!canUseNativeVaultOrigin()) return null;
  try {
    const res = await fetch('/__pore_vault/read', {
      method: 'GET',
      cache: 'no-store',
      headers: {
        'X-Pore-Client': '1',
      },
      signal: AbortSignal.timeout(VAULT_TIMEOUT_MS),
    });
    vaultSilent = res.status >= 500;
    if (!res.ok) return null;
    const json = (await res.json().catch((error: unknown) => {
      // Cut in the middle, and not a page that is no vault at all.
      if (!(error instanceof SyntaxError)) throw error;
      return null;
    })) as VaultReadResponse | null;
    if (!json?.ok) return null;
    nativeVaultInfo = {
      active: true,
      vaultDir: json.vaultDir ?? null,
      snapshotCount: Array.isArray(json.snapshots) ? json.snapshots.length : 0,
    };
    return json;
  } catch {
    vaultSilent = true;
    return null;
  }
}

/** With nothing here and no word from the disk, what is on it is not known: samples saved now would replace it. */
const SILENT_VAULT = 'O programa do pore. neste PC não conseguiu ler as notas guardadas no disco.';

async function pushRecordToNativeVault(
  key: RecordKey,
  record: StoredRecord,
  urgent = false,
): Promise<boolean> {
  if (!nativeVaultInfo.active && !canUseNativeVaultOrigin()) return false;
  try {
    const res = await fetch('/__pore_vault/write', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Pore-Client': '1',
      },
      body: JSON.stringify({ key, savedAt: record.savedAt, data: record.data }),
      keepalive: urgent,
    });
    if (!res.ok) return false;
    const json = (await res.json()) as {
      ok?: boolean;
      vaultDir?: string;
      snapshotCount?: number;
    };
    if (json.ok) {
      nativeVaultInfo = {
        active: true,
        vaultDir: json.vaultDir ?? nativeVaultInfo.vaultDir,
        snapshotCount:
          typeof json.snapshotCount === 'number'
            ? json.snapshotCount
            : nativeVaultInfo.snapshotCount,
      };
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export function getNativeVaultInfo(): NativeVaultInfo {
  return nativeVaultInfo;
}

export async function refreshNativeVaultInfo(): Promise<NativeVaultInfo> {
  await fetchNativeVaultRecords();
  return nativeVaultInfo;
}

export async function openNativeVaultFolder(): Promise<boolean> {
  if (!nativeVaultInfo.active && !canUseNativeVaultOrigin()) return false;
  try {
    const res = await fetch('/__pore_vault/open-folder', {
      method: 'POST',
      headers: { 'X-Pore-Client': '1' },
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function drainQuickCaptures(): Promise<QuickCaptureItem[]> {
  // Only the desktop server (which also serves the disk vault) has a capture queue.
  if (!canUseNativeVaultOrigin() || !nativeVaultInfo.active) return [];
  try {
    const res = await fetch('/__pore_quick_capture/pending', {
      method: 'POST',
      headers: { 'X-Pore-Client': '1' },
    });
    if (!res.ok) return [];
    const json = (await res.json()) as { ok?: boolean; items?: QuickCaptureItem[] };
    const items = json.ok && Array.isArray(json.items) ? json.items : [];
    items.forEach(item => pendingCaptures.add(item.id));
    return items;
  } catch {
    return [];
  }
}

async function acknowledgeCaptures(data: unknown): Promise<void> {
  if (!nativeVaultInfo.active || !Array.isArray(data)) return;
  const ids = data.map(note => note.id).filter(id => pendingCaptures.has(id));
  if (!ids.length) return;
  try {
    const response = await fetch('/__pore_quick_capture/ack', {
      method: 'POST',
      headers: { 'X-Pore-Client': '1', 'Content-Type': 'application/json' },
      body: JSON.stringify({ ids }),
    });
    if (response.ok) ids.forEach(id => pendingCaptures.delete(id));
  } catch { /* Redelivered on focus with the same IDs. */ }
}

const pendingCaptures = new Set<string>();

function markIdbHoldsData(): void {
  if (markerWritten) return;
  try {
    localStorage.setItem(IDB_MARKER_KEY, '1');
    markerWritten = true;
  } catch {
    // Retried on the next successful write
  }
}
let db: IDBDatabase | null = null;
let initPromise: Promise<void> | null = null;
let lastSavedAt = 0;
/** `savedAt` of the last version of each record given to the storage, even if it refused it. */
const given: Record<RecordKey, number> = { notes: 0, workspace: 0 };
const loaded: Partial<Record<RecordKey, unknown>> = {};

function nextSavedAt(): number {
  lastSavedAt = Math.max(Date.now(), lastSavedAt + 1);
  return lastSavedAt;
}

/**
 * The `savedAt` from which the storage has what is in memory now. `pending`: what is still to be saved.
 * A sync that agreed on a version the storage never got would take the old one for an edit made here.
 */
export function storedMark(pending: { notes: boolean; workspace: boolean } = { notes: false, workspace: false }): SavedMark {
  return {
    notes: given.notes + (pending.notes ? 1 : 0),
    workspace: given.workspace + (pending.workspace ? 1 : 0),
  };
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

function readPending(key: RecordKey): StoredRecord | null {
  const parsed = parseJson(readLocal(PENDING_KEYS[key]));
  if (!parsed.ok || !parsed.value || typeof parsed.value !== 'object') return null;
  const rec = parsed.value as Partial<StoredRecord>;
  return typeof rec.savedAt === 'number' && 'data' in rec
    ? { savedAt: rec.savedAt, data: rec.data }
    : null;
}

function readLegacy(key: RecordKey): StoredRecord | null {
  const parsed = parseJson(readLocal(LEGACY_KEYS[key]));
  if (!parsed.ok) return null;
  const version = Number(readLocal(LEGACY_VERSION_KEYS[key]));
  return { savedAt: Number.isFinite(version) ? version : 0, data: parsed.value };
}

/** Newest copy by `savedAt`; earlier entries win ties (pass the primary store first). */
function newest(...records: (StoredRecord | null | undefined)[]): StoredRecord | undefined {
  let best: StoredRecord | undefined;
  for (const rec of records) {
    if (rec && (!best || rec.savedAt > best.savedAt)) best = rec;
  }
  return best;
}

/**
 * After IndexedDB commits `committedSavedAt`, drops the localStorage copies it supersedes.
 * Each copy is re-read and checked as stored: another tab may have written a newer one since.
 */
function removeLocalCopiesIfSuperseded(key: RecordKey, committedSavedAt: number): void {
  const legacy = readLegacy(key);
  if (legacy && legacy.savedAt <= committedSavedAt) {
    removeLocal(LEGACY_KEYS[key]);
    removeLocal(LEGACY_VERSION_KEYS[key]);
  }
  removeSnapshotIfSuperseded(key, committedSavedAt);
}


// Notes, history and attachments live in different databases. Keep the previous
// affected records until the notes transaction commits, including across crashes.
interface Rollback {
  media: StoredMediaRecord[];
  added: string[];
  versions: StoredVersionSnapshot[];
}
const JOURNAL = 'workspace-change.v1';
let workspaceChangePromise: Promise<void> | null = null;
/** Counts committed workspace changes per record, so a write that waited on one can tell it is stale. */
const committedChanges: Record<RecordKey, number> = { notes: 0, workspace: 0 };

function commitKv(database: IDBDatabase, work: (store: IDBObjectStore) => void) {
  return new Promise<void>((resolve, reject) => {
    const tx = database.transaction(STORE_NAME, 'readwrite');
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error ?? new Error('Transação cancelada.'));
    try {
      work(tx.objectStore(STORE_NAME));
    } catch (error) {
      tx.abort();
      reject(error);
    }
  });
}

async function recoverPendingChange(database: IDBDatabase, readOnly: boolean) {
  const undo = await new Promise<Rollback | undefined>((resolve, reject) => {
    const tx = database.transaction(STORE_NAME, 'readonly');
    const request = tx.objectStore(STORE_NAME).get(JOURNAL);
    tx.oncomplete = () => resolve(request.result);
    tx.onabort = () => reject(tx.error);
  });
  if (!undo) return;
  if (readOnly) throw new Error('Recuperação pendente na aba principal.');
  await putRawMediaRecords(undo.media, undo.added);
  await putUpdatedSnapshots(undo.versions);
  await commitKv(database, store => store.delete(JOURNAL));
}

export function commitWorkspaceChange(...args: Parameters<typeof runWorkspaceChange>) {
  const task = runWorkspaceChange(...args);
  trackPendingWrite(task);
  return task;
}

function attachDbLifecycle(database: IDBDatabase): IDBDatabase {
  const detach = () => {
    if (db === database) db = null;
  };
  database.onversionchange = () => {
    detach();
    try {
      database.close();
    } catch {
      // Ignore close errors
    }
  };
  database.onclose = detach;
  return database;
}

async function ensureOpenDb(): Promise<IDBDatabase | null> {
  if (db) return db;
  if (backend !== 'idb' || suspended) return null;
  try {
    const reopened = attachDbLifecycle(await openDb());
    await readWorkspace(reopened);
    db = reopened;
    return reopened;
  } catch {
    return null;
  }
}

async function runWorkspaceChange(
  changes: { notes: unknown; workspace?: unknown; media: StoredMediaRecord[]; versions: StoredVersionSnapshot[] },
  stillCurrent: () => boolean,
) {
  while (workspaceChangePromise) {
    await workspaceChangePromise;
  }
  if (backend === 'unavailable' || suspended) {
    throw new Error('Armazenamento indisponível ou ocupado. Tente novamente.');
  }
  const database = backend === 'idb' ? await ensureOpenDb() : null;
  if (backend === 'idb' && !database) {
    throw new Error('Armazenamento indisponível ou ocupado. Tente novamente.');
  }
  let releaseBarrier!: () => void;
  const barrier = new Promise<void>((resolve) => {
    releaseBarrier = resolve;
  });
  workspaceChangePromise = barrier;
  let journaled = false;
  const check = () => {
    if (suspended || !stillCurrent()) throw new Error('As notas mudaram durante a operação. Tente novamente.');
  };
  try {
    if (!database) {
      const ids = new Set(changes.media.map(r => r.id));
      let undo: Rollback | null = null;
      if (ids.size || changes.versions.length) {
        const media = ids.size ? await getRawMediaRecordsByIds([...ids]) : [];
        for (const old of media) ids.delete(old.id);
        undo = { media, added: [...ids], versions: await originalsForSnapshots(changes.versions) };
        check();
        await putRawMediaRecords(changes.media);
        await putUpdatedSnapshots(changes.versions);
      }
      try {
        check();
        const entries: [RecordKey, StoredRecord][] = [['notes', { data: changes.notes, savedAt: nextSavedAt() }]];
        if (changes.workspace) entries.push(['workspace', { data: changes.workspace, savedAt: nextSavedAt() }]);
        for (const [key, record] of entries) {
          localStorage.setItem(LEGACY_KEYS[key], JSON.stringify(record.data));
          localStorage.setItem(LEGACY_VERSION_KEYS[key], String(record.savedAt));
          committedChanges[key] += 1;
          given[key] = record.savedAt;
          loaded[key] = record.data;
          removeSnapshotIfSuperseded(key, record.savedAt);
          if (hasVault()) queueDiskWrite(key, record);
        }
        void acknowledgeCaptures(changes.notes);
        notifyWorkspaceUpdated();
      } catch (localErr) {
        if (undo) {
          try {
            await putRawMediaRecords(undo.media, undo.added);
            await putUpdatedSnapshots(undo.versions);
          } catch {
            // Best-effort rollback on localStorage fallback failure.
          }
        }
        throw localErr;
      }
      return;
    }

    const ids = new Set(changes.media.map(r => r.id));
    if (ids.size || changes.versions.length) {
      const media = ids.size ? await getRawMediaRecordsByIds([...ids]) : [];
      for (const old of media) ids.delete(old.id);
      const undo: Rollback = { media, added: [...ids], versions: await originalsForSnapshots(changes.versions) };
      check();
      await commitKv(database, store => store.add(undo, JOURNAL));
      journaled = true;
      await putRawMediaRecords(changes.media);
      await putUpdatedSnapshots(changes.versions);
    }
    check();
    const entries: [RecordKey, StoredRecord][] = [['notes', { data: changes.notes, savedAt: nextSavedAt() }]];
    if (changes.workspace) entries.push(['workspace', { data: changes.workspace, savedAt: nextSavedAt() }]);
    await commitRecords(database, entries, journaled ? JOURNAL : undefined, () => !suspended && stillCurrent());
    journaled = false;
    markIdbHoldsData();
    for (const [key, record] of entries) {
      committedChanges[key] += 1;
      given[key] = record.savedAt;
      loaded[key] = record.data;
      removeLocalCopiesIfSuperseded(key, record.savedAt);
      if (hasVault()) queueDiskWrite(key, record);
    }
    void acknowledgeCaptures(changes.notes);
    notifyWorkspaceUpdated();
  } catch (error) {
    if (journaled && database) {
      try {
        await recoverPendingChange(database, false);
      } catch {
        backend = 'unavailable';
        throw new Error('Recuperação pendente. Libere espaço e reabra o pore.');
      }
    }
    throw error;
  } finally {
    if (workspaceChangePromise === barrier) {
      workspaceChangePromise = null;
    }
    releaseBarrier();
  }
}

/** One that did not answer at the start is tried at every save, and the app warns while it fails. */
const hasVault = () => nativeVaultInfo.active || vaultSilent;
const vaultFailures = new Set<RecordKey>();
const diskSeq = { notes: 0, workspace: 0 };
export function hasVaultFailure() { return vaultFailures.size > 0; }
function queueDiskWrite(key: RecordKey, record: StoredRecord, urgent = false) {
  const seq = ++diskSeq[key];
  const task = pushRecordToNativeVault(key, record, urgent);
  inFlightWrites.add(task);
  void task.then(ok => {
    inFlightWrites.delete(task);
    if (seq !== diskSeq[key]) return;
    if (ok) vaultFailures.delete(key);
    else vaultFailures.add(key);
    window.dispatchEvent(new Event('pore:vault-status'));
  });
}

let startupProblem: string | null = null;

export function getStartupProblem(): string | null {
  return startupProblem;
}

async function initIdb(vault: Promise<VaultReadResponse | null>, readOnly: boolean): Promise<void> {
  const [rawDatabase, diskVault] = await Promise.all([openDb(), vault]);
  const database = attachDbLifecycle(rawDatabase);
  try {
    await recoverPendingChange(database, readOnly);
  } catch {
    database.close();
    throw new DatabaseUnavailable('A recuperação de uma alteração interrompida ainda não terminou.');
  }
  const keys: RecordKey[] = ['notes', 'workspace'];
  const stored = await readWorkspace(database);

  const toWrite: [RecordKey, StoredRecord][] = [];
  const winners: Partial<Record<RecordKey, StoredRecord>> = {};

  keys.forEach((key) => {
    // Native disk vault, IndexedDB, legacy localStorage and close snapshot compete; newest wins.
    const diskRec = diskVault?.records?.[key] ?? null;
    const legacy = readLegacy(key);
    const pending = readPending(key);
    const best = newest(stored[key], diskRec, legacy, pending);
    if (best && best !== stored[key]) toWrite.push([key, best]);
    if (best) {
      loaded[key] = best.data;
      winners[key] = best;
    }
    for (const rec of [diskRec, stored[key], legacy, pending]) {
      if (rec) lastSavedAt = Math.max(lastSavedAt, rec.savedAt);
    }
  });

  if (vaultSilent && !winners.notes) {
    database.close();
    throw new DatabaseUnavailable(SILENT_VAULT);
  }

  if (!readOnly) {
    // Reconcile legacy or pending records before publishing a snapshot to disk.
    // If the database changed during the read, stop instead of using stale data.
    if (toWrite.length) {
      try {
        await commitRecords(database, toWrite);
      } catch {
        const canFallback = toWrite.every(([key]) => stored[key] !== undefined);
        if (canFallback) {
          for (const [key] of toWrite) {
            const fallback = stored[key]!;
            loaded[key] = fallback.data;
            winners[key] = fallback;
            removeLocal(PENDING_KEYS[key]);
          }
        } else {
          throw new DatabaseUnavailable('Não foi possível consolidar as notas.');
        }
      }
    }
    for (const key of keys) {
      const winner = winners[key];
      if (!winner) continue;
      markIdbHoldsData();
      removeLocalCopiesIfSuperseded(key, winner.savedAt);
      const diskRec = diskVault?.records?.[key];
      if (diskVault?.ok && (!diskRec || diskRec.savedAt < winner.savedAt)) {
        queueDiskWrite(key, winner);
      }
    }
  }
  for (const key of keys) given[key] = winners[key]?.savedAt ?? 0;

  db = database;
  backend = 'idb';
}

async function initLocal(vault: Promise<VaultReadResponse | null>, readOnly: boolean): Promise<void> {
  // Once IndexedDB has held the workspace it is the source of truth. Whatever survives in
  // localStorage (a close snapshot of one record, say) may be partial or older than it, and
  // seeding or saving on top would later replace the real data. So refuse to run at all;
  // the local copies stay untouched for the next successful start to reconcile.
  if (!readOnly && readLocal(IDB_MARKER_KEY) !== null) {
    backend = 'unavailable';
    return;
  }
  if (readOnly && readLocal(IDB_MARKER_KEY) !== null && !readLegacy('notes') && !readPending('notes')) {
    backend = 'unavailable';
    return;
  }

  const disk = (await vault)?.records;
  if (vaultSilent && !readLegacy('notes') && !readPending('notes')) {
    backend = 'unavailable';
    startupProblem = SILENT_VAULT;
    return;
  }
  backend = 'local';
  for (const key of ['notes', 'workspace'] as RecordKey[]) {
    const best = newest(readLegacy(key), readPending(key), disk?.[key]);
    // Only fill in what is found; never drop data that is already loaded.
    if (best) {
      loaded[key] = best.data;
      given[key] = best.savedAt;
      lastSavedAt = Math.max(lastSavedAt, best.savedAt);
    }
  }
}

export function getPersistenceStatus(): PersistenceStatus {
  return backend;
}

/**
 * Gives up on an unreachable IndexedDB workspace so the app can start a new one.
 * Only for an explicit user choice: if IndexedDB comes back, the new data may replace the old.
 */
export function forgetUnreachableWorkspace(): void {
  if (!startupProblem) removeLocal(IDB_MARKER_KEY);
}

/** Loads notes and workspace into memory. Call once and await it before rendering. */
export function initPersistence(options?: { readOnly?: boolean }): Promise<void> {
  const readOnly = Boolean(options?.readOnly);
  if (readOnly) {
    suspended = true;
  }
  if (!initPromise) {
    const vault = fetchNativeVaultRecords();
    initPromise = initIdb(vault, readOnly).catch(error => {
      if (!(error instanceof DatabaseUnavailable)) return initLocal(vault, readOnly);
      backend = 'unavailable';
      startupProblem = error.message;
    });
  }
  return initPromise;
}

/** Refreshes in-memory records from IndexedDB / localStorage for read-only tabs without writing. */
export async function reloadReadOnlyRecords(): Promise<boolean> {
  try {
    const keys: RecordKey[] = ['notes', 'workspace'];
    const diskVault = nativeVaultInfo.active ? await fetchNativeVaultRecords() : null;
    if (backend === 'idb' || db) {
      const database = db ?? attachDbLifecycle(await openDb());
      db = database;
      const stored = await readWorkspace(database);
      keys.forEach((key) => {
        const best = newest(
          stored[key],
          diskVault?.records?.[key] ?? null,
          readLegacy(key),
          readPending(key),
        );
        if (best) {
          loaded[key] = best.data;
          lastSavedAt = Math.max(lastSavedAt, best.savedAt);
        }
      });
      return true;
    }
    for (const key of keys) {
      const best = newest(diskVault?.records?.[key] ?? null, readLegacy(key), readPending(key));
      if (best) {
        loaded[key] = best.data;
        lastSavedAt = Math.max(lastSavedAt, best.savedAt);
      }
    }
    return true;
  } catch {
    return false;
  }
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
function isPersistenceBlocked(): boolean {
  return backend === 'unavailable' || suspended;
}

export async function writeRecord(
  key: RecordKey,
  data: unknown,
  options: { urgent?: boolean } = {},
): Promise<boolean> {
  // Saved data exists but is unreachable: writing anything now could later replace it.
  // Suspended: another tab owns the workspace now, and this tab's data may be stale.
  if (isPersistenceBlocked()) return false;
  if (workspaceChangePromise) {
    const committedBefore = committedChanges[key];
    while (workspaceChangePromise) {
      await workspaceChangePromise;
    }
    // A change that committed meanwhile passed its stillCurrent() check, so it was built from
    // the same data this write carries: writing it now would undo a restore or a sync.
    // Report "not saved" so the caller keeps its save pending and writes its latest state.
    if (committedChanges[key] !== committedBefore) return false;
  }
  if (isPersistenceBlocked()) return false;

  loaded[key] = data;

  const record: StoredRecord = { savedAt: nextSavedAt(), data };
  given[key] = record.savedAt;

  const activeDb = backend === 'idb' ? await ensureOpenDb() : null;
  if (backend === 'local' || !activeDb) {
    try {
      localStorage.setItem(LEGACY_KEYS[key], JSON.stringify(data));
      // Versioned so that, once IndexedDB is back, these edits beat its older copy.
      localStorage.setItem(LEGACY_VERSION_KEYS[key], String(record.savedAt));
      removeSnapshotIfSuperseded(key, record.savedAt);
      if (hasVault()) queueDiskWrite(key, record, Boolean(options.urgent));
      if (key === 'notes') void acknowledgeCaptures(data);
      notifyWorkspaceUpdated();
      return Promise.resolve(true);
    } catch {
      return Promise.resolve(false);
    }
  }

  if (options.urgent) {
    try {
      localStorage.setItem(PENDING_KEYS[key], JSON.stringify(record));
    } catch {
      // Best effort only: IndexedDB is still the real write below.
    }
  }

  const write = commitRecords(activeDb, [[key, record]], undefined, () => !suspended).then(() => {
    markIdbHoldsData();
    removeSnapshotIfSuperseded(key, record.savedAt);
    if (hasVault()) queueDiskWrite(key, record, Boolean(options.urgent));
    if (key === 'notes') void acknowledgeCaptures(data);
    if (!suspended) notifyWorkspaceUpdated();
    return true;
  }, () => false);
  trackPendingWrite(write);
  return write;
}

/** Resolves once every write started so far has committed or failed. */
export async function whenWritesSettled(): Promise<void> {
  while (inFlightWrites.size) await Promise.allSettled([...inFlightWrites]);
}

/**
 * Stops all further writes. Used when another tab takes over the workspace: anything this tab
 * saved afterwards could overwrite that tab's newer edits.
 */
export function suspendPersistence(): void {
  suspended = true;
}

/**
 * Drops the close snapshot only if what just committed is at least as new. The snapshot key is
 * shared by all tabs, so it is checked as stored: another tab may have replaced it with newer
 * edits whose own write has not committed yet.
 */
function removeSnapshotIfSuperseded(key: RecordKey, committedSavedAt: number): void {
  const snapshot = readPending(key);
  if (snapshot && snapshot.savedAt <= committedSavedAt) removeLocal(PENDING_KEYS[key]);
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
