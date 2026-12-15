import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  BACK_OVERLAYS,
  DRAWER_EDGE,
  canHandleBack,
  drawerDragStarts,
  hasBackLayer,
  nextBackStep,
  openBackLayer,
  subscribeBackLayers,
  type BackState,
  type BackStep,
} from '../src/lib/backNavigation.ts';

function state(over: Partial<BackState> = {}): BackState {
  return {
    open: {},
    screen: 'page',
    libraryOverMyDay: false,
    pageBehind: true,
    historyBack: false,
    ...over,
  };
}

/** Plays a back step the way App does, on a simplified history. */
function apply(s: BackState, step: BackStep, history: { stack: string[]; index: number }): BackState {
  switch (step.kind) {
    case 'overlay':
      return { ...s, open: { ...s.open, [step.overlay]: false } };
    case 'library':
      return { ...s, screen: step.to === 'my-day' ? 'my-day' : 'page' };
    case 'folder':
    case 'my-day':
      return { ...s, screen: 'page' };
    case 'history':
      history.index -= 1;
      return { ...s, screen: 'page', historyBack: history.index > 0 };
  }
}

describe('android back: what it undoes next', () => {
  it('hands back to the system at the root', () => {
    assert.equal(nextBackStep(state()), null);
    assert.equal(canHandleBack(state()), false);
  });

  it('closes overlays first, one per press, in the listed order', () => {
    const open = Object.fromEntries(BACK_OVERLAYS.map((o) => [o, true]));
    let s = state({ open, screen: 'my-day', historyBack: true });
    const closed: string[] = [];
    for (;;) {
      const step = nextBackStep(s);
      if (!step || step.kind !== 'overlay') break;
      closed.push(step.overlay);
      s = { ...s, open: { ...s.open, [step.overlay]: false } };
    }
    assert.deepEqual(closed, [...BACK_OVERLAYS]);
    // With the overlays gone, the screen is next.
    assert.deepEqual(nextBackStep(s), { kind: 'my-day' });
  });

  it('closes a context menu or the lightbox before anything else', () => {
    const s = state({ open: { layer: true, palette: true, drawer: true } });
    assert.deepEqual(nextBackStep(s), { kind: 'overlay', overlay: 'layer' });
  });

  it('closes the drawer and leaves focus mode before leaving a screen', () => {
    assert.deepEqual(nextBackStep(state({ open: { drawer: true }, screen: 'folder' })), {
      kind: 'overlay',
      overlay: 'drawer',
    });
    assert.deepEqual(nextBackStep(state({ open: { focusMode: true }, historyBack: true })), {
      kind: 'overlay',
      overlay: 'focusMode',
    });
  });

  it('returns from Gallery or Files to Meu Dia when that is where they opened', () => {
    assert.deepEqual(nextBackStep(state({ screen: 'library', libraryOverMyDay: true, pageBehind: false })), {
      kind: 'library',
      to: 'my-day',
    });
  });

  it('returns from Gallery or Files to the page under them', () => {
    assert.deepEqual(nextBackStep(state({ screen: 'library' })), { kind: 'library', to: 'page' });
  });

  it('closes the folder overview and Meu Dia onto the page under them', () => {
    assert.deepEqual(nextBackStep(state({ screen: 'folder' })), { kind: 'folder' });
    assert.deepEqual(nextBackStep(state({ screen: 'my-day' })), { kind: 'my-day' });
  });

  it('treats a screen with no page under it as the root', () => {
    for (const screen of ['library', 'folder', 'my-day'] as const) {
      assert.equal(nextBackStep(state({ screen, pageBehind: false })), null, screen);
      // An earlier page in the history still comes first.
      assert.deepEqual(nextBackStep(state({ screen, pageBehind: false, historyBack: true })), {
        kind: 'history',
      });
    }
  });

  it('leaves a screen before walking the page history', () => {
    assert.deepEqual(nextBackStep(state({ screen: 'my-day', historyBack: true })), { kind: 'my-day' });
  });

  it('walks the page history once nothing else is open', () => {
    assert.deepEqual(nextBackStep(state({ historyBack: true })), { kind: 'history' });
  });

  it('walks from an overlay to the first page, then lets the system leave', () => {
    const history = { stack: ['a', 'b', 'c'], index: 2 };
    let s = state({
      open: { palette: true, drawer: true },
      screen: 'library',
      libraryOverMyDay: true,
      historyBack: true,
    });
    const steps: string[] = [];
    for (let guard = 0; guard < 20; guard += 1) {
      assert.equal(canHandleBack(s), nextBackStep(s) !== null);
      const step = nextBackStep(s);
      if (!step) break;
      steps.push(step.kind === 'overlay' ? step.overlay : step.kind === 'library' ? `library→${step.to}` : step.kind);
      s = apply(s, step, history);
    }
    assert.deepEqual(steps, ['palette', 'drawer', 'library→my-day', 'my-day', 'history', 'history']);
    assert.equal(history.index, 0);
    assert.equal(canHandleBack(s), false);
  });
});

describe('android back: layers owned by components', () => {
  it('counts open layers until each one closes', () => {
    assert.equal(hasBackLayer(), false);
    const closeMenu = openBackLayer();
    const closeLightbox = openBackLayer();
    assert.equal(hasBackLayer(), true);
    closeMenu();
    assert.equal(hasBackLayer(), true);
    closeLightbox();
    assert.equal(hasBackLayer(), false);
  });

  it('ignores a second close of the same layer', () => {
    const closeA = openBackLayer();
    const closeB = openBackLayer();
    closeA();
    closeA();
    assert.equal(hasBackLayer(), true);
    closeB();
    assert.equal(hasBackLayer(), false);
  });

  it('tells subscribers when layers open and close', () => {
    let calls = 0;
    const unsubscribe = subscribeBackLayers(() => {
      calls += 1;
    });
    const close = openBackLayer();
    close();
    unsubscribe();
    openBackLayer()();
    assert.equal(calls, 2);
  });
});

describe('drawer edge swipe', () => {
  it('opens a closed drawer from the left edge where the edge is ours', () => {
    assert.equal(drawerDragStarts(false, 0, true), true);
    assert.equal(drawerDragStarts(false, DRAWER_EDGE, true), true);
    assert.equal(drawerDragStarts(false, DRAWER_EDGE + 1, true), false);
  });

  it('leaves the edge to the system back gesture on Android', () => {
    assert.equal(drawerDragStarts(false, 0, false), false);
    assert.equal(drawerDragStarts(false, DRAWER_EDGE, false), false);
  });

  it('always lets an open drawer be dragged shut', () => {
    assert.equal(drawerDragStarts(true, 200, false), true);
    assert.equal(drawerDragStarts(true, 200, true), true);
  });
});
