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

const SAFE_DATA_IMAGE_OR_PDF_RE =
  /^data:(image\/(?:png|jpeg|jpg|gif|webp|avif|bmp)|application\/pdf);base64,([A-Za-z0-9+/=\s]+)$/i;
const SAFE_AV_DATA_MEDIA_RE = /^data:(audio|video)\/([a-z0-9.+-]+);base64,([A-Za-z0-9+/=\s]+)$/i;
const SAFE_RELATIVE_MEDIA_RE = /^\/(?!\/)[^\s<>"'`\\]*$/;

function escapeDisplayUrlMeta(url: string): string {
  return url.replace(/[<>"']/g, (ch) =>
    ch === '<' ? '%3C' : ch === '>' ? '%3E' : ch === '"' ? '%22' : '%27',
  );
}

export function sanitizeHttpMediaUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed || /[\u0000-\u001f\u007f]/.test(trimmed)) return null;
  try {
    const parsed = new URL(trimmed);
    const href = parsed.href;
    if (parsed.protocol === 'https:' && href.startsWith('https://')) {
      return escapeDisplayUrlMeta(`https://${href.slice('https://'.length)}`);
    }
    if (parsed.protocol === 'http:' && href.startsWith('http://')) {
      return escapeDisplayUrlMeta(`http://${href.slice('http://'.length)}`);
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
    return escapeDisplayUrlMeta('/' + trimmed.slice(1));
  }
  const dataMatch = SAFE_DATA_IMAGE_OR_PDF_RE.exec(trimmed);
  if (dataMatch) {
    const mime = dataMatch[1].toLowerCase();
    const payload = dataMatch[2];
    switch (mime) {
      case 'image/png':
        return escapeDisplayUrlMeta(`data:image/png;base64,${payload}`);
      case 'image/jpeg':
        return escapeDisplayUrlMeta(`data:image/jpeg;base64,${payload}`);
      case 'image/jpg':
        return escapeDisplayUrlMeta(`data:image/jpg;base64,${payload}`);
      case 'image/gif':
        return escapeDisplayUrlMeta(`data:image/gif;base64,${payload}`);
      case 'image/webp':
        return escapeDisplayUrlMeta(`data:image/webp;base64,${payload}`);
      case 'image/avif':
        return escapeDisplayUrlMeta(`data:image/avif;base64,${payload}`);
      case 'image/bmp':
        return escapeDisplayUrlMeta(`data:image/bmp;base64,${payload}`);
      case 'application/pdf':
        return escapeDisplayUrlMeta(`data:application/pdf;base64,${payload}`);
      default:
        return null;
    }
  }
  const avMatch = SAFE_AV_DATA_MEDIA_RE.exec(trimmed);
  if (avMatch) {
    const [, kind, subtype, payload] = avMatch;
    return kind.toLowerCase() === 'audio'
      ? escapeDisplayUrlMeta(`data:audio/${subtype};base64,${payload}`)
      : escapeDisplayUrlMeta(`data:video/${subtype};base64,${payload}`);
  }
  const httpUrl = sanitizeHttpMediaUrl(trimmed);
  if (httpUrl) return httpUrl;
  try {
    const parsed = new URL(trimmed);
    const href = parsed.href;
    if (parsed.protocol === 'blob:' && href.startsWith('blob:')) {
      return escapeDisplayUrlMeta(`blob:${href.slice('blob:'.length)}`);
    }
    if (parsed.protocol === 'capacitor:' && href.startsWith('capacitor://')) {
      return escapeDisplayUrlMeta(`capacitor://${href.slice('capacitor://'.length)}`);
    }
  } catch {
    return null;
  }
  return null;
}
