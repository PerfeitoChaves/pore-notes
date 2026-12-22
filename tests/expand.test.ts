import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  MAX_STRETCH,
  dialogStartScale,
  expandBounds,
  expandFrame,
  pressScale,
  ramp,
  stretch,
  type Box,
} from '../src/lib/motion/expand.ts';
import { pageIdOf } from '../src/lib/motion/pages.ts';

const W = 412;
const H = 760;
const close = (a: number, b: number, message?: string) =>
  assert.ok(Math.abs(a - b) < 0.01, `${message ?? ''} ${a} ≠ ${b}`);

const sources: Record<string, Box> = {
  card: { left: 16, top: 300, width: 180, height: 96 },
  row: { left: 0, top: 500, width: 412, height: 44 },
  corner: { left: 350, top: 10, width: 40, height: 40 },
  'icon in the bar below': { left: 90, top: 770, width: 60, height: 48 },
  'row in the side panel': { left: -260, top: 400, width: 240, height: 30 },
};

describe('a page growing out of what opened it', () => {
  it('starts exactly over its source and ends exactly in its place', () => {
    for (const [name, source] of Object.entries(sources)) {
      const start = expandBounds(source, W, H, 0);
      close(start.left, source.left, name);
      close(start.top, source.top, name);
      close(start.width, source.width, name);
      close(start.height, source.height, name);
      assert.deepEqual(expandBounds(source, W, H, 1), { left: 0, top: 0, width: W, height: H }, name);
      const end = expandFrame(source, 12, W, H, 1);
      assert.deepEqual(end, { x: 0, y: 0, scale: 1, cutX: 0, cutBottom: 0, radius: 0, opacity: 1 }, name);
    }
  });

  it('only ever grows', () => {
    for (const [name, source] of Object.entries(sources)) {
      let last = expandBounds(source, W, H, 0);
      for (let p = 0.02; p <= 1.0001; p += 0.02) {
        const now = expandBounds(source, W, H, p);
        assert.ok(now.width >= last.width - 0.01, `${name} narrows at ${p}`);
        assert.ok(now.height >= last.height - 0.01, `${name} shortens at ${p}`);
        last = now;
      }
    }
  });

  it('draws the picture where the outline is, without stretching it', () => {
    for (const [name, source] of Object.entries(sources)) {
      for (const p of [0, 0.1, 0.35, 0.6, 0.9]) {
        const box = expandBounds(source, W, H, p);
        const f = expandFrame(source, 12, W, H, p);
        close(f.x + f.cutX * f.scale, box.left, `${name} left at ${p}`);
        close((W - 2 * f.cutX) * f.scale, box.width, `${name} width at ${p}`);
        close(f.y, box.top, `${name} top at ${p}`);
        close((H - f.cutBottom) * f.scale, box.height, `${name} height at ${p}`);
      }
    }
  });

  it('holds its ends when the spring runs past them', () => {
    assert.deepEqual(expandFrame(sources.card, 12, W, H, 1.08), expandFrame(sources.card, 12, W, H, 1));
    assert.deepEqual(expandFrame(sources.card, 12, W, H, -0.1), expandFrame(sources.card, 12, W, H, 0));
    assert.equal(ramp(NaN, 0, 1), 0);
  });
});

describe('what gives under a finger', () => {
  it('stretches heavier and heavier, up to a third of the view', () => {
    assert.equal(stretch(0, 600), 0);
    close(stretch(3, 600), 3 - 0.015, 'follows the finger at first');
    let last = 0;
    for (let d = 10; d <= 600; d += 10) {
      const y = stretch(d, 600);
      assert.ok(y >= last && y <= d, `at ${d}`);
      last = y;
    }
    close(stretch(5000, 600), 600 * MAX_STRETCH);
    close(stretch(-120, 600), -stretch(120, 600));
    assert.equal(stretch(100, 0), 0);
    assert.equal(stretch(NaN, 600), 0);
  });

  it('sinks small controls more than large surfaces', () => {
    assert.equal(pressScale(32, 32), 0.9);
    assert.ok(pressScale(120, 36) > pressScale(32, 32));
    assert.ok(pressScale(400, 90) > pressScale(120, 36));
    assert.ok(pressScale(1200, 700) < 1);
    assert.equal(pressScale(0, 0), 1);
  });

  it('opens dialogs 60px smaller, but never under 80%', () => {
    assert.equal(dialogStartScale(600, 400), 0.9);
    assert.equal(dialogStartScale(200, 120), 0.8);
    assert.equal(dialogStartScale(0, 0), 0.8);
  });
});

describe('which page a stage key shows', () => {
  it('names pages, folders and screens the way the history does', () => {
    assert.equal(pageIdOf('stage:note:abc:kanban:edit'), 'note:abc');
    assert.equal(pageIdOf('stage:locked:abc'), 'note:abc');
    assert.equal(pageIdOf('stage:folder:f1'), 'folder:f1');
    assert.equal(pageIdOf('stage:myday'), 'screen:myday');
    assert.equal(pageIdOf('stage:library:books'), 'screen:books');
    assert.equal(pageIdOf('stage:empty'), null);
  });
});
