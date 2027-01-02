import type { RefObject } from 'react';
import { decodeText, looksLikeText, readerOf, textLanguageOf, type ReaderId } from './fileKinds';
import type { DocxBlock } from './officeParsers';
import { getMediaRecord, registerMediaCacheCleaner } from './mediaStore';
import { OnDemand, useOnDemand } from './onDemand';
import type { Slide, SlideDeck } from './slides';

/** The beginning of a file, small enough to keep and to draw on a card. */
export type FilePeek =
  | { kind: 'page'; url: string }
  | { kind: 'words'; lines: WordLine[] }
  | { kind: 'document'; blocks: DocxBlock[] }
  | { kind: 'code'; text: string; language: string }
  | { kind: 'table'; rows: string[][] }
  | { kind: 'slide'; deck: Pick<SlideDeck, 'ratio' | 'points'>; slide: Slide }
  | { kind: 'web'; html: string }
  | { kind: 'names'; names: string[]; more: number };

export interface WordLine {
  as: 'title' | 'item' | 'text';
  text: string;
}

const MB = 1024 * 1024;
/** A peek is not worth unpacking a file larger than this. */
const LIMITS: Partial<Record<string, number>> = {
  pdf: 25 * MB,
  docx: 8 * MB,
  slides: 15 * MB,
  sheet: 2 * MB,
};
const TEXT_BYTES = 4096;
const WEB_PREVIEW_MAX_BYTES = 256 * 1024;
const CSV_PEEK_BYTES = 16 * 1024;

/** Kinds with nothing to read ahead: they show a cover, a frame or their glyph. */
const NO_PEEK = new Set<ReaderId | null>(['book', 'audio', 'video', 'image']);

/** Markdown without its marks: at this size only the shape of the text shows. */
export function wordLines(text: string): WordLine[] {
  return text
    .replace(/^---\n[\s\S]*?\n---\n/, '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(
      (line) =>
        Boolean(line) &&
        !line.startsWith('```') &&
        !line.startsWith(':::') &&
        !line.startsWith('<!--') &&
        !/^[-*_=]{3,}$/.test(line),
    )
    .slice(0, 22)
    .map((line) => {
      const as = /^#{1,6}\s/.test(line) ? 'title' : /^([-*+]|\d+[.)])\s/.test(line) ? 'item' : 'text';
      const plain = line
        .replace(/^(#{1,6}|>|[-*+]|\d+[.)])\s+/, '')
        .replace(/^\[[ x]\]\s*/i, '')
        .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
        .replace(/(\*\*|__|~~|==|`)/g, '');
      return { as, text: plain } as const;
    });
}

async function makePeek(
  item: { id: string; name: string; mime: string },
  isCancelled: () => boolean,
): Promise<FilePeek | null> {
  if (isCancelled()) return null;
  const blob = (await getMediaRecord(item.id))?.blob;
  return blob ? peekOf(blob, item, isCancelled) : null;
}

/** The beginning of a file, wherever it is kept. A `page` holds an address, for who asked to let go of. */
export async function peekOf(
  blob: Blob,
  item: { name: string; mime: string },
  isCancelled: () => boolean,
): Promise<FilePeek | null> {
  if (isCancelled()) return null;
  const reader = readerOf(item);
  if (blob.size > (LIMITS[reader ?? ''] ?? Infinity)) return null;
  const start = async (bytes: number) => decodeText(new Uint8Array(await blob.slice(0, bytes).arrayBuffer()));

  switch (reader) {
    case 'pdf': {
      const cover = await (await import('./pdf')).pdfCover(blob, 320, isCancelled);
      if (isCancelled() || !cover) return null;
      return { kind: 'page', url: URL.createObjectURL(cover) };
    }
    case 'docx': {
      const { blocks } = await (await import('./officeParsers')).parseDocxBlob(blob, {
        skipImages: true,
        maxBlocks: 14,
      });
      return !isCancelled() && blocks.length > 0 ? { kind: 'document', blocks } : null;
    }
    case 'sheet': {
      const isPlainSheet = /\.(csv|tsv)$/i.test(item.name) || item.mime.toLowerCase().includes('text/csv');
      const target = isPlainSheet ? blob.slice(0, CSV_PEEK_BYTES) : blob;
      const { sheets } = await (await import('./officeParsers')).parseExcelBlob(target, item.name, {
        maxSheets: 1,
      });
      const rows = (sheets.find((sheet) => sheet.rows.length > 0)?.rows ?? [])
        .slice(0, 12)
        .map((row) => row.slice(0, 5));
      return !isCancelled() && rows.length > 0 ? { kind: 'table', rows } : null;
    }
    case 'slides': {
      const { ratio, points, slides } = await (await import('./slides')).parseSlides(blob, 1);
      return !isCancelled() && slides[0]
        ? { kind: 'slide', deck: { ratio, points }, slide: slides[0] }
        : null;
    }
    case 'zip': {
      const names = (await (await import('./zipFile')).listZip(blob)).map((entry) => entry.path.split('/').pop()!);
      return !isCancelled() && names.length > 0
        ? { kind: 'names', names: names.slice(0, 7), more: Math.max(0, names.length - 7) }
        : null;
    }
    case 'web':
      return blob.size > WEB_PREVIEW_MAX_BYTES ? null : { kind: 'web', html: await start(WEB_PREVIEW_MAX_BYTES) };
    case 'markdown':
      return { kind: 'words', lines: wordLines(await start(TEXT_BYTES)) };
    case 'json':
    case 'text': {
      const text = await start(TEXT_BYTES);
      if (/\.(txt|log)$/i.test(item.name)) return { kind: 'words', lines: wordLines(text) };
      const language = reader === 'json' ? 'json' : textLanguageOf(item.name) ?? 'texto';
      return { kind: 'code', text: text.split('\n', 26).join('\n'), language };
    }
    case null: {
      const bytes = new Uint8Array(await blob.slice(0, TEXT_BYTES).arrayBuffer());
      return bytes.length > 0 && looksLikeText(bytes)
        ? { kind: 'code', text: decodeText(bytes).split('\n', 26).join('\n'), language: 'texto' }
        : null;
    }
    default:
      return null;
  }
}

const peeks = new OnDemand(makePeek, 1, {
  maxReady: 60,
  yieldBetweenJobs: true,
  onEvict: (_id, peek) => {
    if (peek.kind === 'page' && peek.url.startsWith('blob:')) {
      URL.revokeObjectURL(peek.url);
    }
  },
});
registerMediaCacheCleaner((ids) => peeks.evict(ids));

/** The beginning of a file, read once its place on the page is near the screen. */
export function useFilePeek(
  ref: RefObject<Element | null>,
  item: { id: string; name: string; mime: string; encrypted: boolean },
): FilePeek | null | undefined {
  const none = item.encrypted || NO_PEEK.has(readerOf(item));
  return useOnDemand(ref, peeks, none ? null : { id: item.id, name: item.name, mime: item.mime }, 140);
}
