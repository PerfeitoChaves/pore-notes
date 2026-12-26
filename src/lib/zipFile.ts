/**
 * Looks inside a ZIP without unpacking it: the list of files is at its end,
 * so only that part is read, and then only the file somebody asks for.
 */
import { inflateSync } from 'fflate';
import { decodeText } from './fileKinds.ts';
import { insideOf } from './heldBytes.ts';

export interface ZipEntry {
  /** Full path inside the ZIP, with "/" between folders. */
  path: string;
  size: number;
  packed: number;
  method: number;
  /** Where its own header starts. */
  offset: number;
  locked: boolean;
}

export class ZipError extends Error {}

/** Unpacked, a small ZIP can be larger than the device's memory. */
export const MAX_ENTRY_BYTES = 150 * 1024 * 1024;
const MAX_ENTRIES = 20_000;

const read = async (blob: Blob, start: number, end: number) =>
  new Uint8Array(await blob.slice(Math.max(0, start), end).arrayBuffer());

export async function listZip(blob: Blob): Promise<ZipEntry[]> {
  // The closing record is 22 bytes plus a comment of up to 64 KB.
  const tail = await read(blob, blob.size - 65_557, blob.size);
  const tailView = new DataView(tail.buffer);
  let end = tail.length - 22;
  while (end >= 0 && tailView.getUint32(end, true) !== 0x06054b50) end -= 1;
  if (end < 0) throw new ZipError('Este ZIP está incompleto ou danificado.');
  const count = tailView.getUint16(end + 10, true);
  const length = tailView.getUint32(end + 12, true);
  const start = tailView.getUint32(end + 16, true);
  if (
    count === 0xffff ||
    length === 0xffffffff ||
    start === 0xffffffff ||
    length > 64 * 1024 * 1024 ||
    start + length > blob.size
  ) {
    throw new ZipError('Este ZIP é grande demais para ver aqui.');
  }

  const list = await read(blob, start, start + length);
  const view = new DataView(list.buffer);
  const entries: ZipEntry[] = [];
  for (let at = 0; at + 46 <= list.length && entries.length < MAX_ENTRIES; ) {
    if (view.getUint32(at, true) !== 0x02014b50) break;
    const nameLength = view.getUint16(at + 28, true);
    if (at + 46 + nameLength > list.length) break;
    const path = decodeText(list.subarray(at + 46, at + 46 + nameLength)).replace(/\\/g, '/');
    if (path && !path.endsWith('/')) {
      entries.push({
        path,
        size: view.getUint32(at + 24, true),
        packed: view.getUint32(at + 20, true),
        method: view.getUint16(at + 10, true),
        offset: view.getUint32(at + 42, true),
        locked: (view.getUint16(at + 8, true) & 1) === 1,
      });
    }
    at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
  }
  return entries;
}

export async function readZipEntry(blob: Blob, entry: ZipEntry, mime = ''): Promise<Blob> {
  if (entry.locked) throw new ZipError('Este arquivo está protegido por senha dentro do ZIP.');
  if (entry.size > MAX_ENTRY_BYTES || entry.packed > MAX_ENTRY_BYTES) {
    throw new ZipError('Este arquivo é grande demais para abrir de dentro do ZIP.');
  }
  const head = await read(blob, entry.offset, entry.offset + 30);
  if (head.length < 30) throw new ZipError('Este ZIP está incompleto ou danificado.');
  const view = new DataView(head.buffer);
  if (view.getUint32(0, true) !== 0x04034b50) throw new ZipError('Este ZIP está incompleto ou danificado.');
  const start = entry.offset + 30 + view.getUint16(26, true) + view.getUint16(28, true);
  if (start + entry.packed > blob.size) throw new ZipError('Este ZIP está incompleto ou danificado.');
  const packed = blob.slice(start, start + entry.packed, mime);
  if (entry.method === 0) return packed;
  if (entry.method !== 8) throw new ZipError('Este ZIP usa uma compressão que o pore. não lê.');
  // Unpacks into exactly the size the list promises, so a lying ZIP cannot grow past it.
  const out = inflateSync(new Uint8Array(await packed.arrayBuffer()), { out: new Uint8Array(entry.size) });
  if (out.byteLength !== entry.size) throw new ZipError('Este arquivo está corrompido dentro do ZIP.');
  return insideOf(blob, out, mime);
}

export interface ZipFolder {
  name: string;
  path: string;
  folders: ZipFolder[];
  files: ZipEntry[];
}

/** The flat list as folders, folders first, each in alphabetical order. */
export function zipTree(entries: readonly ZipEntry[]): ZipFolder {
  const root: ZipFolder = { name: '', path: '', folders: [], files: [] };
  const byPath = new Map<string, ZipFolder>([['', root]]);
  const folderAt = (dirPath: string): ZipFolder => {
    const known = byPath.get(dirPath);
    if (known) return known;
    const missing: string[] = [];
    let cur = dirPath;
    while (cur && !byPath.has(cur)) {
      missing.push(cur);
      const cut = cur.lastIndexOf('/');
      cur = cut < 0 ? '' : cur.slice(0, cut);
    }
    let parent = byPath.get(cur) ?? root;
    for (let i = missing.length - 1; i >= 0; i -= 1) {
      const p = missing[i];
      const cut = p.lastIndexOf('/');
      const folder: ZipFolder = { name: p.slice(cut + 1), path: p, folders: [], files: [] };
      byPath.set(p, folder);
      parent.folders.push(folder);
      parent = folder;
    }
    return parent;
  };
  for (const entry of entries) {
    const cut = entry.path.lastIndexOf('/');
    folderAt(cut < 0 ? '' : entry.path.slice(0, cut)).files.push(entry);
  }
  const byName = (a: string, b: string) => a.localeCompare(b, 'pt-BR', { numeric: true, sensitivity: 'base' });
  for (const folder of byPath.values()) {
    folder.folders.sort((a, b) => byName(a.name, b.name));
    folder.files.sort((a, b) => byName(a.path, b.path));
  }
  return root;
}
