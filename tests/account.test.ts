import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { beforeEach, describe, it } from 'node:test';
// @ts-expect-error a plain module, shared with the tests that open a browser
import { KEY, pretendSupabase } from '../desktop/tests/supabase-fixture.mjs';
import { onlyHere } from '../src/lib/driveShared.ts';
import type { SyncAdapter } from '../src/lib/driveSync.ts';
import {
  adoptSession,
  createNonce,
  deleteSupabaseAccount,
  disableSupabaseSync,
  enterWithGoogleProof,
  finishGooglePage,
  forgetSupabaseBaseline,
  googlePageUrl,
  isBackFromGoogle,
  loadSupabaseSession,
  loadSupabaseState,
  OtherAccountError,
  saveSupabaseConfig,
  signInWithSupabase,
  syncWithSupabase,
} from '../src/lib/supabaseSync.ts';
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

describe('Entering with Google', () => {
  beforeEach(() => saveSupabaseConfig(CONFIG));

  const proof = (email: string, nonce: string) =>
    `x.${Buffer.from(JSON.stringify({ email, nonce })).toString('base64url')}.x`;

  /** Google picks the person, and writes in its proof the number the app asked for. */
  const google = async (email: string) => {
    const { raw, hashed } = await createNonce();
    return enterWithGoogleProof(proof(email, hashed), raw, cloud.fetch);
  };

  it('makes the account of whoever never came, and opens the same one after', async () => {
    const pc = device([note('do-pc')]);
    const first = await google('ana@exemplo.com');
    await sync(pc);
    assert.deepEqual(cloud.of('ana@exemplo.com').map((r: { id: string }) => r.id), ['do-pc']);

    store.clear();
    saveSupabaseConfig(CONFIG);
    const phone = device([]);
    assert.equal((await google('ana@exemplo.com')).userId, first.userId);
    await sync(phone);
    assert.ok(phone.here.has('do-pc'));
  });

  it('refuses a proof that was made for someone else to use', async () => {
    const { hashed } = await createNonce();
    await assert.rejects(enterWithGoogleProof(proof('ana@exemplo.com', hashed), 'outro-numero', cloud.fetch));
    assert.equal(loadSupabaseSession(), null);
  });

  it('does not put the notes of one person in the account of another', async () => {
    const pc = device([note('da-ana')]);
    await google('ana@exemplo.com');
    await sync(pc);
    await disableSupabaseSync(cloud.fetch);

    const refusal = await google('bia@exemplo.com').then(() => null, (e: unknown) => e);
    assert.ok(refusal instanceof OtherAccountError);
    assert.equal(refusal.owner, 'ana@exemplo.com');
    assert.equal(loadSupabaseSession(), null);
    await assert.rejects(sync(pc));
    assert.equal(cloud.of('bia@exemplo.com').length, 0);

    // Both are theirs, and they say so.
    adoptSession(refusal.session);
    await sync(pc);
    assert.equal(cloud.of('bia@exemplo.com').length, 1);
    assert.equal(cloud.of('ana@exemplo.com').length, 1);
  });

  it('comes back to the browser with the account and the key to the Drive', async () => {
    assert.equal(isBackFromGoogle('?code=qualquer'), false);
    const page = new URL(await googlePageUrl('https://pore.exemplo/', 'escopo'));
    assert.equal(page.searchParams.get('redirect_to'), 'https://pore.exemplo/');
    cloud.codes.set('c1', { email: 'ana@exemplo.com', challenge: page.searchParams.get('code_challenge') });
    assert.equal(isBackFromGoogle('?code=c1'), true);
    const back = await finishGooglePage('?code=c1', cloud.fetch);
    assert.deepEqual([back.session.email, back.driveToken], ['ana@exemplo.com', 'de ana@exemplo.com']);
    assert.equal(isBackFromGoogle('?code=c1'), false);
  });

  it('says in plain words why it did not work', async () => {
    cloud.newUsers = false;
    await assert.rejects(google('nova@exemplo.com'), /não está aceitando contas novas/);
    cloud.google = false;
    await assert.rejects(google('nova@exemplo.com'), /ainda não foi ligado/);
  });

  it('erases the account from the cloud, and nothing from here', async () => {
    const pc = device([note('a')]);
    await google('ana@exemplo.com');
    await google('ana@exemplo.com');
    await sync(pc);
    await deleteSupabaseAccount(cloud.fetch);
    assert.equal(cloud.users.size + cloud.notes.size + cloud.states.size, 0);
    assert.deepEqual([pc.here.size, loadSupabaseState().enabled, loadSupabaseSession()], [1, false, null]);
    // The device belongs to nobody now: anyone may take it.
    await google('bia@exemplo.com');
  });

  it('brings everything back to a browser that lost its pages', async () => {
    await google('ana@exemplo.com');
    await sync(device([note('a'), note('b')]));
    forgetSupabaseBaseline();
    const empty = device([]);
    await sync(empty);
    assert.equal(empty.here.size, 2);
    assert.equal(cloud.of('ana@exemplo.com').length, 2);
  });
});

it('only a file that did not go up keeps the notes from leaving the device', () => {
  const file = (way: 'up' | 'down') => ({ name: 'filme.mp4', way, why: 'cheio', tries: 1, next: 0 });
  assert.equal(onlyHere([]), false);
  assert.equal(onlyHere([file('down')]), false);
  assert.equal(onlyHere([file('down'), file('up')]), true);
});

describe('the pages that Google asks for', () => {
  const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

  it('are where the app and the home page say they are', () => {
    const page = /pore-notes\.amplify\.app\/([\w.]+)/.exec(read('src/components/AccountPanel.tsx'))![1];
    assert.match(read(`public/${page}`), /<h1>Política de privacidade<\/h1>/);
    assert.match(read('public/sobre.html'), new RegExp(`href="/${page}"`));
  });

  it('tell of the hidden folder, the limits on its use and how to erase everything', () => {
    const policy = read('public/privacidade.html').replace(/\s+/g, ' ');
    for (const words of ['pasta oculta no seu Google Drive', 'Uso Limitado', 'Apagar minha conta', 'myaccount.google.com/connections']) {
      assert.ok(policy.includes(words), words);
    }
  });
});
