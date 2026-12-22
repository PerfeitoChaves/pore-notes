import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  BACK_OVERLAYS,
  DRAWER_EDGE,
  canHandleBack,
  closeTopBackLayer,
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
    historyBack: false,
    ...over,
  };
}

/** Plays a back step the way App does, on a simplified history. */
function apply(s: BackState, step: BackStep, history: { stack: string[]; index: number }): BackState {
  switch (step.kind) {
    case 'overlay':
      return { ...s, open: { ...s.open, [step.overlay]: false } };
    case 'history':
      history.index -= 1;
      return { ...s, historyBack: history.index > 0 };
  }
}

describe('android back: what it undoes next', () => {
  it('hands back to the system at the root', () => {
    assert.equal(nextBackStep(state()), null);
    assert.equal(canHandleBack(state()), false);
  });

  it('closes overlays first, one per press, in the listed order', () => {
    const open = Object.fromEntries(BACK_OVERLAYS.map((o) => [o, true]));
    let s = state({ open, historyBack: true });
    const closed: string[] = [];
    for (;;) {
      const step = nextBackStep(s);
      if (!step || step.kind !== 'overlay') break;
      closed.push(step.overlay);
      s = { ...s, open: { ...s.open, [step.overlay]: false } };
    }
    assert.deepEqual(closed, [...BACK_OVERLAYS]);
    // With the overlays gone, the path is next.
    assert.deepEqual(nextBackStep(s), { kind: 'history' });
  });

  it('closes a context menu or the lightbox before anything else', () => {
    const s = state({ open: { layer: true, palette: true, drawer: true } });
    assert.deepEqual(nextBackStep(s), { kind: 'overlay', overlay: 'layer' });
  });

  it('never leaves a page while an editor inside it is open', () => {
    // A calendar event sheet with a draft: back closes it, not the page.
    const s = state({ open: { layer: true }, historyBack: true });
    assert.deepEqual(nextBackStep(s), { kind: 'overlay', overlay: 'layer' });
    assert.equal(canHandleBack(state({ open: { layer: true } })), true);
  });

  it('closes the drawer and leaves focus mode before going anywhere', () => {
    assert.deepEqual(nextBackStep(state({ open: { drawer: true }, historyBack: true })), {
      kind: 'overlay',
      overlay: 'drawer',
    });
    assert.deepEqual(nextBackStep(state({ open: { focusMode: true }, historyBack: true })), {
      kind: 'overlay',
      overlay: 'focusMode',
    });
  });

  it('retraces the path once nothing else is open', () => {
    assert.deepEqual(nextBackStep(state({ historyBack: true })), { kind: 'history' });
  });

  it('walks from an overlay to the first page, then lets the system leave', () => {
    const history = { stack: ['note:a', 'screen:myday', 'note:b'], index: 2 };
    let s = state({
      open: { palette: true, drawer: true },
      historyBack: true,
    });
    const steps: string[] = [];
    for (let guard = 0; guard < 20; guard += 1) {
      assert.equal(canHandleBack(s), nextBackStep(s) !== null);
      const step = nextBackStep(s);
      if (!step) break;
      steps.push(step.kind === 'overlay' ? step.overlay : step.kind);
      s = apply(s, step, history);
    }
    assert.deepEqual(steps, ['palette', 'drawer', 'history', 'history']);
    assert.equal(history.index, 0);
    assert.equal(canHandleBack(s), false);
  });
});

describe('android back: layers owned by components', () => {
  const noop = () => {};

  it('counts open layers until each one unregisters', () => {
    assert.equal(hasBackLayer(), false);
    const dropMenu = openBackLayer(noop);
    const dropLightbox = openBackLayer(noop);
    assert.equal(hasBackLayer(), true);
    dropMenu();
    assert.equal(hasBackLayer(), true);
    dropLightbox();
    assert.equal(hasBackLayer(), false);
  });

  it('closes the newest layer first, one per back', () => {
    const closed: string[] = [];
    const drops: Record<string, () => void> = {};
    const open = (name: string) => {
      drops[name] = openBackLayer(() => {
        closed.push(name);
        // A real layer unregisters once its component closes.
        drops[name]();
      });
    };
    open('event editor');
    open('scope dialog');
    assert.equal(closeTopBackLayer(), true);
    assert.deepEqual(closed, ['scope dialog']);
    assert.equal(closeTopBackLayer(), true);
    assert.deepEqual(closed, ['scope dialog', 'event editor']);
    assert.equal(closeTopBackLayer(), false);
    assert.equal(hasBackLayer(), false);
  });

  it('keeps the order when a layer below closes on its own', () => {
    const closed: string[] = [];
    const dropMenu = openBackLayer(() => closed.push('menu'));
    const dropSheet = openBackLayer(() => closed.push('sheet'));
    dropMenu();
    closeTopBackLayer();
    assert.deepEqual(closed, ['sheet']);
    dropSheet();
    assert.equal(hasBackLayer(), false);
  });

  it('ignores a second unregister of the same layer', () => {
    const dropA = openBackLayer(noop);
    const dropB = openBackLayer(noop);
    dropA();
    dropA();
    assert.equal(hasBackLayer(), true);
    dropB();
    assert.equal(hasBackLayer(), false);
  });

  it('tells subscribers when layers open and close', () => {
    let calls = 0;
    const unsubscribe = subscribeBackLayers(() => {
      calls += 1;
    });
    const drop = openBackLayer(noop);
    drop();
    unsubscribe();
    openBackLayer(noop)();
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
