import { randomToken } from './randomId.ts';
/**
 * Anki deck import & export codec for Pore Flashcards (FSRS):
 * - `.apkg` (Anki 2.0 / 2.1 ZIP containing SQLite3 `collection.anki21` or `collection.anki2` + `media`)
 * - `.tsv` / `.txt` (Anki tab-separated text with `#separator:`, `#html:`, `#tags column:` directives)
 *
 * Converts HTML <-> Markdown, Anki Cloze (`{{c1::answer::hint}}`), LaTeX (`\(...\)` / `\[...\]`),
 * the images inside an `.apkg`, and maps SM-2 / FSRS scheduling bidirectionally.
 */

import { strFromU8, strToU8, unzipSync, zipSync, type Zippable } from 'fflate';
import { isSafeMediaUrl, replaceImages } from './markdown.ts';
import { buildSqliteDatabase, openSqliteDatabase, type SqliteValue } from './sqliteMini.ts';
import type { ManualFlashcard, SrsScheduleState } from './studySystem.ts';

const DAY_MS = 86_400_000;
const MAX_APKG_ENTRIES = 10_000;
const MAX_APKG_BYTES = 200 * 1024 * 1024;
const FIELD_SEP = '\x1f';

export interface AnkiImportedCard {
  front: string;
  back: string;
  tag?: string;
  srs?: SrsScheduleState;
}

export interface AnkiImportResult {
  format: 'apkg' | 'tsv';
  deckName: string;
  cards: AnkiImportedCard[];
  /** The pictures its cards show, by the name each has in the package. */
  images: Map<string, Uint8Array>;
  skipped: number;
  warning?: string;
}

export interface AnkiExportCard {
  front: string;
  back: string;
  tag?: string;
  srs?: SrsScheduleState;
}

export interface AnkiExportImage {
  name: string;
  mime: string;
  bytes: Uint8Array;
}

/* ─────────────────────────── HTML <-> Markdown + Cloze + LaTeX ─────────────────────────── */

const HTML_ENTITIES: Record<string, string> = {
  '&nbsp;': ' ',
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#39;': "'",
  '&apos;': "'",
  '&mdash;': '—',
  '&ndash;': '–',
  '&hellip;': '…',
};

function decodeHtmlEntities(raw: string): string {
  return raw
    .replace(/&(?:nbsp|amp|lt|gt|quot|#39|apos|mdash|ndash|hellip);/gi, (m) => {
      return HTML_ENTITIES[m.toLowerCase()] ?? m;
    })
    .replace(/&#(\d+);/g, (_m, dec: string) => {
      const cp = Number.parseInt(dec, 10);
      return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : '';
    })
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex: string) => {
      const cp = Number.parseInt(hex, 16);
      return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : '';
    });
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** Stands for a picture while the words around it change, so that nothing touches its address. */
const imageMark = (n: number) => `\uE000${n}\uE001`;
const IMAGE_MARK = /\uE000(\d+)\uE001/g;

function htmlAttribute(tag: string, name: string): string {
  const found = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+))`, 'i').exec(tag);
  return decodeHtmlEntities(found?.[1] ?? found?.[2] ?? found?.[3] ?? '').trim();
}

function stripHtmlBlock(input: string, tagName: 'style' | 'script'): string {
  const openToken = `<${tagName}`;
  const closeToken = `</${tagName}`;
  let current = input;
  for (;;) {
    const lower = current.toLowerCase();
    let out = '';
    let pos = 0;
    let removed = false;
    while (pos < current.length) {
      const start = lower.indexOf(openToken, pos);
      if (start === -1) {
        out += current.slice(pos);
        break;
      }
      const nextChar = lower[start + openToken.length];
      const isTagBoundary = !nextChar || /[\s/>]/.test(nextChar);
      if (!isTagBoundary) {
        out += current.slice(pos, start + openToken.length);
        pos = start + openToken.length;
        continue;
      }
      out += current.slice(pos, start);
      removed = true;
      let searchFrom = start + openToken.length;
      let endIdx = -1;
      while (searchFrom < current.length) {
        const closeStart = lower.indexOf(closeToken, searchFrom);
        if (closeStart === -1) break;
        const afterClose = lower[closeStart + closeToken.length];
        if (!afterClose || /[\s>]/.test(afterClose)) {
          const gt = current.indexOf('>', closeStart + closeToken.length);
          endIdx = gt === -1 ? current.length : gt + 1;
          break;
        }
        searchFrom = closeStart + closeToken.length;
      }
      pos = endIdx === -1 ? current.length : endIdx;
    }
    current = out;
    if (!removed) break;
  }
  return current;
}

function stripHtmlTags(input: string): string {
  let current = input;
  for (;;) {
    let out = '';
    let pos = 0;
    let removed = false;
    while (pos < current.length) {
      const lt = current.indexOf('<', pos);
      if (lt === -1) {
        out += current.slice(pos);
        break;
      }
      const gt = current.indexOf('>', lt + 1);
      if (gt === -1) {
        out += current.slice(pos);
        break;
      }
      out += current.slice(pos, lt);
      pos = gt + 1;
      removed = true;
    }
    current = out;
    if (!removed) break;
  }
  return current;
}

export function ankiHtmlToMarkdown(
  raw: string,
  options?: { resolveImage?: (filename: string) => string | null },
): string {
  if (!raw) return '';
  let text = raw.replace(/\r\n/g, '\n');

  // Remove <style> and <script> blocks cleanly without HTML regexes.
  text = stripHtmlBlock(text, 'style');
  text = stripHtmlBlock(text, 'script');

  // MathJax / LaTeX markers -> Pore `$` / `$$`.
  text = text.replace(/\\\[([\s\S]*?)\\\]/g, (_m, inner: string) => `$$${inner.trim()}$$`);
  text = text.replace(/\\\(([\s\S]*?)\\\)/g, (_m, inner: string) => `$${inner.trim()}$`);
  text = text.replace(/\[\$\$\]([\s\S]*?)\[\/\$\$\]/gi, (_m, inner: string) => `$$${inner.trim()}$$`);
  text = text.replace(/\[\$\]([\s\S]*?)\[\/\$\]/gi, (_m, inner: string) => `$${inner.trim()}$`);
  text = text.replace(/\[latex\]([\s\S]*?)\[\/latex\]/gi, (_m, inner: string) => `$${inner.trim()}$`);

  // Strip Anki sound refs `[sound:foo.mp3]` unless referenced later.
  text = text.replace(/\[sound:[^\]]+\]/gi, '').trim();

  // Images `<img src="foo.png" ...>`: the app draws one only in a line of its own.
  const images: string[] = [];
  text = text.replace(/<img\b(?:"[^"]*"|'[^']*'|[^"'>])*>/gi, (tag) => {
    const name = htmlAttribute(tag, 'src');
    const onTheWeb = /^(?:https?|data):/i.test(name) && isSafeMediaUrl(name);
    const src = onTheWeb
      ? name.replace(/[()\s]/g, (c) => `%${c.charCodeAt(0).toString(16)}`)
      : options?.resolveImage?.(name);
    if (!src) return '';
    images.push(`![${htmlAttribute(tag, 'alt').replace(/[[\]|\n]/g, ' ').replace(/ {2,}/g, ' ').trim()}](${src})`);
    return `\n${imageMark(images.length - 1)}\n`;
  });
  const around = (mark: string) => (_m: string, inner: string) =>
    inner
      .split(/(\n\uE000\d+\uE001\n)/)
      .map((part, i) => (i % 2 === 1 || !part.trim() ? part : `${mark}${part}${mark}`))
      .join('');

  // Inline formatting
  text = text.replace(/<(?:b|strong)\b[^>]*>([\s\S]*?)<\/(?:b|strong)>/gi, around('**'));
  text = text.replace(/<(?:i|em)\b[^>]*>([\s\S]*?)<\/(?:i|em)>/gi, around('*'));
  text = text.replace(/<code\b[^>]*>([\s\S]*?)<\/code>/gi, '`$1`');
  text = text.replace(/<pre\b[^>]*>([\s\S]*?)<\/pre>/gi, (_m, inner: string) => {
    return `\n\`\`\`\n${stripHtmlTags(inner)}\n\`\`\`\n`;
  });
  text = text.replace(/<li\b[^>]*>([\s\S]*?)<\/li>/gi, '\n- $1');
  text = text.replace(/<br\s*\/?>/gi, '\n');
  text = text.replace(/<\/(?:div|p|h[1-6]|tr|ul|ol|blockquote)>/gi, '\n');
  text = stripHtmlTags(text);

  text = decodeHtmlEntities(text);
  // Collapse excessive blank lines & trailing spaces per line.
  return text
    .split('\n')
    .map((line) => line.replace(/[ \t]+$/g, ''))
    .join('\n')
    .replace(/\s+(?=\uE000)|(?<=\uE001)\s+/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .replace(IMAGE_MARK, (_m, n: string) => images[Number(n)]);
}

/** @param imageFile the name a picture kept in the app has in the package, or nothing if it is not in it */
export function markdownToAnkiHtml(md: string, imageFile?: (address: string) => string | undefined): string {
  if (!md) return '';
  const images: string[] = [];
  const text = replaceImages(md.replace(/\r\n/g, '\n').trim(), ({ url, alt }) => {
    const src = url.startsWith('media:') ? imageFile?.(url) : url;
    if (!src) return alt;
    images.push(`<img src="${escapeHtml(src)}"${alt ? ` alt="${escapeHtml(alt)}"` : ''}>`);
    return imageMark(images.length - 1);
  });
  let html = escapeHtml(text);
  // Block math `$$...$$` -> `\[...\]`
  html = html.replace(/\$\$([\s\S]+?)\$\$/g, (_m, inner: string) => `\\[${inner.trim()}\\]`);
  // Inline math `$...$` -> `\(...\)`
  html = html.replace(/(?<!\$)\$(?!\$)([^$\n]+?)(?<!\$)\$(?!\$)/g, (_m, inner: string) => `\\(${inner.trim()}\\)`);
  // Inline code
  html = html.replace(/`([^`\n]+)`/g, '<code>$1</code>');
  // Bold & italic
  html = html.replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>');
  html = html.replace(/(?<!\*)\*([^*\n]+)\*(?!\*)/g, '<i>$1</i>');
  // Line breaks
  html = html.replace(/\n/g, '<br>');
  return html.replace(IMAGE_MARK, (_m, n: string) => images[Number(n)]);
}

const CLOZE_RE = /\{\{c(\d+)::([^}:]+)(?:::([^}]+))?\}\}/gi;

function expandAnkiCloze(
  rawText: string,
  extraBack: string,
  onlyOrd?: number,
): Array<{ front: string; back: string }> {
  const indices = new Set<number>();
  CLOZE_RE.lastIndex = 0;
  for (let m = CLOZE_RE.exec(rawText); m; m = CLOZE_RE.exec(rawText)) {
    const idx = Number.parseInt(m[1], 10);
    if (idx >= 1) indices.add(idx);
  }
  if (indices.size === 0) return [];
  const targets =
    onlyOrd !== undefined && indices.has(onlyOrd + 1)
      ? [onlyOrd + 1]
      : [...indices].sort((a, b) => a - b);

  const out: Array<{ front: string; back: string }> = [];
  for (const targetIdx of targets) {
    const answers: string[] = [];
    const front = rawText.replace(
      CLOZE_RE,
      (_m, numStr: string, ans: string, hint?: string) => {
        const n = Number.parseInt(numStr, 10);
        if (n === targetIdx) {
          answers.push(ans.trim());
          return hint?.trim() ? `**[ ${hint.trim()} ]**` : '**[ … ]**';
        }
        return ans.trim();
      },
    );
    const revealed = rawText.replace(CLOZE_RE, (_m, numStr: string, ans: string) => {
      const n = Number.parseInt(numStr, 10);
      return n === targetIdx ? `**${ans.trim()}**` : ans.trim();
    });
    const backParts = [
      answers.length > 0 ? answers.join(' · ') : '',
      revealed,
      extraBack.trim(),
    ].filter(Boolean);
    out.push({ front: front.trim(), back: backParts.join('\n\n') });
  }
  return out;
}

/* ─────────────────────────── Anki TSV / TXT Codec ─────────────────────────── */

function parseCsvLine(line: string, sep: string): string[] {
  const fields: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          cur += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        cur += ch;
      }
    } else if (ch === '"' && cur.length === 0) {
      inQuotes = true;
    } else if (ch === sep) {
      fields.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  fields.push(cur);
  return fields;
}

function splitRfcRecords(raw: string): string[] {
  const text = raw.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
  const records: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (ch === '"') {
      cur += ch;
      if (inQuotes && text[i + 1] === '"') {
        cur += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === '\n' && !inQuotes) {
      records.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  if (cur.length > 0) records.push(cur);
  return records;
}

function mapSeparatorDirective(raw: string): string {
  const lower = raw.trim().toLowerCase();
  if (lower === 'tab' || lower === '\\t') return '\t';
  if (lower === 'comma' || lower === ',') return ',';
  if (lower === 'semicolon' || lower === ';') return ';';
  if (lower === 'pipe' || lower === '|') return '|';
  if (lower === 'colon' || lower === ':') return ':';
  if (lower === 'space') return ' ';
  return raw.length === 1 ? raw : '\t';
}

export function parseAnkiTsv(rawText: string, fileName = 'Anki'): AnkiImportResult {
  const records = splitRfcRecords(rawText);
  let separator = '\t';
  let isHtml = true;
  let tagsCol = -1; // 1-based from Anki directive
  let deckName = fileName.replace(/\.(tsv|txt|csv)$/i, '').trim() || 'Deck Anki';

  const dataRows: string[] = [];
  for (const rec of records) {
    const trimmed = rec.trim();
    if (!trimmed) continue;
    if (trimmed.startsWith('#')) {
      const mSep = /^#separator:(.+)$/i.exec(trimmed);
      if (mSep) {
        separator = mapSeparatorDirective(mSep[1]);
        continue;
      }
      const mHtml = /^#html:(true|false)$/i.exec(trimmed);
      if (mHtml) {
        isHtml = mHtml[1].toLowerCase() === 'true';
        continue;
      }
      const mTags = /^#tags\s+column:(\d+)$/i.exec(trimmed);
      if (mTags) {
        tagsCol = Number.parseInt(mTags[1], 10);
        continue;
      }
      const mDeck = /^#deck:(.+)$/i.exec(trimmed);
      if (mDeck) {
        deckName = mDeck[1].trim() || deckName;
        continue;
      }
      continue;
    }
    dataRows.push(rec);
  }

  // Fallback separator detection when no #separator directive was given
  if (dataRows.length > 0 && !dataRows[0].includes('\t')) {
    if (dataRows[0].includes(';')) separator = ';';
    else if (fileName.toLowerCase().endsWith('.csv') && dataRows[0].includes(',')) separator = ',';
  }

  const cards: AnkiImportedCard[] = [];
  let skipped = 0;

  for (const row of dataRows) {
    // Support Pore's native `Pergunta >> Resposta` lines as fallback inside .txt imports.
    if (!row.includes(separator) && row.includes(' >> ')) {
      const idx = row.indexOf(' >> ');
      const front = row.slice(0, idx).trim();
      const back = row.slice(idx + 4).trim();
      if (front && back) cards.push({ front, back });
      else skipped += 1;
      continue;
    }

    const cols = parseCsvLine(row, separator);
    if (cols.length < 2) {
      // Single column with Anki Cloze?
      if (cols.length === 1 && CLOZE_RE.test(cols[0])) {
        const clean = isHtml ? ankiHtmlToMarkdown(cols[0]) : cols[0].trim();
        const expanded = expandAnkiCloze(clean, '');
        if (expanded.length > 0) {
          for (const item of expanded) cards.push(item);
          continue;
        }
      }
      skipped += 1;
      continue;
    }

    const rawFront = isHtml ? ankiHtmlToMarkdown(cols[0]) : cols[0].trim();
    const rawBack = isHtml ? ankiHtmlToMarkdown(cols[1]) : cols[1].trim();
    const tagIdx = tagsCol >= 1 ? tagsCol - 1 : cols.length >= 3 ? 2 : -1;
    const rawTag = tagIdx >= 0 && cols[tagIdx] ? cols[tagIdx].trim().replace(/\s+/g, ' ') : '';
    const tag = rawTag ? rawTag.split(' ')[0] : undefined;

    if (!rawFront && !rawBack) {
      skipped += 1;
      continue;
    }

    if (CLOZE_RE.test(rawFront)) {
      const expanded = expandAnkiCloze(rawFront, rawBack);
      if (expanded.length > 0) {
        for (const item of expanded) {
          cards.push({ ...item, ...(tag ? { tag } : {}) });
        }
        continue;
      }
    }

    cards.push({
      front: rawFront || '—',
      back: rawBack || '—',
      ...(tag ? { tag } : {}),
    });
  }

  return {
    format: 'tsv',
    deckName,
    cards,
    images: new Map(),
    skipped,
  };
}

function escapeTsvField(value: string): string {
  const clean = value.replace(/\r\n/g, '\n');
  if (clean.includes('\t') || clean.includes('"') || clean.includes('\n')) {
    return `"${clean.replace(/"/g, '""')}"`;
  }
  return clean;
}

export function serializeAnkiTsv(cards: readonly AnkiExportCard[]): string {
  const lines = ['#separator:tab', '#html:true', '#tags column:3'];
  for (const card of cards) {
    const frontHtml = markdownToAnkiHtml(card.front);
    const backHtml = markdownToAnkiHtml(card.back);
    const tag = (card.tag ?? '').trim().replace(/\s+/g, '_');
    lines.push(`${escapeTsvField(frontHtml)}\t${escapeTsvField(backHtml)}\t${escapeTsvField(tag)}`);
  }
  return `${lines.join('\n')}\n`;
}

/* ─────────────────────────── Anki `.apkg` Codec ─────────────────────────── */

function numVal(v: SqliteValue | undefined, fallback = 0): number {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'bigint') return Number(v);
  return fallback;
}

function strVal(v: SqliteValue | undefined): string {
  return typeof v === 'string' ? v : '';
}

function mapAnkiCardToSrs(
  cardRow: SqliteValue[],
  colCrtSec: number,
  nowMs: number,
): SrsScheduleState | undefined {
  // Anki `cards` columns: 0:id, 1:nid, 2:did, 3:ord, 4:mod, 5:usn, 6:type, 7:queue,
  // 8:due, 9:ivl, 10:factor, 11:reps, 12:lapses, 13:left, 14:odue, 15:odid, 16:flags, 17:data
  const type = numVal(cardRow[6], 0);
  const queue = numVal(cardRow[7], 0);
  const due = numVal(cardRow[8], 0);
  const ivl = numVal(cardRow[9], 0);
  const factor = numVal(cardRow[10], 0);
  const reps = numVal(cardRow[11], 0);
  const lapses = numVal(cardRow[12], 0);
  const modSec = numVal(cardRow[4], 0);
  const dataStr = strVal(cardRow[17]);

  if (type === 0 && reps === 0) return undefined;

  let stability: number | undefined;
  let difficulty: number | undefined;
  if (dataStr && dataStr.startsWith('{')) {
    try {
      const parsed = JSON.parse(dataStr) as { s?: unknown; d?: unknown };
      if (typeof parsed.s === 'number' && Number.isFinite(parsed.s) && parsed.s > 0) {
        stability = parsed.s;
      }
      if (typeof parsed.d === 'number' && Number.isFinite(parsed.d)) {
        difficulty = Math.min(10, Math.max(1, parsed.d));
      }
    } catch {
      // ignore non-JSON card data
    }
  }

  let dueAt = nowMs;
  if (queue === 2 && colCrtSec > 0) {
    // Review queue: `due` is days since collection creation `crt`.
    dueAt = colCrtSec * 1000 + due * DAY_MS;
  } else if ((queue === 1 || queue === 3) && due > 1_000_000_000) {
    // Learning / relearning queue: `due` is Unix epoch seconds.
    dueAt = due * 1000;
  } else if (ivl > 0) {
    dueAt = nowMs + ivl * DAY_MS;
  }

  const phase: SrsScheduleState['phase'] =
    type === 2 ? 'review' : type === 3 ? 'relearning' : 'learning';

  const out: SrsScheduleState = {
    reps: Math.max(0, Math.round(reps)),
    lapses: Math.max(0, Math.round(lapses)),
    intervalDays: ivl > 0 ? Math.round(ivl) : 0,
    dueAt,
    phase,
    ...(modSec > 1_000_000_000 ? { lastReviewedAt: modSec * 1000 } : {}),
    ...(factor >= 1300 ? { ease: Math.max(1.3, factor / 1000) } : {}),
    ...(stability !== undefined ? { stability } : {}),
    ...(difficulty !== undefined ? { difficulty } : {}),
  };
  return out;
}

export function parseAnkiApkgBytes(
  zipBytes: Uint8Array,
  options?: {
    fileName?: string;
    includeProgress?: boolean;
    nowMs?: number;
    resolveImage?: (filename: string, bytes: Uint8Array) => string | null;
  },
): AnkiImportResult {
  const includeProgress = options?.includeProgress !== false;
  const nowMs = options?.nowMs ?? Date.now();
  const fallbackName =
    (options?.fileName ?? 'Anki').replace(/\.apkg$/i, '').trim() || 'Deck Anki';

  let entries = 0;
  let totalSize = 0;
  const unzipped = unzipSync(zipBytes, {
    filter(file) {
      if (file.compression !== 0 && file.compression !== 8) {
        throw new Error('Compressão não suportada no pacote .apkg.');
      }
      if (file.name === '__proto__' || file.name === 'constructor' || file.name === 'prototype') {
        return false;
      }
      entries += 1;
      totalSize += Math.max(file.originalSize ?? 0, file.size ?? 0);
      if (entries > MAX_APKG_ENTRIES || totalSize > MAX_APKG_BYTES) {
        throw new Error('Arquivo .apkg excede os limites seguros de tamanho.');
      }
      return true;
    },
  });

  const dbBytes = unzipped['collection.anki21'] ?? unzipped['collection.anki2'];
  if (!dbBytes) {
    if (unzipped['collection.anki21b']) {
      throw new Error(
        'Este .apkg usa o formato compactado mais recente do Anki (anki21b / zstd). No Anki, exporte novamente marcando "Suportar versões antigas do Anki" ou exporte em formato de texto (.txt/.tsv).',
      );
    }
    throw new Error('Pacote .apkg inválido: banco SQLite da coleção não encontrado.');
  }

  // Parse optional media JSON map (`{ "0": "image.png", ... }`)
  const mediaMap = new Map<string, Uint8Array>();
  if (Object.prototype.hasOwnProperty.call(unzipped, 'media') && unzipped['media'] instanceof Uint8Array) {
    try {
      const mapping = JSON.parse(strFromU8(unzipped['media'])) as Record<string, string>;
      if (mapping && typeof mapping === 'object' && !Array.isArray(mapping)) {
        for (const [key, filename] of Object.entries(mapping)) {
          if (
            typeof filename === 'string' &&
            Object.prototype.hasOwnProperty.call(unzipped, key) &&
            unzipped[key] instanceof Uint8Array
          ) {
            mediaMap.set(filename, unzipped[key]);
          }
        }
      }
    } catch {
      // Ignore malformed/binary media manifest
    }
  }

  const db = openSqliteDatabase(dbBytes);
  const colRows = db.readTable('col');
  let colCrtSec = Math.floor(nowMs / 1000);
  let deckName = fallbackName;
  const deckNames = new Map<string, string>();
  const clozeModels = new Set<string>();

  if (colRows.length > 0) {
    const col = colRows[0].values;
    // col: 0:id, 1:crt, 2:mod, 3:scm, 4:ver, 5:dty, 6:usn, 7:ls, 8:conf, 9:models, 10:decks
    colCrtSec = numVal(col[1], colCrtSec);
    try {
      const decksObj = JSON.parse(strVal(col[10]) || '{}') as Record<string, { name?: string }>;
      for (const [did, d] of Object.entries(decksObj)) {
        if (d?.name) {
          deckNames.set(did, d.name);
          if (d.name !== 'Default' && deckName === fallbackName) {
            deckName = d.name;
          }
        }
      }
    } catch {
      // keep fallback deckName
    }
    try {
      const modelsObj = JSON.parse(strVal(col[9]) || '{}') as Record<string, { type?: number }>;
      for (const [mid, m] of Object.entries(modelsObj)) {
        if (m?.type === 1) clozeModels.add(mid);
      }
    } catch {
      // ignore
    }
  }

  const notesById = new Map<
    string,
    { mid: string; tags: string; fields: string[] }
  >();
  for (const row of db.readTable('notes')) {
    // notes: 0:id, 1:guid, 2:mid, 3:mod, 4:usn, 5:tags, 6:flds
    const nid = String(row.values[0] ?? row.rowid);
    const mid = String(row.values[2] ?? '');
    const tags = strVal(row.values[5]).trim();
    const flds = strVal(row.values[6]).split(FIELD_SEP);
    notesById.set(nid, { mid, tags, fields: flds });
  }

  // Detect the placeholder card Anki 2.1.50+ puts inside `collection.anki2` when real data is in `anki21b`.
  if (
    !unzipped['collection.anki21'] &&
    unzipped['collection.anki21b'] &&
    notesById.size <= 1
  ) {
    const first = [...notesById.values()][0];
    if (first && /update to the latest Anki/i.test(first.fields.join(' '))) {
      throw new Error(
        'Este .apkg foi exportado no formato compacto anki21b (zstd). No Anki, exporte marcando "Suportar versões antigas do Anki" ou exporte como texto (.txt/.tsv).',
      );
    }
  }

  const cardRows = db.readTable('cards');
  const images = new Map<string, Uint8Array>();
  const resolveImage = (filename: string): string | null => {
    const bytes = mediaMap.get(filename);
    if (!bytes) return null;
    images.set(filename, bytes);
    return options?.resolveImage?.(filename, bytes) ?? null;
  };

  const cards: AnkiImportedCard[] = [];
  let skipped = 0;

  if (cardRows.length > 0) {
    for (const row of cardRows) {
      const nid = String(row.values[1] ?? '');
      const did = String(row.values[2] ?? '');
      const ord = numVal(row.values[3], 0);
      const note = notesById.get(nid);
      if (!note) {
        skipped += 1;
        continue;
      }

      const rawFront = ankiHtmlToMarkdown(note.fields[0] ?? '', { resolveImage });
      const rawBack = ankiHtmlToMarkdown(note.fields[1] ?? '', { resolveImage });
      const srs = includeProgress ? mapAnkiCardToSrs(row.values, colCrtSec, nowMs) : undefined;
      const deckTag = deckNames.get(did);
      const firstNoteTag = note.tags ? note.tags.split(/\s+/).filter(Boolean)[0] : undefined;
      const tag = firstNoteTag || (deckTag && deckTag !== 'Default' && deckTag !== deckName ? deckTag : undefined);

      if (clozeModels.has(note.mid) || CLOZE_RE.test(rawFront)) {
        const expanded = expandAnkiCloze(rawFront, rawBack, ord);
        if (expanded.length > 0) {
          cards.push({
            ...expanded[0],
            ...(tag ? { tag } : {}),
            ...(srs ? { srs } : {}),
          });
          continue;
        }
      }

      if (!rawFront && !rawBack) {
        skipped += 1;
        continue;
      }
      cards.push({
        front: rawFront || '—',
        back: rawBack || '—',
        ...(tag ? { tag } : {}),
        ...(srs ? { srs } : {}),
      });
    }
  } else {
    // Fallback if `cards` table is empty: emit directly from `notes`.
    for (const note of notesById.values()) {
      const rawFront = ankiHtmlToMarkdown(note.fields[0] ?? '', { resolveImage });
      const rawBack = ankiHtmlToMarkdown(note.fields[1] ?? '', { resolveImage });
      const tag = note.tags ? note.tags.split(/\s+/).filter(Boolean)[0] : undefined;
      if (!rawFront && !rawBack) {
        skipped += 1;
        continue;
      }
      cards.push({
        front: rawFront || '—',
        back: rawBack || '—',
        ...(tag ? { tag } : {}),
      });
    }
  }

  return {
    format: 'apkg',
    deckName,
    cards,
    images,
    skipped,
  };
}

/** Anki refuses a whole package over one unsafe name, and keeps the pictures of every deck in one folder. */
function ankiImageName(address: string, image: AnkiExportImage): string {
  const words = image.name
    .replace(/\.\w+$/, '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, 40)
    .replace(/^-+|-+$/g, '');
  const id = address.replace(/^media:(?:media_)?/, '');
  const type = /^image\/([a-z0-9]+)/.exec(image.mime)?.[1] ?? 'png';
  return `${words ? `${words}-` : ''}${id}.${type}`;
}

/**
 * Generates a valid Anki 2.0/2.1 `.apkg` archive (`collection.anki2` SQLite3 + `media` JSON)
 * that opens directly in Anki Desktop & AnkiDroid and preserves FSRS/SM-2 scheduling.
 * `images` holds the pictures of the cards by their address in the app, `media:<id>`.
 */
export function buildAnkiApkgBytes(
  deckName: string,
  cards: readonly AnkiExportCard[],
  options?: { nowMs?: number; images?: ReadonlyMap<string, AnkiExportImage> },
): Uint8Array {
  const imageNames = new Map<string, string>();
  const files: Zippable = {};
  for (const [address, image] of options?.images ?? []) {
    files[imageNames.size] = [image.bytes, { level: 0 }];
    imageNames.set(address, ankiImageName(address, image));
  }
  const imageFile = (address: string) => imageNames.get(address);
  const nowMs = options?.nowMs ?? Date.now();
  const nowSec = Math.floor(nowMs / 1000);
  // Start-of-day collection creation epoch so review `due` day offsets are clean positive integers.
  const crtSec = Math.floor(nowSec / 86400) * 86400 - 86400;
  const deckId = 1700000000000 + (Math.abs(hashStr(deckName)) % 900_000);
  const modelId = 1700001000000;
  const cleanDeckName = deckName.trim() || 'Pore Flashcards';

  const modelsJson = JSON.stringify({
    [String(modelId)]: {
      id: modelId,
      name: 'Pore Básico',
      type: 0,
      mod: nowSec,
      usn: -1,
      sortf: 0,
      did: deckId,
      tmpls: [
        {
          name: 'Cartão 1',
          ord: 0,
          qfmt: '{{Front}}',
          afmt: '{{FrontSide}}<hr id=answer>{{Back}}',
          bqfmt: '',
          bafmt: '',
          did: null,
        },
      ],
      flds: [
        { name: 'Front', ord: 0, sticky: false, rtl: false, font: 'Arial', size: 20 },
        { name: 'Back', ord: 1, sticky: false, rtl: false, font: 'Arial', size: 20 },
      ],
      css: '.card { font-family: -apple-system, BlinkMacSystemFont, sans-serif; font-size: 18px; text-align: left; color: #1c1c1e; background: #fff; }',
      latexPre: '',
      latexPost: '',
      req: [[0, 'all', [0]]],
      tags: [],
      vers: [],
    },
  });

  const decksJson = JSON.stringify({
    '1': {
      id: 1,
      mod: nowSec,
      name: 'Default',
      usn: -1,
      lrnToday: [0, 0],
      revToday: [0, 0],
      newToday: [0, 0],
      timeToday: [0, 0],
      collapsed: false,
      desc: '',
      dyn: 0,
      conf: 1,
      extendNew: 10,
      extendRev: 50,
    },
    [String(deckId)]: {
      id: deckId,
      mod: nowSec,
      name: cleanDeckName,
      usn: -1,
      lrnToday: [0, 0],
      revToday: [0, 0],
      newToday: [0, 0],
      timeToday: [0, 0],
      collapsed: false,
      desc: 'Exportado do Pore Notes',
      dyn: 0,
      conf: 1,
      extendNew: 10,
      extendRev: 50,
    },
  });

  const dconfJson = JSON.stringify({
    '1': {
      id: 1,
      mod: nowSec,
      name: 'Default',
      usn: 0,
      maxTaken: 60,
      autoplay: true,
      timer: 0,
      replayq: true,
      new: { bury: false, delays: [1, 10], initialFactor: 2500, ints: [1, 4, 0], order: 1, perDay: 20 },
      rev: { bury: false, ease4: 1.3, ivlFct: 1, maxIvl: 36500, perDay: 200, hardFactor: 1.2 },
      lapse: { delays: [10], leechAction: 1, leechFails: 8, minInt: 1, mult: 0 },
    },
  });

  const confJson = JSON.stringify({
    activeDecks: [deckId],
    curDeck: deckId,
    newSpread: 0,
    collapseTime: 1200,
    timeLim: 0,
    estTimes: true,
    dueCounts: true,
    curModel: String(modelId),
    nextPos: cards.length + 1,
    sortType: 'noteFld',
    sortBackwards: false,
    addToCur: true,
  });

  const baseId = BigInt(nowMs);
  const noteRows: Array<{ rowid: bigint; values: SqliteValue[] }> = [];
  const cardRows: Array<{ rowid: bigint; values: SqliteValue[] }> = [];

  for (let i = 0; i < cards.length; i += 1) {
    const card = cards[i];
    const nid = baseId + BigInt(i * 2 + 1);
    const cid = baseId + BigInt(i * 2 + 2);
    const frontHtml = markdownToAnkiHtml(card.front, imageFile);
    const backHtml = markdownToAnkiHtml(card.back, imageFile);
    const tagStr = card.tag?.trim() ? ` ${card.tag.trim().replace(/\s+/g, '_')} ` : '';
    const guid = `pore${(hashStr(`${frontHtml}|${backHtml}|${i}`) >>> 0).toString(36)}${i.toString(36)}`;
    const csum = hashStr(frontHtml) >>> 0;

    noteRows.push({
      rowid: nid,
      values: [
        nid,
        guid,
        modelId,
        nowSec,
        -1,
        tagStr,
        `${frontHtml}${FIELD_SEP}${backHtml}`,
        replaceImages(card.front, ({ alt }) => alt).slice(0, 120),
        csum,
        0,
        '',
      ],
    });

    const srs = card.srs;
    let type = 0;
    let queue = 0;
    let due = i + 1;
    let ivl = 0;
    let factor = 2500;
    let reps = 0;
    let lapses = 0;
    let data = '';

    if (srs && srs.reps > 0) {
      reps = srs.reps;
      lapses = srs.lapses;
      ivl = Math.max(0, Math.round(srs.intervalDays));
      factor = Math.round(Math.max(1.3, srs.ease ?? 2.5) * 1000);
      if (srs.phase === 'learning' || srs.phase === 'relearning' || ivl <= 0) {
        type = srs.phase === 'relearning' ? 3 : 1;
        queue = 1;
        due = Math.floor(srs.dueAt / 1000);
      } else {
        type = 2;
        queue = 2;
        due = Math.max(0, Math.round((srs.dueAt / 1000 - crtSec) / 86400));
      }
      if (srs.stability !== undefined && srs.difficulty !== undefined) {
        data = JSON.stringify({
          s: Number(srs.stability.toFixed(4)),
          d: Number(srs.difficulty.toFixed(4)),
        });
      }
    }

    cardRows.push({
      rowid: cid,
      values: [
        cid,
        nid,
        deckId,
        0,
        srs?.lastReviewedAt ? Math.floor(srs.lastReviewedAt / 1000) : nowSec,
        -1,
        type,
        queue,
        due,
        ivl,
        factor,
        reps,
        lapses,
        0,
        0,
        0,
        0,
        data,
      ],
    });
  }

  const sqliteBytes = buildSqliteDatabase([
    {
      name: 'col',
      sql: 'CREATE TABLE col (id integer primary key, crt integer not null, mod integer not null, scm integer not null, ver integer not null, dty integer not null, usn integer not null, ls integer not null, conf text not null, models text not null, decks text not null, dconf text not null, tags text not null)',
      rows: [
        {
          rowid: 1,
          values: [
            1,
            crtSec,
            nowMs,
            nowMs,
            11,
            0,
            0,
            0,
            confJson,
            modelsJson,
            decksJson,
            dconfJson,
            '{}',
          ],
        },
      ],
    },
    {
      name: 'notes',
      sql: 'CREATE TABLE notes (id integer primary key, guid text not null, mid integer not null, mod integer not null, usn integer not null, tags text not null, flds text not null, sfld text not null, csum integer not null, flags integer not null, data text not null)',
      rows: noteRows,
    },
    {
      name: 'cards',
      sql: 'CREATE TABLE cards (id integer primary key, nid integer not null, did integer not null, ord integer not null, mod integer not null, usn integer not null, type integer not null, queue integer not null, due integer not null, ivl integer not null, factor integer not null, reps integer not null, lapses integer not null, left integer not null, odue integer not null, odid integer not null, flags integer not null, data text not null)',
      rows: cardRows,
    },
    {
      name: 'revlog',
      sql: 'CREATE TABLE revlog (id integer primary key, cid integer not null, usn integer not null, ease integer not null, ivl integer not null, lastIvl integer not null, factor integer not null, time integer not null, type integer not null)',
      rows: [],
    },
    {
      name: 'graves',
      sql: 'CREATE TABLE graves (usn integer not null, oid integer not null, type integer not null)',
      rows: [],
    },
  ]);

  return zipSync(
    {
      'collection.anki2': sqliteBytes,
      media: strToU8(JSON.stringify(Object.fromEntries([...imageNames.values()].entries()))),
      ...files,
    },
    { level: 6 },
  );
}

function hashStr(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h;
}

/**
 * Converts imported Anki cards into Pore `ManualFlashcard[]`, optionally deduplicating against existing cards.
 */
export function materializeImportedAnkiCards(
  imported: readonly AnkiImportedCard[],
  existingCards: readonly ManualFlashcard[],
  options?: { deduplicate?: boolean; nowMs?: number },
): { added: ManualFlashcard[]; duplicates: number } {
  const dedup = options?.deduplicate !== false;
  const nowMs = options?.nowMs ?? Date.now();
  const seen = new Set<string>();
  const keyOf = (f: string, b: string) =>
    `${f.trim().toLowerCase().replace(/\s+/g, ' ')}:::${b.trim().toLowerCase().replace(/\s+/g, ' ')}`;

  if (dedup) {
    for (const c of existingCards) seen.add(keyOf(c.front, c.back));
  }

  const added: ManualFlashcard[] = [];
  let duplicates = 0;

  for (let i = 0; i < imported.length; i += 1) {
    const item = imported[i];
    const k = keyOf(item.front, item.back);
    if (dedup && seen.has(k)) {
      duplicates += 1;
      continue;
    }
    seen.add(k);
    added.push({
      id: `fc_${nowMs}_${i}_${randomToken(4)}`,
      front: item.front,
      back: item.back,
      ...(item.tag ? { tag: item.tag } : {}),
      createdAt: nowMs + i,
      ...(item.srs ? { srs: item.srs } : {}),
    });
  }

  return { added, duplicates };
}
