import type { Note } from '../types/note';

export type RecordKey = 'notes' | 'workspace';
export interface StoredRecord {
  savedAt: number;
  data: unknown;
}
type Records = Partial<Record<RecordKey, StoredRecord>>;
type Entry = [RecordKey, StoredRecord];

const ROWS = 'noteRows';
const ORDER = 'noteOrder';
const META = 'kv';
const DB_NAME = 'pore.data.v1';

// The revision and order live outside the individual rows. Editing a single
// paragraph must not serialize the entire collection, including all its IDs.
function indexNotes(data: unknown): Map<string, Note> {
  if (!Array.isArray(data)) throw new Error('Lista de notas inválida.');
  const index = new Map<string, Note>();
  for (const note of data) {
    if (!note || !note.id || typeof note.id !== 'string' || index.has(note.id) ||
        typeof note.content !== 'string' || typeof note.title !== 'string' ||
        typeof note.pinned !== 'boolean' || !Number.isFinite(note.createdAt) ||
        !Number.isFinite(note.updatedAt) || (note.lock && note.content !== '')) {
      throw new Error('Nota inválida ou repetida. Nenhuma alteração gravada.');
    }
    index.set(note.id, note);
  }
  return index;
}

export class DatabaseUnavailable extends Error {}

export function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 2);
    let blocked = false;
    request.onblocked = () => {
      blocked = true;
      reject(new DatabaseUnavailable('Feche as outras abas do pore. e tente novamente.'));
    };
    request.onupgradeneeded = () => {
      const tx = request.transaction!;
      if (blocked) { tx.abort(); return; }
      const db = request.result;
      const meta = db.objectStoreNames.contains(META) ? tx.objectStore(META) : db.createObjectStore(META);
      const rows = db.createObjectStore(ROWS, { keyPath: 'id' });
      const legacy = meta.get('notes');
      legacy.onsuccess = () => {
        const previous = legacy.result as StoredRecord | undefined;
        if (previous === undefined) return;
        try {
          if (!Number.isFinite(previous.savedAt)) throw Error('Revisão inválida.');
          const rawNotes = previous.data;
          const sanitized = Array.isArray(rawNotes)
            ? rawNotes.map((entry) =>
                entry && typeof entry === 'object' && 'lock' in entry && entry.lock && 'content' in entry && entry.content !== ''
                  ? { ...entry, content: '' }
                  : entry,
              )
            : rawNotes;
          const notes = indexNotes(sanitized);
          for (const note of notes.values()) rows.add(note);
          meta.put([...notes.keys()], ORDER);
          meta.put({ savedAt: previous.savedAt, count: notes.size }, 'notes');
        } catch {
          // The browser rolls back the schema change and preserves the v1 array.
          tx.abort();
        }
      };
    };
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => db.close();
      if (blocked) db.close();
      else resolve(db);
    };
    request.onerror = () => {
      if (['AbortError', 'VersionError', 'QuotaExceededError'].includes(request.error?.name ?? '')) {
        reject(new DatabaseUnavailable('Não foi possível atualizar a base de notas. Verifique o espaço livre e se o app está atualizado.'));
      } else reject(request.error);
    };
  });
}

interface Baseline {
  notes?: number;
  workspace?: number;
  rows: Map<string, Note>;
}
const baselines = new WeakMap<IDBDatabase, Baseline>();

export async function readWorkspace(db: IDBDatabase): Promise<Records> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction([META, ROWS], 'readonly');
    const meta = tx.objectStore(META);
    const header = meta.get('notes');
    const order = meta.get(ORDER);
    const workspace = meta.get('workspace');
    const all = tx.objectStore(ROWS).getAll();
    tx.onabort = () => reject(new DatabaseUnavailable('Falha ao abrir o espaço.'));
    tx.oncomplete = () => {
      try {
        const result: Records = { workspace: workspace.result };
        const map = indexNotes(all.result);
        if (header.result !== undefined || map.size || order.result !== undefined) {
          const ids: string[] = order.result;
          if (!Array.isArray(ids) || ids.length !== map.size || new Set(ids).size !== ids.length ||
              header.result?.count !== map.size || !Number.isFinite(header.result.savedAt) ||
              ids.some(id => !map.has(id))) {
            throw new Error('Índice de notas incompleto.');
          }
          result.notes = { savedAt: header.result.savedAt, data: ids.map(id => map.get(id)) };
        }
        baselines.set(db, { notes: result.notes?.savedAt, workspace: result.workspace?.savedAt,
          rows: result.notes ? indexNotes(result.notes.data) : map });
        resolve(result);
      } catch {
        reject(new DatabaseUnavailable('Falha de integridade. Dados originais preservados.'));
      }
    };
  });
}

// React creates immutable note objects. The identity check handles ordinary
// typing, while the value check covers normalized copies after startup.
function sameNote(a: Note | undefined, b: Note): boolean {
  if (a === b) return true;
  if (!a || a.updatedAt !== b.updatedAt || a.content !== b.content || a.title !== b.title) return false;
  const keys = new Set([...Object.keys(a), ...Object.keys(b)] as (keyof Note)[]);
  for (const k of keys) {
    if (a[k] === b[k]) continue;
    if (k !== 'lock' || JSON.stringify(a.lock) !== JSON.stringify(b.lock)) return false;
  }
  return true;
}

export function commitRecords(db: IDBDatabase, entries: Entry[], clearJournal?: string,
  stillCurrent?: () => boolean): Promise<void> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction([META, ROWS], 'readwrite');
    const meta = tx.objectStore(META);
    const store = tx.objectStore(ROWS);
    let next: Baseline | undefined;
    let failure: unknown;
    tx.onabort = () => reject(failure ?? tx.error ?? new Error('Gravação cancelada.'));
    tx.oncomplete = () => {
      if (next) baselines.set(db, next);
      resolve();
    };

    // Read the baseline inside the transaction so queued writes see the previous
    // commit. An aborted transaction never advances the in-memory revision.
    for (const [key, record] of entries) {
      const read = meta.get(key);
      read.onsuccess = () => {
        try {
          const base = baselines.get(db);
          if (!base || read.result?.savedAt !== base[key] ||
              (base[key] !== undefined && base[key]! >= record.savedAt) ||
              (stillCurrent && !stillCurrent())) {
            throw new Error('O espaço foi alterado durante a gravação. Reabra o pore.');
          }
          next ??= { ...base };
          next[key] = record.savedAt;
          if (key === 'workspace') {
            meta.put(record, key);
            return;
          }
          const index = indexNotes(record.data);
          const previousOrder = base.rows.keys();
          let reordered = index.size !== base.rows.size;
          for (const [id, note] of index) {
            if (!sameNote(base.rows.get(id), note)) store.put(note);
            if (!reordered && previousOrder.next().value !== id) reordered = true;
          }
          for (const id of base.rows.keys()) if (!index.has(id)) store.delete(id);
          if (reordered || base.notes === undefined) meta.put([...index.keys()], ORDER);
          meta.put({ savedAt: record.savedAt, count: index.size }, key);
          next.rows = index;
        } catch (error) {
          failure = error;
          tx.abort();
        }
      };
    }
    if (clearJournal) meta.delete(clearJournal);
  });
}
