import type { Note, WorkspaceCategory, WorkspaceFolder } from '../types/note';
import { answerText } from './aiAnswer.ts';
import type { AiChatMessage } from './aiSettings';

export type AiChatScope = 'note' | 'folder' | 'workspace' | 'free';

export interface RagSource {
  noteId: string;
  title: string;
  excerpt: string;
  score: number;
}

export interface WorkspaceRagResult {
  contextPrompt: string;
  sources: RagSource[];
  skippedLockedCount: number;
  /** Asked about a page: whether it was too long, and only parts of it went. */
  partial?: boolean;
}

export interface GeneratedFlashcardDraft {
  front: string;
  back: string;
  tags: string[];
}

/** What cards were made from: a page, or all of a folder. */
export type FlashcardSource = { noteId: string } | { folderId: string };

const STOPWORDS_PT_EN = new Set([
  'a', 'o', 'e', 'de', 'do', 'da', 'dos', 'das', 'em', 'no', 'na', 'nos', 'nas',
  'um', 'uma', 'uns', 'umas', 'para', 'por', 'com', 'sem', 'que', 'qual', 'quais',
  'como', 'onde', 'quando', 'porque', 'mais', 'menos', 'muito', 'muita', 'sobre',
  'entre', 'isso', 'isto', 'esse', 'essa', 'este', 'esta', 'meu', 'minha', 'meus',
  'minhas', 'seu', 'sua', 'seus', 'suas', 'foi', 'ser', 'sao', 'tem', 'ter', 'esta',
  'estao', 'fazer', 'pode', 'preciso', 'quero', 'the', 'and', 'for', 'with', 'from',
  'that', 'this', 'what', 'how', 'why', 'are', 'was', 'were', 'have', 'has', 'about',
]);

function normalizeTokens(text: string): string[] {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter((w) => w.length >= 2 && !STOPWORDS_PT_EN.has(w));
}

function getSubtreeFolderIds(rootFolderId: string, folders: readonly WorkspaceFolder[]): Set<string> {
  const ids = new Set<string>([rootFolderId]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const f of folders) {
      if (f.archived) continue;
      if (f.parentId && ids.has(f.parentId) && !ids.has(f.id)) {
        ids.add(f.id);
        changed = true;
      }
    }
  }
  return ids;
}

function resolveEffectiveFolderId(
  note: Note,
  noteMap: ReadonlyMap<string, Note>,
  categoryFolderMap: ReadonlyMap<string, string>,
): string | null {
  let cur: Note | undefined = note;
  const visited = new Set<string>();
  while (cur && !visited.has(cur.id)) {
    visited.add(cur.id);
    if (cur.folderId) return cur.folderId;
    if (cur.categoryId) {
      const cf = categoryFolderMap.get(cur.categoryId);
      if (cf) return cf;
    }
    cur = cur.parentId ? noteMap.get(cur.parentId) : undefined;
  }
  return null;
}

/**
 * Extracts clean plain text from both Markdown notes and structured JSON pages
 * (checklists, kanban, flashcards, books, agenda, matrix, etc.) without importing UI modules.
 */
export function extractNotePlainTextForAi(note: Note): string {
  const pageType = note.pageType ?? 'note';
  const raw = note.content || '';
  if (pageType === 'note') {
    return raw
      .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
      .replace(/\[\[subpage:[^\]|]+\|([^\]]+)\]\]/g, '$1')
      .replace(/\[\[([^\]]+)\]\]/g, '$1')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') return raw.slice(0, 1200);

    if (pageType === 'checklist' && Array.isArray(parsed.sections)) {
      const lines: string[] = [];
      for (const sec of parsed.sections as Array<{ title?: string; items?: Array<{ text?: string; done?: boolean }> }>) {
        if (sec.title) lines.push(`## ${sec.title}`);
        for (const it of sec.items ?? []) {
          if (it.text) lines.push(`- [${it.done ? 'x' : ' '}] ${it.text}`);
        }
      }
      return lines.join('\n');
    }

    if (pageType === 'kanban' && Array.isArray(parsed.columns)) {
      const lines: string[] = [];
      for (const col of parsed.columns as Array<{ title?: string; cards?: Array<{ title?: string; description?: string }> }>) {
        if (col.title) lines.push(`## ${col.title}`);
        for (const card of col.cards ?? []) {
          const desc = card.description ? ` — ${card.description}` : '';
          if (card.title) lines.push(`- ${card.title}${desc}`);
        }
      }
      return lines.join('\n');
    }

    if (pageType === 'flashcards' && Array.isArray(parsed.cards)) {
      return (parsed.cards as Array<{ front?: string; back?: string }>)
        .map((c) => `P: ${c.front ?? ''}\nR: ${c.back ?? ''}`)
        .join('\n\n');
    }

    if (pageType === 'book') {
      const parts: string[] = [];
      if (typeof parsed.title === 'string' && parsed.title) parts.push(`Livro: ${parsed.title}`);
      if (typeof parsed.author === 'string' && parsed.author) parts.push(`Autor: ${parsed.author}`);
      if (typeof parsed.description === 'string' && parsed.description) parts.push(parsed.description);
      if (Array.isArray(parsed.marks)) {
        for (const mk of parsed.marks as Array<{ quote?: string; note?: string; chapter?: string }>) {
          const chap = mk.chapter ? ` (${mk.chapter})` : '';
          if (mk.quote) parts.push(`> ${mk.quote}${chap}`);
          if (mk.note) parts.push(`Anotação: ${mk.note}`);
        }
      }
      return parts.join('\n');
    }

    // Generic fallback for other structured JSON pages (agenda, matrix, routine, database, etc.)
    const collected: string[] = [];
    const walk = (val: unknown, depth: number) => {
      if (depth > 4) return;
      if (typeof val === 'string') {
        const t = val.trim();
        if (t.length >= 3 && !t.startsWith('media:') && !/^[a-f0-9-]{24,}$/i.test(t)) {
          collected.push(t);
        }
      } else if (Array.isArray(val)) {
        for (const item of val) walk(item, depth + 1);
      } else if (val && typeof val === 'object') {
        for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
          if (k === 'id' || k === 'createdAt' || k === 'updatedAt' || k === 'src' || k === 'coverSrc') continue;
          walk(v, depth + 1);
        }
      }
    };
    walk(parsed, 0);
    return collected.join('\n');
  } catch {
    return raw.slice(0, 1500);
  }
}

/** Where a text can be cut to fit: between two words, so that none is cut in half and lost to the search. */
function endWithin(text: string, room: number): number {
  const space = text.lastIndexOf(' ', room);
  return space > 0 ? space : room;
}

/** What an engine is given of a page to act on. */
export interface PageRead {
  text: string;
  /** How much of the page that is, up to 1. */
  share: number;
  /** Whether it is the page as written, so that what is made of it can take the page's place. */
  asWritten: boolean;
}

/** As much of a page as an engine has room for, from its start. */
export function readPageForAi(note: Note, room: number): PageRead {
  const whole = extractNotePlainTextForAi(note);
  const text = whole.length > room ? whole.slice(0, endWithin(whole, room)).trimEnd() : whole;
  return {
    text,
    share: whole ? text.length / whole.length : 1,
    asWritten: (note.pageType ?? 'note') === 'note' && text === note.content.replace(/\n{3,}/g, '\n\n').trim(),
  };
}

function splitIntoChunks(text: string, maxChunkChars = 900): string[] {
  const clean = text.trim();
  if (!clean) return [];
  if (clean.length <= maxChunkChars) return [clean];

  const blocks = clean.split(/\n{2,}/).flatMap((block) => {
    const parts: string[] = [];
    let rest = block;
    while (rest.length > maxChunkChars) {
      const end = endWithin(rest, maxChunkChars);
      parts.push(rest.slice(0, end));
      rest = rest.slice(end).trimStart();
    }
    return [...parts, rest];
  });
  const chunks: string[] = [];
  let buf = '';
  for (const blk of blocks) {
    if (buf.length + blk.length + 2 > maxChunkChars && buf.length > 0) {
      chunks.push(buf.trim());
      buf = blk;
    } else {
      buf = buf ? `${buf}\n\n${blk}` : blk;
    }
  }
  if (buf.trim()) chunks.push(buf.trim());
  return chunks;
}

interface Piece {
  chunk: string;
  tokens: string[];
  titleTokens: string[];
}

/**
 * How much each piece has to do with the question: a word counts for more the fewer pieces have it (BM25).
 * The questions asked before it, newest first, count for half of the next one each: "e quem plantou?" does
 * not say what it is about.
 */
function scorePieces(query: string, asked: readonly string[], pieces: readonly Piece[]): number[] {
  const plain = (text: string) => text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const weights = new Map<string, number>();
  for (const [i, question] of [query, ...asked].entries()) {
    for (const word of normalizeTokens(question)) if (!weights.has(word)) weights.set(word, 0.5 ** i);
  }
  const queryNorm = plain(query).trim();
  const df = new Map<string, number>();
  for (const { tokens, titleTokens } of pieces) {
    for (const tok of new Set([...tokens, ...titleTokens])) df.set(tok, (df.get(tok) ?? 0) + 1);
  }
  return pieces.map(({ chunk, tokens, titleTokens }) => {
    // No specific terms (e.g. "resuma o projeto"): one piece is as good as another.
    if (weights.size === 0) return 1;
    let score = 0;
    const freq = new Map<string, number>();
    for (const t of tokens) freq.set(t, (freq.get(t) ?? 0) + 1);
    for (const [word, weight] of weights) {
      const tf = freq.get(word) ?? 0;
      const idf = Math.log(1 + (pieces.length - (df.get(word) ?? 0) + 0.5) / ((df.get(word) ?? 0) + 0.5));
      if (tf > 0) score += ((tf * 2.2) / (tf + 1.2)) * idf * weight;
      if (titleTokens.includes(word)) score += 2.5 * Math.max(0.5, idf) * weight;
    }
    if (queryNorm.length >= 4 && plain(chunk).includes(queryNorm)) score += 3;
    return score;
  });
}

/** The parts of a long text that bear on the question, in the order they are read. What room is left goes to its start. */
function partsAbout(query: string, asked: readonly string[], text: string, room: number): string {
  const chunks = splitIntoChunks(text);
  const scores = scorePieces(query, asked, chunks.map((chunk) => ({ chunk, tokens: normalizeTokens(chunk), titleTokens: [] })));
  const picked: number[] = [];
  let left = room;
  for (const i of chunks.map((_, i) => i).sort((a, b) => scores[b] - scores[a] || a - b)) {
    if (chunks[i].length > left) continue;
    left -= chunks[i].length;
    picked.push(i);
  }
  picked.sort((a, b) => a - b);
  return picked.map((i, n) => (i === (n ? picked[n - 1] + 1 : 0) ? chunks[i] : `[…]\n\n${chunks[i]}`)).join('\n\n');
}

export function buildWorkspaceRagContext(opts: {
  query: string;
  /** What was asked before in the same talk, the newest first. */
  asked?: readonly string[];
  scope: AiChatScope;
  activeNote: Note | null;
  activeFolderId: string | null;
  notes: readonly Note[];
  folders: readonly WorkspaceFolder[];
  categories: readonly WorkspaceCategory[];
  unlockedIds: ReadonlySet<string>;
  allowLockedNotes: boolean;
  maxChunks?: number;
  maxChars?: number;
}): WorkspaceRagResult {
  const {
    query,
    asked = [],
    scope,
    activeNote,
    activeFolderId,
    notes,
    folders,
    categories,
    unlockedIds,
    allowLockedNotes,
    maxChunks = 8,
    maxChars = 7000,
  } = opts;

  if (scope === 'free') {
    return { contextPrompt: '', sources: [], skippedLockedCount: 0 };
  }

  let skippedLockedCount = 0;
  const isAccessible = (n: Note): boolean => {
    if (n.trashedAt || n.archived) return false;
    if (!n.lock) return true;
    if (!unlockedIds.has(n.id) || !allowLockedNotes) {
      skippedLockedCount += 1;
      return false;
    }
    return true;
  };

  if (scope === 'note') {
    if (!activeNote || !isAccessible(activeNote)) {
      return { contextPrompt: '', sources: [], skippedLockedCount };
    }
    const title = activeNote.title.trim() || 'Sem título';
    const whole = extractNotePlainTextForAi(activeNote);
    if (!whole) return { contextPrompt: '', sources: [], skippedLockedCount };
    const partial = whole.length > maxChars;
    const body = partial ? partsAbout(query, asked, whole, maxChars) : whole;
    const about = partial ? 'Trechos da página atual, que não coube inteira' : 'Contexto da página atual';
    return {
      contextPrompt: `${about} [[${title}]]:\n\n${body}`,
      sources: [{ noteId: activeNote.id, title, excerpt: body.slice(0, 140), score: 10 }],
      skippedLockedCount,
      partial,
    };
  }

  const noteMap = new Map<string, Note>();
  for (const n of notes) {
    if (!n.trashedAt && !n.archived) noteMap.set(n.id, n);
  }
  const categoryFolderMap = new Map<string, string>();
  for (const c of categories) {
    if (c.folderId) categoryFolderMap.set(c.id, c.folderId);
  }

  const candidates: Note[] = [];
  if (scope === 'folder') {
    const targetFolderId =
      activeFolderId ??
      (activeNote ? resolveEffectiveFolderId(activeNote, noteMap, categoryFolderMap) : null);
    if (!targetFolderId) {
      return buildWorkspaceRagContext({ ...opts, scope: activeNote ? 'note' : 'workspace' });
    }
    const folderIds = getSubtreeFolderIds(targetFolderId, folders);
    for (const n of noteMap.values()) {
      const eff = resolveEffectiveFolderId(n, noteMap, categoryFolderMap);
      if (eff && folderIds.has(eff) && isAccessible(n)) {
        candidates.push(n);
      }
    }
  } else {
    for (const n of noteMap.values()) {
      if (isAccessible(n)) candidates.push(n);
    }
  }

  if (candidates.length === 0) {
    return { contextPrompt: '', sources: [], skippedLockedCount };
  }

  interface ScoredChunk extends Piece {
    noteId: string;
    title: string;
    updatedAt: number;
    score: number;
  }

  const allChunks: ScoredChunk[] = [];

  for (const n of candidates) {
    const title = n.title.trim() || 'Sem título';
    const text = extractNotePlainTextForAi(n);
    if (!text) continue;
    const titleTokens = normalizeTokens(title);
    for (const chunk of splitIntoChunks(text)) {
      allChunks.push({
        noteId: n.id,
        title,
        chunk,
        tokens: normalizeTokens(chunk),
        titleTokens,
        updatedAt: n.updatedAt || 0,
        score: 0,
      });
    }
  }

  if (allChunks.length === 0) {
    return { contextPrompt: '', sources: [], skippedLockedCount };
  }

  scorePieces(query, asked, allChunks).forEach((score, i) => {
    allChunks[i].score = score + (activeNote && allChunks[i].noteId === activeNote.id ? 0.6 : 0);
  });

  allChunks.sort((a, b) => b.score - a.score || b.updatedAt - a.updatedAt);

  // Pick top chunks while diversifying across notes (at most 2 chunks per note unless few notes exist)
  const picked: ScoredChunk[] = [];
  const perNote = new Map<string, number>();
  let totalChars = 0;
  const perNoteCap = candidates.length <= 3 ? 4 : 2;

  for (const item of allChunks) {
    if (picked.length >= maxChunks) break;
    if (item.score <= 0 && picked.length >= 2) break;
    const used = perNote.get(item.noteId) ?? 0;
    if (used >= perNoteCap) continue;
    if (totalChars + item.chunk.length > maxChars && picked.length > 0) continue;
    picked.push(item);
    perNote.set(item.noteId, used + 1);
    totalChars += item.chunk.length;
  }

  const seenSource = new Set<string>();
  const sources: RagSource[] = [];
  const blocks: string[] = [];

  for (const item of picked) {
    blocks.push(`### [[${item.title}]]\n${item.chunk}`);
    if (!seenSource.has(item.noteId)) {
      seenSource.add(item.noteId);
      sources.push({
        noteId: item.noteId,
        title: item.title,
        excerpt: item.chunk.replace(/\s+/g, ' ').slice(0, 140),
        score: item.score,
      });
    }
  }

  const scopeHeader =
    scope === 'folder'
      ? 'Trechos relevantes das páginas deste projeto/pasta (cite as fontes usando [[Título]]):'
      : 'Trechos relevantes das páginas do espaço de trabalho (cite as fontes usando [[Título]]):';

  return {
    contextPrompt: `${scopeHeader}\n\n${blocks.join('\n\n---\n\n')}`,
    sources,
    skippedLockedCount,
  };
}

/** Something said in the chat, and the pages whose words it may repeat. */
export interface AiChatTurn {
  role: 'user' | 'assistant';
  content: string;
  pages: string[];
}

/**
 * The last things said, as the engine in use may know them. What came out of a protected page, and
 * what was said on top of that, stays with the engines that may read such a page.
 */
export function chatHistory<T extends AiChatTurn>(turns: readonly T[], notes: readonly Note[], allowLockedNotes: boolean): T[] {
  const open = new Set(notes.filter((n) => !n.lock).map((n) => n.id));
  return turns.filter((t) => allowLockedNotes || t.pages.every((id) => open.has(id))).slice(-8);
}

/** A question after the newest of the talk that fits an engine. None takes more than half, or a long answer would leave its question out. */
export function fitTalk(turns: readonly AiChatMessage[], question: string, room: number): AiChatMessage[] {
  const fit: AiChatMessage[] = [{ role: 'user', content: question }];
  let left = room;
  for (const { role, content } of [...turns].reverse()) {
    const said = (role === 'assistant' ? answerText(content) : content).slice(0, room / 2);
    left -= said.length;
    if (left < 0) break;
    // A question that got no answer goes along with the next one: some models refuse two in a row.
    if (fit[0].role === role) fit[0].content = `${said}\n\n${fit[0].content}`;
    else fit.unshift({ role, content: said });
  }
  // A talk starts with a question: some models refuse one that starts with an answer.
  if (fit[0].role === 'assistant') fit.shift();
  return fit;
}

/**
 * Parses flashcards generated by an LLM into clean, deduplicated drafts.
 * Accepts JSON arrays (bare or inside ```json fences) and falls back to Q/A or `::` lines.
 */
export function parseGeneratedFlashcards(answer: string): GeneratedFlashcardDraft[] {
  const raw = answerText(answer);
  const out: GeneratedFlashcardDraft[] = [];
  const seen = new Set<string>();

  const pushCard = (frontRaw: unknown, backRaw: unknown, tagsRaw?: unknown) => {
    const front = typeof frontRaw === 'string' ? frontRaw.trim() : '';
    const back = typeof backRaw === 'string' ? backRaw.trim() : '';
    if (!front || !back) return;
    const key = front.toLowerCase().replace(/\s+/g, ' ');
    if (seen.has(key)) return;
    seen.add(key);
    const tags = Array.isArray(tagsRaw)
      ? tagsRaw
          .map((t) => String(t).trim().replace(/^#/, '').toLowerCase())
          .filter(Boolean)
          .slice(0, 5)
      : [];
    out.push({ front, back, tags });
  };

  // 1. Try JSON array extraction (handles prose before/after or fenced code blocks)
  const fenceMatch = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidateJson = fenceMatch ? fenceMatch[1].trim() : raw;
  const arrStart = candidateJson.indexOf('[');
  const arrEnd = candidateJson.lastIndexOf(']');
  if (arrStart !== -1 && arrEnd > arrStart) {
    try {
      const parsed = JSON.parse(candidateJson.slice(arrStart, arrEnd + 1)) as unknown;
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          if (!item || typeof item !== 'object') continue;
          const obj = item as Record<string, unknown>;
          pushCard(
            obj.front ?? obj.frente ?? obj.question ?? obj.pergunta ?? obj.q,
            obj.back ?? obj.verso ?? obj.answer ?? obj.resposta ?? obj.a,
            obj.tags,
          );
        }
        if (out.length > 0) return out;
      }
    } catch {
      // Fall through to text parsers
    }
  }

  // 2. Fallback: P:/R: or Q:/A: blocks
  const qaRegex =
    /(?:^|\n)\s*(?:\*\*?)?(?:P|Pergunta|Q|Frente)\s*:\s*(?:\*\*?)?\s*(.+?)\n\s*(?:\*\*?)?(?:R|Resposta|A|Verso)\s*:\s*(?:\*\*?)?\s*([\s\S]+?)(?=\n\s*(?:\*\*?)?(?:P|Pergunta|Q|Frente)\s*:|$)/gi;
  let match: RegExpExecArray | null;
  while ((match = qaRegex.exec(raw)) !== null) {
    pushCard(match[1], match[2]);
  }
  if (out.length > 0) return out;

  // 3. Fallback: `front :: back` lines
  for (const line of raw.split(/\r?\n/)) {
    const clean = line.replace(/^\s*(?:[-*+]|\d+[.)])\s+/, '').trim();
    const sep = clean.indexOf('::');
    if (sep > 0) {
      pushCard(clean.slice(0, sep), clean.slice(sep + 2));
    }
  }

  return out;
}
