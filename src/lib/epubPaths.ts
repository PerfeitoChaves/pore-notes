/**
 * Path helpers for files inside an EPUB (a zip). Kept apart from the DOM-based
 * parser so they can be tested in Node.
 */

/** Folder of a path inside the zip, with a trailing slash ('' at the root). */
export function zipDirname(path: string): string {
  const i = path.lastIndexOf('/');
  return i >= 0 ? path.slice(0, i + 1) : '';
}

/** Splits `chapter.xhtml#note-3` into the path and the fragment. */
export function splitFragment(href: string): { path: string; fragment: string } {
  const i = href.indexOf('#');
  return i >= 0
    ? { path: href.slice(0, i), fragment: href.slice(i + 1) }
    : { path: href, fragment: '' };
}

/** True for links that leave the book (web, mail, phone, data). */
export function isExternalHref(href: string): boolean {
  return /^([a-z][a-z0-9+.-]*:|\/\/)/i.test(href.trim());
}

/**
 * Resolves `href`, written inside the file at `fromPath`, to a path in the zip.
 * Handles `./`, `../`, percent-encoding, a leading `/` and drops query and
 * fragment. Returns '' for external links.
 */
export function resolveZipPath(fromPath: string, href: string): string {
  const raw = href.trim();
  if (!raw || isExternalHref(raw)) return '';
  let clean = splitFragment(raw).path;
  const q = clean.indexOf('?');
  if (q >= 0) clean = clean.slice(0, q);
  if (!clean) return fromPath;
  try {
    clean = decodeURIComponent(clean);
  } catch {
    // keep the raw text when it is not valid percent-encoding
  }
  const joined = clean.startsWith('/') ? clean.slice(1) : zipDirname(fromPath) + clean;
  const out: string[] = [];
  for (const part of joined.split('/')) {
    if (part === '' || part === '.') continue;
    if (part === '..') out.pop();
    else out.push(part);
  }
  return out.join('/');
}

/** Finds a zip entry ignoring case, which some EPUB tools get wrong. */
export function findZipKey(files: Record<string, unknown>, path: string): string | null {
  if (Object.prototype.hasOwnProperty.call(files, path)) return path;
  const lower = path.toLowerCase();
  for (const key of Object.keys(files)) {
    if (key.toLowerCase() === lower) return key;
  }
  return null;
}

const MIME_BY_EXT: Record<string, string> = {
  xhtml: 'application/xhtml+xml',
  html: 'text/html',
  htm: 'text/html',
  css: 'text/css',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  gif: 'image/gif',
  webp: 'image/webp',
  svg: 'image/svg+xml',
  avif: 'image/avif',
  ttf: 'font/ttf',
  otf: 'font/otf',
  woff: 'font/woff',
  woff2: 'font/woff2',
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  mp4: 'video/mp4',
  ncx: 'application/x-dtbncx+xml',
};

export function mimeFromPath(path: string): string {
  const ext = path.split('.').pop()?.toLowerCase() ?? '';
  return MIME_BY_EXT[ext] ?? 'application/octet-stream';
}
