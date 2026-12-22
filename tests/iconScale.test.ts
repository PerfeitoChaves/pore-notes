import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EMOJI_CATEGORIES } from '../src/data/mediaCatalog.ts';
import { ICON_SIZES, iconStroke, PAGE_ICON_GRID, UI_GRID } from '../src/lib/iconScale.ts';

/** Line width on screen, in px. */
const drawn = (size: number, grid: number) => (iconStroke(size, grid) * size) / grid;

test('Icon lines keep their weight as the icon shrinks', () => {
  for (const grid of [UI_GRID, PAGE_ICON_GRID]) {
    const widths = ICON_SIZES.map((size) => drawn(size, grid));
    assert.ok(widths[0] >= 1, `the smallest icon has a line of ${widths[0]}px`);
    widths.reduce((thin, thick) => (assert.ok(thick > thin), thick));
    assert.ok(widths[widths.length - 1] <= 2.1);
  }
  for (const size of ICON_SIZES) {
    assert.ok(Math.abs(drawn(size, UI_GRID) - drawn(size, PAGE_ICON_GRID)) < 0.02, 'both families, one line');
  }
});

test('The emoji on offer are emoji, not text symbols drawn smaller', () => {
  for (const { items } of EMOJI_CATEGORIES) {
    for (const { char, name } of items) {
      assert.match(char, /\p{Emoji_Presentation}|\uFE0F/u, `${name} (${char}) comes from the text font`);
    }
  }
});
