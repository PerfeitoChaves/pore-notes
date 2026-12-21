import { ANIMATED_EMOJIS, CURATED_GIFS } from '../data/mediaCatalog';

const NOTO_URL = /^https:\/\/fonts\.gstatic\.com\/s\/e\/notoemoji\/latest\/([0-9a-f_]+)\/512\.(?:gif|webp)$/i;

// Animated emoji shipped with the app (public/emoji, made by scripts/vendor-emoji.py): every
// code the app offers, small enough for the sizes it draws them at. Others still come from Google.
// Built on first use: this module can load before the catalog's chunk has run.
let bundledEmoji: Set<string> | null = null;
function bundledSet(): Set<string> {
  if (!bundledEmoji) {
    bundledEmoji = new Set<string>([
      ...ANIMATED_EMOJIS.map((item) => item.code),
      ...CURATED_GIFS.map((item) => notoCode(item.url)).filter((code): code is string => Boolean(code)),
    ]);
  }
  return bundledEmoji;
}

function notoCode(url: string): string | null {
  const m = NOTO_URL.exec(url.trim());
  return m ? m[1].toLowerCase() : null;
}

/** The copy shipped with the app of an animated emoji, or null when it is not bundled. */
export function bundledEmojiUrl(code: string): string | null {
  const c = code.toLowerCase();
  return bundledSet().has(c) ? `/emoji/${c}.webp` : null;
}

/**
 * For a Noto animated emoji link (as the GIF picker inserts), the small copy shipped with
 * the app: shown when the full-size one cannot load, such as offline.
 */
export function bundledCopyOf(url: string): string | null {
  const code = notoCode(url);
  return code ? bundledEmojiUrl(code) : null;
}
