export function normalizeMimeType(mime: string): string {
  return mime.split(';')[0].trim().toLowerCase();
}

export function isSvgMedia(mime: string, name?: string): boolean {
  return normalizeMimeType(mime) === 'image/svg+xml' || Boolean(name?.toLowerCase().endsWith('.svg'));
}

export async function hasPdfMagic(blob: Blob): Promise<boolean> {
  try {
    const buf = new Uint8Array(await blob.slice(0, 5).arrayBuffer());
    return (
      buf.length >= 5 &&
      buf[0] === 0x25 &&
      buf[1] === 0x50 &&
      buf[2] === 0x44 &&
      buf[3] === 0x46 &&
      buf[4] === 0x2d
    );
  } catch {
    return false;
  }
}

export function isSafeLinkUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed || /[\u0000-\u001f\u007f]/.test(trimmed)) return false;
  if (/^mailto:[^\s]+$/i.test(trimmed)) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

const SAFE_DATA_PREFIXES = [
  'data:image/png;base64,',
  'data:image/jpeg;base64,',
  'data:image/jpg;base64,',
  'data:image/gif;base64,',
  'data:image/webp;base64,',
  'data:image/avif;base64,',
  'data:image/bmp;base64,',
  'data:application/pdf;base64,',
] as const;
const SAFE_AV_DATA_MEDIA_RE = /^data:(audio|video)\/([a-z0-9.+-]+);base64,([A-Za-z0-9+/=\s]+)$/i;
const SAFE_BASE64_RE = /^[A-Za-z0-9+/=\s]+$/;
const SAFE_RELATIVE_MEDIA_RE = /^\/(?!\/)[^\s<>"'`\\]*$/;

export function sanitizeHttpMediaUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed || /[\u0000-\u001f\u007f]/.test(trimmed)) return null;
  try {
    const parsed = new URL(trimmed);
    const href = parsed.href;
    if (parsed.protocol === 'https:' && href.startsWith('https://')) {
      return `https://${href.slice('https://'.length)}`;
    }
    if (parsed.protocol === 'http:' && href.startsWith('http://')) {
      return `http://${href.slice('http://'.length)}`;
    }
  } catch {
    return null;
  }
  return null;
}

export function sanitizeDisplayMediaUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed || /[\u0000-\u001f\u007f]/.test(trimmed)) return null;
  if (SAFE_RELATIVE_MEDIA_RE.test(trimmed) && trimmed.startsWith('/')) {
    return '/' + trimmed.slice(1);
  }
  const lower = trimmed.toLowerCase();
  for (const prefix of SAFE_DATA_PREFIXES) {
    if (lower.startsWith(prefix)) {
      const payload = trimmed.slice(prefix.length);
      return SAFE_BASE64_RE.test(payload) ? `${prefix}${payload}` : null;
    }
  }
  const avMatch = SAFE_AV_DATA_MEDIA_RE.exec(trimmed);
  if (avMatch) {
    const [, kind, subtype, payload] = avMatch;
    return kind.toLowerCase() === 'audio'
      ? `data:audio/${subtype};base64,${payload}`
      : `data:video/${subtype};base64,${payload}`;
  }
  const httpUrl = sanitizeHttpMediaUrl(trimmed);
  if (httpUrl) return httpUrl;
  try {
    const parsed = new URL(trimmed);
    const href = parsed.href;
    if (parsed.protocol === 'blob:' && href.startsWith('blob:')) {
      return `blob:${href.slice('blob:'.length)}`;
    }
    if (parsed.protocol === 'capacitor:' && href.startsWith('capacitor://')) {
      return `capacitor://${href.slice('capacitor://'.length)}`;
    }
  } catch {
    return null;
  }
  return null;
}
