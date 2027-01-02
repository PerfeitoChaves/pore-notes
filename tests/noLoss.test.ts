// What could make a note disappear: two devices at the same moment, a device that did not save, a
// page the cloud refuses. Each device here has its own notes and its own memory of the last sync.
import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
// @ts-expect-error a plain module, shared with the tests that open a browser
import { KEY, pretendSupabase } from '../desktop/tests/supabase-fixture.mjs';
import { createSeedNotes, createSeedWorkspace } from '../src/data/seedNotes.ts';
import type { SyncAdapter } from '../src/lib/driveSync.ts';
import {
  computeNoteSyncHash,
  computeStructureSyncHash,
  forgetBaselineIfBehind,
  loadSupabaseState,
  markRestoredNotes,
  signInWithSupabase,
  syncWithSupabase,
} from '../src/lib/supabaseSync.ts';
import type { Note, WorkspaceStructure } from '../src/types/note.ts';

const ANA = 'ana@exemplo.com';
const note = (id: string, content = `texto de ${id}`, updatedAt = 1000): Note =>
  ({ id, title: id, content, pageType: 'note', createdAt: 1000, updatedAt, pinned: false, archived: false }) as Note;
const folder = (id: string) => ({ id, name: id, parentId: null }) as WorkspaceStructure['folders'][number];

let cloud: ReturnType<typeof pretendSupabase>;
let store = new Map<string, string>();
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, String(v)),
    removeItem: (k: string) => void store.delete(k),
  },
});

function device(notes: Note[] = [], structure: WorkspaceStructure = { folders: [], categories: [] }) {
  const mine = new Map<string, string>();
  const self = {
    here: new Map(notes.map((n) => [n.id, n])),
    structure,
    /** What a conflict kept aside: the texts. */
    kept: [] as string[],
    /** The version of its storage, as the app counts it. */
    saved: { notes: 1, workspace: 1 },
    normalize: (raw: unknown) => raw as Note,
    use: () => {
      store = mine;
    },
    enter: async () => {
      self.use();
      await signInWithSupabase({ url: 'https://demo.supabase.co', anonKey: KEY }, ANA, 'senha-de-teste', cloud.fetch);
    },
    sync: () => {
      self.use();
      return syncWithSupabase(adapter, { fetchImpl: cloud.fetch });
    },
    write: (id: string, content: string, updatedAt: number) => {
      self.here.set(id, { ...(self.here.get(id) ?? note(id)), content, updatedAt });
    },
    text: (id: string) => self.here.get(id)?.content,
  };
  const adapter: SyncAdapter = {
    getSnapshot: async () => ({ notes: [...self.here.values()], structure: self.structure }),
    apply: async ({ upserts, deletes, structure: next }) => {
      for (const id of deletes) self.here.delete(id);
      for (const n of upserts) self.here.set(n.id, n);
      if (next) self.structure = next;
    },
    keepConflictCopy: async (n) => void self.kept.push(n.content),
    savedMark: () => ({ ...self.saved }),
    normalize: (raw) => self.normalize(raw),
    normalizeStructure: (raw) => raw as WorkspaceStructure,
  };
  return self;
}

const row = (id: string) => cloud.notes.get(`${cloud.users.get(ANA)}/${id}`);
const inCloud = (id: string) => (row(id)?.deleted_at == null ? row(id)?.content : undefined);
/** Writes straight in the cloud what another device had: the note, as its app sends it. */
function fromElsewhere(n: Note) {
  const user_id = cloud.users.get(ANA);
  const { id, title, content, pageType, createdAt, updatedAt, ...meta } = n;
  cloud.notes.set(`${user_id}/${id}`, {
    user_id, id, title, content, page_type: pageType, meta, created_at: createdAt, updated_at: updatedAt, deleted_at: null,
    content_hash: computeNoteSyncHash(n, (raw) => raw as Note),
  });
}

beforeEach(() => {
  cloud = pretendSupabase();
});

describe('Two devices at the same moment', () => {
  it('does not write over an edit that got to the cloud after this device looked', async () => {
    const pc = device([note('a')]);
    await pc.enter();
    await pc.sync();
    pc.write('a', 'escrito no PC', 2000);
    cloud.meanwhile = () => fromElsewhere(note('a', 'escrito no celular', 3000));
    await pc.sync();
    assert.equal(inCloud('a'), 'escrito no celular');
    assert.equal(pc.text('a'), 'escrito no celular');
    assert.deepEqual(pc.kept, ['escrito no PC'], 'and what was written here is kept aside');
  });

  it('does not delete a page that someone edited after this device looked', async () => {
    const pc = device([note('a')]);
    await pc.enter();
    await pc.sync();
    pc.here.delete('a');
    cloud.meanwhile = () => fromElsewhere(note('a', 'editada no celular', 3000));
    await pc.sync();
    assert.equal(inCloud('a'), 'editada no celular');
    assert.equal(pc.text('a'), 'editada no celular');
  });

  it('does not write over a new page that has the same id', async () => {
    const pc = device([note('capture', 'do PC', 2000)]);
    await pc.enter();
    cloud.meanwhile = () => fromElsewhere(note('capture', 'do celular', 3000));
    await pc.sync();
    assert.equal(inCloud('capture'), 'do celular');
    assert.deepEqual(pc.kept, ['do PC']);
  });

  it('keeps the folders both created', async () => {
    const pc = device([note('a')], { folders: [folder('casa')], categories: [] });
    await pc.enter();
    await pc.sync();
    pc.structure = { folders: [folder('casa'), folder('do PC')], categories: [] };
    cloud.meanwhile = () => {
      const payload = { folders: [folder('casa'), folder('do celular')], categories: [] };
      const user_id = cloud.users.get(ANA);
      cloud.states.set(`${user_id}/workspace`, {
        user_id, key: 'workspace', payload, content_hash: computeStructureSyncHash(payload), updated_at: 3000,
      });
    };
    await pc.sync();
    const ids = ['casa', 'do PC', 'do celular'];
    assert.deepEqual(pc.structure.folders.map((f) => f.id).sort(), ids);
    assert.deepEqual(cloud.states.get(`${cloud.users.get(ANA)}/workspace`).payload.folders.map((f: { id: string }) => f.id).sort(), ids);
  });
});

describe('Something the cloud refuses', () => {
  it('sends every other page when one is too big, and says which one stayed', async () => {
    const pc = device([note('grande', 'x'.repeat(2 * 1024 * 1024 + 1)), note('a'), note('b')]);
    await pc.enter();
    await pc.sync();
    assert.equal(inCloud('a'), 'texto de a');
    assert.equal(inCloud('b'), 'texto de b');
    const refused = Object.values(loadSupabaseState().refused ?? {});
    assert.deepEqual(refused.map((r) => r.title), ['grande']);
    assert.match(refused[0].why, /2 MB/);
    pc.write('grande', 'agora cabe', 2000);
    await pc.sync();
    assert.equal(inCloud('grande'), 'agora cabe');
    assert.deepEqual(loadSupabaseState().refused ?? {}, {});
  });

  it('sends the rest of the batch when the server refuses one, and does not insist at every turn', async () => {
    cloud.refuses = (r: { id: string }) => r.id === 'b';
    const pc = device([note('a'), note('b'), note('c')]);
    await pc.enter();
    await pc.sync();
    assert.equal(inCloud('a'), 'texto de a');
    assert.equal(inCloud('c'), 'texto de c');
    assert.match(loadSupabaseState().refused?.b.why ?? '', /limite de espaço/);
    cloud.asked.length = 0;
    await pc.sync();
    assert.equal(cloud.asked.filter((a: string) => /^(POST|PATCH) .*pore_notes/.test(a)).length, 0);
  });

  it('takes the characters Postgres has no place for, and leaves the page here as it is', async () => {
    const odd = 'colado\u0000de um PDF \ud83d fim';
    const pc = device([note('a', odd), note('b')]);
    await pc.enter();
    await pc.sync();
    assert.equal(inCloud('a'), 'coladode um PDF \ufffd fim');
    assert.equal(inCloud('b'), 'texto de b');
    const phone = device();
    await phone.enter();
    await phone.sync();
    await phone.sync();
    await pc.sync();
    assert.equal(pc.text('a'), odd);
    assert.equal(pc.kept.length + phone.kept.length, 0);
  });

  it('does not write over a page that this version cannot read', async () => {
    const pc = device([note('a')]);
    await pc.enter();
    await pc.sync();
    fromElsewhere(note('a', 'de uma versão mais nova', 2000));
    pc.write('a', 'escrito aqui', 3000);
    pc.normalize = (raw) => ((raw as Note).content === 'de uma versão mais nova' ? null : raw) as Note;
    await pc.sync();
    assert.equal(inCloud('a'), 'de uma versão mais nova');
    assert.equal(pc.text('a'), 'escrito aqui');
    assert.match(loadSupabaseState().refused?.a.why ?? '', /versão mais nova/);
  });
});

describe('A device that is behind', () => {
  const unsaved = async () => {
    const pc = device([note('a', 'salvo', 1000)]);
    await pc.enter();
    await pc.sync();
    const disk = new Map(pc.here);
    // Both went to the cloud, and the app closed before the device saved them.
    pc.write('a', 'escrito depois', 2000);
    pc.write('nova', 'página nova', 2000);
    pc.saved = { notes: 2, workspace: 1 };
    await pc.sync();
    pc.here = disk;
    pc.use();
    return pc;
  };

  it('takes from the cloud what it did not manage to save', async () => {
    const pc = await unsaved();
    forgetBaselineIfBehind({ notes: 1, workspace: 1 });
    await pc.sync();
    assert.equal(inCloud('a'), 'escrito depois');
    assert.equal(inCloud('nova'), 'página nova');
    assert.equal(pc.text('a'), 'escrito depois');
    assert.equal(pc.text('nova'), 'página nova');
  });

  it('still deletes in the cloud what was deleted here, when it saved everything', async () => {
    const pc = device([note('a'), note('b')]);
    await pc.enter();
    await pc.sync();
    forgetBaselineIfBehind({ notes: 1, workspace: 1 });
    pc.here.delete('b');
    await pc.sync();
    assert.equal(inCloud('b'), undefined);
    assert.equal(pc.here.has('b'), false);
  });

  it('does not send back a page without what only a newer version knows', async () => {
    const phone = device();
    await phone.enter();
    fromElsewhere({ ...note('a', 'texto', 2000), novidade: 'só a versão nova entende' } as unknown as Note);
    phone.normalize = (raw) => {
      const { novidade: _novidade, ...known } = raw as Note & { novidade?: string };
      return known as Note;
    };
    await phone.sync();
    await phone.sync();
    assert.equal(phone.text('a'), 'texto');
    assert.equal(row('a').meta.novidade, 'só a versão nova entende');
  });
});

describe('What was deleted', () => {
  it('stays when a backup brings it back', async () => {
    const pc = device([note('a'), note('b')]);
    await pc.enter();
    await pc.sync();
    pc.here.delete('a');
    await pc.sync();
    assert.equal(inCloud('a'), undefined);
    pc.here.set('a', note('a'));
    markRestoredNotes(['a', 'b']);
    await pc.sync();
    assert.equal(pc.text('a'), 'texto de a');
    assert.equal(inCloud('a'), 'texto de a');
    // And on the other device too.
    const phone = device();
    await phone.enter();
    await phone.sync();
    assert.equal(phone.text('a'), 'texto de a');
    // Deleted again, it goes for good.
    pc.here.delete('a');
    await pc.sync();
    assert.equal(inCloud('a'), undefined);
    assert.equal(pc.here.has('a'), false);
  });

  it('does not come back with the sample pages and folders of a device that just installed the app', async () => {
    const seeds = createSeedNotes();
    const old = device(seeds, createSeedWorkspace().structure);
    await old.enter();
    await old.sync();
    old.here.delete(seeds[0].id);
    const [gone, ...left] = old.structure.folders;
    old.structure = { folders: left, categories: old.structure.categories.filter((c) => c.folderId !== gone.id) };
    await old.sync();
    const fresh = device(
      createSeedNotes().map((n) => ({ ...n, createdAt: n.createdAt + 9e9, updatedAt: n.updatedAt + 9e9 })),
      createSeedWorkspace().structure,
    );
    await fresh.enter();
    await fresh.sync();
    assert.equal(fresh.here.has(seeds[0].id), false);
    assert.equal(inCloud(seeds[0].id), undefined);
    assert.deepEqual(fresh.structure.folders.map((f) => f.id), left.map((f) => f.id));
  });
});
