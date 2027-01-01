// Lines that a click in the empty space under the text opens, for the Markdown text. They show as lines at
// once, and are the note's only when something is written in them: a click that came to nothing changes nothing.

/**
 * What to keep, and what goes on as opened lines only, after an edit that gave `value`, with its caret at
 * `caret`. Before it the field had the text of the note, `kept`, and the `opened` lines under it.
 */
export function settleOpenedLines(value: string, caret: number, kept: string, opened: string): { kept: string; opened: string } {
  if (!opened) return { kept: value, opened: '' };
  // Only the opened lines changed, and are still empty.
  if (value.startsWith(kept) && /^\n*$/.test(value.slice(kept.length))) return { kept, opened: value.slice(kept.length) };
  // It was written above them.
  const end = value.length - opened.length;
  if (value.endsWith(opened) && caret <= end) return { kept: value.slice(0, end), opened };
  return { kept: value, opened: '' };
}
