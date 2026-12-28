import type { RefObject } from 'react';
import type { ImageSize } from './imageSize';
import { sanitizeDisplayMediaUrl } from './mediaSafety';
import { getMediaRecord, registerMediaCacheCleaner } from './mediaStore';
import { OnDemand, useOnDemand } from './onDemand';

/**
 * Small copies of large photos, for lists. Showing a 12-megapixel photo in a
 * two-centimetre square makes the device decode all of it, and a screen full
 * of those stops the scroll.
 */

/** Shortest side of a copy; enough for the largest tile on a sharp screen. */
export const THUMB_SIDE = 560;
/** Pictures up to this many pixels are quick enough as they are. */
const LARGE_PIXELS = 2_000_000;

const canShrink = (mime: string) => /^image\/(jpe?g|png|webp|avif|bmp)$/.test(mime);

/** Whether a picture needs a small copy to be listed. */
export function isLarge(item: { mime: string }, size: ImageSize | undefined): size is ImageSize {
  return Boolean(size) && canShrink(item.mime) && size!.width * size!.height > LARGE_PIXELS;
}

const answers = new Map<string, (thumb: Blob | null) => void>();
let worker: Worker | null | undefined;

/** The worker that shrinks, or null where the app cannot have one. */
function shrinker(): Worker | null {
  if (worker !== undefined) return worker;
  try {
    const created = new Worker(new URL('./thumbs.worker.ts', import.meta.url), { type: 'module' });
    worker = created;
    created.onmessage = ({ data }: MessageEvent<{ id: string; thumb: Blob | null }>) => {
      answers.get(data.id)?.(data.thumb);
      answers.delete(data.id);
    };
    created.onerror = () => {
      if (worker === created) worker = null;
      try {
        created.terminate();
      } catch {
        // Ignore termination errors
      }
      for (const answer of answers.values()) answer(null);
      answers.clear();
    };
  } catch {
    worker = null;
  }
  return worker;
}

async function shrink({ id, width, height }: ImageSize & { id: string }): Promise<string | null> {
  const record = await getMediaRecord(id);
  const by = shrinker();
  if (!record?.blob || !by) return null;
  const scale = Math.min(1, THUMB_SIDE / Math.min(width, height));
  const thumb = await new Promise<Blob | null>((done) => {
    answers.set(id, done);
    by.postMessage({
      id,
      blob: record.blob,
      width: Math.max(1, Math.round(width * scale)),
      height: Math.max(1, Math.round(height * scale)),
    });
  });
  return thumb ? sanitizeDisplayMediaUrl(URL.createObjectURL(thumb)) : null;
}

/** Each one being made holds the whole photo decoded, so only a few at a time. */
const thumbs = new OnDemand(shrink, 2, {
  maxReady: 80,
  onEvict: (_id, url) => URL.revokeObjectURL(url),
});
registerMediaCacheCleaner((ids) => thumbs.evict(ids));

/** The copy, if it was already made. */
export const thumbOf = (id: string): string | null => thumbs.get(id) ?? null;

/** The small copy of a large picture, made once its place on the page is near the screen. */
export function useThumb(
  ref: RefObject<Element | null>,
  item: { id: string; mime: string } | undefined,
  size: ImageSize | undefined,
): { wanted: boolean; url: string | null; failed: boolean } {
  const wanted = Boolean(item) && isLarge(item!, size);
  const url = useOnDemand(ref, thumbs, wanted ? { id: item!.id, width: size!.width, height: size!.height } : null);
  return { wanted, url: url ?? null, failed: url === null };
}
