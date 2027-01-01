import { strToU8 } from 'fflate';
import type { Note, UserPrefs, WorkspaceStructure } from '../types/note';
import { sha256 } from './archiveIntegrity';
import { copiesToDrop, copyName, PC_RULE, PHONE_RULE, type CopyFile, type CopyKind } from './autoCopies';
import { inspectBackupFile, type RestorableBackup } from './backupArchive';
import { streamBackup } from './backupStream';
import type { CopyShelf } from './copyShelf';
import { getRawMediaRecord, listMediaIds } from './mediaStore';
import { loadReaderPrefs } from './readerPrefs';
import { redactLockedNotesForExport } from './storage';
import { readStudySyncData } from './studySystem';

export interface CopyMade {
  copies: CopyFile[];
  /** Tells what is in the copy from what was in another, whenever each was made. */
  digest: string;
  leftOut: number;
}

/** Makes a copy of everything here. Null when it would be the same as the one with `unless`. */
export async function makeCopy({ shelf, copies, kind, notes, structure, prefs, unless }: {
  shelf: CopyShelf;
  /** What is on the shelf now. */
  copies: CopyFile[];
  kind: CopyKind;
  notes: Note[];
  structure: WorkspaceStructure;
  prefs: UserPrefs;
  unless?: string;
}): Promise<CopyMade | null> {
  const workspace = {
    app: 'pore.',
    version: 2,
    // A page with a PIN goes as it is kept: locked.
    notes: redactLockedNotesForExport(notes),
    structure,
    prefs,
    readerPrefs: loadReaderPrefs(),
    study: readStudySyncData(),
  };
  const ids = [...(await listMediaIds())].sort();
  const digest = await sha256(strToU8(JSON.stringify([workspace, ids])));
  if (digest === unless) return null;

  const writer = await shelf.begin();
  try {
    const now = new Date();
    const { size, leftOut } = await streamBackup({
      workspace: { ...workspace, exportedAt: now.getTime() },
      ids,
      read: getRawMediaRecord,
      write: writer.write,
    });
    const name = copyName(kind, now);
    await writer.finish(name, size);
    const all = [...copies.filter((copy) => copy.name !== name), { name, size }];
    // Only after the new one is whole.
    const old = new Set(copiesToDrop(all, shelf.device === 'pc' ? PC_RULE : PHONE_RULE));
    if (old.size) await shelf.remove([...old]).catch(() => {});
    return { copies: all.filter((copy) => !old.has(copy.name)), digest, leftOut };
  } catch (error) {
    await writer.cancel().catch(() => {});
    throw error;
  }
}

export async function openCopy(shelf: CopyShelf, copy: CopyFile): Promise<RestorableBackup> {
  const read = await inspectBackupFile(await shelf.read(copy));
  if (read.kind !== 'ready') throw new Error('Esta cópia está danificada. Tente a anterior.');
  return read.parsed;
}
