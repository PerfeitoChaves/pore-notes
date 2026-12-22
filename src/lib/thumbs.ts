import { useEffect, useState, type RefObject } from 'react';
import type { ImageSize } from './imageSize';
import { getMediaRecord } from './mediaStore';

/**
 * Small copies of large photos, for lists. Showing a 12-megapixel photo in a
 * two-centimetre square makes the device decode all of it, and a screen full
 * of those stops the scroll. They live in memory only: a copy on disk would
 * outlive the lock of the page the photo came from.
 */

/** Shortest side of a copy; enough for the largest tile on a sharp screen. */
const THUMB_SIDE = 560;
/** Pictures up to this many pixels are quick enough as they are. */
const LARGE_PIXELS = 2_000_000;
/** Each one being made holds the whole photo decoded, so only a few at a time. */
const AT_ONCE = 2;

const made = new Map<string, Promise<string | null>>();
const ready = new Map<string, string | null>();
const waiting: { id: string; size: ImageSize; done: (url: string | null) => void }[] = [];
let working = 0;

const canShrink = (mime: string) => /^image\/(jpe?g|png|webp|avif|bmp)$/.test(mime);

/** Whether a picture needs a small copy to be listed. */
export function isLarge(item: { mime: string }, size: ImageSize | undefined): size is ImageSize {
  return Boolean(size) && canShrink(item.mime) && size!.width * size!.height > LARGE_PIXELS;
}

/** The copy, if it was already made. */
export const thumbOf = (id: string): string | null => ready.get(id) ?? null;

const answers = new Map<string, (thumb: Blob | null) => void>();
let worker: Worker | null | undefined;

/** The worker that shrinks, or null where the app cannot have one. */
function shrinker(): Worker | null {
  if (worker !== undefined) return worker;
  try {
    worker = new Worker(new URL('./thumbs.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }: MessageEvent<{ id: string; thumb: Blob | null }>) => {
      answers.get(data.id)?.(data.thumb);
      answers.delete(data.id);
    };
    worker.onerror = () => {
      worker = null;
      for (const answer of answers.values()) answer(null);
      answers.clear();
    };
  } catch {
    worker = null;
  }
  return worker;
}

async function shrink(id: string, size: ImageSize): Promise<string | null> {
  const record = await getMediaRecord(id);
  const by = shrinker();
  if (!record?.blob || !by) return null;
  const scale = Math.min(1, THUMB_SIDE / Math.min(size.width, size.height));
  const thumb = await new Promise<Blob | null>((done) => {
    answers.set(id, done);
    by.postMessage({
      id,
      blob: record.blob,
      width: Math.max(1, Math.round(size.width * scale)),
      height: Math.max(1, Math.round(size.height * scale)),
    });
  });
  return thumb && URL.createObjectURL(thumb);
}

function next(): void {
  // Last in, first out: after a long scroll, what is on screen comes first.
  while (working < AT_ONCE && waiting.length > 0) {
    const job = waiting.pop()!;
    working += 1;
    shrink(job.id, job.size)
      .catch(() => null)
      .then((url) => {
        ready.set(job.id, url);
        job.done(url);
        working -= 1;
        next();
      });
  }
}

function makeThumb(id: string, size: ImageSize): Promise<string | null> {
  let promise = made.get(id);
  if (!promise) {
    promise = new Promise((done) => waiting.push({ id, size, done }));
    made.set(id, promise);
    next();
  }
  return promise;
}

/** Takes back a copy nobody is waiting for any more, if it was not started. */
function forgetThumb(id: string): void {
  const at = waiting.findIndex((job) => job.id === id);
  if (at < 0) return;
  waiting.splice(at, 1);
  made.delete(id);
}

/** Shared by every tile: tells each one when it comes near the screen, and when it leaves. */
const near = new WeakMap<Element, (isNear: boolean) => void>();
let watcher: IntersectionObserver | null = null;

function watchNear(el: Element, onChange: (isNear: boolean) => void): () => void {
  watcher ??= new IntersectionObserver(
    (entries) => entries.forEach((entry) => near.get(entry.target)?.(entry.isIntersecting)),
    { rootMargin: '300px' },
  );
  near.set(el, onChange);
  watcher.observe(el);
  return () => {
    near.delete(el);
    watcher?.unobserve(el);
  };
}

/** The small copy of a large picture, made once its place on the page is near the screen. */
export function useThumb(
  ref: RefObject<Element | null>,
  item: { id: string; mime: string } | undefined,
  size: ImageSize | undefined,
): { wanted: boolean; url: string | null; failed: boolean } {
  const id = item?.id ?? '';
  const wanted = Boolean(item) && isLarge(item!, size);
  const [, setMade] = useState(0);
  const pending = wanted && !ready.has(id);

  useEffect(() => {
    const el = ref.current;
    if (!pending || !el || !size) return;
    let gone = false;
    const stop = watchNear(el, (isNear) => {
      if (isNear) void makeThumb(id, size).then(() => !gone && setMade((n) => n + 1));
      else forgetThumb(id);
    });
    return () => {
      gone = true;
      stop();
      forgetThumb(id);
    };
  }, [id, pending, ref, size]);

  return { wanted, url: thumbOf(id), failed: ready.get(id) === null };
}
