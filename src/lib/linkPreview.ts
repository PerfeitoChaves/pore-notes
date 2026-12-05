import { useEffect, useState } from 'react';

/** What the local server (`/__pore_web/preview`) reads from a page's <head>. */
export interface LinkPreview {
  url: string;
  title: string;
  description: string;
  image: string;
  siteName: string;
  favicon: string;
}

export type LinkPreviewState =
  | { status: 'idle' | 'loading' }
  | { status: 'ready'; preview: LinkPreview }
  | { status: 'error' };

const STORAGE_KEY = 'pore_link_previews_v1';
const CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const FAILURE_TTL_MS = 10 * 60 * 1000;
const MAX_STORED = 300;

interface StoredEntry {
  at: number;
  preview: LinkPreview;
}

const memory = new Map<string, StoredEntry>();
const failures = new Map<string, number>();
const inflight = new Map<string, Promise<LinkPreview | null>>();
let storageLoaded = false;

function loadStorage(): void {
  if (storageLoaded) return;
  storageLoaded = true;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as Record<string, StoredEntry>;
    const now = Date.now();
    for (const [url, entry] of Object.entries(parsed)) {
      if (entry && typeof entry.at === 'number' && now - entry.at < CACHE_TTL_MS && entry.preview) {
        memory.set(url, entry);
      }
    }
  } catch {
    // Corrupt cache: start fresh
  }
}

function persistStorage(): void {
  try {
    const entries = [...memory.entries()].sort((a, b) => b[1].at - a[1].at).slice(0, MAX_STORED);
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(Object.fromEntries(entries)));
  } catch {
    // Quota or private mode: memory cache still works
  }
}

function str(value: unknown, max: number): string {
  return typeof value === 'string' ? value.slice(0, max) : '';
}

function httpUrl(value: unknown): string {
  const raw = str(value, 2048);
  return /^https?:\/\//i.test(raw) ? raw : '';
}

function sanitize(raw: unknown, requestedUrl: string): LinkPreview | null {
  if (!raw || typeof raw !== 'object') return null;
  const p = raw as Record<string, unknown>;
  return {
    url: httpUrl(p.url) || requestedUrl,
    title: str(p.title, 200),
    description: str(p.description, 300),
    image: httpUrl(p.image),
    siteName: str(p.siteName, 80),
    favicon: httpUrl(p.favicon),
  };
}

export function isPreviewableUrl(url: string): boolean {
  return /^https?:\/\/[^\s/$.?#].[^\s]*$/i.test(url.trim());
}

export function getCachedLinkPreview(url: string): LinkPreview | null {
  loadStorage();
  return memory.get(url)?.preview ?? null;
}

/** Fetches (once) and caches the preview of a public http(s) URL. Resolves null when unavailable. */
export function fetchLinkPreview(url: string): Promise<LinkPreview | null> {
  const key = url.trim();
  if (!isPreviewableUrl(key)) return Promise.resolve(null);
  const cached = getCachedLinkPreview(key);
  if (cached) return Promise.resolve(cached);
  const failedAt = failures.get(key);
  if (failedAt && Date.now() - failedAt < FAILURE_TTL_MS) return Promise.resolve(null);
  const pending = inflight.get(key);
  if (pending) return pending;

  const request = fetch(`/__pore_web/preview?url=${encodeURIComponent(key)}`, {
    headers: { 'X-Pore-Client': '1' },
  })
    .then(async (res) => {
      const data = (await res.json().catch(() => null)) as { ok?: boolean; preview?: unknown } | null;
      const preview = data?.ok ? sanitize(data.preview, key) : null;
      if (!preview) {
        failures.set(key, Date.now());
        return null;
      }
      memory.set(key, { at: Date.now(), preview });
      persistStorage();
      return preview;
    })
    .catch(() => {
      failures.set(key, Date.now());
      return null;
    })
    .finally(() => {
      inflight.delete(key);
    });
  inflight.set(key, request);
  return request;
}

/** React hook: preview for `url`, fetched only while `enabled`. */
export function useLinkPreview(url: string, enabled = true): LinkPreviewState {
  const [state, setState] = useState<LinkPreviewState>(() => {
    const cached = enabled ? getCachedLinkPreview(url.trim()) : null;
    return cached ? { status: 'ready', preview: cached } : { status: 'idle' };
  });

  useEffect(() => {
    if (!enabled || !isPreviewableUrl(url)) {
      setState({ status: 'idle' });
      return;
    }
    const cached = getCachedLinkPreview(url.trim());
    if (cached) {
      setState({ status: 'ready', preview: cached });
      return;
    }
    let alive = true;
    setState({ status: 'loading' });
    void fetchLinkPreview(url).then((preview) => {
      if (!alive) return;
      setState(preview ? { status: 'ready', preview } : { status: 'error' });
    });
    return () => {
      alive = false;
    };
  }, [url, enabled]);

  return state;
}

export function getUrlHost(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}
