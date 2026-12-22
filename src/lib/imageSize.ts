/**
 * Reads a picture's size from the first bytes of its file, without decoding
 * it. The gallery needs every shape before it can lay out a single row, and
 * decoding a phone's worth of photos just for that would take seconds.
 */

export interface ImageSize {
  width: number;
  height: number;
}

/** Where the size nearly always is; and past the metadata some cameras write before it. */
export const IMAGE_HEAD_BYTES = [48 * 1024, 512 * 1024];

const ascii = (b: Uint8Array, at: number, length: number) =>
  String.fromCharCode(...b.subarray(at, at + length));

/** EXIF orientation: 5 to 8 mean the picture is stored lying on its side. */
function exifOrientation(b: Uint8Array, start: number, end: number): number {
  if (ascii(b, start, 4) !== 'Exif') return 1;
  const tiff = start + 6;
  const little = ascii(b, tiff, 2) === 'II';
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (tiff + 8 > end) return 1;
  const dir = tiff + view.getUint32(tiff + 4, little);
  if (dir + 2 > end) return 1;
  const entries = view.getUint16(dir, little);
  for (let i = 0; i < entries; i++) {
    const at = dir + 2 + i * 12;
    if (at + 10 > end) return 1;
    if (view.getUint16(at, little) === 0x0112) return view.getUint16(at + 8, little);
  }
  return 1;
}

function jpegSize(b: Uint8Array): ImageSize | null {
  let at = 2;
  let sideways = false;
  while (at + 9 < b.length) {
    if (b[at] !== 0xff) return null;
    const marker = b[at + 1];
    if (marker === 0xff) {
      at += 1;
      continue;
    }
    const length = (b[at + 2] << 8) | b[at + 3];
    // The frame headers are C0 to CF, except the tables that share the range.
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      const height = (b[at + 5] << 8) | b[at + 6];
      const width = (b[at + 7] << 8) | b[at + 8];
      return sideways ? { width: height, height: width } : { width, height };
    }
    if (marker === 0xe1) sideways ||= exifOrientation(b, at + 4, Math.min(b.length, at + 2 + length)) >= 5;
    if (length < 2) return null;
    at += 2 + length;
  }
  return null;
}

function webpSize(b: Uint8Array): ImageSize | null {
  const kind = ascii(b, 12, 4);
  if (kind === 'VP8X') {
    return {
      width: 1 + (b[24] | (b[25] << 8) | (b[26] << 16)),
      height: 1 + (b[27] | (b[28] << 8) | (b[29] << 16)),
    };
  }
  if (kind === 'VP8L') {
    return {
      width: 1 + (b[21] | ((b[22] & 0x3f) << 8)),
      height: 1 + ((b[22] >> 6) | (b[23] << 2) | ((b[24] & 0x0f) << 10)),
    };
  }
  if (kind === 'VP8 ') {
    return { width: (b[26] | (b[27] << 8)) & 0x3fff, height: (b[28] | (b[29] << 8)) & 0x3fff };
  }
  return null;
}

/** The size as shown on screen, or null when the format is not one of these. */
export function readImageSize(b: Uint8Array): ImageSize | null {
  if (b.length < 30) return null;
  let size: ImageSize | null = null;
  if (b[0] === 0x89 && ascii(b, 1, 3) === 'PNG') {
    const view = new DataView(b.buffer, b.byteOffset, b.byteLength);
    size = { width: view.getUint32(16), height: view.getUint32(20) };
  } else if (ascii(b, 0, 3) === 'GIF') {
    size = { width: b[6] | (b[7] << 8), height: b[8] | (b[9] << 8) };
  } else if (b[0] === 0xff && b[1] === 0xd8) {
    size = jpegSize(b);
  } else if (ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 4) === 'WEBP') {
    size = webpSize(b);
  }
  return size && size.width > 0 && size.height > 0 ? size : null;
}
