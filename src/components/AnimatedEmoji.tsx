import { useState } from 'react';
import { bundledEmojiUrl } from '../lib/localMedia';

interface AnimatedEmojiProps {
  code: string;
  fallback: string;
}

/** Sized by CSS: as the text around it, or as the box of the icon slot it is in. */
export function AnimatedEmoji({ code, fallback }: AnimatedEmojiProps) {
  // Whose picture came, or did not. An effect that cleared this for a new code would also run after
  // mounting, and forget a picture that had already come.
  const [last, setLast] = useState({ code: '', came: false });
  const loaded = last.code === code && last.came;
  const errored = last.code === code && !last.came;

  const validCode = /^[0-9a-f_]{1,24}$/i.test(code);
  // The emoji the app offers ship with it; any other code still comes from Google.
  const bundled = validCode ? bundledEmojiUrl(code) : null;
  const base = `https://fonts.gstatic.com/s/e/notoemoji/latest/${code.toLowerCase()}`;

  return (
    <span className="animated-emoji-wrap">
      {(!loaded || errored || !validCode) && (
        <span className="animated-emoji-fallback" title={fallback}>
          {fallback}
        </span>
      )}

      {!errored && validCode && (
        <picture className={`animated-emoji${loaded ? ' animated-emoji--ready' : ''}`}>
          {!bundled && <source srcSet={`${base}/512.webp`} type="image/webp" />}
          <img
            src={bundled ?? `${base}/512.gif`}
            alt={fallback}
            onLoad={() => setLast({ code, came: true })}
            onError={() => setLast({ code, came: false })}
          />
        </picture>
      )}
    </span>
  );
}
