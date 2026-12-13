import { createElement } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { useNotes } from '../../src/hooks/useNotes';
import { createNote, saveNotes, normalizeNote, normalizeWorkspaceStructure } from '../../src/lib/storage';
import { enableDriveSync, loadDriveState, syncWithDrive, type SyncAdapter } from '../../src/lib/driveSync';
import { initPersistence, whenWritesSettled } from '../../src/lib/persistence';
import { getMediaRecord, putRawMediaRecords } from '../../src/lib/mediaStore';
import { saveNoteVersionSnapshot, listNoteVersionSnapshots } from '../../src/lib/versionHistory';

const isPeer = location.pathname === '/peer';
const peerOrigin = document.body.dataset.peer!;
const tick = () => new Promise(resolve => setTimeout(resolve, 200));
function check(ok: unknown, message: string) {
  if (!ok) throw new Error(message);
}

let failure = '';
const request = window.fetch.bind(window);
window.fetch = async (url, init) => {
  const endpoint = new URL(String(url), location.href);
  if (endpoint.origin === location.origin) return request(url, init);
  if (endpoint.hostname !== 'www.googleapis.com') throw Error('Unexpected endpoint');
  if (failure === 'offline') throw Error('Offline');
  if (failure === 'partial' && endpoint.pathname === '/drive/v3/files') {
    return Response.json({ incompleteSearch: true, files: [{ name: 'pore-sync.json', id: 'fixture-1' }] });
  }
  return request('/mock' + endpoint.pathname + endpoint.search, {
    method: init?.method, body: init?.body, headers: { 'Content-Type': 'application/octet-stream' },
  });
};

async function device() {
  await initPersistence();
  const note = { ...createNote({ title: 'Travel', content: 'start media:media_photo' }), id: 'shared' };
  await saveNotes(isPeer ? [] : [note]);
  if (!isPeer) await putRawMediaRecords([{
    id: 'media_photo', name: 'photo.txt', ownerNoteId: note.id, mime: 'text/plain',
    size: 5, createdAt: 1, blob: new Blob(['photo']),
  }]);
  const root = createRoot(document.createElement('div'));
  let app!: ReturnType<typeof useNotes>;
  function Probe() { app = useNotes(); return null; }
  flushSync(() => root.render(createElement(Probe)));
  localStorage.setItem('pore.drive.token.v1', JSON.stringify({ token: 'fixture', exp: Date.now() + 3600000 }));
  const adapter: SyncAdapter = {
    normalize: normalizeNote, normalizeStructure: normalizeWorkspaceStructure,
    getSnapshot: () => app.getBackupSnapshot(),
    apply: changes => app.applyRemoteChanges(changes),
    keepConflictCopy: async note => {
      if (failure === 'history' || !(await saveNoteVersionSnapshot(note, 'pre-restore', true))) throw Error('History unavailable');
    },
  };
  return async (action: string) => {
    if (action === 'connect') await enableDriveSync('fixture passphrase');
    if (action === 'edit') {
      flushSync(() => app.updateNote(note.id, { content: (isPeer ? 'peer' : 'local') + ' media:media_photo' }));
    }
    if (action === 'protect') await app.setPinForNote(note.id, '123456', { mode: 'pin6', hideTitle: true });
    if (action === 'rotate') check(await app.changePinForNote(note.id, '123456', '654321'), 'Rotation failed');
    if (action === 'unlock' || action === 'unlock-new') {
      check(app.notes[0].lock && !app.notes[0].content, 'Expected protected note');
      check(await app.unlockNote(note.id, action === 'unlock' ? '123456' : '654321'), 'Failed to unlock');
    }
    if (action === 'sync') await syncWithDrive(adapter);
    if (['offline', 'partial', 'history'].includes(action)) {
      const cursor = loadDriveState().changePageToken;
      failure = action;
      let failed = false;
      try { await syncWithDrive(adapter, { forceFull: action === 'partial' }); }
      catch { failed = true; }
      finally { failure = ''; }
      check(failed && loadDriveState().changePageToken === cursor, 'Failure advanced cursor: ' + action);
    }
    await tick();
    await whenWritesSettled();
    return {
      content: app.notes[0]?.content,
      media: await (await getMediaRecord('media_photo'))?.blob?.text(),
      history: (await listNoteVersionSnapshots('shared')).map(s => s.content),
    };
  };
}

async function run() {
  const local = await device();
  if (isPeer) {
    window.addEventListener('message', async event => {
      if (event.source !== parent || !event.ports[0]) return;
      try { event.ports[0].postMessage(await local(event.data)); }
      catch (error) { event.ports[0].postMessage({ error: String(error) }); }
    });
    return;
  }
  const frame = document.createElement('iframe');
  frame.src = peerOrigin + '/peer';
  await local('connect');
  await local('sync');
  // Wait for peer initialization, including its independent IndexedDB open.
  const ready = new Promise<void>(resolve => {
    window.addEventListener('message', e => {
      if (e.origin === peerOrigin && e.data === 'ready') resolve();
    });
  });
  document.body.appendChild(frame);
  await ready;
  const peer = (action: string) => new Promise<Awaited<ReturnType<typeof local>>>((resolve, reject) => {
    const port = new MessageChannel();
    port.port1.onmessage = e => {
      port.port1.close();
      if (e.data.error) reject(Error(action + ': ' + e.data.error));
      else resolve(e.data);
    };
    frame.contentWindow!.postMessage(action, peerOrigin, [port.port2]);
  });
  await peer('connect');
  const first = await peer('sync');
  check(first.content === 'start media:media_photo' && first.media === 'photo', 'Initial sync');
  await local('edit');
  await local('offline');
  await peer('edit');
  await peer('sync');
  check((await local('history')).content?.startsWith('local'), 'Lost unsaved conflict');
  const merged = await local('sync');
  check(merged.content?.startsWith('peer') && merged.history.some(s => s.startsWith('local')), 'Conflict lost');
  check((await local('partial')).content?.startsWith('peer'), 'Partial listing removed note');
  await local('protect');
  await local('sync');
  await peer('sync');
  check((await peer('unlock')).media === 'photo', 'First protected attachment');
  await local('rotate');
  await local('sync');
  await peer('sync');
  check((await peer('unlock-new')).media === 'photo', 'Rotated attachment');
}

run().then(() => {
  if (isPeer) parent.postMessage('ready', '*');
  else void request('/result', { method: 'POST', body: 'ok' });
}, error => request('/result', { method: 'POST', body: String(error) + '\n' + error.stack }));
