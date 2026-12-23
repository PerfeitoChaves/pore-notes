/**
 * From how a sentence is written to how it is said: "o sr. Lima, séc. XIX"
 * becomes "o senhor Lima, século 19". Every character said remembers the
 * stretch of the book it came from, so the page can follow the voice.
 */

/** Something to say, tied to the text it was written as. */
export interface Spoken {
  text: string;
  /** For each character of `text`, where what it stands for begins and ends in the source. */
  from: number[];
  to: number[];
}

export type SpeechLang = 'pt' | 'en' | 'es' | 'other';

export function speechLang(language: string): SpeechLang {
  const code = language.trim().slice(0, 2).toLowerCase();
  return code === 'pt' || code === 'en' || code === 'es' ? code : 'other';
}

const ROMAN = /^M{0,3}(?:CM|CD|D?C{0,3})(?:XC|XL|L?X{0,3})(?:IX|IV|V?I{0,3})$/;
const ROMAN_VALUE: Record<string, number> = { I: 1, V: 5, X: 10, L: 50, C: 100, D: 500, M: 1000 };

/** The number a roman numeral stands for, or 0 when it is not one. */
export function romanToNumber(numeral: string): number {
  if (!numeral || !ROMAN.test(numeral)) return 0;
  let total = 0;
  for (let i = 0; i < numeral.length; i++) {
    const value = ROMAN_VALUE[numeral[i]];
    total += value < (ROMAN_VALUE[numeral[i + 1]] ?? 0) ? -value : value;
  }
  return total;
}

const ORDINALS = ['', 'primeir', 'segund', 'terceir', 'quart', 'quint', 'sext', 'sétim', 'oitav', 'non', 'décim'];

type Rule = [RegExp, (m: RegExpExecArray) => string | null];

const word = (written: string, said: string): Rule => [new RegExp(`(?<![\\p{L}\\d.])${written}`, 'gu'), () => said];
/** An abbreviation that starts a sentence, or a name, is said the same. */
const short = (written: string, said: string): Rule => word(`(?:${written}|${written[0].toUpperCase()}${written.slice(1)})`, said);

const isHerName = (name: string) => /a$/i.test(name);

/** What a person would say for what is on the page. The first rule to claim a stretch keeps it. */
const RULES: Record<Exclude<SpeechLang, 'other'>, Rule[]> = {
  pt: [
    short('srta\\.', 'senhorita'),
    short('sras\\.', 'senhoras'),
    short('srs\\.', 'senhores'),
    short('sra\\.', 'senhora'),
    short('sr\\.', 'senhor'),
    short('dra\\.', 'doutora'),
    short('dr\\.', 'doutor'),
    short('prof(?:\\.ª|a\\.)', 'professora'),
    short('prof\\.', 'professor'),
    short('p\\. ?ex\\.', 'por exemplo'),
    short('págs?\\.', 'página'),
    short('cap\\.(?= ?[\\dIVXLC])', 'capítulo'),
    short('vol\\.(?= ?[\\dIVXLC])', 'volume'),
    short('av\\.(?= \\p{Lu})', 'avenida'),
    short('gen\\.(?= \\p{Lu})', 'general'),
    short('cel\\.(?= \\p{Lu})', 'coronel'),
    short('cap\\.(?= \\p{Lu})', 'capitão'),
    short('ten\\.(?= \\p{Lu})', 'tenente'),
    word('a\\. ?C\\.', 'antes de Cristo'),
    word('d\\. ?C\\.', 'depois de Cristo'),
    [/(?<![\p{L}\d])n(?:\.?[º°]|\.o)(?= ?\d)/giu, () => 'número'],
    [/(?<![\p{L}\d.])D\.(?= (\p{Lu}\p{L}+))/gu, (m) => (isHerName(m[1]) ? 'dona' : 'dom')],
    [
      /(?<!\p{L})((?:cap[ií]tulo|parte|livro|volume|tomo|ato|cena|canto|s[eé]culos?|s[eé]cs?\.) )([IVXLCDM]+)(?![\p{L}\d])/giu,
      (m) => {
        const n = romanToNumber(m[2]);
        const noun = /^s[eé]cs?\.$/i.test(m[1].trim()) ? 'século ' : m[1];
        return n ? `${noun}${n}` : null;
      },
    ],
    [
      // Kings and popes: "Pedro II" is "Pedro segundo", "Luís XIV" is "Luís 14".
      /(?<!\p{L})(\p{Lu}\p{Ll}+) ([IVX]+)(?![\p{L}\d'’-])/gu,
      (m) => {
        const n = romanToNumber(m[2]);
        if (!n) return null;
        return `${m[1]} ${n <= 10 ? `${ORDINALS[n]}${isHerName(m[1]) ? 'a' : 'o'}` : n}`;
      },
    ],
    // What people type to each other; in a book it is only ever that.
    short('vcs(?!\\p{L})', 'vocês'),
    short('vc(?!\\p{L})', 'você'),
    word('d(?= (?:vcs?|vocês?)(?!\\p{L}))', 'de'),
    short('tbm(?!\\p{L})', 'também'),
    short('tb(?!\\p{L})', 'também'),
    short('pq(?!\\p{L})', 'porque'),
    short('mto(?!\\p{L})', 'muito'),
    short('mt(?!\\p{L})', 'muito'),
    short('qdo(?!\\p{L})', 'quando'),
    short('qnd(?!\\p{L})', 'quando'),
    short('msm(?!\\p{L})', 'mesmo'),
    short('dps(?!\\p{L})', 'depois'),
    short('blz(?!\\p{L})', 'beleza'),
    short('obg(?!\\p{L})', 'obrigado'),
    short('hj(?!\\p{L})', 'hoje'),
    short('gst(?!\\p{L})', 'gosto'),
    [/(?<!\p{L})[kK]{3,}(?!\p{L})/gu, () => 'ha ha ha'],
  ],
  en: [
    word('Mrs\\.', 'Missus'),
    word('Mr\\.', 'Mister'),
    word('Ms\\.', 'Miss'),
    word('Dr\\.', 'Doctor'),
    word('St\\.(?= \\p{Lu})', 'Saint'),
    word('No\\.(?= ?\\d)', 'number'),
    [
      /(?<!\p{L})((?:chapter|part|book|volume|act|scene) )([IVXLCDM]+)(?![\p{L}\d])/giu,
      (m) => {
        const n = romanToNumber(m[2]);
        return n ? `${m[1]}${n}` : null;
      },
    ],
  ],
  es: [
    short('srta\\.', 'señorita'),
    short('sra\\.', 'señora'),
    short('sr\\.', 'señor'),
    short('dra\\.', 'doctora'),
    short('dr\\.', 'doctor'),
    word('Uds\\.', 'ustedes'),
    word('Ud\\.', 'usted'),
    [
      /(?<!\p{L})((?:cap[ií]tulo|parte|libro|volumen|tomo|acto|siglo) )([IVXLCDM]+)(?![\p{L}\d])/giu,
      (m) => {
        const n = romanToNumber(m[2]);
        return n ? `${m[1]}${n}` : null;
      },
    ],
  ],
};

/** Words that end in a period without ending the sentence. */
const SHORT_WORDS = new Set(
  ('sr sra srs sras srta dr dra drs prof profa eng arq av pág págs pag cap caps vol vols ed séc sec art fig ex obs tel ' +
    'gen cel ten sgt cap maj alm mr mrs ms st jr no nº vs etc ud uds pe fr ir exmo exma ilmo ilma gov dep sen min')
    .split(' '),
);

/** Same, but only with something after that they belong to: "etc." often does end a sentence. */
const ENDS_ALSO = new Set(['etc', 'jr', 'ed', 'ex', 'no']);

const TERMINATOR = /([.!?…]+)(["'”’»)\]]*)(\s+|$)/gu;
/** Longer than this without a full stop, a voice runs out of breath (and some engines out of time). */
const LONG = 280;

/** Cuts a stretch of text into sentences: `[from, to]` pairs, white space left out. */
export function sentences(text: string, from = 0, to = text.length): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  const add = (a: number, b: number) => {
    while (a < b && /\s/.test(text[a])) a++;
    while (b > a && /\s/.test(text[b - 1])) b--;
    if (a >= b) return;
    while (b - a > LONG) {
      const cut = breathAt(text, a, b);
      if (cut <= a) break;
      out.push([a, cut]);
      a = cut;
      while (a < b && /\s/.test(text[a])) a++;
    }
    out.push([a, b]);
  };
  let start = from;
  const stretch = text.slice(from, to);
  TERMINATOR.lastIndex = 0;
  for (let m = TERMINATOR.exec(stretch); m; m = TERMINATOR.exec(stretch)) {
    const mark = from + m.index;
    const after = from + TERMINATOR.lastIndex;
    if (after < to) {
      const nextChar = text.slice(after, to).replace(/^["'“‘«([¿¡—–-]+\s*/u, '')[0] ?? '';
      // "Quê?! disse", "bem... talvez": the sentence goes on.
      if (/\p{Ll}/u.test(nextChar)) continue;
      if (m[1] === '.') {
        const last = /([\p{L}º]+)$/u.exec(text.slice(start, mark))?.[1] ?? '';
        const lower = last.toLowerCase();
        if (/^\p{Lu}$/u.test(last) || (SHORT_WORDS.has(lower) && !ENDS_ALSO.has(lower))) continue;
      }
    }
    add(start, mark + m[1].length + m[2].length);
    start = after;
  }
  add(start, to);
  return out;
}

/** The best place to breathe in a sentence too long to say in one go. */
function breathAt(text: string, from: number, to: number): number {
  const window = text.slice(from, Math.min(to, from + LONG));
  for (const mark of [/[;:]\s/gu, /[,—–]\s/gu, /\s/gu]) {
    let best = 0;
    for (const m of window.matchAll(mark)) if (m.index > LONG * 0.35) best = m.index + 1;
    if (best) return from + best;
  }
  return 0;
}

const SHOUTED = /(?<![\p{L}\d.])\p{Lu}{4,}(?![\p{L}\d])/gu;
const SHOUTED_TITLE = /(?<![\p{L}\d.])\p{Lu}{2,}(?![\p{L}\d])/gu;

/**
 * Says `source[from, to)`. `cuts` are stretches never said (a footnote's
 * number), `gaps` are spots where the page breaks the line without a space.
 */
export function speak(
  source: string,
  from: number,
  to: number,
  lang: SpeechLang,
  cuts: ReadonlyArray<readonly [number, number]> = [],
  gaps: readonly number[] = [],
  heading = false,
): Spoken {
  const piece = source.slice(from, to);
  const swaps: Array<{ from: number; to: number; said: string }> = cuts
    .filter(([a, b]) => b > from && a < to)
    .map(([a, b]) => ({ from: Math.max(a, from), to: Math.min(b, to), said: '' }));
  const free = (a: number, b: number) => swaps.every((s) => b <= s.from || a >= s.to);
  const claim = (pattern: RegExp, say: (m: RegExpExecArray) => string | null) => {
    pattern.lastIndex = 0;
    for (let m = pattern.exec(piece); m; m = pattern.exec(piece)) {
      if (m[0] === '') {
        pattern.lastIndex++;
        continue;
      }
      const a = from + m.index;
      const b = a + m[0].length;
      const said = free(a, b) ? say(m) : null;
      if (said !== null) swaps.push({ from: a, to: b, said });
    }
  };
  if (lang !== 'other') for (const [pattern, say] of RULES[lang]) claim(pattern, say);
  claim(/(?:https?:\/\/|www\.)\S+/giu, () => 'link');
  claim(/(?<=\d) ?[–—] ?(?=\d)/gu, () => (lang === 'en' ? ' to ' : ' a '));
  claim(/(?<=[\p{L}\d"”’»)])\s*[—–]+\s*(?=[\p{L}\d"“‘«(])/gu, () => ', ');
  claim(/\s*[—–]+\s*/gu, () => ' ');
  // SHOUTED words come out letter by letter in some voices. Short ones may really be initials.
  claim(heading ? SHOUTED_TITLE : SHOUTED, (m) =>
    /[AEIOUÁÉÍÓÚÂÊÔÃÕÀ]/u.test(m[0]) && !romanToNumber(m[0]) ? m[0].toLowerCase() : null,
  );
  claim(/\p{Extended_Pictographic}(?:[\uFE0F\u200D\u{1F3FB}-\u{1F3FF}]|\p{Extended_Pictographic})*/gu, () => ' ');
  claim(/[*_~#|<>^\\•·■□▪●○◆◇★☆⁂]+/gu, () => ' ');
  swaps.sort((a, b) => a.from - b.from);

  const out: Spoken = { text: '', from: [], to: [] };
  const say = (said: string, a: number, b: number) => {
    for (const char of said) {
      if (/\s/.test(char) && (out.text === '' || out.text.endsWith(' '))) continue;
      out.text += /\s/.test(char) ? ' ' : char;
      for (let i = 0; i < char.length; i++) {
        out.from.push(a);
        out.to.push(b);
      }
    }
  };
  let next = 0;
  for (let i = from; i < to; ) {
    if (gaps.includes(i) && i > from) {
      // Two lines of a verse or a title: a breath, unless the line was only cut to fit.
      const breath = /[\p{L}\d]$/u.test(out.text) && /^\s*["“‘«]?[\p{Lu}\d]/u.test(source.slice(i, to));
      say(breath ? ', ' : ' ', i, i);
    }
    const swap = swaps[next];
    if (swap && swap.from <= i) {
      next++;
      if (swap.to <= i) continue;
      say(swap.said, swap.from, swap.to);
      i = swap.to;
      continue;
    }
    const code = source.codePointAt(i) ?? 0;
    const char = String.fromCodePoint(code);
    // Soft hyphens and zero-width marks are for the page, not for the ear.
    if (!/[\u00AD\u200B-\u200D\u2060\uFEFF]/u.test(char)) say(char, i, i + char.length);
    i += char.length;
  }
  while (out.text.endsWith(' ')) {
    out.text = out.text.slice(0, -1);
    out.from.pop();
    out.to.pop();
  }
  return out;
}

/** Where in the book a stretch of what is said was written. Engines may also tell of one past the end, where there is nothing. */
export function sourceRange(spoken: Spoken, from: number, to: number): [number, number] | null {
  const a = Math.max(0, from);
  const b = Math.min(spoken.text.length, to) - 1;
  return b < a ? null : [spoken.from[a], Math.max(spoken.to[b], spoken.to[a])];
}
