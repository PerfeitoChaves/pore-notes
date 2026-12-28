import { Capacitor } from '@capacitor/core';
import { createMirrorWriter, type MirrorManifest } from './mirrorWriter';
import type { Note, UserPrefs, WorkspaceStructure } from '../types/note';
import { exportPageToMarkdown, getNotePageType, isMediaLibraryNote } from './pageTypes';
import { redactLockedNotesForExport } from './storage';

const DESKTOP_DB_NAME = 'pore.desktop.v1';
const HANDLE_STORE = 'handles';
const MIRROR_KEY = 'mirrorDir';

interface WritableStreamLike {
  write: (data: string | Blob | ArrayBuffer) => Promise<void>;
  close: () => Promise<void>;
}

interface FileHandleLike {
  kind: 'file';
  name: string;
  getFile: () => Promise<File>;
  createWritable: () => Promise<WritableStreamLike>;
}

interface DirectoryHandleLike {
  kind: 'directory';
  isSameEntry: (other: DirectoryHandleLike) => Promise<boolean>;
  name: string;
  queryPermission?: (desc: { mode: 'read' | 'readwrite' }) => Promise<'granted' | 'denied' | 'prompt'>;
  requestPermission?: (desc: { mode: 'read' | 'readwrite' }) => Promise<'granted' | 'denied' | 'prompt'>;
  getFileHandle: (name: string, opts?: { create?: boolean }) => Promise<FileHandleLike>;
  getDirectoryHandle: (name: string, opts?: { create?: boolean }) => Promise<DirectoryHandleLike>;
  removeEntry?: (name: string, opts?: { recursive?: boolean }) => Promise<void>;
  values?: () => AsyncIterable<FileHandleLike | DirectoryHandleLike>;
}

type WindowWithDirPicker = Window & {
  showDirectoryPicker?: (options?: {
    id?: string;
    mode?: 'read' | 'readwrite';
    startIn?: string;
  }) => Promise<DirectoryHandleLike>;
};

export interface MirrorDirectoryInfo {
  handle: DirectoryHandleLike | null;
  name: string | null;
  permission: 'granted' | 'prompt' | 'denied';
}

export function isFileSystemAccessSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof (window as WindowWithDirPicker).showDirectoryPicker === 'function'
  );
}

export function isAndroidAppRuntime(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
}

export function isDesktopAppRuntime(): boolean {
  if (typeof window === 'undefined') return false;
  if (isAndroidAppRuntime()) return false;
  if (window.location.search.includes('desktop=1')) return true;
  if (typeof window.matchMedia === 'function') {
    if (
      window.matchMedia('(display-mode: standalone)').matches ||
      window.matchMedia('(display-mode: window-controls-overlay)').matches
    ) {
      return true;
    }
  }
  return false;
}

export function isManagedDesktopServerSession(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.location.search.includes('desktop=1') &&
    (window.location.hostname === '127.0.0.1' || window.location.hostname === 'localhost')
  );
}

function openDesktopDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB indisponível.'));
      return;
    }
    const req = indexedDB.open(DESKTOP_DB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(HANDLE_STORE)) {
        req.result.createObjectStore(HANDLE_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Erro ao abrir configurações desktop.'));
  });
}

async function readSavedHandle(): Promise<DirectoryHandleLike | null> {
  let db: IDBDatabase | null = null;
  try {
    db = await openDesktopDb();
    return await new Promise((resolve) => {
      const tx = db!.transaction(HANDLE_STORE, 'readonly');
      const req = tx.objectStore(HANDLE_STORE).get(MIRROR_KEY);
      req.onsuccess = () => resolve((req.result as DirectoryHandleLike | undefined) ?? null);
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  } finally {
    try {
      db?.close();
    } catch {
      // Ignore close errors
    }
  }
}

async function writeSavedHandle(handle: DirectoryHandleLike | null): Promise<void> {
  const db = await openDesktopDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(HANDLE_STORE, 'readwrite');
      const store = tx.objectStore(HANDLE_STORE);
      if (handle) store.put(handle, MIRROR_KEY);
      else store.delete(MIRROR_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    try {
      db.close();
    } catch {
      // Ignore close errors
    }
  }
}

export async function getSavedMirrorDirectory(): Promise<MirrorDirectoryInfo> {
  const handle = await readSavedHandle();
  if (!handle) {
    return { handle: null, name: null, permission: 'prompt' };
  }
  let permission: 'granted' | 'prompt' | 'denied' = 'granted';
  if (typeof handle.queryPermission === 'function') {
    try {
      permission = await handle.queryPermission({ mode: 'readwrite' });
    } catch {
      permission = 'prompt';
    }
  }
  return { handle, name: handle.name, permission };
}

export async function pickMirrorDirectory(): Promise<{ name: string } | null> {
  if (!isFileSystemAccessSupported()) return null;
  const picker = (window as WindowWithDirPicker).showDirectoryPicker;
  if (!picker) return null;
  const handle = await picker({
    id: 'pore-notes-mirror',
    mode: 'readwrite',
    startIn: 'documents',
  });
  await writeSavedHandle(handle);
  return { name: handle.name };
}

export async function requestMirrorPermission(): Promise<boolean> {
  const handle = await readSavedHandle();
  if (!handle) return false;
  if (typeof handle.requestPermission !== 'function') return true;
  try {
    const res = await handle.requestPermission({ mode: 'readwrite' });
    return res === 'granted';
  } catch {
    return false;
  }
}

export async function disconnectMirrorDirectory(): Promise<void> {
  try {
    await writeSavedHandle(null);
  } catch {
    // Ignore cleanup errors
  }
}

function sanitizeFileBaseName(raw: string): string {
  const clean = raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return (clean || 'sem-titulo').slice(0, 64);
}

async function mirrorOwnership(handle: DirectoryHandleLike, manifest?: MirrorManifest): Promise<MirrorManifest> {
  const db = await openDesktopDb();
  try {
    const saved = await new Promise<{ handle: DirectoryHandleLike; files: MirrorManifest } | undefined>((resolve, reject) => {
      const tx = db.transaction(HANDLE_STORE, manifest ? 'readwrite' : 'readonly');
      const store = tx.objectStore(HANDLE_STORE);
      const key = 'mirrorOwnership.v1';
      const read = store.get(key);
      if (manifest) store.put({ handle, files: manifest }, key);
      tx.oncomplete = () => resolve(read.result);
      tx.onabort = () => reject(tx.error);
    });
    if (!manifest && saved && await handle.isSameEntry(saved.handle)) return saved.files;
    return {};
  } finally {
    db.close();
  }
}

let mirrorQueue = Promise.resolve();
export function syncWorkspaceToDirectory(params: Parameters<typeof runMirror>[0]) {
  const task = mirrorQueue.then(() => runMirror(params));
  mirrorQueue = task.then(() => {}, () => {});
  return task;
}

/**
 * Mirrors workspace JSON + plaintext active notes (redacting locked ones) to the chosen PC folder.
 */
async function runMirror(params: {
  notes: Note[];
  structure: WorkspaceStructure;
  prefs: UserPrefs;
}): Promise<{ ok: boolean; writtenCount: number; syncedAt: number; error?: string; preserved?: boolean }> {
  try {
    const info = await getSavedMirrorDirectory();
    if (!info.handle) {
      return { ok: false, writtenCount: 0, syncedAt: 0, error: 'Nenhuma pasta conectada.' };
    }
    if (info.permission !== 'granted') {
      return {
        ok: false,
        writtenCount: 0,
        syncedAt: 0,
        error: 'Permissão pendente para gravar na pasta.',
      };
    }

    const safeNotes = redactLockedNotesForExport(params.notes);
    const syncedAt = Date.now();
    const workspaceJson = JSON.stringify(
      {
        app: 'pore.',
        version: 1,
        syncedAt,
        notes: safeNotes,
        structure: params.structure,
        prefs: params.prefs,
      },
      null,
      2,
    );
    const writer = createMirrorWriter(await mirrorOwnership(info.handle));
    await writer.write(info.handle, 'pore-workspace.json', workspaceJson);
    const notesDir = await info.handle.getDirectoryHandle('notas', { create: true });
    let writtenCount = 0;

    for (const note of safeNotes) {
      if (note.trashedAt || isMediaLibraryNote(note)) continue;
      const baseTitle = note.lock?.hideTitle
        ? `pagina-privada-${note.id.slice(0, 6)}`
        : sanitizeFileBaseName(note.title);
      const candidate = baseTitle;

      if (note.lock) {
        const filename = `${candidate}.porelock.json`;
        await writer.write(
          notesDir,
          filename,
          JSON.stringify(
            {
              id: note.id,
              title: note.lock.hideTitle ? '' : note.title,
              pageType: getNotePageType(note),
              updatedAt: note.updatedAt,
              lock: note.lock,
            },
            null,
            2,
          ),
        );
        writtenCount += 1;
      } else {
        const filename = `${candidate}.md`;
        const body =
          getNotePageType(note) !== 'note' ? exportPageToMarkdown(note) : note.content;
        const heading = note.title.trim() ? `# ${note.title.trim()}\n\n` : '';
        await writer.write(notesDir, filename, `${heading}${body}`);
        writtenCount += 1;
      }
    }

    const { manifest, preserved } = await writer.finish(notesDir);
    await mirrorOwnership(info.handle, manifest);
    return { ok: true, writtenCount, syncedAt, preserved };
  } catch (err) {
    return {
      ok: false,
      writtenCount: 0,
      syncedAt: 0,
      error: err instanceof Error ? err.message : 'Falha ao sincronizar pasta local.',
    };
  }
}
