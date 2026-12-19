import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

const { cssColorToHex, frameTextFor } = await import('../src/lib/windowFrame.ts');

describe('Windows title bar colour', () => {
  it('reads the computed colours the app uses for its frame', () => {
    assert.equal(cssColorToHex('rgb(12, 12, 13)'), '#0c0c0d');
    assert.equal(cssColorToHex('rgb(0, 0, 0)'), '#000000');
    assert.equal(cssColorToHex('rgba(255, 255, 255, 1)'), '#ffffff');
    assert.equal(cssColorToHex('rgb(250 248 240 / 0.9)'), '#faf8f0');
  });

  it('skips transparent and unreadable colours, so the parent colour is used', () => {
    assert.equal(cssColorToHex('rgba(0, 0, 0, 0)'), null);
    assert.equal(cssColorToHex('transparent'), null);
    assert.equal(cssColorToHex('color(srgb 1 1 1)'), null);
  });

  it('puts light text on a dark frame and dark text on a light one', () => {
    assert.deepEqual(frameTextFor('#0c0c0d'), { text: '#e8e8e8', dark: true });
    assert.deepEqual(frameTextFor('#000000'), { text: '#e8e8e8', dark: true });
    assert.deepEqual(frameTextFor('#ffffff'), { text: '#1a1a1a', dark: false });
  });
});
