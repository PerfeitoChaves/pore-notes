import { useEffect, useState } from 'react';
import { extractMediaId, getMediaBlobUrl } from '../lib/mediaStore';

export function useMediaUrl(src: string): {
  url: string | null;
  loading: boolean;
  error: boolean;
} {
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
    setLoading(true);
    setError(false);

    getMediaBlobUrl(mediaId).then((resolved) => {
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

    return () => {
      cancelled = true;
    };
  }, [src, mediaId]);

  return { url, loading, error };
}
