import type { AttachmentKind, Note } from '../types/note';
import { readerOf } from './fileKinds';
import { isNativeAndroid, saveNativeFile } from './poreNative';
import { hasPdfMagic, isSafeLinkUrl, isSvgMedia, normalizeMimeType } from './mediaSafety';
import { extractAllMediaIdsFromText, mediaInUse } from './mediaRefs.ts';
import { readMediaHistory } from './versionHistory';
export { extractAllMediaIdsFromText, hasPdfMagic, isSvgMedia, normalizeMimeType };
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
      db.onclose = () => {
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

export function inferMimeFromFilename(filename: string): string {
  const lower = filename.toLowerCase();
  if (lower.endsWith('.gif')) return 'image/gif';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.svg')) return 'image/svg+xml';
  if (lower.endsWith('.avif')) return 'image/avif';
  if (lower.endsWith('.bmp')) return 'image/bmp';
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

const ALLOWED_SVG_TAGS = new Set([
  'svg', 'g', 'defs', 'symbol', 'use', 'title', 'desc', 'metadata',
  'path', 'circle', 'ellipse', 'rect', 'line', 'polyline', 'polygon',
  'text', 'tspan', 'textPath', 'textpath',
  'lineargradient', 'radialgradient', 'stop', 'pattern', 'clippath', 'mask', 'marker',
  'filter', 'fegaussianblur', 'feoffset', 'feblend', 'fecolormatrix', 'fecomponenttransfer',
  'fefuncr', 'fefuncg', 'fefuncb', 'fefunca', 'fecomposite', 'feflood', 'femerge', 'femergenode',
  'fedropshadow', 'femorphology', 'feturbulence', 'fedisplacementmap', 'image', 'a', 'switch',
]);

const SAFE_SVG_DATA_IMAGE_RE = /^data:image\/(?:png|jpe?g|webp|gif|avif|bmp);base64,[a-z0-9+/=\s]+$/i;

function isSafeSvgHref(raw: string, tag: string): boolean {
  const cleaned = raw.replace(/[\u0000-\u0020]+/g, '');
  if (!cleaned) return false;
  if (cleaned.startsWith('#')) return /^#[a-zA-Z0-9_.:-]+$/.test(cleaned);
  if (tag === 'image' && SAFE_SVG_DATA_IMAGE_RE.test(cleaned)) return true;
  return false;
}

/**
 * Sanitizes an SVG file using an explicit static element allowlist and safe attribute checks
 * (stripping scripts, SMIL animations, foreignObject, styles, event handlers, and unsafe URIs).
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
    if (!ALLOWED_SVG_TAGS.has(tag)) {
      toRemove.push(el);
      return;
    }

    for (const attr of Array.from(el.attributes)) {
      const local = attr.localName.toLowerCase();
      const full = attr.name.toLowerCase();
      const isXlinkNs = attr.namespaceURI === 'http://www.w3.org/1999/xlink';

      if (local.startsWith('on') || full.startsWith('on') || local === 'style' || local === 'src' || local === 'srcdoc') {
        el.removeAttributeNode(attr);
        continue;
      }
      if (local === 'href' || isXlinkNs || full.endsWith(':href')) {
        if (!isSafeSvgHref(attr.value ?? '', tag)) {
          el.removeAttributeNode(attr);
        }
        continue;
      }
      // Block any attribute attempting url(...) external/script fetches (e.g., fill/filter/clip-path with external URL)
      const val = attr.value ?? '';
      if (/url\s*\(/i.test(val)) {
        const cleaned = val.trim();
        if (!/^url\(\s*['"]?#[a-zA-Z0-9_.:-]+['"]?\s*\)$/i.test(cleaned)) {
          el.removeAttributeNode(attr);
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

async function persistMediaBlob(
  safeBlob: Blob,
  mime: string,
  name: string,
  ownerNoteId?: string,
): Promise<StoredMediaMeta> {
  const db = await openMediaDb();
  const id = `media_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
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
 * Persists a binary File or Blob into IndexedDB and returns a stable media reference ID.
 * SVGs are sanitized; files belonging to unlocked protected notes are encrypted with the note's session key.
 */
export async function saveMediaFile(
  file: File | Blob,
  customName?: string,
  ownerNoteId?: string,
): Promise<StoredMediaMeta> {
  const name = customName ?? (file instanceof File && file.name ? file.name : 'arquivo');
  let mime = file.type || inferMimeFromFilename(name);
  let safeBlob: Blob = file;

  if (isSvgMedia(mime, name)) {
    mime = 'image/svg+xml';
    safeBlob = await sanitizeSvgBlob(file);
  }

  return persistMediaBlob(safeBlob, mime, name, ownerNoteId);
}

export type SafeRasterImageMime = 'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif';

const SAFE_RASTER_IMAGE_MIMES = new Set<SafeRasterImageMime>([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
]);

/**
 * Persists a verified raster image (PNG, JPEG, WebP, GIF) directly into IndexedDB
 * without ever touching SVG/DOM parsing paths.
 */
export async function saveRasterImageFile(
  blob: Blob,
  mime: SafeRasterImageMime,
  customName: string,
  ownerNoteId?: string,
): Promise<StoredMediaMeta> {
  if (!SAFE_RASTER_IMAGE_MIMES.has(mime)) {
    throw new Error('Formato de imagem não suportado.');
  }
  const bytes = await blob.arrayBuffer();
  const typedBlob = new Blob([bytes], { type: mime });
  return persistMediaBlob(typedBlob, mime, customName, ownerNoteId);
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

/** Loads only the requested raw media records by ID without reading the whole store into RAM. */
export async function getRawMediaRecordsByIds(ids: readonly string[]): Promise<StoredMediaRecord[]> {
  if (ids.length === 0) return [];
  const db = await openMediaDb();
  return new Promise((resolve, reject) => {
    const out: StoredMediaRecord[] = [];
    const tx = db.transaction(STORE_NAME, 'readonly');
    const store = tx.objectStore(STORE_NAME);
    for (const id of ids) {
      const req = store.get(id);
      req.onsuccess = () => {
        if (req.result) out.push(req.result as StoredMediaRecord);
      };
    }
    tx.oncomplete = () => resolve(out);
    tx.onabort = () => reject(tx.error ?? new Error('Erro ao ler mídias solicitadas.'));
  });
}

/** The ids of all the files here. */
export async function listMediaIds(): Promise<Set<string>> {
  const db = await openMediaDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const req = tx.objectStore(STORE_NAME).getAllKeys();
    tx.oncomplete = () => resolve(new Set(req.result as string[]));
    tx.onabort = () => reject(tx.error ?? new Error('Erro ao listar mídias.'));
  });
}

/** What tells a file here from the others, without what is in it. */
export interface MediaHead {
  id: string;
  name: string;
  size: number;
  /** The page it belongs to, or '' for none. */
  owner: string;
  /** Only for a file locked with its page. */
  iv?: string;
}

/** The heads of these files, or of all. They are read one by one: together they may not fit in memory. */
export async function readMediaHeads(ids?: string[]): Promise<Map<string, MediaHead>> {
  const heads = new Map<string, MediaHead>();
  if (ids && !ids.length) return heads;
  const db = await openMediaDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const store = tx.objectStore(STORE_NAME);
    const keep = (r?: StoredMediaRecord) => {
      if (!r) return;
      const owner = r.encrypted?.noteId ?? r.ownerNoteId ?? '';
      heads.set(r.id, { id: r.id, name: r.name, size: r.size, owner, iv: r.encrypted?.iv });
    };
    if (ids) {
      for (const id of ids) {
        const req = store.get(id);
        req.onsuccess = () => keep(req.result);
      }
    } else {
      const req = store.openCursor();
      req.onsuccess = () => {
        if (!req.result) return;
        keep(req.result.value);
        req.result.continue();
      };
    }
    tx.oncomplete = () => resolve(heads);
    tx.onabort = () => reject(tx.error ?? new Error('Erro ao listar mídias.'));
  });
}

/** One file as it is stored, locked or not. */
export async function getRawMediaRecord(id: string): Promise<StoredMediaRecord | null> {
  return readRawMediaRecord(await openMediaDb(), id);
}

/** For whoever shows these files: what it has of them is of before. */
function announceMedia(ids: string[]): void {
  ids.forEach(evictMediaUrl);
  if (ids.length > 0) notifyCacheCleaners(new Set(ids));
  window.dispatchEvent(new CustomEvent('pore:media-updated', { detail: { ids } }));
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
  announceMedia(records.map(r => r.id).concat(remove));
}

/**
 * Locks files that were left open with the page that has a PIN and uses them. One that was locked, or
 * deleted, in the meantime stays as it is.
 */
export async function lockMediaWithPage(ids: string[], noteId: string, sk: SessionNoteKey): Promise<void> {
  const db = await openMediaDb();
  const locked: StoredMediaRecord[] = [];
  for (const id of ids) {
    const rec = await readRawMediaRecord(db, id);
    if (!rec?.blob || rec.encrypted) continue;
    const { blob, ...head } = rec;
    const { iv, ciphertext } = await encryptBytesWithSessionKey(await blob.arrayBuffer(), sk);
    locked.push({ ...head, ownerNoteId: noteId, encrypted: { noteId, iv, ciphertext } });
  }
  if (!locked.length || getActiveSessionKey(noteId) !== sk) return;
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    for (const rec of locked) {
      const req = store.get(rec.id);
      req.onsuccess = () => {
        if (req.result && !(req.result as StoredMediaRecord).encrypted) store.put(rec);
      };
    }
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error ?? new Error('Erro ao proteger mídias.'));
  });
  announceMedia(locked.map((r) => r.id));
}

/**
 * Deletes the files that only the pages deleted for good used. Never one that a version of another
 * page shows, nor, while a page with a PIN does not say what it uses, one that might be in there.
 */
export async function deleteOrphanMediaForNotes(
  deleted: Iterable<Note>,
  kept: Note[],
  canRead: (n: Note) => boolean,
  stillCurrent: () => boolean = () => true,
): Promise<number> {
  try {
    const pages = new Set(kept.map((n) => n.id));
    const [heads, history] = await Promise.all([readMediaHeads(), readMediaHistory(pages)]);
    if (!stillCurrent()) return 0;
    const inUse = mediaInUse(kept, canRead);
    const unsaid = inUse.silent.size + history.protectedOwners.size > 0;
    const owners = new Set(Array.from(deleted, (n) => n.id));
    const cited = mediaInUse(deleted, () => false);
    const toDelete = [...heads.values()].filter(({ id, owner, iv }) => {
      if (inUse.open.has(id) || inUse.locked.has(id) || history.references.has(id) || pages.has(owner)) return false;
      if (!owners.has(owner) && !cited.open.has(id) && !cited.locked.has(id)) return false;
      // Only its own page can open a locked one, and that page is gone.
      return Boolean(iv) || !unsaid;
    });
    return await deleteMediaRecordsByIds(toDelete.map((head) => head.id));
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

  const trimmedSrc = src.trim();
  if (
    !trimmedSrc.startsWith('blob:') &&
    !isSafeLinkUrl(trimmedSrc) &&
    !/^data:(image\/(gif|webp|png|jpeg|avif|bmp)|audio\/[a-z0-9.+-]+|video\/[a-z0-9.+-]+|application\/pdf);base64,/i.test(
      trimmedSrc,
    )
  ) {
    throw new Error('Endereço de arquivo inválido ou bloqueado.');
  }

  const link = document.createElement('a');
  link.href = trimmedSrc;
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

export function detectDroppedFileKind(file: { name: string; type: string }): DroppedFileKind {
  const reader = readerOf({ name: file.name, mime: file.type });
  switch (reader) {
    case 'image':
      return /\.gif$/i.test(file.name) || file.type === 'image/gif' ? 'gif' : 'image';
    case 'audio':
    case 'video':
    case 'pdf':
    case 'docx':
      return reader;
    case 'sheet':
      return 'excel';
    case 'markdown':
      return 'md';
    case 'text':
      return /\.txt$/i.test(file.name) ? 'md' : 'file';
    // Books go to the shelf, where they can be read.
    case 'book':
      return 'other';
    default:
      return 'file';
  }
}
