import { testIncrementalStore } from './incremental';
import { createElement } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { useNotes } from '../../src/hooks/useNotes';
import { createNote, saveNotes, getDefaultPrefs, normalizeNote } from '../../src/lib/storage';
import { noteHash } from '../../src/lib/driveSync';
import { createBackupBlob, inspectBackupFile, decryptEncryptedBackup } from '../../src/lib/backupArchive';
import { commitWorkspaceChange, initPersistence, readRecord, whenWritesSettled } from '../../src/lib/persistence';
import { putRawMediaRecords, listAllRawMediaRecords, getMediaRecord } from '../../src/lib/mediaStore';
import { inspectWorkspaceMedia, purgeOrphanMedia } from '../../src/lib/mediaDiagnostics';
import { saveNoteVersionSnapshot } from '../../src/lib/versionHistory';
import { decryptNotePayload } from '../../src/lib/noteLock';

function check(value: unknown, message: string) {
  if (!value) throw Error(message);
}

async function run() {
  await testIncrementalStore();
  await initPersistence();
  const note = createNote({ title: 'Private', content: 'example media:media_sample' });
  const media = { id: 'media_sample', name: 'example.txt', ownerNoteId: note.id,
    mime: 'text/plain', size: 4, createdAt: 1, blob: new Blob(['text']) };
  check(await saveNotes([note]), 'Initial save');
  await putRawMediaRecords([media]);
  const iconOnly = { ...note, content: '', icon: 'media:' + media.id };
  const spare = { ...media, id: 'media_spare-1' };
  await putRawMediaRecords([spare]);
  const report = await inspectWorkspaceMedia([iconOnly], new Set());
  check(report.orphanCount === 1 && report.items.find(item => item.id === spare.id)?.isOrphan, 'Icon reference');
  const purge = (id: string, current = true) => purgeOrphanMedia([id], [iconOnly], new Set(), () => current);
  await purge(media.id).then(() => { throw Error('Deleted icon'); }, () => {});
  await purge(spare.id, false).then(() => { throw Error('Stale selection'); }, () => {});
  check((await listAllRawMediaRecords()).length === 2, 'Unsafe deletion');
  check(await purge(spare.id) === 1 && (await listAllRawMediaRecords()).length === 1, 'Selective cleanup');
  check(await saveNoteVersionSnapshot(note, 'manual'), 'Create history');
  const historical = await inspectWorkspaceMedia([{ ...note, content: '' }], new Set());
  check(historical.items[0].referencedInSnapshots && !historical.orphanCount, 'History reference');
  let checks = 0;
  await commitWorkspaceChange({ notes: [], versions: [], media: [{ ...media, blob: new Blob(['oops']) }] },
    () => ++checks < 2).then(() => { throw Error('Expected rollback'); }, () => {});
  check(checks === 2 && await (await getMediaRecord(media.id))!.blob!.text() === 'text', 'Media rollback');
  check((readRecord('notes') as unknown[]).length === 1, 'Notes rollback');
  const beforeChange = readRecord('notes') as typeof note[];
  const replacement = [createNote({ title: 'Restored' })];
  let staleWrite: Promise<boolean> | undefined;
  await commitWorkspaceChange({ notes: replacement, versions: [], media: [] }, () => {
    staleWrite ??= saveNotes(beforeChange);
    return true;
  });
  check(staleWrite && await staleWrite === false, 'Stale write reported as saved');
  check((readRecord('notes') as typeof note[])[0]?.title === 'Restored', 'Stale write undid the change');
  check(await saveNotes(beforeChange), 'Put notes back');

  let app!: ReturnType<typeof useNotes>;
  function Probe() { app = useNotes({ readOnly: false }); return null; }
  const root = createRoot(document.createElement('div'));
  flushSync(() => root.render(createElement(Probe)));
  const settle = () => new Promise(resolve => setTimeout(resolve, 250));
  await settle();
  await app.setPinForNote(note.id, '123456', { mode: 'pin6', hideTitle: true });
  await settle();
  const snap = await app.getBackupSnapshot();
  const locked = snap.notes.find(n => n.id === note.id)!;
  check(locked.lock && !locked.content && !locked.title, 'Plaintext in protected note');
  check((await listAllRawMediaRecords())[0].encrypted, 'Unprotected attachment');
  flushSync(() => app.updateNote(note.id, { content: note.content + ' edited' }));
  window.dispatchEvent(new Event('beforeunload', { cancelable: true }));
  await whenWritesSettled();
  const stored = (readRecord('notes') as typeof note[]).find(n => n.id === note.id)!;
  check((await decryptNotePayload(stored.lock!, '123456'))?.content === note.content + ' edited', 'Last edit flush');
  await app.duplicateNote(note.id);
  await settle();
  const copy = (await app.getBackupSnapshot()).notes.find(n => n.id !== note.id)!;
  check(copy.lock && !copy.content && !copy.title, 'Unprotected duplicate');
  const decoded = await decryptNotePayload(copy.lock!, '123456');
  check(decoded?.content.startsWith('example media:') && !decoded.content.includes('media_sample'), 'Independent media');
  check(await app.changePinForNote(note.id, '123456', '654321'), 'PIN rotation');
  await settle();
  const updated = await app.getBackupSnapshot();
  const rotated = updated.notes.find(n => n.id === note.id)!;
  check(noteHash(rotated, normalizeNote) !== noteHash(locked, normalizeNote), 'Drive revision unchanged');
  check((await decryptNotePayload(rotated.lock!, '654321'))?.content === note.content + ' edited', 'New PIN');
  check(await (await getMediaRecord(media.id))!.blob!.text() === 'text', 'Rotated attachment');
  const backup = await createBackupBlob({ ...updated, prefs: getDefaultPrefs(), includeMedia: true, password: 'backup-test' });
  const file = await inspectBackupFile(await backup.blob.arrayBuffer());
  if (file.kind !== 'encrypted') throw Error('Encrypted backup expected');
  const restored = await decryptEncryptedBackup(file.buffer, 'backup-test');
  check(restored?.mediaRecords.length === 2 && restored.notes.length === 2, 'Archive roundtrip');
  await app.restoreWorkspaceBackup(restored!);
  await settle();
  check(app.notes.every(n => n.lock && !n.content), 'Restored protected notes');
  const hidden = await inspectWorkspaceMedia(app.notes, new Set());
  check(hidden.hasLockedNotes && !hidden.orphanCount && hidden.items.every(item => item.name === 'Anexo protegido'), 'Protected filenames');
  let preserved = false;
  try {
    await app.applyRemoteChanges({
      upserts: [], deletes: [note.id], media: [],
      expected: new Map([[note.id, 'stale revision']]), expectedStructure: '',
    });
  } catch { preserved = true; }
  check(preserved && app.notes.some(n => n.id === note.id), 'Stale Drive deletion must be rejected');
  root.unmount();
}

run().then(() => 'ok', err => String(err) + '\n' + err.stack)
  .then(body => fetch('/result', { method: 'POST', body }));
