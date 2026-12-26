/** Which files the pages use, the ones with a PIN included. */
import type { Note } from '../types/note.ts';

/** The `media:<id>` references anywhere in text, Markdown or JSON, each one once. */
export function extractAllMediaIdsFromText(text: string): string[] {
  return [...new Set(Array.from(text.matchAll(/media:([a-zA-Z0-9_-]+)/g), (m) => m[1]))];
}

export interface MediaUse {
  /** The files that a page without a PIN uses. */
  open: Set<string>;
  /** The files that a page with one uses. */
  locked: Set<string>;
  /** The pages with a PIN that do not say what they use: any file might be in there. */
  silent: Set<string>;
}

/**
 * What the pages use. One with a PIN says it next to its locked text, unless a version up to 1.0.132
 * locked it. `canRead`: whose text is in the clear, as that of a page that was just opened.
 */
export function mediaInUse(notes: Iterable<Note>, canRead: (n: Note) => boolean = (n) => !n.lock): MediaUse {
  const use: MediaUse = { open: new Set(), locked: new Set(), silent: new Set() };
  for (const n of notes) {
    const listed = canRead(n) ? [] : n.lock?.media;
    if (!listed) use.silent.add(n.id);
    for (const id of [...extractAllMediaIdsFromText(`${n.content}\n${n.icon ?? ''}`), ...(listed ?? [])]) {
      (n.lock ? use.locked : use.open).add(id);
    }
  }
  return use;
}
