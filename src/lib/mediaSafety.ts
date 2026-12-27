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

const SAFE_DATA_MEDIA_RE =
  /^data:(?:image\/(?:png|jpe?g|gif|webp|avif|bmp)|audio\/[a-z0-9.+-]+|video\/[a-z0-9.+-]+|application\/pdf);base64,[A-Za-z0-9+/=\s]+$/i;
const SAFE_RELATIVE_MEDIA_RE = /^\/(?!\/)[^\s<>"'`\\]*$/;

export function sanitizeDisplayMediaUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed || /[\u0000-\u001f\u007f]/.test(trimmed)) return null;
  if (SAFE_RELATIVE_MEDIA_RE.test(trimmed)) return trimmed;
  if (SAFE_DATA_MEDIA_RE.test(trimmed)) return trimmed;
  try {
    const parsed = new URL(trimmed);
    if (
      parsed.protocol === 'https:' ||
      parsed.protocol === 'http:' ||
      parsed.protocol === 'blob:' ||
      parsed.protocol === 'capacitor:'
    ) {
      return parsed.href;
    }
  } catch {
    return null;
  }
  return null;
}
