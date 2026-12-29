import { strFromU8, unzipSync } from 'fflate';
import { decodeText } from './fileKinds.ts';
import { insideOf } from './heldBytes.ts';

export interface DocxRun {
  text: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
}

export interface DocxParagraph {
  style: 'h1' | 'h2' | 'h3' | 'list' | 'p';
  runs: DocxRun[];
}

export type DocxBlock =
  | { type: 'paragraph'; paragraph: DocxParagraph }
  | { type: 'table'; rows: string[][] }
  | { type: 'image'; image: Blob };

export interface DocxParsed {
  /** What the document says, in the order it says it. */
  blocks: DocxBlock[];
  markdown: string;
}

export interface ExcelSheet {
  name: string;
  rows: string[][];
}

export interface ExcelParsed {
  sheets: ExcelSheet[];
  legacyUnsupported?: boolean;
}

const MAX_COMPRESSED_BYTES = 25 * 1024 * 1024;
/** Presentations are mostly pictures, which come already compressed. */
export const MAX_SLIDES_BYTES = 80 * 1024 * 1024;
const MAX_UNCOMPRESSED_BYTES = 50 * 1024 * 1024;
const MAX_ZIP_ENTRIES = 5_000;

export function safeUnzipXml(
  buffer: Uint8Array,
  allowPath: (normalizedPath: string) => boolean,
  maxBytes = MAX_COMPRESSED_BYTES,
): Record<string, Uint8Array> {
  if (buffer.byteLength > maxBytes) {
    throw new Error(`Este arquivo é grande demais para ver aqui (o limite é ${maxBytes / 1024 / 1024} MB).`);
  }
  let entryCount = 0;
  let totalUncompressed = 0;
  const result = unzipSync(buffer, {
    filter(file) {
      entryCount += 1;
      if (entryCount > MAX_ZIP_ENTRIES) {
        throw new Error('Arquivo contém entradas demais para leitura segura.');
      }
      const norm = file.name.replace(/^\/+/, '').toLowerCase();
      if (!allowPath(norm)) return false;
      totalUncompressed += file.originalSize ?? 0;
      if (totalUncompressed > MAX_UNCOMPRESSED_BYTES) {
        throw new Error('Arquivo excede o limite seguro de descompactação (50 MB).');
      }
      return true;
    },
  });
  for (const data of Object.values(result)) {
    if (data.byteLength > MAX_UNCOMPRESSED_BYTES) {
      throw new Error('Conteúdo descompactado excede o limite seguro (50 MB).');
    }
  }
  return result;
}

export function findZipEntry(
  entries: Record<string, Uint8Array>,
  targetPath: string,
): Uint8Array | null {
  const normalized = targetPath.replace(/^\/+/, '').toLowerCase();
  for (const [key, data] of Object.entries(entries)) {
    if (key.replace(/^\/+/, '').toLowerCase() === normalized) {
      return data;
    }
  }
  return null;
}

export function getDirectChildrenByLocalName(parent: Element, name: string): Element[] {
  const result: Element[] = [];
  for (let i = 0; i < parent.children.length; i += 1) {
    const child = parent.children[i];
    if (child.localName === name) result.push(child);
  }
  return result;
}

export function getFirstDescendantByLocalName(parent: Element, name: string): Element | null {
  for (let i = 0; i < parent.children.length; i += 1) {
    const child = parent.children[i];
    if (child.localName === name) return child;
    const nested = getFirstDescendantByLocalName(child, name);
    if (nested) return nested;
  }
  return null;
}

export function getAllDescendantsByLocalName(parent: Element, name: string): Element[] {
  const result: Element[] = [];
  const walk = (el: Element) => {
    for (let i = 0; i < el.children.length; i += 1) {
      const child = el.children[i];
      if (child.localName === name) result.push(child);
      walk(child);
    }
  };
  walk(parent);
  return result;
}

function parseDocxParagraphElement(pEl: Element): DocxParagraph | null {
  let style: DocxParagraph['style'] = 'p';
  const pPr = getDirectChildrenByLocalName(pEl, 'pPr')[0];
  if (pPr) {
    const pStyle = getDirectChildrenByLocalName(pPr, 'pStyle')[0];
    const val = (pStyle?.getAttribute('w:val') ?? pStyle?.getAttribute('val') ?? '').toLowerCase();
    if (val.includes('heading1') || val.includes('titulo1') || val === 'title') {
      style = 'h1';
    } else if (val.includes('heading2') || val.includes('titulo2') || val === 'subtitle') {
      style = 'h2';
    } else if (val.includes('heading3') || val.includes('titulo3')) {
      style = 'h3';
    } else if (/^list(bullet|number)/.test(val) || getDirectChildrenByLocalName(pPr, 'numPr').length > 0) {
      style = 'list';
    }
  }

  const runs: DocxRun[] = [];
  const runElements = getAllDescendantsByLocalName(pEl, 'r');

  for (const rEl of runElements) {
    const rPr = getDirectChildrenByLocalName(rEl, 'rPr')[0];
    let bold = false;
    let italic = false;
    let underline = false;
    if (rPr) {
      const bEl = getDirectChildrenByLocalName(rPr, 'b')[0];
      if (bEl && bEl.getAttribute('w:val') !== '0' && bEl.getAttribute('val') !== 'false') {
        bold = true;
      }
      const iEl = getDirectChildrenByLocalName(rPr, 'i')[0];
      if (iEl && iEl.getAttribute('w:val') !== '0' && iEl.getAttribute('val') !== 'false') {
        italic = true;
      }
      const uEl = getDirectChildrenByLocalName(rPr, 'u')[0];
      if (uEl && uEl.getAttribute('w:val') !== 'none') {
        underline = true;
      }
    }

    let text = '';
    for (let i = 0; i < rEl.children.length; i += 1) {
      const child = rEl.children[i];
      if (child.localName === 't' || child.localName === 'delText') {
        text += child.textContent ?? '';
      } else if (child.localName === 'tab') {
        text += '  ';
      } else if (child.localName === 'br' || child.localName === 'cr') {
        text += ' ';
      }
    }

    if (text) {
      runs.push({ text, bold, italic, underline });
    }
  }

  const plain = runs.map((r) => r.text).join('').trim();
  if (!plain) return null;
  return { style, runs };
}

function paragraphToMarkdown(p: DocxParagraph): string {
  const inline = p.runs
    .map((run) => {
      let chunk = run.text;
      if (!chunk.trim()) return chunk;
      if (run.bold) chunk = `**${chunk}**`;
      if (run.italic) chunk = `*${chunk}*`;
      if (run.underline) chunk = `++${chunk}++`;
      return chunk;
    })
    .join('')
    .trim();

  if (p.style === 'h1') return `# ${inline}`;
  if (p.style === 'h2') return `## ${inline}`;
  if (p.style === 'h3') return `### ${inline}`;
  if (p.style === 'list') return `- ${inline}`;
  return inline;
}

function tableToMarkdown(rows: string[][]): string {
  if (rows.length === 0) return '';
  const colCount = Math.max(...rows.map((r) => r.length));
  const normalizeRow = (r: string[]) =>
    Array.from({ length: colCount }, (_, idx) => (r[idx] ?? '').replace(/[\\|]/g, '\\$&').trim());
  const head = normalizeRow(rows[0]);
  const sep = head.map(() => ':---');
  const body = rows.slice(1).map(normalizeRow);
  return [
    `| ${head.join(' | ')} |`,
    `| ${sep.join(' | ')} |`,
    ...body.map((r) => `| ${r.join(' | ')} |`),
  ].join('\n');
}

/** Where each id of a part leads: `rId4` → `word/media/image1.png`. */
export function parseRelationships(bytes: Uint8Array | null, folder: string): Map<string, string> {
  const targets = new Map<string, string>();
  if (!bytes) return targets;
  const doc = new DOMParser().parseFromString(strFromU8(bytes), 'application/xml');
  for (const rel of getAllDescendantsByLocalName(doc.documentElement, 'Relationship')) {
    const id = rel.getAttribute('Id');
    const target = rel.getAttribute('Target');
    if (!id || !target || rel.getAttribute('TargetMode') === 'External') continue;
    const parts = target.startsWith('/') ? [] : folder.split('/');
    for (const part of target.split('/')) {
      if (part === '..') parts.pop();
      else if (part && part !== '.') parts.push(part);
    }
    targets.set(id, parts.join('/'));
  }
  return targets;
}

const PICTURE_TYPES: Record<string, string> = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp',
};

/** A picture kept inside an Office file; null for the kinds a browser cannot draw (EMF, WMF). */
export function officePicture(file: Blob, entries: Record<string, Uint8Array>, path: string | undefined): Blob | null {
  const type = PICTURE_TYPES[path?.split('.').pop()?.toLowerCase() ?? ''];
  const bytes = path && type ? findZipEntry(entries, path) : null;
  return bytes && insideOf(file, bytes, type);
}

/**
 * Reads the text, tables and pictures of a DOCX natively in the browser.
 */
export async function parseDocxBlob(
  blob: Blob,
  options?: { skipImages?: boolean; maxBlocks?: number },
): Promise<DocxParsed> {
  const skipImages = options?.skipImages ?? false;
  const maxBlocks = options?.maxBlocks;
  const buffer = new Uint8Array(await blob.arrayBuffer());
  const unzipped = safeUnzipXml(
    buffer,
    (norm) =>
      norm === 'word/document.xml' ||
      (!skipImages && (norm === 'word/_rels/document.xml.rels' || norm.startsWith('word/media/'))),
  );
  const docBytes = findZipEntry(unzipped, 'word/document.xml');
  if (!docBytes) {
    throw new Error('Arquivo DOCX inválido (word/document.xml ausente).');
  }
  const targets = skipImages
    ? new Map<string, string>()
    : parseRelationships(findZipEntry(unzipped, 'word/_rels/document.xml.rels'), 'word');

  const xmlText = strFromU8(docBytes);
  const doc = new DOMParser().parseFromString(xmlText, 'application/xml');
  const body = getFirstDescendantByLocalName(doc.documentElement, 'body') ?? doc.documentElement;

  const blocks: DocxBlock[] = [];
  const mdBlocks: string[] = [];

  for (let i = 0; i < body.children.length; i += 1) {
    if (maxBlocks !== undefined && blocks.length >= maxBlocks) break;
    const child = body.children[i];
    if (child.localName === 'p') {
      const parsed = parseDocxParagraphElement(child);
      if (parsed) {
        blocks.push({ type: 'paragraph', paragraph: parsed });
        mdBlocks.push(paragraphToMarkdown(parsed));
      }
      if (!skipImages && (maxBlocks === undefined || blocks.length < maxBlocks)) {
        for (const blip of getAllDescendantsByLocalName(child, 'blip')) {
          if (maxBlocks !== undefined && blocks.length >= maxBlocks) break;
          const image = officePicture(blob, unzipped, targets.get(blip.getAttribute('r:embed') ?? ''));
          if (image) blocks.push({ type: 'image', image });
        }
      }
    } else if (child.localName === 'tbl') {
      const rowEls = getDirectChildrenByLocalName(child, 'tr');
      const tableRows: string[][] = [];
      for (const tr of rowEls) {
        const cellEls = getDirectChildrenByLocalName(tr, 'tc');
        const cells = cellEls.map((tc) => {
          const cellParas = getDirectChildrenByLocalName(tc, 'p')
            .map(parseDocxParagraphElement)
            .filter((p): p is DocxParagraph => p !== null);
          return cellParas.map((p) => p.runs.map((r) => r.text).join('')).join(' ').trim();
        });
        if (cells.length > 0) tableRows.push(cells);
      }
      if (tableRows.length > 0) {
        blocks.push({ type: 'table', rows: tableRows });
        mdBlocks.push(tableToMarkdown(tableRows));
      }
    }
  }

  return { blocks, markdown: mdBlocks.join('\n\n') };
}

function parseCsvText(raw: string, forceTab = false): string[][] {
  const text = raw.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const firstLine = text.split('\n').find((l) => l.trim().length > 0) ?? '';

  let delimiter = ',';
  if (forceTab) {
    delimiter = '\t';
  } else {
    let commas = 0;
    let semis = 0;
    let inQuotes = false;
    for (let i = 0; i < firstLine.length; i += 1) {
      const ch = firstLine[i];
      if (ch === '"') inQuotes = !inQuotes;
      else if (!inQuotes) {
        if (ch === ',') commas += 1;
        else if (ch === ';') semis += 1;
      }
    }
    if (semis > commas) delimiter = ';';
  }

  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"' && text[i + 1] === '"') {
        field += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(field.trim());
      field = '';
    } else if (ch === '\n') {
      row.push(field.trim());
      if (row.some((c) => c !== '')) rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }

  if (field !== '' || row.length > 0) {
    row.push(field.trim());
    if (row.some((c) => c !== '')) rows.push(row);
  }

  if (rows.length === 0) return [];
  const maxCols = Math.max(...rows.map((r) => r.length));
  return rows.map((r) => Array.from({ length: maxCols }, (_, idx) => r[idx] ?? ''));
}

function columnLettersToIndex(ref: string): number {
  const lettersMatch = ref.match(/^([A-Za-z]+)/);
  if (!lettersMatch) return -1;
  const letters = lettersMatch[1].toUpperCase();
  let col = 0;
  for (let i = 0; i < letters.length; i += 1) {
    col = col * 26 + (letters.charCodeAt(i) - 64);
  }
  return col - 1;
}

function parseSharedStrings(xmlBytes: Uint8Array | null): string[] {
  if (!xmlBytes) return [];
  const xml = strFromU8(xmlBytes);
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  const siEls = getAllDescendantsByLocalName(doc.documentElement, 'si');
  return siEls.map((si) =>
    getAllDescendantsByLocalName(si, 't')
      .map((t) => t.textContent ?? '')
      .join(''),
  );
}

type NumberLook = 'plain' | 'percent' | 'date' | 'time' | 'moment';

/** How each cell style writes a number. A spreadsheet keeps dates as a count of days. */
function parseNumberLooks(xmlBytes: Uint8Array | null): NumberLook[] {
  if (!xmlBytes) return [];
  const doc = new DOMParser().parseFromString(strFromU8(xmlBytes), 'application/xml');
  const custom = new Map<string, string>();
  for (const el of getAllDescendantsByLocalName(doc.documentElement, 'numFmt')) {
    custom.set(el.getAttribute('numFmtId') ?? '', el.getAttribute('formatCode') ?? '');
  }
  const cellXfs = getFirstDescendantByLocalName(doc.documentElement, 'cellXfs');
  if (!cellXfs) return [];
  return getDirectChildrenByLocalName(cellXfs, 'xf').map((xf) => {
    const id = xf.getAttribute('numFmtId') ?? '0';
    const n = Number(id);
    if (n === 9 || n === 10) return 'percent';
    if (n >= 14 && n <= 17) return 'date';
    if ((n >= 18 && n <= 21) || (n >= 45 && n <= 47)) return 'time';
    if (n === 22) return 'moment';
    // Words in quotes, escaped letters, colours and conditions are not part of the pattern.
    const code = (custom.get(id) ?? '').replace(/"[^"]*"|\\.|\[(?!h|m|s)[^\]]*\]/gi, '').toLowerCase();
    if (code.includes('%')) return 'percent';
    const day = /[dy]/.test(code);
    const hour = /[hs]/.test(code);
    return day && hour ? 'moment' : day ? 'date' : hour ? 'time' : 'plain';
  });
}

/** A number as its cell would show it; what is not a number stays as it is. */
export function writeCellNumber(raw: string, look: NumberLook = 'plain'): string {
  const value = Number(raw);
  if (raw.trim() === '' || !Number.isFinite(value)) return raw;
  // 0.1 + 0.2 is stored as 0.30000000000000004.
  const tidy = (n: number) => String(Number(n.toPrecision(12)));
  if (look === 'percent') return `${tidy(value * 100).replace('.', ',')}%`;
  if (look === 'plain' || value < 0) return tidy(value);
  // Day 25569 is 1 January 1970; read in UTC, so no time zone moves the day.
  const at = new Date(Math.round((value - 25569) * 86_400) * 1000);
  const two = (n: number) => String(n).padStart(2, '0');
  const date = `${two(at.getUTCDate())}/${two(at.getUTCMonth() + 1)}/${at.getUTCFullYear()}`;
  const time = `${two(at.getUTCHours())}:${two(at.getUTCMinutes())}`;
  return look === 'date' ? date : look === 'time' ? time : `${date} ${time}`;
}

function parseWorksheetRows(xmlBytes: Uint8Array, sharedStrings: string[], looks: NumberLook[]): string[][] {
  const xml = strFromU8(xmlBytes);
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  const rowEls = getAllDescendantsByLocalName(doc.documentElement, 'row');

  const sparseRows: string[][] = [];
  let maxCols = 0;

  for (const rowEl of rowEls) {
    const cells = getDirectChildrenByLocalName(rowEl, 'c');
    const rowArr: string[] = [];

    for (let cIdx = 0; cIdx < cells.length; cIdx += 1) {
      const cEl = cells[cIdx];
      const ref = cEl.getAttribute('r') ?? '';
      const colIdx = ref ? columnLettersToIndex(ref) : cIdx;
      const safeCol = colIdx >= 0 ? colIdx : cIdx;
      const cellType = cEl.getAttribute('t') ?? '';

      let value = '';
      if (cellType === 'inlineStr') {
        const isEl = getDirectChildrenByLocalName(cEl, 'is')[0];
        if (isEl) {
          value = getAllDescendantsByLocalName(isEl, 't')
            .map((t) => t.textContent ?? '')
            .join('');
        }
      } else {
        const vEl = getDirectChildrenByLocalName(cEl, 'v')[0];
        const rawV = vEl?.textContent ?? '';
        if (cellType === 's') {
          const ssIdx = Number.parseInt(rawV, 10);
          value = Number.isFinite(ssIdx) ? (sharedStrings[ssIdx] ?? '') : '';
        } else if (cellType === 'b') {
          value = rawV === '1' ? 'Sim' : 'Não';
        } else if (cellType === 'str' || cellType === 'e') {
          value = rawV;
        } else {
          value = writeCellNumber(rawV, looks[Number(cEl.getAttribute('s') ?? 0)]);
        }
      }

      rowArr[safeCol] = value.trim();
      if (safeCol + 1 > maxCols) maxCols = safeCol + 1;
    }

    if (rowArr.some((v) => v !== undefined && v !== '')) {
      sparseRows.push(rowArr);
    }
  }

  if (sparseRows.length === 0 || maxCols === 0) return [];
  const cappedCols = Math.min(maxCols, 40);
  return sparseRows.map((r) =>
    Array.from({ length: cappedCols }, (_, idx) => r[idx] ?? ''),
  );
}

/**
 * Extracts sheets and cell values from .xlsx, .csv, or .tsv files natively in the browser.
 */
export async function parseExcelBlob(
  blob: Blob,
  filename: string,
  options?: { maxSheets?: number },
): Promise<ExcelParsed> {
  const maxSheets = options?.maxSheets;
  const lower = filename.toLowerCase();

  if (lower.endsWith('.xls') && !lower.endsWith('.xlsx')) {
    return { sheets: [], legacyUnsupported: true };
  }

  if (lower.endsWith('.csv') || lower.endsWith('.tsv')) {
    // Excel in Portuguese saves CSV in the old Windows alphabet.
    const rawText = decodeText(new Uint8Array(await blob.arrayBuffer()));
    const rows = parseCsvText(rawText, lower.endsWith('.tsv'));
    return {
      sheets: [{ name: filename.replace(/\.(csv|tsv)$/i, '') || 'Planilha', rows }],
    };
  }

  const buffer = new Uint8Array(await blob.arrayBuffer());
  const unzipped = safeUnzipXml(
    buffer,
    (norm) =>
      norm === 'xl/sharedstrings.xml' ||
      norm === 'xl/styles.xml' ||
      norm === 'xl/workbook.xml' ||
      norm === 'xl/_rels/workbook.xml.rels' ||
      /^xl\/worksheets\/[^/]+\.xml$/.test(norm),
  );
  const sharedStrings = parseSharedStrings(findZipEntry(unzipped, 'xl/sharedStrings.xml'));

  const looks = parseNumberLooks(findZipEntry(unzipped, 'xl/styles.xml'));

  const workbookBytes = findZipEntry(unzipped, 'xl/workbook.xml');
  const relsBytes = findZipEntry(unzipped, 'xl/_rels/workbook.xml.rels');

  const sheets: ExcelSheet[] = [];
  let nonEmpty = 0;

  if (workbookBytes && relsBytes) {
    const wbDoc = new DOMParser().parseFromString(strFromU8(workbookBytes), 'application/xml');
    const relDoc = new DOMParser().parseFromString(strFromU8(relsBytes), 'application/xml');

    const relMap = new Map<string, string>();
    for (const rel of getAllDescendantsByLocalName(relDoc.documentElement, 'Relationship')) {
      const id = rel.getAttribute('Id') ?? '';
      const target = rel.getAttribute('Target') ?? '';
      if (id && target) {
        const normalizedTarget = target.startsWith('/')
          ? target.slice(1)
          : target.startsWith('xl/')
            ? target
            : `xl/${target}`;
        relMap.set(id, normalizedTarget);
      }
    }

    for (const sheetEl of getAllDescendantsByLocalName(wbDoc.documentElement, 'sheet')) {
      const name = sheetEl.getAttribute('name') ?? `Planilha ${sheets.length + 1}`;
      const rId =
        sheetEl.getAttribute('r:id') ??
        sheetEl.getAttributeNS(
          'http://schemas.openxmlformats.org/officeDocument/2006/relationships',
          'id',
        ) ??
        '';
      const targetPath = relMap.get(rId);
      const sheetBytes = targetPath ? findZipEntry(unzipped, targetPath) : null;
      if (sheetBytes) {
        const rows = parseWorksheetRows(sheetBytes, sharedStrings, looks);
        sheets.push({ name, rows });
        if (rows.length > 0) {
          nonEmpty += 1;
          if (maxSheets !== undefined && nonEmpty >= maxSheets) break;
        }
      }
    }
  }

  // Fallback: scan xl/worksheets/sheet*.xml directly
  if (sheets.length === 0) {
    const sheetPaths = Object.keys(unzipped)
      .filter((k) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(k))
      .sort();
    for (let idx = 0; idx < sheetPaths.length; idx += 1) {
      const rows = parseWorksheetRows(unzipped[sheetPaths[idx]], sharedStrings, looks);
      sheets.push({
        name: `Planilha ${idx + 1}`,
        rows,
      });
      if (rows.length > 0) {
        nonEmpty += 1;
        if (maxSheets !== undefined && nonEmpty >= maxSheets) break;
      }
    }
  }

  return { sheets };
}
