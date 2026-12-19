import { useEffect, useState } from 'react';
import { bundledEmojiUrl } from '../lib/localMedia';

interface AnimatedEmojiProps {
  code: string;
  fallback: string;
  size?: number;
}

export function AnimatedEmoji({ code, fallback, size = 22 }: AnimatedEmojiProps) {
  const [loaded, setLoaded] = useState(false);
  const [errored, setErrored] = useState(false);

  useEffect(() => {
    setLoaded(false);
    setErrored(false);
  }, [code]);

  const validCode = /^[0-9a-f_]{1,24}$/i.test(code);
  // The emoji the app offers ship with it; any other code still comes from Google.
  const bundled = validCode ? bundledEmojiUrl(code) : null;
  const base = `https://fonts.gstatic.com/s/e/notoemoji/latest/${code.toLowerCase()}`;

  return (
    <span className="animated-emoji-wrap" style={{ width: size, height: size }}>
      {(!loaded || errored || !validCode) && (
        <span
          className="animated-emoji-fallback"
          style={{ fontSize: `${Math.round(size * 0.84)}px` }}
          title={fallback}
        >
          {fallback}
        </span>
      )}

      {!errored && validCode && (
        <picture
          className={`animated-emoji${loaded ? ' animated-emoji--ready' : ''}`}
          style={{ width: size, height: size }}
        >
          {!bundled && <source srcSet={`${base}/512.webp`} type="image/webp" />}
          <img
            src={bundled ?? `${base}/512.gif`}
            alt={fallback}
            width={size}
            height={size}
            onLoad={() => setLoaded(true)}
            onError={() => setErrored(true)}
          />
        </picture>
      )}
    </span>
  );
}
