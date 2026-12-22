/**
 * Finding words in a book the way people type them: without minding accents,
 * capitals or where the file happened to break its lines.
 */

const ACCENTS = /[\u0300-\u036f]/g;

/**
 * Lower case, no accents, every white space a plain space. One character in,
 * one character out, so an offset in the result is an offset in the text.
 */
export function foldText(text: string): string {
  return text
    .replace(/[^\u0000-\u007f]/g, (ch) => {
      const plain = ch.normalize('NFD').replace(ACCENTS, '').toLowerCase();
      return plain.length === ch.length ? plain : ch;
    })
    .replace(/\s/g, ' ')
    .toLowerCase();
}

/** Every place `query` appears in `text`, up to `limit`. */
export function findInText(text: string, query: string, limit = Infinity): Array<{ at: number; length: number }> {
  const words = foldText(query).trim().split(/ +/).filter(Boolean);
  if (words.length === 0) return [];
  // A phrase may cross a line break and its indentation inside the file.
  const pattern = new RegExp(words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join(' +'), 'g');
  const hay = foldText(text);
  const out: Array<{ at: number; length: number }> = [];
  for (let m = pattern.exec(hay); m && out.length < limit; m = pattern.exec(hay)) {
    out.push({ at: m.index, length: m[0].length });
  }
  return out;
}
