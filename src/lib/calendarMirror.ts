/**
 * What this device last read of the person's Google calendars. The page only says which of them it
 * follows, and the events never go into it: two devices reading the same calendar would each be changing
 * the page, and the sync would have to throw one of them away with whatever the person wrote there.
 */
import type { CalendarData, CalItem } from './calendar';

/** By the id of each calendar at Google. */
export type Mirror = ReadonlyMap<string, CalItem[]>;

let mirror: Mirror = new Map();
const readers = new Set<() => void>();

export const getMirror = () => mirror;

export function setMirror(next: Mirror): void {
  mirror = next;
  for (const reader of readers) reader();
}

export function onMirror(reader: () => void): () => void {
  readers.add(reader);
  return () => readers.delete(reader);
}

/** The page with the events of the calendars that it follows. To look at, never to save. */
export function withMirror(data: CalendarData): CalendarData {
  const items = data.calendars.flatMap((c): CalItem[] => (c.google && mirror.get(c.google)) || []);
  return items.length ? { ...data, items: [...data.items, ...items] } : data;
}
