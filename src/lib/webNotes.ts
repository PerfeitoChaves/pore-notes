/**
 * Ponte entre o navegador integrado e as notas.
 *
 * - Liga páginas a notas pelo link que aparece no texto da nota (nada de
 *   campo novo no banco: se a nota cita a URL, ela é "nota desta página").
 * - Lê a lista "Ler depois" (tarefas Markdown com link).
 * - Guarda os destaques (highlights) feitos nas páginas.
 */
import type { Note } from '../types/note';

export const INBOX_NOTE_TITLE = 'Inbox';
export const READ_LATER_NOTE_TITLE = 'Ler depois';

/** O que o navegador precisa do app de notas. Criado no App.tsx. */
export interface BrowserNotesBridge {
  notes: Note[];
  appendToNote: (noteId: string, markdown: string) => void;
  updateNoteContent: (noteId: string, content: string) => void;
  /** Cria a nota sem sair do navegador. Devolve o id (ou null em modo leitura). */
  createNoteQuietly: (title: string, content: string, icon?: string) => string | null;
  /** Acrescenta na nota com esse título (cria se não existir). */
  appendToNamedNote: (title: string, markdown: string, icon?: string) => void;
  openNote: (noteId: string) => void;
  openBeside: (noteId: string) => void;
}

const TRACKING_PARAM = /^(utm_[a-z]+|fbclid|gclid|mc_cid|mc_eid|ref_src|si)$/i;

/**
 * Chave estável de uma URL para comparar "é a mesma página?".
 * Ignora protocolo, www, #âncora, barra final e parâmetros de rastreio.
 */
export function pageKeyFromUrl(raw: string): string {
  try {
    const u = new URL(raw.trim());
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return '';
    const host = u.hostname.toLowerCase().replace(/^www\./, '');
    const path = u.pathname.replace(/\/+$/, '') || '';
    const params = [...u.searchParams.entries()]
      .filter(([k]) => !TRACKING_PARAM.test(k))
      .sort(([a], [b]) => a.localeCompare(b));
    const search = params.length ? `?${new URLSearchParams(params).toString()}` : '';
    return `${host}${path}${search}`;
  } catch {
    return '';
  }
}

const URL_IN_TEXT = /https?:\/\/[^\s)<>\]"'`]+/g;

/** Notas comuns (não bloqueadas, não-navegador) onde dá pra escrever. */
export function isWritableTextNote(note: Note): boolean {
  if (note.lock || note.lockedEdit || note.trashedAt || note.archived) return false;
  return (note.pageType ?? 'note') === 'note';
}

/** Notas que citam a página atual, mais recentes primeiro. */
export function findNotesForPage(notes: Note[], url: string): Note[] {
  const key = pageKeyFromUrl(url);
  if (!key) return [];
  const host = key.split(/[/?]/)[0];
  return notes
    .filter((n) => {
      if (n.lock || n.trashedAt) return false;
      if ((n.pageType ?? 'note') === 'browser') return false;
      // Atalho barato antes de rodar a regex em todas as notas.
      if (!n.content.toLowerCase().includes(host)) return false;
      const found = n.content.match(URL_IN_TEXT);
      return Boolean(found?.some((u) => pageKeyFromUrl(u) === key));
    })
    .sort((a, b) => b.updatedAt - a.updatedAt);
}

export function escapeLinkText(text: string): string {
  return text.replace(/[[\]]/g, '').replace(/\s+/g, ' ').trim();
}

export function sourceLine(title: string, url: string): string {
  return `> Fonte: [${escapeLinkText(title) || url}](${url})`;
}

/** Transforma um trecho em citação Markdown, linha a linha. */
export function quoteBlock(text: string, highlight = false): string {
  const lines = text
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0) return '';
  return lines.map((l) => `> ${highlight ? `==${l}==` : l}`).join('\n');
}

export interface ReadLaterItem {
  title: string;
  url: string;
  done: boolean;
}

const READ_LATER_LINE = /^\s*[-*]\s+\[( |x|X)\]\s+\[([^\]]*)\]\((https?:[^)\s]+)\)/;

export function parseReadLater(content: string): ReadLaterItem[] {
  const items: ReadLaterItem[] = [];
  for (const line of content.split('\n')) {
    const m = READ_LATER_LINE.exec(line);
    if (!m) continue;
    items.push({ done: m[1] !== ' ', title: m[2].trim() || m[3], url: m[3] });
  }
  return items;
}

export function readLaterLine(title: string, url: string): string {
  return `- [ ] [${escapeLinkText(title) || url}](${url})`;
}

export function findNamedNote(notes: Note[], title: string): Note | undefined {
  const wanted = title.trim().toLowerCase();
  return notes.find((n) => isWritableTextNote(n) && n.title.trim().toLowerCase() === wanted);
}

/* ───────────── Destaques (highlights) ───────────── */

export interface WebHighlight {
  id: string;
  pageKey: string;
  url: string;
  text: string;
  createdAt: number;
}

const HIGHLIGHTS_KEY = 'pore_web_highlights_v1';
const MAX_HIGHLIGHTS = 2000;
const highlightListeners = new Set<(list: WebHighlight[]) => void>();
let cachedHighlights: WebHighlight[] | null = null;

function loadHighlights(): WebHighlight[] {
  if (cachedHighlights) return cachedHighlights;
  try {
    const raw = localStorage.getItem(HIGHLIGHTS_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    cachedHighlights = Array.isArray(parsed)
      ? parsed.filter(
          (h): h is WebHighlight =>
            Boolean(h) &&
            typeof h.id === 'string' &&
            typeof h.pageKey === 'string' &&
            typeof h.text === 'string' &&
            typeof h.url === 'string',
        )
      : [];
  } catch {
    cachedHighlights = [];
  }
  return cachedHighlights;
}

function saveHighlights(next: WebHighlight[]): void {
  cachedHighlights = next;
  try {
    localStorage.setItem(HIGHLIGHTS_KEY, JSON.stringify(next));
  } catch {
    // armazenamento cheio/bloqueado: mantém em memória nesta sessão
  }
  highlightListeners.forEach((cb) => cb(next));
}

export function getHighlights(): WebHighlight[] {
  return loadHighlights();
}

export function highlightsForPage(url: string, list = loadHighlights()): WebHighlight[] {
  const key = pageKeyFromUrl(url);
  return key ? list.filter((h) => h.pageKey === key) : [];
}

export function addHighlight(url: string, text: string): WebHighlight | null {
  const pageKey = pageKeyFromUrl(url);
  const clean = text.replace(/\s+/g, ' ').trim().slice(0, 2000);
  if (!pageKey || clean.length < 2) return null;
  const list = loadHighlights();
  if (list.some((h) => h.pageKey === pageKey && h.text === clean)) return null;
  const item: WebHighlight = {
    id: `hl_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
    pageKey,
    url,
    text: clean,
    createdAt: Date.now(),
  };
  saveHighlights([...list, item].slice(-MAX_HIGHLIGHTS));
  return item;
}

export function removeHighlight(id: string): void {
  saveHighlights(loadHighlights().filter((h) => h.id !== id));
}

export function subscribeHighlights(cb: (list: WebHighlight[]) => void): () => void {
  highlightListeners.add(cb);
  return () => {
    highlightListeners.delete(cb);
  };
}
