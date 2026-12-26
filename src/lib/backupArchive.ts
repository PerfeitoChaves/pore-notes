import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import {
  ARCHIVE_PBKDF2_ITERATIONS,
  ENCRYPTED_MAGIC,
  decryptArchiveEnvelope,
  encryptArchiveEnvelope,
  isEncryptedArchiveBytes,
  isZipMagic,
  toArrayBuffer,
} from './archiveCrypto';
import { sha256, verifyArchive } from './archiveIntegrity';
import type { Note, UserPrefs, WorkspaceStructure } from '../types/note';
import { isSvgMedia, listAllRawMediaRecords, sanitizeSvgBlob, type StoredMediaRecord } from './mediaStore';
import { isWebCryptoAvailable } from './noteLock';
import { loadReaderPrefs, normalizeReaderPrefs, type ReaderPrefs } from './readerPrefs';
import { parseWorkspaceBackup, redactLockedNotesForExport } from './storage';
import { normalizeStudySyncData, readStudySyncData, type StudySyncData } from './studySystem';

type ArchiveWorkerJob =
  | { kind: 'zip'; files: Record<string, Uint8Array> }
  | { kind: 'unzip'; data: Uint8Array; maxEntries: number; maxSize: number };

function runArchiveSyncFallback<T>(job: ArchiveWorkerJob): T {
  if (job.kind === 'zip') {
    return zipSync(job.files, { level: 6 }) as unknown as T;
  }
  let entries = 0;
  let total = 0;
  const names = new Set<string>();
  const value = unzipSync(job.data, {
    filter(file) {
      if (file.compression !== 0 && file.compression !== 8) {
        throw new Error('Formato de compressão não suportado no backup.');
      }
      if (file.name === '__proto__' || file.name === 'constructor' || file.name === 'prototype') {
        throw new Error('Entrada inválida no backup.');
      }
      total += Math.max(file.originalSize ?? 0, file.size ?? 0);
      if (++entries > job.maxEntries || total > job.maxSize || names.has(file.name)) {
        throw new Error('Backup duplicado ou acima do limite.');
      }
      names.add(file.name);
      return true;
    },
  });
  let actualTotal = 0;
  for (const bytes of Object.values(value)) {
    actualTotal += bytes.byteLength;
    if (actualTotal > job.maxSize) {
      throw new Error('Backup acima do limite seguro.');
    }
  }
  return value as unknown as T;
}

function runArchiveWorker<T>(job: ArchiveWorkerJob, buffers: Transferable[]): Promise<T> {
  if (typeof Worker === 'undefined') {
    try {
      return Promise.resolve(runArchiveSyncFallback<T>(job));
    } catch (error) {
      return Promise.reject(error instanceof Error ? error : new Error('Falha no processamento do backup.'));
    }
  }
  return new Promise((resolve, reject) => {
    let worker: Worker;
    try {
      worker = new Worker(new URL('./archive.worker.ts', import.meta.url), { type: 'module' });
    } catch {
      try {
        resolve(runArchiveSyncFallback<T>(job));
      } catch (error) {
        reject(error instanceof Error ? error : new Error('Falha no processamento do backup.'));
      }
      return;
    }
    // postMessage transfers these buffers, which leaves the job's arrays empty here. Falling back
    // after that would zip or unzip nothing and could return a corrupt backup as a success.
    const sizes = buffers.map((b) => (b instanceof ArrayBuffer ? b.byteLength : 0));
    const transferred = () =>
      buffers.some((b, i) => sizes[i] > 0 && b instanceof ArrayBuffer && b.byteLength === 0);
    const failWithFallback = () => {
      worker.terminate();
      if (transferred()) {
        reject(new Error('Falha no processamento do backup.'));
        return;
      }
      try {
        resolve(runArchiveSyncFallback<T>(job));
      } catch (error) {
        reject(error instanceof Error ? error : new Error('Falha no processamento do backup.'));
      }
    };
    worker.onerror = failWithFallback;
    worker.onmessageerror = () => {
      worker.terminate();
      reject(new Error('Falha no processamento do backup.'));
    };
    worker.onmessage = ({ data }) => {
      worker.terminate();
      if (data.error) reject(new Error(data.error));
      else resolve(data.value);
    };
    try {
      worker.postMessage(job, buffers);
    } catch {
      failWithFallback();
    }
  });
}

const MAX_ZIP_UNCOMPRESSED_BYTES = 250 * 1024 * 1024;
const MAX_ZIP_ENTRIES = 5_000;

interface BackupMediaManifestItem {
  id: string;
  name: string;
  mime: string;
  size: number;
  createdAt: number;
  ownerNoteId?: string;
  encrypted?: {
    noteId: string;
    iv: string;
  };
}

interface WorkspaceBackupV2Payload {
  app: 'pore.';
  version: 2;
  exportedAt: number;
  notes: Note[];
  structure: WorkspaceStructure;
  prefs: UserPrefs;
  /** EPUB reader appearance preferences; older backups have none. */
  readerPrefs?: ReaderPrefs;
  /** Study progress kept outside notes (since FSRS); older backups have none. */
  study?: StudySyncData;
  mediaManifest: BackupMediaManifestItem[];
}

export interface RestorableBackup {
  notes: Note[];
  structure: WorkspaceStructure;
  prefs: UserPrefs;
  readerPrefs?: ReaderPrefs;
  study?: StudySyncData;
  mediaRecords: StoredMediaRecord[];
}

function parseBackupStudy(rawJson: string): StudySyncData | undefined {
  try {
    const obj = JSON.parse(rawJson) as { study?: unknown };
    return normalizeStudySyncData(obj.study) ?? undefined;
  } catch {
    return undefined;
  }
}

function parseBackupReaderPrefs(rawJson: string): ReaderPrefs | undefined {
  try {
    const obj = JSON.parse(rawJson) as { readerPrefs?: unknown };
    if (!obj.readerPrefs || typeof obj.readerPrefs !== 'object' || Array.isArray(obj.readerPrefs)) {
      return undefined;
    }
    return normalizeReaderPrefs(obj.readerPrefs);
  } catch {
    return undefined;
  }
}

function getLocalDateStamp(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Exports a workspace backup as `.json`, `.zip` (with local media), or password-encrypted `.pore`.
 */
export async function createBackupBlob(params: {
  notes: Note[];
  structure: WorkspaceStructure;
  prefs: UserPrefs;
  includeMedia: boolean;
  password?: string;
}): Promise<{ blob: Blob; filename: string; mediaCount: number }> {
  const stamp = getLocalDateStamp();
  const safeNotes = redactLockedNotesForExport(params.notes);
  const study = readStudySyncData();
  const readerPrefs = loadReaderPrefs();
  const password = params.password?.trim() ?? '';

  if (!params.includeMedia && !password) {
    const jsonPayload = {
      app: 'pore.' as const,
      version: 1 as const,
      exportedAt: Date.now(),
      notes: safeNotes,
      structure: params.structure,
      prefs: params.prefs,
      readerPrefs,
      study,
    };
    const blob = new Blob([JSON.stringify(jsonPayload, null, 2)], {
      type: 'application/json;charset=utf-8',
    });
    return {
      blob,
      filename: `pore-backup-${stamp}.json`,
      mediaCount: 0,
    };
  }

  const rawMedia = params.includeMedia ? await listAllRawMediaRecords() : [];
  const mediaManifest: BackupMediaManifestItem[] = [];
  const files: Record<string, Uint8Array> = {};

  let total = 0;
  for (const rec of rawMedia) {
    total += rec.encrypted?.ciphertext.byteLength ?? rec.blob?.size ?? 0;
    if (!rec.encrypted && !rec.blob) throw new Error('Anexo indisponível. Exportação interrompida.');
  }
  if (rawMedia.length + 2 > MAX_ZIP_ENTRIES || total > MAX_ZIP_UNCOMPRESSED_BYTES) {
    throw new Error('O backup excede 250 MB ou 4.998 anexos. Exporte sem mídias.');
  }
  for (const rec of rawMedia) {
    let bin: Uint8Array | null = null;
    if (rec.encrypted) {
      bin = new Uint8Array(rec.encrypted.ciphertext.slice(0));
      mediaManifest.push({
        id: rec.id,
        name: rec.name,
        mime: rec.mime,
        size: rec.size,
        createdAt: rec.createdAt,
        ownerNoteId: rec.ownerNoteId,
        encrypted: {
          noteId: rec.encrypted.noteId,
          iv: rec.encrypted.iv,
        },
      });
    } else if (rec.blob) {
      bin = new Uint8Array(await rec.blob.arrayBuffer());
      mediaManifest.push({
        id: rec.id,
        name: rec.name,
        mime: rec.mime,
        size: rec.size,
        createdAt: rec.createdAt,
        ...(rec.ownerNoteId ? { ownerNoteId: rec.ownerNoteId } : {}),
      });
    }
    if (bin) {
      files[`media/${rec.id}.bin`] = bin;
    }
  }

  const workspacePayload: WorkspaceBackupV2Payload = {
    app: 'pore.',
    version: 2,
    exportedAt: Date.now(),
    notes: safeNotes,
    structure: params.structure,
    prefs: params.prefs,
    readerPrefs,
    study,
    mediaManifest,
  };
  files['workspace.json'] = strToU8(JSON.stringify(workspacePayload, null, 2));

  const hashes: Record<string, string> = {};
  for (const [name, bytes] of Object.entries(files)) hashes[name] = await sha256(bytes);
  files['checksums.json'] = strToU8(JSON.stringify(hashes));
  if (total + files['workspace.json'].length + files['checksums.json'].length > MAX_ZIP_UNCOMPRESSED_BYTES) {
    throw new Error('O backup excede o limite de restauração de 250 MB.');
  }
  const zipped = await runArchiveWorker<Uint8Array>({ kind: 'zip', files },
    Object.values(files).map(bytes => bytes.buffer));

  if (!password) {
    return {
      blob: new Blob([toArrayBuffer(zipped)], { type: 'application/zip' }),
      filename: `pore-backup-${stamp}.zip`,
      mediaCount: mediaManifest.length,
    };
  }

  if (!isWebCryptoAvailable()) {
    throw new Error('Criptografia indisponível: acesse via HTTPS ou localhost.');
  }
  const out = await encryptArchiveEnvelope(zipped, password, {
    magic: ENCRYPTED_MAGIC,
    iterations: ARCHIVE_PBKDF2_ITERATIONS,
  });

  return {
    blob: new Blob([toArrayBuffer(out)], { type: 'application/octet-stream' }),
    filename: `pore-backup-${stamp}.pore`,
    mediaCount: mediaManifest.length,
  };
}

async function parseZipBackupBytes(zipBytes: Uint8Array): Promise<RestorableBackup | null> {
  try {
    const data = zipBytes.slice();
    const unzipped = await runArchiveWorker<Record<string, Uint8Array>>({
      kind: 'unzip', data, maxEntries: MAX_ZIP_ENTRIES, maxSize: MAX_ZIP_UNCOMPRESSED_BYTES,
    }, [data.buffer]);

    if (!(await verifyArchive(unzipped))) return null;
    const wsBytes = unzipped['workspace.json'];
    if (!wsBytes) return null;
    const rawJson = strFromU8(wsBytes);
    const parsed = parseWorkspaceBackup(rawJson);
    if (!parsed) return null;

    const rawObj = JSON.parse(rawJson) as Partial<WorkspaceBackupV2Payload>;
    const manifest = rawObj.mediaManifest ?? [];
    if (!Array.isArray(manifest)) return null;
    const seen = new Set<string>();
    const mediaRecords: StoredMediaRecord[] = [];

    for (const item of manifest) {
      if (!item || typeof item.id !== 'string' || !/^[a-zA-Z0-9_-]+$/.test(item.id) || seen.has(item.id)) {
        return null;
      }
      seen.add(item.id);
      const bin = unzipped[`media/${item.id}.bin`];
      if (!bin) return null;
      if (item.encrypted !== undefined) {
        if (
          !item.encrypted ||
          typeof item.encrypted !== 'object' ||
          typeof item.encrypted.noteId !== 'string' ||
          !item.encrypted.noteId ||
          typeof item.encrypted.iv !== 'string' ||
          !item.encrypted.iv
        ) {
          return null;
        }
      }
      if (typeof item.size === 'number' && bin.length !== item.size + (item.encrypted ? 16 : 0)) return null;
      const buf = toArrayBuffer(bin);
      if (item.encrypted && typeof item.encrypted.noteId === 'string' && typeof item.encrypted.iv === 'string') {
        mediaRecords.push({
          id: item.id,
          name: typeof item.name === 'string' ? item.name : 'arquivo',
          mime: typeof item.mime === 'string' ? item.mime : 'application/octet-stream',
          size: typeof item.size === 'number' ? item.size : bin.byteLength,
          createdAt: typeof item.createdAt === 'number' ? item.createdAt : Date.now(),
          ownerNoteId: item.ownerNoteId ?? item.encrypted.noteId,
          encrypted: {
            noteId: item.encrypted.noteId,
            iv: item.encrypted.iv,
            ciphertext: buf,
          },
        });
      } else {
        const mime = typeof item.mime === 'string' ? item.mime : 'application/octet-stream';
        const name = typeof item.name === 'string' ? item.name : 'arquivo';
        const rawBlob = new Blob([buf], { type: mime });
        const blob = isSvgMedia(mime, name) ? await sanitizeSvgBlob(rawBlob) : rawBlob;
        mediaRecords.push({
          id: item.id,
          name,
          mime: blob.type || mime,
          size: blob.size,
          createdAt: typeof item.createdAt === 'number' ? item.createdAt : Date.now(),
          ...(typeof item.ownerNoteId === 'string' ? { ownerNoteId: item.ownerNoteId } : {}),
          blob,
        });
      }
    }

    return {
      ...parsed,
      readerPrefs: parseBackupReaderPrefs(rawJson),
      study: parseBackupStudy(rawJson),
      mediaRecords,
    };
  } catch {
    return null;
  }
}

export async function inspectBackupFile(
  input: Blob | ArrayBuffer,
): Promise<
  | { kind: 'encrypted'; buffer: ArrayBuffer }
  | { kind: 'ready'; parsed: RestorableBackup }
  | { kind: 'invalid' }
> {
  try {
    const buffer = input instanceof ArrayBuffer ? input : await input.arrayBuffer();
    const bytes = new Uint8Array(buffer);

    if (isEncryptedArchiveBytes(bytes, ENCRYPTED_MAGIC)) {
      return { kind: 'encrypted', buffer };
    }

    if (isZipMagic(bytes)) {
      const parsed = await parseZipBackupBytes(bytes);
      return parsed ? { kind: 'ready', parsed } : { kind: 'invalid' };
    }

    const rawText = new TextDecoder().decode(bytes);
    const parsedJson = parseWorkspaceBackup(rawText);
    if (!parsedJson) return { kind: 'invalid' };
    return {
      kind: 'ready',
      parsed: {
        ...parsedJson,
        readerPrefs: parseBackupReaderPrefs(rawText),
        study: parseBackupStudy(rawText),
        mediaRecords: [],
      },
    };
  } catch {
    return { kind: 'invalid' };
  }
}

export async function decryptEncryptedBackup(
  buffer: ArrayBuffer,
  password: string,
): Promise<RestorableBackup | null> {
  if (!isWebCryptoAvailable() || !password) return null;
  const plainBytes = await decryptArchiveEnvelope(buffer, password, {
    acceptedMagics: [ENCRYPTED_MAGIC],
  });
  if (!plainBytes) return null;
  return parseZipBackupBytes(plainBytes);
}
