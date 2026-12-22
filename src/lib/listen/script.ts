/**
 * A chapter as something to be read aloud: which sentences, in which voice,
 * with how much silence between them. Offsets are those of the chapter's text
 * (`collectText`), the same ones the page, the search and the marks use.
 */
import { FACE_ATTR, SPACE_ATTR } from '../bookLook.ts';
import { isFootnoteLink } from '../bookFootnotes.ts';
import { blockOf, collectText } from '../epub.ts';
import { romanToNumber, sentences, speak, type SpeechLang, type Spoken } from './spoken.ts';

/** Who is speaking: the book, one of its characters, or a written message or letter. */
export type Part = 'narrator' | 'dialogue' | 'message';

/** One go of the voice: a sentence, or a few short ones. */
export interface Line {
  /** Where it is written in the chapter's text. */
  start: number;
  end: number;
  spoken: Spoken;
  part: Part;
  /** Silence after it, in ms. */
  pause: number;
  /** Lines of one paragraph share this; skipping goes from one to the next. */
  paragraph: number;
  heading: boolean;
}

/** A paragraph (or title, or cell) as the page lays it out. */
export interface Block {
  from: number;
  to: number;
  heading: boolean;
  /** Set in a second typeface: a text message, a letter, a sign. */
  message: boolean;
  /** The book leaves a gap before or after it: a change of scene. */
  apartBefore: boolean;
  apartAfter: boolean;
  /** Stretches nobody reads aloud. */
  cuts: Array<[number, number]>;
  /** Lines broken by hand. */
  gaps: number[];
}

const PAUSE = { paragraph: 320, reply: 240, heading: 900, scene: 1100, end: 1500 };
/** Short sentences in a row are said in one go, so "Não. Nunca. Jamais." keeps its rhythm. */
const SHORT = 40;
const MERGED = 140;

const LETTER = /[\p{L}\d]/u;

export function linesOf(text: string, blocks: readonly Block[], lang: SpeechLang, contrast: boolean): Line[] {
  const lines: Line[] = [];
  let paragraph = 0;
  let sender = '';
  let afterMessage = false;
  const rest = (ms: number) => {
    const last = lines[lines.length - 1];
    if (last) last.pause = Math.max(last.pause, ms);
  };
  for (const block of blocks) {
    const written = text.slice(block.from, block.to);
    if (!LETTER.test(written)) {
      // "* * *": nothing to say, but the silence is part of the book.
      if (written.trim()) rest(PAUSE.scene);
      continue;
    }
    const message = block.message && !block.heading;
    if (message && afterMessage) {
      // A gap between two messages is only how a chat looks.
      lines[lines.length - 1].pause = PAUSE.reply;
    } else if (block.apartBefore) {
      rest(PAUSE.scene);
    }
    const before = lines.length;
    const say = (from: number, to: number, part: Part) => {
      const spoken = speak(text, from, to, lang, block.cuts, block.gaps, block.heading);
      if (!LETTER.test(spoken.text)) return;
      lines.push({ start: from, end: to, spoken, part, pause: 0, paragraph, heading: block.heading });
    };
    const chapter = block.heading ? chapterNumber(written, lang) : '';
    let from = block.from;
    if (chapter) {
      const at = block.from + written.search(/\S/);
      const end = block.from + written.trimEnd().length;
      lines.push({
        start: at,
        end,
        spoken: { text: chapter, from: Array.from(chapter, () => at), to: Array.from(chapter, () => end) },
        part: 'narrator',
        pause: 0,
        paragraph,
        heading: true,
      });
    } else {
      if (message) {
        const name = /^\s*(\p{L}[\p{L}\d .'’-]{0,24}):\s+(?=\S)/u.exec(written);
        if (name) {
          from += name[0].length;
          // Said once, not at every message in a row.
          if (name[1] !== sender) say(block.from, from, 'narrator');
        }
        sender = name ? name[1] : '';
      }
      const parts: Array<[number, number, Part]> = !contrast
        ? [[from, block.to, 'narrator']]
        : message
          ? [[from, block.to, 'message']]
          : block.heading
            ? [[from, block.to, 'narrator']]
            : partsOf(text, from, block.to);
      for (const [a, b, part] of parts) for (const [x, y] of runs(text, a, b)) say(x, y, part);
    }
    if (!message) sender = '';
    if (lines.length === before) continue;
    paragraph++;
    afterMessage = message;
    const reply = lines[before].part === 'dialogue' || message;
    rest(block.apartAfter ? PAUSE.scene : block.heading ? PAUSE.heading : reply ? PAUSE.reply : PAUSE.paragraph);
  }
  rest(PAUSE.end);
  return lines;
}

/** A title that is only a number is said as one. */
function chapterNumber(written: string, lang: SpeechLang): string {
  const bare = written.trim().replace(/\.$/, '');
  const n = /^\d{1,3}$/.test(bare) ? Number(bare) : romanToNumber(bare);
  if (!n || lang === 'other') return '';
  return `${lang === 'en' ? 'Chapter' : 'Capítulo'} ${n}`;
}

/** Sentences, with short neighbours joined. */
function runs(text: string, from: number, to: number): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  for (const [a, b] of sentences(text, from, to)) {
    const last = out[out.length - 1];
    if (last && (last[1] - last[0] < SHORT || b - a < SHORT) && b - last[0] <= MERGED) last[1] = b;
    else out.push([a, b]);
  }
  return out;
}

/** Tells what a character says from what the book says about it. */
export function partsOf(text: string, from: number, to: number): Array<[number, number, Part]> {
  const written = text.slice(from, to);
  const opening = /^\s*([—–]|-(?=\s))\s*/u.exec(written);
  const out: Array<[number, number, Part]> = [];
  const add = (a: number, b: number, part: Part) => {
    // The comma of "— disse ela —, e saiu" belongs to neither.
    while (a < b && /[\s,;.:]/.test(text[a])) a++;
    while (b > a && /\s/.test(text[b - 1])) b--;
    if (a < b && LETTER.test(text.slice(a, b))) out.push([a, b, part]);
  };
  if (opening) {
    // "— Fala — disse ela. — Fala.": each dash hands the word over.
    let part: Part = 'dialogue';
    let start = from + opening[0].length;
    const dash = opening[1] === '-' ? /\s-+(?=[\s,.;:!?])/gu : /(?<=[\s.!?…,])[—–]+(?=[\s,.;:!?])/gu;
    const body = text.slice(start, to);
    const base = start;
    for (const m of body.matchAll(dash)) {
      add(start, base + m.index, part);
      start = base + m.index + m[0].length;
      part = part === 'dialogue' ? 'narrator' : 'dialogue';
    }
    add(start, to, part);
    return out;
  }
  let start = from;
  for (const m of written.matchAll(/“([^“”]+)”|«([^«»]+)»|"([^"]+)"/gu)) {
    const said = m[1] ?? m[2] ?? m[3] ?? '';
    const at = from + m.index;
    const after = text.slice(at + m[0].length, to);
    const before = text.slice(from, at).trimEnd();
    // A quoted word is not somebody talking: speech ends in punctuation, inside or right after.
    const ends = /[.,!?…—–-]$/.test(said.trim()) || /^,/.test(after);
    const opens = before === '' || /[.,:;!?…—–”»"]$/.test(before);
    if (!ends || !opens) continue;
    add(start, at, 'narrator');
    add(at + 1, at + m[0].length - 1, 'dialogue');
    start = at + m[0].length;
  }
  add(start, to, 'narrator');
  return out;
}

const NOTE_BODY = '[role~="doc-footnote"], [role~="doc-endnote"], [role~="doc-endnotes"]';
const NOTE_TYPE = /\b(?:footnotes?|endnotes?|rearnotes?|pagebreak)\b/;
const typeOf = (el: Element) =>
  el.getAttribute('epub:type') ?? el.getAttributeNS('http://www.idpf.org/2007/ops', 'type') ?? '';

/** Reads the paragraphs of a chapter that is laid out (`noteBookStyling` has marked it). */
export function blocksOf(doc: Document): { text: string; blocks: Block[] } {
  const { text, nodes, starts } = collectText(doc.body);
  const silent = new Map<Element, boolean>();
  /** Not for the ear: hidden, a footnote's number or body, a printed page's number. */
  const isSilent = (el: Element | null): boolean => {
    if (!el || el === doc.body) return false;
    const known = silent.get(el);
    if (known !== undefined) return known;
    const off =
      isSilent(el.parentElement) ||
      el.localName === 'rt' ||
      el.localName === 'rp' ||
      el.matches(NOTE_BODY) ||
      el.getAttribute('role') === 'doc-pagebreak' ||
      NOTE_TYPE.test(typeOf(el)) ||
      (el.localName === 'a' && isFootnoteLink(el)) ||
      (el.localName === 'sup' && /^[\s\d*†‡[\]()]+$/.test(el.textContent ?? '')) ||
      el.checkVisibility?.({ visibilityProperty: true }) === false;
    silent.set(el, off);
    return off;
  };

  const blocks: Block[] = [];
  const marked = (el: Element | null, attr: string) => Boolean(el?.closest(`[${attr}]`));
  let owner: Element | null = null;
  let current: Block | null = null;
  nodes.forEach((node, i) => {
    const from = starts[i];
    const to = from + (node.nodeValue ?? '').length;
    const block = blockOf(node);
    if (!current || block !== owner) {
      owner = block;
      const space = block?.closest(`[${SPACE_ATTR}]`)?.getAttribute(SPACE_ATTR) ?? '';
      const name = block?.localName ?? '';
      current = {
        from,
        to,
        heading: /^h[1-6]$/.test(name) || Boolean(block?.closest('h1, h2, h3, h4, h5, h6')),
        message: true,
        apartBefore: space.includes('before'),
        apartAfter: space.includes('after'),
        cuts: [],
        gaps: [],
      };
      blocks.push(current);
    }
    current.to = to;
    if ((node.nodeValue ?? '').trim()) {
      if (!marked(node.parentElement, FACE_ATTR)) current.message = false;
      if (isSilent(node.parentElement)) current.cuts.push([from, to]);
    }
  });

  // What stands between paragraphs without being text.
  let next = 0;
  let b = 0;
  for (const el of Array.from(doc.body.querySelectorAll('hr, br'))) {
    // Both lists run in the order of the page.
    while (next < nodes.length && !(el.compareDocumentPosition(nodes[next]) & Node.DOCUMENT_POSITION_FOLLOWING)) next++;
    if (next === nodes.length) break;
    const at = starts[next];
    while (b < blocks.length && blocks[b].to <= at) b++;
    const block = blocks[b];
    if (!block || at < block.from) continue;
    if (el.localName === 'hr') block.apartBefore = true;
    else if (at > block.from) block.gaps.push(at);
  }

  // Titles that are only styled as such: the first words of a file, set apart and unpunctuated.
  let seen = 0;
  for (const block of blocks) {
    const written = text.slice(block.from, block.to).trim();
    if (!LETTER.test(written)) continue;
    if (++seen > 3) break;
    if (!block.heading && !block.message && written.length <= 80 && !/[.!?…:;,”"»]$/.test(written)) block.heading = true;
    else if (!block.heading) break;
  }
  return { text, blocks };
}

/** Pages a listener skips past: the copyright notice, a printed table of contents. */
export function isFrontMatter(doc: Document, text: string): boolean {
  const words = text.trim();
  if (words.length > 6000) return false;
  if (/\bISBN\b/.test(words) || /(?:todos os direitos reservados|all rights reserved)/i.test(words)) return true;
  if (words.length < 120) return false;
  let linked = 0;
  for (const a of Array.from(doc.body.querySelectorAll('a'))) linked += (a.textContent ?? '').trim().length;
  return linked > words.replace(/\s+/g, ' ').length * 0.6;
}
