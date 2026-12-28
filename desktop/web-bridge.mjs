import dns from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import zlib from 'node:zlib';

const MAX_REDIRECTS = 5;
const REQUEST_TIMEOUT_MS = 8_000;
// YouTube's <head> alone is ~900 KB; reading stops at </head> anyway.
const PREVIEW_MAX_BYTES = 1536 * 1024;
const PREVIEW_CACHE_TTL_MS = 60 * 60 * 1000;
const PREVIEW_CACHE_MAX = 400;
const GRAMMAR_TIMEOUT_MS = 8_000;

const PREVIEW_USER_AGENT = 'Mozilla/5.0 (compatible; PoreNotes/1.0; link preview)';
const BROWSER_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36';

const BLOCKED_SUBNETS = [
  // IPv4: "this network", private, CGNAT, loopback, link-local, IETF/test/benchmark ranges, multicast, reserved
  ['0.0.0.0', 8, 'ipv4'],
  ['10.0.0.0', 8, 'ipv4'],
  ['100.64.0.0', 10, 'ipv4'],
  ['127.0.0.0', 8, 'ipv4'],
  ['169.254.0.0', 16, 'ipv4'],
  ['172.16.0.0', 12, 'ipv4'],
  ['192.0.0.0', 24, 'ipv4'],
  ['192.0.2.0', 24, 'ipv4'],
  ['192.88.99.0', 24, 'ipv4'],
  ['192.168.0.0', 16, 'ipv4'],
  ['198.18.0.0', 15, 'ipv4'],
  ['198.51.100.0', 24, 'ipv4'],
  ['203.0.113.0', 24, 'ipv4'],
  ['224.0.0.0', 4, 'ipv4'],
  ['240.0.0.0', 4, 'ipv4'],
  // IPv6: unspecified, loopback, NAT64 (can embed private IPv4), discard,
  // Teredo, documentation, 6to4, unique-local, link-local, site-local, multicast
  ['::', 128, 'ipv6'],
  ['::1', 128, 'ipv6'],
  ['64:ff9b::', 96, 'ipv6'],
  ['64:ff9b:1::', 48, 'ipv6'],
  ['100::', 64, 'ipv6'],
  ['2001::', 32, 'ipv6'],
  ['2001:db8::', 32, 'ipv6'],
  ['2002::', 16, 'ipv6'],
  ['fc00::', 7, 'ipv6'],
  ['fe80::', 10, 'ipv6'],
  ['fec0::', 10, 'ipv6'],
  ['ff00::', 8, 'ipv6'],
];

const blockedAddresses = new net.BlockList();
for (const [prefix, bits, family] of BLOCKED_SUBNETS) {
  blockedAddresses.addSubnet(prefix, bits, family);
}

function parseIpv6Groups(ip) {
  let clean = ip.toLowerCase();
  const lastColon = clean.lastIndexOf(':');
  if (lastColon >= 0 && clean.slice(lastColon + 1).includes('.')) {
    const tail = clean.slice(lastColon + 1);
    if (net.isIP(tail) !== 4) return null;
    const octets = tail.split('.').map(Number);
    const hi = ((octets[0] << 8) | octets[1]).toString(16);
    const lo = ((octets[2] << 8) | octets[3]).toString(16);
    clean = `${clean.slice(0, lastColon + 1)}${hi}:${lo}`;
  }
  const halves = clean.split('::');
  if (halves.length > 2) return null;
  const left = halves[0] ? halves[0].split(':').filter(Boolean) : [];
  const right = halves[1] ? halves[1].split(':').filter(Boolean) : [];
  const missing = 8 - (left.length + right.length);
  if ((halves.length === 1 && missing !== 0) || (halves.length === 2 && missing < 0)) return null;
  const parts = [...left, ...Array(missing).fill('0'), ...right];
  if (parts.length !== 8) return null;
  const groups = parts.map((p) => (/^[0-9a-f]{1,4}$/.test(p) ? parseInt(p, 16) : NaN));
  return groups.some((n) => !Number.isFinite(n)) ? null : groups;
}

/** Rebuilds an IP literal strictly from validated numeric octets or hextets. */
export function canonicalizeIpLiteral(rawIp) {
  let ip = String(rawIp || '').trim().toLowerCase();
  if (ip.startsWith('[') && ip.endsWith(']')) ip = ip.slice(1, -1);
  const zoneIdx = ip.indexOf('%');
  if (zoneIdx >= 0) ip = ip.slice(0, zoneIdx);
  const family = net.isIP(ip);
  if (family === 4) {
    const parts = ip.split('.');
    if (parts.length !== 4 || !parts.every((p) => /^\d{1,3}$/.test(p))) return null;
    const octets = parts.map(Number);
    if (octets.some((n) => n < 0 || n > 255)) return null;
    return { ip: octets.join('.'), family: 4 };
  }
  if (family === 6) {
    const groups = parseIpv6Groups(ip);
    if (!groups) return null;
    return { ip: groups.map((g) => g.toString(16)).join(':'), family: 6 };
  }
  return null;
}

export function isPrivateOrReservedIp(rawIp) {
  let ip = String(rawIp || '').trim().toLowerCase();
  if (ip.startsWith('[') && ip.endsWith(']')) ip = ip.slice(1, -1);
  const zoneIdx = ip.indexOf('%');
  if (zoneIdx >= 0) ip = ip.slice(0, zoneIdx);
  if (!ip) return true;

  // IPv4-mapped ("::ffff:127.0.0.1" or "::ffff:7f00:1"): judge the embedded IPv4.
  // (Do not add ::ffff:0:0/96 to the BlockList: Node matches every plain IPv4 against it.)
  const mapped = ip.match(/^::ffff:(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})$/);
  if (mapped) return isPrivateOrReservedIp(mapped[1]);
  const mappedHex = ip.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
  if (mappedHex) {
    const hi = parseInt(mappedHex[1], 16);
    const lo = parseInt(mappedHex[2], 16);
    return isPrivateOrReservedIp(`${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`);
  }

  const family = net.isIP(ip);
  if (family === 4) return blockedAddresses.check(ip, 'ipv4');
  if (family === 6) {
    if (blockedAddresses.check(ip, 'ipv6')) return true;
    const g = parseIpv6Groups(ip);
    if (!g) return true;
    const topZero = g[0] === 0 && g[1] === 0 && g[2] === 0 && g[3] === 0 && g[4] === 0;
    // ::ffff:0:0/96 (including non-canonical 0:0:0:0:0:ffff:...) and IPv4-compatible ::/96
    if (topZero && (g[5] === 0xffff || g[5] === 0)) {
      if (g[5] === 0 && g[6] === 0 && (g[7] === 0 || g[7] === 1)) return true;
      const hi = g[6];
      const lo = g[7];
      return isPrivateOrReservedIp(`${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`);
    }
    // RFC 2765 IPv4-translated ::ffff:0:0:0/96
    if (g[0] === 0 && g[1] === 0 && g[2] === 0 && g[3] === 0 && g[4] === 0xffff && g[5] === 0) {
      const hi = g[6];
      const lo = g[7];
      return isPrivateOrReservedIp(`${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`);
    }
    // Benchmarking (2001:2::/48) and ORCHID / ORCHIDv2 (2001:10::/28, 2001:20::/28)
    if (g[0] === 0x2001 && (g[1] === 0x0002 || (g[1] & 0xfff0) === 0x0010 || (g[1] & 0xfff0) === 0x0020)) {
      return true;
    }
    return false;
  }
  // Not a valid IP literal: refuse rather than guess.
  return true;
}

class BlockedDestinationError extends Error {
  constructor(message = 'Destino resolveu para endereço privado ou reservado.') {
    super(message);
    this.name = 'BlockedDestinationError';
    this.code = 'EPORE_BLOCKED';
  }
}

class BadUrlError extends Error {
  constructor(message = 'URL inválida ou não permitida.') {
    super(message);
    this.name = 'BadUrlError';
    this.code = 'EPORE_BAD_URL';
  }
}

class PublicFetchError extends Error {
  constructor(message = 'Não foi possível conectar ao site.', code = 'EPORE_PUBLIC') {
    super(message);
    this.name = 'PublicFetchError';
    this.code = code;
  }
}

/**
 * DNS lookup used for every outbound connection to a user-supplied URL. Checking here
 * (at connect time) instead of in a separate pre-check closes the DNS-rebinding gap:
 * the address that is checked is exactly the address the socket connects to.
 */
export function safeLookup(hostname, options, callback) {
  if (typeof options === 'function') {
    callback = options;
    options = {};
  }
  const opts = typeof options === 'number' ? { family: options } : options || {};
  dns.lookup(hostname, { ...opts, all: true }, (err, addresses) => {
    if (err) {
      callback(err);
      return;
    }
    const list = Array.isArray(addresses) ? addresses : [];
    if (list.length === 0) {
      const notFound = new Error(`Domínio "${hostname}" sem endereço válido.`);
      notFound.code = 'ENOTFOUND';
      callback(notFound);
      return;
    }
    for (const entry of list) {
      if (isPrivateOrReservedIp(entry.address)) {
        callback(new BlockedDestinationError());
        return;
      }
    }
    if (opts.all) {
      callback(null, list);
    } else {
      callback(null, list[0].address, list[0].family);
    }
  });
}

export async function assertSafePublicUrl(rawUrl) {
  let parsed;
  try {
    parsed = new URL(String(rawUrl || '').trim());
  } catch {
    throw new BadUrlError('URL inválida.');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new BadUrlError('Apenas endereços HTTP ou HTTPS são permitidos.');
  }

  if (parsed.username || parsed.password) {
    throw new BadUrlError('URLs com usuário ou senha embutidos não são permitidas.');
  }

  const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.+$/, '');
  if (
    !hostname ||
    hostname === 'localhost' ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal')
  ) {
    throw new BadUrlError('Endereços locais ou internos não são permitidos.');
  }

  if (net.isIP(hostname) !== 0 && isPrivateOrReservedIp(hostname)) {
    throw new BadUrlError('IP privado ou reservado bloqueado.');
  }

  // Hostnames are checked by safeLookup when the connection opens (see requestOnce).
  return parsed.href;
}

const BASIC_HTML_ENTITIES = {
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#39;': "'",
  '&nbsp;': ' ',
};

function decodeBasicEntities(str) {
  return String(str || '').replace(
    /&(?:amp|lt|gt|quot|#39|nbsp);/g,
    (entity) => BASIC_HTML_ENTITIES[entity] ?? entity,
  );
}

function detectCharset(contentType, buf) {
  const ctMatch = String(contentType || '').match(/charset\s*=\s*["']?([a-zA-Z0-9_-]+)/i);
  if (ctMatch?.[1]) {
    return ctMatch[1].toLowerCase();
  }
  const headSlice = buf.subarray(0, Math.min(buf.length, 4096)).toString('latin1');
  const metaMatch = headSlice.match(/<meta[^>]+charset\s*=\s*["']?([a-zA-Z0-9_-]+)/i);
  if (metaMatch?.[1]) {
    return metaMatch[1].toLowerCase();
  }
  return 'utf-8';
}

function decodeBufferWithCharset(buf, charset) {
  const normalized =
    charset === 'latin1' || charset === 'iso-8859-1'
      ? 'iso-8859-1'
      : charset === 'windows-1252' || charset === 'cp1252'
        ? 'windows-1252'
        : 'utf-8';
  try {
    return new TextDecoder(normalized).decode(buf);
  } catch {
    return new TextDecoder('utf-8').decode(buf);
  }
}

function decompressStream(res) {
  const encoding = String(res.headers['content-encoding'] || '').trim().toLowerCase();
  if (encoding === 'gzip' || encoding === 'x-gzip') return res.pipe(zlib.createGunzip());
  if (encoding === 'deflate') return res.pipe(zlib.createInflate());
  if (encoding === 'br') return res.pipe(zlib.createBrotliDecompress());
  return res;
}

function lookupPublicAddresses(hostname) {
  return new Promise((resolve, reject) => {
    safeLookup(hostname, { all: true }, (err, list) => {
      if (err) reject(err);
      else resolve(list);
    });
  });
}

/**
 * Resolves a validated HTTP/HTTPS URL once and returns a DNS-pinned numeric IP endpoint
 * so the socket connects only to the checked address (closing DNS-rebinding TOCTOU).
 */
async function resolvePinnedEndpoint(parsed) {
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new BadUrlError('Apenas endereços HTTP ou HTTPS são permitidos.');
  }
  const isHttps = parsed.protocol === 'https:';
  const port = parsed.port ? Number(parsed.port) : isHttps ? 443 : 80;
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new BadUrlError('Porta inválida.');
  }
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.+$/, '');
  if (!host) throw new BadUrlError('URL inválida.');

  let pinned;
  const isLiteral = net.isIP(host) !== 0;
  if (isLiteral) {
    // Callers on public routes already gate private literals via assertSafePublicUrl;
    // unit tests may hit 127.0.0.1 directly through requestOnce.
    pinned = canonicalizeIpLiteral(host);
  } else {
    const records = await lookupPublicAddresses(host);
    pinned = records.length > 0 ? canonicalizeIpLiteral(records[0].address) : null;
  }
  if (!pinned) throw new BlockedDestinationError();

  return {
    isHttps,
    ip: pinned.ip,
    family: pinned.family,
    port,
    servername: isLiteral ? undefined : host,
    hostHeader: parsed.host,
    path: `${parsed.pathname}${parsed.search}`,
  };
}

/**
 * One GET to a user-supplied URL, without following redirects. The socket connects
 * to a DNS-pinned IP verified through safeLookup, and the size limit applies to the
 * decompressed body.
 *
 * mode 'head': reads HTML/XML only and stops at </head> or at maxBytes (truncating).
 * mode 'full': reads the whole 2xx body and fails past maxBytes.
 */
export async function requestOnce(targetUrl, { headers = {}, signal, maxBytes, mode = 'full', tooLargeMessage } = {}) {
  const parsed = new URL(targetUrl);
  const target = await resolvePinnedEndpoint(parsed);
  if (signal?.aborted) {
    throw signal.reason ?? Object.assign(new Error('Aborted'), { name: 'AbortError' });
  }
  return new Promise((resolve, reject) => {
    const client = target.isHttps ? https : http;
    let settled = false;
    let body = null;
    const finish = (fn, value) => {
      if (settled) return;
      settled = true;
      fn(value);
    };

    const req = client.request(
      {
        host: target.ip,
        port: target.port,
        family: target.family,
        path: target.path,
        method: 'GET',
        agent: false,
        ...(target.isHttps && target.servername ? { servername: target.servername } : {}),
        signal,
        headers: { ...headers, Host: target.hostHeader, 'Accept-Encoding': 'gzip, br' },
      },
      (res) => {
        const status = res.statusCode || 0;
        const contentType = String(res.headers['content-type'] || '');
        const empty = { status, location: '', contentType, buffer: Buffer.alloc(0) };
        const stop = () => {
          body?.destroy();
          req.destroy();
        };
        res.on('error', (err) => finish(reject, err));

        if (status >= 300 && status < 400) {
          finish(resolve, { ...empty, location: String(res.headers.location || '') });
          stop();
          return;
        }
        const skipBody =
          mode === 'head' ? Boolean(contentType) && !/html|xml/i.test(contentType) : status < 200 || status >= 300;
        if (skipBody) {
          finish(resolve, empty);
          stop();
          return;
        }

        body = decompressStream(res);
        const chunks = [];
        let total = 0;
        let tail = '';
        const done = () => finish(resolve, { ...empty, buffer: Buffer.concat(chunks) });
        body.on('data', (chunk) => {
          if (settled) return;
          if (total + chunk.length > maxBytes) {
            if (mode === 'head') {
              chunks.push(chunk.subarray(0, maxBytes - total));
              done();
            } else {
              finish(
                reject,
                new PublicFetchError(tooLargeMessage || 'A resposta excedeu o limite de tamanho permitido.', 'EPORE_TOO_LARGE'),
              );
            }
            stop();
            return;
          }
          chunks.push(chunk);
          total += chunk.length;
          if (mode === 'head') {
            // Keep a short tail so a "</head>" split across two chunks is still found.
            const text = tail + chunk.toString('latin1');
            if (/<\/head\s*>/i.test(text)) {
              done();
              stop();
              return;
            }
            tail = text.slice(-16);
          }
        });
        body.on('end', done);
        body.on('error', (err) => finish(reject, err));
      },
    );
    req.on('error', (err) => finish(reject, err));
    req.end();
  });
}

/** Turns low-level request errors into the messages the app shows. */
function describeFetchError(err, signal, currentUrl, timeoutMessage) {
  if (signal.aborted || err?.name === 'AbortError') return new PublicFetchError(timeoutMessage, 'EPORE_TIMEOUT');
  if (err instanceof BadUrlError || err?.code === 'EPORE_BAD_URL') return new BadUrlError(err.message);
  if (err instanceof BlockedDestinationError || err?.code === 'EPORE_BLOCKED') return new BlockedDestinationError();
  if (err instanceof PublicFetchError) return err;
  if (err?.code === 'ENOTFOUND' || err?.code === 'EAI_AGAIN') {
    let host = '';
    try {
      host = new URL(currentUrl).hostname.replace(/[^\w.-]/g, '');
    } catch {
      host = '';
    }
    return new PublicFetchError(`Não foi possível resolver o domínio "${host}".`, 'EPORE_DNS');
  }
  return new PublicFetchError('Não foi possível conectar ao site.');
}

/** GET a public http(s) URL's <head>, re-checking every redirect hop against private/reserved addresses. */
async function fetchPublicHead(initialUrl) {
  let currentUrl = await assertSafePublicUrl(initialUrl);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
      const result = await requestOnce(currentUrl, {
        mode: 'head',
        maxBytes: PREVIEW_MAX_BYTES,
        signal: controller.signal,
        headers: {
          'User-Agent': PREVIEW_USER_AGENT,
          Accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.5',
          'Accept-Language': 'pt-BR,pt;q=0.9,en-US;q=0.8,en;q=0.7',
        },
      });
      if (result.status >= 300 && result.status < 400) {
        if (!result.location) throw new PublicFetchError('Redirecionamento sem destino.');
        currentUrl = await assertSafePublicUrl(new URL(result.location, currentUrl).href);
        continue;
      }
      const { contentType, buffer } = result;
      const isHtml = /html|xml/i.test(contentType) || !contentType;
      const text = isHtml ? decodeBufferWithCharset(buffer, detectCharset(contentType, buffer)) : '';
      return { finalUrl: currentUrl, status: result.status, contentType, text };
    }
    throw new PublicFetchError('Muitos redirecionamentos consecutivos.');
  } catch (err) {
    throw describeFetchError(err, controller.signal, currentUrl, 'Tempo limite esgotado ao carregar o site.');
  } finally {
    clearTimeout(timer);
  }
}

function decodeEntities(str) {
  return decodeBasicEntities(str)
    .replace(/&#(\d+);/g, (_, n) => {
      const code = Number(n);
      return code > 0 && code < 0x110000 ? String.fromCodePoint(code) : '';
    })
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => {
      const code = parseInt(h, 16);
      return code > 0 && code < 0x110000 ? String.fromCodePoint(code) : '';
    });
}

function parseTagAttributes(tag) {
  const attrs = {};
  const re = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/g;
  let m;
  while ((m = re.exec(tag))) {
    attrs[m[1].toLowerCase()] = m[2] ?? m[3] ?? m[4] ?? '';
  }
  return attrs;
}

function cleanMetaText(raw, max) {
  const text = decodeEntities(String(raw || '')).replace(/\s+/g, ' ').trim();
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}

function toHttpUrl(raw, baseUrl) {
  if (!raw) return '';
  try {
    const abs = new URL(decodeEntities(raw).trim(), baseUrl);
    if (abs.protocol !== 'http:' && abs.protocol !== 'https:') return '';
    const host = abs.hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.+$/, '');
    if (!host || host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) {
      return '';
    }
    if (net.isIP(host) !== 0 && isPrivateOrReservedIp(host)) return '';
    return abs.href;
  } catch {
    return '';
  }
}

/** Pulls title/description/image/site name/favicon out of an HTML head (Open Graph, Twitter, plain). */
export function extractLinkPreview(html, finalUrl, contentType = '') {
  let host = '';
  try {
    host = new URL(finalUrl).hostname.replace(/^www\./, '');
  } catch {
    host = '';
  }
  if (/^image\//i.test(contentType)) {
    let name = host;
    try {
      name = decodeURIComponent(new URL(finalUrl).pathname.split('/').pop() || host);
    } catch {
      // keep host
    }
    return { url: finalUrl, title: name, description: '', image: finalUrl, siteName: host, favicon: '' };
  }

  const headEnd = html.search(/<\/head\s*>/i);
  const head = headEnd > 0 ? html.slice(0, headEnd) : html;
  const meta = {};
  for (const tag of head.match(/<meta\b[^>]*>/gi) || []) {
    const attrs = parseTagAttributes(tag);
    const key = (attrs.property || attrs.name || attrs.itemprop || '').toLowerCase();
    if (key && attrs.content !== undefined && meta[key] === undefined) meta[key] = attrs.content;
  }
  const icons = [];
  for (const tag of head.match(/<link\b[^>]*>/gi) || []) {
    const attrs = parseTagAttributes(tag);
    const rel = (attrs.rel || '').toLowerCase().split(/\s+/);
    if (attrs.href && (rel.includes('icon') || rel.includes('apple-touch-icon'))) {
      icons.push({ href: attrs.href, apple: rel.includes('apple-touch-icon'), svg: /svg/i.test(attrs.type || attrs.href) });
    }
  }
  const titleTag = head.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1];

  const title = cleanMetaText(meta['og:title'] || meta['twitter:title'] || titleTag || '', 200) || host;
  const description = cleanMetaText(
    meta['og:description'] || meta['twitter:description'] || meta.description || '',
    300,
  );
  const image = toHttpUrl(
    meta['og:image:secure_url'] || meta['og:image'] || meta['og:image:url'] || meta['twitter:image'] || meta['twitter:image:src'] || meta.image || '',
    finalUrl,
  );
  const siteName = cleanMetaText(meta['og:site_name'] || meta['application-name'] || '', 80) || host;
  const preferredIcon = icons.find((i) => !i.apple && !i.svg) || icons.find((i) => !i.apple) || icons[0];
  let favicon = preferredIcon ? toHttpUrl(preferredIcon.href, finalUrl) : '';
  if (!favicon) {
    try {
      favicon = new URL('/favicon.ico', finalUrl).href;
    } catch {
      favicon = '';
    }
  }
  return { url: finalUrl, title, description, image, siteName, favicon };
}

const previewCache = new Map();

export async function handleLinkPreview(res, targetUrl, sendJson) {
  const url = String(targetUrl || '').trim();
  if (!url) {
    sendJson(res, 400, { ok: false, error: 'URL vazia.' });
    return;
  }
  const cached = previewCache.get(url);
  if (cached && Date.now() - cached.at < PREVIEW_CACHE_TTL_MS) {
    sendJson(res, 200, { ok: true, preview: cached.preview });
    return;
  }
  try {
    const fetched = await fetchPublicHead(url);
    if (fetched.status >= 400) {
      sendJson(res, 502, { ok: false, error: `O site respondeu HTTP ${fetched.status}.` });
      return;
    }
    const preview = extractLinkPreview(fetched.text, fetched.finalUrl, fetched.contentType);
    previewCache.set(url, { at: Date.now(), preview });
    if (previewCache.size > PREVIEW_CACHE_MAX) {
      previewCache.delete(previewCache.keys().next().value);
    }
    sendJson(res, 200, { ok: true, preview });
  } catch (err) {
    const isSafe =
      err instanceof BadUrlError ||
      err instanceof BlockedDestinationError ||
      err instanceof PublicFetchError;
    const msg = isSafe ? err.message : 'Não foi possível ler o site.';
    const isClientErr = err instanceof BadUrlError || err instanceof BlockedDestinationError;
    sendJson(res, isClientErr ? 400 : 502, { ok: false, error: msg });
  }
}

export async function handleGrammarCheck(req, res, readJsonBody, sendJson) {
  try {
    const body = await readJsonBody(req);
    const rawText = typeof body?.text === 'string' ? body.text : '';
    const language = typeof body?.language === 'string' && body.language.trim() ? body.language.trim() : 'pt-BR';
    if (!rawText.trim()) {
      sendJson(res, 200, { ok: true, matches: [] });
      return;
    }
    const text = rawText.slice(0, 15_000);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), GRAMMAR_TIMEOUT_MS);
    try {
      const form = new URLSearchParams();
      form.set('text', text);
      form.set('language', language === 'auto' ? 'auto' : language);

      const upstream = await fetch('https://api.languagetool.org/v2/check', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded; charset=utf-8',
          Accept: 'application/json',
          'User-Agent': BROWSER_USER_AGENT,
        },
        body: form.toString(),
        signal: controller.signal,
      });
      if (!upstream.ok) {
        sendJson(res, 200, {
          ok: false,
          offline: true,
          error: `Serviço gramatical retornou HTTP ${upstream.status}. Usando revisão offline.`,
        });
        return;
      }
      const data = await upstream.json();
      sendJson(res, 200, {
        ok: true,
        matches: Array.isArray(data?.matches) ? data.matches : [],
      });
    } finally {
      clearTimeout(timer);
    }
  } catch {
    sendJson(res, 200, {
      ok: false,
      offline: true,
      error: 'Serviço gramatical online indisponível; usando revisão offline.',
    });
  }
}

/* ───────────────────────────── Place search (calendar "Local") ───────────────────────────── */

const PLACES_ENDPOINT = 'https://photon.komoot.io/api/';
const PLACES_USER_AGENT = 'PoreNotes/1.0 (calendar place search)';
const PLACES_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const PLACES_CACHE_MAX = 400;
const placesCache = new Map();

function photonLabel(props) {
  const street = [props.street, props.housenumber].filter(Boolean).join(', ');
  const parts = [
    props.name && props.name !== props.street ? props.name : '',
    street,
    props.district || props.locality || '',
    props.city || props.county || '',
    props.state || '',
    props.country || '',
  ].filter(Boolean);
  const unique = [...new Set(parts)];
  return { name: unique[0] || '', address: unique.slice(1).join(', ') };
}

/**
 * Searches places by free text (typeahead). Uses Photon (OpenStreetMap data), which allows
 * search-as-you-type. Only the typed text is sent; results are cached in memory.
 */
export async function handlePlaceSearch(res, query, lat, lon, sendJson) {
  const q = String(query || '').trim().slice(0, 160);
  if (q.length < 3) {
    sendJson(res, 200, { ok: true, places: [] });
    return;
  }
  const bias = Number.isFinite(lat) && Number.isFinite(lon) ? `&lat=${lat.toFixed(2)}&lon=${lon.toFixed(2)}` : '';
  const key = `${q.toLowerCase()}|${bias}`;
  const cached = placesCache.get(key);
  if (cached && Date.now() - cached.at < PLACES_CACHE_TTL_MS) {
    sendJson(res, 200, { ok: true, places: cached.places });
    return;
  }
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6000);
    const response = await fetch(`${PLACES_ENDPOINT}?q=${encodeURIComponent(q)}&limit=6${bias}`, {
      headers: { 'User-Agent': PLACES_USER_AGENT, Accept: 'application/json' },
      signal: controller.signal,
    }).finally(() => clearTimeout(timer));
    if (!response.ok) {
      sendJson(res, 502, { ok: false, error: `Busca de lugares respondeu HTTP ${response.status}.` });
      return;
    }
    const data = await response.json();
    const seen = new Set();
    const places = [];
    for (const f of Array.isArray(data?.features) ? data.features : []) {
      const props = f?.properties || {};
      const coords = f?.geometry?.coordinates;
      const { name, address } = photonLabel(props);
      if (!name) continue;
      const id = `${name}|${address}`;
      if (seen.has(id)) continue;
      seen.add(id);
      places.push({
        name: String(name).slice(0, 160),
        address: String(address).slice(0, 300),
        lat: Array.isArray(coords) && Number.isFinite(coords[1]) ? coords[1] : undefined,
        lon: Array.isArray(coords) && Number.isFinite(coords[0]) ? coords[0] : undefined,
      });
    }
    placesCache.set(key, { at: Date.now(), places });
    if (placesCache.size > PLACES_CACHE_MAX) placesCache.delete(placesCache.keys().next().value);
    sendJson(res, 200, { ok: true, places });
  } catch (err) {
    const aborted = err && typeof err === 'object' && err.name === 'AbortError';
    sendJson(res, 502, { ok: false, error: aborted ? 'A busca de lugares demorou demais.' : 'Busca de lugares indisponível.' });
  }
}

/* ───────────── Calendar subscriptions (.ics links: Google, Proton, Outlook…) ───────────── */

const ICS_MAX_BYTES = 8 * 1024 * 1024;
const ICS_TIMEOUT_MS = 20_000;

/** Downloads an iCalendar feed (webcal:// or https://), re-checking every redirect hop. */
export async function handleIcsFetch(res, rawUrl, sendJson) {
  const input = String(rawUrl || '').trim().replace(/^webcals?:\/\//i, 'https://');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ICS_TIMEOUT_MS);
  let current = input;
  try {
    current = await assertSafePublicUrl(input);
    for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
      const upstream = await requestOnce(current, {
        mode: 'full',
        maxBytes: ICS_MAX_BYTES,
        tooLargeMessage: 'A agenda é grande demais (mais de 8 MB).',
        signal: controller.signal,
        headers: { 'User-Agent': 'PoreNotes/1.0 (calendar subscription)', Accept: 'text/calendar, text/plain;q=0.8, */*;q=0.5' },
      });
      if (upstream.status >= 300 && upstream.status < 400) {
        if (!upstream.location) throw new PublicFetchError('Redirecionamento sem destino.');
        current = await assertSafePublicUrl(new URL(upstream.location, current).href);
        continue;
      }
      if (upstream.status < 200 || upstream.status >= 300) {
        throw new PublicFetchError(
          upstream.status === 404 || upstream.status === 401 || upstream.status === 403
            ? 'O link não abriu (talvez tenha sido redefinido ou não seja público).'
            : `O servidor respondeu ${upstream.status}.`,
        );
      }
      const text = upstream.buffer.toString('utf8');
      if (!/BEGIN:VCALENDAR/i.test(text)) {
        throw new PublicFetchError('O link não aponta para uma agenda no formato iCal (.ics).');
      }
      sendJson(res, 200, { ok: true, text });
      return;
    }
    throw new PublicFetchError('Muitos redirecionamentos consecutivos.');
  } catch (err) {
    const described = describeFetchError(err, controller.signal, current, 'Tempo esgotado ao baixar a agenda.');
    sendJson(res, 200, { ok: false, error: described.message || 'Falha ao baixar a agenda.' });
  } finally {
    clearTimeout(timer);
  }
}
