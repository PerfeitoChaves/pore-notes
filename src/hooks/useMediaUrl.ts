import { useEffect, useState } from 'react';
import { onMediaUpdated } from '../lib/mediaArrival';
import { sanitizeDisplayMediaUrl } from '../lib/mediaSafety';
import { extractMediaId, getMediaBlobUrl } from '../lib/mediaStore';

export function useMediaUrl(
  src: string,
  options?: { expectedMime?: string },
): {
  url: string | null;
  loading: boolean;
  error: boolean;
} {
  const expectedMime = options?.expectedMime;
  const mediaId = extractMediaId(src);
  const directSafe = !mediaId && src ? sanitizeDisplayMediaUrl(src) : null;
  const [resolvedState, setResolvedState] = useState<{
    src: string;
    url: string | null;
    loading: boolean;
    error: boolean;
  }>(() => ({
    src,
    url: mediaId ? null : directSafe,
    loading: Boolean(mediaId),
    error: mediaId ? false : !directSafe,
  }));

  useEffect(() => {
    if (!src) {
      setResolvedState({ src, url: null, loading: false, error: true });
      return;
    }

    if (!mediaId) {
      const safe = sanitizeDisplayMediaUrl(src);
      setResolvedState({ src, url: safe, loading: false, error: !safe });
      return;
    }

    let cancelled = false;
    const load = () => {
      setResolvedState({ src, url: null, loading: true, error: false });
      getMediaBlobUrl(mediaId, expectedMime ? { expectedMime } : undefined).then((resolved) => {
        if (cancelled) return;
        const safe = resolved ? sanitizeDisplayMediaUrl(resolved) : null;
        if (safe) {
          setResolvedState({ src, url: safe, loading: false, error: false });
        } else {
          setResolvedState({ src, url: null, loading: false, error: true });
        }
      });
    };

    const off = onMediaUpdated(src, load);
    load();

    return () => {
      cancelled = true;
      off();
    };
  }, [src, mediaId, expectedMime]);

  const current = resolvedState.src === src;
  return {
    url: current ? resolvedState.url : null,
    loading: current ? resolvedState.loading : Boolean(mediaId),
    error: current ? resolvedState.error : !src,
  };
}
