// Pages that turn as paper does, for who prefers that to sliding: the leaf is lifted by its edge, folds
// over with the finger, and the next page is under it. At rest it is the same page as ever.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openApp, skip } from './app.mjs';
import { epub, look, openBook, pretendVoice, rested } from './book.mjs';

test('Turning pages as leaves', { skip, timeout: 120000, concurrency: 2 }, async (t) => {
  const { devices } = await import('playwright-core');
  const { browser, url } = await openApp(t);

  const start = async (options, prefs = { turnAnimation: 'curl' }, book = epub(), ...scripts) => {
    const page = await (await browser.newContext({ locale: 'pt-BR', ...options })).newPage();
    page.setDefaultTimeout(8000);
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    if (prefs) await page.addInitScript((p) => localStorage.setItem('pore.reader.prefs.v1', p), JSON.stringify(prefs));
    for (const script of scripts) await page.addInitScript(script);
    await openBook(page, url, book);
    return { page, errors };
  };
  /** Waits for the leaves to be ready: the chapter is laid out a second time, page for page. */
  const ready = (page) => page.waitForFunction(() => {
    const [now, copy] = ['.is-current', '.is-current + .is-double'].map((kind) =>
      document.querySelector(`.book-sheet${kind} iframe`)?.contentDocument?.scrollingElement?.scrollWidth);
    return now > 0 && now === copy;
  });
  /** Waits for the bars to be gone from the page, faded and all. */
  const bare = (page) => page.waitForFunction(() =>
    [...document.querySelectorAll('.book-page.is-immersive > .book-bar, .book-page.is-immersive > .book-foot')]
      .filter((bar) => getComputedStyle(bar).opacity === '0').length === 2);
  /** The screen as the reader sees it. */
  const picture = async (page) => (await page.screenshot({ scale: 'css', animations: 'allow' })).toString('base64');
  /** Compares two pictures inside a box: the most a dot of one differs from the same dot of the other. */
  const apart = (page, one, other, box) => page.evaluate(async ([a, b, { x, y, width, height }]) => {
    const [p, q] = await Promise.all([a, b].map(async (data) => {
      const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob());
      const ctx = new OffscreenCanvas(image.width, image.height).getContext('2d');
      ctx.drawImage(image, 0, 0);
      return ctx.getImageData(x, y, width, height).data;
    }));
    let most = 0;
    for (let i = 0; i < p.length; i++) most = Math.max(most, Math.abs(p[i] - q[i]));
    return most;
  }, [one, other, box]);
  /**
   * Looks for what is in a box of one picture in another, up to `far` px to its right (or to its left,
   * below zero): how alike they are where they are most, 1 for the same words and 0 for others, and
   * how far that is.
   */
  const find = (page, one, box, other, far) => page.evaluate(async ([a, { x, y, width, height }, b, far]) => {
    const [way, room] = [Math.sign(far), Math.abs(far)];
    const [p, q] = await Promise.all([a, b].map(async (data) => {
      const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob());
      const ctx = new OffscreenCanvas(image.width, image.height).getContext('2d');
      ctx.drawImage(image, 0, 0);
      const { data: dots } = ctx.getImageData(x - (way < 0 ? room : 0), y, width + room, height);
      return (across, down) => dots[(down * (width + room) + across + (way < 0 ? room : 0)) * 4];
    }));
    let best = { alike: -1, away: 0 };
    for (let away = 0; away <= room; away++) {
      let [n, sp, sq, pq, pp, qq] = [0, 0, 0, 0, 0, 0];
      for (let down = 0; down < height; down += 2) {
        for (let across = 0; across < width; across += 2) {
          const [v, w] = [p(across, down), q(across + way * away, down)];
          n++; sp += v; sq += w; pq += v * w; pp += v * v; qq += w * w;
        }
      }
      const alike = (n * pq - sp * sq) / Math.sqrt((n * pp - sp * sp) * (n * qq - sq * sq));
      if (alike > best.alike) best = { alike, away };
    }
    return best;
  }, [one, box, other, far]);
  /** The darkest and the lightest dot of a picture inside a box. */
  const tones = (page, one, box) => page.evaluate(async ([a, { x, y, width, height }]) => {
    const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${a}`)).blob());
    const ctx = new OffscreenCanvas(image.width, image.height).getContext('2d');
    ctx.drawImage(image, 0, 0);
    const { data } = ctx.getImageData(x, y, width, height);
    let [dark, bright] = [255, 0];
    for (let i = 0; i < data.length; i += 4) {
      const seen = 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
      dark = Math.min(dark, seen);
      bright = Math.max(bright, seen);
    }
    return { dark, bright };
  }, [one, box]);
  /** From now on writes down what each frame shows of the leaf: how far its edge is from the left, or null
      for none, and how much its crease leans, above zero when the lower corner goes first. */
  const watch = (page) => page.evaluate(() => {
    window.seen = [];
    window.leans = [];
    const step = () => {
      const leaf = document.querySelector('.book-frame-wrap[data-fold]') && document.querySelector('.book-fold-leaf');
      window.seen.push(leaf ? leaf.getBoundingClientRect().left : null);
      if (leaf) window.leans.push(new DOMMatrix(getComputedStyle(leaf.parentElement).transform).b);
      window.watching = requestAnimationFrame(step);
    };
    cancelAnimationFrame(window.watching);
    step();
  });
  const seen = (page) => page.evaluate(() => window.seen.splice(0).filter((x) => x !== null));
  const leans = (page) => page.evaluate(() => window.leans.splice(0));
  /** What a turn left behind on the page. */
  const left = (page) => page.evaluate(() => ({
    fold: document.querySelectorAll('[data-fold]').length,
    shown: [...document.querySelectorAll('.book-sheet:not(.is-current), .book-fold, .book-fold *')].filter((el) => getComputedStyle(el).visibility === 'visible').length,
    cut: [...document.querySelectorAll('.book-sheet')].filter((el) => el.style.clipPath || el.style.transform).length,
  }));
  const NOTHING = { fold: 0, shown: 0, cut: 0 };

  await Promise.all([
    t.test('on a phone', async () => {
      const { page, errors } = await start({ ...devices['Pixel 7'], colorScheme: 'light' }, null);
      const { width, height } = page.viewportSize();
      const touch = await page.context().newCDPSession(page);
      const finger = (type, x, y = height * 0.7) => touch.send('Input.dispatchTouchEvent', {
        type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }],
      });
      const pull = async (from, to, y) => {
        await finger('touchStart', from, y);
        for (let i = 1; i <= 8; i++) {
          await finger('touchMove', from + ((to - from) * i) / 8, y);
          await page.waitForTimeout(12);
        }
      };
      const settings = page.getByRole('dialog', { name: 'Temas e ajustes' });

      // Pages slide until one asks for leaves, and there is no second copy of anything until then.
      await bare(page);
      assert.equal((await rested(page)).page, 0);
      assert.equal(await page.locator('.book-sheet.is-double, .book-fold').count(), 0);
      const first = await picture(page);
      await page.touchscreen.tap(width / 2, height / 2);
      await page.getByRole('button', { name: 'Ajustes' }).click();
      assert.equal(await settings.getByRole('radio', { name: 'Deslizar', exact: true }).getAttribute('aria-checked'), 'true');
      await settings.getByRole('radio', { name: 'Folhear', exact: true }).click();
      await page.evaluate(() => window.dispatchEvent(new CustomEvent('pore:android-back', { cancelable: true })));
      await settings.waitFor({ state: 'detached' });
      await page.touchscreen.tap(width / 2, height / 2);
      await bare(page);
      await ready(page);
      await rested(page);
      const page1 = { x: 0, y: 0, width, height };
      assert.equal(await apart(page, await picture(page), first, page1), 0, 'at rest it is the same page');

      // Half way through a pull there are two pages on the screen, and the back of a leaf between them.
      await pull(width * 0.95, width * 0.45);
      await page.waitForTimeout(150);
      const held = await picture(page);
      const during = await look(page);
      assert.deepEqual([during.page, during.sliding], [0, true]);
      const row = { y: Math.round(height * 0.7) - 60, height: 120 };
      const edge = { x: 0, width: Math.round(width * 0.3), ...row };
      const beyond = { x: Math.round(width * 0.93), width: Math.floor(width * 0.07), y: Math.round(height * 0.3), height: Math.round(height * 0.4) };
      assert.ok((await tones(page, first, edge)).dark < 90, 'there are words there');
      assert.ok(await apart(page, held, first, edge) < 3, 'the page that is being turned stays where it was');
      const back = await tones(page, held, { x: Math.round(width * 0.56), width: Math.round(width * 0.1), ...row });
      assert.ok(back.dark > 190, `the back of the leaf is paper: ${JSON.stringify(back)}`);

      // Given up, it lies down again and nothing is left of it.
      await finger('touchMove', width * 0.9);
      await page.waitForTimeout(150);
      await finger('touchEnd');
      assert.equal((await rested(page)).page, 0);
      assert.deepEqual(await left(page), NOTHING);
      assert.equal(await apart(page, await picture(page), first, page1), 0);

      // Turned, the page is the one that was under it.
      await pull(width * 0.95, width * 0.35);
      await finger('touchEnd');
      let now = await rested(page);
      assert.deepEqual([now.page, now.square, await left(page)], [1, true, NOTHING]);
      const second = await picture(page);
      assert.ok(await apart(page, second, first, beyond) > 90, 'another page');
      assert.ok(await apart(page, held, second, beyond) < 30, 'it was there all along, a little in the shade of the leaf');

      // Pulled back, the leaf comes in from the left with the page before on it.
      await pull(width * 0.1, width * 0.9);
      await page.waitForTimeout(150);
      const coming = await picture(page);
      assert.ok(await apart(page, coming, first, { x: 0, width: Math.round(width * 0.3), ...row }) < 3, 'the page before');
      assert.ok(await apart(page, coming, second, { ...beyond, x: Math.round(width * 0.985), width: 4 }) < 60, 'over this one');
      await finger('touchEnd');
      assert.deepEqual([(await rested(page)).page, await left(page)], [0, NOTHING]);

      // A tap turns it too: the leaf goes over by itself, always onwards.
      await watch(page);
      await page.touchscreen.tap(width * 0.93, height / 2);
      assert.equal((await rested(page)).page, 1);
      const went = await seen(page);
      assert.ok(went.length > 5, `seen in ${went.length} frames`);
      assert.ok(went.every((x, i) => i === 0 || x <= went[i - 1] + 0.5), `goes on to the left: ${went.map(Math.round)}`);
      assert.ok(went.at(-1) < 0, 'and out of the page');
      await page.touchscreen.tap(width * 0.07, height / 2);
      assert.equal((await rested(page)).page, 0);
      const came = await seen(page);
      assert.ok(came.length > 5 && came[0] < 0 && came.at(-1) > width * 0.8, `comes back: ${came.map(Math.round)}`);

      // Three quick taps are three pages.
      for (let i = 0; i < 3; i++) {
        await page.touchscreen.tap(width * 0.93, height / 2);
        await page.waitForTimeout(140);
      }
      assert.deepEqual([(await rested(page)).page, await left(page)], [3, NOTHING]);

      // On through the end of the file, where the leaf uncovers the next one, and back.
      for (let i = 0; i < 40 && (await rested(page)).first.slice(0, 7) !== 'A volta'; i++) {
        await seen(page);
        await page.touchscreen.tap(width * 0.93, height / 2);
      }
      now = await rested(page);
      assert.deepEqual([now.chapter, now.page, now.first], ['A volta', 0, 'A volta']);
      assert.ok((await seen(page)).length > 5, 'the leaf turned into the next file');
      assert.deepEqual(await left(page), NOTHING);
      await ready(page);
      await page.touchscreen.tap(width * 0.07, height / 2);
      now = await rested(page);
      assert.equal(now.chapter, 'O rio');
      assert.ok((await seen(page)).length > 5, 'and back into the one before');
      assert.deepEqual([await left(page), errors], [NOTHING, []]);
    }),

    t.test('on a computer', async () => {
      const { page, errors } = await start({ viewport: { width: 1280, height: 800 }, colorScheme: 'light' }, undefined, undefined, pretendVoice);
      await rested(page);
      await ready(page);

      // The paper is all the room the book has, not only the column of its words.
      const boxOf = (what) => page.locator(what).evaluate((el) => { const { left, top, width, height } = el.getBoundingClientRect(); return [left, top, width, height].map(Math.round); });
      assert.deepEqual(await boxOf('.book-fold'), await boxOf('.book-body'));

      await watch(page);
      await page.keyboard.press('ArrowRight');
      assert.equal((await rested(page)).page, 1);
      assert.ok((await seen(page)).length > 5);
      assert.ok(Math.max(...await leans(page)) > 0.05, 'by its lower corner, as a hand does it');
      await page.keyboard.press('ArrowLeft');
      assert.equal((await rested(page)).page, 0);
      assert.ok((await seen(page)).length > 5);
      // A click in the middle calls the bars. It is no hand on the leaf, however high on the page.
      const paper = await page.locator('.book-frame-wrap').boundingBox();
      await leans(page);
      const askForBars = () => page.mouse.click(paper.x + paper.width / 2, paper.y + paper.height * 0.12);
      await askForBars();
      await page.keyboard.press('ArrowRight');
      await rested(page);
      assert.ok(Math.min(...await leans(page)) > -0.01, 'still by its lower corner');
      await page.keyboard.press('ArrowLeft');
      await rested(page);

      // The page is still made of words: one is picked and marked, and the mark is on both copies of it.
      const word = await page.evaluate(() => {
        const frame = document.querySelector('.book-sheet.is-current iframe');
        const range = frame.contentDocument.createRange();
        const text = frame.contentDocument.querySelector('p').firstChild;
        range.setStart(text, 0);
        range.setEnd(text, 6);
        const box = range.getBoundingClientRect();
        const at = frame.getBoundingClientRect();
        return { x: at.left + box.left + box.width / 2, y: at.top + box.top + box.height / 2 };
      });
      await page.mouse.dblclick(word.x, word.y);
      assert.equal(await page.evaluate(() => String(document.querySelector('.book-sheet.is-current iframe').contentWindow.getSelection()).trim()), 'Trecho');
      await page.getByRole('button', { name: /^Marcar em amarelo|^Amarelo/ }).first().click();
      const marked = () => page.evaluate(() => ['.is-current', '.is-current + .is-double'].map((kind) =>
        document.querySelector(`.book-sheet${kind} iframe`)?.contentDocument.querySelector('[data-pore-mark]')?.textContent));
      await page.waitForFunction(() => document.querySelector('.book-sheet.is-current + .is-double iframe')?.contentDocument?.querySelector('[data-pore-mark]'));
      assert.deepEqual(await marked(), ['Trecho', 'Trecho']);

      // So is what the voice says, and what was looked for: a leaf that comes back has it on it.
      // The bar of the voice takes some room, so the pages may have to be laid out again first.
      const both = async (name, text) => {
        await ready(page);
        await page.waitForFunction(([name, text]) => ['.is-current', '.is-current + .is-double'].every((kind) => {
          const lit = document.querySelector(`.book-sheet${kind} iframe`)?.contentWindow.CSS.highlights.get(name);
          return [...(lit ?? [])].map(String).join() === text;
        }), [name, text]).catch(() => assert.fail(`"${text}" is not lit on both copies`));
      };
      await page.keyboard.press('l');
      await both('pore-voice', 'A partida');
      await page.locator('.book-listen').getByRole('button', { name: 'Encerrar leitura em voz alta' }).click();
      await both('pore-voice', '');
      await askForBars();
      await page.locator('.book-page').getByRole('button', { name: /Buscar/ }).first().click();
      await page.locator('.book-panel input').first().fill('trecho 1.2');
      await page.locator('.book-panel mark, .book-panel .book-search-hit').first().click();
      await both('pore-search', 'Trecho 1.2');
      assert.deepEqual([await left(page), errors], [NOTHING, []]);
    }),

    ...[false, true].map((toLeft) => t.test(toLeft ? 'and in one that reads to the left' : 'in a book open on two pages', async () => {
      // Touched, for a leaf to be held half way.
      const { page, errors } = await start(
        { viewport: { width: 1700, height: 960 }, colorScheme: 'light', hasTouch: true },
        { turnAnimation: 'curl', layout: 'spread' },
        epub(60, 16, toLeft),
      );
      await rested(page);
      const { x, y, width, height } = await page.locator('.book-frame-wrap').boundingBox();
      /** From where the book begins (0) to where it goes on (1). */
      const across = (share) => x + width * (toLeft ? 1 - share : share);
      const box = (from, to) => ({ x: Math.round(Math.min(across(from), across(to))), y: Math.round(y) + 60, width: Math.round(width * (to - from)), height: Math.round(height) - 120 });
      const open = { x: Math.round(x), y: Math.round(y), width: Math.round(width), height: Math.round(height) };
      const touch = await page.context().newCDPSession(page);
      const finger = (type, share) => touch.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: across(share), y: y + height / 2 }] });
      const pull = async (from, to) => {
        await finger('touchStart', from);
        for (let i = 1; i <= 8; i++) {
          await finger('touchMove', from + ((to - from) * i) / 8);
          await page.waitForTimeout(12);
        }
        await page.waitForTimeout(200);
      };
      /** Every leaf has its pages, on both sides. */
      const printed = () => page.waitForFunction(() => {
        const [now, copy, back] = ['.book-sheet.is-current', '.book-sheet.is-current + .is-double', '.book-fold .is-back'].map((sheet) =>
          document.querySelector(`${sheet} iframe`)?.contentDocument?.scrollingElement?.scrollWidth);
        return now > 0 && now === copy && now === back;
      });
      await printed();
      await page.touchscreen.tap(x + width / 2, y + height / 2);
      await bare(page);
      const first = await picture(page);

      // Only the leaf the book goes on from is lifted, and it goes over the spine onto the page across.
      await pull(0.97, 0.09);
      const over = await picture(page);
      assert.ok(await apart(page, over, first, box(0, 0.04)) < 3, 'the page across is still there');
      await finger('touchEnd');
      const now = await rested(page);
      assert.deepEqual([Math.abs(now.page), now.square, await left(page)], [1, true, NOTHING]);
      const second = await picture(page);

      // What it had on its back is what is read across the spine now. Held where it is about to lie down, it is there to the letter.
      assert.ok(await apart(page, second, first, box(0.06, 0.44)) > 150, 'other words');
      await pull(0.03, 0.05);
      const lifted = await picture(page);
      assert.ok(await apart(page, lifted, second, box(0.62, 0.92)) < 3, 'the page beneath stays');
      const printedOn = (what) => find(page, what, box(0.06, 0.44), lifted, toLeft ? -60 : 60);
      const [right, wrong] = [await printedOn(second), await printedOn(first)];
      assert.ok(right.alike > 0.6 && wrong.alike < 0.3, `and the one across is on the back of the leaf: ${JSON.stringify([right, wrong])}`);
      await finger('touchMove', 0.02);
      await finger('touchEnd');
      assert.deepEqual([Math.abs((await rested(page)).page), await left(page)], [1, NOTHING]);
      assert.equal(await apart(page, await picture(page), second, open), 0);

      // Turned back whole, it is the first opening again.
      await watch(page);
      await page.keyboard.press(toLeft ? 'ArrowRight' : 'ArrowLeft');
      assert.equal(Math.abs((await rested(page)).page), 0);
      const came = (await seen(page)).map((edge) => (toLeft ? 1 - (edge + width / 2 - x) / width : (edge - x) / width));
      assert.ok(came.length > 5 && came[0] < 0.4 && came.at(-1) > 0.6, `comes back over the spine: ${came.map((share) => share.toFixed(2))}`);
      assert.equal(await apart(page, await picture(page), first, open), 0);
      assert.deepEqual([await left(page), errors], [NOTHING, []]);
    })),

    t.test('that a phone has learnt to draw before the first of them is lifted', async () => {
      // Writes down each frame that has a leaf in it: how much of it is seen, how many corners are left
      // to the page beneath, and whether that is a page of the book.
      const { page, errors } = await start({ ...devices['Pixel 7'], colorScheme: 'light' }, undefined, epub(60, 16, false, true), () => {
        if (window !== window.top) return;
        window.leaves = [];
        const step = () => {
          requestAnimationFrame(step);
          const fold = document.querySelector('.book-fold.is-folding');
          if (!fold) return;
          const beneath = document.querySelector('.is-uncovered');
          window.leaves.push({ seen: Number(getComputedStyle(fold).opacity), corners: beneath?.style.clipPath.split(',').length, read: Boolean(beneath?.matches('.book-sheet')) });
        };
        step();
      });
      const leaves = () => page.evaluate(() => window.leaves.splice(0));
      // The first one there is to turn is the cover, that has nothing of its file under it.
      assert.equal((await rested(page)).first, 'O papel');
      await page.waitForFunction(() => window.leaves.length > 0).catch(() => assert.fail('no leaf was folded beforehand'));
      assert.equal((await rested(page)).first, 'O papel');
      const tried = await leaves();
      assert.ok(tried.every(({ seen, read }) => seen > 0 && seen < 1 / 255 && !read), `nobody sees it: ${JSON.stringify(tried)}`);
      assert.deepEqual([...new Set(tried.map(({ corners }) => corners))].sort(), [3, 4, 5], 'with the page beneath cut in every way it may be');
      assert.ok(tried.length < 8, `it is soon over: ${tried.length} frames`);
      assert.deepEqual(await left(page), NOTHING);

      // Once learnt, it is known: the next chapter does not do it again.
      const { width, height } = page.viewportSize();
      await page.touchscreen.tap(width * 0.93, height / 2);
      assert.equal((await rested(page)).first, 'A partida');
      const turned = await leaves();
      assert.ok(turned.length > 5 && turned.every(({ seen, read }) => seen === 1 && read), `this one is seen: ${JSON.stringify(turned)}`);
      await ready(page);
      await page.waitForTimeout(900);
      assert.deepEqual([await leaves(), errors], [[], []]);
    }),

    t.test('for who asked the system for less motion', async () => {
      const { page, errors } = await start({ viewport: { width: 1000, height: 700 }, reducedMotion: 'reduce' });
      await rested(page);
      await watch(page);
      await page.keyboard.press('ArrowRight');
      await page.waitForTimeout(60);
      assert.deepEqual([(await look(page)).page, (await look(page)).sliding], [1, false], 'there at once');
      await page.waitForTimeout(600);
      assert.equal((await seen(page)).length, 0);
      assert.equal(await page.locator('.book-sheet.is-double').count(), 0, 'and nothing is laid out for nothing');
      assert.deepEqual(errors, []);
    }),
  ]);
});
