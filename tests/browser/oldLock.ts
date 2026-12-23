// How versions up to 1.0.101 locked the Drive folder with a passphrase. The app no longer does it, and
// still has to open what they left: this is that format, written apart from the app's own code.
type Bytes = Uint8Array<ArrayBuffer>;
/** One call to the pretend Drive, with the path that comes after the account. */
export type Send = (method: string, path: string, body?: Bytes) => Promise<Bytes>;

const text = (s: string) => new TextEncoder().encode(s) as Bytes;
const read = (b: Bytes) => new TextDecoder().decode(b);
const base64 = (b: Bytes) => btoa(String.fromCharCode(...b));
const join = async (...parts: BlobPart[]) => new Uint8Array(await new Blob(parts).arrayBuffer());

async function seal(key: CryptoKey, plain: Bytes): Promise<Bytes> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  return join('PEK1', iv, await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plain));
}

const files = async (send: Send) =>
  JSON.parse(read(await send('GET', '/drive/v3/files'))).files as { id: string; name: string; appProperties: object }[];

/** Locks every file of the folder where it is, and gives the key that such a device keeps. */
export async function lockFolder(send: Send, passphrase: string): Promise<CryptoKey> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const base = await crypto.subtle.importKey('raw', text(passphrase.normalize('NFKC')), 'PBKDF2', false, ['deriveKey']);
  const key = await crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations: 600_000, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'],
  );
  for (const { id, name, appProperties } of await files(send)) {
    const plain = await send('GET', `/drive/v3/files/${id}?alt=media`);
    const locked = name === 'pore-sync.json'
      ? text(JSON.stringify({ ...JSON.parse(read(plain)), encrypted: true, salt: base64(salt), check: base64(await seal(key, text('pore-ok'))) }))
      : await seal(key, plain);
    const b = '--old';
    await send('PATCH', `/upload/drive/v3/files/${id}`,
      await join(`${b}\r\n\r\n${JSON.stringify({ appProperties })}\r\n${b}\r\n\r\n`, locked, `\r\n${b}--`));
  }
  return key;
}

/** Names of the files that only the key opens. */
export async function lockedFiles(send: Send): Promise<string[]> {
  const found: string[] = [];
  for (const { id, name } of await files(send)) {
    if (read(await send('GET', `/drive/v3/files/${id}?alt=media`)).startsWith('PEK1')) found.push(name);
  }
  return found;
}
