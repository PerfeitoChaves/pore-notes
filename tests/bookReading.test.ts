import assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';
import { bookProgress, parseBookData, progressToLocation, tocProgressEntries } from '../src/lib/bookData.ts';
import {
  anchorFractions,
  bookChapters,
  chapterAt,
  chapterDepth,
  chapterPageLabel,
  chapterPages,
  pageCounter,
} from '../src/lib/bookSections.ts';
import { findInText, foldText } from '../src/lib/bookText.ts';
import { PageTurner, SpeedMeter, type Sheet, type TurnHost } from '../src/lib/bookTurn.ts';
import { pageBreaksToColumns } from '../src/lib/epub.ts';
import {
  DEFAULT_READER_PREFS,
  READER_PALETTES,
  buildReaderCss,
  mixHex,
  resolveReaderPalette,
} from '../src/lib/readerPrefs.ts';

const toc = (label: string, spineIndex: number, fragment = '', depth = 0) => ({ label, spineIndex, fragment, depth });

describe('chapters of a book', () => {
  it('finds where anchors sit in a file, as a share of its text', () => {
    const html = `<html><head><title>ignored title</title></head><body>
      <h2 id="a">aaaaaaaaaa</h2><p>${'x'.repeat(90)}</p><!-- id="b" --><a name='b'></a><p>${'y'.repeat(100)}</p></body></html>`;
    const at = anchorFractions(html, ['a', 'b', 'missing']);
    assert.ok((at.get('a') ?? 1) < 0.05);
    assert.ok(Math.abs((at.get('b') ?? 0) - 0.5) < 0.05);
    assert.equal(at.has('missing'), false);
  });

  it('takes several chapters out of one file, in reading order', () => {
    const entries = [toc('Capa', 0), toc('I', 1, 'c1'), toc('II', 1, 'c2'), toc('III', 2)];
    const chapters = bookChapters(entries, [0, 0.1, 0.6, 0]);
    assert.deepEqual(chapters.map((c) => c.label), ['Capa', 'I', 'II', 'III']);
    assert.equal(chapterAt(chapters, { spineIndex: 1, fraction: 0.05 }), 0);
    assert.equal(chapterAt(chapters, { spineIndex: 1, fraction: 0.1 }), 1);
    assert.equal(chapterAt(chapters, { spineIndex: 1, fraction: 0.99 }), 2);
    assert.equal(chapterAt(chapters, { spineIndex: 5, fraction: 0 }), 3);
  });

  it('names a spot after its chapter, not after the part that opens on it', () => {
    const chapters = bookChapters([toc('Parte um', 1), toc('Capítulo 1', 1, '', 1), toc('Capítulo 2', 2, '', 1)], [0, 0, 0]);
    assert.deepEqual(chapters.map((c) => c.label), ['Capítulo 1', 'Capítulo 2']);
  });

  it('leaves the sections inside a chapter out of the count', () => {
    const entries = [toc('1', 0), toc('1.1', 0, 's1', 1), toc('2', 1), toc('2.1', 1, 's2', 1), toc('3', 2)];
    assert.equal(chapterDepth(entries), 0);
    assert.deepEqual(bookChapters(entries, [0, 0.4, 0, 0.5, 0]).map((c) => c.label), ['1', '2', '3']);
  });

  it('counts the pages of a chapter inside its file', () => {
    assert.deepEqual(chapterPages([0, 4, 9], 5, 20), { index: 1, start: 4, end: 9 });
    assert.deepEqual(chapterPages([0, 4, 9], 15, 20), { index: 2, start: 9, end: 20 });
    // The end of a chapter that began in the file before.
    assert.deepEqual(chapterPages([3], 1, 8), { index: -1, start: 0, end: 3 });
    assert.equal(chapterPageLabel(1, 1, 12), '1 de 12 no capítulo');
    assert.equal(chapterPageLabel(3, 4, 12), '3–4 de 12 no capítulo');
    assert.equal(chapterPageLabel(12, 12, 12), 'Última página do capítulo');
    assert.equal(chapterPageLabel(1, 1, 1), 'Página única');
  });
});

describe('page numbers', () => {
  const weights = [100, 100_000, 100_000];

  it('uses the printed edition when the file carries its pages', () => {
    const pages = Array.from({ length: 40 }, (_, i) => ({
      number: 11 + i,
      spineIndex: i < 20 ? 1 : 2,
      fraction: (i % 20) / 20,
    }));
    const counter = pageCounter(weights, 3, pages);
    assert.equal(counter.printed, true);
    assert.deepEqual(counter.at({ spineIndex: 0, fraction: 0.5 }), { page: 1, total: 50 });
    assert.equal(counter.at({ spineIndex: 1, fraction: 0 }).page, 11);
    assert.equal(counter.at({ spineIndex: 1, fraction: 0.07 }).page, 12);
    assert.equal(counter.at({ spineIndex: 2, fraction: 1 }).page, 50);
  });

  it('falls back to an estimate for a broken or partial page list', () => {
    assert.equal(pageCounter(weights, 3, []).printed, false);
    const few = [1, 2, 3].map((number) => ({ number, spineIndex: 1, fraction: number / 10 }));
    assert.equal(pageCounter(weights, 3, few).printed, false);
    const restarted = Array.from({ length: 30 }, (_, i) => ({ number: (i % 15) + 1, spineIndex: 1, fraction: i / 30 }));
    assert.equal(pageCounter(weights, 3, restarted).printed, false);
  });

  it('numbers contents entries by where they start inside the file', () => {
    const entries = tocProgressEntries([toc('I', 1, 'a'), toc('II', 1, 'b')], weights, 3, [0, 0.5]);
    assert.ok(entries[1].page > entries[0].page + 5);
    assert.ok(entries[1].progress > entries[0].progress);
  });
});

describe('the exact place in a book', () => {
  const book = (location: unknown) => parseBookData(JSON.stringify({ version: 1, src: 'media:x', location })).location;

  it('keeps the text offset and drops a broken one', () => {
    assert.deepEqual(book({ spineIndex: 2, fraction: 0.5, at: 1200 }), { spineIndex: 2, fraction: 0.5, at: 1200 });
    assert.equal(book({ spineIndex: 2, fraction: 0.5, at: -3 }).at, undefined);
    assert.equal(book({ spineIndex: 2, fraction: 0.5, at: 'x' }).at, undefined);
    assert.equal(book({ spineIndex: 2, fraction: 0.5 }).at, undefined);
  });

  it('goes from the bar to a place and back', () => {
    const weights = [5000, 60_000, 20_000];
    for (const p of [0, 0.2, 0.77, 1]) {
      assert.ok(Math.abs(bookProgress(weights, 3, progressToLocation(weights, 3, p)) - p) < 0.001);
    }
  });
});

describe('finding text', () => {
  it('ignores accents and case without moving the offsets', () => {
    const text = 'Capitú tinha olhos de ressaca. CAPITU sorriu.';
    assert.equal(foldText(text).length, text.length);
    assert.deepEqual(findInText(text, 'capitu', 10).map((h) => h.at), [0, 31]);
    assert.equal(findInText('São João', 'sao joao', 10).length, 1);
  });

  it('finds a phrase the file breaks across lines', () => {
    const [hit] = findInText('olhos de\n   ressaca', 'de ressaca', 10);
    assert.equal('olhos de\n   ressaca'.slice(hit.at, hit.at + hit.length), 'de\n   ressaca');
  });

  it('stops at the limit and finds nothing for nothing', () => {
    assert.equal(findInText('a a a a a', 'a', 3).length, 3);
    assert.equal(findInText('abc', '   ', 3).length, 0);
  });
});

describe('styles the pages need', () => {
  it('turns page breaks into column breaks', () => {
    assert.match(pageBreaksToColumns('h2 { page-break-before: always }'), /break-before:\s*column/);
    assert.match(pageBreaksToColumns('h2{break-before:page;color:red}'), /break-before:\s*column;color:red/);
    assert.equal(pageBreaksToColumns('p { page-break-inside: avoid }').includes('column'), false);
  });

  it('dresses the page in the colours of the app, softened in the dark', () => {
    const app = { bg: '#19111c', fg: '#f5eff6', muted: '#a090a5', accent: '#f37eba' };
    const dark = resolveReaderPalette('auto', true, app);
    assert.equal(dark.bg, app.bg);
    assert.equal(dark.link, app.accent);
    assert.notEqual(dark.fg, app.fg);
    assert.equal(resolveReaderPalette('auto', false, { ...app, bg: 'oklch(1 0 0)' }), READER_PALETTES.light);
    // The accent goes nowhere but into the styles, so it is whatever they understand.
    assert.deepEqual(resolveReaderPalette('auto', true, { ...app, accent: 'oklch(from #f37eba l c h)' }), { ...dark, link: 'oklch(from #f37eba l c h)' });
    assert.equal(resolveReaderPalette('sepia', true, app), READER_PALETTES.sepia);
    assert.equal(mixHex('#000000', '#ffffff', 0.5), '#808080');
  });

  it('leaves alone what the book set apart, and keeps the phone bars off the text', () => {
    const css = buildReaderCss(
      { ...DEFAULT_READER_PREFS, font: 'literata', align: 'justify' },
      READER_PALETTES.light,
      { columns: 1, width: 400, height: 800, sidePad: 20, topPad: 70, bottomPad: 90 },
    );
    assert.match(css, /:not\(\[data-pore-face\]\)/);
    assert.match(css, /:not\(\[data-pore-align\]\)/);
    assert.match(css, /padding: 70px 20px 90px !important/);
    // Balancing the last line of justified text would open gaps in the others.
    assert.equal(css.includes('text-wrap: pretty'), false);
  });
});

describe('turning pages', () => {
  // Nothing here animates; the turner only makes sure no earlier turn is still running.
  before(() => {
    globalThis.cancelAnimationFrame ??= () => {};
  });

  const el = () => {
    const classes = new Set<string>();
    return {
      style: { transform: '' },
      classList: { add: (c: string) => classes.add(c), remove: (c: string) => classes.delete(c) },
    } as unknown as HTMLElement;
  };
  const sheet = (dir: 1 | -1 = 1): Sheet => ({ el: el(), scroller: { scrollLeft: 0 } as Element, dir });

  function reader(files: number[], dir: 1 | -1 = 1) {
    const sheets = files.map(() => sheet(dir));
    const at = { file: 0, page: 0, settled: 0, by: [] as string[] };
    const host: TurnHost = {
      sheet: () => sheets[at.file],
      neighbour: (way) => sheets[at.file + way] ?? null,
      // Its pages slide: there are no leaves to fold.
      leaf: () => null,
      double: () => null,
      page: () => at.page,
      pageCount: () => files[at.file],
      width: () => 400,
      bookDir: () => dir,
      shift: () => {},
      landed: (way, crossed, by) => {
        at.by.push(by);
        if (crossed) {
          at.file += way;
          at.page = way === 1 ? 0 : files[at.file] - 1;
        } else at.page += way;
      },
      settled: () => {
        at.settled += 1;
      },
    };
    return { at, sheets, turner: new PageTurner(host) };
  }

  it('goes through a file, into the next one and back to its last page', () => {
    const { at, turner } = reader([2, 3]);
    assert.equal(turner.turn(1, false), true);
    assert.deepEqual([at.file, at.page], [0, 1]);
    turner.turn(1, false);
    assert.deepEqual([at.file, at.page], [1, 0]);
    turner.turn(-1, false);
    assert.deepEqual([at.file, at.page], [0, 1]);
    assert.equal(at.settled, 3);
  });

  it('says when there is no page that way', () => {
    const { at, turner } = reader([1]);
    assert.equal(turner.turn(1, false), false);
    assert.equal(turner.turn(-1, false), false);
    assert.deepEqual([at.file, at.page], [0, 0]);
  });

  it('follows the finger one to one, and slides two files side by side', () => {
    const { sheets, turner } = reader([2, 1]);
    turner.grab();
    turner.drag(120);
    assert.equal(sheets[0].scroller.scrollLeft, 120);
    turner.cancel();
    turner.turn(1, false);
    turner.grab();
    turner.drag(100);
    assert.equal(sheets[0].el.style.transform, 'translate3d(-100px, 0, 0)');
    assert.equal(sheets[1].el.style.transform, 'translate3d(300px, 0, 0)');
    // Against the cover the page gives less than it is pulled.
    turner.cancel();
    assert.equal(sheets[0].el.style.transform, '');
    assert.equal(sheets[1].el.style.transform, '');
  });

  /** With turns that take their time, and so are still on their way when the next thing happens. */
  function animated(run: () => void) {
    const page = globalThis as unknown as Record<string, unknown>;
    const { document, requestAnimationFrame } = page;
    Object.assign(page, { document: { documentElement: { dataset: {} } }, requestAnimationFrame: () => 1 });
    try {
      run();
    } finally {
      Object.assign(page, { document, requestAnimationFrame });
    }
  }

  it('tells whose each turn was, also of one overtaken by the next', () => {
    animated(() => {
      const { at, turner } = reader([5]);
      turner.turn(1, true, 'voice');
      turner.turn(1, true);
      assert.deepEqual([at.page, at.by], [1, ['voice']]);
      turner.arrive();
      assert.deepEqual([at.page, at.by, turner.busy, at.settled], [2, ['voice', 'reader'], false, 1]);
      // Caught by a finger and pulled over, the voice's turn is the reader's.
      turner.turn(1, true, 'voice');
      turner.grab();
      turner.drag(300);
      turner.release(300, 0);
      turner.arrive();
      assert.deepEqual([at.page, at.by.at(-1)], [3, 'reader']);
    });
  });

  it('comes to rest on the last page, however fast it was asked for one more', () => {
    animated(() => {
      const { at, turner } = reader([2]);
      turner.turn(1, true);
      assert.equal(turner.turn(1, true), false);
      assert.deepEqual([at.page, turner.busy, at.settled], [1, false, 1]);
      // With nothing on its way there is nothing to end.
      turner.arrive();
      assert.deepEqual([at.page, at.settled], [1, 1]);
    });
  });

  it('mirrors everything in a book read from right to left', () => {
    const { sheets, turner } = reader([3], -1);
    turner.grab();
    turner.drag(150);
    assert.equal(sheets[0].scroller.scrollLeft, -150);
    turner.cancel();
    turner.turn(1, false);
    assert.equal(sheets[0].scroller.scrollLeft, -400);
  });

  it('reads the finger speed, and none when it rested before lifting', () => {
    const meter = new SpeedMeter();
    meter.reset(0, 300);
    for (let t = 16; t <= 96; t += 16) meter.add(t, 300 - t);
    assert.ok(Math.abs(meter.speed(100) + 1) < 0.01);
    assert.equal(meter.speed(400), 0);
  });
});
