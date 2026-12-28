/**
 * Pure TypeScript SVG sanitizer using a strict linear-time character scanner
 * (no DOMParser, no HTML-filtering regexes).
 *
 * Strips scripts, SMIL animations, foreignObject, styles, event handlers,
 * unsafe URIs (including entity-obfuscated ones), DOCTYPE/ENTITY declarations,
 * CDATA sections, and malformed markup.
 */

export const ALLOWED_SVG_TAGS = new Set([
  'svg', 'g', 'defs', 'symbol', 'use', 'title', 'desc', 'metadata',
  'path', 'circle', 'ellipse', 'rect', 'line', 'polyline', 'polygon',
  'text', 'tspan', 'textPath', 'textpath',
  'lineargradient', 'radialgradient', 'stop', 'pattern', 'clippath', 'mask', 'marker',
  'filter', 'fegaussianblur', 'feoffset', 'feblend', 'fecolormatrix', 'fecomponenttransfer',
  'fefuncr', 'fefuncg', 'fefuncb', 'fefunca', 'fecomposite', 'feflood', 'femerge', 'femergenode',
  'fedropshadow', 'femorphology', 'feturbulence', 'fedisplacementmap', 'image', 'a', 'switch',
]);

const MAX_SVG_CHARS = 5 * 1024 * 1024;
const SAFE_SVG_DATA_IMAGE_RE = /^data:image\/(?:png|jpe?g|webp|gif|avif|bmp);base64,[a-z0-9+/=\s]+$/i;
const SAFE_FRAGMENT_URL_RE = /^url\(\s*['"]?#[a-zA-Z0-9_.:-]+['"]?\s*\)$/i;
const SAFE_NAME_RE = /^[a-zA-Z_][a-zA-Z0-9_.:-]*$/;
const SVG_NS = 'http://www.w3.org/2000/svg';
const XLINK_NS = 'http://www.w3.org/1999/xlink';

interface SvgNode {
  tag: string;
  localTag: string;
  attrs: Array<[string, string]>;
  children: Array<SvgNode | string>;
}

const NAMED_XML_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
};

function decodeXmlEntitiesOnce(raw: string): string {
  return raw.replace(/&(?:(amp|lt|gt|quot|apos)|#(\d+)|#x([0-9a-f]+));/gi, (match, named, dec, hex) => {
    if (named) {
      return NAMED_XML_ENTITIES[String(named).toLowerCase()] ?? match;
    }
    const code = dec ? Number.parseInt(dec, 10) : Number.parseInt(hex, 16);
    if (!Number.isFinite(code) || code < 0 || code > 0x10ffff) return match;
    try {
      return String.fromCodePoint(code);
    } catch {
      return match;
    }
  });
}

function escapeXmlText(text: string): string {
  return text.replace(/[&<>]/g, (ch) => (ch === '&' ? '&amp;' : ch === '<' ? '&lt;' : '&gt;'));
}

function escapeXmlAttr(value: string): string {
  return value.replace(/[&<>"']/g, (ch) => {
    if (ch === '&') return '&amp;';
    if (ch === '<') return '&lt;';
    if (ch === '>') return '&gt;';
    if (ch === '"') return '&quot;';
    return '&apos;';
  });
}

function localNameOf(rawName: string): string {
  const colon = rawName.indexOf(':');
  return (colon >= 0 ? rawName.slice(colon + 1) : rawName).toLowerCase();
}

function isSafeSvgHref(raw: string, localTag: string): boolean {
  const cleaned = raw.replace(/[\u0000-\u0020]+/g, '');
  if (!cleaned) return false;
  if (cleaned.startsWith('#')) return /^#[a-zA-Z0-9_.:-]+$/.test(cleaned);
  if (localTag === 'image' && SAFE_SVG_DATA_IMAGE_RE.test(cleaned)) return true;
  return false;
}

function isWs(ch: number): boolean {
  return ch === 0x20 || ch === 0x09 || ch === 0x0a || ch === 0x0d;
}

function isNameChar(ch: number): boolean {
  return (
    (ch >= 0x41 && ch <= 0x5a) ||
    (ch >= 0x61 && ch <= 0x7a) ||
    (ch >= 0x30 && ch <= 0x39) ||
    ch === 0x5f ||
    ch === 0x2d ||
    ch === 0x2e ||
    ch === 0x3a
  );
}

function filterAttribute(rawName: string, rawVal: string, localTag: string): [string, string] | null {
  if (!SAFE_NAME_RE.test(rawName)) return null;
  const full = rawName.toLowerCase();
  const local = localNameOf(rawName);
  const decoded = decodeXmlEntitiesOnce(rawVal);

  if (
    local.startsWith('on') ||
    full.startsWith('on') ||
    local === 'style' ||
    local === 'src' ||
    local === 'srcdoc' ||
    local === 'action' ||
    local === 'formaction' ||
    full === 'xlink:actuate' ||
    full === 'xlink:show'
  ) {
    return null;
  }

  if (full === 'xmlns') {
    return decoded.trim() === SVG_NS ? ['xmlns', SVG_NS] : null;
  }
  if (full === 'xmlns:xlink') {
    return decoded.trim() === XLINK_NS ? ['xmlns:xlink', XLINK_NS] : null;
  }
  if (full.startsWith('xmlns:')) {
    return null;
  }

  if (local === 'href' || full.endsWith(':href')) {
    if (!isSafeSvgHref(decoded, localTag)) return null;
    return [rawName, decoded];
  }

  if (/url\s*\(/i.test(decoded) && !SAFE_FRAGMENT_URL_RE.test(decoded.trim())) {
    return null;
  }

  return [rawName, decoded];
}

function parseSvgNodes(input: string): SvgNode {
  const len = input.length;
  let pos = 0;
  let root: SvgNode | null = null;
  const stack: SvgNode[] = [];

  const skipWs = () => {
    while (pos < len && isWs(input.charCodeAt(pos))) pos += 1;
  };

  while (pos < len) {
    const lt = input.indexOf('<', pos);
    if (lt < 0) {
      const trailing = input.slice(pos);
      if (stack.length > 0) {
        stack[stack.length - 1].children.push(decodeXmlEntitiesOnce(trailing));
      } else if (trailing.trim().length > 0) {
        throw new Error('Arquivo SVG inválido ou malformado.');
      }
      break;
    }

    if (lt > pos) {
      const text = input.slice(pos, lt);
      if (stack.length > 0) {
        stack[stack.length - 1].children.push(decodeXmlEntitiesOnce(text));
      } else if (text.trim().length > 0) {
        throw new Error('Arquivo SVG inválido ou malformado.');
      }
    }

    pos = lt;

    // XML declaration / processing instruction: <?...?>
    if (input.startsWith('<?', pos)) {
      const end = input.indexOf('?>', pos + 2);
      if (end < 0) throw new Error('Arquivo SVG inválido ou malformado.');
      pos = end + 2;
      continue;
    }

    // Comment: <!--...-->
    if (input.startsWith('<!--', pos)) {
      const end = input.indexOf('-->', pos + 4);
      if (end < 0) throw new Error('Arquivo SVG inválido ou malformado.');
      pos = end + 3;
      continue;
    }

    // Disallow DOCTYPE, ENTITY, ELEMENT, ATTLIST, CDATA
    if (input.startsWith('<!', pos)) {
      throw new Error('Arquivo SVG inválido ou não suportado.');
    }

    // Closing tag: </name>
    if (input.startsWith('</', pos)) {
      pos += 2;
      skipWs();
      const nameStart = pos;
      while (pos < len && isNameChar(input.charCodeAt(pos))) pos += 1;
      const closeName = input.slice(nameStart, pos);
      skipWs();
      if (!closeName || pos >= len || input.charCodeAt(pos) !== 0x3e /* '>' */) {
        throw new Error('Arquivo SVG inválido ou malformado.');
      }
      pos += 1;
      const open = stack.pop();
      if (!open || open.tag.toLowerCase() !== closeName.toLowerCase()) {
        throw new Error('Arquivo SVG inválido ou malformado.');
      }
      continue;
    }

    // Opening or self-closing tag: <name ...> / <name .../>
    pos += 1;
    const nameStart = pos;
    while (pos < len && isNameChar(input.charCodeAt(pos))) pos += 1;
    const rawTag = input.slice(nameStart, pos);
    if (!rawTag || !SAFE_NAME_RE.test(rawTag)) {
      throw new Error('Arquivo SVG inválido ou malformado.');
    }
    const localTag = localNameOf(rawTag);
    const attrs: Array<[string, string]> = [];
    let selfClosing = false;

    while (true) {
      skipWs();
      if (pos >= len) throw new Error('Arquivo SVG inválido ou malformado.');
      const ch = input.charCodeAt(pos);
      if (ch === 0x3e /* '>' */) {
        pos += 1;
        break;
      }
      if (ch === 0x2f /* '/' */) {
        pos += 1;
        if (pos >= len || input.charCodeAt(pos) !== 0x3e /* '>' */) {
          throw new Error('Arquivo SVG inválido ou malformado.');
        }
        pos += 1;
        selfClosing = true;
        break;
      }

      const attrStart = pos;
      while (pos < len && isNameChar(input.charCodeAt(pos))) pos += 1;
      const attrName = input.slice(attrStart, pos);
      if (!attrName) throw new Error('Arquivo SVG inválido ou malformado.');

      skipWs();
      if (pos >= len || input.charCodeAt(pos) !== 0x3d /* '=' */) {
        throw new Error('Arquivo SVG inválido ou malformado.');
      }
      pos += 1;
      skipWs();
      if (pos >= len) throw new Error('Arquivo SVG inválido ou malformado.');

      const quote = input.charCodeAt(pos);
      let attrVal = '';
      if (quote === 0x22 /* '"' */ || quote === 0x27 /* "'" */) {
        pos += 1;
        const valStart = pos;
        const closeQuote = input.indexOf(String.fromCharCode(quote), valStart);
        if (closeQuote < 0) throw new Error('Arquivo SVG inválido ou malformado.');
        attrVal = input.slice(valStart, closeQuote);
        pos = closeQuote + 1;
      } else {
        throw new Error('Arquivo SVG inválido ou malformado.');
      }

      const kept = filterAttribute(attrName, attrVal, localTag);
      if (kept) attrs.push(kept);
    }

    const node: SvgNode = { tag: rawTag, localTag, attrs, children: [] };
    if (stack.length === 0) {
      if (root) throw new Error('Arquivo SVG inválido ou malformado.');
      root = node;
    } else {
      stack[stack.length - 1].children.push(node);
    }
    if (!selfClosing) {
      stack.push(node);
    }
  }

  if (stack.length > 0 || !root) {
    throw new Error('Arquivo SVG inválido ou malformado.');
  }
  if (root.localTag !== 'svg') {
    throw new Error('Arquivo SVG inválido.');
  }
  return root;
}

function serializeCleanNode(node: SvgNode, state: { needsXlink: boolean }): string | null {
  if (!ALLOWED_SVG_TAGS.has(node.localTag)) return null;

  const seenAttrs = new Set<string>();
  const attrParts: string[] = [];
  for (const [name, value] of node.attrs) {
    const key = name.toLowerCase();
    if (seenAttrs.has(key)) continue;
    seenAttrs.add(key);
    if (key.startsWith('xlink:')) state.needsXlink = true;
    attrParts.push(`${name}="${escapeXmlAttr(value)}"`);
  }

  const outChildren: string[] = [];
  for (const child of node.children) {
    if (typeof child === 'string') {
      outChildren.push(escapeXmlText(child));
    } else {
      const serialized = serializeCleanNode(child, state);
      if (serialized !== null) outChildren.push(serialized);
    }
  }

  const tagName = node.localTag === 'textpath' ? 'textPath' : node.localTag;
  const openAttrs = attrParts.length > 0 ? ` ${attrParts.join(' ')}` : '';
  if (outChildren.length === 0) {
    return `<${tagName}${openAttrs}/>`;
  }
  return `<${tagName}${openAttrs}>${outChildren.join('')}</${tagName}>`;
}

export function sanitizeSvgText(rawInput: string): string {
  if (typeof rawInput !== 'string' || rawInput.length === 0) {
    throw new Error('Arquivo SVG inválido.');
  }
  if (rawInput.length > MAX_SVG_CHARS) {
    throw new Error('Arquivo SVG grande demais.');
  }
  const svgText = rawInput.charCodeAt(0) === 0xfeff ? rawInput.slice(1) : rawInput;
  const root = parseSvgNodes(svgText);

  const hasSvgNs = root.attrs.some(([name]) => name.toLowerCase() === 'xmlns');
  if (!hasSvgNs) {
    root.attrs.unshift(['xmlns', SVG_NS]);
  }
  const state = { needsXlink: false };
  const serialized = serializeCleanNode(root, state);
  if (!serialized) {
    throw new Error('Arquivo SVG inválido.');
  }
  const hasXlinkNs = root.attrs.some(([name]) => name.toLowerCase() === 'xmlns:xlink');
  if (state.needsXlink && !hasXlinkNs) {
    const insertAt = serialized.indexOf('>') === serialized.indexOf('/>') + 1 ? serialized.indexOf('/>') : serialized.indexOf('>');
    if (insertAt > 0) {
      return `${serialized.slice(0, insertAt)} xmlns:xlink="${XLINK_NS}"${serialized.slice(insertAt)}`;
    }
  }
  return serialized;
}
