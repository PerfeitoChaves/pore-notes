/**
 * Shared pure Web Crypto envelope for encrypted Pore archives (workspace backups and portable projects).
 * Zero external imports so it runs identically in browser/Vite and Node `node --test`.
 *
 * Binary layout (40-byte header + AES-256-GCM ciphertext + 16-byte tag):
 *  - bytes 0..7:   8-byte ASCII magic (`POREENC1` for backups, `POREPRJ1` for projects)
 *  - bytes 8..11:  big-endian uint32 PBKDF2-HMAC-SHA256 iterations
 *  - bytes 12..27: 16-byte random salt
 *  - bytes 28..39: 12-byte random AES-GCM IV
 *  - bytes 40..N:  AES-256-GCM ciphertext
 */

export const ENCRYPTED_MAGIC = 'POREENC1';
export const PROJECT_ENCRYPTED_MAGIC = 'POREPRJ1';
export const ARCHIVE_PBKDF2_ITERATIONS = 600_000;
export const MIN_PBKDF2_ITERATIONS = 10_000;
export const MAX_PBKDF2_ITERATIONS = 5_000_000;
export const ENCRYPTED_HEADER_BYTES = 8 + 4 + 16 + 12; // 40 bytes

export function isArchiveWebCryptoAvailable(): boolean {
  return (
    typeof globalThis !== 'undefined' &&
    typeof globalThis.crypto !== 'undefined' &&
    typeof globalThis.crypto.subtle !== 'undefined' &&
    typeof globalThis.crypto.getRandomValues === 'function'
  );
}

export function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

export function hasMagic(bytes: Uint8Array, ascii: string): boolean {
  if (bytes.length < ascii.length) return false;
  for (let i = 0; i < ascii.length; i += 1) {
    if (bytes[i] !== ascii.charCodeAt(i)) return false;
  }
  return true;
}

export function isZipMagic(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 4 &&
    bytes[0] === 0x50 &&
    bytes[1] === 0x4b &&
    bytes[2] === 0x03 &&
    bytes[3] === 0x04
  );
}

export function isEncryptedArchiveBytes(
  bytes: Uint8Array,
  magic: string = ENCRYPTED_MAGIC,
): boolean {
  return bytes.length > ENCRYPTED_HEADER_BYTES && hasMagic(bytes, magic);
}

export async function deriveArchiveAesKey(
  password: string,
  salt: Uint8Array,
  iterations: number,
): Promise<CryptoKey> {
  if (!isArchiveWebCryptoAvailable()) {
    throw new Error('Criptografia indisponível: acesse via HTTPS ou localhost.');
  }
  const encoder = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    encoder.encode(password),
    'PBKDF2',
    false,
    ['deriveKey'],
  );
  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: toArrayBuffer(salt),
      iterations,
      hash: 'SHA-256',
    },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

export async function encryptArchiveEnvelope(
  plainBytes: Uint8Array,
  password: string,
  options?: { magic?: string; iterations?: number },
): Promise<Uint8Array> {
  if (!isArchiveWebCryptoAvailable()) {
    throw new Error('Criptografia indisponível: acesse via HTTPS ou localhost.');
  }
  const magic = options?.magic ?? ENCRYPTED_MAGIC;
  if (magic.length !== 8) {
    throw new Error('Archive magic must be exactly 8 ASCII characters.');
  }
  const iterations = Math.min(
    MAX_PBKDF2_ITERATIONS,
    Math.max(MIN_PBKDF2_ITERATIONS, Math.floor(options?.iterations ?? ARCHIVE_PBKDF2_ITERATIONS)),
  );
  const salt = new Uint8Array(16);
  const iv = new Uint8Array(12);
  crypto.getRandomValues(salt);
  crypto.getRandomValues(iv);

  const key = await deriveArchiveAesKey(password, salt, iterations);
  const cipherBuf = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(iv) },
    key,
    toArrayBuffer(plainBytes),
  );
  const cipherBytes = new Uint8Array(cipherBuf);

  const out = new Uint8Array(ENCRYPTED_HEADER_BYTES + cipherBytes.length);
  for (let i = 0; i < magic.length; i += 1) {
    out[i] = magic.charCodeAt(i);
  }
  const view = new DataView(out.buffer);
  view.setUint32(8, iterations, false);
  out.set(salt, 12);
  out.set(iv, 28);
  out.set(cipherBytes, ENCRYPTED_HEADER_BYTES);
  return out;
}

export async function decryptArchiveEnvelope(
  input: ArrayBuffer | Uint8Array,
  password: string,
  options?: { acceptedMagics?: readonly string[] },
): Promise<Uint8Array | null> {
  if (!isArchiveWebCryptoAvailable() || !password) return null;
  try {
    const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
    const magics = options?.acceptedMagics ?? [ENCRYPTED_MAGIC];
    if (!magics.some((m) => hasMagic(bytes, m))) return null;
    if (bytes.length < ENCRYPTED_HEADER_BYTES + 1) return null;

    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const iterations = view.getUint32(8, false);
    if (iterations < MIN_PBKDF2_ITERATIONS || iterations > MAX_PBKDF2_ITERATIONS) return null;

    const salt = bytes.subarray(12, 28);
    const iv = bytes.subarray(28, 40);
    const cipherBytes = bytes.subarray(40);

    const key = await deriveArchiveAesKey(password, salt, iterations);
    const plainBuf = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: toArrayBuffer(iv) },
      key,
      toArrayBuffer(cipherBytes),
    );
    return new Uint8Array(plainBuf);
  } catch {
    return null;
  }
}
