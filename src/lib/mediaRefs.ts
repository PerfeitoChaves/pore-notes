/** Which files the pages use, the ones with a PIN included. */
import type { Note } from '../types/note.ts';

/** `media:<id>` anywhere in text, Markdown or JSON, and the `"mediaId":"<id>"` of what is attached to an event. */
const MEDIA_REF = /(media:|"mediaId":")([a-zA-Z0-9_-]+)/g;

/** The files that a text refers to, each one once. */
export function extractAllMediaIdsFromText(text: string): string[] {
  return [...new Set(Array.from(text.matchAll(MEDIA_REF), (m) => m[2]))];
}

/** The text with its references moved to other files. */
export function replaceMediaIds(text: string, next: ReadonlyMap<string, string>): string {
  return text.replace(MEDIA_REF, (_, before: string, id: string) => before + (next.get(id) ?? id));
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
