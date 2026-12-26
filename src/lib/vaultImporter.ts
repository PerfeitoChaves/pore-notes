import { unzipSync } from 'fflate';
import { saveMediaFile } from './mediaStore';
import { importCsvIntoDatabase } from './pageTypes';
import type { PageType } from '../types/note';

export interface ImportedVaultFolderSpec {
  tempKey: string;
  name: string;
  parentTempKey: string | null;
}

export interface ImportedVaultNoteSpec {
  title: string;
  content: string;
  pageType: PageType;
  folderTempKey: string | null;
  icon?: string;
}

export interface ImportedVaultResult {
  folders: ImportedVaultFolderSpec[];
  notes: ImportedVaultNoteSpec[];
  mediaCount: number;
}

const NOTION_HEX_SUFFIX_RE = /\s+[0-9a-f]{32}$/i;
const IMAGE_EXT_RE = /\.(png|jpe?g|gif|webp|svg|bmp|avif)$/i;
const AUDIO_EXT_RE = /\.(mp3|wav|ogg|m4a|webm|flac)$/i;

function guessMimeType(filename: string): string {
  const lower = filename.toLowerCase();
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.gif')) return 'image/gif';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.svg')) return 'image/svg+xml';
  if (lower.endsWith('.mp3')) return 'audio/mpeg';
  if (lower.endsWith('.wav')) return 'audio/wav';
  if (lower.endsWith('.ogg')) return 'audio/ogg';
  if (lower.endsWith('.m4a')) return 'audio/mp4';
  if (lower.endsWith('.pdf')) return 'application/pdf';
  return 'application/octet-stream';
}

function cleanEntryName(rawSegment: string): string {
  return rawSegment
    .replace(/\.[^.]+$/, '')
    .replace(NOTION_HEX_SUFFIX_RE, '')
    .trim();
}

function cleanFolderName(rawSegment: string): string {
  return rawSegment.replace(NOTION_HEX_SUFFIX_RE, '').trim();
}

/** decodeURIComponent that keeps the raw text when it holds a stray `%` (e.g. `100%.png`). */
function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

const YAML_LINE_RE = /^(?:\s*$|\s*#|[\p{L}\p{N}_"'][\p{L}\p{N}_\s"'.-]*:(?:\s|$)|\s+\S|-\s|-$)/u;

/** A leading `---` block counts as frontmatter only when every line looks like YAML. */
function looksLikeYaml(block: string): boolean {
  const lines = block.split('\n');
  return lines.some((l) => l.trim() !== '') && lines.every((l) => YAML_LINE_RE.test(l));
}

function parseObsidianOrNotionMarkdown(
  rawFilename: string,
  rawText: string,
  mediaMap: Map<string, { mediaId: string; kind: 'image' | 'audio' | 'pdf'; name: string }>,
  currentDir: string,
): { title: string; content: string } {
  let text = rawText.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
  let fmTitle = '';
  const fmTags: string[] = [];

  // Strip YAML frontmatter (Obsidian / Notion) while extracting title & tags
  // (a leading `---` horizontal rule followed by prose is kept as content)
  const fm = text.match(/^---\n([\s\S]*?)\n---[ \t]*(?:\n|$)/);
  if (fm && looksLikeYaml(fm[1])) {
    const yaml = fm[1];
    text = text.slice(fm[0].length);
    const titleMatch = yaml.match(/^title:\s*["']?(.+?)["']?\s*$/m);
    if (titleMatch) fmTitle = titleMatch[1].trim();
    const pushTag = (raw: string) => {
      const clean = raw.replace(/["'#\s]/g, '').trim();
      if (clean) fmTags.push(`#${clean}`);
    };
    const inlineTags = yaml.match(/^tags:\s*\[([^\]]+)\]/m);
    const listTags = yaml.match(/^tags:\s*\n((?:\s*-\s*.+\n?)+)/m);
    const plainTags = yaml.match(/^tags:\s*([^\s[].*)$/m);
    if (inlineTags) inlineTags[1].split(',').forEach(pushTag);
    else if (listTags) listTags[1].split('\n').forEach((l) => pushTag(l.replace(/^\s*-\s*/, '')));
    else if (plainTags) plainTags[1].split(/[,\s]+/).forEach(pushTag);
  }

  let derivedTitle = fmTitle || cleanEntryName(rawFilename) || 'Nota importada';
  const lines = text.split('\n');
  const firstNonEmpty = lines.findIndex((l) => l.trim() !== '');
  if (firstNonEmpty !== -1) {
    const h1 = lines[firstNonEmpty].match(/^#\s+(.+)$/);
    // The first H1 becomes the title; drop it only when it is (or repeats) the title.
    if (h1 && (!fmTitle || h1[1].trim() === fmTitle)) {
      derivedTitle = h1[1].trim();
      lines.splice(firstNonEmpty, 1);
      text = lines.join('\n').replace(/^\n+/, '');
    }
  }

  const resolveMedia = (rawRef: string) => {
    const decoded = safeDecode(rawRef.split('#')[0].split('?')[0]).replace(/^\.\//, '');
    const direct = currentDir ? `${currentDir}/${decoded}`.replace(/\/+/g, '/') : decoded;
    if (mediaMap.has(direct)) return mediaMap.get(direct)!;
    if (mediaMap.has(decoded)) return mediaMap.get(decoded)!;
    const base = decoded.split('/').pop()?.toLowerCase() ?? '';
    for (const [k, val] of mediaMap.entries()) {
      if (k.split('/').pop()?.toLowerCase() === base) return val;
    }
    return null;
  };

  // Obsidian ![[arquivo.png]] embeds & ![[Nota]] embeds
  text = text.replace(/!\[\[([^\]|\n]+)(?:\|[^\]]+)?\]\]/g, (_full, target: string) => {
    const hit = resolveMedia(target.trim());
    if (hit) {
      if (hit.kind === 'image') return `![${hit.name}](media:${hit.mediaId})`;
      if (hit.kind === 'audio') return `![audio:${hit.name}](media:${hit.mediaId})`;
      return `![pdf:${hit.name}](media:${hit.mediaId})`;
    }
    return `[[${cleanEntryName(target.trim())}]]`;
  });

  // Obsidian [[Nota|Alias]] -> [[Nota]]
  text = text.replace(/\[\[([^\]|\n]+)\|([^\]]+)\]\]/g, (_full, target: string) => {
    return `[[${cleanEntryName(target.trim())}]]`;
  });

  // Standard Markdown images ![alt](relative/path.png) -> media:id
  text = text.replace(/!\[([^\]]*)\]\(([^)\n]+)\)/g, (full, alt: string, href: string) => {
    if (/^(https?:|data:|media:)/i.test(href.trim())) return full;
    const hit = resolveMedia(href.trim());
    if (!hit) return full;
    return `![${alt || hit.name}](media:${hit.mediaId})`;
  });

  // Relative Markdown links to .md files (Notion exports) -> [[Clean Title]]
  text = text.replace(/\[([^\]]+)\]\(([^)\n]+\.md)\)/gi, (full, label: string, href: string) => {
    if (/^https?:/i.test(href.trim())) return full;
    const decoded = safeDecode(href.trim()).split('/').pop() ?? label;
    const targetTitle = cleanEntryName(decoded) || label.trim();
    return `[[${targetTitle}]]`;
  });

  if (fmTags.length > 0) {
    text = `${fmTags.join(' ')}\n\n${text.trimStart()}`;
  }

  return { title: derivedTitle, content: text.trim() };
}

/**
 * Imports `.md`, `.txt`, `.csv`, or an entire `.zip` vault export from Obsidian or Notion.
 */
export async function parseVaultImportFiles(files: File[]): Promise<ImportedVaultResult> {
  const folderSpecs = new Map<string, ImportedVaultFolderSpec>();
  const notes: ImportedVaultNoteSpec[] = [];
  let mediaCount = 0;

  const ensureFolderChain = (segments: string[]): string | null => {
    let parentKey: string | null = null;
    for (const rawSeg of segments) {
      const name = cleanFolderName(rawSeg);
      if (!name || name === '.' || name.startsWith('__MACOSX')) continue;
      const curKey: string = parentKey ? `${parentKey}/${name}` : name;
      if (!folderSpecs.has(curKey)) {
        folderSpecs.set(curKey, {
          tempKey: curKey,
          name,
          parentTempKey: parentKey,
        });
      }
      parentKey = curKey;
    }
    return parentKey;
  };

  for (const file of files) {
    const lowerName = file.name.toLowerCase();

    if (lowerName.endsWith('.zip')) {
      const MAX_VAULT_ZIP_BYTES = 200 * 1024 * 1024;
      const MAX_VAULT_ZIP_ENTRIES = 5_000;
      const MAX_VAULT_UNCOMPRESSED_BYTES = 300 * 1024 * 1024;
      if (file.size > MAX_VAULT_ZIP_BYTES) {
        throw new Error('Arquivo ZIP acima do limite seguro de importação (200 MB).');
      }
      const buf = new Uint8Array(await file.arrayBuffer());
      let entryCount = 0;
      let totalEstimated = 0;
      const seenNames = new Set<string>();
      const entries = unzipSync(buf, {
        filter(entry) {
          if (entry.compression !== 0 && entry.compression !== 8) {
            throw new Error('Método de compressão ZIP não suportado.');
          }
          if (
            entry.name === '__proto__' ||
            entry.name === 'constructor' ||
            entry.name === 'prototype'
          ) {
            return false;
          }
          totalEstimated += Math.max(entry.originalSize ?? 0, entry.size ?? 0);
          if (
            ++entryCount > MAX_VAULT_ZIP_ENTRIES ||
            totalEstimated > MAX_VAULT_UNCOMPRESSED_BYTES ||
            seenNames.has(entry.name)
          ) {
            throw new Error('Arquivo ZIP excede os limites seguros de importação.');
          }
          seenNames.add(entry.name);
          return true;
        },
      });
      let actualTotal = 0;
      for (const bytes of Object.values(entries)) {
        actualTotal += bytes.byteLength;
        if (actualTotal > MAX_VAULT_UNCOMPRESSED_BYTES) {
          throw new Error('Arquivo ZIP excede o limite seguro após descompactação.');
        }
      }
      const rawPaths = Object.keys(entries).filter(
        (p) =>
          !p.endsWith('/') &&
          !p.startsWith('__MACOSX/') &&
          !p.split('/').some((seg) => seg.startsWith('.') || seg === '..'),
      );

      // Avoid writing orphan media into IndexedDB if the ZIP carries no importable notes/CSVs.
      const hasImportableNotes = rawPaths.some((p) => {
        const fname = p.split('/').pop() ?? p;
        return /\.(md|markdown|txt|csv)$/i.test(fname);
      });
      if (!hasImportableNotes) continue;

      // Strip redundant single top-level wrapper directory if every file shares it
      const firstSegs = new Set(rawPaths.map((p) => p.split('/')[0]).filter(Boolean));
      const stripRootPrefix =
        firstSegs.size === 1 && rawPaths.every((p) => p.includes('/'))
          ? `${Array.from(firstSegs)[0]}/`
          : '';

      const mediaMap = new Map<
        string,
        { mediaId: string; kind: 'image' | 'audio' | 'pdf'; name: string }
      >();

      // Pass 1: import embedded media assets into mediaStore
      for (const fullPath of rawPaths) {
        const relPath = stripRootPrefix && fullPath.startsWith(stripRootPrefix)
          ? fullPath.slice(stripRootPrefix.length)
          : fullPath;
        const baseName = relPath.split('/').pop() ?? relPath;
        const isImg = IMAGE_EXT_RE.test(baseName);
        const isAud = AUDIO_EXT_RE.test(baseName);
        const isPdf = /\.pdf$/i.test(baseName);
        if (!isImg && !isAud && !isPdf) continue;

        const bytes = entries[fullPath];
        if (!bytes || bytes.byteLength === 0 || bytes.byteLength > 20 * 1024 * 1024) continue;
        try {
          const blob = new Blob([bytes as unknown as BlobPart], { type: guessMimeType(baseName) });
          const meta = await saveMediaFile(blob, baseName);
          mediaMap.set(relPath, {
            mediaId: meta.id,
            kind: isImg ? 'image' : isAud ? 'audio' : 'pdf',
            name: baseName,
          });
          mediaCount += 1;
        } catch {
          // Ignore individual media error
        }
      }

      // Pass 2: import Markdown notes & CSV databases preserving folder structure
      const decoder = new TextDecoder('utf-8');
      for (const fullPath of rawPaths) {
        const relPath = stripRootPrefix && fullPath.startsWith(stripRootPrefix)
          ? fullPath.slice(stripRootPrefix.length)
          : fullPath;
        const parts = relPath.split('/');
        const filename = parts.pop() ?? relPath;
        const currentDir = parts.join('/');

        if (/\.(md|markdown|txt)$/i.test(filename)) {
          const rawText = decoder.decode(entries[fullPath]);
          const folderTempKey = ensureFolderChain(parts);
          const parsed = parseObsidianOrNotionMarkdown(filename, rawText, mediaMap, currentDir);
          notes.push({
            title: parsed.title,
            content: parsed.content,
            pageType: 'note',
            folderTempKey,
          });
        } else if (/\.csv$/i.test(filename)) {
          const rawCsv = decoder.decode(entries[fullPath]);
          const folderTempKey = ensureFolderChain(parts);
          const dbData = importCsvIntoDatabase(rawCsv);
          notes.push({
            title: cleanEntryName(filename) || 'Base Importada',
            content: JSON.stringify(dbData),
            pageType: 'database',
            folderTempKey,
          });
        }
      }
      continue;
    }

    if (lowerName.endsWith('.csv')) {
      const rawCsv = await file.text();
      const dbData = importCsvIntoDatabase(rawCsv);
      notes.push({
        title: cleanEntryName(file.name) || 'Base Importada',
        content: JSON.stringify(dbData),
        pageType: 'database',
        folderTempKey: null,
      });
      continue;
    }

    const rawText = await file.text();
    const parsed = parseObsidianOrNotionMarkdown(file.name, rawText, new Map(), '');
    notes.push({
      title: parsed.title,
      content: parsed.content,
      pageType: 'note',
      folderTempKey: null,
    });
  }

  return {
    folders: Array.from(folderSpecs.values()),
    notes,
    mediaCount,
  };
}
