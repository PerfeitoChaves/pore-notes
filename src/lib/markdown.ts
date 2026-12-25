import { VALID_CALLOUT_KINDS } from '../data/appearanceCatalog.ts';
import { parsePoreIconToken } from '../data/poreIconCatalog.ts';
import { readerOf } from './fileKinds.ts';
import type {
  AttachmentKind,
  CalloutKind,
  GifSize,
  HighlightColor,
  IconAccent,
  InlineDecoration,
  InlineFont,
  InlineSize,
  MediaAlignment,
  PostitColor,
  TableAlignment,
  TextColor,
  UnderlineStyle,
} from '../types/note';

export type InlineNode =
  | { type: 'text'; text: string }
  | { type: 'bold'; children: InlineNode[] }
  | { type: 'italic'; children: InlineNode[] }
  | { type: 'strike'; children: InlineNode[] }
  | { type: 'underline'; style: UnderlineStyle; children: InlineNode[] }
  | { type: 'highlight'; color: HighlightColor; children: InlineNode[] }
  | { type: 'textColor'; color: TextColor; children: InlineNode[] }
  | { type: 'mark'; children: InlineNode[] }
  | { type: 'emphasize'; children: InlineNode[] }
  | { type: 'spoiler'; children: InlineNode[] }
  | { type: 'decoration'; kind: InlineDecoration; children: InlineNode[] }
  | { type: 'fontSize'; size: InlineSize; children: InlineNode[] }
  | { type: 'fontFamily'; font: InlineFont; children: InlineNode[] }
  | { type: 'animatedEmoji'; code: string; fallback: string }
  | { type: 'poreIcon'; iconId: string; tint?: IconAccent }
  | { type: 'math'; tex: string }
  | { type: 'code'; code: string }
  | { type: 'wikiLink'; target: string }
  | { type: 'link'; label: string; url: string }
  | { type: 'tag'; tag: string };

export interface TaskListItem {
  lineIndex: number;
  checked: boolean;
  inlines: InlineNode[];
}

export type MarkdownBlock =
  | { type: 'heading'; level: 1 | 2 | 3 | 4; inlines: InlineNode[] }
  | { type: 'paragraph'; inlines: InlineNode[] }
  | { type: 'codeBlock'; language: string; code: string }
  | { type: 'blockquote'; lines: InlineNode[][] }
  | { type: 'hr' }
  | { type: 'ul'; items: InlineNode[][] }
  | { type: 'ol'; start: number; items: InlineNode[][] }
  | { type: 'taskList'; items: TaskListItem[] }
  | {
      type: 'table';
      headers: InlineNode[][];
      alignments: TableAlignment[];
      rows: InlineNode[][][];
    }
  | { type: 'postit'; color: PostitColor; title: string; body: string }
  | {
      type: 'prompt';
      title: string;
      body: string;
      collapsed: boolean;
      model?: string;
      tags?: string[];
    }
  | { type: 'callout'; kind: CalloutKind; title: string; lines: InlineNode[][] }
  | { type: 'toggle'; open: boolean; rawTitle: string; title: InlineNode[]; lines: InlineNode[][] }
  | { type: 'columns'; columns: string[] }
  | { type: 'gif'; url: string; alt: string; size: GifSize; align: MediaAlignment; width?: number }
  | { type: 'audio'; src: string; title: string; sizeLabel: string }
  | { type: 'video'; src: string; title: string; size: GifSize }
  | { type: 'attachment'; kind: AttachmentKind; src: string; name: string; sizeLabel: string }
  | { type: 'linkCard'; url: string; title: string; description: string }
  | { type: 'subpage'; noteId: string };

const SAFE_URL_REGEX = /^(https?:\/\/|mailto:)/i;
const SAFE_MEDIA_URL_REGEX =
  /^(https?:\/\/|data:(image\/(gif|webp|png|jpeg)|audio\/[a-z0-9.+-]+|video\/[a-z0-9.+-]+|application\/pdf);base64,|media:[a-zA-Z0-9_-]+$)/i;
const VALID_HIGHLIGHT_COLORS = new Set<HighlightColor>([
  'amarelo',
  'laranja',
  'vermelho',
  'rosa',
  'roxo',
  'azul',
  'verde',
  'marrom',
  'cinza',
]);
const VALID_TEXT_COLORS = new Set<TextColor>([
  'cinza',
  'marrom',
  'vermelho',
  'laranja',
  'amarelo',
  'verde',
  'azul',
  'roxo',
  'rosa',
]);
const VALID_UNDERLINE_STYLES = new Set<UnderlineStyle>([
  'solido',
  'ondulado',
  'duplo',
  'tracejado',
  'grifo',
]);
const VALID_INLINE_DECORATIONS = new Set<InlineDecoration>(['sup', 'sub', 'kbd', 'caps']);
const VALID_POSTIT_COLORS = new Set<PostitColor>([
  'amarelo',
  'cinza',
  'preto',
  'verde',
  'rosa',
  'azul',
]);
const VALID_INLINE_SIZES = new Set<InlineSize>(['sm', 'md', 'lg', 'xl', '2xl']);
const VALID_INLINE_FONTS = new Set<InlineFont>(['sans', 'mono', 'serif', 'hand']);
const VALID_ATTACHMENT_KINDS = new Set<AttachmentKind>(['pdf', 'docx', 'excel', 'md', 'file']);

const HEADING_REGEX = /^(#{1,4})\s+(.*)$/;
const HR_REGEX = /^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/;
const TASK_REGEX = /^\s*[-*]\s+\[([ xX])\]\s*(.*)$/;
const UL_REGEX = /^\s*[-*+]\s+(.*)$/;
const OL_REGEX = /^\s*(\d+)\.\s+(.*)$/;
const BLOCKQUOTE_REGEX = /^\s*>\s?(.*)$/;
const FENCE_REGEX = /^\s*```([a-zA-Z0-9_-]*)\s*$/;
const DISPLAY_MATH_FENCE = /^\s*\$\$\s*$/;
const POSTIT_OPEN_REGEX = /^\s*:::postit(?:\[([a-z]+)\])?(?:\s+(.*))?$/i;
const PROMPT_OPEN_REGEX = /^\s*:::prompt(?:\[([^\]]*)\])?(?:\s+(.*))?$/i;
const CALLOUT_OPEN_REGEX = /^\s*:::(?:destaque|callout(?:\[[a-z]+\])?)(?:\s+.*)?$/i;
const TOGGLE_OPEN_REGEX = /^\s*:::toggle(?:\[open=(?:true|false)\])?(?:\s+.*)?$/i;
const FENCE_CLOSE_COLON_REGEX = /^\s*:::\s*$/;
const GIF_LINE_REGEX = /^\s*!\[([^\]]*)\]\(([^)]+)\)\s*$/;
const AUDIO_LINE_REGEX = /^\s*:::audio\[([^\]]*)\]\(([^)]+)\)\s*$/i;
const VIDEO_LINE_REGEX = /^\s*:::video\[([^\]]*)\]\(([^)]+)\)\s*$/i;
const FILE_LINE_REGEX = /^\s*:::file\[([^\]]*)\]\(([^)]+)\)\s*$/i;
const LINK_CARD_LINE_REGEX = /^\s*:::link\[([^\]]*)\]\(([^)]+)\)\s*$/i;
const SUBPAGE_LINE_REGEX = /^\s*\[\[subpage:([a-zA-Z0-9_-]+)\]\]\s*$/;
const TABLE_SEP_REGEX = /^\s*\|?\s*:?-{3,}:?\s*(?:\|\s*:?-{3,}:?\s*)*\|?\s*$/;

export function isSafeLinkUrl(url: string): boolean {
  return SAFE_URL_REGEX.test(url.trim());
}

export function isSafeMediaUrl(url: string): boolean {
  return SAFE_MEDIA_URL_REGEX.test(url.trim());
}

export function extractYouTubeId(url: string): string | null {
  try {
    const parsed = new URL(url.trim());
    const host = parsed.hostname.replace(/^www\./, '').toLowerCase();
    if (host === 'youtu.be') {
      const id = parsed.pathname.slice(1).split('/')[0];
      return /^[a-zA-Z0-9_-]{6,16}$/.test(id) ? id : null;
    }
    if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'youtube-nocookie.com') {
      if (parsed.pathname.startsWith('/embed/') || parsed.pathname.startsWith('/shorts/')) {
        const id = parsed.pathname.split('/')[2] ?? '';
        return /^[a-zA-Z0-9_-]{6,16}$/.test(id) ? id : null;
      }
      const v = parsed.searchParams.get('v') ?? '';
      return /^[a-zA-Z0-9_-]{6,16}$/.test(v) ? v : null;
    }
  } catch {
    return null;
  }
  return null;
}

export function extractVimeoId(url: string): string | null {
  try {
    const parsed = new URL(url.trim());
    const host = parsed.hostname.replace(/^www\./, '').toLowerCase();
    if (host === 'vimeo.com' || host === 'player.vimeo.com') {
      const match = parsed.pathname.match(/\/(?:video\/)?(\d{5,15})/);
      return match ? match[1] : null;
    }
  } catch {
    return null;
  }
  return null;
}

export function normalizeHighlightColor(raw?: string): HighlightColor {
  const lower = raw?.trim().toLowerCase() as HighlightColor;
  return VALID_HIGHLIGHT_COLORS.has(lower) ? lower : 'amarelo';
}

export function normalizePostitColor(raw?: string): PostitColor {
  const lower = raw?.trim().toLowerCase() as PostitColor;
  return VALID_POSTIT_COLORS.has(lower) ? lower : 'amarelo';
}

export function normalizeCalloutKind(raw?: string): CalloutKind {
  const lower = raw?.trim().toLowerCase() as CalloutKind;
  return VALID_CALLOUT_KINDS.has(lower) ? lower : 'destaque';
}

export function parseCalloutHeader(line: string): { kind: CalloutKind; title: string } | null {
  const destaque = line.match(/^\s*:::destaque(?:\s+(.*))?$/i);
  if (destaque) {
    return { kind: 'destaque', title: (destaque[1] ?? '').trim() };
  }
  const typed = line.match(/^\s*:::callout(?:\[([a-z]+)\])?(?:\s+(.*))?$/i);
  if (typed) {
    return { kind: normalizeCalloutKind(typed[1]), title: (typed[2] ?? '').trim() };
  }
  return null;
}

export function parseToggleHeader(line: string): { open: boolean; title: string } | null {
  const m = line.match(/^\s*:::toggle(?:\[open=(true|false)\])?(?:\s+(.*))?$/i);
  if (!m) return null;
  return {
    open: m[1]?.toLowerCase() === 'true',
    title: (m[2] ?? '').trim(),
  };
}

export function parseColumnsHeader(line: string): { count: 2 | 3 } | null {
  const m = line.match(/^\s*:::colunas(?:\[(2|3)\])?\s*$/i);
  if (!m) return null;
  return { count: m[1] === '3' ? 3 : 2 };
}

export function parsePromptHeader(line: string): {
  collapsed: boolean;
  model: string;
  tags: string[];
  title: string;
} | null {
  const match = line.match(PROMPT_OPEN_REGEX);
  if (!match) return null;

  let collapsed = false;
  let model = '';
  const tags: string[] = [];
  const metaRaw = match[1] ?? '';

  if (metaRaw) {
    for (const seg of metaRaw.split('|')) {
      const trimmed = seg.trim();
      if (/^collapsed=(true|false)$/i.test(trimmed)) {
        collapsed = trimmed.slice('collapsed='.length).toLowerCase() === 'true';
      } else if (/^model=/i.test(trimmed)) {
        model = trimmed.slice('model='.length).trim();
      } else if (/^tags=/i.test(trimmed)) {
        const rawTags = trimmed.slice('tags='.length);
        for (const t of rawTags.split(',')) {
          const clean = t.trim().toLowerCase();
          if (clean && !tags.includes(clean)) {
            tags.push(clean);
          }
        }
      }
    }
  }

  return {
    collapsed,
    model,
    tags,
    title: (match[2] ?? '').trim(),
  };
}

export function parseGifSyntax(altRaw: string, urlRaw: string): {
  url: string;
  alt: string;
  size: GifSize;
  align: MediaAlignment;
  width?: number;
} | null {
  const url = urlRaw.trim();
  if (!isSafeMediaUrl(url)) return null;

  let alt = altRaw.trim();
  let size: GifSize = 'md';
  let align: MediaAlignment = 'left';
  let width: number | undefined;

  if (alt.startsWith('gif:')) {
    alt = alt.slice(4);
  } else if (alt.startsWith('img:')) {
    alt = alt.slice(4);
  }

  const segments = alt.split('|');
  const labelParts: string[] = [];

  for (const seg of segments) {
    const trimmed = seg.trim();
    const sizeMatch = trimmed.match(/^size=(sm|md|lg)$/i);
    if (sizeMatch) {
      size = sizeMatch[1].toLowerCase() as GifSize;
      continue;
    }
    const alignMatch = trimmed.match(/^align=(left|center|right)$/i);
    if (alignMatch) {
      align = alignMatch[1].toLowerCase() as MediaAlignment;
      continue;
    }
    const widthMatch = trimmed.match(/^w=(\d{2,4})$/i);
    if (widthMatch) {
      const parsedW = Number.parseInt(widthMatch[1], 10);
      if (Number.isFinite(parsedW)) {
        width = Math.max(140, Math.min(680, parsedW));
      }
      continue;
    }
    labelParts.push(seg);
  }

  return { url, alt: labelParts.join('|').trim(), size, align, width };
}

/** Puts something else where each picture of a text is, in a line of its own or among the words. */
export function replaceImages(
  text: string,
  put: (image: NonNullable<ReturnType<typeof parseGifSyntax>>) => string,
): string {
  return text.replace(/!\[([^\]]*)\]\(([^)]+)\)/g, (code: string, alt: string, url: string) => {
    const image = parseGifSyntax(alt, url);
    return image ? put(image) : code;
  });
}

export function parseAudioLine(line: string): {
  src: string;
  title: string;
  sizeLabel: string;
} | null {
  const m = line.match(AUDIO_LINE_REGEX);
  if (!m) return null;
  const src = m[2].trim();
  if (!isSafeMediaUrl(src)) return null;
  const parts = m[1].split('|');
  const titleParts: string[] = [];
  let sizeLabel = '';
  for (const p of parts) {
    const sm = p.trim().match(/^size=(.+)$/i);
    if (sm) sizeLabel = sm[1].trim();
    else titleParts.push(p);
  }
  return { src, title: titleParts.join('|').trim() || 'Áudio', sizeLabel };
}

export function parseVideoLine(line: string): {
  src: string;
  title: string;
  size: GifSize;
} | null {
  const m = line.match(VIDEO_LINE_REGEX);
  if (!m) return null;
  const src = m[2].trim();
  if (!isSafeMediaUrl(src)) return null;
  const parts = m[1].split('|');
  const titleParts: string[] = [];
  let size: GifSize = 'md';
  for (const p of parts) {
    const sm = p.trim().match(/^size=(sm|md|lg)$/i);
    if (sm) size = sm[1].toLowerCase() as GifSize;
    else titleParts.push(p);
  }
  return { src, title: titleParts.join('|').trim(), size };
}

export function parseAttachmentLine(line: string): {
  kind: AttachmentKind;
  src: string;
  name: string;
  sizeLabel: string;
} | null {
  const m = line.match(FILE_LINE_REGEX);
  if (!m) return null;
  const src = m[2].trim();
  if (!isSafeMediaUrl(src)) return null;
  let kind: AttachmentKind = 'pdf';
  let name = 'documento';
  let sizeLabel = '';
  for (const seg of m[1].split('|')) {
    const trimmed = seg.trim();
    if (trimmed.toLowerCase().startsWith('kind=')) {
      const k = trimmed.slice(5).toLowerCase() as AttachmentKind;
      if (VALID_ATTACHMENT_KINDS.has(k)) kind = k;
    } else if (trimmed.toLowerCase().startsWith('name=')) {
      name = trimmed.slice(5).trim() || name;
    } else if (trimmed.toLowerCase().startsWith('size=')) {
      sizeLabel = trimmed.slice(5).trim();
    }
  }
  // Versions before `file` existed write it back as a PDF when they save the page.
  if (kind === 'pdf') {
    const reader = readerOf({ name, mime: '' });
    if (reader && reader !== 'pdf') kind = 'file';
  }
  return { kind, src, name, sizeLabel };
}

export function parseLinkCardLine(line: string): {
  url: string;
  title: string;
  description: string;
} | null {
  const m = line.match(LINK_CARD_LINE_REGEX);
  if (!m) return null;
  const url = m[2].trim();
  if (!isSafeLinkUrl(url)) return null;
  const parts = m[1].split('|');
  const title = (parts[0] ?? '').trim() || url;
  const description = parts.slice(1).join('|').trim();
  return { url, title, description };
}

export function splitTableRow(line: string): string[] {
  let trimmed = line.trim();
  if (trimmed.startsWith('|')) trimmed = trimmed.slice(1);
  if (trimmed.endsWith('|')) trimmed = trimmed.slice(0, -1);

  const cells: string[] = [];
  let current = '';
  for (let i = 0; i < trimmed.length; i += 1) {
    if (trimmed[i] === '\\' && trimmed[i + 1] === '|') {
      current += '|';
      i += 1;
    } else if (trimmed[i] === '|') {
      cells.push(current.trim());
      current = '';
    } else {
      current += trimmed[i];
    }
  }
  cells.push(current.trim());
  return cells;
}

export function parseTableAlignments(line: string, count: number): TableAlignment[] {
  const raw = splitTableRow(line);
  const alignments: TableAlignment[] = [];
  for (let idx = 0; idx < count; idx += 1) {
    const cell = (raw[idx] ?? '---').trim();
    const startsColon = cell.startsWith(':');
    const endsColon = cell.endsWith(':');
    if (startsColon && endsColon) alignments.push('center');
    else if (endsColon) alignments.push('right');
    else alignments.push('left');
  }
  return alignments;
}

/**
 * Parses inline Markdown and rich pore. formatting into a safe AST.
 */
/**
 * Reads a bare http(s) URL starting at `start`, dropping trailing punctuation and
 * markdown markers (so "veja https://a.com/x." links only "https://a.com/x").
 */
export function matchBareUrl(text: string, start: number): string | null {
  const m = /^https?:\/\/[^\s<>"'`]+/i.exec(text.slice(start));
  if (!m) return null;
  let url = m[0];
  while (url.length > 0) {
    const last = url[url.length - 1];
    if (/[.,;:!?*_~=\]}>»”]/.test(last)) {
      url = url.slice(0, -1);
      continue;
    }
    if (last === ')') {
      const opens = (url.match(/\(/g) || []).length;
      const closes = (url.match(/\)/g) || []).length;
      if (closes > opens) {
        url = url.slice(0, -1);
        continue;
      }
    }
    break;
  }
  try {
    const parsed = new URL(url);
    if (!parsed.hostname.includes('.') && parsed.hostname !== 'localhost') return null;
  } catch {
    return null;
  }
  return url;
}

export function parseInline(text: string): InlineNode[] {
  const nodes: InlineNode[] = [];
  let i = 0;
  let plainBuffer = '';

  const flushPlain = () => {
    if (plainBuffer) {
      nodes.push({ type: 'text', text: plainBuffer });
      plainBuffer = '';
    }
  };

  while (i < text.length) {
    const ch = text[i];

    // Escaped punctuation
    if (ch === '\\' && i + 1 < text.length && /[\\`*_{}[\]()#+\-.!~:=|]/.test(text[i + 1])) {
      plainBuffer += text[i + 1];
      i += 2;
      continue;
    }

    // Bare URL autolink: https://example.com → link (with hover preview)
    if (
      (ch === 'h' || ch === 'H') &&
      (i === 0 || /[\s(<"'«“]/.test(text[i - 1])) &&
      /^https?:\/\//i.test(text.slice(i, i + 8))
    ) {
      const bare = matchBareUrl(text, i);
      if (bare) {
        flushPlain();
        nodes.push({ type: 'link', label: bare, url: bare });
        i += bare.length;
        continue;
      }
    }

    // Inline code span
    if (ch === '`') {
      const closeIdx = text.indexOf('`', i + 1);
      if (closeIdx !== -1 && closeIdx > i + 1) {
        flushPlain();
        nodes.push({ type: 'code', code: text.slice(i + 1, closeIdx) });
        i = closeIdx + 1;
        continue;
      }
    }

    // Animated emoji :anim:code:fallback:
    if (text.startsWith(':anim:', i)) {
      const firstColon = text.indexOf(':', i + 6);
      if (firstColon !== -1) {
        const secondColon = text.indexOf(':', firstColon + 1);
        if (secondColon !== -1 && secondColon - firstColon <= 12) {
          const code = text.slice(i + 6, firstColon);
          const fallback = text.slice(firstColon + 1, secondColon);
          if (/^[0-9a-f_]{1,24}$/i.test(code) && fallback.length > 0) {
            flushPlain();
            nodes.push({ type: 'animatedEmoji', code: code.toLowerCase(), fallback });
            i = secondColon + 1;
            continue;
          }
        }
      }
    }

    // Proprietary pore. icon :icon:<id>: or :icon:<id>:<tint>:
    if (text.startsWith(':icon:', i)) {
      const iconMatch = /^:icon:([a-z0-9-]+)(?::([a-z]+))?:/i.exec(text.slice(i));
      if (iconMatch) {
        const parsed = parsePoreIconToken(iconMatch[0].toLowerCase());
        if (parsed) {
          flushPlain();
          nodes.push({ type: 'poreIcon', iconId: parsed.id, tint: parsed.tint });
          i += iconMatch[0].length;
          continue;
        }
      }
    }

    // Inline size {size:lg}...{/size}
    if (text.startsWith('{size:', i)) {
      const openEnd = text.indexOf('}', i + 6);
      if (openEnd !== -1) {
        const sizeVal = text.slice(i + 6, openEnd).trim() as InlineSize;
        const closeTag = '{/size}';
        const closeIdx = text.indexOf(closeTag, openEnd + 1);
        if (VALID_INLINE_SIZES.has(sizeVal) && closeIdx !== -1) {
          flushPlain();
          nodes.push({
            type: 'fontSize',
            size: sizeVal,
            children: parseInline(text.slice(openEnd + 1, closeIdx)),
          });
          i = closeIdx + closeTag.length;
          continue;
        }
      }
    }

    // Inline font {font:mono}...{/font}
    if (text.startsWith('{font:', i)) {
      const openEnd = text.indexOf('}', i + 6);
      if (openEnd !== -1) {
        const fontVal = text.slice(i + 6, openEnd).trim() as InlineFont;
        const closeTag = '{/font}';
        const closeIdx = text.indexOf(closeTag, openEnd + 1);
        if (VALID_INLINE_FONTS.has(fontVal) && closeIdx !== -1) {
          flushPlain();
          nodes.push({
            type: 'fontFamily',
            font: fontVal,
            children: parseInline(text.slice(openEnd + 1, closeIdx)),
          });
          i = closeIdx + closeTag.length;
          continue;
        }
      }
    }

    // Inline text color {cor:azul}...{/cor} or {color:azul}...{/color}
    if (text.startsWith('{cor:', i) || text.startsWith('{color:', i)) {
      const tagKey = text.startsWith('{cor:', i) ? 'cor' : 'color';
      const openEnd = text.indexOf('}', i + tagKey.length + 2);
      if (openEnd !== -1) {
        const colorVal = text.slice(i + tagKey.length + 2, openEnd).trim().toLowerCase() as TextColor;
        const closeTag = `{/${tagKey}}`;
        const closeIdx = text.indexOf(closeTag, openEnd + 1);
        if (VALID_TEXT_COLORS.has(colorVal) && closeIdx !== -1) {
          flushPlain();
          nodes.push({
            type: 'textColor',
            color: colorVal,
            children: parseInline(text.slice(openEnd + 1, closeIdx)),
          });
          i = closeIdx + closeTag.length;
          continue;
        }
      }
    }

    // Inline decorations {sup}...{/sup}, {sub}...{/sub}, {kbd}...{/kbd}, {caps}...{/caps}
    if (ch === '{') {
      const closeBrace = text.indexOf('}', i + 1);
      if (closeBrace !== -1 && closeBrace - i <= 8) {
        const tag = text.slice(i + 1, closeBrace).trim().toLowerCase() as InlineDecoration;
        if (VALID_INLINE_DECORATIONS.has(tag)) {
          const closeTag = `{/${tag}}`;
          const closeIdx = text.indexOf(closeTag, closeBrace + 1);
          if (closeIdx !== -1) {
            flushPlain();
            nodes.push({
              type: 'decoration',
              kind: tag,
              children: parseInline(text.slice(closeBrace + 1, closeIdx)),
            });
            i = closeIdx + closeTag.length;
            continue;
          }
        }
      }
    }

    // Wiki-link [[Nome da página]]
    if (ch === '[' && text[i + 1] === '[') {
      const closeIdx = text.indexOf(']]', i + 2);
      if (closeIdx !== -1) {
        const inner = text.slice(i + 2, closeIdx).trim();
        if (inner && !/^subpage:/i.test(inner) && !inner.includes('\n')) {
          flushPlain();
          nodes.push({ type: 'wikiLink', target: inner });
          i = closeIdx + 2;
          continue;
        }
      }
    }

    // Link [label](url)
    if (ch === '[') {
      const closeBracket = text.indexOf(']', i + 1);
      if (closeBracket !== -1 && text[closeBracket + 1] === '(') {
        const closeParen = text.indexOf(')', closeBracket + 2);
        if (closeParen !== -1) {
          const label = text.slice(i + 1, closeBracket);
          const url = text.slice(closeBracket + 2, closeParen).trim();
          if (label && isSafeLinkUrl(url)) {
            flushPlain();
            nodes.push({ type: 'link', label, url });
            i = closeParen + 1;
            continue;
          }
        }
      }
    }

    // Highlight ==[color]text== or ==text==
    if (ch === '=' && text[i + 1] === '=') {
      const closeIdx = text.indexOf('==', i + 2);
      if (closeIdx !== -1 && closeIdx > i + 2) {
        let inner = text.slice(i + 2, closeIdx);
        let color: HighlightColor = 'amarelo';
        const colorMatch = inner.match(/^\[([a-z]+)\]([\s\S]*)$/i);
        if (colorMatch && VALID_HIGHLIGHT_COLORS.has(colorMatch[1].toLowerCase() as HighlightColor)) {
          color = colorMatch[1].toLowerCase() as HighlightColor;
          inner = colorMatch[2];
        }
        if (inner.length > 0) {
          flushPlain();
          nodes.push({ type: 'highlight', color, children: parseInline(inner) });
          i = closeIdx + 2;
          continue;
        }
      }
    }

    // Inline Math ($tex$) — ignores R$, US$, escaped \$, spaces next to $, or trailing digits
    if (
      ch === '$' &&
      text[i + 1] !== '$' &&
      text[i + 1] !== ' ' &&
      text[i + 1] !== '\t' &&
      (i === 0 || !/[A-Za-z0-9\\]/.test(text[i - 1]))
    ) {
      const closeIdx = text.indexOf('$', i + 1);
      if (
        closeIdx !== -1 &&
        closeIdx > i + 1 &&
        text[closeIdx - 1] !== ' ' &&
        text[closeIdx - 1] !== '\\' &&
        !/[0-9]/.test(text[closeIdx + 1] ?? '')
      ) {
        flushPlain();
        nodes.push({ type: 'math', tex: text.slice(i + 1, closeIdx) });
        i = closeIdx + 1;
        continue;
      }
    }

    // Mark ::text::
    if (ch === ':' && text[i + 1] === ':' && text[i + 2] !== ':') {
      const closeIdx = text.indexOf('::', i + 2);
      if (closeIdx !== -1 && closeIdx > i + 2) {
        flushPlain();
        nodes.push({ type: 'mark', children: parseInline(text.slice(i + 2, closeIdx)) });
        i = closeIdx + 2;
        continue;
      }
    }

    // Underline ++[style]text++ or ++text++
    if (ch === '+' && text[i + 1] === '+') {
      const closeIdx = text.indexOf('++', i + 2);
      if (closeIdx !== -1 && closeIdx > i + 2) {
        let inner = text.slice(i + 2, closeIdx);
        let style: UnderlineStyle = 'solido';
        const styleMatch = inner.match(/^\[([a-z]+)\]([\s\S]*)$/i);
        if (styleMatch && VALID_UNDERLINE_STYLES.has(styleMatch[1].toLowerCase() as UnderlineStyle)) {
          style = styleMatch[1].toLowerCase() as UnderlineStyle;
          inner = styleMatch[2];
        }
        if (inner.length > 0) {
          flushPlain();
          nodes.push({ type: 'underline', style, children: parseInline(inner) });
          i = closeIdx + 2;
          continue;
        }
      }
    }

    // Spoiler / Hidden text ||text||
    if (ch === '|' && text[i + 1] === '|') {
      const closeIdx = text.indexOf('||', i + 2);
      if (closeIdx !== -1 && closeIdx > i + 2) {
        flushPlain();
        nodes.push({ type: 'spoiler', children: parseInline(text.slice(i + 2, closeIdx)) });
        i = closeIdx + 2;
        continue;
      }
    }

    // Emphasize !!text!!
    if (ch === '!' && text[i + 1] === '!') {
      const closeIdx = text.indexOf('!!', i + 2);
      if (closeIdx !== -1 && closeIdx > i + 2) {
        flushPlain();
        nodes.push({ type: 'emphasize', children: parseInline(text.slice(i + 2, closeIdx)) });
        i = closeIdx + 2;
        continue;
      }
    }

    // Bold (**...** or __...__)
    if ((ch === '*' && text[i + 1] === '*') || (ch === '_' && text[i + 1] === '_')) {
      const delim = text.slice(i, i + 2);
      const closeIdx = text.indexOf(delim, i + 2);
      if (closeIdx !== -1 && closeIdx > i + 2) {
        flushPlain();
        nodes.push({ type: 'bold', children: parseInline(text.slice(i + 2, closeIdx)) });
        i = closeIdx + 2;
        continue;
      }
    }

    // Strikethrough (~~...~~)
    if (ch === '~' && text[i + 1] === '~') {
      const closeIdx = text.indexOf('~~', i + 2);
      if (closeIdx !== -1 && closeIdx > i + 2) {
        flushPlain();
        nodes.push({ type: 'strike', children: parseInline(text.slice(i + 2, closeIdx)) });
        i = closeIdx + 2;
        continue;
      }
    }

    // Italic (*...* or _..._)
    if ((ch === '*' || ch === '_') && text[i + 1] !== ch && text[i + 1] !== ' ') {
      const closeIdx = findClosingSingleDelimiter(text, ch, i + 1);
      if (closeIdx !== -1) {
        flushPlain();
        nodes.push({ type: 'italic', children: parseInline(text.slice(i + 1, closeIdx)) });
        i = closeIdx + 1;
        continue;
      }
    }

    // Inline #tag
    if (ch === '#') {
      const prev = i === 0 ? ' ' : text[i - 1];
      if (/[\s([{"']/.test(prev)) {
        const tagMatch = text.slice(i + 1).match(/^([\p{L}\p{N}_-]{2,32})/u);
        if (tagMatch && !/^[0-9a-f]{3,8}$/i.test(tagMatch[1])) {
          flushPlain();
          const rawTag = tagMatch[1];
          nodes.push({ type: 'tag', tag: rawTag.toLowerCase() });
          i += 1 + rawTag.length;
          continue;
        }
      }
    }

    plainBuffer += ch;
    i += 1;
  }

  flushPlain();
  return nodes;
}

function findClosingSingleDelimiter(text: string, delim: string, from: number): number {
  for (let idx = from; idx < text.length; idx += 1) {
    if (text[idx] === '\\') {
      idx += 1;
      continue;
    }
    if (text[idx] === delim && text[idx - 1] !== ' ') {
      if (text[idx + 1] === delim) {
        idx += 1;
        continue;
      }
      if (delim === '_' && idx + 1 < text.length && /[\p{L}\p{N}]/u.test(text[idx + 1])) {
        continue;
      }
      return idx;
    }
  }
  return -1;
}

function escapeLiveHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** Hidden markup token: kept in the DOM (so textContent === raw text) but not shown. */
function liveTok(raw: string): string {
  return raw ? `<span class="md-tok">${escapeLiveHtml(raw)}</span>` : '';
}

function liveWrap(open: string, openRaw: string, inner: string, closeRaw: string, close: string): string {
  return `${open}${liveTok(openRaw)}${renderLiveInlineHtml(inner)}${liveTok(closeRaw)}${close}`;
}

/**
 * Renders one line of inline Markdown as WYSIWYG HTML for the "Escrever" editor.
 * Every raw character is kept, in order, in the output's text nodes; markup tokens
 * (`**`, `{cor:azul}`, `==`…) sit inside hidden `.md-tok` spans. So the element's
 * `textContent` is always the exact Markdown source, and caret offsets map 1:1.
 * Mirrors the rules of `parseInline`.
 */
export function renderLiveInlineHtml(text: string): string {
  let out = '';
  let i = 0;
  let plain = '';
  const flush = () => {
    if (plain) {
      out += escapeLiveHtml(plain);
      plain = '';
    }
  };

  while (i < text.length) {
    const ch = text[i];

    if (ch === '\\' && i + 1 < text.length && /[\\`*_{}[\]()#+\-.!~:=|]/.test(text[i + 1])) {
      flush();
      out += liveTok('\\') + escapeLiveHtml(text[i + 1]);
      i += 2;
      continue;
    }

    if (
      (ch === 'h' || ch === 'H') &&
      (i === 0 || /[\s(<"'«“]/.test(text[i - 1])) &&
      /^https?:\/\//i.test(text.slice(i, i + 8))
    ) {
      const bare = matchBareUrl(text, i);
      if (bare) {
        flush();
        out += `<span class="md-live-link">${escapeLiveHtml(bare)}</span>`;
        i += bare.length;
        continue;
      }
    }

    if (ch === '`') {
      const closeIdx = text.indexOf('`', i + 1);
      if (closeIdx !== -1 && closeIdx > i + 1) {
        flush();
        out += `<code>${liveTok('`')}${escapeLiveHtml(text.slice(i + 1, closeIdx))}${liveTok('`')}</code>`;
        i = closeIdx + 1;
        continue;
      }
    }

    if (text.startsWith(':anim:', i) || text.startsWith(':icon:', i)) {
      const m = text.startsWith(':anim:', i)
        ? /^:anim:[0-9a-f_]{1,24}:[^:]{1,12}:/i.exec(text.slice(i))
        : /^:icon:[a-z0-9-]+(?::[a-z]+)?:/i.exec(text.slice(i));
      if (m) {
        flush();
        out += `<span class="md-live-raw">${escapeLiveHtml(m[0])}</span>`;
        i += m[0].length;
        continue;
      }
    }

    const tagged = (
      openPrefix: string,
      validate: (val: string) => boolean,
      closeTagFor: (key: string) => string,
      openHtml: (val: string) => string,
      closeHtml: string,
    ): boolean => {
      if (!text.startsWith(openPrefix, i)) return false;
      const openEnd = text.indexOf('}', i + openPrefix.length);
      if (openEnd === -1) return false;
      const val = text.slice(i + openPrefix.length, openEnd).trim().toLowerCase();
      const closeTag = closeTagFor(openPrefix);
      const closeIdx = text.indexOf(closeTag, openEnd + 1);
      if (!validate(val) || closeIdx === -1) return false;
      flush();
      out += liveWrap(
        openHtml(val),
        text.slice(i, openEnd + 1),
        text.slice(openEnd + 1, closeIdx),
        closeTag,
        closeHtml,
      );
      i = closeIdx + closeTag.length;
      return true;
    };

    if (
      tagged(
        '{size:',
        (v) => VALID_INLINE_SIZES.has(v as InlineSize),
        () => '{/size}',
        (v) => `<span class="md-size--${v}">`,
        '</span>',
      ) ||
      tagged(
        '{font:',
        (v) => VALID_INLINE_FONTS.has(v as InlineFont),
        () => '{/font}',
        (v) => `<span class="md-font--${v}">`,
        '</span>',
      ) ||
      tagged(
        '{cor:',
        (v) => VALID_TEXT_COLORS.has(v as TextColor),
        () => '{/cor}',
        (v) => `<span class="md-color md-color--${v}">`,
        '</span>',
      ) ||
      tagged(
        '{color:',
        (v) => VALID_TEXT_COLORS.has(v as TextColor),
        () => '{/color}',
        (v) => `<span class="md-color md-color--${v}">`,
        '</span>',
      )
    ) {
      continue;
    }

    if (ch === '{') {
      const closeBrace = text.indexOf('}', i + 1);
      if (closeBrace !== -1 && closeBrace - i <= 8) {
        const tag = text.slice(i + 1, closeBrace).trim().toLowerCase() as InlineDecoration;
        if (VALID_INLINE_DECORATIONS.has(tag)) {
          const closeTag = `{/${tag}}`;
          const closeIdx = text.indexOf(closeTag, closeBrace + 1);
          if (closeIdx !== -1) {
            flush();
            const [open, close] =
              tag === 'sup'
                ? ['<sup class="md-sup">', '</sup>']
                : tag === 'sub'
                  ? ['<sub class="md-sub">', '</sub>']
                  : tag === 'kbd'
                    ? ['<kbd class="md-kbd">', '</kbd>']
                    : ['<span class="md-caps">', '</span>'];
            out += liveWrap(open, text.slice(i, closeBrace + 1), text.slice(closeBrace + 1, closeIdx), closeTag, close);
            i = closeIdx + closeTag.length;
            continue;
          }
        }
      }
    }

    if (ch === '[' && text[i + 1] === '[') {
      const closeIdx = text.indexOf(']]', i + 2);
      if (closeIdx !== -1) {
        const inner = text.slice(i + 2, closeIdx);
        if (inner.trim() && !/^subpage:/i.test(inner.trim()) && !inner.includes('\n')) {
          flush();
          out += `<span class="md-live-wiki">${liveTok('[[')}${escapeLiveHtml(inner)}${liveTok(']]')}</span>`;
          i = closeIdx + 2;
          continue;
        }
      }
    }

    if (ch === '[') {
      const closeBracket = text.indexOf(']', i + 1);
      if (closeBracket !== -1 && text[closeBracket + 1] === '(') {
        const closeParen = text.indexOf(')', closeBracket + 2);
        if (closeParen !== -1) {
          const label = text.slice(i + 1, closeBracket);
          const url = text.slice(closeBracket + 2, closeParen).trim();
          if (label && isSafeLinkUrl(url)) {
            flush();
            out += `<span class="md-live-link">${liveTok('[')}${escapeLiveHtml(label)}${liveTok(
              text.slice(closeBracket, closeParen + 1),
            )}</span>`;
            i = closeParen + 1;
            continue;
          }
        }
      }
    }

    if (ch === '=' && text[i + 1] === '=') {
      const closeIdx = text.indexOf('==', i + 2);
      if (closeIdx !== -1 && closeIdx > i + 2) {
        let inner = text.slice(i + 2, closeIdx);
        let openRaw = '==';
        let color: HighlightColor = 'amarelo';
        const colorMatch = inner.match(/^\[([a-z]+)\]([\s\S]*)$/i);
        if (colorMatch && VALID_HIGHLIGHT_COLORS.has(colorMatch[1].toLowerCase() as HighlightColor)) {
          color = colorMatch[1].toLowerCase() as HighlightColor;
          openRaw = `==[${colorMatch[1]}]`;
          inner = colorMatch[2];
        }
        if (inner.length > 0) {
          flush();
          out += liveWrap(`<mark class="md-highlight md-highlight--${color}">`, openRaw, inner, '==', '</mark>');
          i = closeIdx + 2;
          continue;
        }
      }
    }

    if (
      ch === '$' &&
      text[i + 1] !== '$' &&
      text[i + 1] !== ' ' &&
      text[i + 1] !== '\t' &&
      (i === 0 || !/[A-Za-z0-9\\]/.test(text[i - 1]))
    ) {
      const closeIdx = text.indexOf('$', i + 1);
      if (
        closeIdx !== -1 &&
        closeIdx > i + 1 &&
        text[closeIdx - 1] !== ' ' &&
        text[closeIdx - 1] !== '\\' &&
        !/[0-9]/.test(text[closeIdx + 1] ?? '')
      ) {
        flush();
        out += `<span class="md-live-raw md-live-math">${escapeLiveHtml(text.slice(i, closeIdx + 1))}</span>`;
        i = closeIdx + 1;
        continue;
      }
    }

    const pair = (delim: string, open: string, close: string): boolean => {
      if (!text.startsWith(delim, i)) return false;
      const closeIdx = text.indexOf(delim, i + 2);
      if (closeIdx === -1 || closeIdx <= i + 2) return false;
      flush();
      out += liveWrap(open, delim, text.slice(i + 2, closeIdx), delim, close);
      i = closeIdx + 2;
      return true;
    };

    if (ch === ':' && text[i + 1] === ':' && text[i + 2] !== ':' && pair('::', '<span class="md-mark">', '</span>')) {
      continue;
    }

    if (ch === '+' && text[i + 1] === '+') {
      const closeIdx = text.indexOf('++', i + 2);
      if (closeIdx !== -1 && closeIdx > i + 2) {
        let inner = text.slice(i + 2, closeIdx);
        let openRaw = '++';
        let style: UnderlineStyle = 'solido';
        const styleMatch = inner.match(/^\[([a-z]+)\]([\s\S]*)$/i);
        if (styleMatch && VALID_UNDERLINE_STYLES.has(styleMatch[1].toLowerCase() as UnderlineStyle)) {
          style = styleMatch[1].toLowerCase() as UnderlineStyle;
          openRaw = `++[${styleMatch[1]}]`;
          inner = styleMatch[2];
        }
        if (inner.length > 0) {
          flush();
          out += liveWrap(`<u class="md-underline md-underline--${style}">`, openRaw, inner, '++', '</u>');
          i = closeIdx + 2;
          continue;
        }
      }
    }

    if (
      pair('||', '<span class="md-live-spoiler">', '</span>') ||
      pair('!!', '<span class="md-emphasize">', '</span>') ||
      pair('**', '<strong>', '</strong>') ||
      pair('__', '<strong>', '</strong>') ||
      pair('~~', '<del>', '</del>')
    ) {
      continue;
    }

    if ((ch === '*' || ch === '_') && text[i + 1] !== ch && text[i + 1] !== ' ') {
      const closeIdx = findClosingSingleDelimiter(text, ch, i + 1);
      if (closeIdx !== -1) {
        flush();
        out += liveWrap('<em>', ch, text.slice(i + 1, closeIdx), ch, '</em>');
        i = closeIdx + 1;
        continue;
      }
    }

    if (ch === '#') {
      const prev = i === 0 ? ' ' : text[i - 1];
      if (/[\s([{"']/.test(prev)) {
        const tagMatch = text.slice(i + 1).match(/^([\p{L}\p{N}_-]{2,32})/u);
        if (tagMatch && !/^[0-9a-f]{3,8}$/i.test(tagMatch[1])) {
          flush();
          out += `<span class="md-live-tag">${escapeLiveHtml(`#${tagMatch[1]}`)}</span>`;
          i += 1 + tagMatch[1].length;
          continue;
        }
      }
    }

    plain += ch;
    i += 1;
  }

  flush();
  return out;
}

/**
 * Parses Markdown content into a structured block AST with line indices preserved on task items.
 */
export function parseMarkdown(content: string): MarkdownBlock[] {
  if (!content.trim()) return [];

  const lines = content.replace(/\r\n/g, '\n').split('\n');
  const blocks: MarkdownBlock[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    if (line.trim() === '') {
      i += 1;
      continue;
    }

    // Display Math Block ($$ ... $$) — only with a closing $$ (see blocks.ts)
    if (DISPLAY_MATH_FENCE.test(line)) {
      const close = lines.findIndex((l, idx) => idx > i && DISPLAY_MATH_FENCE.test(l));
      if (close !== -1) {
        blocks.push({ type: 'codeBlock', language: 'math', code: lines.slice(i + 1, close).join('\n') });
        i = close + 1;
        continue;
      }
    }
    const singleDisplayMath = line.match(/^\s*\$\$(.+)\$\$\s*$/);
    if (singleDisplayMath) {
      blocks.push({ type: 'codeBlock', language: 'math', code: singleDisplayMath[1].trim() });
      i += 1;
      continue;
    }

    // Fenced code block
    const fenceMatch = line.match(FENCE_REGEX);
    if (fenceMatch) {
      const language = fenceMatch[1] ?? '';
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !FENCE_REGEX.test(lines[i])) {
        codeLines.push(lines[i]);
        i += 1;
      }
      if (i < lines.length) i += 1;
      blocks.push({ type: 'codeBlock', language, code: codeLines.join('\n') });
      continue;
    }

    // Post-it block :::postit[color] Title ... :::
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
      blocks.push({ type: 'postit', color, title, body: bodyLines.join('\n') });
      continue;
    }

    // Prompt block :::prompt[collapsed=false|model=Claude|tags=a,b] Title ... :::
    const promptParsed = parsePromptHeader(line);
    if (promptParsed) {
      const bodyLines: string[] = [];
      i += 1;
      while (i < lines.length && !FENCE_CLOSE_COLON_REGEX.test(lines[i])) {
        bodyLines.push(lines[i]);
        i += 1;
      }
      if (i < lines.length) i += 1;
      blocks.push({
        type: 'prompt',
        title: promptParsed.title,
        body: bodyLines.join('\n'),
        collapsed: promptParsed.collapsed,
        ...(promptParsed.model ? { model: promptParsed.model } : {}),
        ...(promptParsed.tags.length > 0 ? { tags: promptParsed.tags } : {}),
      });
      continue;
    }

    // Callout / Destaque block :::destaque or :::callout[kind]
    const calloutParsed = parseCalloutHeader(line);
    if (calloutParsed) {
      const calloutLines: InlineNode[][] = [];
      i += 1;
      while (i < lines.length && !FENCE_CLOSE_COLON_REGEX.test(lines[i])) {
        if (lines[i].trim() !== '') {
          calloutLines.push(parseInline(lines[i]));
        }
        i += 1;
      }
      if (i < lines.length) i += 1;
      blocks.push({
        type: 'callout',
        kind: calloutParsed.kind,
        title: calloutParsed.title,
        lines: calloutLines,
      });
      continue;
    }

    // Collapsible toggle block :::toggle[open=true] Title ... :::
    const toggleParsed = parseToggleHeader(line);
    if (toggleParsed) {
      const toggleLines: InlineNode[][] = [];
      i += 1;
      while (i < lines.length && !FENCE_CLOSE_COLON_REGEX.test(lines[i])) {
        if (lines[i].trim() !== '') {
          toggleLines.push(parseInline(lines[i]));
        }
        i += 1;
      }
      if (i < lines.length) i += 1;
      blocks.push({
        type: 'toggle',
        open: toggleParsed.open,
        rawTitle: toggleParsed.title,
        title: parseInline(toggleParsed.title || 'Seção recolhível'),
        lines: toggleLines,
      });
      continue;
    }

    // Multi-column block :::colunas[2|3] ... ---col--- ... :::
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
      blocks.push({ type: 'columns', columns: cols.slice(0, 3) });
      continue;
    }

    // Standalone GIF / image card
    const gifMatch = line.match(GIF_LINE_REGEX);
    if (gifMatch) {
      const parsedGif = parseGifSyntax(gifMatch[1], gifMatch[2]);
      if (parsedGif) {
        blocks.push({ type: 'gif', ...parsedGif });
        i += 1;
        continue;
      }
    }

    // Audio block
    const audioParsed = parseAudioLine(line);
    if (audioParsed) {
      blocks.push({ type: 'audio', ...audioParsed });
      i += 1;
      continue;
    }

    // Video block
    const videoParsed = parseVideoLine(line);
    if (videoParsed) {
      blocks.push({ type: 'video', ...videoParsed });
      i += 1;
      continue;
    }

    // File attachment block (PDF, DOCX, Excel, MD)
    const fileParsed = parseAttachmentLine(line);
    if (fileParsed) {
      blocks.push({ type: 'attachment', ...fileParsed });
      i += 1;
      continue;
    }

    // Link bookmark card
    const linkParsed = parseLinkCardLine(line);
    if (linkParsed) {
      blocks.push({ type: 'linkCard', ...linkParsed });
      i += 1;
      continue;
    }

    // Subpage embed [[subpage:id]]
    const subpageMatch = line.match(SUBPAGE_LINE_REGEX);
    if (subpageMatch) {
      blocks.push({ type: 'subpage', noteId: subpageMatch[1] });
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
      const rawHeaders = splitTableRow(line);
      const alignments = parseTableAlignments(lines[i + 1], rawHeaders.length);
      const headers = rawHeaders.map((cell) => parseInline(cell));
      const rows: InlineNode[][][] = [];
      i += 2;
      while (i < lines.length && lines[i].trim() !== '' && lines[i].includes('|')) {
        const rawRow = splitTableRow(lines[i]);
        const normalizedRow: InlineNode[][] = [];
        for (let c = 0; c < rawHeaders.length; c += 1) {
          normalizedRow.push(parseInline(rawRow[c] ?? ''));
        }
        rows.push(normalizedRow);
        i += 1;
      }
      blocks.push({ type: 'table', headers, alignments, rows });
      continue;
    }

    // Horizontal rule
    if (HR_REGEX.test(line)) {
      blocks.push({ type: 'hr' });
      i += 1;
      continue;
    }

    // Heading (# .. ####)
    const headingMatch = line.match(HEADING_REGEX);
    if (headingMatch) {
      const level = headingMatch[1].length as 1 | 2 | 3 | 4;
      blocks.push({ type: 'heading', level, inlines: parseInline(headingMatch[2].trim()) });
      i += 1;
      continue;
    }

    // Blockquote
    if (BLOCKQUOTE_REGEX.test(line)) {
      const quoteLines: InlineNode[][] = [];
      while (i < lines.length) {
        const qm = lines[i].match(BLOCKQUOTE_REGEX);
        if (!qm) break;
        quoteLines.push(parseInline(qm[1]));
        i += 1;
      }
      blocks.push({ type: 'blockquote', lines: quoteLines });
      continue;
    }

    // Task list
    if (TASK_REGEX.test(line)) {
      const items: TaskListItem[] = [];
      while (i < lines.length) {
        const tm = lines[i].match(TASK_REGEX);
        if (!tm) break;
        items.push({
          lineIndex: i,
          checked: tm[1].toLowerCase() === 'x',
          inlines: parseInline(tm[2]),
        });
        i += 1;
      }
      blocks.push({ type: 'taskList', items });
      continue;
    }

    // Unordered list
    if (UL_REGEX.test(line)) {
      const items: InlineNode[][] = [];
      while (i < lines.length) {
        if (TASK_REGEX.test(lines[i]) || HR_REGEX.test(lines[i])) break;
        const um = lines[i].match(UL_REGEX);
        if (!um) break;
        items.push(parseInline(um[1]));
        i += 1;
      }
      blocks.push({ type: 'ul', items });
      continue;
    }

    // Ordered list
    const olStart = line.match(OL_REGEX);
    if (olStart) {
      const start = Number.parseInt(olStart[1], 10) || 1;
      const items: InlineNode[][] = [];
      while (i < lines.length) {
        const om = lines[i].match(OL_REGEX);
        if (!om) break;
        items.push(parseInline(om[2]));
        i += 1;
      }
      blocks.push({ type: 'ol', start, items });
      continue;
    }

    // Paragraph
    const paraLines: string[] = [];
    while (i < lines.length) {
      const current = lines[i];
      if (
        current.trim() === '' ||
        FENCE_REGEX.test(current) ||
        POSTIT_OPEN_REGEX.test(current) ||
        PROMPT_OPEN_REGEX.test(current) ||
        CALLOUT_OPEN_REGEX.test(current) ||
        TOGGLE_OPEN_REGEX.test(current) ||
        GIF_LINE_REGEX.test(current) ||
        AUDIO_LINE_REGEX.test(current) ||
        VIDEO_LINE_REGEX.test(current) ||
        FILE_LINE_REGEX.test(current) ||
        LINK_CARD_LINE_REGEX.test(current) ||
        SUBPAGE_LINE_REGEX.test(current) ||
        HR_REGEX.test(current) ||
        HEADING_REGEX.test(current) ||
        BLOCKQUOTE_REGEX.test(current) ||
        TASK_REGEX.test(current) ||
        UL_REGEX.test(current) ||
        OL_REGEX.test(current) ||
        (current.includes('|') &&
          i + 1 < lines.length &&
          lines[i + 1].includes('|') &&
          TABLE_SEP_REGEX.test(lines[i + 1]))
      ) {
        break;
      }
      paraLines.push(current);
      i += 1;
    }
    blocks.push({ type: 'paragraph', inlines: parseInline(paraLines.join(' ')) });
  }

  return blocks;
}

/**
 * Toggles a checklist item (`- [ ]` <-> `- [x]`) at the exact line index.
 */
export function toggleChecklistLine(content: string, lineIndex: number): string {
  const usesCrlf = content.includes('\r\n');
  const lines = content.replace(/\r\n/g, '\n').split('\n');
  if (lineIndex < 0 || lineIndex >= lines.length) return content;

  const target = lines[lineIndex];
  const updated = target.replace(/^(\s*[-*]\s+\[)([ xX])(\])/, (_, before, mark, after) => {
    const nextMark = mark.toLowerCase() === 'x' ? ' ' : 'x';
    return `${before}${nextMark}${after}`;
  });

  if (updated === target) return content;
  lines[lineIndex] = updated;
  return lines.join(usesCrlf ? '\r\n' : '\n');
}
