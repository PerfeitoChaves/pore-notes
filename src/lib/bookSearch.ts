/**
 * Online book & cover search client (Open Library + Google Books) and pure
 * response parsers/normalizers. Network calls happen only when the user
 * explicitly runs a search or chooses a remote cover.
 */

export interface BookSearchResult {
  id: string;
  source: 'openlibrary' | 'googlebooks';
  title: string;
  author: string;
  publishedYear: string;
  publisher: string;
  isbn: string;
  description: string;
  coverUrl: string;
  thumbnailUrl: string;
}

const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

/** Extracts a valid ISBN-10 or ISBN-13 digits/X sequence when the query looks like an ISBN. */
export function extractIsbnQuery(raw: string): string | null {
  const cleaned = raw.trim().replace(/^(isbn[-:\s]*)/i, '').replace(/[-\s]/g, '').toUpperCase();
  if (/^\d{13}$/.test(cleaned)) return cleaned;
  if (/^\d{9}[\dX]$/.test(cleaned)) return cleaned;
  return null;
}

export function buildOpenLibraryCoverUrl(
  coverId: number | string,
  size: 'S' | 'M' | 'L' = 'L',
): string {
  const id = String(coverId).trim();
  if (!id) return '';
  return `https://covers.openlibrary.org/b/id/${encodeURIComponent(id)}-${size}.jpg?default=false`;
}

export function normalizeCoverUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';
  let normalized = trimmed.replace(/^http:\/\//i, 'https://');
  normalized = normalized.replace(/&edge=curl\b/gi, '');
  if (/books\.google\./i.test(normalized) && /[?&]zoom=1\b/i.test(normalized)) {
    normalized = normalized.replace(/([?&])zoom=1\b/i, '$1zoom=2');
  }
  return normalized;
}

function pickIsbn(list: unknown): string {
  if (!Array.isArray(list)) return '';
  const strings = list.map((x) => (typeof x === 'string' ? x.trim() : '')).filter(Boolean);
  return strings.find((s) => s.length === 13) ?? strings.find((s) => s.length === 10) ?? strings[0] ?? '';
}

export function parseOpenLibraryResponse(payload: unknown): BookSearchResult[] {
  if (!payload || typeof payload !== 'object') return [];
  const docs = (payload as { docs?: unknown }).docs;
  if (!Array.isArray(docs)) return [];

  const out: BookSearchResult[] = [];
  for (let i = 0; i < docs.length; i++) {
    const raw = docs[i];
    if (!raw || typeof raw !== 'object') continue;
    const d = raw as Record<string, unknown>;
    const title = str(d.title);
    if (!title) continue;

    const authors = Array.isArray(d.author_name)
      ? d.author_name.map((a) => str(a)).filter(Boolean).join(', ')
      : '';
    const coverId =
      typeof d.cover_i === 'number' && Number.isFinite(d.cover_i) && d.cover_i > 0
        ? d.cover_i
        : null;
    const isbn = pickIsbn(d.isbn);
    const publisher = Array.isArray(d.publisher) ? str(d.publisher[0]) : str(d.publisher);
    const yearNum =
      typeof d.first_publish_year === 'number' && Number.isFinite(d.first_publish_year)
        ? String(d.first_publish_year)
        : '';
    const firstSentence = Array.isArray(d.first_sentence)
      ? str(d.first_sentence[0])
      : str(d.first_sentence);

    const coverUrl = coverId ? buildOpenLibraryCoverUrl(coverId, 'L') : '';
    const thumbnailUrl = coverId ? buildOpenLibraryCoverUrl(coverId, 'M') : '';

    out.push({
      id: `ol:${str(d.key) || `${i}-${title}`}`,
      source: 'openlibrary',
      title,
      author: authors,
      publishedYear: yearNum,
      publisher,
      isbn,
      description: firstSentence,
      coverUrl,
      thumbnailUrl: thumbnailUrl || coverUrl,
    });
  }
  return out;
}

export function parseGoogleBooksResponse(payload: unknown): BookSearchResult[] {
  if (!payload || typeof payload !== 'object') return [];
  const items = (payload as { items?: unknown }).items;
  if (!Array.isArray(items)) return [];

  const out: BookSearchResult[] = [];
  for (let i = 0; i < items.length; i++) {
    const raw = items[i];
    if (!raw || typeof raw !== 'object') continue;
    const item = raw as Record<string, unknown>;
    const info = (item.volumeInfo ?? {}) as Record<string, unknown>;
    const title = str(info.title);
    if (!title) continue;

    const subtitle = str(info.subtitle);
    const fullTitle = subtitle ? `${title}: ${subtitle}` : title;
    const authors = Array.isArray(info.authors)
      ? info.authors.map((a) => str(a)).filter(Boolean).join(', ')
      : '';
    const publishedRaw = str(info.publishedDate);
    const yearMatch = /^(\d{4})/.exec(publishedRaw);
    const publishedYear = yearMatch ? yearMatch[1] : publishedRaw;
    const publisher = str(info.publisher);
    const description = str(info.description);

    let isbn = '';
    if (Array.isArray(info.industryIdentifiers)) {
      const ids = info.industryIdentifiers
        .map((x) => (x && typeof x === 'object' ? (x as Record<string, unknown>) : null))
        .filter((x): x is Record<string, unknown> => Boolean(x));
      const isbn13 = ids.find((x) => x.type === 'ISBN_13' && typeof x.identifier === 'string');
      const isbn10 = ids.find((x) => x.type === 'ISBN_10' && typeof x.identifier === 'string');
      isbn = str(isbn13?.identifier ?? isbn10?.identifier);
    }

    const links = (info.imageLinks ?? {}) as Record<string, unknown>;
    const rawThumb =
      str(links.thumbnail) ||
      str(links.smallThumbnail) ||
      str(links.medium) ||
      str(links.large);
    const rawLarge =
      str(links.extraLarge) ||
      str(links.large) ||
      str(links.medium) ||
      str(links.thumbnail) ||
      str(links.smallThumbnail);
    const coverUrl = normalizeCoverUrl(rawLarge);
    const thumbnailUrl = normalizeCoverUrl(rawThumb) || coverUrl;

    out.push({
      id: `gb:${str(item.id) || `${i}-${fullTitle}`}`,
      source: 'googlebooks',
      title: fullTitle,
      author: authors,
      publishedYear,
      publisher,
      isbn,
      description,
      coverUrl,
      thumbnailUrl,
    });
  }
  return out;
}

function normKeyText(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function resultKeys(r: BookSearchResult): string[] {
  const keys: string[] = [];
  if (r.isbn) keys.push(`isbn:${r.isbn.toUpperCase()}`);
  const t = normKeyText(r.title);
  const firstAuthor = normKeyText(r.author.split(',')[0] ?? '');
  if (t) keys.push(`ta:${t}|${firstAuthor}`);
  return keys;
}

export function mergeBookSearchResults(
  primary: readonly BookSearchResult[],
  secondary: readonly BookSearchResult[],
  limit = 16,
): BookSearchResult[] {
  const combined = [...primary, ...secondary];
  const merged: BookSearchResult[] = [];
  const keyToIdx = new Map<string, number>();

  for (const item of combined) {
    const keys = resultKeys(item);
    let existingIdx: number | undefined;
    for (const k of keys) {
      const idx = keyToIdx.get(k);
      if (idx !== undefined) {
        existingIdx = idx;
        break;
      }
    }

    if (existingIdx === undefined) {
      const nextIdx = merged.length;
      merged.push({ ...item });
      for (const k of keys) keyToIdx.set(k, nextIdx);
    } else {
      const prev = merged[existingIdx];
      const preferIncomingCover = !prev.coverUrl && Boolean(item.coverUrl);
      merged[existingIdx] = {
        ...prev,
        author: prev.author || item.author,
        publishedYear: prev.publishedYear || item.publishedYear,
        publisher: prev.publisher || item.publisher,
        isbn: prev.isbn || item.isbn,
        description:
          item.description.length > prev.description.length ? item.description : prev.description,
        coverUrl: preferIncomingCover ? item.coverUrl : prev.coverUrl,
        thumbnailUrl: preferIncomingCover ? item.thumbnailUrl : prev.thumbnailUrl,
      };
      for (const k of resultKeys(merged[existingIdx])) {
        if (!keyToIdx.has(k)) keyToIdx.set(k, existingIdx);
      }
    }
  }

  // Sort results with covers ahead of coverless entries while preserving source relevance order
  return merged
    .map((item, idx) => ({ item, idx }))
    .sort((a, b) => {
      const hasA = Boolean(a.item.coverUrl);
      const hasB = Boolean(b.item.coverUrl);
      if (hasA !== hasB) return hasA ? -1 : 1;
      return a.idx - b.idx;
    })
    .slice(0, limit)
    .map((x) => x.item);
}

function combineSignals(signal?: AbortSignal, timeoutMs = 10_000): {
  signal: AbortSignal;
  cleanup: () => void;
} {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(new Error('Tempo esgotado na busca')), timeoutMs);
  const onAbort = () => ctrl.abort(signal?.reason);
  if (signal) {
    if (signal.aborted) ctrl.abort(signal.reason);
    else signal.addEventListener('abort', onAbort, { once: true });
  }
  return {
    signal: ctrl.signal,
    cleanup: () => {
      clearTimeout(timer);
      if (signal) signal.removeEventListener('abort', onAbort);
    },
  };
}

export async function searchBooksOnline(
  rawQuery: string,
  externalSignal?: AbortSignal,
): Promise<{ results: BookSearchResult[]; partialError?: string }> {
  const q = rawQuery.trim();
  if (!q) return { results: [] };

  const isbn = extractIsbnQuery(q);
  const { signal, cleanup } = combineSignals(externalSignal, 10_000);

  const olUrl = isbn
    ? `https://openlibrary.org/search.json?isbn=${encodeURIComponent(isbn)}&limit=10&fields=key,title,author_name,cover_i,first_publish_year,isbn,publisher,first_sentence`
    : `https://openlibrary.org/search.json?q=${encodeURIComponent(q)}&limit=12&fields=key,title,author_name,cover_i,first_publish_year,isbn,publisher,first_sentence`;

  const gbQuery = isbn ? `isbn:${isbn}` : q;
  const gbUrl = `https://www.googleapis.com/books/v1/volumes?q=${encodeURIComponent(gbQuery)}&maxResults=12&printType=books`;

  try {
    const [olRes, gbRes] = await Promise.allSettled([
      fetch(olUrl, { signal, headers: { Accept: 'application/json' } }).then(async (r) => {
        if (!r.ok) throw new Error(`Open Library (${r.status})`);
        return parseOpenLibraryResponse(await r.json());
      }),
      fetch(gbUrl, { signal, headers: { Accept: 'application/json' } }).then(async (r) => {
        if (!r.ok) throw new Error(`Google Books (${r.status})`);
        return parseGoogleBooksResponse(await r.json());
      }),
    ]);

    if (signal.aborted && externalSignal?.aborted) {
      throw new DOMException('Busca cancelada', 'AbortError');
    }

    const olOk = olRes.status === 'fulfilled' ? olRes.value : null;
    const gbOk = gbRes.status === 'fulfilled' ? gbRes.value : null;

    if (!olOk && !gbOk) {
      throw new Error(
        'Não foi possível buscar livros online. Verifique sua conexão ou envie uma capa do dispositivo.',
      );
    }

    const results = mergeBookSearchResults(gbOk ?? [], olOk ?? [], 18);
    const partialError =
      !olOk || !gbOk
        ? 'Parte dos catálogos externos não respondeu; exibindo resultados disponíveis.'
        : undefined;
    return { results, ...(partialError ? { partialError } : {}) };
  } finally {
    cleanup();
  }
}

export async function fetchCoverImageBlob(
  url: string,
  externalSignal?: AbortSignal,
): Promise<Blob | null> {
  const cleanUrl = normalizeCoverUrl(url);
  if (!cleanUrl) return null;
  const { signal, cleanup } = combineSignals(externalSignal, 8_000);
  try {
    const res = await fetch(cleanUrl, { mode: 'cors', signal });
    if (!res.ok) return null;
    const blob = await res.blob();
    if (!blob.type.startsWith('image/')) return null;
    if (blob.size < 512) return null;
    return blob;
  } catch {
    return null;
  } finally {
    cleanup();
  }
}
