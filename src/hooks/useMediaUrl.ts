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
  const [url, setUrl] = useState<string | null>(() => (mediaId ? null : src || null));
  const [loading, setLoading] = useState<boolean>(() => Boolean(mediaId));
  const [error, setError] = useState<boolean>(() => !src);

  useEffect(() => {
    if (!src) {
      setUrl(null);
      setLoading(false);
      setError(true);
      return;
    }

    if (!mediaId) {
      setUrl(src);
      setLoading(false);
      setError(false);
      return;
    }

    let cancelled = false;
    const load = () => {
      setLoading(true);
      setError(false);
      getMediaBlobUrl(mediaId, expectedMime ? { expectedMime } : undefined).then((resolved) => {
        if (cancelled) return;
        if (resolved) {
          setUrl(resolved);
          setError(false);
        } else {
          setUrl(null);
          setError(true);
        }
        setLoading(false);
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

  return { url, loading, error };
}
