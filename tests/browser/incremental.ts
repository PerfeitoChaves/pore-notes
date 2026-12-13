import { openDb, commitRecords, readWorkspace, DatabaseUnavailable } from '../../src/lib/noteDatabase';
import { createNote } from '../../src/lib/storage';

function check(value: unknown, message: string) {
  if (!value) throw Error(message);
}

export async function testIncrementalStore() {
  const sample = createNote({ title: 'migration', content: 'a'.repeat(1024) });
  const notes = Array.from({ length: 10000 }, (_, id) => ({ ...sample, id: 'id-' + id }));
  // An older tab must block the upgrade, and a malformed v1 list must roll back.
  const legacyConnection = () => new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open('pore.data.v1', 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore('kv').put({ data: [sample, sample], savedAt: 10 }, 'notes');
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  const oldTab = await legacyConnection();
  const expectUnavailable = () => openDb().then(
    () => { throw Error('Unsafe migration succeeded'); },
    err => { check(err instanceof DatabaseUnavailable, 'Expected safe startup failure'); return err.message; },
  );
  check((await expectUnavailable()).includes('abas'), 'Blocked upgrade instructions');
  oldTab.close();
  await expectUnavailable();
  const preserved = await legacyConnection();
  check(preserved.version === 1 && !preserved.objectStoreNames.contains('noteRows'), 'Schema rollback');
  await new Promise<void>((resolve, reject) => {
    const tx = preserved.transaction('kv', 'readwrite');
    const store = tx.objectStore('kv');
    const before = store.get('notes');
    before.onsuccess = () => {
      if (before.result?.data?.length !== 2) { tx.abort(); return; }
      store.put({ data: notes, savedAt: 10 }, 'notes');
      store.put({ data: { folders: [], categories: [] }, savedAt: 11 }, 'workspace');
    };
    tx.oncomplete = () => { preserved.close(); resolve(); };
    tx.onabort = () => reject(Error('Legacy data lost'));
  });
  const db = await openDb();
  const stale = await openDb();
  const start = await readWorkspace(db);
  check(start.notes?.savedAt === 10 && start.workspace?.savedAt === 11, 'v1 revisions');
  const initial = start.notes!.data as typeof notes;
  check(initial.length === 10000 && initial[9].id === 'id-9', 'v1 ordering');
  await readWorkspace(stale);

  const before = IDBObjectStore.prototype.put;
  const keys: string[] = [];
  IDBObjectStore.prototype.put = function(value, key) {
    keys.push(this.name === 'noteRows' ? value.id : String(key));
    return key === undefined ? before.call(this, value) : before.call(this, value, key);
  };
  const edited = initial.slice();
  edited[9999] = { ...edited[9999], content: 'changed' };
  try {
    await commitRecords(db, [['notes', { savedAt: 12, data: edited }]]);
  } finally { IDBObjectStore.prototype.put = before; }
  check(keys.join(',') === 'id-9999,notes', 'One edit should write one row and one header: ' + keys.length);
  await commitRecords(stale, [['notes', { savedAt: 13, data: [] }]]).then(
    () => { throw Error('Stale database overwrote notes'); }, () => {});
  stale.close();
  const invalid = [edited[0], edited[0]];
  await commitRecords(db, [['workspace', { savedAt: 13, data: {} }], ['notes', { savedAt: 14, data: invalid }]])
    .then(() => { throw Error('Duplicate IDs accepted'); }, () => {});
  const result = await readWorkspace(db);
  check(result.notes?.savedAt === 12 && result.workspace?.savedAt === 11, 'Failed transaction advanced revision');
  check((result.notes!.data as typeof notes)[9999]?.content === 'changed', 'Edit lost after abort');
  const shortened = [edited[3], edited[1]];
  await Promise.all([
    commitRecords(db, [['notes', { savedAt: 15, data: shortened }]]),
    commitRecords(db, [['notes', { savedAt: 16, data: [...shortened].reverse() }]]),
  ]);
  db.close();
  const reopened = await openDb();
  const rows = (await readWorkspace(reopened)).notes!.data as typeof notes;
  check(rows.length === 2 && rows[0].id === 'id-1' && rows[1].id === 'id-3', 'Reorder/delete/reopen');
  await commitRecords(reopened, [['notes', { savedAt: 17, data: [] }]]);
  reopened.close();
}
