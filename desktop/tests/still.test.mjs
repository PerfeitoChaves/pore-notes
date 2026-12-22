// With nobody touching it, the app draws nothing. Each picture of the screen costs battery, and a
// phone that is busy drawing takes a tap for a long press. So an emoji plays for some seconds,
// a caret that waits breathes for some more, and then everything is at rest.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { openApp, skip } from './app.mjs';

const EMOJI = readdirSync(new URL('../../public/emoji/', import.meta.url)).filter((name) => name.endsWith('.webp'));

test('The screen comes to rest when nobody touches it', { skip, timeout: 60000 }, async (t) => {
  const { browser, url } = await openApp(t);
  const page = await browser.newPage({ viewport: { width: 412, height: 839 } });
  const tracing = await browser.newBrowserCDPSession();
  /** How many times Chrome drew the screen in half a second. */
  const drawn = async () => {
    const events = [];
    const take = ({ value }) => events.push(...value);
    tracing.on('Tracing.dataCollected', take);
    await tracing.send('Tracing.start', { transferMode: 'ReportEvents', traceConfig: { includedCategories: ['viz'] } });
    await page.waitForTimeout(500);
    const told = new Promise((resolve) => tracing.once('Tracing.tracingComplete', resolve));
    await tracing.send('Tracing.end');
    await told;
    tracing.off('Tracing.dataCollected', take);
    return events.filter((e) => e.name === 'Display::DrawAndSwap' && e.ph !== 'E').length;
  };
  /** Waits for a whole second in which nothing was drawn. */
  const rests = async (what) => {
    const began = Date.now();
    for (let still = 0; still < 2; ) {
      const times = await drawn();
      still = times ? 0 : still + 1;
      assert.ok(still || Date.now() - began < 9000, `${what} is still drawn ${times * 2} times a second`);
    }
  };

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
