import type { AttachmentKind } from '../types/note';
import { isNativeAndroid, saveNativeFile } from './poreNative';
import { hasPdfMagic, isSafeLinkUrl, isSvgMedia, normalizeMimeType } from './mediaSafety';
import { readMediaHistory } from './versionHistory';
export { hasPdfMagic, isSvgMedia, normalizeMimeType };
import {
  decryptBytesWithSessionKey,
  encryptBytesWithSessionKey,
  getActiveSessionKey,
  type SessionNoteKey,
} from './noteLock';

const DB_NAME = 'pore.media.v1';
const STORE_NAME = 'files';
const DB_VERSION = 1;

export interface StoredMediaMeta {
  id: string;
  name: string;
  mime: string;
  size: number;
  createdAt: number;
  ownerNoteId?: string;
}

export interface StoredMediaEncryptedPayload {
  noteId: string;
  iv: string;
  ciphertext: ArrayBuffer;
}

export interface StoredMediaRecord extends StoredMediaMeta {
  blob?: Blob;
  encrypted?: StoredMediaEncryptedPayload;
}

const blobUrlCache = new Map<string, string>();
const blobMimeMap = new Map<string, string>();
const blobOwnerMap = new Map<string, string>();
const pendingUrlCache = new Map<string, Promise<string | null>>();
const cacheCleaners = new Set<(ids?: Set<string>) => void>();
let dbPromise: Promise<IDBDatabase> | null = null;

export function registerMediaCacheCleaner(fn: (ids?: Set<string>) => void): () => void {
  cacheCleaners.add(fn);
  return () => {
    cacheCleaners.delete(fn);
  };
}

function notifyCacheCleaners(ids?: Set<string>): void {
  for (const fn of cacheCleaners) {
    try {
      fn(ids);
    } catch {
      // Ignore cleaner errors
    }
  }
}

function openMediaDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;

  dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      dbPromise = null;
      reject(new Error('IndexedDB indisponível neste navegador.'));
      return;
    }

    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onblocked = () => {
      dbPromise = null;
      reject(new Error('Banco de mídia bloqueado por outra aba.'));
    };
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => {
        db.close();
        dbPromise = null;
      };
      resolve(db);
    };
    request.onerror = () => {
      dbPromise = null;
      reject(request.error ?? new Error('Erro ao abrir banco de mídia.'));
    };
  });

  return dbPromise;
}

function inferMimeFromFilename(filename: string): string {
  const lower = filename.toLowerCase();
  if (lower.endsWith('.gif')) return 'image/gif';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.svg')) return 'image/svg+xml';
  if (lower.endsWith('.mp3')) return 'audio/mpeg';
  if (lower.endsWith('.wav')) return 'audio/wav';
  if (lower.endsWith('.ogg')) return 'audio/ogg';
  if (lower.endsWith('.m4a')) return 'audio/mp4';
  if (lower.endsWith('.mp4')) return 'video/mp4';
  if (lower.endsWith('.webm')) return 'video/webm';
  if (lower.endsWith('.mov')) return 'video/quicktime';
  if (lower.endsWith('.pdf')) return 'application/pdf';
  if (lower.endsWith('.docx')) {
    return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  }
  if (lower.endsWith('.xlsx')) {
    return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  }
  if (lower.endsWith('.csv')) return 'text/csv';
  if (lower.endsWith('.tsv')) return 'text/tab-separated-values';
  if (lower.endsWith('.md') || lower.endsWith('.markdown')) return 'text/markdown';
  return 'application/octet-stream';
}

const DANGEROUS_SVG_TAGS = new Set([
  'script',
  'foreignobject',
  'iframe',
  'object',
  'embed',
  'applet',
  'meta',
  'link',
]);

function isUnsafeSvgAttrValue(raw: string, isUseTag: boolean): boolean {
  const cleaned = raw.replace(/[\u0000-\u0020]+/g, '').toLowerCase();
  if (
    cleaned.startsWith('javascript:') ||
    cleaned.startsWith('vbscript:') ||
    cleaned.startsWith('data:text/html') ||
    cleaned.startsWith('data:image/svg')
  ) {
    return true;
  }
  if (isUseTag && (cleaned.startsWith('http://') || cleaned.startsWith('https://') || cleaned.startsWith('//'))) {
    return true;
  }
  return false;
}

/**
 * Strips scripts, foreignObject, event handlers, and unsafe URI attributes from an SVG file.
 */
export async function sanitizeSvgBlob(file: Blob): Promise<Blob> {
  const svgText = await file.text();
  if (typeof DOMParser === 'undefined' || typeof XMLSerializer === 'undefined') {
    throw new Error('Não foi possível validar o arquivo SVG.');
  }
  const doc = new DOMParser().parseFromString(svgText, 'image/svg+xml');
  if (doc.getElementsByTagName('parsererror').length > 0 || !doc.documentElement) {
    throw new Error('Arquivo SVG inválido ou malformado.');
  }
  if (doc.documentElement.localName.toLowerCase() !== 'svg') {
    throw new Error('Arquivo SVG inválido.');
  }

  const toRemove: Element[] = [];
  const walk = (el: Element) => {
    const tag = el.localName.toLowerCase();
    if (DANGEROUS_SVG_TAGS.has(tag)) {
      toRemove.push(el);
      return;
    }

    const attrNames = Array.from(el.attributes).map((a) => a.name);
    for (const attrName of attrNames) {
      const lowerAttr = attrName.toLowerCase();
      if (lowerAttr.startsWith('on')) {
        el.removeAttribute(attrName);
        continue;
      }
      if (lowerAttr === 'href' || lowerAttr === 'xlink:href' || lowerAttr === 'src') {
        const val = el.getAttribute(attrName) ?? '';
        if (isUnsafeSvgAttrValue(val, tag === 'use')) {
          el.removeAttribute(attrName);
        }
      }
    }

    for (let i = 0; i < el.children.length; i += 1) {
      walk(el.children[i]);
    }
  };

  walk(doc.documentElement);
  for (const el of toRemove) {
    el.parentNode?.removeChild(el);
  }

  const cleanSvg = new XMLSerializer().serializeToString(doc.documentElement);
  return new Blob([cleanSvg], { type: 'image/svg+xml' });
}

export function isMediaRef(url: string): boolean {
  return /^media:[a-zA-Z0-9_-]+$/.test(url.trim());
}

export function extractMediaId(url: string): string | null {
  const trimmed = url.trim();
  if (!isMediaRef(trimmed)) return null;
  return trimmed.slice('media:'.length);
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1).replace('.', ',')} MB`;
  return `${(bytes / 1024 ** 3).toFixed(1).replace('.', ',')} GB`;
}

function evictMediaUrl(id: string): void {
  const existing = blobUrlCache.get(id);
  if (existing) {
    try {
      URL.revokeObjectURL(existing);
    } catch {
      // Ignore revoke errors
    }
    blobUrlCache.delete(id);
  }
  blobMimeMap.delete(id);
  blobOwnerMap.delete(id);
}

/**
 * Revokes all cached object URLs belonging to a note when it is locked.
 */
export function revokeNoteMediaBlobUrls(noteId: string): void {
  const evicted = new Set<string>();
  for (const [mediaId, owner] of Array.from(blobOwnerMap.entries())) {
    if (owner === noteId) {
      evicted.add(mediaId);
      evictMediaUrl(mediaId);
    }
  }
  notifyCacheCleaners(evicted.size > 0 ? evicted : undefined);
}

/**
 * Revokes every cached blob URL and clears external media caches (e.g. parsed EPUB cache).
 */
export function clearAllMediaBlobUrls(): void {
  for (const id of Array.from(blobUrlCache.keys())) {
    evictMediaUrl(id);
  }
  notifyCacheCleaners();
}

async function readRawMediaRecord(db: IDBDatabase, id: string): Promise<StoredMediaRecord | null> {
  return new Promise<StoredMediaRecord | null>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const store = tx.objectStore(STORE_NAME);
    const req = store.get(id);
    req.onsuccess = () => resolve((req.result as StoredMediaRecord | undefined) ?? null);
    req.onerror = () => reject(req.error ?? new Error('Erro ao ler mídia.'));
  });
}

async function writeRawMediaRecord(db: IDBDatabase, record: StoredMediaRecord): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Falha ao salvar mídia.'));
    tx.onabort = () => reject(tx.error ?? new Error('Gravação cancelada.'));
  });
}

/**
 * Persists a binary File or Blob into IndexedDB and returns a stable media reference ID.
 * SVGs are sanitized; files belonging to unlocked protected notes are encrypted with the note's session key.
 */
export async function saveMediaFile(
  file: File | Blob,
  customName?: string,
  ownerNoteId?: string,
): Promise<StoredMediaMeta> {
  const db = await openMediaDb();
  const id = `media_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  const name = customName ?? (file instanceof File && file.name ? file.name : 'arquivo');
  let mime = file.type || inferMimeFromFilename(name);
  let safeBlob: Blob = file;

  if (isSvgMedia(mime, name)) {
    mime = 'image/svg+xml';
    safeBlob = await sanitizeSvgBlob(file);
  }

  const createdAt = Date.now();
  const sessionKey = ownerNoteId ? getActiveSessionKey(ownerNoteId) : undefined;
  let record: StoredMediaRecord;

  if (ownerNoteId && sessionKey) {
    const plainBuf = await safeBlob.arrayBuffer();
    const { iv, ciphertext } = await encryptBytesWithSessionKey(plainBuf, sessionKey);
    record = {
      id,
      name,
      mime,
      size: safeBlob.size,
      createdAt,
      ownerNoteId,
      encrypted: {
        noteId: ownerNoteId,
        iv,
        ciphertext,
      },
    };
  } else {
    record = {
      id,
      name,
      mime,
      size: safeBlob.size,
      createdAt,
      ...(ownerNoteId ? { ownerNoteId } : {}),
      blob: safeBlob,
    };
  }

  await writeRawMediaRecord(db, record);

  const normalizedMime = normalizeMimeType(mime);
  const isEpub = normalizedMime === 'application/epub+zip' || name.toLowerCase().endsWith('.epub');
  if (!isEpub) {
    // Warm cache immediately for previewable media; EPUBs are read directly from IDB.
    blobUrlCache.set(id, URL.createObjectURL(safeBlob));
    blobMimeMap.set(id, mime);
    if (ownerNoteId) {
      blobOwnerMap.set(id, ownerNoteId);
    }
  }

  return {
    id: record.id,
    name: record.name,
    mime: record.mime,
    size: record.size,
    createdAt: record.createdAt,
    ...(ownerNoteId ? { ownerNoteId } : {}),
  };
}

/**
 * Reads a media record from IndexedDB and decrypts it in-memory when encrypted for an unlocked note.
 */
export async function getMediaRecord(id: string): Promise<StoredMediaRecord | null> {
  try {
    const db = await openMediaDb();
    const record = await readRawMediaRecord(db, id);
    if (!record) return null;

    if (record.encrypted) {
      const sk = getActiveSessionKey(record.encrypted.noteId);
      if (!sk) return null;
      const plainBuf = await decryptBytesWithSessionKey(
        record.encrypted.iv,
        record.encrypted.ciphertext,
        sk,
      );
      if (!plainBuf) return null;
      return {
        ...record,
        blob: new Blob([plainBuf], { type: record.mime || 'application/octet-stream' }),
      };
    }

    return record;
  } catch {
    return null;
  }
}

/**
 * Resolves a media ID into a cached object URL for rendering in img/audio/video/iframe.
 */
export async function getMediaBlobUrl(
  id: string,
  options?: { expectedMime?: string },
): Promise<string | null> {
  const expectedNormalized = options?.expectedMime ? normalizeMimeType(options.expectedMime) : null;
  const matchesExpected = (mime: string | undefined) =>
    !expectedNormalized || (mime ? normalizeMimeType(mime) === expectedNormalized : false);

  if (expectedNormalized === 'application/pdf') {
    const rec = await getMediaRecord(id);
    if (!rec?.blob) return null;
    const mime = rec.mime || rec.blob.type || 'application/octet-stream';
    if (!matchesExpected(mime) || !(await hasPdfMagic(rec.blob))) {
      return null;
    }
  }

  const cached = blobUrlCache.get(id);
  if (cached) {
    if (!matchesExpected(blobMimeMap.get(id))) {
      return null;
    }
    return cached;
  }

  const inflight = pendingUrlCache.get(id);
  if (inflight) {
    const resolved = await inflight;
    if (!resolved) return null;
    if (!matchesExpected(blobMimeMap.get(id))) {
      return null;
    }
    return resolved;
  }

  const promise = getMediaRecord(id)
    .then(async (record) => {
      if (!record?.blob) return null;
      const mime = record.mime || record.blob.type || 'application/octet-stream';
      if (expectedNormalized === 'application/pdf') {
        if (!matchesExpected(mime) || !(await hasPdfMagic(record.blob))) {
          return null;
        }
      }
      const typedBlob =
        record.blob.type === mime ? record.blob : new Blob([record.blob], { type: mime });
      const objUrl = URL.createObjectURL(typedBlob);
      blobUrlCache.set(id, objUrl);
      blobMimeMap.set(id, mime);
      const owner = record.ownerNoteId ?? record.encrypted?.noteId;
      if (owner) {
        blobOwnerMap.set(id, owner);
      }
      return objUrl;
    })
    .finally(() => {
      pendingUrlCache.delete(id);
    });

  pendingUrlCache.set(id, promise);
  const resolved = await promise;
  if (!resolved) return null;
  if (!matchesExpected(blobMimeMap.get(id))) {
    return null;
  }
  return resolved;
}

/**
 * Encrypts unencrypted media records referenced by a note when PIN protection is enabled.
 */
export async function encryptNoteMediaRecords(
  noteId: string,
  mediaIds: string[],
  sk: SessionNoteKey,
  staged: StoredMediaRecord[],
): Promise<void> {
  const idSet = new Set(mediaIds);
  const all = await listAllRawMediaRecords();
  if (all.length === 0) return;
  for (const rec of all) {
    if (!rec || rec.encrypted || !rec.blob) continue;
    const shouldEncrypt =
      rec.ownerNoteId === noteId || (!rec.ownerNoteId && idSet.has(rec.id));
    if (!shouldEncrypt) continue;
    const plainBuf = await rec.blob.arrayBuffer();
    const { iv, ciphertext } = await encryptBytesWithSessionKey(plainBuf, sk);
    staged.push({
      id: rec.id,
      name: rec.name,
      mime: rec.mime,
      size: rec.size,
      createdAt: rec.createdAt,
      ownerNoteId: noteId,
      encrypted: { noteId, iv, ciphertext },
    });
  }
}

/**
 * Re-encrypts all media records owned by a note under a rotated session key.
 */
export async function reencryptNoteMediaRecords(
  noteId: string,
  oldSk: SessionNoteKey,
  newSk: SessionNoteKey,
  staged: StoredMediaRecord[],
): Promise<void> {
  const all = await listAllRawMediaRecords();
  for (const rec of all) {
    if (rec.encrypted?.noteId !== noteId) continue;
    const plainBuf = await decryptBytesWithSessionKey(
      rec.encrypted.iv,
      rec.encrypted.ciphertext,
      oldSk,
    );
    if (!plainBuf) throw new Error('Não foi possível abrir um anexo. Proteção mantida.');
    const { iv, ciphertext } = await encryptBytesWithSessionKey(plainBuf, newSk);
    staged.push({
      id: rec.id,
      name: rec.name,
      mime: rec.mime,
      size: rec.size,
      createdAt: rec.createdAt,
      ownerNoteId: noteId,
      encrypted: { noteId, iv, ciphertext },
    });
  }
}

/**
 * Restores encrypted media records owned by a note back to plaintext blobs when PIN is removed.
 */
export async function decryptNoteMediaRecordsToPlain(
  noteId: string,
  sk: SessionNoteKey,
  staged: StoredMediaRecord[],
): Promise<void> {
  const all = await listAllRawMediaRecords();
  for (const rec of all) {
    if (rec.encrypted?.noteId !== noteId) continue;
    const plainBuf = await decryptBytesWithSessionKey(
      rec.encrypted.iv,
      rec.encrypted.ciphertext,
      sk,
    );
    if (!plainBuf) throw new Error('Não foi possível abrir um anexo. Proteção mantida.');
    const blob = new Blob([plainBuf], { type: rec.mime || 'application/octet-stream' });
    staged.push({
      id: rec.id,
      name: rec.name,
      mime: rec.mime,
      size: rec.size,
      createdAt: rec.createdAt,
      ownerNoteId: noteId,
      blob,
    });
  }
}

export async function listAllRawMediaRecords(): Promise<StoredMediaRecord[]> {
  const db = await openMediaDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const req = tx.objectStore(STORE_NAME).getAll();
    tx.oncomplete = () => resolve(req.result);
    tx.onabort = () => reject(tx.error ?? new Error('Erro ao listar mídias.'));
  });
}

export async function putRawMediaRecords(records: StoredMediaRecord[], remove: string[] = []): Promise<void> {
  if (!records.length && !remove.length) return;
  const db = await openMediaDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error ?? new Error('Erro ao gravar mídias.'));
    try {
      for (const rec of records) store.put(rec);
      for (const id of remove) store.delete(id);
    } catch (error) {
      tx.abort();
      reject(error);
    }
  });
  const ids = records.map(r => r.id).concat(remove);
  ids.forEach(evictMediaUrl);
  if (ids.length > 0) notifyCacheCleaners(new Set(ids));
  window.dispatchEvent(new CustomEvent('pore:media-updated', { detail: { ids } }));
}

/**
 * Deletes media owned by permanently deleted notes (or explicitly removed media IDs not referenced
 * elsewhere, only touching unowned media when no other locked notes could still reference them).
 */
export async function deleteOrphanMediaForNotes(
  deletedNoteIds: Set<string>,
  referencedInActiveUnlocked: Set<string>,
  deletedMediaIds?: Set<string>,
  hasOtherLockedNotes = false,
  stillCurrent: () => boolean = () => true,
): Promise<number> {
  try {
    const [all, history] = await Promise.all([listAllRawMediaRecords(), readMediaHistory()]);
    if (!stillCurrent()) return 0;
    const toDelete: string[] = [];

    for (const rec of all) {
      if (history.references.has(rec.id)) continue;
      if ((hasOtherLockedNotes || history.protectedOwners.size) &&
          (!rec.encrypted || !deletedNoteIds.has(rec.encrypted.noteId))) continue;
      const owner = rec.ownerNoteId ?? rec.encrypted?.noteId;
      if (owner && deletedNoteIds.has(owner) && !referencedInActiveUnlocked.has(rec.id)) {
        toDelete.push(rec.id);
        continue;
      }
      if (
        !owner &&
        !hasOtherLockedNotes &&
        deletedMediaIds?.has(rec.id) &&
        !referencedInActiveUnlocked.has(rec.id)
      ) {
        toDelete.push(rec.id);
      }
    }

    if (toDelete.length === 0) return 0;

    return await deleteMediaRecordsByIds(toDelete);
  } catch {
    return 0;
  }
}

/**
 * Deletes specific media records by ID from IndexedDB and evicts their object URLs.
 */
export async function deleteMediaRecordsByIds(ids: string[]): Promise<number> {
  if (ids.length === 0) return 0;
  try {
    const unique = Array.from(new Set(ids));
    const db = await openMediaDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      for (const id of unique) store.delete(id);
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error ?? new Error('Erro ao excluir mídias.'));
    });
    for (const id of unique) evictMediaUrl(id);
    notifyCacheCleaners(new Set(unique));
    return unique.length;
  } catch {
    return 0;
  }
}

/**
 * Extracts unique `media_<id>` tokens referenced anywhere in text/Markdown/JSON.
 */
export function extractAllMediaIdsFromText(text: string): string[] {
  if (!text) return [];
  const matches = text.matchAll(/media:([a-zA-Z0-9_-]+)/g);
  const found = new Set<string>();
  for (const m of matches) {
    if (m[1]) found.add(m[1]);
  }
  return Array.from(found);
}

/**
 * Resolves a media:<id> reference or remote URL to a Blob for document parsing.
 */
export async function resolveSrcToBlob(src: string): Promise<Blob | null> {
  const mediaId = extractMediaId(src);
  if (mediaId) {
    const record = await getMediaRecord(mediaId);
    return record?.blob ?? null;
  }

  try {
    const res = await fetch(src);
    if (!res.ok) return null;
    return await res.blob();
  } catch {
    return null;
  }
}

/**
 * Downloads a Blob cleanly across Web/Desktop and native Android WebView.
 */
export async function downloadBlob(blob: Blob, filename: string): Promise<boolean> {
  const safeName = filename || 'arquivo';
  if (isNativeAndroid()) {
    return saveNativeFile(blob, safeName, blob.type || 'application/octet-stream');
  }
  const url = URL.createObjectURL(blob);
  try {
    const link = document.createElement('a');
    link.href = url;
    link.download = safeName;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    return true;
  } finally {
    window.setTimeout(() => URL.revokeObjectURL(url), 1500);
  }
}

/**
 * Triggers browser download for either a local IndexedDB media:<id> or remote/data URL.
 */
export async function downloadMediaSrc(src: string, filename: string): Promise<void> {
  const mediaId = extractMediaId(src);
  if (mediaId) {
    const record = await getMediaRecord(mediaId);
    if (!record?.blob) throw new Error('Arquivo indisponível.');
    const ok = await downloadBlob(record.blob, filename || record.name || 'arquivo');
    if (!ok) throw new Error('Falha ao salvar o arquivo.');
    return;
  }

  if (isNativeAndroid()) {
    let blob: Blob | null = null;
    try {
      const res = await fetch(src);
      if (res.ok) blob = await res.blob();
    } catch {
      // Most file servers do not allow cross-origin reads from the app's origin.
    }
    if (blob) {
      const ok = await downloadBlob(blob, filename || 'arquivo');
      if (!ok) throw new Error('Falha ao salvar o arquivo.');
      return;
    }
    if (/^https?:/i.test(src.trim()) && isSafeLinkUrl(src)) {
      // The system browser downloads it without the app's CORS limits.
      window.open(src.trim(), '_blank', 'noopener,noreferrer');
      return;
    }
    throw new Error('Falha ao baixar arquivo.');
  }

  const link = document.createElement('a');
  link.href = src;
  link.download = filename || 'arquivo';
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

export type DroppedFileKind =
  | 'image'
  | 'gif'
  | 'audio'
  | 'video'
  | AttachmentKind
  | 'other';

export function detectDroppedFileKind(file: File): DroppedFileKind {
  const name = file.name.toLowerCase();
  const type = file.type.toLowerCase();

  if (name.endsWith('.gif') || type === 'image/gif') return 'gif';
  if (
    type.startsWith('image/') ||
    /\.(png|jpe?g|webp|svg|bmp|avif)$/i.test(name)
  ) {
    return 'image';
  }
  if (
    type.startsWith('audio/') ||
    /\.(mp3|wav|ogg|m4a|aac|flac|opus)$/i.test(name)
  ) {
    return 'audio';
  }
  if (
    type.startsWith('video/') ||
    /\.(mp4|webm|mov|m4v|ogv)$/i.test(name)
  ) {
    return 'video';
  }
  if (type === 'application/pdf' || name.endsWith('.pdf')) return 'pdf';
  if (
    type === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
    name.endsWith('.docx')
  ) {
    return 'docx';
  }
  if (
    type === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' ||
    type === 'application/vnd.ms-excel' ||
    type === 'text/csv' ||
    /\.(xlsx|xls|csv|tsv)$/i.test(name)
  ) {
    return 'excel';
  }
  if (
    type === 'text/markdown' ||
    /\.(md|markdown|txt)$/i.test(name)
  ) {
    return 'md';
  }
  return 'other';
}
