/**
 * A file whose bytes stay in this page's memory. Chromium keeps a Blob on its
 * own side, and writes it to a folder of the profile, in the clear, when it is
 * large or memory runs short: no place for what comes out of the Cofre. This
 * reads like a Blob, so whatever takes one takes it too.
 */
export class HeldBytes implements Blob {
  readonly size: number;
  readonly type: string;
  readonly #held: Uint8Array<ArrayBuffer>;

  constructor(held: Uint8Array<ArrayBuffer>, type = '') {
    this.#held = held;
    this.size = held.byteLength;
    this.type = type;
  }

  /** A copy, as with a Blob: whoever asks may hand it to a worker and lose it. */
  async bytes(): Promise<Uint8Array<ArrayBuffer>> {
    return this.#held.slice();
  }

  async arrayBuffer(): Promise<ArrayBuffer> {
    return (await this.bytes()).buffer;
  }

  async text(): Promise<string> {
    return new TextDecoder().decode(this.#held);
  }

  slice(start?: number, end?: number, type = ''): HeldBytes {
    return new HeldBytes(this.#held.subarray(start, end), type);
  }

  stream(): ReadableStream<Uint8Array<ArrayBuffer>> {
    return new ReadableStream({
      start: (out) => {
        out.enqueue(this.#held.slice());
        out.close();
      },
    });
  }

  /** The bytes written out as an address, since one of `createObjectURL` needs a Blob. */
  address(): string {
    return `data:${this.type};base64,${base64Of(this.#held)}`;
  }
}

function base64Of(bytes: Uint8Array & { toBase64?: () => string }): string {
  // Older browsers do not have it, and take seconds where it takes a blink.
  if (bytes.toBase64) return bytes.toBase64();
  let text = '';
  // In pieces: a call takes only so many arguments.
  for (let at = 0; at < bytes.length; at += 0x8000) text += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
  return btoa(text);
}

/** Something found inside a file, held when the file is. */
export const insideOf = (file: Blob, bytes: Uint8Array, type: string): Blob =>
  file instanceof HeldBytes
    ? new HeldBytes(bytes as Uint8Array<ArrayBuffer>, type)
    : new Blob([bytes as Uint8Array<ArrayBuffer>], { type });

/** An address to show a file from. One of a Blob has to be given back with `revokeObjectURL`. */
export const addressOf = (file: Blob): string =>
  file instanceof HeldBytes ? file.address() : URL.createObjectURL(file);
