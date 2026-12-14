/**
 * How books connect to the rest of the workspace: passages sent to a reading
 * note (with a link back to the book), study cards made from a passage, and
 * the "reading now" summary shown in My Day and the command palette.
 */

import type { BookMark } from './bookAnnotations.ts';
import { bookProgress, estimateSecondsLeft, parseBookData } from './bookData.ts';

/** `[[Title]]` for a page title, or '' when the title cannot be linked. */
export function wikiLinkTo(title: string): string {
  const clean = title.replace(/[[\]\n]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120);
  return clean ? `[[${clean}]]` : '';
}

/** The first line of a reading note: where it comes from. */
export function readingNoteIntro(bookPageTitle: string, author: string): string {
  const link = wikiLinkTo(bookPageTitle);
  const by = author.trim() ? ` — ${author.trim()}` : '';
  return link ? `Notas de leitura de ${link}${by}.` : 'Notas de leitura.';
}

/**
 * A passage as Markdown for a reading note: the quote as a block quote, its
 * source (chapter and a link back to the book) and the reader's own note.
 */
export function passageToMarkdown(
  passage: Pick<BookMark, 'quote' | 'note' | 'chapter' | 'favorite'>,
  bookPageTitle: string,
): string {
  const quote = passage.quote
    .replace(/\r\n/g, '\n')
    .split(/\n+/)
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
  if (quote.length === 0) return '';
  const source = [passage.chapter.trim() ? `_${passage.chapter.trim()}_` : '', wikiLinkTo(bookPageTitle)]
    .filter(Boolean)
    .join(' · ');
  const lines = quote.map((line, i) => `> ${line}${i === quote.length - 1 && passage.favorite ? ' ⭐' : ''}`);
  if (source) lines.push('>', `> — ${source}`);
  const note = passage.note.trim();
  return note ? `${lines.join('\n')}\n\n${note}` : lines.join('\n');
}

const SENTENCE_END = /[.!?…]["'”’)\]]*\s/g;
const MAX_CLOZE_ANSWER = 120;
const MAX_CLOZE_LINE = 420;

/**
 * A fill-in-the-blank study card from a selection: the sentence around it,
 * with the selected words hidden (`||words||`), the syntax the study system
 * collects from notes. Null when the selection cannot make a card (empty,
 * across paragraphs, or too long).
 */
export function buildClozeLine(text: string, start: number, end: number): string | null {
  const s = Math.max(0, Math.min(start, end));
  const e = Math.min(text.length, Math.max(start, end));
  const answer = text.slice(s, e).replace(/\s+/g, ' ').trim();
  if (!answer || answer.length > MAX_CLOZE_ANSWER || /\n/.test(text.slice(s, e))) return null;

  // The paragraph around the selection, then the sentence inside it.
  const paraStart = text.lastIndexOf('\n', s - 1) + 1;
  const nl = text.indexOf('\n', e);
  const paraEnd = nl < 0 ? text.length : nl;
  const para = text.slice(paraStart, paraEnd);
  const relS = s - paraStart;
  const relE = e - paraStart;
  let from = 0;
  let to = para.length;
  SENTENCE_END.lastIndex = 0;
  for (let m = SENTENCE_END.exec(para); m; m = SENTENCE_END.exec(para)) {
    const after = m.index + m[0].length;
    if (after <= relS) from = after;
    else if (m.index + 1 >= relE) {
      to = m.index + m[0].trimEnd().length;
      break;
    }
  }
  // Very long sentences: keep a window around the answer.
  let cutStart = false;
  let cutEnd = false;
  if (to - from > MAX_CLOZE_LINE) {
    const room = Math.max(0, MAX_CLOZE_LINE - (relE - relS));
    const newFrom = Math.max(from, relS - Math.floor(room / 2));
    const newTo = Math.min(to, relE + Math.ceil(room / 2));
    cutStart = newFrom > from;
    cutEnd = newTo < to;
    from = newFrom;
    to = newTo;
  }
  const clean = (t: string) => t.replace(/\|/g, '¦').replace(/\s+/g, ' ');
  const before = clean(para.slice(from, relS)).trimStart();
  const after = clean(para.slice(relE, to)).trimEnd();
  const line = `${cutStart ? '… ' : ''}${before}||${clean(answer)}||${after}${cutEnd ? ' …' : ''}`.trim();
  // A line starting with these would read as a list item, table or callout.
  return line.replace(/^([-*+>:#]|\d+\.)\s+/, '');
}

export interface ReadingNowItem {
  noteId: string;
  /** The book page's title (what links point to). */
  title: string;
  author: string;
  coverSrc: string;
  /** Share read, 0 … 1. */
  progress: number;
  secondsLeft: number | null;
  lastReadAt: number;
}

/**
 * Books started and not finished, most recently read first. Pages whose
 * content cannot be read (locked) are left out by the caller.
 */
export function listReadingNow(
  pages: Array<{ id: string; title: string; content: string }>,
  limit = 5,
): ReadingNowItem[] {
  const out: ReadingNowItem[] = [];
  for (const page of pages) {
    const data = parseBookData(page.content);
    if (!data.src || !data.stats.lastReadAt) continue;
    const spineCount = data.spineWeights.length;
    const progress = bookProgress(data.spineWeights, spineCount, data.location);
    if (data.stats.finishedAt || progress >= 0.995) continue;
    const total = data.spineWeights.reduce((a, b) => a + Math.max(0, b), 0);
    out.push({
      noteId: page.id,
      title: page.title.trim() || data.title || 'Livro',
      author: data.author,
      coverSrc: data.coverSrc,
      progress,
      secondsLeft: estimateSecondsLeft(data.stats, total * (1 - progress)),
      lastReadAt: data.stats.lastReadAt,
    });
  }
  return out.sort((a, b) => b.lastReadAt - a.lastReadAt).slice(0, limit);
}
