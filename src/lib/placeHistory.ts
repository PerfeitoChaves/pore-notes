/**
 * Where the user has been, in order: pages, folders and full screens (Meu
 * Dia, the bookshelf, the gallery, the files) alike. The arrows in the top
 * bar, Alt+← / Alt+→ and Android's back all walk this one path, so back always
 * returns to the place a page was opened from.
 *
 * A place is `note:<id>`, `folder:<id>` or `screen:<name>`.
 */
export type Place = string;

export interface PlaceHistory {
  stack: Place[];
  /** Where in the stack the user is. */
  index: number;
}

export const NO_HISTORY: PlaceHistory = { stack: [], index: -1 };
const MAX_PLACES = 40;

/** Arriving somewhere new drops the places that were ahead, like in a browser. */
export function visit(history: PlaceHistory, place: Place): PlaceHistory {
  if (history.stack[history.index] === place) return history;
  const stack = [...history.stack.slice(0, history.index + 1), place].slice(-MAX_PLACES);
  return { stack, index: stack.length - 1 };
}

/**
 * The nearest place in that direction worth going to (skipping the one on
 * screen and anything deleted since), or -1.
 */
export function neighbour(
  history: PlaceHistory,
  direction: 'back' | 'forward',
  current: Place | null,
  exists: (place: Place) => boolean,
): number {
  const step = direction === 'back' ? -1 : 1;
  for (let i = history.index + step; i >= 0 && i < history.stack.length; i += step) {
    const place = history.stack[i];
    if (place !== current && exists(place)) return i;
  }
  return -1;
}

/** Splits a place into its kind and id. */
export function parsePlace(place: Place): { kind: string; id: string } {
  const at = place.indexOf(':');
  return at < 0 ? { kind: place, id: '' } : { kind: place.slice(0, at), id: place.slice(at + 1) };
}
