// The files of the pages on Google Drive: one erased here leaves Drive and the other device, one that
// a page may still use stays, one that cannot go or come does not hold the pages back, and a big one
// goes up in a way that survives a drop.
import type { Note, NoteLockPayload, WorkspaceStructure } from '../../src/types/note';
import { createNote, normalizeNote, normalizeWorkspaceStructure } from '../../src/lib/storage';
import { enableDriveSync, loadDriveState, syncWithDrive, type SyncAdapter } from '../../src/lib/driveSync';
import {
  deleteMediaRecordsByIds, listAllRawMediaRecords, putRawMediaRecords, type StoredMediaRecord,
} from '../../src/lib/mediaStore';
import { createLockedNoteSession } from '../../src/lib/noteLock';
import { deleteVersionSnapshotsForNotes, saveNoteVersionSnapshot } from '../../src/lib/versionHistory';

const STATE = 'pore.drive.state.v1';
const HOUR = 3600_000;
const check = (ok: unknown, message: string) => {
  if (!ok) throw new Error(message);
};

// The clock can be put ahead, for what waits hours before it happens; and what waits seconds, does not.
const clock = Date.now;
let ahead = 0;
Date.now = () => clock() + ahead;
const later = window.setTimeout.bind(window);
window.setTimeout = ((fn: () => void, ms = 0) => later(fn, Math.min(ms, 20))) as typeof window.setTimeout;

/** One upload that was tried: how, of which file or page, and how much of it was sent. */
interface Upload { how: string; id: string; bytes: number }
let uploads: Upload[] = [];
/** Whether Drive is reached for an upload or a download of a file: a refusal, a drop, or how it goes on. */
let meets: (what: 'up' | 'down', id: string, how: string) => Response | 'drop' | number | void = () => {};

const request = window.fetch.bind(window);
/** Of which file each upload in parts and each file on Drive is. */
const known = new Map<string, string>();
window.fetch = async (url, init) => {
  const to = new URL(String(url), location.href);
  if (to.hostname !== 'www.googleapis.com') return request(url, init);
  const method = init?.method ?? 'GET';
  const body = init?.body as Blob | string | undefined;
  const headers = new Headers(init?.headers);
  const pass = (part = body) => request('/mock' + to.pathname + to.search, { method, body: part, headers });
  const fileId = /\/files\/([^/]+)$/.exec(to.pathname)?.[1] ?? '';

  if (method === 'GET' && to.searchParams.get('alt') === 'media' && known.has(fileId)) {
    const met = meets('down', known.get(fileId)!, '');
    if (met === 'drop') throw new TypeError('Failed to fetch');
    return met instanceof Response ? met : pass();
  }
  if (!to.pathname.startsWith('/upload/')) return pass();
  const session = to.searchParams.get('upload_id');
  const how = session ? (body ? 'part' : 'question') : to.searchParams.get('uploadType')!;
  const said = session ? '' : await new Blob([body!]).slice(0, 2000).text();
  const id = session ? known.get('session ' + session)! : /"k":"media","id":"([^"]+)"/.exec(said)?.[1] ?? '';
  if (!id) {
    const page = /"k":"note","id":"([^"]+)"/.exec(said)?.[1];
    if (page) uploads.push({ how: 'page', id: page, bytes: 0 });
    return pass();
  }
  const size = body instanceof Blob ? body.size : 0;
  const met = meets('up', id, how);
  uploads.push({ how, id, bytes: typeof met === 'number' ? met : size });
  if (met === 'drop') throw new TypeError('Failed to fetch');
  if (met instanceof Response) return met;
  if (typeof met === 'number') {
    // Drive got the beginning of it, and nobody here heard so.
    await pass((body as Blob).slice(0, met));
    throw new TypeError('Failed to fetch');
  }
  const res = await pass();
  if (how === 'resumable') known.set('session ' + new URL(res.headers.get('Location')!).searchParams.get('upload_id'), id);
  else if (res.ok) known.set((await res.clone().json()).id, id);
  return res;
};

interface OnDrive { id: string; name: string; appProperties: Record<string, string> }
const drive = async (): Promise<OnDrive[]> => (await (await request('/mock/drive/v3/files')).json()).files;
/** The files of pages that are on Drive. */
const onDrive = async () => (await drive()).filter((f) => f.appProperties?.k === 'media').map((f) => f.appProperties.id).sort().join();
const refusal = (status: number, message: string) => Response.json({ error: { message } }, { status });

/** A device: its own pages, files and sync record, put in place while it is used. */
function device(pages: Note[] = []) {
  let state = '{}';
  let files: StoredMediaRecord[] = [];
  const adapter: SyncAdapter = {
    normalize: normalizeNote,
    normalizeStructure: normalizeWorkspaceStructure,
    getSnapshot: async () => ({ notes: d.pages, structure: d.structure }),
    apply: async (c) => {
      const changed = new Set([...c.upserts.map((n) => n.id), ...c.deletes]);
      d.pages = [...d.pages.filter((n) => !changed.has(n.id)), ...c.upserts];
      if (c.structure) d.structure = c.structure;
    },
    keepConflictCopy: async () => {},
  };
  const d = {
    adapter,
    pages,
    structure: { folders: [], categories: [] } as WorkspaceStructure,
    async use<T>(fn: () => Promise<T>): Promise<T> {
      const others = (await listAllRawMediaRecords()).map((r) => r.id).filter((id) => !d.has(id));
      await putRawMediaRecords(files, others);
      localStorage.setItem(STATE, state);
      try {
        return await fn();
      } finally {
        state = localStorage.getItem(STATE) ?? '{}';
        files = await listAllRawMediaRecords();
      }
    },
    has: (id: string) => files.some((r) => r.id === id),
    file: (id: string) => files.find((r) => r.id === id),
    page: (id: string) => d.pages.find((n) => n.id === id),
    record: () => JSON.parse(state) as ReturnType<typeof loadDriveState>,
    /** As the app that was closed then: all it knows of the sync is what was written down by that time. */
    reopen: (then: string) => {
      state = then;
    },
    write: (id: string, change: Partial<Note>) => {
      d.pages = d.pages.map((n) => (n.id === id ? { ...n, ...change, updatedAt: Date.now() } : n));
    },
    put: (...records: StoredMediaRecord[]) => d.use(() => putRawMediaRecords(records)),
    /** As the app does when a page is deleted for good, or a file nobody uses is cleaned up. */
    erase: (page: string, ...ids: string[]) => {
      d.pages = d.pages.filter((n) => n.id !== page);
      return d.use(() => deleteMediaRecordsByIds(ids));
    },
    connect: () => d.use(() => enableDriveSync()),
    sync: (now = false) => d.use(() => syncWithDrive(adapter, { forceFull: now })),
  };
  return d;
}

const page = (id: string, content: string, more: Partial<Note> = {}): Note => ({
  ...createNote({ title: id, content }), id, createdAt: 1000, updatedAt: 2000, ...more,
});
const file = (id: string, ownerNoteId?: string, content: BlobPart = id): StoredMediaRecord => {
  const blob = new Blob([content]);
  return { id, name: id + '.jpg', mime: 'image/jpeg', size: blob.size, createdAt: 1, ownerNoteId, blob };
};
const locked = (r: StoredMediaRecord, noteId: string, iv: string): StoredMediaRecord => ({
  ...r, blob: undefined, ownerNoteId: noteId, encrypted: { noteId, iv, ciphertext: new Uint8Array([1, 2, 3]).buffer },
});
/** A page with a PIN, as it is stored. `list` false: as versions up to 1.0.132 stored it. */
const withPin = async (id: string, content: string, list = true): Promise<Note> => {
  const lock: NoteLockPayload & { media?: string[] } = (await createLockedNoteSession({ content }, '123456')).payload;
  if (!list) delete lock.media;
  return page(id, '', { lock });
};
/** Two devices with the same pages and files, on a Drive with nothing else. */
async function two(pages: Note[], ...files: StoredMediaRecord[]) {
  for (const f of await drive()) await request('/mock/drive/v3/files/' + f.id, { method: 'DELETE' });
  const a = device(pages);
  await a.put(...files);
  const b = device();
  for (const d of [a, b]) {
    await d.connect();
    await d.sync();
  }
  uploads = [];
  return [a, b] as const;
}
/** Bytes that do not repeat, so that a piece out of place shows. */
function noise(size: number) {
  const bytes = new Uint8Array(size);
  for (let i = 0; i < size; i += 65536) crypto.getRandomValues(bytes.subarray(i, i + 65536));
  return bytes;
}
const sent = () => uploads.reduce((n, u) => n + u.bytes, 0);
const sum = async (blob?: Blob) =>
  blob && [...new Uint8Array(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer()))].join();

const cases: Record<string, () => Promise<void>> = {
  async 'a page deleted for good takes its files from Drive and from the other device'() {
    const [a, b] = await two([page('trip', 'media:media_photo media:media_map'), page('album', 'media:media_map')],
      file('media_photo', 'trip'), file('media_map', 'trip'));
    check(b.has('media_photo') && b.has('media_map'), 'the files never got to the other device');
    await a.erase('trip', 'media_photo');
    await a.sync();
    check((await onDrive()) === 'media_map', `Drive kept ${await onDrive()}`);
    await b.sync();
    check(!b.page('trip') && !b.has('media_photo'), 'the other device kept the photo');
    check(b.has('media_map'), 'the other device lost what another page uses');
    await b.sync(true);
    await a.sync(true);
    check((await onDrive()) === 'media_map', `Drive has again ${await onDrive()}`);
  },

  async 'a file cleaned up here, of a page that stays, goes too and does not come back'() {
    const [a, b] = await two([page('trip', 'media:media_photo')], file('media_photo', 'trip'));
    a.write('trip', { content: 'without it' });
    await a.sync();
    check(a.has('media_photo') && (await onDrive()) === 'media_photo', 'it went before it was cleaned up');
    await a.erase('', 'media_photo');
    await a.sync();
    check((await onDrive()) === '', 'Drive kept it');
    await a.sync(true);
    check(!a.has('media_photo'), 'it came back here');
    await b.sync();
    await b.sync(true);
    check(!b.has('media_photo') && (await onDrive()) === '', 'the other device kept it, or sent it again');
  },

  async 'what the history or the trash of a device still shows stays on it'() {
    const [a, b] = await two([page('trip', 'media:media_photo'), page('old', 'media:media_bin', { trashedAt: 5 })],
      file('media_photo', 'trip'), file('media_bin', 'old'));
    check(b.has('media_bin'), 'the file of a page in the trash did not go');
    a.write('trip', { content: 'without it' });
    await a.erase('', 'media_photo');
    await a.sync();
    // The two have one history in here: from now on, it is of the other device.
    await saveNoteVersionSnapshot(page('trip', 'media:media_photo'), 'manual');
    try {
      await b.sync();
      check(b.has('media_photo'), 'a version of the page lost its photo');
      check((await onDrive()) === 'media_bin', `Drive has ${await onDrive()}`);
      // Going back to that version puts the photo on Drive again.
      b.write('trip', { content: 'media:media_photo' });
      await b.sync();
      await a.sync();
      check(a.has('media_photo') && a.has('media_bin'), 'the photo did not come back with its page');
    } finally {
      await deleteVersionSnapshotsForNotes(['trip']);
    }
  },

  async 'a page with a PIN says what it uses, and only what it may use is kept'() {
    const own = locked(file('media_own', 'vault'), 'vault', 'one');
    const [a] = await two([
      await withPin('vault', 'media:media_own media:media_lent'), page('trip', 'media:media_photo media:media_lent'),
    ], own, file('media_photo', 'trip'), file('media_lent', 'trip'));
    check((await onDrive()) === 'media_lent,media_own,media_photo', `Drive only has ${await onDrive()}`);
    await a.erase('trip', 'media_photo');
    await a.sync();
    check((await onDrive()) === 'media_lent,media_own', `with a page with a PIN, Drive has ${await onDrive()}`);

    // Nobody can tell what one stored by an older version uses.
    const [c] = await two([await withPin('vault', 'media:media_own', false), page('trip', 'media:media_photo')],
      own, file('media_photo', 'trip'));
    await c.erase('trip', 'media_photo');
    await c.sync();
    check((await onDrive()) === 'media_own,media_photo', `in doubt, Drive only has ${await onDrive()}`);
  },

  async 'files left on Drive by versions that did not erase them go after a day'() {
    const [a, b] = await two([page('trip', 'media:media_photo')], file('media_photo', 'trip'), file('media_left', 'gone'));
    const send = async (id: string, owner: string) => {
      const c = device([page(owner, 'media:' + id)]);
      await c.put(file(id, owner));
      await c.connect();
      await c.sync();
      const its = (await drive()).find((f) => f.name === `note-${owner}.json`)!;
      await request('/mock/drive/v3/files/' + its.id, { method: 'DELETE' });
    };
    await send('media_left', 'gone');
    await send('media_again', 'later');
    await a.sync(true);
    check((await onDrive()) === 'media_again,media_left,media_photo', 'something went at first sight');
    check(!a.has('media_again'), 'a file nobody uses came here');
    ahead += 23 * HOUR;
    await a.sync(true);
    check((await onDrive()) === 'media_again,media_left,media_photo', 'something went before a day');
    b.pages.push(page('found', 'media:media_again'));
    await b.sync();
    ahead += 2 * HOUR;
    await a.sync(true);
    check((await onDrive()) === 'media_again,media_photo', `after a day Drive has ${await onDrive()}`);
    check(!a.has('media_left'), 'this device kept it');
    check(a.has('media_again'), 'the one a page uses now did not come');
  },

  async 'a page deleted here and edited there comes back with its photo'() {
    const [a, b] = await two([page('trip', 'media:media_photo')], file('media_photo', 'trip'));
    await a.erase('trip', 'media_photo');
    b.write('trip', { content: 'more media:media_photo' });
    await a.sync();
    check((await onDrive()) === '', 'Drive kept the photo');
    await b.sync();
    await a.sync();
    check(a.page('trip')?.content.startsWith('more') && a.has('media_photo'), 'the page came back without its photo');
  },

  async 'a file Drive refuses does not hold the pages back, and waits before it is sent again'() {
    const [a, b] = await two([page('trip', '')]);
    a.write('trip', { content: 'media:media_book media:media_photo' });
    await a.put(file('media_book', 'trip'), file('media_photo', 'trip'));
    b.pages.push(page('from b', 'hello'));
    await b.sync();
    meets = (what, id) => (what === 'up' && id === 'media_book' ? refusal(403, 'no way') : undefined);
    const tries = () => uploads.filter((u) => u.id === 'media_book').length;
    await a.sync();
    check(a.page('from b'), 'the page of the other device did not come');
    check((await onDrive()) === 'media_photo', 'the other file did not go');
    const stuck = a.record().stuck?.media_book;
    check(stuck?.name === 'media_book.jpg' && stuck.way === 'up' && stuck.why.includes('no way'), 'nothing tells what happened');
    await a.sync();
    a.write('trip', { content: 'media:media_book media:media_photo edited' });
    await a.sync();
    check(tries() === 1, `it was sent ${tries()} times in a row`);
    ahead += HOUR;
    await a.sync();
    check(tries() === 2, 'it was not tried again later');
    await a.sync(true);
    check(tries() === 3, 'it was not tried again when asked to');
    meets = () => {};
    await a.sync(true);
    check((await onDrive()) === 'media_book,media_photo' && !a.record().stuck?.media_book, 'it did not go in the end');
    await b.sync();
    check(b.has('media_book'), 'the other device did not get it');
  },

  async 'without room on Drive no other file is tried, and the pages still go'() {
    const [a] = await two([page('trip', '')]);
    a.write('trip', { content: 'media:media_1 media:media_2 media:media_3 media:media_4 media:media_5' });
    await a.put(...[1, 2, 3, 4, 5].map((n) => file('media_' + n, 'trip')));
    meets = (what) => (what === 'up' ? refusal(403, "The user's Drive storage quota has been exceeded.") : undefined);
    await a.sync();
    await a.sync();
    const tries = uploads.filter((u) => u.how !== 'page').length;
    check(tries && tries <= 3, `${tries} files were sent to a full Drive`);
    const stuck = Object.values(a.record().stuck ?? {});
    check(stuck.length === 5 && stuck.every((s) => s.why === 'Seu Google Drive está sem espaço.'), 'not all are told');
    meets = () => {};
    await a.sync(true);
    check((await onDrive()).split(',').length === 5 && !Object.keys(a.record().stuck ?? {}).length, 'they did not go later');
  },

  async 'a file that does not come lets its page in, and comes later'() {
    const [a, b] = await two([page('trip', '')]);
    a.write('trip', { content: 'media:media_photo' });
    await a.put(file('media_photo', 'trip'));
    await a.sync();
    for (const met of [refusal(403, 'no way'), 'drop'] as const) {
      const c = device();
      await c.connect();
      meets = (what) => (what === 'down' ? met : undefined);
      await c.sync();
      check(c.page('trip')?.content === 'media:media_photo' && !c.has('media_photo'), 'the page did not come without it');
      check(c.record().stuck?.media_photo?.way === 'down', 'nothing tells it is missing');
      meets = () => {};
      ahead += HOUR;
      await c.sync();
      check(c.has('media_photo') && !Object.keys(c.record().stuck ?? {}).length, 'it did not come later');
    }
    await b.sync();
    check(b.has('media_photo'), 'the device that had no trouble did not get it');
  },

  async 'a photo locked with the page goes even if its first try failed'() {
    const [a, b] = await two([page('trip', 'media:media_photo')], file('media_photo', 'trip'));
    const { lock } = await withPin('trip', 'media:media_photo');
    a.write('trip', { content: '', lock });
    await a.put(locked(file('media_photo'), 'trip', 'one'));
    meets = (what) => (what === 'up' ? 'drop' : undefined);
    await a.sync();
    meets = () => {};
    // The page is there, locked, and its photo still open.
    await b.sync();
    check(b.page('trip')?.lock, 'the page did not get there');
    ahead += HOUR;
    await a.sync();
    const rev = (await drive()).find((f) => f.appProperties?.id === 'media_photo')?.appProperties.rev;
    check(rev && rev !== 'plain', 'the open photo stayed on Drive');
    await b.sync();
    check(b.file('media_photo')?.encrypted?.iv === 'one', 'the other device kept the open photo');
    // One of a page with a PIN that was left open here never goes, and says so.
    a.write('trip', { lock: (await withPin('trip', 'media:media_photo media:media_open')).lock });
    await a.put(file('media_open', 'trip'));
    await a.sync();
    check((await onDrive()) === 'media_photo', 'an open file of a page with a PIN went to Drive');
    check(a.record().stuck?.media_open?.why.includes('sem proteção'), 'nothing tells why it did not go');
  },

  async 'a big file goes in parts, and goes on from where it was after a drop'() {
    const bytes = noise(7_000_000);
    const [a, b] = await two([page('novel', '')]);
    a.write('novel', { content: 'media:media_book' });
    await a.put(file('media_book', 'novel', bytes));
    let cuts = 0;
    // The first part stops in the middle, and nor does the question of how much got there get through.
    meets = (what, _id, how) => {
      if (what !== 'up' || (how !== 'part' && how !== 'question') || cuts > 1) return;
      cuts += 1;
      return cuts === 1 ? 3_000_000 : 'drop';
    };
    await a.sync();
    check((await onDrive()) === 'media_book', `Drive has ${(await onDrive()) || 'nothing'}: ${JSON.stringify(a.record().stuck)}`);
    check(uploads.every((u) => u.how !== 'multipart'), 'it went in one piece');
    check(cuts === 2 && sent() < 7_600_000, `${sent()} bytes were sent for 7 million`);
    await b.sync();
    check((await sum(b.file('media_book')?.blob)) === (await sum(new Blob([bytes]))), 'it got there different');

    // Without internet for long, it waits; and then goes on, instead of starting over.
    uploads = [];
    a.write('novel', { content: 'media:media_book media:media_film' });
    await a.put(file('media_film', 'novel', noise(9_000_000)));
    meets = (what) => {
      if (what !== 'up' || sent() < 4_000_000) return;
      return sent() < 5_000_000 ? 2_000_000 : 'drop';
    };
    await a.sync();
    check(a.record().stuck?.media_film?.why.includes('caiu'), 'nothing tells it is waiting');
    uploads = [];
    meets = () => {};
    await a.sync(true);
    check((await onDrive()) === 'media_book,media_film', `Drive has ${await onDrive()}`);
    check(sent() < 3_500_000, `it started over: ${sent()} bytes`);

    // Google forgets an upload after some days: then it does start over.
    uploads = [];
    a.write('novel', { content: 'media:media_book media:media_film media:media_song' });
    await a.put(file('media_song', 'novel', noise(6_000_000)));
    let forgot = 0;
    meets = (what, _id, how) => (what === 'up' && how === 'part' && forgot++ === 0 ? refusal(404, 'gone') : undefined);
    await a.sync();
    await a.sync(true);
    check((await onDrive()) === 'media_book,media_film,media_song', `Drive has ${await onDrive()}`);

    // Where the address of the parts cannot be read, it goes as it always went.
    uploads = [];
    a.write('novel', { content: 'media:media_book media:media_film media:media_song media:media_last' });
    await a.put(file('media_last', 'novel', noise(5_500_000)));
    meets = (what, _id, how) => (what === 'up' ? Response.json(how === 'multipart' ? { id: 'whole' } : {}) : undefined);
    await a.sync();
    const ways = uploads.filter((u) => u.id === 'media_last').map((u) => u.how).join();
    check(ways === 'resumable,multipart', `it went by ${ways}`);
  },

  async 'a big file goes in one piece where the browser does not let how much got there be read'() {
    const bytes = noise(5_500_000);
    const [a, b] = await two([page('novel', '')]);
    a.write('novel', { content: 'media:media_last' });
    await a.put(file('media_last', 'novel', bytes));
    let hidRange = false;
    meets = (what, _id, how) => {
      if (what !== 'up' || how !== 'part' || hidRange) return;
      hidRange = true;
      return new Response(null, { status: 308 });
    };
    await a.sync();
    const ways = uploads.map((u) => u.how).join();
    check(ways === 'page,resumable,part,resumable,part', `it went by ${ways}`);
    check((await onDrive()) === 'media_last', `Drive has ${(await onDrive()) || 'nothing'}`);
    await b.sync();
    check((await sum(b.file('media_last')?.blob)) === (await sum(new Blob([bytes]))), 'it got there different');
  },

  async 'mediaOnly sync without synced notes does not prune Drive media, and discovers missing media'() {
    const [a] = await two([page('trip', 'media:media_keep')], file('media_keep', 'trip'));
    await a.sync(true);
    // Simulate a fresh hybrid device whose Supabase texts have not arrived yet (0 notes locally).
    const b = device([]);
    await b.connect();
    await b.use(() => syncWithDrive(b.adapter, { forceFull: true, mediaOnly: true, notesSynced: false }));
    ahead += 25 * HOUR;
    await b.use(() => syncWithDrive(b.adapter, { forceFull: true, mediaOnly: true, notesSynced: false }));
    check((await onDrive()) === 'media_keep', `mediaOnly pruned Drive media: ${await onDrive()}`);
    check(!b.record().unused || Object.keys(b.record().unused!).length === 0, 'mediaOnly poisoned state.unused');

    // Now simulate a note arriving via Supabase citing media that was uploaded after b's last listing.
    const c = device([page('clip', 'media:media_new')]);
    await c.put(file('media_new', 'clip', 'video-bytes'));
    await c.connect();
    await c.sync();
    b.pages = [page('clip', 'media:media_new')];
    // Age lastFullSyncAt past 60s so incremental mediaOnly auto-upgrades to full listing.
    b.reopen(JSON.stringify({ ...b.record(), lastFullSyncAt: Date.now() - 120_000 }));
    await b.use(() => syncWithDrive(b.adapter, { forceFull: false, mediaOnly: true, notesSynced: true }));
    check(b.has('media_new'), 'incremental mediaOnly did not discover and download missing media');
  },

  async 'fetchDriveMediaNow downloads a single remote media file directly'() {
    const [a] = await two([page('clip', 'media:media_single')], file('media_single', 'clip', 'hello-video'));
    await a.sync();
    const b = device();
    await b.connect();
    const remoteFile = (await drive()).find((f) => f.appProperties?.id === 'media_single')!;
    const { fetchDriveMediaNow } = await import('../../src/lib/driveSync');
    const status = await b.use(async () => {
      const s = loadDriveState();
      localStorage.setItem(STATE, JSON.stringify({
        ...s,
        remoteMedia: { media_single: remoteFile.id },
        mediaVersions: { media_single: { owner: 'clip', rev: 'plain' } },
      }));
      return fetchDriveMediaNow('media_single');
    });
    check(status === 'downloaded', `expected downloaded, got ${status}`);
    check(b.has('media_single') && (await b.file('media_single')?.blob?.text()) === 'hello-video', 'file missing after fetchDriveMediaNow');
    check(b.record().media.media_single === remoteFile.id, 'state.media not updated after fetchDriveMediaNow');
  },

  async 'a big file starts over when Google forgot it, though the browser takes that for a drop'() {
    const [a, b] = await two([page('novel', '')]);
    const bytes = noise(6_000_000);
    a.write('novel', { content: 'media:media_film' });
    await a.put(file('media_film', 'novel', bytes));
    meets = (what) => (what === 'up' && sent() ? 'drop' : undefined);
    await a.sync();
    check(!(await onDrive()) && a.record().stuck?.media_film?.why.includes('caiu'), 'it did not stop in the middle');
    // Days later: what it asks of that upload has no answer that can be read, and all else works.
    meets = (what, _id, how) => (what === 'up' && how === 'question' ? 'drop' : undefined);
    await a.sync(true);
    check((await onDrive()) === 'media_film', `Drive has ${(await onDrive()) || 'nothing'}: ${JSON.stringify(a.record().stuck)}`);
    await b.sync();
    check((await sum(b.file('media_film')?.blob)) === (await sum(new Blob([bytes]))), 'it got there different');
  },

  async 'an edit does not wait for the whole of a big file'() {
    const bytes = noise(13_000_000);
    const [a, b] = await two([page('novel', '')]);
    a.write('novel', { content: 'media:media_film' });
    await a.put(file('media_film', 'novel', bytes));
    let edit: Promise<unknown> | undefined;
    meets = (what, _id, how) => {
      if (what !== 'up' || how !== 'part' || edit) return;
      a.write('novel', { title: 'edited meanwhile' });
      edit = syncWithDrive(a.adapter);
    };
    await a.use(async () => {
      await syncWithDrive(a.adapter);
      await edit;
    });
    const order = uploads.map((u) => u.how).join();
    check(order === 'page,resumable,part,page,question,part,part,part', `it went as ${order}`);
    await b.sync();
    check(b.page('novel')?.title === 'edited meanwhile', 'the edit did not get there');
    check((await sum(b.file('media_film')?.blob)) === (await sum(new Blob([bytes]))), 'the file got there different');
  },

  async 'a page sent before the app was closed in the middle of a file is not in conflict later'() {
    const [a] = await two([page('novel', '')]);
    a.write('novel', { content: 'media:media_film' });
    await a.put(file('media_film', 'novel', noise(9_000_000)));
    let then = '';
    meets = (what, _id, how) => {
      if (what === 'up' && how === 'part') then ||= localStorage.getItem(STATE)!;
    };
    await a.sync();
    a.reopen(then);
    a.write('novel', { title: 'edited later' });
    const { conflicts, uploaded } = await a.sync();
    check(uploaded === 1 && !conflicts, `${uploaded} sent, ${conflicts} in conflict`);
  },
};

async function run() {
  localStorage.setItem('pore.drive.token.v1', JSON.stringify({ token: 'fixture', exp: clock() + 90 * 24 * HOUR }));
  const failed: string[] = [];
  for (const [name, test] of Object.entries(cases)) {
    meets = () => {};
    uploads = [];
    await test().catch((error: Error) => failed.push(`${name}: ${error.message}`));
  }
  return failed.join('\n');
}

run()
  .then((failed) => failed || 'ok', (error) => String(error) + '\n' + error.stack)
  .then((body) => request('/result', { method: 'POST', body }));
