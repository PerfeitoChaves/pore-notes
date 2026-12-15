import { useEffect, useState } from 'react';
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
  const [resolvedState, setResolvedState] = useState<{
    src: string;
    url: string | null;
    loading: boolean;
    error: boolean;
  }>(() => ({
    src,
    url: mediaId ? null : src || null,
    loading: Boolean(mediaId),
    error: !src,
  }));

  useEffect(() => {
    if (!src) {
      setResolvedState({ src, url: null, loading: false, error: true });
      return;
    }

    if (!mediaId) {
      setResolvedState({ src, url: src, loading: false, error: false });
      return;
    }

    let cancelled = false;
    const load = () => {
      setResolvedState({ src, url: null, loading: true, error: false });
      getMediaBlobUrl(mediaId, expectedMime ? { expectedMime } : undefined).then((resolved) => {
        if (cancelled) return;
        if (resolved) {
          setResolvedState({ src, url: resolved, loading: false, error: false });
        } else {
          setResolvedState({ src, url: null, loading: false, error: true });
        }
      });
    };

    load();

    const onMediaUpdated = (evt: Event) => {
      const detail = (evt as CustomEvent<{ ids?: string[] }>).detail;
      if (!detail?.ids || detail.ids.includes(mediaId)) {
        load();
      }
    };
    window.addEventListener('pore:media-updated', onMediaUpdated);

    return () => {
      cancelled = true;
      window.removeEventListener('pore:media-updated', onMediaUpdated);
    };
  }, [src, mediaId, expectedMime]);

  const current = resolvedState.src === src;
  return {
    url: current ? resolvedState.url : null,
    loading: current ? resolvedState.loading : Boolean(mediaId),
    error: current ? resolvedState.error : !src,
  };
}
