import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  addReadWeight,
  addReadingTime,
  bookProgress,
  createDefaultBookData,
  dayKey,
  estimateBookPages,
  estimateCurrentBookPage,
  estimateSecondsLeft,
  formatChapterPageStatus,
  formatDuration,
  getBookExcerpt,
  parseBookData,
  progressToLocation,
  readingStreak,
  tocProgressEntries,
} from '../src/lib/bookData.ts';
import { findZipKey, isExternalHref, resolveZipPath, splitFragment } from '../src/lib/epubPaths.ts';
import {
  DEFAULT_READER_PREFS,
  READER_PALETTES,
  buildReaderCss,
  countPages,
  fractionForPage,
  normalizeReaderPrefs,
  pageForFraction,
} from '../src/lib/readerPrefs.ts';

const DAY = 86_400_000;

describe('epub paths', () => {
  it('resolves links relative to the file they are written in', () => {
    assert.equal(resolveZipPath('OEBPS/text/c1.xhtml', '../images/fig%201.png'), 'OEBPS/images/fig 1.png');
    assert.equal(resolveZipPath('OEBPS/text/c1.xhtml', './c4.xhtml#nota1'), 'OEBPS/text/c4.xhtml');
    assert.equal(resolveZipPath('OEBPS/text/c1.xhtml', '/OEBPS/css/book.css?v=2'), 'OEBPS/css/book.css');
    assert.equal(resolveZipPath('OEBPS/text/c1.xhtml', '#nota1'), 'OEBPS/text/c1.xhtml');
  });

  it('leaves links out of the book alone', () => {
    assert.equal(isExternalHref('https://example.com'), true);
    assert.equal(isExternalHref('//cdn.example.com/a.css'), true);
    assert.equal(isExternalHref('mailto:a@b.c'), true);
    assert.equal(isExternalHref('c2.xhtml'), false);
    assert.equal(resolveZipPath('OEBPS/c1.xhtml', 'https://example.com/x'), '');
  });

  it('splits fragments and finds entries whatever their case', () => {
    assert.deepEqual(splitFragment('c4.xhtml#nota1'), { path: 'c4.xhtml', fragment: 'nota1' });
    assert.deepEqual(splitFragment('c4.xhtml'), { path: 'c4.xhtml', fragment: '' });
    assert.equal(findZipKey({ 'OEBPS/Images/Cover.JPG': 1 }, 'OEBPS/images/cover.jpg'), 'OEBPS/Images/Cover.JPG');
    assert.equal(findZipKey({ 'a.xhtml': 1 }, 'b.xhtml'), null);
    assert.equal(findZipKey({ 'a.xhtml': 1 }, 'toString'), null);
    assert.equal(findZipKey({ 'a.xhtml': 1 }, 'constructor'), null);
  });
});

describe('book progress', () => {
  const weights = [100, 300, 600];

  it('weighs chapters by their size', () => {
    assert.equal(bookProgress(weights, 3, { spineIndex: 0, fraction: 1 }), 0.1);
    assert.equal(bookProgress(weights, 3, { spineIndex: 2, fraction: 0.5 }), 0.7);
    assert.equal(bookProgress(weights, 3, { spineIndex: 2, fraction: 1 }), 1);
  });

  it('turns a share of the book back into a place', () => {
    assert.deepEqual(progressToLocation(weights, 3, 0.7), { spineIndex: 2, fraction: 0.5 });
    assert.deepEqual(progressToLocation(weights, 3, 0), { spineIndex: 0, fraction: 0 });
    for (const p of [0.05, 0.25, 0.4, 0.99]) {
      assert.ok(Math.abs(bookProgress(weights, 3, progressToLocation(weights, 3, p)) - p) < 1e-9);
    }
  });

  it('pages and fractions round-trip', () => {
    assert.equal(countPages(5872, 592), 10);
    assert.equal(countPages(592, 592), 1);
    for (let p = 0; p < 10; p++) assert.equal(pageForFraction(fractionForPage(p, 10), 10), p);
    assert.equal(pageForFraction(1, 10), 9);
  });

  it('estimates whole-book pages, spread labels, and TOC page numbers', () => {
    const bookWeights = [1800, 5400, 10800]; // 18000 bytes => 10 estimated pages
    assert.equal(estimateBookPages(bookWeights, 3), 10);
    assert.deepEqual(
      estimateCurrentBookPage(bookWeights, 3, { spineIndex: 0, fraction: 0 }),
      { page: 1, total: 10 },
    );
    assert.deepEqual(
      estimateCurrentBookPage(bookWeights, 3, { spineIndex: 2, fraction: 1 }),
      { page: 10, total: 10 },
    );

    assert.deepEqual(formatChapterPageStatus(0, 4, 1), {
      rangeLabel: 'Página 1 de 4',
      leftLabel: '3 págs. restantes no capítulo',
      leftCount: 3,
    });
    assert.deepEqual(formatChapterPageStatus(3, 4, 1), {
      rangeLabel: 'Página 4 de 4',
      leftLabel: 'Última página do capítulo',
      leftCount: 0,
    });
    assert.deepEqual(formatChapterPageStatus(0, 3, 2), {
      rangeLabel: 'Páginas 1–2 de 6',
      leftLabel: '4 págs. restantes no capítulo',
      leftCount: 4,
    });
    assert.deepEqual(formatChapterPageStatus(2, 3, 2), {
      rangeLabel: 'Páginas 5–6 de 6',
      leftLabel: 'Última página do capítulo',
      leftCount: 0,
    });

    const entries = tocProgressEntries(
      [
        { label: 'Cap. 1', spineIndex: 0, fragment: '', depth: 0 },
        { label: 'Cap. 2', spineIndex: 1, fragment: '', depth: 0 },
        { label: 'Cap. 3', spineIndex: 2, fragment: '', depth: 0 },
      ],
      bookWeights,
      3,
    );
    assert.equal(entries[0].page, 1);
    assert.equal(entries[1].page, 2);
    assert.equal(entries[2].page, 5);
  });
});

describe('reading stats', () => {
  it('counts reading time per day and starts the book once', () => {
    const now = new Date(2026, 11, 13, 20).getTime();
    let stats = createDefaultBookData().stats;
    stats = addReadingTime(stats, 30, now);
    stats = addReadingTime(stats, 30, now + 60_000);
    assert.equal(stats.totalSeconds, 60);
    assert.equal(stats.days[dayKey(now)], 60);
    assert.equal(stats.startedAt, now);
  });

  it('only counts steady forward reading, at a pace a person can read', () => {
    const base = createDefaultBookData().stats;
    assert.equal(addReadWeight(base, 100, 120, 1000).readWeight, 20);
    assert.equal(addReadWeight(base, 120, 100, 1000).readWeight, 0, 'backwards');
    assert.equal(addReadWeight(base, 100, 500, 1000).readWeight, 0, 'a jump');
    assert.equal(addReadWeight(base, 100, 120, 1000, 0.03, 5).readWeight, 5, 'a skim');
  });

  it('estimates time left only after enough reading', () => {
    const stats = { ...createDefaultBookData().stats, totalSeconds: 60, readWeight: 600 };
    assert.equal(estimateSecondsLeft(stats, 1000), null);
    assert.equal(estimateSecondsLeft({ ...stats, totalSeconds: 600 }, 1000), 1000);
    assert.equal(formatDuration(30), 'menos de 1 min');
    assert.equal(formatDuration(125 * 60), '2 h 05 min');
  });

  it('counts a streak that ends today or yesterday', () => {
    const now = new Date(2026, 11, 13, 12).getTime();
    const days = { [dayKey(now - DAY)]: 60, [dayKey(now - 2 * DAY)]: 60, [dayKey(now - 4 * DAY)]: 60 };
    assert.equal(readingStreak(days, now), 2);
    assert.equal(readingStreak({ ...days, [dayKey(now)]: 10 }, now), 3);
    assert.equal(readingStreak({ [dayKey(now - 3 * DAY)]: 60 }, now), 0);
  });
});

describe('book data', () => {
  it('survives broken or partial content', () => {
    assert.deepEqual(parseBookData(''), createDefaultBookData());
    assert.deepEqual(parseBookData('{not json'), createDefaultBookData());
    const data = parseBookData(
      JSON.stringify({
        src: 'media:abc',
        title: 'O Mapa do Vento',
        location: { spineIndex: 2, fraction: 7 },
        bookmarks: [{ id: 'b1', spineIndex: 1, fraction: 0.5, label: 'x' }, { label: 'no id' }],
        stats: { days: { '2026-12-13': 90, junk: 5 } },
      }),
    );
    assert.equal(data.src, 'media:abc');
    assert.equal(data.location.fraction, 1);
    assert.equal(data.bookmarks.length, 1);
    assert.deepEqual(data.stats.days, { '2026-12-13': 90 });
  });

  it('describes the book in the page list', () => {
    const data = { ...createDefaultBookData(), src: 'media:x', author: 'Autora', spineWeights: [1, 1] };
    assert.equal(getBookExcerpt(data), 'Autora · Não iniciado');
    assert.equal(getBookExcerpt({ ...data, location: { spineIndex: 1, fraction: 0 } }), 'Autora · 50% lido');
  });
});

describe('reader prefs', () => {
  it('keeps known values and clamps or drops the rest', () => {
    const prefs = normalizeReaderPrefs({
      theme: 'paper',
      font: 'charter',
      fontSize: 400,
      layout: 'carousel',
      ruler: 'focus',
      turnAnimation: 'curl',
      boldText: true,
      brightness: 0.1,
      letterSpacing: 0.5,
      footerMode: 'book-pages',
      autoHideChrome: false,
    });
    assert.equal(prefs.theme, 'paper');
    assert.equal(prefs.font, 'charter');
    assert.equal(prefs.ruler, 'focus');
    assert.equal(prefs.layout, DEFAULT_READER_PREFS.layout);
    assert.equal(prefs.turnAnimation, 'curl');
    assert.equal(prefs.boldText, true);
    assert.equal(prefs.brightness, 0.5);
    assert.equal(prefs.letterSpacing, 0.1);
    assert.equal(prefs.footerMode, 'book-pages');
    assert.equal(prefs.autoHideChrome, false);
    assert.ok(prefs.fontSize < 400);
    assert.deepEqual(normalizeReaderPrefs(null), DEFAULT_READER_PREFS);
  });

  it('builds book-grade CSS with palettes, bold text, letter spacing, and sup/sub normalization', () => {
    const css = buildReaderCss(
      {
        ...DEFAULT_READER_PREFS,
        theme: 'slate',
        font: 'palatino',
        boldText: true,
        letterSpacing: 0.04,
      },
      READER_PALETTES.slate,
      { columns: 2, width: 1200, height: 800, sidePad: 40, topPad: 48 },
    );
    assert.ok(css.includes(READER_PALETTES.slate.bg));
    assert.ok(css.includes('Palatino'));
    assert.ok(css.includes('font-weight: 500'));
    assert.ok(css.includes('letter-spacing: 0.04em'));
    assert.ok(css.includes('sup, sub'));
    assert.ok(css.includes('column-count: 2'));
  });
});
