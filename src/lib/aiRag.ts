import type { Note, WorkspaceCategory, WorkspaceFolder } from '../types/note';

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
}

export interface GeneratedFlashcardDraft {
  front: string;
  back: string;
  tags: string[];
}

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
      .replace(/```[\s\S]*?```/g, (m) => m.slice(0, 600))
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
        .slice(0, 80)
        .map((c) => `P: ${c.front ?? ''}\nR: ${c.back ?? ''}`)
        .join('\n\n');
    }

    if (pageType === 'book') {
      const parts: string[] = [];
      if (typeof parsed.title === 'string' && parsed.title) parts.push(`Livro: ${parsed.title}`);
      if (typeof parsed.author === 'string' && parsed.author) parts.push(`Autor: ${parsed.author}`);
      if (typeof parsed.description === 'string' && parsed.description) parts.push(parsed.description);
      if (Array.isArray(parsed.marks)) {
        for (const mk of (parsed.marks as Array<{ quote?: string; note?: string; chapter?: string }>).slice(0, 40)) {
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
      if (depth > 4 || collected.length > 120) return;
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

function splitIntoChunks(text: string, maxChunkChars = 900): string[] {
  const clean = text.trim();
  if (!clean) return [];
  if (clean.length <= maxChunkChars) return [clean];

  const blocks = clean.split(/\n{2,}/).flatMap((block) => {
    const parts: string[] = [];
    let rest = block;
    while (rest.length > maxChunkChars) {
      // Between two words, so that none is cut in half and lost to the search.
      const space = rest.lastIndexOf(' ', maxChunkChars);
      const end = space > 0 ? space : maxChunkChars;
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

export function buildWorkspaceRagContext(opts: {
  query: string;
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
    const body = extractNotePlainTextForAi(activeNote).slice(0, maxChars);
    if (!body) return { contextPrompt: '', sources: [], skippedLockedCount };
    return {
      contextPrompt: `Contexto da página atual [[${title}]]:\n\n${body}`,
      sources: [{ noteId: activeNote.id, title, excerpt: body.slice(0, 140), score: 10 }],
      skippedLockedCount,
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

  let candidates: Note[] = [];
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

  const queryTokens = normalizeTokens(query);
  const queryNorm = query
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();

  // Compute document frequency across candidate chunks for BM25-like IDF weighting
  interface ScoredChunk {
    noteId: string;
    title: string;
    chunk: string;
    tokens: string[];
    titleTokens: string[];
    updatedAt: number;
    score: number;
  }

  const allChunks: ScoredChunk[] = [];
  const df = new Map<string, number>();

  for (const n of candidates) {
    const title = n.title.trim() || 'Sem título';
    const text = extractNotePlainTextForAi(n);
    if (!text) continue;
    const titleTokens = normalizeTokens(title);
    const pieces = splitIntoChunks(text, 900);
    for (const chunk of pieces) {
      const tokens = normalizeTokens(chunk);
      const unique = new Set([...tokens, ...titleTokens]);
      for (const tok of unique) {
        df.set(tok, (df.get(tok) ?? 0) + 1);
      }
      allChunks.push({
        noteId: n.id,
        title,
        chunk,
        tokens,
        titleTokens,
        updatedAt: n.updatedAt || 0,
        score: 0,
      });
    }
  }

  if (allChunks.length === 0) {
    return { contextPrompt: '', sources: [], skippedLockedCount };
  }

  const totalDocs = allChunks.length;
  for (const item of allChunks) {
    let score = 0;
    if (queryTokens.length === 0) {
      // No specific terms (e.g. "resuma o projeto"): favor concise top chunks from each note
      score = 1 + (item.updatedAt > 0 ? 0.1 : 0);
    } else {
      const freq = new Map<string, number>();
      for (const t of item.tokens) freq.set(t, (freq.get(t) ?? 0) + 1);
      const titleSet = new Set(item.titleTokens);

      for (const qt of queryTokens) {
        const tf = freq.get(qt) ?? 0;
        const idf = Math.log(1 + (totalDocs - (df.get(qt) ?? 0) + 0.5) / ((df.get(qt) ?? 0) + 0.5));
        if (tf > 0) {
          score += ((tf * 2.2) / (tf + 1.2)) * idf;
        }
        if (titleSet.has(qt)) {
          score += 2.5 * Math.max(0.5, idf);
        }
      }
      if (queryNorm.length >= 4) {
        const normChunk = item.chunk
          .toLowerCase()
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '');
        if (normChunk.includes(queryNorm)) score += 3;
      }
    }
    if (activeNote && item.noteId === activeNote.id) {
      score += 0.6;
    }
    item.score = score;
  }

  allChunks.sort((a, b) => b.score - a.score || b.updatedAt - a.updatedAt);

  // Pick top chunks while diversifying across notes (at most 2 chunks per note unless few notes exist)
  const picked: ScoredChunk[] = [];
  const perNote = new Map<string, number>();
  let totalChars = 0;
  const perNoteCap = candidates.length <= 3 ? 4 : 2;

  for (const item of allChunks) {
    if (picked.length >= maxChunks) break;
    if (queryTokens.length > 0 && item.score <= 0 && picked.length >= 2) break;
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

/**
 * Parses flashcards generated by an LLM into clean, deduplicated drafts.
 * Accepts JSON arrays (bare or inside ```json fences) and falls back to Q/A or `::` lines.
 */
export function parseGeneratedFlashcards(raw: string): GeneratedFlashcardDraft[] {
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
  const candidateJson = fenceMatch ? fenceMatch[1].trim() : raw.trim();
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
