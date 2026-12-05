import dns from 'node:dns/promises';
import net from 'node:net';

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

export function isPrivateOrReservedIp(rawIp) {
  const ip = String(rawIp || '').trim().toLowerCase();
  if (!ip) return true;

  if (ip.startsWith('::ffff:')) {
    return isPrivateOrReservedIp(ip.slice(7));
  }

  const ipv4Match = ip.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const a = Number(ipv4Match[1]);
    const b = Number(ipv4Match[2]);
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }

  if (ip === '::' || ip === '::1') return true;
  if (/^f[cd]/i.test(ip)) return true; // fc00::/7 ULA
  if (/^fe[89ab]/i.test(ip)) return true; // fe80::/10 link-local
  return false;
}

export async function assertSafePublicUrl(rawUrl) {
  let parsed;
  try {
    parsed = new URL(String(rawUrl || '').trim());
  } catch {
    throw new Error('URL inválida.');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Apenas endereços HTTP ou HTTPS são permitidos.');
  }

  const hostname = parsed.hostname.toLowerCase();
  if (
    !hostname ||
    hostname === 'localhost' ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal')
  ) {
    throw new Error('Endereços locais ou internos não são permitidos.');
  }

  if (net.isIP(hostname) !== 0) {
    if (isPrivateOrReservedIp(hostname)) {
      throw new Error('IP privado ou reservado bloqueado.');
    }
    return parsed.href;
  }

  let resolved;
  try {
    resolved = await dns.lookup(hostname, { all: true });
  } catch {
    throw new Error(`Não foi possível resolver o domínio "${hostname}".`);
  }

  if (!Array.isArray(resolved) || resolved.length === 0) {
    throw new Error(`Domínio "${hostname}" sem endereço válido.`);
  }

  for (const entry of resolved) {
    if (isPrivateOrReservedIp(entry.address)) {
      throw new Error('Destino resolveu para endereço privado ou reservado.');
    }
  }

  return parsed.href;
}

function decodeBasicEntities(str) {
  return String(str || '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ');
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

/** Reads at most maxBytes of the body, stopping early once the HTML <head> is complete. */
async function readHeadBytes(res, maxBytes) {
  if (!res.body) return Buffer.alloc(0);
  const reader = res.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (total < maxBytes) {
      const { done, value } = await reader.read();
      if (done || !value) break;
      chunks.push(Buffer.from(value));
      total += value.byteLength;
      if (Buffer.from(value).toString('latin1').toLowerCase().includes('</head>')) break;
    }
  } finally {
    try {
      await reader.cancel();
    } catch {
      // ignore cancel error
    }
  }
  return Buffer.concat(chunks).subarray(0, maxBytes);
}

/** GET a public http(s) URL, re-checking every redirect hop against private/reserved addresses. */
async function fetchPublicHead(initialUrl) {
  let currentUrl = await assertSafePublicUrl(initialUrl);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
      const res = await fetch(currentUrl, {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'User-Agent': PREVIEW_USER_AGENT,
          Accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.5',
          'Accept-Language': 'pt-BR,pt;q=0.9,en-US;q=0.8,en;q=0.7',
        },
      });
      if (res.status >= 300 && res.status < 400) {
        const location = res.headers.get('location');
        try {
          await res.body?.cancel();
        } catch {
          // ignore
        }
        if (!location) throw new Error('Redirecionamento sem destino.');
        currentUrl = await assertSafePublicUrl(new URL(location, currentUrl).href);
        continue;
      }
      const contentType = res.headers.get('content-type') || '';
      const isHtml = /html|xml/i.test(contentType) || !contentType;
      const buf = isHtml ? await readHeadBytes(res, PREVIEW_MAX_BYTES) : Buffer.alloc(0);
      if (!isHtml) {
        try {
          await res.body?.cancel();
        } catch {
          // ignore
        }
      }
      const text = isHtml ? decodeBufferWithCharset(buf, detectCharset(contentType, buf)) : '';
      return { finalUrl: currentUrl, status: res.status, contentType, text };
    }
    throw new Error('Muitos redirecionamentos consecutivos.');
  } catch (err) {
    if (err?.name === 'AbortError') throw new Error('Tempo limite esgotado ao carregar o site.');
    throw err;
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
    return abs.protocol === 'http:' || abs.protocol === 'https:' ? abs.href : '';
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
    const msg = err instanceof Error ? err.message : 'Não foi possível ler o site.';
    const code = /inválida|não são permitidos|privado|reservado|bloqueado/i.test(msg) ? 400 : 502;
    sendJson(res, code, { ok: false, error: msg });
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
  try {
    let current = await assertSafePublicUrl(input);
    for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
      const upstream = await fetch(current, {
        redirect: 'manual',
        signal: controller.signal,
        headers: { 'User-Agent': 'PoreNotes/1.0 (calendar subscription)', Accept: 'text/calendar, text/plain;q=0.8, */*;q=0.5' },
      });
      if (upstream.status >= 300 && upstream.status < 400) {
        const location = upstream.headers.get('location');
        try {
          await upstream.body?.cancel();
        } catch {
          // ignore
        }
        if (!location) throw new Error('Redirecionamento sem destino.');
        current = await assertSafePublicUrl(new URL(location, current).href);
        continue;
      }
      if (!upstream.ok) {
        throw new Error(
          upstream.status === 404 || upstream.status === 401 || upstream.status === 403
            ? 'O link não abriu (talvez tenha sido redefinido ou não seja público).'
            : `O servidor respondeu ${upstream.status}.`,
        );
      }
      const chunks = [];
      let total = 0;
      if (upstream.body) {
        const reader = upstream.body.getReader();
        for (;;) {
          const { done, value } = await reader.read();
          if (done || !value) break;
          total += value.byteLength;
          if (total > ICS_MAX_BYTES) {
            await reader.cancel();
            throw new Error('A agenda é grande demais (mais de 8 MB).');
          }
          chunks.push(Buffer.from(value));
        }
      }
      const text = Buffer.concat(chunks).toString('utf8');
      if (!/BEGIN:VCALENDAR/i.test(text)) throw new Error('O link não aponta para uma agenda no formato iCal (.ics).');
      sendJson(res, 200, { ok: true, text });
      return;
    }
    throw new Error('Muitos redirecionamentos consecutivos.');
  } catch (err) {
    const message = err?.name === 'AbortError' ? 'Tempo esgotado ao baixar a agenda.' : err?.message || 'Falha ao baixar a agenda.';
    sendJson(res, 200, { ok: false, error: message });
  } finally {
    clearTimeout(timer);
  }
}
