/** What changed between two versions of a line, found from the text alone. */
export interface TextChange {
  /** Where the change starts. */
  at: number;
  removed: string;
  inserted: string;
}

/**
 * Compares a line before and after an edit. The caret sits at the end of what
 * was just typed, and that settles the cases the text cannot: in "aa", which
 * "a" is the new one?
 *
 * Working from the text, and not from the key, is what makes this hold for
 * accents, the spell checker and Android keyboards, which rewrite whole words.
 */
export function textChange(before: string, after: string, caret: number): TextChange | null {
  if (before === after) return null;
  const shortest = Math.min(before.length, after.length);
  const tail = Math.max(0, Math.min(shortest, after.length - caret));
  let suffix = 0;
  while (suffix < tail && before[before.length - 1 - suffix] === after[after.length - 1 - suffix]) suffix++;
  let prefix = 0;
  while (prefix < shortest - suffix && before[prefix] === after[prefix]) prefix++;
  // A word written again up to the caret: what it ends with, before and after, did not change.
  while (prefix < shortest - suffix && before[before.length - 1 - suffix] === after[after.length - 1 - suffix]) suffix++;
  // An accent or an emoji is several units long: never cut one in half.
  while (prefix > 0 && isLowSurrogate(after, prefix)) prefix--;
  while (suffix > 0 && isLowSurrogate(after, after.length - suffix)) suffix--;
  return {
    at: prefix,
    removed: before.slice(prefix, before.length - suffix),
    inserted: after.slice(prefix, after.length - suffix),
  };
}

function isLowSurrogate(text: string, at: number): boolean {
  const unit = text.charCodeAt(at);
  return unit >= 0xdc00 && unit <= 0xdfff;
}

/** Where a character that was at `offset` is after the change; null if it is gone. */
export function follow(offset: number, change: TextChange): number | null {
  if (offset < change.at) return offset;
  if (offset < change.at + change.removed.length) return null;
  return offset + change.inserted.length - change.removed.length;
}

/** The characters as people see them, each with its place in the text. */
export function characters(text: string, from = 0): { text: string; at: number }[] {
  const parts =
    typeof Intl !== 'undefined' && 'Segmenter' in Intl
      ? Array.from(new Intl.Segmenter('pt-BR', { granularity: 'grapheme' }).segment(text), (part) => part.segment)
      : Array.from(text);
  let at = from;
  return parts.map((part) => {
    const character = { text: part, at };
    at += part.length;
    return character;
  });
}
