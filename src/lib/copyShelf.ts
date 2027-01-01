import type { CopyFile } from './autoCopies';
import { canUseNativeVaultOrigin } from './persistence';
import { bytesToBase64, isNativeAndroid, PoreNative } from './poreNative';

/** Where a device keeps the automatic copies: a folder of the PC, or the phone's Documentos. */
export interface CopyShelf {
  device: 'pc' | 'phone';
  /** Null when this device has no such place: another server's page, or an Android before the 10th. */
  look(): Promise<{ folder: string; copies: CopyFile[] } | null>;
  begin(): Promise<CopyWriter>;
  read(copy: CopyFile): Promise<Blob>;
  remove(names: string[]): Promise<void>;
}

export interface CopyWriter {
  write(piece: Uint8Array): Promise<void>;
  /** Only now does the copy take its name, and only if all of it came. */
  finish(name: string, size: number): Promise<void>;
  cancel(): Promise<void>;
}

const PIECE_BYTES = 1024 * 1024;

async function ask(path: string, options: { method?: string; body?: BodyInit } = {}): Promise<Response> {
  const res = await fetch(`/__pore_copies/${path}`, {
    method: 'POST',
    cache: 'no-store',
    headers: { 'X-Pore-Client': '1' },
    ...options,
  });
  if (res.ok) return res;
  const said = (await res.json().catch(() => null)) as { error?: string } | null;
  throw new Error(said?.error ?? `O pore. do PC respondeu ${res.status}`);
}

const pc: CopyShelf = {
  device: 'pc',
  async look() {
    const res = await ask('list', { method: 'GET' }).catch(() => null);
    const said = (await res?.json().catch(() => null)) as { dir?: string; copies?: CopyFile[] } | null | undefined;
    return said?.dir && Array.isArray(said.copies) ? { folder: said.dir, copies: said.copies } : null;
  },
  async begin() {
    const { token } = (await (await ask('begin')).json()) as { token: string };
    return {
      write: async (piece) => void (await ask(`append?token=${token}`, { body: new Blob([piece.slice()]) })),
      finish: async (name, size) => void (await ask('finish', { body: JSON.stringify({ token, name, size }) })),
      cancel: async () => void (await ask('cancel', { body: JSON.stringify({ token }) })),
    };
  },
  read: async ({ name }) => (await ask(`file?name=${encodeURIComponent(name)}`, { method: 'GET' })).blob(),
  remove: async (names) => void (await ask('remove', { body: JSON.stringify({ names }) })),
};

const phone: CopyShelf = {
  device: 'phone',
  async look() {
    const { available, copies } = await PoreNative.listCopies();
    return available ? { folder: 'Documentos/Pore', copies } : null;
  },
  async begin() {
    const { token } = await PoreNative.beginSaveFile();
    return {
      write: (piece) => PoreNative.appendSaveFile({ token, dataBase64: bytesToBase64(piece) }),
      finish: (filename) => PoreNative.keepCopy({ token, filename }),
      cancel: () => PoreNative.cancelSaveFile({ token }),
    };
  },
  async read({ name, size }) {
    const pieces: Blob[] = [];
    for (let offset = 0; offset < size; offset += PIECE_BYTES) {
      const { dataBase64 } = await PoreNative.readCopy({ filename: name, offset, length: PIECE_BYTES });
      pieces.push(new Blob([Uint8Array.from(atob(dataBase64), (c) => c.charCodeAt(0))]));
    }
    return new Blob(pieces, { type: 'application/zip' });
  },
  remove: (filenames) => PoreNative.removeCopies({ filenames }),
};

/** Null on the web, where a page has no place of its own to write to. */
export function copyShelf(): CopyShelf | null {
  if (isNativeAndroid()) return phone;
  return canUseNativeVaultOrigin() ? pc : null;
}
