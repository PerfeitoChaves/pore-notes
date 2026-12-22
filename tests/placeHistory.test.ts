import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { NO_HISTORY, neighbour, parsePlace, visit, type PlaceHistory } from '../src/lib/placeHistory.ts';

const all = () => true;
const walk = (...places: string[]): PlaceHistory => places.reduce(visit, NO_HISTORY);

describe('the path back and forward walk', () => {
  it('returns to the screen a page was opened from', () => {
    const path = walk('note:a', 'screen:myday', 'note:b');
    const back = neighbour(path, 'back', 'note:b', all);
    assert.equal(path.stack[back], 'screen:myday');
    const further = neighbour({ ...path, index: back }, 'back', 'screen:myday', all);
    assert.equal(path.stack[further], 'note:a');
    assert.equal(neighbour({ ...path, index: further }, 'back', 'note:a', all), -1);
  });

  it('goes forward again after going back', () => {
    const path = { ...walk('screen:myday', 'note:b'), index: 0 };
    assert.equal(neighbour(path, 'forward', 'screen:myday', all), 1);
  });

  it('drops what was ahead when the user goes somewhere else', () => {
    const path = visit({ ...walk('note:a', 'note:b', 'folder:f'), index: 0 }, 'screen:books');
    assert.deepEqual(path, { stack: ['note:a', 'screen:books'], index: 1 });
  });

  it('stays put when the same place is shown again', () => {
    const path = walk('note:a');
    assert.equal(visit(path, 'note:a'), path);
  });

  it('skips deleted places and the one already on screen', () => {
    const path = walk('note:a', 'note:gone', 'note:b', 'note:gone', 'note:b');
    const back = neighbour(path, 'back', 'note:b', (p) => p !== 'note:gone');
    assert.equal(back, 0);
  });

  it('keeps a bounded path', () => {
    const path = walk(...Array.from({ length: 90 }, (_, i) => `note:${i}`));
    assert.equal(path.stack.length, 40);
    assert.equal(path.stack[path.index], 'note:89');
  });

  it('reads a place back, ids with colons included', () => {
    assert.deepEqual(parsePlace('note:x:y'), { kind: 'note', id: 'x:y' });
  });
});
