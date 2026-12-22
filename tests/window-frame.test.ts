import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

const { frameTextFor, layeredColor } = await import('../src/lib/windowFrame.ts');

describe('The colour of what is around the page', () => {
  it('reads the computed colours the app uses for its frame', () => {
    assert.equal(layeredColor(['rgb(12, 12, 13)']), '#0c0c0d');
    assert.equal(layeredColor(['rgb(0, 0, 0)']), '#000000');
    assert.equal(layeredColor(['rgba(255, 255, 255, 1)']), '#ffffff');
    assert.equal(layeredColor(['rgb(250 248 240 / 1)']), '#faf8f0');
  });

  it('skips transparent and unreadable colours, so the parent colour is used', () => {
    for (const none of ['rgba(0, 0, 0, 0)', 'transparent', 'color(srgb 1 1 1)']) {
      assert.equal(layeredColor([none, 'rgb(12, 12, 13)']), '#0c0c0d');
    }
  });

  it('sees through glass to what is behind it', () => {
    // The top bar of a phone, over the page.
    assert.equal(layeredColor(['rgba(252, 249, 252, 0.92)', 'rgba(0, 0, 0, 0)', 'rgb(254, 253, 254)']), '#fcf9fc');
    assert.equal(layeredColor(['rgba(0, 0, 0, 0.5)', 'rgba(255, 255, 255, 0.5)', 'rgb(0, 0, 0)']), '#404040');
    // What is behind a solid colour does not show.
    assert.equal(layeredColor(['rgb(25, 17, 28)', 'rgb(255, 255, 255)']), '#19111c');
  });

  it('knows no colour when nothing solid is there', () => {
    assert.equal(layeredColor(['rgba(255, 255, 255, 0.5)', 'rgba(0, 0, 0, 0)']), null);
    assert.equal(layeredColor([]), null);
  });

  it('puts light text on a dark frame and dark text on a light one', () => {
    assert.deepEqual(frameTextFor('#0c0c0d'), { text: '#e8e8e8', dark: true });
    assert.deepEqual(frameTextFor('#000000'), { text: '#e8e8e8', dark: true });
    assert.deepEqual(frameTextFor('#ffffff'), { text: '#1a1a1a', dark: false });
  });
});
