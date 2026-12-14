import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  annotationsToMarkdown,
  countAnnotations,
  displayQuote,
  listAnnotations,
  parseMarks,
  parsePins,
  resolveAnchor,
  resolvePinOffset,
  trimSelection,
  type BookMark,
  type BookPin,
} from '../src/lib/bookAnnotations.ts';
import { getBookSearchText, parseBookData } from '../src/lib/bookData.ts';

function mark(patch: Partial<BookMark> = {}): BookMark {
  return {
    id: 'mk-1',
    spineIndex: 0,
    start: 0,
    end: 5,
    quote: 'Hello',
    fraction: 0,
    color: 'yellow',
    style: 'highlight',
    favorite: false,
    note: '',
    chapter: 'Um',
    createdAt: 1,
    updatedAt: 1,
    ...patch,
  };
}

function pin(patch: Partial<BookPin> = {}): BookPin {
  return {
    id: 'pin-1',
    kind: 'sticky',
    spineIndex: 0,
    at: 0,
    quote: 'Hello',
    fraction: 0,
    dx: 0,
    dy: 0,
    color: 'yellow',
    text: '',
    sticker: '',
    chapter: 'Um',
    createdAt: 1,
    updatedAt: 1,
    ...patch,
  };
}

describe('anchors', () => {
  const text = 'the cat sat on the mat. the cat ran.';

  it('keeps offsets that still match', () => {
    assert.deepEqual(resolveAnchor(text, 4, 7, 'cat'), { start: 4, end: 7 });
  });

  it('finds the nearest copy of a quote when the text moved', () => {
    // Saved at 26, but the text shifted: the closest "cat" is the second one (28).
    assert.deepEqual(resolveAnchor(text, 26, 29, 'cat'), { start: 28, end: 31 });
    assert.deepEqual(resolveAnchor(text, 2, 5, 'cat'), { start: 4, end: 7 });
  });

  it('gives up when the passage is gone', () => {
    assert.equal(resolveAnchor(text, 0, 3, 'dog'), null);
    assert.equal(resolveAnchor(text, 50, 60, ''), null);
  });

  it('finds a pin spot by the words after it', () => {
    assert.equal(resolvePinOffset(text, 19, 'mat'), 19);
    assert.equal(resolvePinOffset(text, 10, 'mat'), 19);
    assert.equal(resolvePinOffset(text, 3, 'zebra'), null);
  });

  it('trims white space off a selection', () => {
    assert.deepEqual(trimSelection('  a b  ', 0, 7), { start: 2, end: 5 });
    assert.deepEqual(trimSelection('   ', 0, 3), { start: 3, end: 3 });
  });

  it('shortens long quotes in the middle', () => {
    assert.equal(displayQuote('a\n\n b'), 'a b');
    const long = displayQuote('x'.repeat(500), 100);
    assert.ok(long.length <= 101);
    assert.ok(long.includes(' … '));
  });
});

describe('parsing', () => {
  it('keeps valid marks and pins and drops broken ones', () => {
    const marks = parseMarks([
      mark(),
      { ...mark({ id: 'mk-2' }), color: 'chartreuse', style: 'glitter' },
      { id: 'mk-3', start: 9, end: 2 },
      'nope',
    ]);
    assert.equal(marks.length, 2);
    assert.equal(marks[1].color, 'yellow');
    assert.equal(marks[1].style, 'highlight');

    const pins = parsePins([pin({ dx: 99999, dy: -99999 }), { id: 'p', kind: 'balloon' }]);
    assert.equal(pins.length, 1);
    assert.equal(pins[0].dx, 4000);
    assert.equal(pins[0].dy, -4000);
    assert.deepEqual(parseMarks(undefined), []);
    assert.deepEqual(parsePins({}), []);
  });

  it('round-trips through the book data', () => {
    const raw = JSON.stringify({ marks: [mark({ note: 'pensar nisso' })], pins: [pin({ text: 'lembrete' })] });
    const data = parseBookData(raw);
    assert.equal(data.marks.length, 1);
    assert.equal(data.pins.length, 1);
    const search = getBookSearchText(data);
    assert.ok(search.includes('pensar nisso'));
    assert.ok(search.includes('lembrete'));
    assert.deepEqual(parseBookData('').marks, []);
  });
});

describe('lists and export', () => {
  const marks = [
    mark({ id: 'b', spineIndex: 1, start: 10, end: 14, quote: 'late', favorite: true }),
    mark({ id: 'a', spineIndex: 0, start: 20, end: 25, quote: 'early', note: 'uma nota' }),
  ];
  const pins = [
    pin({ id: 'p1', spineIndex: 0, at: 5, text: 'post-it' }),
    pin({ id: 'p2', kind: 'sticker', spineIndex: 1, at: 2, sticker: '💡' }),
  ];

  it('lists in reading order and filters by kind', () => {
    assert.deepEqual(
      listAnnotations(marks, pins).map((a) => a.item.id),
      ['p1', 'a', 'p2', 'b'],
    );
    assert.deepEqual(listAnnotations(marks, pins, 'favorites').map((a) => a.item.id), ['b']);
    assert.deepEqual(listAnnotations(marks, pins, 'notes').map((a) => a.item.id), ['p1', 'a']);
    assert.deepEqual(listAnnotations(marks, pins, 'sticker').map((a) => a.item.id), ['p2']);
  });

  it('counts each kind', () => {
    assert.deepEqual(countAnnotations(marks, pins), {
      all: 4,
      marks: 2,
      favorites: 1,
      notes: 2,
      sticky: 1,
      sticker: 1,
    });
  });

  it('writes Markdown with chapters, quotes, notes and post-its', () => {
    const md = annotationsToMarkdown(
      marks.map((m) => ({ ...m, chapter: m.spineIndex ? 'Dois' : 'Um' })),
      pins.map((p) => ({ ...p, chapter: p.spineIndex ? 'Dois' : 'Um' })),
    ).join('\n');
    assert.ok(md.startsWith('### Marcações e notas'));
    assert.ok(md.indexOf('#### Um') < md.indexOf('#### Dois'));
    assert.ok(md.includes('> early\n\numa nota'));
    assert.ok(md.includes('> late ⭐'));
    assert.ok(md.includes('- 🗒️ post-it'));
    assert.ok(!md.includes('💡'), 'stickers stay out of the text export');
    assert.deepEqual(annotationsToMarkdown([], []), []);
  });
});
