import { strFromU8, unzipSync } from 'fflate';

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

export interface DocxParsed {
  paragraphs: DocxParagraph[];
  tables: string[][][];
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
const MAX_UNCOMPRESSED_BYTES = 50 * 1024 * 1024;
const MAX_ZIP_ENTRIES = 2_000;

function safeUnzipXml(
  buffer: Uint8Array,
  allowPath: (normalizedPath: string) => boolean,
): Record<string, Uint8Array> {
  if (buffer.byteLength > MAX_COMPRESSED_BYTES) {
    throw new Error('Arquivo excede o limite de tamanho para leitura local (25 MB).');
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

function findZipEntry(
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

function getDirectChildrenByLocalName(parent: Element, name: string): Element[] {
  const result: Element[] = [];
  for (let i = 0; i < parent.children.length; i += 1) {
    const child = parent.children[i];
    if (child.localName === name) result.push(child);
  }
  return result;
}

function getFirstDescendantByLocalName(parent: Element, name: string): Element | null {
  for (let i = 0; i < parent.children.length; i += 1) {
    const child = parent.children[i];
    if (child.localName === name) return child;
    const nested = getFirstDescendantByLocalName(child, name);
    if (nested) return nested;
  }
  return null;
}

function getAllDescendantsByLocalName(parent: Element, name: string): Element[] {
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
    } else if (getDirectChildrenByLocalName(pPr, 'numPr').length > 0) {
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
    Array.from({ length: colCount }, (_, idx) => (r[idx] ?? '').replace(/\|/g, '\\|').trim());
  const head = normalizeRow(rows[0]);
  const sep = head.map(() => ':---');
  const body = rows.slice(1).map(normalizeRow);
  return [
    `| ${head.join(' | ')} |`,
    `| ${sep.join(' | ')} |`,
    ...body.map((r) => `| ${r.join(' | ')} |`),
  ].join('\n');
}

/**
 * Extracts paragraphs, formatted runs, and tables from a DOCX file natively in the browser.
 */
export async function parseDocxBlob(blob: Blob): Promise<DocxParsed> {
  const buffer = new Uint8Array(await blob.arrayBuffer());
  const unzipped = safeUnzipXml(buffer, (norm) => norm === 'word/document.xml');
  const docBytes = findZipEntry(unzipped, 'word/document.xml');
  if (!docBytes) {
    throw new Error('Arquivo DOCX inválido (word/document.xml ausente).');
  }

  const xmlText = strFromU8(docBytes);
  const doc = new DOMParser().parseFromString(xmlText, 'application/xml');
  const body = getFirstDescendantByLocalName(doc.documentElement, 'body') ?? doc.documentElement;

  const paragraphs: DocxParagraph[] = [];
  const tables: string[][][] = [];
  const mdBlocks: string[] = [];

  for (let i = 0; i < body.children.length; i += 1) {
    const child = body.children[i];
    if (child.localName === 'p') {
      const parsed = parseDocxParagraphElement(child);
      if (parsed) {
        paragraphs.push(parsed);
        mdBlocks.push(paragraphToMarkdown(parsed));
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
        tables.push(tableRows);
        mdBlocks.push(tableToMarkdown(tableRows));
      }
    }
  }

  return {
    paragraphs,
    tables,
    markdown: mdBlocks.join('\n\n'),
  };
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

function parseWorksheetRows(xmlBytes: Uint8Array, sharedStrings: string[]): string[][] {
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
        } else {
          value = rawV;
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
export async function parseExcelBlob(blob: Blob, filename: string): Promise<ExcelParsed> {
  const lower = filename.toLowerCase();

  if (lower.endsWith('.xls') && !lower.endsWith('.xlsx')) {
    return { sheets: [], legacyUnsupported: true };
  }

  if (lower.endsWith('.csv') || lower.endsWith('.tsv')) {
    const rawText = await blob.text();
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
      norm === 'xl/workbook.xml' ||
      norm === 'xl/_rels/workbook.xml.rels' ||
      /^xl\/worksheets\/[^/]+\.xml$/.test(norm),
  );
  const sharedStrings = parseSharedStrings(findZipEntry(unzipped, 'xl/sharedStrings.xml'));

  const workbookBytes = findZipEntry(unzipped, 'xl/workbook.xml');
  const relsBytes = findZipEntry(unzipped, 'xl/_rels/workbook.xml.rels');

  const sheets: ExcelSheet[] = [];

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
        sheets.push({ name, rows: parseWorksheetRows(sheetBytes, sharedStrings) });
      }
    }
  }

  // Fallback: scan xl/worksheets/sheet*.xml directly
  if (sheets.length === 0) {
    const sheetPaths = Object.keys(unzipped)
      .filter((k) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(k))
      .sort();
    sheetPaths.forEach((path, idx) => {
      sheets.push({
        name: `Planilha ${idx + 1}`,
        rows: parseWorksheetRows(unzipped[path], sharedStrings),
      });
    });
  }

  return { sheets };
}
