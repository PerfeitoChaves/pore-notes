import { strFromU8, unzipSync, type Unzipped } from 'fflate';
import {
  findZipKey,
  isExternalHref,
  mimeFromPath,
  resolveZipPath,
  splitFragment,
} from './epubPaths.ts';
import { anchorFractions } from './bookSections.ts';

/**
 * Reads an EPUB (2 or 3) in the browser: the package (metadata, manifest,
 * reading order), the table of contents, the cover, and each chapter rebuilt
 * as a standalone HTML document whose images, styles and fonts point at blob
 * URLs. Nothing is sent anywhere; the book never leaves the device.
 */

export interface EpubSpineItem {
  path: string;
  mediaType: string;
  linear: boolean;
  /** Uncompressed size of the chapter file; used to weight progress. */
  size: number;
}

export interface EpubTocEntry {
  label: string;
  path: string;
  fragment: string;
  spineIndex: number;
  depth: number;
}

/** Where a page of the printed edition begins. */
export interface EpubPageMark {
  number: number;
  spineIndex: number;
  fragment: string;
}

export interface EpubBook {
  title: string;
  author: string;
  language: string;
  rtl: boolean;
  spine: EpubSpineItem[];
  /** Flattened table of contents, in reading order, with nesting depth. */
  toc: EpubTocEntry[];
  /** The printed edition's pages, when the file lists them. */
  pages: EpubPageMark[];
  coverPath: string | null;
  files: Unzipped;
  mediaTypes: Map<string, string>;
}

export class EpubError extends Error {}

const MAX_COMPRESSED = 300 * 1024 * 1024;
const MAX_UNCOMPRESSED = 600 * 1024 * 1024;
const MAX_ENTRIES = 20_000;

/**
 * Synchronous unzip on purpose: fflate's async version starts blob-URL
 * workers, which the app's content security policy (worker-src 'self')
 * refuses. A book unzips in tens of milliseconds; callers yield a frame first
 * so the loading state paints.
 */
function unzipBook(bytes: Uint8Array): Unzipped {
  if (bytes.byteLength > MAX_COMPRESSED) {
    throw new EpubError('O arquivo passa de 300 MB, o limite para leitura.');
  }
  let entries = 0;
  let total = 0;
  const files = unzipSync(bytes, {
    filter(file) {
      if (file.compression !== 0 && file.compression !== 8) {
        throw new EpubError('Formato de compressão não suportado no arquivo EPUB.');
      }
      entries += 1;
      total += Math.max(file.originalSize ?? 0, file.size ?? 0);
      if (entries > MAX_ENTRIES || total > MAX_UNCOMPRESSED) {
        throw new EpubError('O arquivo é grande demais para abrir com segurança.');
      }
      return !file.name.endsWith('/');
    },
  });
  let actualTotal = 0;
  for (const buf of Object.values(files)) {
    actualTotal += buf.byteLength;
    if (actualTotal > MAX_UNCOMPRESSED) {
      throw new EpubError('O arquivo é grande demais para abrir com segurança.');
    }
  }
  return files;
}

const nextFrame = () =>
  new Promise<void>((resolve) => {
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => resolve());
    else setTimeout(resolve, 0);
  });

function parseXml(text: string, type: DOMParserSupportedType = 'application/xml'): Document {
  const doc = new DOMParser().parseFromString(text, type);
  if (doc.getElementsByTagName('parsererror').length > 0 && type !== 'text/html') {
    // Many books ship slightly broken XHTML; the HTML parser forgives it.
    return new DOMParser().parseFromString(text, 'text/html');
  }
  return doc;
}

/** Elements by local name, ignoring namespace prefixes (dc:title, opf:meta…). */
function byLocalName(root: Document | Element, name: string): Element[] {
  return Array.from(root.getElementsByTagName('*')).filter((el) => el.localName === name);
}

function firstText(root: Document | Element, name: string): string {
  return byLocalName(root, name)[0]?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
}

function decodeText(bytes: Uint8Array): string {
  return strFromU8(bytes).replace(/^\uFEFF/, '');
}

export async function openEpub(source: Blob | ArrayBuffer): Promise<EpubBook> {
  const buffer = source instanceof Blob ? await source.arrayBuffer() : source;
  let files: Unzipped;
  try {
    await nextFrame();
    files = unzipBook(new Uint8Array(buffer));
  } catch (err) {
    if (err instanceof EpubError) throw err;
    throw new EpubError('Este arquivo não é um EPUB válido (não abre como zip).');
  }

  const read = (path: string): string | null => {
    const key = findZipKey(files, path);
    return key ? decodeText(files[key]) : null;
  };

  const containerXml = read('META-INF/container.xml');
  if (!containerXml) throw new EpubError('Este arquivo não é um EPUB (falta o container.xml).');
  const rootfile = byLocalName(parseXml(containerXml), 'rootfile')[0];
  const opfPath = rootfile?.getAttribute('full-path') ?? '';
  const opfText = opfPath ? read(opfPath) : null;
  if (!opfText) throw new EpubError('O EPUB não tem o arquivo de pacote (OPF).');

  const encryption = read('META-INF/encryption.xml');
  if (encryption && /<(\w+:)?EncryptedData/.test(encryption) && !/obfuscation/i.test(encryption)) {
    throw new EpubError(
      'Este livro está protegido por DRM. Envie uma versão sem DRM para ler aqui.',
    );
  }

  const opf = parseXml(opfText);
  const title = firstText(opf, 'title');
  const creators = byLocalName(opf, 'creator')
    .map((el) => el.textContent?.replace(/\s+/g, ' ').trim() ?? '')
    .filter(Boolean);
  const language = firstText(opf, 'language');

  // Manifest: id -> path, media type and properties.
  const manifest = new Map<string, { path: string; mediaType: string; props: string }>();
  const mediaTypes = new Map<string, string>();
  for (const item of byLocalName(opf, 'item')) {
    const id = item.getAttribute('id') ?? '';
    const href = item.getAttribute('href') ?? '';
    if (!id || !href) continue;
    const path = resolveZipPath(opfPath, href);
    const key = findZipKey(files, path) ?? path;
    const mediaType = item.getAttribute('media-type') || mimeFromPath(path);
    manifest.set(id, { path: key, mediaType, props: item.getAttribute('properties') ?? '' });
    mediaTypes.set(key, mediaType);
  }

  // Reading order.
  const spineEl = byLocalName(opf, 'spine')[0];
  const spine: EpubSpineItem[] = [];
  for (const ref of byLocalName(opf, 'itemref')) {
    const entry = manifest.get(ref.getAttribute('idref') ?? '');
    if (!entry || !Object.prototype.hasOwnProperty.call(files, entry.path)) continue;
    if (!/html|xml/i.test(entry.mediaType)) continue;
    spine.push({
      path: entry.path,
      mediaType: entry.mediaType,
      linear: ref.getAttribute('linear') !== 'no',
      size: files[entry.path].byteLength,
    });
  }
  if (spine.length === 0) throw new EpubError('O EPUB não tem capítulos para ler.');
  const rtl = spineEl?.getAttribute('page-progression-direction') === 'rtl';

  const spineIndexOf = new Map(spine.map((s, i) => [s.path.toLowerCase(), i]));
  const toSpineIndex = (path: string) => spineIndexOf.get(path.toLowerCase()) ?? -1;

  // Cover: EPUB 3 property, then EPUB 2 <meta name="cover">, then a guess.
  let coverPath: string | null = null;
  for (const entry of manifest.values()) {
    if (/\bcover-image\b/.test(entry.props)) coverPath = entry.path;
  }
  if (!coverPath) {
    const coverMeta = byLocalName(opf, 'meta').find((m) => m.getAttribute('name') === 'cover');
    const id = coverMeta?.getAttribute('content') ?? '';
    const entry = manifest.get(id);
    if (entry && entry.mediaType.startsWith('image/')) coverPath = entry.path;
  }
  if (!coverPath) {
    for (const [id, entry] of manifest) {
      if (entry.mediaType.startsWith('image/') && /cover/i.test(`${id} ${entry.path}`)) {
        coverPath = entry.path;
        break;
      }
    }
  }
  if (coverPath && !files[coverPath]) coverPath = null;

  // Table of contents: EPUB 3 nav document, else the EPUB 2 NCX.
  const toc: EpubTocEntry[] = [];
  const pages: EpubPageMark[] = [];
  const addPage = (label: string, from: string, href: string) => {
    const spineIndex = href ? toSpineIndex(resolveZipPath(from, href)) : -1;
    // Front matter counted in roman numerals stays out: it would start the count twice.
    if (spineIndex >= 0 && /^\d+$/.test(label)) {
      pages.push({ number: Number(label), spineIndex, fragment: splitFragment(href).fragment });
    }
  };
  const navEntry = Array.from(manifest.values()).find((e) => /\bnav\b/.test(e.props));
  const navText = navEntry ? read(navEntry.path) : null;
  if (navEntry && navText) {
    const navDoc = parseXml(navText, 'application/xhtml+xml');
    const navs = byLocalName(navDoc, 'nav');
    const typeOf = (n: Element) =>
      n.getAttribute('epub:type') ?? n.getAttributeNS('http://www.idpf.org/2007/ops', 'type') ?? '';
    const tocNav = navs.find((n) => /\btoc\b/.test(typeOf(n))) ?? navs[0];
    const pageNav = navs.find((n) => /\bpage-list\b/.test(typeOf(n)));
    for (const a of pageNav ? byLocalName(pageNav, 'a') : []) {
      addPage(a.textContent?.trim() ?? '', navEntry.path, a.getAttribute('href') ?? '');
    }
    const walk = (list: Element, depth: number) => {
      for (const li of Array.from(list.children).filter((c) => c.localName === 'li')) {
        const a = Array.from(li.children).find((c) => c.localName === 'a' || c.localName === 'span');
        const href = a?.getAttribute('href') ?? '';
        const label = a?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
        if (a && label) {
          const path = href ? resolveZipPath(navEntry.path, href) : '';
          const spineIndex = path ? toSpineIndex(path) : -1;
          toc.push({
            label,
            path,
            fragment: splitFragment(href).fragment,
            spineIndex,
            depth,
          });
        }
        const sub = Array.from(li.children).find((c) => c.localName === 'ol' || c.localName === 'ul');
        if (sub) walk(sub, depth + 1);
      }
    };
    const rootList = tocNav
      ? Array.from(tocNav.children).find((c) => c.localName === 'ol' || c.localName === 'ul')
      : undefined;
    if (rootList) walk(rootList, 0);
  }
  if (toc.length === 0 || pages.length === 0) {
    const ncxId = spineEl?.getAttribute('toc') ?? '';
    const ncxEntry =
      manifest.get(ncxId) ??
      Array.from(manifest.values()).find((e) => e.mediaType === 'application/x-dtbncx+xml');
    const ncxText = ncxEntry ? read(ncxEntry.path) : null;
    if (ncxEntry && ncxText) {
      const ncx = parseXml(ncxText);
      const navMap = byLocalName(ncx, 'navMap')[0];
      const walk = (parent: Element, depth: number) => {
        for (const point of Array.from(parent.children).filter((c) => c.localName === 'navPoint')) {
          const label = firstText(
            Array.from(point.children).find((c) => c.localName === 'navLabel') ?? point,
            'text',
          );
          const content = Array.from(point.children).find((c) => c.localName === 'content');
          const src = content?.getAttribute('src') ?? '';
          const path = src ? resolveZipPath(ncxEntry.path, src) : '';
          if (label) {
            toc.push({
              label,
              path,
              fragment: splitFragment(src).fragment,
              spineIndex: path ? toSpineIndex(path) : -1,
              depth,
            });
          }
          walk(point, depth + 1);
        }
      };
      if (navMap && toc.length === 0) walk(navMap, 0);
      if (pages.length === 0) {
        for (const target of byLocalName(ncx, 'pageTarget')) {
          const src = byLocalName(target, 'content')[0]?.getAttribute('src') ?? '';
          addPage(firstText(target, 'text'), ncxEntry.path, src);
        }
      }
    }
  }
  // Entries pointing outside the reading order cannot be opened.
  const usableToc = toc.filter((t) => t.spineIndex >= 0);

  return {
    title: title || '',
    author: creators.join(', '),
    language,
    rtl,
    spine,
    toc: usableToc,
    pages,
    coverPath,
    files,
    mediaTypes,
  };
}

export function getEpubFileBytes(book: EpubBook, path: string): Uint8Array | null {
  const key = findZipKey(book.files, path);
  return key ? book.files[key] : null;
}

/**
 * Books ask for new pages with the print properties, which do nothing here:
 * the reader's pages are columns.
 */
export function pageBreaksToColumns(css: string): string {
  return css.replace(
    /(^|[\s;{"])(?:-webkit-column-|page-)?break-(before|after)(\s*:\s*)(?:always|page|left|right|recto|verso)\b/gi,
    '$1break-$2$3column',
  );
}

interface Fractions {
  /** Where each entry of the contents starts inside its chapter file (0 … 1). */
  toc: number[];
  pages: number[];
}
const fractionCache = new WeakMap<EpubBook, Fractions>();

/** Finds the places the contents and the page list point to, reading each file once. */
export function bookFractions(book: EpubBook): Fractions {
  const cached = fractionCache.get(book);
  if (cached) return cached;
  const ids = new Map<number, Set<string>>();
  for (const { spineIndex, fragment } of [...book.toc, ...book.pages]) {
    if (!fragment) continue;
    const set = ids.get(spineIndex);
    if (set) set.add(fragment);
    else ids.set(spineIndex, new Set([fragment]));
  }
  const found = new Map<number, Map<string, number>>();
  for (const [index, wanted] of ids) {
    const bytes = getEpubFileBytes(book, book.spine[index]?.path ?? '');
    if (bytes) found.set(index, anchorFractions(decodeText(bytes), wanted));
  }
  const at = (e: { spineIndex: number; fragment: string }) => found.get(e.spineIndex)?.get(e.fragment) ?? 0;
  const out = { toc: book.toc.map(at), pages: book.pages.map(at) };
  fractionCache.set(book, out);
  return out;
}

/**
 * Hands out blob URLs for files inside the book, one per file, and frees them
 * all at once when the book is closed.
 */
export class EpubResources {
  private urls = new Map<string, string>();
  private cssCache = new Map<string, string>();
  private book: EpubBook;
  constructor(book: EpubBook) {
    this.book = book;
  }

  url(path: string): string | null {
    const key = findZipKey(this.book.files, path);
    if (!key) return null;
    const cached = this.urls.get(key);
    if (cached) return cached;
    const type = this.book.mediaTypes.get(key) || mimeFromPath(key);
    const bytes = this.book.files[key];
    const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type }));
    this.urls.set(key, url);
    return url;
  }

  /** A stylesheet's text with its url(...) and @import pointing at blob URLs. */
  css(path: string, depth = 0, visiting: Set<string> = new Set()): string {
    const key = findZipKey(this.book.files, path);
    if (!key || visiting.has(key)) return '';
    const cached = this.cssCache.get(key);
    if (cached !== undefined) return cached;
    visiting.add(key);
    try {
      const text = decodeText(this.book.files[key]);
      const out = this.rewriteCss(text, key, depth, visiting);
      this.cssCache.set(key, out);
      return out;
    } finally {
      visiting.delete(key);
    }
  }

  rewriteCss(text: string, fromPath: string, depth = 0, visiting: Set<string> = new Set()): string {
    let out = pageBreaksToColumns(text).replace(/@import\s+(?:url\()?\s*['"]?([^'")]+)['"]?\s*\)?\s*([^;]*);/gi, (_m, href: string) => {
      if (depth > 3 || isExternalHref(href)) return '';
      return this.css(resolveZipPath(fromPath, href), depth + 1, visiting);
    });
    out = out.replace(/url\(\s*(['"]?)([^'")]+)\1\s*\)/gi, (m, _q: string, href: string) => {
      if (href.startsWith('data:') || href.startsWith('#')) return m;
      if (isExternalHref(href)) return 'url("")';
      const url = this.url(resolveZipPath(fromPath, href));
      return url ? `url("${url}")` : 'url("")';
    });
    return out;
  }

  dispose(): void {
    for (const url of this.urls.values()) URL.revokeObjectURL(url);
    this.urls.clear();
    this.cssCache.clear();
  }
}

export interface ChapterHtml {
  /** The document head content: the book's own styles, already rewritten. */
  bookStyles: string;
  /** The chapter body, serialized. */
  body: string;
  bodyAttrs: Record<string, string>;
  htmlAttrs: Record<string, string>;
}

const XLINK = 'http://www.w3.org/1999/xlink';

/** The sibling before `el`, passing over comments and white space; null when it opens its parent. */
function siblingBefore(el: Element): Node | null {
  let node = el.previousSibling;
  while (node && node.nodeType !== 1 && !(node.nodeType === 3 && (node.nodeValue ?? '').trim())) {
    node = node.previousSibling;
  }
  return node;
}

/** Under this many characters of text apiece, chapters keep sharing pages. */
const MIN_CHAPTER_TEXT = 600;

/**
 * Marks where the chapters inside one file begin, so each opens on a page of
 * its own. The contents may point at a title that has its number in a heading
 * above it, or at an empty anchor: the new page starts at the first of them.
 */
function markChapterStarts(body: Element, ids: readonly string[]): void {
  if (ids.length === 0) return;
  if ((body.textContent ?? '').length / ids.length < MIN_CHAPTER_TEXT) return;
  const wanted = new Set(ids);
  const targets = Array.from(body.getElementsByTagName('*')).filter(
    (el) => wanted.has(el.getAttribute('id') ?? '') || (el.localName === 'a' && wanted.has(el.getAttribute('name') ?? '')),
  );
  for (const target of targets) {
    let el = target;
    while (el !== body && !BLOCK_TAGS.has(el.localName.toLowerCase()) && el.parentElement) el = el.parentElement;
    const joined: Element[] = [];
    let opens = false;
    for (let step = 0; step < 24 && el !== body; step++) {
      const before = siblingBefore(el);
      if (!before) {
        const parent: Element | null = el.parentElement;
        if (!parent || parent === body) {
          // Nothing comes before it in the file: it is on a new page already.
          opens = true;
          break;
        }
        joined.push(el);
        el = parent;
        continue;
      }
      if (before.nodeType !== 1) break;
      const above = before as Element;
      const name = above.localName.toLowerCase();
      if (name === 'hr') {
        // A rule between chapters is what the new page replaces.
        above.setAttribute('data-pore-gap', '');
        break;
      }
      const empty = !(above.textContent ?? '').trim() && !above.querySelector('img, svg, video');
      if (!/^h[1-6]$/.test(name) && !(empty && name !== 'img' && name !== 'svg')) break;
      joined.push(el);
      el = above;
    }
    if (opens || el === body) continue;
    for (const part of joined) part.setAttribute('data-pore-joined', '');
    el.removeAttribute('data-pore-joined');
    el.setAttribute('data-pore-start', '');
  }
}

/**
 * Rebuilds a chapter so it can be shown in a sandboxed iframe: scripts and
 * event handlers removed, images, media, fonts and styles pointed at blob URLs,
 * links inside the book marked so the reader can follow them.
 */
export function buildChapter(
  book: EpubBook,
  res: EpubResources,
  spineIndex: number,
  /** Ids of the elements where this file's chapters begin. */
  chapterIds: readonly string[] = [],
): ChapterHtml {
  const item = book.spine[spineIndex];
  const bytes = item ? getEpubFileBytes(book, item.path) : null;
  if (!item || !bytes) return { bookStyles: '', body: '', bodyAttrs: {}, htmlAttrs: {} };
  const isHtml = /text\/html/i.test(item.mediaType);
  const doc = parseXml(decodeText(bytes), isHtml ? 'text/html' : 'application/xhtml+xml');
  const from = item.path;

  for (const el of Array.from(doc.querySelectorAll('script, iframe, object, embed, base, meta[http-equiv], form'))) {
    el.remove();
  }

  const styles: string[] = [];
  for (const el of Array.from(doc.querySelectorAll('link, style'))) {
    if (el.localName === 'link') {
      const rel = (el.getAttribute('rel') ?? '').toLowerCase();
      const href = el.getAttribute('href') ?? '';
      if (rel.includes('stylesheet') && href && !isExternalHref(href)) {
        styles.push(res.css(resolveZipPath(from, href)));
      }
    } else if (el.closest('svg')) {
      el.textContent = res.rewriteCss(el.textContent ?? '', from);
    } else {
      styles.push(res.rewriteCss(el.textContent ?? '', from));
    }
    if (!el.closest('svg')) el.remove();
  }

  const body = doc.body ?? byLocalName(doc, 'body')[0];
  if (!body) return { bookStyles: styles.join('\n'), body: '', bodyAttrs: {}, htmlAttrs: {} };

  for (const el of Array.from(body.getElementsByTagName('*'))) {
    for (const attr of Array.from(el.attributes)) {
      if (/^(on|data-pore-)/i.test(attr.name)) el.removeAttribute(attr.name);
    }
    const style = el.getAttribute('style');
    if (style && /url\(|break-/i.test(style)) el.setAttribute('style', res.rewriteCss(style, from));

    for (const name of ['src', 'poster']) {
      const v = el.getAttribute(name);
      if (v == null) continue;
      if (isExternalHref(v) && !v.startsWith('data:')) {
        el.removeAttribute(name);
        continue;
      }
      if (v.startsWith('data:')) continue;
      const url = res.url(resolveZipPath(from, v));
      if (url) el.setAttribute(name, url);
      else el.removeAttribute(name);
    }
    if (el.hasAttribute('srcset')) el.removeAttribute('srcset');

    // SVG <image href> / <image xlink:href>, common on cover pages.
    if (el.localName === 'image' || el.localName === 'use') {
      const v = el.getAttributeNS(XLINK, 'href') ?? el.getAttribute('href');
      if (v && !v.startsWith('#') && !v.startsWith('data:')) {
        const url = isExternalHref(v) ? null : res.url(resolveZipPath(from, v));
        if (url) {
          el.setAttributeNS(XLINK, 'xlink:href', url);
          el.setAttribute('href', url);
        } else {
          el.removeAttributeNS(XLINK, 'href');
          el.removeAttribute('href');
        }
      }
    }

    if (el.localName === 'a') {
      const href = el.getAttribute('href') ?? el.getAttributeNS(XLINK, 'href');
      if (!href) continue;
      if (/^(https?|mailto):/i.test(href)) {
        el.setAttribute('data-pore-external', href);
      } else if (href.startsWith('#')) {
        el.setAttribute('data-pore-href', `${from}${href}`);
      } else if (!isExternalHref(href)) {
        const target = resolveZipPath(from, href);
        const frag = splitFragment(href).fragment;
        el.setAttribute('data-pore-href', frag ? `${target}#${frag}` : target);
      }
      el.setAttribute('href', '#');
    }
  }

  markChapterStarts(body, chapterIds);

  const serializer = new XMLSerializer();
  const isXml = !isHtml && doc.documentElement.namespaceURI === 'http://www.w3.org/1999/xhtml';
  const bodyHtml = isXml
    ? Array.from(body.childNodes)
        .map((n) => serializer.serializeToString(n))
        .join('')
        // The XHTML namespace on each top-level node is noise in an HTML document.
        .replace(/ xmlns="http:\/\/www\.w3\.org\/1999\/xhtml"/g, '')
    : body.innerHTML;

  const attrs = (el: Element | null) => {
    const out: Record<string, string> = {};
    if (!el) return out;
    for (const a of Array.from(el.attributes)) {
      if (/^(class|id|dir|lang|xml:lang)$/i.test(a.name)) out[a.name === 'xml:lang' ? 'lang' : a.name] = a.value;
    }
    return out;
  };

  const bodyAttrs = attrs(body);
  const htmlAttrs = attrs(doc.documentElement);
  // Without a language the browser does not hyphenate; the book as a whole states one.
  if (!htmlAttrs.lang && !bodyAttrs.lang && book.language) htmlAttrs.lang = book.language;
  // A cover or a plate: one picture and not a word. It gets the whole page.
  if (!(body.textContent ?? '').trim() && body.querySelectorAll('img, image').length === 1) {
    bodyAttrs.class = `${bodyAttrs.class ?? ''} pore-picture`.trim();
  }

  return { bookStyles: styles.join('\n'), body: bodyHtml, bodyAttrs, htmlAttrs };
}

/** Plain text of a chapter, for search. */
export function chapterText(book: EpubBook, spineIndex: number): string {
  const item = book.spine[spineIndex];
  const bytes = item ? getEpubFileBytes(book, item.path) : null;
  if (!item || !bytes) return '';
  const doc = parseXml(
    decodeText(bytes),
    /text\/html/i.test(item.mediaType) ? 'text/html' : 'application/xhtml+xml',
  );
  for (const el of Array.from(doc.querySelectorAll('script, style, iframe, object, embed'))) el.remove();
  const body = doc.body ?? byLocalName(doc, 'body')[0];
  return body ? collectText(body).text : '';
}

const BLOCK_TAGS = new Set([
  'address', 'article', 'aside', 'blockquote', 'body', 'dd', 'div', 'dl', 'dt', 'figcaption', 'figure',
  'footer', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'header', 'hr', 'li', 'main', 'nav', 'ol', 'p', 'pre',
  'section', 'table', 'td', 'th', 'tr', 'ul',
]);

/** The block a piece of text is laid out in. */
export function blockOf(node: Node): Element | null {
  for (let el = node.parentElement; el; el = el.parentElement) {
    if (BLOCK_TAGS.has(el.localName.toLowerCase())) return el;
  }
  return null;
}

/**
 * A chapter's text with a line break wherever a new block starts, so words of
 * neighbouring paragraphs never run together. `starts[i]` is where text node
 * `nodes[i]` begins in `text`. The search panel and the page both read text
 * this way, so they count the same occurrences of a query.
 */
export function collectText(root: Element): { text: string; nodes: Text[]; starts: number[] } {
  // Style and script text is not part of what is read (and the search panel's
  // copy of the chapter has none), so it must not shift the offsets. Neither may
  // the links to the next chapter that the reader itself adds when scrolling.
  const walker = root.ownerDocument.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode: (n) =>
      n.parentElement?.closest('style, script, noscript, template, title, .pore-chapter-nav')
        ? NodeFilter.FILTER_REJECT
        : NodeFilter.FILTER_ACCEPT,
  });
  const nodes: Text[] = [];
  const starts: number[] = [];
  let text = '';
  let lastBlock: Element | null = null;
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const block = blockOf(n);
    if (text && block !== lastBlock) text += '\n';
    lastBlock = block;
    starts.push(text.length);
    nodes.push(n as Text);
    text += n.nodeValue ?? '';
  }
  return { text, nodes, starts };
}
