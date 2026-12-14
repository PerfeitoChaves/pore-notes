import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { squareCorners } from '../src/lib/squareCorners.ts';

describe('squareCorners', () => {
  it('pulls an arc fillet between two lines towards its corner', () => {
    // Top-left corner of a rounded square: radius 4, corner at (4, 4).
    const out = squareCorners('M4 12L4 8A4 4 0 0 1 8 4L20 4', 0.5);
    assert.equal(out, 'M4 12L4 8L4 6A2 2 0 0 1 6 4L20 4');
  });

  it('pulls a cubic fillet towards its corner', () => {
    const out = squareCorners('M10 2H4C2.9 2 2 2.9 2 4V10', 0.5);
    assert.equal(out, 'M10 2L4 2L3 2C2.45 2 2 2.45 2 3L2 10');
  });

  it('treats the start of a closed shape as a straight side', () => {
    const out = squareCorners('M2 6A4 4 0 0 1 6 2H14V14H2Z', 0.5);
    assert.equal(out, 'M2 6L2 4A2 2 0 0 1 4 2L14 2L14 14L2 14Z');
  });

  it('leaves a circle made of arcs alone', () => {
    const circle = 'M4 12A8 8 0 0 1 20 12A8 8 0 0 1 4 12Z';
    assert.equal(squareCorners(circle), 'M4 12A8 8 0 0 1 20 12A8 8 0 0 1 4 12Z');
  });

  it('leaves large sweeping curves alone', () => {
    const big = 'M2 20L2 12C2 2 12 2 20 2L28 2';
    assert.equal(squareCorners(big), 'M2 20L2 12C2 2 12 2 20 2L28 2');
  });

  it('returns paths it cannot read unchanged', () => {
    assert.equal(squareCorners('M2 2S4 4 6 6'), 'M2 2S4 4 6 6');
  });
});
