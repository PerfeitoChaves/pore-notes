import type {
  AttachmentKind,
  CalloutKind,
  GifSize,
  MediaAlignment,
  PostitColor,
  TableAlignment,
} from '../types/note';
import {
  normalizePostitColor,
  parseAttachmentLine,
  parseAudioLine,
  parseCalloutHeader,
  parseColumnsHeader,
  parseGifSyntax,
  parseLinkCardLine,
  parsePromptHeader,
  parseTableAlignments,
  parseToggleHeader,
  parseVideoLine,
  splitTableRow,
} from './markdown.ts';

export type EditorBlock =
  | { id: string; type: 'line'; text: string }
  | {
      id: string;
      type: 'table';
      headers: string[];
      alignments: TableAlignment[];
      rows: string[][];
    }
  | {
      id: string;
      type: 'code';
      language: string;
      code: string;
      /** Math read from `$$ … $$` is written back the same way, not as ```math. */
      delimiter?: 'dollars';
    }
  | { id: string; type: 'postit'; color: PostitColor; title: string; body: string }
  | {
      id: string;
      type: 'prompt';
      title: string;
      body: string;
      collapsed: boolean;
      model?: string;
      tags?: string[];
    }
  | { id: string; type: 'callout'; kind: CalloutKind; title: string; text: string }
  | { id: string; type: 'toggle'; open: boolean; title: string; body: string }
  | { id: string; type: 'columns'; columns: string[] }
  | {
      id: string;
      type: 'gif';
      url: string;
      alt: string;
      size: GifSize;
      align: MediaAlignment;
      width?: number;
    }
  | { id: string; type: 'audio'; src: string; title: string; sizeLabel: string }
  | { id: string; type: 'video'; src: string; title: string; size: GifSize }
  | {
      id: string;
      type: 'attachment';
      kind: AttachmentKind;
      src: string;
      name: string;
      sizeLabel: string;
    }
  | { id: string; type: 'linkCard'; url: string; title: string; description: string }
  | { id: string; type: 'subpage'; noteId: string };

const FENCE_REGEX = /^\s*```([a-zA-Z0-9_-]*)\s*$/;
const DISPLAY_MATH_FENCE = /^\s*\$\$\s*$/;
const POSTIT_OPEN_REGEX = /^\s*:::postit(?:\[([a-z]+)\])?(?:\s+(.*))?$/i;
const FENCE_CLOSE_COLON_REGEX = /^\s*:::\s*$/;
const GIF_LINE_REGEX = /^\s*!\[([^\]]*)\]\(([^)]+)\)\s*$/;
const SUBPAGE_LINE_REGEX = /^\s*\[\[subpage:([a-zA-Z0-9_-]+)\]\]\s*$/;
const TABLE_SEP_REGEX = /^\s*\|?\s*:?-{3,}:?\s*(?:\|\s*:?-{3,}:?\s*)*\|?\s*$/;

let blockCounter = 0;

export function createBlockId(): string {
  blockCounter += 1;
  return `blk-${Date.now().toString(36)}-${blockCounter.toString(36)}`;
}

export function createEmptyLineBlock(text = ''): EditorBlock {
  return { id: createBlockId(), type: 'line', text };
}

export function createDefaultTableBlock(): EditorBlock {
  return {
    id: createBlockId(),
    type: 'table',
    headers: ['Coluna 1', 'Coluna 2', 'Coluna 3'],
    alignments: ['left', 'left', 'left'],
    rows: [
      ['Item A', 'Detalhe', 'Status'],
      ['Item B', 'Detalhe', 'Status'],
    ],
  };
}

export function createDefaultCodeBlock(language = 'typescript', code = ''): EditorBlock {
  return { id: createBlockId(), type: 'code', language, code };
}

export function createDefaultPostitBlock(
  color: PostitColor = 'amarelo',
  title = 'Lembrete',
  body = '',
): EditorBlock {
  return { id: createBlockId(), type: 'postit', color, title, body };
}

export function createDefaultPromptBlock(
  title = '',
  body = '',
  collapsed = false,
  model = '',
  tags: string[] = [],
): EditorBlock {
  return {
    id: createBlockId(),
    type: 'prompt',
    title,
    body,
    collapsed,
    ...(model ? { model } : {}),
    ...(tags.length > 0 ? { tags } : {}),
  };
}

export function createDefaultCalloutBlock(
  text = '',
  kind: CalloutKind = 'destaque',
  title = '',
): EditorBlock {
  return { id: createBlockId(), type: 'callout', kind, title, text };
}

export function createDefaultToggleBlock(
  title = '',
  body = '',
  open = true,
): EditorBlock {
  return { id: createBlockId(), type: 'toggle', open, title, body };
}

export function createDefaultColumnsBlock(count: 2 | 3 = 2): EditorBlock {
  return {
    id: createBlockId(),
    type: 'columns',
    columns: count === 3 ? ['', '', ''] : ['', ''],
  };
}

export function createGifBlock(
  url: string,
  alt: string,
  size: GifSize = 'md',
  align: MediaAlignment = 'left',
  width?: number,
): EditorBlock {
  return { id: createBlockId(), type: 'gif', url, alt, size, align, width };
}

export function createImageBlock(
  url: string,
  alt: string,
  size: GifSize = 'md',
  align: MediaAlignment = 'left',
): EditorBlock {
  return createGifBlock(url, alt, size, align);
}

export function createAudioBlock(src: string, title: string, sizeLabel = ''): EditorBlock {
  return { id: createBlockId(), type: 'audio', src, title, sizeLabel };
}

export function createVideoBlock(src: string, title = '', size: GifSize = 'md'): EditorBlock {
  return { id: createBlockId(), type: 'video', src, title, size };
}

export function createAttachmentBlock(
  kind: AttachmentKind,
  src: string,
  name: string,
  sizeLabel = '',
): EditorBlock {
  return { id: createBlockId(), type: 'attachment', kind, src, name, sizeLabel };
}

export function createLinkCardBlock(
  url: string,
  title: string,
  description = '',
): EditorBlock {
  return { id: createBlockId(), type: 'linkCard', url, title, description };
}

export function createSubpageBlock(noteId: string): EditorBlock {
  return { id: createBlockId(), type: 'subpage', noteId };
}

function isListOrQuoteLine(text: string): boolean {
  return /^\s*(?:[-*+]\s|\d+\.\s|>\s?)/.test(text);
}

type DistributeOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;
type RawEditorBlock = DistributeOmit<EditorBlock, 'id'>;

/**
 * Parses Markdown text into editable blocks while preserving existing block IDs when possible.
 */
export function parseContentToBlocks(
  content: string,
  previousBlocks?: EditorBlock[],
): EditorBlock[] {
  const normalized = content.replace(/\r\n/g, '\n');
  if (normalized.trim() === '') {
    const reuse =
      previousBlocks && previousBlocks.length === 1 && previousBlocks[0].type === 'line'
        ? previousBlocks[0].id
        : createBlockId();
    return [{ id: reuse, type: 'line', text: '' }];
  }

  const lines = normalized.split('\n');
  const rawBlocks: RawEditorBlock[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    if (line.trim() === '') {
      const from = i;
      while (i < lines.length && lines[i].trim() === '') i += 1;
      // One blank line only parts two blocks. Each empty line left in the note writes two more; at the
      // start and at the end there is nothing to part.
      const parts = from > 0 && i < lines.length ? 1 : 0;
      for (let left = Math.floor((i - from - parts) / 2); left > 0; left -= 1) rawBlocks.push({ type: 'line', text: '' });
      continue;
    }

    // Display Math Block ($$ ... $$) — only with a closing $$, so a lone `$$`
    // line stays text instead of swallowing the rest of the note.
    if (DISPLAY_MATH_FENCE.test(line)) {
      const close = lines.findIndex((l, idx) => idx > i && DISPLAY_MATH_FENCE.test(l));
      if (close !== -1) {
        rawBlocks.push({
          type: 'code',
          language: 'math',
          code: lines.slice(i + 1, close).join('\n'),
          delimiter: 'dollars',
        });
        i = close + 1;
        continue;
      }
    }
    const singleMath = line.match(/^\s*\$\$(.+)\$\$\s*$/);
    if (singleMath) {
      rawBlocks.push({ type: 'code', language: 'math', code: singleMath[1].trim(), delimiter: 'dollars' });
      i += 1;
      continue;
    }

    // Code block
    const fenceMatch = line.match(FENCE_REGEX);
    if (fenceMatch) {
      const language = fenceMatch[1] || 'texto';
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !FENCE_REGEX.test(lines[i])) {
        codeLines.push(lines[i]);
        i += 1;
      }
      if (i < lines.length) i += 1;
      rawBlocks.push({ type: 'code', language, code: codeLines.join('\n') });
      continue;
    }

    // Post-it block
    const postitMatch = line.match(POSTIT_OPEN_REGEX);
    if (postitMatch) {
      const color = normalizePostitColor(postitMatch[1]);
      const title = (postitMatch[2] ?? '').trim();
      const bodyLines: string[] = [];
      i += 1;
      while (i < lines.length && !FENCE_CLOSE_COLON_REGEX.test(lines[i])) {
        bodyLines.push(lines[i]);
        i += 1;
      }
      if (i < lines.length) i += 1;
      rawBlocks.push({ type: 'postit', color, title, body: bodyLines.join('\n') });
      continue;
    }

    // Prompt block
    const promptParsed = parsePromptHeader(line);
    if (promptParsed) {
      const bodyLines: string[] = [];
      i += 1;
      while (i < lines.length && !FENCE_CLOSE_COLON_REGEX.test(lines[i])) {
        bodyLines.push(lines[i]);
        i += 1;
      }
      if (i < lines.length) i += 1;
      rawBlocks.push({
        type: 'prompt',
        title: promptParsed.title,
        body: bodyLines.join('\n'),
        collapsed: promptParsed.collapsed,
        ...(promptParsed.model ? { model: promptParsed.model } : {}),
        ...(promptParsed.tags.length > 0 ? { tags: promptParsed.tags } : {}),
      });
      continue;
    }

    // Callout / Destaque block
    const calloutParsed = parseCalloutHeader(line);
    if (calloutParsed) {
      const calloutLines: string[] = [];
      i += 1;
      while (i < lines.length && !FENCE_CLOSE_COLON_REGEX.test(lines[i])) {
        calloutLines.push(lines[i]);
        i += 1;
      }
      if (i < lines.length) i += 1;
      rawBlocks.push({
        type: 'callout',
        kind: calloutParsed.kind,
        title: calloutParsed.title,
        text: calloutLines.join('\n').trim(),
      });
      continue;
    }

    // Collapsible toggle block
    const toggleParsed = parseToggleHeader(line);
    if (toggleParsed) {
      const toggleLines: string[] = [];
      i += 1;
      while (i < lines.length && !FENCE_CLOSE_COLON_REGEX.test(lines[i])) {
        toggleLines.push(lines[i]);
        i += 1;
      }
      if (i < lines.length) i += 1;
      rawBlocks.push({
        type: 'toggle',
        open: toggleParsed.open,
        title: toggleParsed.title,
        body: toggleLines.join('\n'),
      });
      continue;
    }

    // Multi-column layout block
    const columnsParsed = parseColumnsHeader(line);
    if (columnsParsed) {
      const colBuffers: string[][] = [[]];
      i += 1;
      while (i < lines.length && !FENCE_CLOSE_COLON_REGEX.test(lines[i])) {
        if (/^\s*---col---\s*$/i.test(lines[i])) {
          colBuffers.push([]);
        } else {
          colBuffers[colBuffers.length - 1].push(lines[i]);
        }
        i += 1;
      }
      if (i < lines.length) i += 1;
      const cols = colBuffers.map((buf) => buf.join('\n').trim());
      while (cols.length < columnsParsed.count) {
        cols.push('');
      }
      rawBlocks.push({ type: 'columns', columns: cols.slice(0, 3) });
      continue;
    }

    // GIF / Image card
    const gifMatch = line.match(GIF_LINE_REGEX);
    if (gifMatch) {
      const parsedGif = parseGifSyntax(gifMatch[1], gifMatch[2]);
      if (parsedGif) {
        rawBlocks.push({ type: 'gif', ...parsedGif });
        i += 1;
        continue;
      }
    }

    // Audio card
    const audioParsed = parseAudioLine(line);
    if (audioParsed) {
      rawBlocks.push({ type: 'audio', ...audioParsed });
      i += 1;
      continue;
    }

    // Video card
    const videoParsed = parseVideoLine(line);
    if (videoParsed) {
      rawBlocks.push({ type: 'video', ...videoParsed });
      i += 1;
      continue;
    }

    // File attachment card
    const fileParsed = parseAttachmentLine(line);
    if (fileParsed) {
      rawBlocks.push({ type: 'attachment', ...fileParsed });
      i += 1;
      continue;
    }

    // Link bookmark card
    const linkParsed = parseLinkCardLine(line);
    if (linkParsed) {
      rawBlocks.push({ type: 'linkCard', ...linkParsed });
      i += 1;
      continue;
    }

    // Subpage card
    const subpageMatch = line.match(SUBPAGE_LINE_REGEX);
    if (subpageMatch) {
      rawBlocks.push({ type: 'subpage', noteId: subpageMatch[1] });
      i += 1;
      continue;
    }

    // GFM Table
    if (
      line.includes('|') &&
      i + 1 < lines.length &&
      lines[i + 1].includes('|') &&
      TABLE_SEP_REGEX.test(lines[i + 1])
    ) {
      const headers = splitTableRow(line);
      const alignments = parseTableAlignments(lines[i + 1], headers.length);
      const rows: string[][] = [];
      i += 2;
      while (i < lines.length && lines[i].trim() !== '' && lines[i].includes('|')) {
        const rawRow = splitTableRow(lines[i]);
        const normalizedRow = headers.map((_, colIdx) => rawRow[colIdx] ?? '');
        rows.push(normalizedRow);
        i += 1;
      }
      rawBlocks.push({ type: 'table', headers, alignments, rows });
      continue;
    }

    // Plain / heading / list / task / quote / hr line
    rawBlocks.push({ type: 'line', text: line });
    i += 1;
  }

  if (rawBlocks.length === 0) {
    return [createEmptyLineBlock('')];
  }

  return rawBlocks.map((block, index) => {
    const prev = previousBlocks?.[index];
    const id = prev && prev.type === block.type ? prev.id : createBlockId();
    return { ...block, id } as EditorBlock;
  });
}

function escapeTableCell(value: string): string {
  return value.replace(/[\\|]/g, '\\$&').replace(/\r?\n/g, ' ').trim();
}

function serializeAlignment(alignment: TableAlignment): string {
  if (alignment === 'center') return ':---:';
  if (alignment === 'right') return '---:';
  return ':---';
}

function serializeSingleBlock(block: EditorBlock): string {
  switch (block.type) {
    case 'line':
      return block.text;
    case 'table': {
      const headerRow = `| ${block.headers.map(escapeTableCell).join(' | ')} |`;
      const sepRow = `| ${block.headers
        .map((_, idx) => serializeAlignment(block.alignments[idx] ?? 'left'))
        .join(' | ')} |`;
      const bodyRows = block.rows.map(
        (row) => `| ${block.headers.map((__, idx) => escapeTableCell(row[idx] ?? '')).join(' | ')} |`,
      );
      return [headerRow, sepRow, ...bodyRows].join('\n');
    }
    case 'code': {
      if (block.delimiter === 'dollars' && block.language === 'math') {
        return `$$\n${block.code}\n$$`;
      }
      const lang = block.language && block.language !== 'texto' ? block.language : '';
      return `\`\`\`${lang}\n${block.code}\n\`\`\``;
    }
    case 'postit': {
      const header = block.title.trim()
        ? `:::postit[${block.color}] ${block.title.trim()}`
        : `:::postit[${block.color}]`;
      return `${header}\n${block.body}\n:::`;
    }
    case 'prompt': {
      const attrs = [`collapsed=${block.collapsed}`];
      const cleanModel = block.model?.replace(/[|\]]/g, '').trim();
      if (cleanModel) {
        attrs.push(`model=${cleanModel}`);
      }
      const cleanTags = (block.tags ?? [])
        .map((t) => t.replace(/[|,\]]/g, '').trim().toLowerCase())
        .filter(Boolean);
      if (cleanTags.length > 0) {
        attrs.push(`tags=${cleanTags.join(',')}`);
      }
      const titlePart = block.title.trim() ? ` ${block.title.trim()}` : '';
      return `:::prompt[${attrs.join('|')}]${titlePart}\n${block.body}\n:::`;
    }
    case 'callout':
      if (block.kind === 'destaque' && !block.title.trim()) {
        return `:::destaque\n${block.text}\n:::`;
      }
      return `:::callout[${block.kind}]${block.title.trim() ? ` ${block.title.trim()}` : ''}\n${block.text}\n:::`;
    case 'toggle':
      return `:::toggle[open=${block.open}]${block.title.trim() ? ` ${block.title.trim()}` : ''}\n${block.body}\n:::`;
    case 'columns': {
      const count = block.columns.length === 3 ? 3 : 2;
      const cols = block.columns.slice(0, count);
      while (cols.length < count) cols.push('');
      return `:::colunas[${count}]\n${cols.join('\n---col---\n')}\n:::`;
    }
    case 'gif': {
      const cleanAlt = block.alt.replace(/[|\]]/g, '').trim();
      const parts = [cleanAlt ? `gif:${cleanAlt}` : 'gif:'];
      parts.push(`size=${block.size}`);
      if (block.align && block.align !== 'left') {
        parts.push(`align=${block.align}`);
      }
      if (block.width) {
        parts.push(`w=${Math.round(block.width)}`);
      }
      return `![${parts.join('|')}](${block.url})`;
    }
    case 'audio': {
      const cleanTitle = block.title.replace(/[|\]]/g, '').trim() || 'Áudio';
      const meta = block.sizeLabel ? `${cleanTitle}|size=${block.sizeLabel}` : cleanTitle;
      return `:::audio[${meta}](${block.src})`;
    }
    case 'video': {
      const cleanTitle = block.title.replace(/[|\]]/g, '').trim();
      const meta = cleanTitle ? `${cleanTitle}|size=${block.size}` : `|size=${block.size}`;
      return `:::video[${meta}](${block.src})`;
    }
    case 'attachment': {
      const cleanName = block.name.replace(/[|\]]/g, '').trim() || 'documento';
      const parts = [`kind=${block.kind}`, `name=${cleanName}`];
      if (block.sizeLabel) parts.push(`size=${block.sizeLabel}`);
      return `:::file[${parts.join('|')}](${block.src})`;
    }
    case 'linkCard': {
      const cleanTitle = block.title.replace(/[|\]]/g, '').trim() || block.url;
      const cleanDesc = block.description.replace(/[|\]]/g, '').trim();
      const meta = cleanDesc ? `${cleanTitle}|${cleanDesc}` : cleanTitle;
      // ")" would end the markdown link early (e.g. Wikipedia URLs), so keep it percent-encoded.
      const safeUrl = block.url.replace(/\(/g, '%28').replace(/\)/g, '%29');
      return `:::link[${meta}](${safeUrl})`;
    }
    case 'subpage':
      return `[[subpage:${block.noteId}]]`;
  }
}

/**
 * Serializes editor blocks cleanly back to Markdown text.
 */
export function serializeBlocksToContent(blocks: EditorBlock[]): string {
  if (blocks.length === 0) return '';

  const parts: string[] = [];
  for (let i = 0; i < blocks.length; i += 1) {
    const current = blocks[i];
    const serialized = serializeSingleBlock(current);

    if (i === 0) {
      parts.push(serialized);
      continue;
    }

    const prev = blocks[i - 1];
    const bothTightLists =
      prev.type === 'line' &&
      current.type === 'line' &&
      isListOrQuoteLine(prev.text) &&
      isListOrQuoteLine(current.text);

    parts.push(bothTightLists ? '\n' : '\n\n');
    parts.push(serialized);
  }

  return parts.join('');
}

/**
 * Where each block starts in serializeBlocksToContent(blocks), using the same separators
 * (a blank line between blocks, a single newline between list or quote lines).
 */
export function blockContentOffsets(blocks: EditorBlock[]): { start: number; length: number }[] {
  const out: { start: number; length: number }[] = [];
  let cursor = 0;
  for (let i = 0; i < blocks.length; i += 1) {
    const current = blocks[i];
    if (i > 0) {
      const prev = blocks[i - 1];
      const bothTightLists =
        prev.type === 'line' &&
        current.type === 'line' &&
        isListOrQuoteLine(prev.text) &&
        isListOrQuoteLine(current.text);
      cursor += bothTightLists ? 1 : 2;
    }
    const length = serializeSingleBlock(current).length;
    out.push({ start: cursor, length });
    cursor += length;
  }
  return out;
}

/**
 * Reorders one or multiple selected blocks to the target insertion index,
 * preserving relative order among moved blocks.
 */
export function reorderBlocks(
  blocks: EditorBlock[],
  movingIds: string[],
  rawTargetIndex: number,
): EditorBlock[] {
  const movingSet = new Set(movingIds);
  const moving = blocks.filter((b) => movingSet.has(b.id));
  if (moving.length === 0) return blocks;

  const remaining = blocks.filter((b) => !movingSet.has(b.id));
  let adjustedIndex = 0;
  const clampedRaw = Math.max(0, Math.min(blocks.length, rawTargetIndex));
  for (let i = 0; i < clampedRaw; i += 1) {
    if (!movingSet.has(blocks[i].id)) {
      adjustedIndex += 1;
    }
  }

  return [
    ...remaining.slice(0, adjustedIndex),
    ...moving,
    ...remaining.slice(adjustedIndex),
  ];
}

/**
 * Wraps or unwraps the content portion of a Markdown line, keeping structural prefixes intact.
 */
export function applyFormatToLineContent(
  rawLine: string,
  prefix: string,
  suffix = prefix,
): string {
  const cleanLine = rawLine.replace(/^\n+|\n+$/g, '');
  const prefixMatch = cleanLine.match(
    /^(\s*(?:#{1,4}\s+|[-*]\s+\[[ xX]\]\s+|[-*+]\s+|\d+\.\s+|>\s?))(.*)$/,
  );
  const head = prefixMatch ? prefixMatch[1] : '';
  const body = (prefixMatch ? prefixMatch[2] : cleanLine).trim();
  if (!body) return cleanLine;

  if (body.startsWith(prefix) && body.endsWith(suffix) && body.length > prefix.length + suffix.length) {
    return `${head}${body.slice(prefix.length, body.length - suffix.length)}`;
  }
  return `${head}${prefix}${body}${suffix}`;
}
