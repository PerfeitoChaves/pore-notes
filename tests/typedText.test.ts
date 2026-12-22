import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { characters, follow, textChange } from '../src/lib/motion/typedText.ts';

describe('what was typed, found from the text', () => {
  it('finds a letter typed at the end, in the middle and among equal letters', () => {
    assert.deepEqual(textChange('cas', 'casa', 4), { at: 3, removed: '', inserted: 'a' });
    assert.deepEqual(textChange('csa', 'casa', 2), { at: 1, removed: '', inserted: 'a' });
    // The caret tells which of the three is the new one.
    assert.deepEqual(textChange('aa', 'aaa', 1), { at: 0, removed: '', inserted: 'a' });
    assert.deepEqual(textChange('aa', 'aaa', 2), { at: 1, removed: '', inserted: 'a' });
    assert.deepEqual(textChange('aa', 'aaa', 3), { at: 2, removed: '', inserted: 'a' });
  });

  it('finds what was deleted', () => {
    assert.deepEqual(textChange('casa', 'cas', 3), { at: 3, removed: 'a', inserted: '' });
    assert.deepEqual(textChange('aaa', 'aa', 1), { at: 1, removed: 'a', inserted: '' });
    assert.equal(textChange('igual', 'igual', 2), null);
  });

  it('sees only the accent in a word the keyboard wrote again', () => {
    assert.deepEqual(textChange('cafe', 'café', 4), { at: 3, removed: 'e', inserted: 'é' });
    assert.deepEqual(textChange('nao sei', 'não sei', 3), { at: 1, removed: 'a', inserted: 'ã' });
  });

  it('never cuts an emoji in half', () => {
    const change = textChange('😀', '😃', 2);
    assert.deepEqual(change, { at: 0, removed: '😀', inserted: '😃' });
    // Two emoji whose second halves are equal.
    assert.deepEqual(textChange('😀', '🈀', 2), { at: 0, removed: '😀', inserted: '🈀' });
    assert.deepEqual(characters('oi👩‍🚀!', 3), [
      { text: 'o', at: 3 }, { text: 'i', at: 4 }, { text: '👩‍🚀', at: 5 }, { text: '!', at: 10 },
    ]);
  });

  it('keeps track of a letter while the text around it changes', () => {
    const change = { at: 2, removed: 'xy', inserted: 'abc' };
    assert.equal(follow(1, change), 1);
    assert.equal(follow(3, change), null);
    assert.equal(follow(6, change), 7);
  });
});
