/**
 * An answer as it goes into a page. Some models think aloud first, inside <think>, and some wrap all of it in a
 * ```markdown block, which would show there as code.
 */
export function answerText(raw: string): string {
  const text = raw.replace(/^\s*<think>[\s\S]*?(<\/think>|$)/, '').trim();
  const [first, ...lines] = text.split('\n');
  if (!/^```(markdown|md)\s*$/i.test(first)) return text;
  let inCode = false;
  for (const [i, line] of lines.entries()) {
    const fence = line.trim();
    if (!fence.startsWith('```')) continue;
    // The end of the wrapping. With more after it, only a part of the answer was wrapped.
    if (!inCode && fence === '```') return i === lines.length - 1 ? lines.slice(0, i).join('\n').trim() : text;
    inCode = !inCode;
  }
  return lines.join('\n').trim();
}

/** Where a passage of `line` is in `now`, the same line written in since. Null when it changed, or when it could be another alike. */
export function passageStart(line: string, now: string, start: number, end: number): number | null {
  if (now.startsWith(line.slice(0, end))) return start;
  if (now.endsWith(line.slice(start))) return now.length - (line.length - start);
  const passage = line.slice(start, end);
  const at = now.indexOf(passage);
  return at !== -1 && at === now.lastIndexOf(passage) ? at : null;
}
