const ALPHABET = '0123456789abcdefghijklmnopqrstuvwxyz';

/** Cryptographically strong base-36 token (browser, WebView, and Node 22+). */
export function randomToken(length = 8): string {
  const bytes = new Uint8Array(length);
  globalThis.crypto.getRandomValues(bytes);
  let out = '';
  for (let i = 0; i < length; i += 1) {
    out += ALPHABET[bytes[i] % ALPHABET.length];
  }
  return out;
}
