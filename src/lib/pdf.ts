/**
 * The PDF engine, loaded the first time a PDF is shown. The app draws PDFs
 * itself because Android's web view cannot, and so that a page can be a
 * thumbnail, be searched and be followed by the study panel.
 */
import type { PDFDocumentProxy, PDFPageProxy, PDFWorker } from 'pdfjs-dist';
import { sha256 } from './archiveIntegrity';

export type { PDFDocumentProxy, PDFPageProxy };
type PdfLib = typeof import('pdfjs-dist');

/** Canvases larger than this fail, or take a phone down with them. */
const MAX_CANVAS_PIXELS = 12_000_000;

let engine: Promise<{ lib: PdfLib; worker: PDFWorker }> | null = null;

export function pdfEngine() {
  engine ??= Promise.all([
    import('pdfjs-dist/legacy/build/pdf.mjs') as Promise<PdfLib>,
    import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?worker'),
  ]).then(([lib, { default: Worker }]) => ({
    lib,
    // One worker for every document: handed to each, so closing one leaves it running.
    worker: new lib.PDFWorker({ port: new Worker() as never }),
  }));
  engine.catch(() => {
    engine = null;
  });
  return engine;
}

export class PdfLocked extends Error {
  constructor(readonly wrong: boolean) {
    super('PDF protegido por senha');
  }
}

export interface OpenPdf {
  doc: PDFDocumentProxy;
  close: () => void;
}

export async function openPdf(blob: Blob, password?: string): Promise<OpenPdf> {
  const { lib, worker } = await pdfEngine();
  const files = new URL('pdf/', document.baseURI).href;
  const task = lib.getDocument({
    data: new Uint8Array(await blob.arrayBuffer()),
    worker,
    password,
    useWasm: false,
    useWorkerFetch: false,
    wasmUrl: files,
    standardFontDataUrl: files,
    verbosity: lib.VerbosityLevel.ERRORS,
  });
  try {
    return { doc: await task.promise, close: () => void task.destroy() };
  } catch (err) {
    void task.destroy();
    if (err instanceof lib.PasswordException) {
      throw new PdfLocked(err.code === lib.PasswordResponses.INCORRECT_PASSWORD);
    }
    throw err;
  }
}

/** Draws a page `width` CSS pixels wide, as sharp as the screen allows. */
export function drawPdfPage(page: PDFPageProxy, width: number, sharpness = window.devicePixelRatio || 1) {
  const base = page.getViewport({ scale: 1 });
  const height = (width * base.height) / base.width;
  const ratio = Math.min(Math.max(1, sharpness), 3, Math.sqrt(MAX_CANVAS_PIXELS / (width * height)));
  const viewport = page.getViewport({ scale: (width * ratio) / base.width });
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(viewport.width));
  canvas.height = Math.max(1, Math.round(viewport.height));
  const task = page.render({ canvas, viewport });
  return { canvas, done: task.promise, cancel: () => task.cancel() };
}

export interface PdfOutlineItem {
  label: string;
  page: number;
  depth: number;
}

export interface PdfBookMetadata {
  title: string;
  author: string;
  pageCount: number;
  coverBlob: Blob | null;
  /** Of the file's bytes: only the very same file has it. Empty where the browser cannot tell. */
  fileHash: string;
}

async function renderFirstPageCover(
  doc: PDFDocumentProxy,
  width: number,
  isCancelled?: () => boolean,
): Promise<Blob | null> {
  if (doc.numPages < 1 || isCancelled?.()) return null;
  const page = await doc.getPage(1);
  if (isCancelled?.()) return null;
  const { canvas, done, cancel } = drawPdfPage(page, width, 1);
  if (isCancelled?.()) {
    cancel();
    canvas.width = 0;
    return null;
  }
  await done;
  if (isCancelled?.()) {
    canvas.width = 0;
    return null;
  }
  const picture = await new Promise<Blob | null>((ready) => canvas.toBlob(ready, 'image/webp', 0.85));
  canvas.width = 0;
  return isCancelled?.() ? null : picture;
}

/** The first page as a small picture, for lists. Null for a PDF with a password. */
export async function pdfCover(
  blob: Blob,
  width: number,
  isCancelled?: () => boolean,
): Promise<Blob | null> {
  if (isCancelled?.()) return null;
  const { doc, close } = await openPdf(blob);
  try {
    return await renderFirstPageCover(doc, width, isCancelled);
  } finally {
    close();
  }
}

/** Opens a PDF once to read title, author, page count, and render a cover thumbnail from page 1. */
export async function inspectPdfBook(blob: Blob, coverWidth = 600): Promise<PdfBookMetadata> {
  const fileHash = await sha256(await blob.arrayBuffer()).catch(() => '');
  try {
    const { doc, close } = await openPdf(blob);
    try {
      let title = '';
      let author = '';
      try {
        const meta = await doc.getMetadata();
        const info = (meta?.info ?? {}) as Record<string, unknown>;
        if (typeof info.Title === 'string') title = info.Title.trim();
        if (typeof info.Author === 'string') author = info.Author.trim();
      } catch {
        // Metadata dictionary is optional in PDFs.
      }
      let coverBlob: Blob | null = null;
      try {
        coverBlob = await renderFirstPageCover(doc, coverWidth);
      } catch {
        coverBlob = null;
      }
      return { title, author, pageCount: doc.numPages, coverBlob, fileHash };
    } finally {
      close();
    }
  } catch (err) {
    if (err instanceof PdfLocked) {
      return { title: '', author: '', pageCount: 0, coverBlob: null, fileHash };
    }
    throw err;
  }
}

/** Reads the PDF's outline (table of contents) flattened with 1-based page numbers. */
export async function readPdfOutline(doc: PDFDocumentProxy): Promise<PdfOutlineItem[]> {
  const raw = await doc.getOutline().catch(() => null);
  if (!Array.isArray(raw) || raw.length === 0) return [];
  const out: PdfOutlineItem[] = [];

  type RawOutlineNode = { title?: string; dest?: unknown; items?: RawOutlineNode[] };
  const resolvePage = async (dest: unknown): Promise<number | null> => {
    try {
      const target = typeof dest === 'string' ? await doc.getDestination(dest) : (dest as unknown[]);
      const ref = Array.isArray(target) ? target[0] : null;
      if (typeof ref === 'number' && Number.isFinite(ref)) return Math.min(doc.numPages, Math.max(1, ref + 1));
      if (ref && typeof ref === 'object') {
        const idx = await doc.getPageIndex(ref as never);
        if (Number.isFinite(idx) && idx >= 0) return Math.min(doc.numPages, idx + 1);
      }
    } catch {
      // Unresolvable outline destination.
    }
    return null;
  };

  const walk = async (nodes: RawOutlineNode[], depth: number) => {
    for (const node of nodes) {
      if (out.length >= 400) return;
      const label = typeof node.title === 'string' ? node.title.replace(/\s+/g, ' ').trim() : '';
      if (label && node.dest) {
        const page = await resolvePage(node.dest);
        if (page !== null) out.push({ label, page, depth: Math.min(depth, 4) });
      }
      if (Array.isArray(node.items) && node.items.length > 0) {
        await walk(node.items, depth + 1);
      }
    }
  };

  await walk(raw as RawOutlineNode[], 0);
  return out;
}

/* ── Words ── */

/** The same letters without case or accents, and with the same length, so places in it are places in the text. */
export function foldText(text: string): string {
  let out = '';
  for (let i = 0; i < text.length; i += 1) {
    const plain = text[i].normalize('NFD')[0].toLowerCase();
    out += plain.length === 1 ? plain : text[i];
  }
  return out.replace(/\s/g, ' ');
}

/** The text of a page in one line; lines of the page are joined by a space. */
export async function pdfPageText(page: PDFPageProxy): Promise<string> {
  const { items } = await page.getTextContent();
  return items.map((item) => ('str' in item ? item.str + (item.hasEOL ? ' ' : '') : '')).join('');
}

/** Where a phrase appears, as positions in the folded text. */
export function findAll(folded: string, phrase: string): number[] {
  const wanted = foldText(phrase.trim());
  const found: number[] = [];
  if (!wanted) return found;
  for (let at = folded.indexOf(wanted); at >= 0; at = folded.indexOf(wanted, at + wanted.length)) found.push(at);
  return found;
}

/** The same places, as ranges of the invisible text laid over a drawn page. */
export function findRanges(layer: HTMLElement, phrase: string): Range[] {
  const pieces: { node: Text; start: number }[] = [];
  let text = '';
  const walker = document.createTreeWalker(layer, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node instanceof Text) {
      pieces.push({ node, start: text.length });
      text += node.data;
    } else if ((node as Element).localName === 'br') text += ' ';
  }
  const length = phrase.trim().length;
  const placeOf = (at: number) => {
    let i = pieces.length - 1;
    while (i > 0 && pieces[i].start > at) i -= 1;
    return { node: pieces[i].node, offset: Math.min(at - pieces[i].start, pieces[i].node.data.length) };
  };
  return findAll(foldText(text), phrase).map((at) => {
    const range = document.createRange();
    const from = placeOf(at);
    const to = placeOf(at + length - 1);
    range.setStart(from.node, from.offset);
    range.setEnd(to.node, Math.min(to.offset + 1, to.node.data.length));
    return range;
  });
}
