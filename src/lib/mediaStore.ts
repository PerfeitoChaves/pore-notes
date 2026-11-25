import type { AttachmentKind } from '../types/note';

const DB_NAME = 'pore.media.v1';
const STORE_NAME = 'files';
const DB_VERSION = 1;

export interface StoredMediaMeta {
  id: string;
  name: string;
  mime: string;
  size: number;
  createdAt: number;
}

export interface StoredMediaRecord extends StoredMediaMeta {
  blob: Blob;
}

const blobUrlCache = new Map<string, string>();
const pendingUrlCache = new Map<string, Promise<string | null>>();
let dbPromise: Promise<IDBDatabase> | null = null;

function openMediaDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;

  dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB indisponível neste navegador.'));
      return;
    }

    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Erro ao abrir banco de mídia.'));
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
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * Persists a binary File or Blob into IndexedDB and returns a stable media reference ID.
 */
export async function saveMediaFile(
  file: File | Blob,
  customName?: string,
): Promise<StoredMediaMeta> {
  const db = await openMediaDb();
  const id = `media_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  const name = customName ?? (file instanceof File && file.name ? file.name : 'arquivo');
  const mime = file.type || inferMimeFromFilename(name);
  const record: StoredMediaRecord = {
    id,
    name,
    mime,
    size: file.size,
    createdAt: Date.now(),
    blob: file,
  };

  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    store.put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Falha ao salvar mídia.'));
  });

  // Warm cache immediately
  blobUrlCache.set(id, URL.createObjectURL(file));

  return {
    id: record.id,
    name: record.name,
    mime: record.mime,
    size: record.size,
    createdAt: record.createdAt,
  };
}

/**
 * Reads a complete media record (metadata + Blob) from IndexedDB.
 */
export async function getMediaRecord(id: string): Promise<StoredMediaRecord | null> {
  try {
    const db = await openMediaDb();
    return await new Promise<StoredMediaRecord | null>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(id);
      req.onsuccess = () => resolve((req.result as StoredMediaRecord | undefined) ?? null);
      req.onerror = () => reject(req.error ?? new Error('Erro ao ler mídia.'));
    });
  } catch {
    return null;
  }
}

/**
 * Resolves a media ID into a cached object URL for rendering in img/audio/video/iframe.
 */
export async function getMediaBlobUrl(id: string): Promise<string | null> {
  const cached = blobUrlCache.get(id);
  if (cached) return cached;

  const inflight = pendingUrlCache.get(id);
  if (inflight) return inflight;

  const promise = getMediaRecord(id)
    .then((record) => {
      if (!record?.blob) return null;
      const objUrl = URL.createObjectURL(record.blob);
      blobUrlCache.set(id, objUrl);
      return objUrl;
    })
    .finally(() => {
      pendingUrlCache.delete(id);
    });

  pendingUrlCache.set(id, promise);
  return promise;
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
 * Triggers browser download for either a local IndexedDB media:<id> or remote/data URL.
 */
export async function downloadMediaSrc(src: string, filename: string): Promise<void> {
  const mediaId = extractMediaId(src);
  let href = src;
  let shouldRevoke = false;

  if (mediaId) {
    const record = await getMediaRecord(mediaId);
    if (!record) return;
    href = URL.createObjectURL(record.blob);
    shouldRevoke = true;
  }

  const link = document.createElement('a');
  link.href = href;
  link.download = filename || 'arquivo';
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);

  if (shouldRevoke) {
    window.setTimeout(() => URL.revokeObjectURL(href), 1500);
  }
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
