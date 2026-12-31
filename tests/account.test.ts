import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
// @ts-expect-error a plain module, shared with the tests that open a browser
import { KEY, pretendSupabase } from '../desktop/tests/supabase-fixture.mjs';
import type { SyncAdapter } from '../src/lib/driveSync.ts';
import { signInWithSupabase, syncWithSupabase } from '../src/lib/supabaseSync.ts';
import type { Note, WorkspaceStructure } from '../src/types/note.ts';

const CONFIG = { url: 'https://demo.supabase.co', anonKey: KEY };

const note = (id: string, content = `texto de ${id}`, updatedAt = 1000): Note =>
  ({ id, title: id, content, createdAt: 1000, updatedAt, pinned: false, archived: false }) as Note;

/** A device: what it has in `notes`, and the sync going over it. */
function device(notes: Note[]) {
  const here = new Map(notes.map((n) => [n.id, n]));
  let structure: WorkspaceStructure = { folders: [], categories: [] };
  const adapter: SyncAdapter = {
    getSnapshot: async () => ({ notes: [...here.values()], structure }),
    apply: async ({ upserts, deletes, structure: next }) => {
      for (const id of deletes) here.delete(id);
      for (const n of upserts) here.set(n.id, n);
      if (next) structure = next;
    },
    keepConflictCopy: async () => {},
    normalize: (raw) => raw as Note,
    normalizeStructure: (raw) => raw as WorkspaceStructure,
  };
  return { here, adapter };
}

let cloud: ReturnType<typeof pretendSupabase>;
let store: Map<string, string>;
const sync = (d: ReturnType<typeof device>) => syncWithSupabase(d.adapter, { fetchImpl: cloud.fetch });
const enter = (email: string) => signInWithSupabase(CONFIG, email, 'senha-de-teste', cloud.fetch);

beforeEach(() => {
  store = new Map();
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, String(v)),
      removeItem: (k: string) => void store.delete(k),
    },
  });
  cloud = pretendSupabase();
});

describe('Text sync for whoever has many notes', () => {
  it('keeps every note of a person with more than one page of them', async () => {
    const d = device(Array.from({ length: 2300 }, (_, i) => note(`n${String(i).padStart(4, '0')}`)));
    await enter('ana@exemplo.com');
    await sync(d);
    assert.equal(cloud.of('ana@exemplo.com').length, 2300);
    const again = await sync(d);
    assert.equal(d.here.size, 2300);
    assert.deepEqual([again.deletedLocal, again.uploaded], [0, 0]);

    store.clear();
    const phone = device([]);
    await enter('ana@exemplo.com');
    await sync(phone);
    assert.equal(phone.here.size, 2300);
  });

  it('never erases what is here because the cloud was emptied', async () => {
    const d = device([note('a'), note('b')]);
    await enter('ana@exemplo.com');
    await sync(d);
    cloud.notes.clear();
    await sync(d);
    assert.equal(d.here.size, 2);
    assert.equal(cloud.of('ana@exemplo.com').length, 2);
  });

  it('does not bring the text again when nothing changed', async () => {
    const d = device(Array.from({ length: 40 }, (_, i) => note(`n${i}`, 'x'.repeat(20_000))));
    await enter('ana@exemplo.com');
    await sync(d);
    cloud.sent = 0;
    await sync(d);
    assert.ok(cloud.sent < 20_000, `${cloud.sent} letters came for nothing`);

    const row = cloud.of('ana@exemplo.com')[0];
    const newer = { ...d.here.get(row.id)!, content: 'mudou no celular', updatedAt: 2000 };
    const { computeNoteSyncHash, noteToSupabaseRow } = await import('../src/lib/supabaseSync.ts');
    cloud.notes.set(`${row.user_id}/${row.id}`, noteToSupabaseRow(newer, row.user_id, computeNoteSyncHash(newer, d.adapter.normalize)));
    cloud.sent = 0;
    await sync(d);
    assert.equal(d.here.get(row.id)!.content, 'mudou no celular');
    assert.ok(cloud.sent < 20_000);
  });
});
