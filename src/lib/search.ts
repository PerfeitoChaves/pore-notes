/**
 * Accent-insensitive search utilities with highlight offset mapping.
 */

export function foldAccents(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

export function findFoldedMatch(
  text: string,
  query: string,
): { start: number; end: number } | null {
  const foldedQuery = foldAccents(query.trim());
  if (!foldedQuery || !text) return null;

  let folded = '';
  const charStarts: number[] = [];
  const charEnds: number[] = [];

  let i = 0;
  while (i < text.length) {
    const cp = text.codePointAt(i)!;
    const step = cp > 0xffff ? 2 : 1;
    const rawUnit = text.slice(i, i + step);
    const foldedUnit = foldAccents(rawUnit);
    for (let j = 0; j < foldedUnit.length; j += 1) {
      folded += foldedUnit[j];
      charStarts.push(i);
      charEnds.push(i + step);
    }
    i += step;
  }

  const idx = folded.indexOf(foldedQuery);
  if (idx === -1) return null;
  const endIdx = idx + foldedQuery.length - 1;
  return {
    start: charStarts[idx] ?? 0,
    end: charEnds[endIdx] ?? text.length,
  };
}

export function matchesSearch(text: string, query: string): boolean {
  const foldedQuery = foldAccents(query.trim());
  if (!foldedQuery) return true;
  const tokens = foldedQuery.split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return true;
  const foldedText = foldAccents(text);
  return tokens.every((tok) => foldedText.includes(tok));
}

export function getSearchSnippet(
  text: string,
  query: string,
  radius = 44,
): { before: string; match: string; after: string } | null {
  const clean = text.replace(/\s+/g, ' ').trim();
  const trimmedQuery = query.trim();
  if (!clean || !trimmedQuery) return null;

  let hit = findFoldedMatch(clean, trimmedQuery);
  if (!hit) {
    const tokens = trimmedQuery.split(/\s+/).filter(Boolean);
    for (const tok of tokens) {
      hit = findFoldedMatch(clean, tok);
      if (hit) break;
    }
  }
  if (!hit) return null;

  const sliceStart = Math.max(0, hit.start - radius);
  const sliceEnd = Math.min(clean.length, hit.end + radius);

  const beforeRaw = clean.slice(sliceStart, hit.start);
  const match = clean.slice(hit.start, hit.end);
  const afterRaw = clean.slice(hit.end, sliceEnd);

  return {
    before: sliceStart > 0 ? `…${beforeRaw.trimStart()}` : beforeRaw,
    match,
    after: sliceEnd < clean.length ? `${afterRaw.trimEnd()}…` : afterRaw,
  };
}

export function splitHighlightParts(
  text: string,
  query: string,
): { text: string; highlight: boolean }[] {
  if (!text) return [];
  const trimmed = query.trim();
  if (!trimmed) return [{ text, highlight: false }];

  let hit = findFoldedMatch(text, trimmed);
  if (!hit) {
    const tokens = trimmed.split(/\s+/).filter(Boolean);
    for (const tok of tokens) {
      hit = findFoldedMatch(text, tok);
      if (hit) break;
    }
  }
  if (!hit || hit.start >= hit.end) {
    return [{ text, highlight: false }];
  }

  const parts: { text: string; highlight: boolean }[] = [];
  if (hit.start > 0) {
    parts.push({ text: text.slice(0, hit.start), highlight: false });
  }
  parts.push({ text: text.slice(hit.start, hit.end), highlight: true });
  if (hit.end < text.length) {
    parts.push({ text: text.slice(hit.end), highlight: false });
  }
  return parts;
}
