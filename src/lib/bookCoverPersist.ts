import { fetchCoverImageBlob, normalizeCoverUrl } from './bookSearch';
import { saveMediaFile } from './mediaStore';

const MAX_COVER_BYTES = 15 * 1024 * 1024;

function sanitizeCoverName(titleHint: string): string {
  const base = titleHint
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/gi, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return `capa-${base || 'livro'}`;
}

/**
 * Tries to download an external cover image as a CORS Blob and save it in
 * IndexedDB (`media:<id>`) for offline-first persistence. Falls back to the
 * normalized HTTPS URL if the image host blocks CORS blob reads.
 */
export async function persistRemoteCover(
  url: string,
  titleHint: string,
  ownerNoteId?: string,
  signal?: AbortSignal,
): Promise<string> {
  const normalized = normalizeCoverUrl(url);
  if (!normalized) return '';
  if (normalized.startsWith('media:')) return normalized;

  const blob = await fetchCoverImageBlob(normalized, signal);
  if (blob) {
    try {
      const saved = await saveMediaFile(blob, sanitizeCoverName(titleHint), ownerNoteId);
      return `media:${saved.id}`;
    } catch {
      return normalized;
    }
  }
  return normalized;
}

/** Validates and stores a user-picked cover image file in IndexedDB (`media:<id>`). */
export async function persistUploadedCover(
  file: File,
  titleHint: string,
  ownerNoteId?: string,
): Promise<string> {
  const isImage =
    file.type.startsWith('image/') ||
    /\.(png|jpe?g|webp|gif|svg|bmp|avif)$/i.test(file.name);
  if (!isImage) {
    throw new Error('Escolha uma imagem válida (PNG, JPG, WebP ou SVG).');
  }
  if (file.size > MAX_COVER_BYTES) {
    throw new Error('A imagem da capa passa do limite de 15 MB.');
  }
  const saved = await saveMediaFile(file, sanitizeCoverName(titleHint || file.name), ownerNoteId);
  return `media:${saved.id}`;
}
