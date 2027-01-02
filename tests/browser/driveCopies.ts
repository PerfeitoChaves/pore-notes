// Sync cases that cost data: two Drive files for one page, reconnecting with newer local
// edits, folders edited during a merge, a new workspace on a device that was synced,
// reconnecting with another account, a folder that an older version locked, and a device that
// could not save what it got.
import { lockedFiles, lockFolder, type Send } from './oldLock';
import type { Note, WorkspaceStructure } from '../../src/types/note';
import { createSeedNotes } from '../../src/data/seedNotes';
import { createNote, normalizeNote, normalizeWorkspaceStructure } from '../../src/lib/storage';
import { disableDriveSync, enableDriveSync, forgetDriveBaseline, forgetDriveBaselineIfBehind, syncWithDrive, type SyncAdapter } from '../../src/lib/driveSync';

const STATE = 'pore.drive.state.v1';
const check = (ok: unknown, message: string) => {
  if (!ok) throw new Error(message);
};

const request = window.fetch.bind(window);
let throttle = 0;
/** How many files may still be erased, or written, before the internet drops. */
let erases = Infinity;
let uploads = Infinity;
/** Whose Drive answers: each Google account has a folder of its own. */
let account = 'mock';
window.fetch = async (url, init) => {
  const endpoint = new URL(String(url), location.href);
  if (endpoint.hostname !== 'www.googleapis.com') return request(url, init);
  if (throttle > 0) {
    throttle -= 1;
    return new Response('{"error":{"errors":[{"reason":"userRateLimitExceeded"}]}}', { status: 403 });
  }
  const out = (init?.method === 'DELETE' && erases-- <= 0) || (endpoint.pathname.startsWith('/upload/') && uploads-- <= 0);
  if (out) throw new TypeError('Failed to fetch');
  return request('/' + account + endpoint.pathname + endpoint.search, { method: init?.method, body: init?.body });
};

/** Where versions up to 1.0.101 keep the key of a locked folder. */
const keepKey = (key: CryptoKey) => new Promise<void>((resolve, reject) => {
  const opening = indexedDB.open('pore-drive-key', 1);
  opening.onupgradeneeded = () => opening.result.createObjectStore('kv');
  opening.onerror = () => reject(opening.error);
  opening.onsuccess = () => {
    const tx = opening.result.transaction('kv', 'readwrite');
    tx.objectStore('kv').put(key, 'key');
    tx.oncomplete = () => { opening.result.close(); resolve(); };
  };
});

/** A device: its own notes, folders and sync record, swapped in while it syncs. */
function device(start: Note[] = []) {
  let state: string | null = null;
  const d = {
    notes: start,
    structure: { folders: [], categories: [] } as WorkspaceStructure,
    history: [] as string[],
    /** How many times its storage has saved, and whether it refuses to. */
    saves: 1,
    full: false,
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
      try {
        await fn();
      } finally {
        state = localStorage.getItem(STATE);
      }
    },
    connect: (how?: Parameters<typeof enableDriveSync>[0]) => d.use(() => enableDriveSync(how)),
    sync: (forceFull = false, mediaOnly = false) => {
      let snapshots = 0;
      const adapter: SyncAdapter = {
        normalize: normalizeNote,
        normalizeStructure: normalizeWorkspaceStructure,
        getSnapshot: async () => {
          d.onSnapshot?.(++snapshots);
          return { notes: d.notes, structure: d.structure };
        },
        savedMark: () => ({ notes: d.saves, workspace: 1 }),
        apply: async (c) => {
          if (d.full) throw new Error('Sem espaço');
          const incoming = new Set([...c.upserts.map((n) => n.id), ...c.deletes]);
          d.notes = [...d.notes.filter((n) => !incoming.has(n.id)), ...c.upserts];
          if (c.structure) d.structure = c.structure;
        },
        keepConflictCopy: async (n) => void d.history.push(n.content),
      };
      return d.use(() => syncWithDrive(adapter, { forceFull, mediaOnly }));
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

  // An older version locked the folder. The device that kept the key opens it, with nothing to type,
  // and what it could not finish is no loss: each file is readable all along.
  account = 'locked';
  const refused = (what: Promise<unknown>) => what.then(() => '', (error: Error) => error.message);
  const send: Send = async (method, path, body) =>
    new Uint8Array(await (await request('/locked' + path, { method, body })).arrayBuffer());
  const pc = device([note('diary', 'only on the PC', 5000), note('trip', 'on the PC too', 5000)]);
  pc.folder('fpc');
  await pc.connect();
  await pc.sync();
  /** The PC as an older version leaves it: the folder locked, and the key at hand. */
  const lock = async () => {
    await keepKey(await lockFolder(send, 'frase antiga'));
    await pc.use(async () => localStorage.setItem(STATE, JSON.stringify({ ...JSON.parse(localStorage.getItem(STATE)!), encrypted: true })));
  };
  await lock();
  check((await lockedFiles(send)).length > 2, 'The folder was not locked to begin with');

  uploads = 1;
  check(await refused(pc.sync()), 'Went on without internet');
  uploads = Infinity;
  check((await lockedFiles(send)).length, 'It did not stop halfway');
  check(/incorreta/.test(await refused(device().connect({ passphrase: 'errada' }))), 'Joined a folder that is still being opened');
  pc.edit('diary', 'written while it was locked', 7000);
  await pc.sync();
  check(!(await lockedFiles(send)).length, 'Still locked: ' + (await lockedFiles(send)));
  check(pc.notes.length === 2 && pc.text('diary') === 'written while it was locked', 'Opening it changed the pages');

  const phone = device([note('list', 'only on the phone', 6000)]);
  await phone.connect();
  await phone.sync();
  await pc.sync();
  const ids = (d: { notes: Note[] }) => d.notes.map((n) => n.id).sort().join();
  for (const d of [pc, phone]) check(ids(d) === 'diary,list,trip' && d.folders() === 'fpc', 'Not the same on both: ' + ids(d));
  check(phone.text('diary') === 'written while it was locked', 'The phone got an older page');

  // Signed in to another account meanwhile: that folder is not this key's to open. And turning the
  // sync off, before it had the time to, does not throw the key away.
  await lock();
  account = 'other';
  check(/outra pasta/.test(await refused(pc.sync())), 'Took the folder of another account for its own');
  account = 'locked';
  const token = localStorage.getItem('pore.drive.token.v1')!;
  await pc.use(disableDriveSync);
  localStorage.setItem('pore.drive.token.v1', token);
  await pc.connect();
  await pc.sync();
  check(!(await lockedFiles(send)).length && ids(pc) === 'diary,list,trip', 'Turning it off threw the key away');

  // With no device that has the key, the passphrase opens it for good.
  await lockFolder(send, 'frase antiga');
  const tablet = device();
  check(/frase-senha/.test(await refused(tablet.connect())), 'Joined a locked folder');
  check(/incorreta/.test(await refused(tablet.connect({ passphrase: 'errada' }))), 'Joined with another passphrase');
  await tablet.connect({ passphrase: 'frase antiga' });
  await tablet.sync();
  check(ids(tablet) === 'diary,list,trip' && !(await lockedFiles(send)).length, 'The passphrase did not open it');

  // Nobody remembers it either: the Drive starts over from the phone, and no other device loses pages,
  // not even when the internet drops halfway.
  await lockFolder(send, 'frase esquecida');
  phone.notes = [note('list', 'only on the phone', 6000)];
  erases = 1;
  check(await refused(phone.connect({ startOver: true })), 'Went on with half the folder erased');
  erases = Infinity;
  check(/apagada/.test(await refused(tablet.sync())), 'The tablet did not notice that the folder is gone');
  check(/pela metade/.test(await refused(phone.connect())), 'What was left passed for a new folder');
  await phone.connect({ startOver: true });
  await phone.sync();
  check(ids(phone) === 'list', 'Starting over changed the pages of the phone');
  check(/outra pasta/.test(await refused(tablet.sync())), 'The tablet went on with the folder of before');
  check(ids(tablet) === 'diary,list,trip', 'Starting over erased the pages of the tablet');
  await tablet.connect();
  await tablet.sync();
  await phone.sync();
  for (const d of [tablet, phone]) check(ids(d) === 'diary,list,trip', 'The two were not joined');

  // What came and could not be saved is not something this device has, much less something it deleted.
  phone.edit('diary', 'newer on the phone', 20000);
  phone.notes = [...phone.notes, note('new', 'made on the phone', 20000)];
  phone.folder('fnew');
  await phone.sync();
  tablet.edit('trip', 'edited on the tablet', 20000);
  tablet.folder('ftab');
  tablet.full = true;
  check(/Sem espaço/.test(await refused(tablet.sync())), 'The storage did not refuse');
  tablet.full = false;
  await tablet.sync();
  await phone.sync();
  for (const d of [tablet, phone]) {
    check(d.text('new') === 'made on the phone', 'A page that was not saved here was erased there');
    check(d.text('diary') === 'newer on the phone', 'The old version replaced the one that was not saved');
    check(d.text('trip') === 'edited on the tablet', 'The edit made here did not go');
    check(d.folders() === 'fnew,fpc,ftab', 'A folder that was not saved here was erased there: ' + d.folders());
  }

  // The app closed before saving: what it opens with is older than what was agreed on.
  const unsaved = tablet.notes;
  phone.notes = [...phone.notes, note('late', 'came at the end', 21000)];
  phone.edit('diary', 'the last one', 21000);
  await phone.sync();
  tablet.saves = 2;
  await tablet.sync();
  tablet.notes = unsaved;
  await tablet.use(async () => forgetDriveBaselineIfBehind({ notes: 1, workspace: 1 }));
  await tablet.sync();
  await phone.sync();
  for (const d of [tablet, phone]) {
    check(d.text('late') === 'came at the end', 'What was not saved was taken for deleted');
    check(d.text('diary') === 'the last one', 'What was not saved was taken for an edit');
  }

  // While the texts go by the account, Drive only takes the files. Back to Drive, nothing was missed.
  phone.edit('diary', 'while the tablet was not looking', 22000);
  await phone.sync();
  await tablet.sync(false, true);
  await tablet.sync();
  check(tablet.text('diary') === 'while the tablet was not looking', 'An edit made meanwhile was missed');

  // A page that does not open holds nobody else, and is never written over.
  const meta = { name: 'note-broken.json', appProperties: { k: 'note', id: 'broken', h: 'x', u: '23000' } };
  await request('/locked/upload/drive/v3/files', {
    method: 'POST', body: `--b\r\n\r\n${JSON.stringify(meta)}\r\n--b\r\n\r\n{}\r\n--b--`,
  });
  phone.edit('trip', 'past the broken one', 23000);
  for (const d of [phone, tablet, tablet]) check(/inválida/.test(await refused(d.sync())), 'The broken page went unnoticed');
  check(tablet.text('trip') === 'past the broken one', 'A broken page stopped the others');
}

run().then(
  () => request('/result', { method: 'POST', body: 'ok' }),
  (error) => request('/result', { method: 'POST', body: String(error) + '\n' + error.stack }),
);
