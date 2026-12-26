import type { LockSecretMode, NoteLockPayload } from '../types/note';
import { extractAllMediaIdsFromText } from './mediaRefs.ts';

export const PBKDF2_ITERATIONS = 600_000;
export const LEGACY_PBKDF2_ITERATIONS = 100_000;

const PIN_ATTEMPTS_STORAGE_KEY = 'pore.pinAttempts.v1';
const VALID_LOCK_MODES = new Set<LockSecretMode>(['pin4', 'pin6', 'passphrase']);

interface PinAttemptEntry {
  attempts: number;
  lockedUntil: number;
}

export interface SessionNoteKey {
  key: CryptoKey;
  salt: string;
  iter: number;
  mode: LockSecretMode;
  hideTitle: boolean;
}

const sessionKeys = new Map<string, SessionNoteKey>();
const memoryAttemptStore = new Map<string, PinAttemptEntry>();

export function isWebCryptoAvailable(): boolean {
  return (
    typeof crypto !== 'undefined' &&
    Boolean(crypto.subtle) &&
    typeof crypto.getRandomValues === 'function'
  );
}

export function inferSecretMode(secret: string): LockSecretMode {
  if (/^\d{4}$/.test(secret)) return 'pin4';
  if (/^\d{6}$/.test(secret)) return 'pin6';
  return 'passphrase';
}

export function isValidSecret(
  secret: string,
  mode?: LockSecretMode,
  forDecrypt = false,
): boolean {
  if (mode === 'pin4') return /^\d{4}$/.test(secret);
  if (mode === 'pin6') return /^\d{6}$/.test(secret);
  if (mode === 'passphrase') {
    const minLen = forDecrypt ? 4 : 6;
    return secret.length >= minLen && secret.length <= 128;
  }
  return /^\d{4}$/.test(secret) || /^\d{6}$/.test(secret) || (secret.length >= 6 && secret.length <= 128);
}

export function isValidPin(pin: string): boolean {
  return /^\d{4}$/.test(pin) || /^\d{6}$/.test(pin);
}

export const MIN_PBKDF2_ITERATIONS = 10_000;
export const MAX_PBKDF2_ITERATIONS = 5_000_000;

/** The lock of a stored or imported page, or nothing if it is not one. */
export function normalizeLockPayload(raw: unknown): NoteLockPayload | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const candidate = raw as Record<string, unknown>;
  if (
    (candidate.v === 'aes-gcm' || candidate.v === 'fallback') &&
    typeof candidate.salt === 'string' &&
    typeof candidate.iv === 'string' &&
    typeof candidate.ciphertext === 'string'
  ) {
    const mode =
      typeof candidate.mode === 'string' && VALID_LOCK_MODES.has(candidate.mode as LockSecretMode)
        ? (candidate.mode as LockSecretMode)
        : undefined;
    const iter =
      typeof candidate.iter === 'number' &&
      Number.isInteger(candidate.iter) &&
      candidate.iter >= MIN_PBKDF2_ITERATIONS &&
      candidate.iter <= MAX_PBKDF2_ITERATIONS
        ? candidate.iter
        : undefined;
    if (candidate.iter !== undefined && iter === undefined) return undefined;
    const hideTitle = Boolean(candidate.hideTitle);
    // A list that is not whole is worse than none: what it lacks would look unused.
    const media =
      Array.isArray(candidate.media) && candidate.media.every((id): id is string => typeof id === 'string')
        ? candidate.media
        : undefined;
    return {
      v: candidate.v,
      salt: candidate.salt,
      iv: candidate.iv,
      ciphertext: candidate.ciphertext,
      ...(iter !== undefined ? { iter } : {}),
      ...(mode !== undefined ? { mode } : {}),
      ...(hideTitle ? { hideTitle: true } : {}),
      ...(media ? { media } : {}),
    };
  }
  return undefined;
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
  if (typeof crypto === 'undefined' || typeof crypto.getRandomValues !== 'function') {
    throw new Error('Web Crypto indisponível neste ambiente.');
  }
  const arr = new Uint8Array(length);
  crypto.getRandomValues(arr);
  return arr;
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

async function deriveAesKey(
  secret: string,
  salt: Uint8Array,
  iterations = PBKDF2_ITERATIONS,
): Promise<CryptoKey> {
  if (!isWebCryptoAvailable()) {
    throw new Error('Criptografia indisponível: acesse via HTTPS ou localhost.');
  }
  const encoder = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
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

/* ─────────────────────────── Session Key Registry ─────────────────────────── */

export function hasActiveSessionKey(noteId: string): boolean {
  return sessionKeys.has(noteId);
}

export function getActiveSessionKey(noteId: string): SessionNoteKey | undefined {
  return sessionKeys.get(noteId);
}

export function setActiveSessionKey(noteId: string, sk: SessionNoteKey): void {
  sessionKeys.set(noteId, sk);
}

export function clearSessionKey(noteId: string): void {
  sessionKeys.delete(noteId);
}

export function clearAllSessionKeys(): void {
  sessionKeys.clear();
}

export async function createSessionKeyForSecret(
  secret: string,
  mode: LockSecretMode = inferSecretMode(secret),
  hideTitle = false,
): Promise<SessionNoteKey> {
  if (!isWebCryptoAvailable()) {
    throw new Error('Criptografia indisponível: acesse via HTTPS ou localhost.');
  }
  if (!isValidSecret(secret, mode)) {
    throw new Error('Segredo inválido para o modo selecionado.');
  }
  const saltBytes = randomBytes(16);
  const key = await deriveAesKey(secret, saltBytes, PBKDF2_ITERATIONS);
  return {
    key,
    salt: bytesToBase64(saltBytes),
    iter: PBKDF2_ITERATIONS,
    mode,
    hideTitle,
  };
}

export async function encryptWithSessionKey(
  data: { content: string; title?: string; icon?: string },
  sk: SessionNoteKey,
): Promise<NoteLockPayload> {
  if (!isWebCryptoAvailable()) {
    throw new Error('Criptografia indisponível: acesse via HTTPS ou localhost.');
  }
  const iv = randomBytes(12);
  const encoder = new TextEncoder();
  const payloadObj: { ok: string; content: string; title?: string; icon?: string } = {
    ok: 'pore',
    content: data.content,
  };
  if (sk.hideTitle) {
    payloadObj.title = data.title ?? '';
    payloadObj.icon = data.icon ?? '';
  }
  const payloadBytes = encoder.encode(JSON.stringify(payloadObj));
  const encrypted = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(iv) },
    sk.key,
    toArrayBuffer(payloadBytes),
  );
  return {
    v: 'aes-gcm',
    salt: sk.salt,
    iv: bytesToBase64(iv),
    ciphertext: bytesToBase64(new Uint8Array(encrypted)),
    iter: sk.iter,
    mode: sk.mode,
    ...(sk.hideTitle ? { hideTitle: true } : {}),
    // In the open, or no file could ever be erased: any of them might be used in here.
    media: extractAllMediaIdsFromText(`${data.content}\n${data.icon ?? ''}`),
  };
}

export async function createLockedNoteSession(
  data: { content: string; title?: string; icon?: string },
  secret: string,
  options?: { mode?: LockSecretMode; hideTitle?: boolean },
): Promise<{ payload: NoteLockPayload; sessionKey: SessionNoteKey }> {
  const mode = options?.mode ?? inferSecretMode(secret);
  const hideTitle = Boolean(options?.hideTitle);
  const sessionKey = await createSessionKeyForSecret(secret, mode, hideTitle);
  const payload = await encryptWithSessionKey(data, sessionKey);
  return { payload, sessionKey };
}

/**
 * Encrypts note content using Web Crypto PBKDF2 (600k iterations) + AES-GCM (256-bit).
 */
export async function encryptNoteContent(
  content: string,
  secret: string,
  options?: { mode?: LockSecretMode; hideTitle?: boolean; title?: string; icon?: string },
): Promise<NoteLockPayload> {
  const { payload } = await createLockedNoteSession(
    { content, title: options?.title, icon: options?.icon },
    secret,
    options,
  );
  return payload;
}

/**
 * Decrypts locked note payload and returns decrypted data plus a non-extractable session key.
 * Legacy 100k-iteration AES-GCM or `fallback` payloads are automatically flagged for upgrade.
 */
export async function decryptNotePayload(
  lock: NoteLockPayload,
  secret: string,
): Promise<{
  content: string;
  title?: string;
  icon?: string;
  sessionKey: SessionNoteKey;
  previousSessionKey?: SessionNoteKey;
  needsMigration: boolean;
} | null> {
  if (!isValidSecret(secret, lock.mode, true)) return null;
  if (!isWebCryptoAvailable()) return null;

  try {
    const decoder = new TextDecoder();
    const effectiveMode: LockSecretMode = lock.mode ?? inferSecretMode(secret);
    const hideTitle = Boolean(lock.hideTitle);

    if (lock.v === 'aes-gcm') {
      const salt = base64ToBytes(lock.salt);
      const iv = base64ToBytes(lock.iv);
      const cipherBytes = base64ToBytes(lock.ciphertext);
      if (
        typeof lock.iter === 'number' &&
        (!Number.isInteger(lock.iter) || lock.iter < MIN_PBKDF2_ITERATIONS || lock.iter > MAX_PBKDF2_ITERATIONS)
      ) {
        return null;
      }
      const iterations =
        typeof lock.iter === 'number' ? lock.iter : LEGACY_PBKDF2_ITERATIONS;
      const key = await deriveAesKey(secret, salt, iterations);
      const decrypted = await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: toArrayBuffer(iv) },
        key,
        toArrayBuffer(cipherBytes),
      );
      const parsed = JSON.parse(decoder.decode(decrypted)) as {
        ok?: string;
        content?: string;
        title?: string;
        icon?: string;
      };
      if (parsed.ok !== 'pore' || typeof parsed.content !== 'string') return null;

      const currentKey: SessionNoteKey = {
        key,
        salt: lock.salt,
        iter: iterations,
        mode: effectiveMode,
        hideTitle,
      };
      const needsMigration = iterations < PBKDF2_ITERATIONS;
      const sessionKey = needsMigration
        ? await createSessionKeyForSecret(secret, effectiveMode, hideTitle)
        : currentKey;

      return {
        content: parsed.content,
        ...(hideTitle ? { title: parsed.title ?? '', icon: parsed.icon ?? '' } : {}),
        sessionKey,
        ...(needsMigration ? { previousSessionKey: currentKey } : {}),
        needsMigration,
      };
    }

    // Legacy fallback decryption (read-only migration path)
    const cipherBytes = base64ToBytes(lock.ciphertext);
    const stream = fnv1aKeystream(`${secret}:${lock.salt}:${lock.iv}`, cipherBytes.length);
    const plainBytes = new Uint8Array(cipherBytes.length);
    for (let i = 0; i < cipherBytes.length; i += 1) {
      plainBytes[i] = cipherBytes[i] ^ stream[i];
    }
    const parsed = JSON.parse(decoder.decode(plainBytes)) as {
      ok?: string;
      content?: string;
      title?: string;
      icon?: string;
    };
    if (parsed.ok !== 'pore' || typeof parsed.content !== 'string') return null;

    const sessionKey = await createSessionKeyForSecret(secret, effectiveMode, hideTitle);
    return {
      content: parsed.content,
      ...(hideTitle ? { title: parsed.title ?? '', icon: parsed.icon ?? '' } : {}),
      sessionKey,
      needsMigration: true,
    };
  } catch {
    return null;
  }
}

/**
 * Decrypts locked note content using the secret. Returns null if secret is incorrect.
 */
export async function decryptNoteContent(
  lock: NoteLockPayload,
  secret: string,
): Promise<string | null> {
  const res = await decryptNotePayload(lock, secret);
  return res ? res.content : null;
}

/* ─────────────────────────── Binary Media Crypto ─────────────────────────── */

export async function encryptBytesWithSessionKey(
  plain: ArrayBuffer,
  sk: SessionNoteKey,
): Promise<{ iv: string; ciphertext: ArrayBuffer }> {
  if (!isWebCryptoAvailable()) {
    throw new Error('Criptografia indisponível: acesse via HTTPS ou localhost.');
  }
  const iv = randomBytes(12);
  const ciphertext = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(iv) },
    sk.key,
    plain,
  );
  return {
    iv: bytesToBase64(iv),
    ciphertext,
  };
}

export async function decryptBytesWithSessionKey(
  ivB64: string,
  ciphertext: ArrayBuffer,
  sk: SessionNoteKey,
): Promise<ArrayBuffer | null> {
  if (!isWebCryptoAvailable()) return null;
  try {
    const iv = base64ToBytes(ivB64);
    return await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: toArrayBuffer(iv) },
      sk.key,
      ciphertext,
    );
  } catch {
    return null;
  }
}

/* ─────────────────────────── Rate Limiting ─────────────────────────── */

function readAttemptMap(): Record<string, PinAttemptEntry> {
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(PIN_ATTEMPTS_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Record<string, PinAttemptEntry>;
        if (parsed && typeof parsed === 'object') return parsed;
      }
      return {};
    }
  } catch {
    // Fall through to in-memory map
  }
  return Object.fromEntries(memoryAttemptStore.entries());
}

function writeAttemptMap(map: Record<string, PinAttemptEntry>): void {
  memoryAttemptStore.clear();
  for (const [k, v] of Object.entries(map)) {
    memoryAttemptStore.set(k, v);
  }
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(PIN_ATTEMPTS_STORAGE_KEY, JSON.stringify(map));
    }
  } catch {
    // Ignore storage errors
  }
}

function computeCooldownMs(attempts: number): number {
  if (attempts <= 3) return 0;
  if (attempts === 4) return 5_000;
  if (attempts === 5) return 15_000;
  if (attempts === 6) return 30_000;
  return Math.min(300_000, 60_000 * Math.pow(2, attempts - 7));
}

export function getPinLockoutRemainingMs(noteId: string): number {
  const map = readAttemptMap();
  const entry = Object.prototype.hasOwnProperty.call(map, noteId) ? map[noteId] : undefined;
  if (!entry) return 0;
  return Math.max(0, entry.lockedUntil - Date.now());
}

export function recordFailedPinAttempt(noteId: string): {
  attempts: number;
  cooldownMs: number;
} {
  const map = readAttemptMap();
  const prev = Object.prototype.hasOwnProperty.call(map, noteId) ? map[noteId] : undefined;
  const attempts = (prev?.attempts ?? 0) + 1;
  const cooldownMs = computeCooldownMs(attempts);
  map[noteId] = {
    attempts,
    lockedUntil: cooldownMs > 0 ? Date.now() + cooldownMs : 0,
  };
  writeAttemptMap(map);
  return { attempts, cooldownMs };
}

export function clearPinAttempts(noteId: string): void {
  const map = readAttemptMap();
  if (!Object.prototype.hasOwnProperty.call(map, noteId)) return;
  delete map[noteId];
  writeAttemptMap(map);
}
