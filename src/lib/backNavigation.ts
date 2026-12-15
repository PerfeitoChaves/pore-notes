/**
 * What back means in the app, kept free of React so the rules are easy to
 * test. Android's back (button or gesture) arrives as `pore:android-back`;
 * App asks `nextBackStep` what to undo, and reports `canHandleBack` to the
 * native side, which only takes the gesture when the page has a use for it.
 */

/** Overlays back closes, in the order it closes them: the first open one goes. */
export const BACK_OVERLAYS = [
  /**
   * A layer a component owns (a context menu, the lightbox, a calendar
   * editor…), see `openBackLayer`. The newest one closes first.
   */
  'layer',
  'reviewer',
  'imageStudio',
  'workspaceSearch',
  'graph',
  'appSettings',
  'pageQuickMenu',
  'pageSettings',
  'desktopSync',
  'versionHistory',
  'findBar',
  'backup',
  'palette',
  'pageCreate',
  'pinModal',
  'emojiPicker',
  'gifPicker',
  'mediaModal',
  /** The notes drawer on phones. */
  'drawer',
  'studyPdf',
  'secondaryPane',
  'focusMode',
] as const;

export type BackOverlay = (typeof BACK_OVERLAYS)[number];

/** What fills the stage. Gallery and Files ride on Meu Dia's slot. */
export type BackScreen = 'page' | 'my-day' | 'library' | 'folder';

export interface BackState {
  /** Open overlays. A missing key counts as closed. */
  open: Partial<Record<BackOverlay, boolean>>;
  screen: BackScreen;
  /** Gallery or Files was opened from Meu Dia, so closing it returns there. */
  libraryOverMyDay: boolean;
  /** A page sits under the screen, so closing the screen shows it. */
  pageBehind: boolean;
  /** The page history (the one Alt+← walks) has an earlier page. */
  historyBack: boolean;
}

export type BackStep =
  | { kind: 'overlay'; overlay: BackOverlay }
  | { kind: 'library'; to: 'my-day' | 'page' }
  | { kind: 'folder' }
  | { kind: 'my-day' }
  | { kind: 'history' };

/**
 * The one thing back undoes next, or null when the app has nothing left and
 * the system should act (leave the app, with its predictive animation).
 *
 * Overlays close first. Then a full-page screen closes, but only onto
 * something: a page, or Meu Dia under Gallery/Files. A screen with nothing
 * under it is where the user started, so back moves on to the page history,
 * and from there to the system. Leaving a screen never touches the history.
 */
export function nextBackStep(state: BackState): BackStep | null {
  for (const overlay of BACK_OVERLAYS) {
    if (state.open[overlay]) return { kind: 'overlay', overlay };
  }
  switch (state.screen) {
    case 'library':
      if (state.libraryOverMyDay) return { kind: 'library', to: 'my-day' };
      if (state.pageBehind) return { kind: 'library', to: 'page' };
      break;
    case 'folder':
      if (state.pageBehind) return { kind: 'folder' };
      break;
    case 'my-day':
      if (state.pageBehind) return { kind: 'my-day' };
      break;
    case 'page':
      break;
  }
  return state.historyBack ? { kind: 'history' } : null;
}

/** Whether back has anything to do inside the app right now. */
export function canHandleBack(state: BackState): boolean {
  return nextBackStep(state) !== null;
}

/* ------------------------------------------------------------------------ */
/* Layers that components own                                                */
/* ------------------------------------------------------------------------ */

/**
 * Menus, the lightbox and the editors inside pages (calendar events, book
 * notes…) live in their own components, so App cannot see them in its
 * state. They register here while open, with how to close them. Back closes
 * the newest one first, and never navigates away from a page while one is
 * open, so an unsaved draft is not lost.
 */
interface BackLayer {
  close: () => void;
}

const layers: BackLayer[] = [];
const layerListeners = new Set<() => void>();

function emitLayers(): void {
  for (const listener of layerListeners) listener();
}

/**
 * Marks a layer as open until the returned function runs (once). `close` is
 * what back calls while this is the newest open layer.
 */
export function openBackLayer(close: () => void): () => void {
  const layer: BackLayer = { close };
  layers.push(layer);
  emitLayers();
  return () => {
    const at = layers.indexOf(layer);
    if (at < 0) return;
    layers.splice(at, 1);
    emitLayers();
  };
}

export function hasBackLayer(): boolean {
  return layers.length > 0;
}

/** Closes the newest open layer. False when none is open. */
export function closeTopBackLayer(): boolean {
  const top = layers[layers.length - 1];
  if (!top) return false;
  top.close();
  return true;
}

export function subscribeBackLayers(listener: () => void): () => void {
  layerListeners.add(listener);
  return () => {
    layerListeners.delete(listener);
  };
}

/* ------------------------------------------------------------------------ */
/* Edge swipe                                                               */
/* ------------------------------------------------------------------------ */

/** Distance from the left edge, in px, where a swipe can pull the drawer out. */
export const DRAWER_EDGE = 24;

/**
 * Whether a touch that lands at `startX` may start dragging the drawer. An
 * open drawer can always be dragged shut. A closed one opens from the left
 * edge only where that edge is the app's: on Android it belongs to the
 * system back gesture, so `edgeOpens` is false there.
 */
export function drawerDragStarts(drawerOpen: boolean, startX: number, edgeOpens: boolean): boolean {
  if (drawerOpen) return true;
  return edgeOpens && startX <= DRAWER_EDGE;
}
