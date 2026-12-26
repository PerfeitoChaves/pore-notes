// With nobody touching it, the app draws nothing. Each picture of the screen costs battery, and a
// phone that is busy drawing takes a tap for a long press. So an emoji plays for some seconds,
// a caret that waits breathes for some more, and then everything is at rest. So does the light on a
// book's page, once the leaves outside the window have settled.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { openApp, skip, watchScreen } from './app.mjs';
import { openBook, rested } from './book.mjs';

const EMOJI = readdirSync(new URL('../../public/emoji/', import.meta.url)).filter((name) => name.endsWith('.webp'));

test('The screen comes to rest when nobody touches it', { skip, timeout: 60000 }, async (t) => {
  const { browser, url } = await openApp(t);
  const page = await browser.newPage({ viewport: { width: 412, height: 839 } });
  const { drawn, rests } = await watchScreen(browser);

  // The page the app opens with has an animated emoji.
  await page.goto(url);
  await page.locator('.animated-emoji--ready img').first().waitFor();
  assert.ok((await drawn()) > 0, 'the emoji plays');
  await rests('the page');

  // A field may wait for a letter all day. Its caret breathes for some seconds, and is still.
  await page.keyboard.press('Control+k');
  const seconds = await page.locator('.pore-typing-caret-bar.is-idle').evaluate((bar) => {
    const [breath] = bar.getAnimations();
    const { endTime } = breath.effect.getComputedTiming();
    breath.finish();
    return endTime / 1000;
  });
  assert.ok(seconds > 3 && seconds < 6, `the caret breathes for ${seconds} s`);
  await rests('the field');
});

// A busy phone runs what React left for after the drawing later than the picture comes. That used to
// forget that it had come, and the emoji stayed a still one for good.
test('An animated emoji plays also when its picture comes before React is done', { skip, timeout: 60000 }, async (t) => {
  const { browser, url } = await openApp(t);
  const page = await browser.newPage({ viewport: { width: 412, height: 839 } });
  await page.addInitScript(() => {
    const send = MessagePort.prototype.postMessage;
    MessagePort.prototype.postMessage = function (...what) { setTimeout(() => send.apply(this, what), 300); };
  });
  await page.goto(url);
  await page.locator('.animated-emoji--ready img').first().waitFor({ timeout: 15000 });
});

test('Every animated emoji plays for some seconds and stops whole', { skip, timeout: 60000 }, async (t) => {
  const { browser, url } = await openApp(t);
  const page = await browser.newPage();
  await page.goto(url);
  const seen = await page.evaluate((names) => Promise.all(names.map(async (name) => {
    const data = await (await fetch(`/emoji/${name}`)).arrayBuffer();
    const film = new ImageDecoder({ data, type: 'image/webp' });
    await film.tracks.ready;
    await film.completed;
    const { frameCount, repetitionCount } = film.tracks.selectedTrack;
    const paper = new OffscreenCanvas(96, 96).getContext('2d', { willReadFrequently: true });
    let once = 0;
    const ink = [];
    for (let frameIndex = 0; frameIndex < frameCount; frameIndex++) {
      const { image } = await film.decode({ frameIndex });
      once += image.duration / 1e6;
      paper.clearRect(0, 0, 96, 96);
      paper.drawImage(image, 0, 0);
      image.close();
      const { data: dots } = paper.getImageData(0, 0, 96, 96);
      let sum = 0;
      for (let i = 3; i < dots.length; i += 4) sum += dots[i];
      ink.push(sum);
    }
    return { name, seconds: once * (repetitionCount + 1), first: ink[0] / Math.max(...ink), last: ink.at(-1) / Math.max(...ink) };
  })), EMOJI);
  assert.ok(seen.length > 20);
  const wrong = seen.filter((e) => !(e.seconds >= 2.5 && e.seconds < 5.5) || Math.min(e.first, e.last) < 0.5);
  assert.deepEqual(wrong, []);
});

test('The light on a page moves for some seconds and comes to rest', { skip, timeout: 90000 }, async (t) => {
  const { browser, url } = await openApp(t);
  const { drawn, rests } = await watchScreen(browser);
  const read = async (prefs) => {
    const page = await (await browser.newContext({ viewport: { width: 412, height: 839 } })).newPage();
    await page.addInitScript((kept) => localStorage.setItem('pore.reader.prefs.v1', kept), JSON.stringify(prefs));
    await openBook(page, url);
    await page.locator('.book-light').waitFor();
    return page;
  };

  let page = await read({ light: 'sun' });
  assert.ok((await drawn()) > 0, 'leaves sway as the book opens');
  await rests('the open book');
  await page.keyboard.press('ArrowRight');
  // The page itself takes less than half a second to turn.
  await page.waitForTimeout(1200);
  const swaying = await drawn();
  assert.ok(swaying > 4 && swaying < 25, `and as a page is turned: drawn ${swaying * 2} times a second`);
  await rests('the turned page');
  await page.context().close();

  // For who wants it always moving, it is drawn as seldom as it can be and still seem to move.
  page = await read({ light: 'candle', lightMotion: 'always' });
  await page.waitForTimeout(9000);
  const always = await drawn();
  assert.ok(always > 3 && always < 13, `drawn ${always * 2} times a second`);
});

test('A book whose pages fold over draws nothing between one and the next', { skip, timeout: 60000 }, async (t) => {
  const { browser, url } = await openApp(t);
  const { rests } = await watchScreen(browser);
  const page = await (await browser.newContext({ viewport: { width: 412, height: 839 } })).newPage();
  await page.addInitScript(() => localStorage.setItem('pore.reader.prefs.v1', '{"turnAnimation":"curl"}'));
  await openBook(page, url);
  // Each page is laid out twice by now, out of sight.
  await page.locator('.book-sheet.is-current + .is-double iframe').waitFor({ state: 'attached' });
  await rests('the open book');
  await page.keyboard.press('ArrowRight');
  assert.equal((await rested(page)).page, 1);
  await rests('the turned page');
});
