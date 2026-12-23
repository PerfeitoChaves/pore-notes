// Sync cases that cost data: two Drive files for one page, reconnecting with newer local
// edits, folders edited during a merge, a new workspace on a device that was synced,
// reconnecting with another account, and starting the Drive over without its passphrase.
import type { Note, WorkspaceStructure } from '../../src/types/note';
import { createSeedNotes } from '../../src/data/seedNotes';
import { createNote, normalizeNote, normalizeWorkspaceStructure } from '../../src/lib/storage';
import { enableDriveSync, forgetDriveBaseline, inspectDrive, syncWithDrive, type SyncAdapter } from '../../src/lib/driveSync';

const STATE = 'pore.drive.state.v1';
const check = (ok: unknown, message: string) => {
  if (!ok) throw new Error(message);
};

const request = window.fetch.bind(window);
let throttle = 0;
/** How many files may still be erased before the internet drops. */
let erases = Infinity;
/** Whose Drive answers: each Google account has a folder of its own. */
let account = 'mock';
window.fetch = async (url, init) => {
  const endpoint = new URL(String(url), location.href);
  if (endpoint.hostname !== 'www.googleapis.com') return request(url, init);
  if (throttle > 0) {
    throttle -= 1;
    return new Response('{"error":{"errors":[{"reason":"userRateLimitExceeded"}]}}', { status: 403 });
  }
  if (init?.method === 'DELETE' && erases-- <= 0) throw new TypeError('Failed to fetch');
  return request('/' + account + endpoint.pathname + endpoint.search, { method: init?.method, body: init?.body });
};

/** A device: its own notes, folders and sync record, swapped in while it syncs. */
function device(start: Note[] = []) {
  let state: string | null = null;
  const d = {
    notes: start,
    structure: { folders: [], categories: [] } as WorkspaceStructure,
    history: [] as string[],
    onSnapshot: undefined as undefined | ((n: number) => void),
    text: (id: string) => d.notes.find((n) => n.id === id)?.content,
    edit: (id: string, content: string, at: number) => {
      d.notes = d.notes.map((n) => (n.id === id ? { ...n, content, updatedAt: at } : n));
    },
    folder: (name: string) => {
      d.structure = { ...d.structure, folders: [...d.structure.folders, { id: name, name, parentId: null, createdAt: 1 }] };
    },
    folders: () => d.structure.folders.map((f) => f.id).sort().join(),
    async use(fn: () => Promise<unknown>) {
      if (state) localStorage.setItem(STATE, state);
      else localStorage.removeItem(STATE);
      await fn();
      state = localStorage.getItem(STATE);
    },
    connect: (passphrase: string | null = null, startOver = false) => d.use(() => enableDriveSync(passphrase, startOver)),
    sync: (forceFull = false) => {
      let snapshots = 0;
      const adapter: SyncAdapter = {
        normalize: normalizeNote,
        normalizeStructure: normalizeWorkspaceStructure,
        getSnapshot: async () => {
          d.onSnapshot?.(++snapshots);
          return { notes: d.notes, structure: d.structure };
        },
        apply: async (c) => {
          const incoming = new Set([...c.upserts.map((n) => n.id), ...c.deletes]);
          d.notes = [...d.notes.filter((n) => !incoming.has(n.id)), ...c.upserts];
          if (c.structure) d.structure = c.structure;
        },
        keepConflictCopy: async (n) => void d.history.push(n.content),
      };
      return d.use(() => syncWithDrive(adapter, { forceFull }));
    },
  };
  return d;
}
const note = (id: string, content: string, at: number): Note => ({
  ...createNote({ title: id, content }), id, createdAt: 1000, updatedAt: at,
});
/** A page's file made by another device that had not seen the existing one. */
async function strayFile(n: Note, h: string) {
  const b = '--stray';
  const meta = { name: `note-${n.id}.json`, appProperties: { k: 'note', id: n.id, h, u: String(n.updatedAt) } };
  await request('/mock/upload/drive/v3/files', {
    method: 'POST', body: `${b}\r\n\r\n${JSON.stringify(meta)}\r\n${b}\r\n\r\n${JSON.stringify(n)}\r\n${b}--`,
  });
}

async function run() {
  localStorage.setItem('pore.drive.token.v1', JSON.stringify({ token: 'fixture', exp: Date.now() + 3600000 }));

  // Two files for one page: the newest wins whatever the listing order, on every device.
  const a = device([note('page', 'new', 5000)]);
  await a.connect();
  await a.sync();
  await strayFile(note('page', 'stale', 2000), 'other-hash');
  await a.sync();
  check(a.text('page') === 'new', 'Stale copy replaced the page (changes)');
  await a.sync(true);
  check(a.text('page') === 'new', 'Stale copy replaced the page (full listing)');
  const b = device();
  await b.connect();
  await b.sync();
  check(b.text('page') === 'new', 'Joining device took the stale copy');

  // Deleting the page removes every copy, so no full listing brings it back.
  a.notes = [];
  await a.sync();
  await b.sync();
  check(!b.notes.length, 'Deletion did not travel');
  await a.sync(true);
  await b.sync(true);
  check(!a.notes.length && !b.notes.length, 'Deleted page came back');

  // Reconnecting keeps the newest edit, not blindly what Drive has.
  a.notes = [note('trip', 'v1', 5000)];
  await a.sync();
  await b.sync();
  a.edit('trip', 'written while disconnected', 9000);
  await a.connect();
  await a.sync();
  check(a.text('trip') === 'written while disconnected', 'Reconnecting undid newer edits');
  check(a.history.includes('v1'), 'Older version not kept');
  await b.sync();
  check(b.text('trip') === 'written while disconnected', 'Newer edit not sent');

  // ...but an untouched sample page of a new install never beats a page really edited.
  const seed = createSeedNotes()[0];
  a.notes = [...a.notes, { ...seed, content: 'mine', updatedAt: seed.updatedAt - 1000 }];
  await a.sync();
  const fresh = device(createSeedNotes());
  await fresh.connect();
  await fresh.sync();
  check(fresh.text(seed.id) === 'mine', 'Sample page replaced a real one');

  // Folders created on both sides, plus one more while the merge is in flight: all stay.
  await b.sync();
  a.folder('fa');
  await a.sync();
  b.folder('fb');
  b.onSnapshot = (n) => {
    if (n === 2) b.folder('fc');
  };
  await b.sync();
  b.onSnapshot = undefined;
  await b.sync();
  await a.sync();
  check(b.folders() === 'fa,fb,fc', 'Folder lost here: ' + b.folders());
  check(a.folders() === 'fa,fb,fc', 'Folder lost there: ' + a.folders());

  // A new workspace on a synced device must not read as "deleted everything".
  const before = b.notes.length;
  a.notes = createSeedNotes();
  await a.use(async () => forgetDriveBaseline());
  await a.sync();
  await b.sync();
  check(b.notes.length >= before && b.text('trip'), 'New workspace erased Drive');
  check(a.text('trip') === 'written while disconnected', 'Pages did not come back from Drive');

  // Drive asking to slow down does not fail the pass.
  a.edit('trip', 'after throttle', 10000);
  throttle = 2;
  await a.sync();
  await b.sync();
  check(b.text('trip') === 'after throttle', 'Throttled pass lost the edit');

  // Signed in again, but with another account, which another device already syncs. What was agreed
  // with the first one says nothing there: pages it never had were not deleted.
  const mine = b.notes.map((n) => n.id).sort().join();
  account = 'other';
  const theirs = device([note('theirs', 'from the other account', 5000)]);
  await theirs.connect();
  await theirs.sync();
  const refusal = await b.sync(true).then(() => '', (error: Error) => error.message);
  check(b.notes.map((n) => n.id).sort().join() === mine, 'Another account erased the pages here');
  check(/outra pasta/.test(refusal), 'Another account went unnoticed: ' + refusal);
  await theirs.sync(true);
  check(theirs.notes.length === 1, 'Pages went to the other account unasked');

  // Turned off and on, it is that person's choice: both sides are joined.
  await b.connect();
  await b.sync();
  check(b.text('theirs') === 'from the other account' && b.text('trip') === 'after throttle', 'The two were not joined');

  // Nobody remembers the passphrase: the Drive starts over from the phone, and the PC keeps its pages.
  account = 'locked';
  const refused = (what: Promise<unknown>) => what.then(() => '', (error: Error) => error.message);
  const pc = device([note('diary', 'only on the PC', 5000)]);
  await pc.connect('frase antiga');
  await pc.sync();
  const phone = device([note('list', 'only on the phone', 6000)]);
  check(/incorreta/.test(await refused(phone.connect('errada'))), 'Joined with another passphrase');

  // Halfway through, the internet drops: neither side takes what is left for a folder in order.
  erases = 1;
  check(await refused(phone.connect('frase nova', true)), 'Went on with half the folder erased');
  erases = Infinity;
  check(/apagada/.test(await refused(pc.sync())), 'The PC did not notice that the folder is gone');
  const half = await inspectDrive();
  check(half.existing && half.encrypted, 'What was left passed for a new folder');
  check(await refused(phone.connect()), 'Joined what nobody can read');

  await phone.connect('frase nova', true);
  await phone.sync();
  check(phone.notes.length === 1 && phone.text('list'), 'Starting over changed the pages of the phone');
  check(/outra pasta/.test(await refused(pc.sync())), 'The PC went on with the folder of before');
  check(pc.text('diary') === 'only on the PC', 'Starting over erased the pages of the PC');
  await pc.connect('frase nova');
  await pc.sync();
  await phone.sync();
  for (const d of [pc, phone]) check(d.notes.map((n) => n.id).sort().join() === 'diary,list', 'The two were not joined');
}

run().then(
  () => request('/result', { method: 'POST', body: 'ok' }),
  (error) => request('/result', { method: 'POST', body: String(error) + '\n' + error.stack }),
);
