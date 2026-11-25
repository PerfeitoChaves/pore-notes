import type { NoteLockPayload } from '../types/note';

const PBKDF2_ITERATIONS = 100_000;

export function isValidPin(pin: string): boolean {
  return /^\d{4}$/.test(pin);
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 8192;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function randomBytes(length: number): Uint8Array {
  const arr = new Uint8Array(length);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(arr);
  } else {
    for (let i = 0; i < length; i += 1) {
      arr[i] = Math.floor(Math.random() * 256);
    }
  }
  return arr;
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

async function deriveAesKey(pin: string, salt: Uint8Array): Promise<CryptoKey> {
  const encoder = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    encoder.encode(pin),
    'PBKDF2',
    false,
    ['deriveKey'],
  );
  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: toArrayBuffer(salt),
      iterations: PBKDF2_ITERATIONS,
      hash: 'SHA-256',
    },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

function fnv1aKeystream(seed: string, length: number): Uint8Array {
  const out = new Uint8Array(length);
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < seed.length; i += 1) {
    h1 ^= seed.charCodeAt(i);
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= seed.charCodeAt(i);
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  for (let i = 0; i < length; i += 1) {
    h1 ^= (h2 >>> 16) ^ i;
    h1 = Math.imul(h1, 0x01000193);
    h2 = Math.imul(h2 ^ h1, 0xc2b2ae35);
    out[i] = ((h1 ^ h2) >>> ((i % 4) * 8)) & 0xff;
  }
  return out;
}

/**
 * Encrypts note content with a 4-digit PIN using Web Crypto PBKDF2 + AES-GCM (256-bit).
 */
export async function encryptNoteContent(
  content: string,
  pin: string,
): Promise<NoteLockPayload> {
  if (!isValidPin(pin)) {
    throw new Error('O PIN deve conter exatamente 4 dígitos numéricos.');
  }

  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const encoder = new TextEncoder();
  const payloadBytes = encoder.encode(JSON.stringify({ ok: 'pore', content }));

  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const key = await deriveAesKey(pin, salt);
    const encrypted = await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv: toArrayBuffer(iv) },
      key,
      toArrayBuffer(payloadBytes),
    );
    return {
      v: 'aes-gcm',
      salt: bytesToBase64(salt),
      iv: bytesToBase64(iv),
      ciphertext: bytesToBase64(new Uint8Array(encrypted)),
    };
  }

  // Fallback obfuscation when Web Crypto Subtle is unavailable (e.g. non-localhost HTTP)
  const saltB64 = bytesToBase64(salt);
  const ivB64 = bytesToBase64(iv);
  const stream = fnv1aKeystream(`${pin}:${saltB64}:${ivB64}`, payloadBytes.length);
  const xored = new Uint8Array(payloadBytes.length);
  for (let i = 0; i < payloadBytes.length; i += 1) {
    xored[i] = payloadBytes[i] ^ stream[i];
  }
  return {
    v: 'fallback',
    salt: saltB64,
    iv: ivB64,
    ciphertext: bytesToBase64(xored),
  };
}

/**
 * Decrypts locked note content using the 4-digit PIN. Returns null if PIN is incorrect.
 */
export async function decryptNoteContent(
  lock: NoteLockPayload,
  pin: string,
): Promise<string | null> {
  if (!isValidPin(pin)) return null;

  try {
    const decoder = new TextDecoder();

    if (lock.v === 'aes-gcm') {
      if (typeof crypto === 'undefined' || !crypto.subtle) return null;
      const salt = base64ToBytes(lock.salt);
      const iv = base64ToBytes(lock.iv);
      const cipherBytes = base64ToBytes(lock.ciphertext);
      const key = await deriveAesKey(pin, salt);
      const decrypted = await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: toArrayBuffer(iv) },
        key,
        toArrayBuffer(cipherBytes),
      );
      const parsed = JSON.parse(decoder.decode(decrypted)) as { ok?: string; content?: string };
      return parsed.ok === 'pore' && typeof parsed.content === 'string'
        ? parsed.content
        : null;
    }

    const cipherBytes = base64ToBytes(lock.ciphertext);
    const stream = fnv1aKeystream(`${pin}:${lock.salt}:${lock.iv}`, cipherBytes.length);
    const plainBytes = new Uint8Array(cipherBytes.length);
    for (let i = 0; i < cipherBytes.length; i += 1) {
      plainBytes[i] = cipherBytes[i] ^ stream[i];
    }
    const parsed = JSON.parse(decoder.decode(plainBytes)) as { ok?: string; content?: string };
    return parsed.ok === 'pore' && typeof parsed.content === 'string'
      ? parsed.content
      : null;
  } catch {
    return null;
  }
}
