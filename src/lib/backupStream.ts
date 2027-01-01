import { strToU8, Zip, ZipDeflate, ZipPassThrough } from 'fflate';
import { sha256 } from './archiveIntegrity.ts';
import type { StoredMediaRecord } from './mediaStore';

/** What a restore opens at most: see MAX_ZIP_* in backupArchive.ts. */
const LIMITS = { bytes: 250 * 1024 * 1024, entries: 5_000 };
/** Room kept for what each file adds to the list of files and to the checksums. */
const LISTED_BYTES = 700;

export type StreamedFile = StoredMediaRecord;

export interface StreamedBackup {
  size: number;
  files: number;
  /** Files of the pages that no longer fit. */
  leftOut: number;
}

/**
 * Writes a whole backup while it is being made, with one file at a time in the memory. The
 * export puts it all together first, which a person who asked for it can wait for; a copy made
 * by itself, every day, must not bring a phone down.
 */
export async function streamBackup({ workspace, ids, read, write, pieceBytes = 1024 * 1024, limits = LIMITS }: {
  /** The backup's workspace.json, without the list of files. */
  workspace: Record<string, unknown>;
  ids: readonly string[];
  read: (id: string) => Promise<StreamedFile | null>;
  /** Gets every piece but the last with the same size. The piece is used again after it. */
  write: (piece: Uint8Array) => Promise<void>;
  pieceBytes?: number;
  limits?: { bytes: number; entries: number };
}): Promise<StreamedBackup> {
  const made: Uint8Array[] = [];
  let failed: Error | null = null;
  const zip = new Zip((error, chunk) => {
    if (error) failed = error;
    else if (chunk.length) made.push(chunk);
  });

  const piece = new Uint8Array(pieceBytes);
  let filled = 0;
  let size = 0;
  const send = async (last = false) => {
    if (failed) throw failed;
    for (const chunk of made.splice(0)) {
      for (let from = 0; from < chunk.length; ) {
        const part = chunk.subarray(from, from + pieceBytes - filled);
        piece.set(part, filled);
        filled += part.length;
        from += part.length;
        size += part.length;
        if (filled === pieceBytes) {
          await write(piece);
          filled = 0;
        }
      }
    }
    if (last && filled) await write(piece.subarray(0, filled));
  };

  const hashes: Record<string, string> = {};
  const add = async (entry: ZipPassThrough | ZipDeflate, bytes: Uint8Array) => {
    hashes[entry.filename] = await sha256(bytes);
    zip.add(entry);
    for (let from = 0; ; from += pieceBytes) {
      const last = from + pieceBytes >= bytes.length;
      entry.push(bytes.subarray(from, from + pieceBytes), last);
      await send();
      if (last) break;
    }
  };

  // The pages come first in what has to fit: without a file a page still opens, without pages nothing does.
  let used = strToU8(JSON.stringify(workspace)).length + LISTED_BYTES;
  const mediaManifest: Record<string, unknown>[] = [];
  let leftOut = 0;
  for (const id of ids) {
    const record = await read(id);
    if (!record) continue;
    const bytes = record.encrypted
      ? new Uint8Array(record.encrypted.ciphertext)
      : record.blob && new Uint8Array(await record.blob.arrayBuffer());
    if (!bytes || used + bytes.length + LISTED_BYTES > limits.bytes || mediaManifest.length + 3 > limits.entries) {
      leftOut += 1;
      continue;
    }
    used += bytes.length + LISTED_BYTES;
    await add(new ZipPassThrough(`media/${record.id}.bin`), bytes);
    mediaManifest.push({
      id: record.id,
      name: record.name,
      mime: record.mime,
      size: record.size,
      createdAt: record.createdAt,
      ...(record.ownerNoteId ? { ownerNoteId: record.ownerNoteId } : {}),
      ...(record.encrypted ? { encrypted: { noteId: record.encrypted.noteId, iv: record.encrypted.iv } } : {}),
    });
  }

  await add(new ZipDeflate('workspace.json', { level: 6 }), strToU8(JSON.stringify({ ...workspace, mediaManifest })));
  await add(new ZipDeflate('checksums.json', { level: 6 }), strToU8(JSON.stringify(hashes)));
  zip.end();
  await send(true);
  return { size, files: mediaManifest.length, leftOut };
}
