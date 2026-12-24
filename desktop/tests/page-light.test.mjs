// Reading by a light, for who wants one: the sun or the moon through a window, rain on the glass,
// a candle, a lamp. It is seen on the page and never felt: pages turn and words are picked under it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openApp, skip } from './app.mjs';
import { openBook, rested } from './book.mjs';

test('Reading by a light', { skip, timeout: 120000, concurrency: 2 }, async (t) => {
  const { devices } = await import('playwright-core');
  const { browser, url } = await openApp(t);

  const start = async (options) => {
    const page = await (await browser.newContext({ locale: 'pt-BR', ...options })).newPage();
    page.setDefaultTimeout(8000);
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await openBook(page, url);
    return { page, errors };
  };
  const light = (page) => page.locator('.book-page > .book-light');
  const settings = (page) => page.getByRole('dialog', { name: 'Temas e ajustes' });
  const lights = (page) => settings(page).getByRole('radiogroup', { name: 'Luz na página' });
  const choose = (page, name) => lights(page).getByRole('radio', { name, exact: true }).click();
  const move = (page, name) => settings(page).getByRole('radiogroup', { name: 'Movimento da luz' }).getByRole('radio', { name, exact: true }).click();
  /** The light as it is painted, as of a new frame: until there is one, it stands still while it moves. */
  const painted = (page) => light(page).evaluate(async (canvas) => {
    await new Promise(requestAnimationFrame);
    return canvas.toDataURL();
  });
  /** Waits for it to stop moving. */
  const settled = async (page) => {
    let last = '';
    for (let same = 0; same < 4; ) {
      await page.waitForTimeout(80);
      const now = await painted(page);
      same = now === last ? same + 1 : 0;
      last = now;
    }
    return last;
  };
  /** The dots of a strip of the screen, as the reader sees them: the darkest, the lightest, and their mean. */
  const look = async (page, clip) => {
    const shot = (await page.screenshot({ clip, scale: 'css', animations: 'allow' })).toString('base64');
    return page.evaluate(async (data) => {
      const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob());
      const ctx = new OffscreenCanvas(image.width, image.height).getContext('2d');
      ctx.drawImage(image, 0, 0);
      const { data: dots } = ctx.getImageData(0, 0, image.width, image.height);
      let [dark, bright, red, blue] = [255, 0, 0, 0];
      for (let i = 0; i < dots.length; i += 4) {
        const seen = 0.2126 * dots[i] + 0.7152 * dots[i + 1] + 0.0722 * dots[i + 2];
        dark = Math.min(dark, seen);
        bright = Math.max(bright, seen);
        red += dots[i];
        blue += dots[i + 2];
      }
      return { dark, bright, red: (red * 4) / dots.length, blue: (blue * 4) / dots.length };
    }, shot);
  };

  await Promise.all([
    t.test('on a phone', async () => {
      const { page, errors } = await start({ ...devices['Pixel 7'], colorScheme: 'light' });
      const { width, height } = page.viewportSize();
      /** Waits for the bars to be gone from the page, faded and all. */
      const bare = () => page.waitForFunction(() =>
        [...document.querySelectorAll('.book-page.is-immersive > .book-bar, .book-page.is-immersive > .book-foot')]
          .filter((bar) => getComputedStyle(bar).opacity === '0').length === 2);
      const openSettings = async () => {
        await bare();
        await page.touchscreen.tap(width / 2, height / 2);
        await page.getByRole('button', { name: 'Ajustes' }).click();
        // All the way up, for its pictures to be compared.
        await settings(page).evaluate((panel) => Promise.all(panel.getAnimations().map((a) => a.finished)));
      };
      const back = () => page.evaluate(() => !window.dispatchEvent(new CustomEvent('pore:android-back', { cancelable: true })));
      /** The blank margin at the left of the page. */
      const margin = { x: 2, y: 4, width: 8, height: height - 8 };

      // A page is only a page until a light is chosen.
      await bare();
      assert.equal(await light(page).count(), 0);
      const plain = await look(page, margin);
      assert.ok(plain.bright - plain.dark < 1, `the paper is even: ${JSON.stringify(plain)}`);

      await openSettings();
      assert.equal(await lights(page).getByRole('radio', { checked: true }).innerText(), 'Nenhuma');
      const cards = await lights(page).getByRole('radio').evaluateAll((all) => all.map((card) => {
        const box = card.getBoundingClientRect();
        const label = card.querySelector('.book-theme-label');
        return { name: card.textContent.trim(), left: box.left, right: box.right, width: box.width, cut: label.scrollWidth > label.clientWidth + 1 };
      }));
      assert.deepEqual(cards.map((c) => c.name), ['Nenhuma', 'Sol', 'Luar', 'Chuva', 'Vela', 'Abajur']);
      assert.ok(cards.every((c) => c.left >= 0 && c.right <= width && c.width >= 44 && !c.cut), JSON.stringify(cards));

      // It covers the whole screen the book has, but not the panel one chooses it from.
      const blank = { x: 3, y: Math.round(height * 0.62), width: 8, height: Math.round(height * 0.34) };
      const panel = await look(page, blank);
      await choose(page, 'Sol');
      assert.equal(await lights(page).getByRole('radio', { checked: true }).innerText(), 'Sol');
      assert.deepEqual(await light(page).boundingBox(), await page.locator('.book-page').boundingBox());
      await settled(page);
      assert.deepEqual(await look(page, blank), panel, 'the panel is held above the light');

      // Light and shadow fall on the paper; and a finger goes through them, to turn the page.
      assert.equal(await back(), true);
      await settings(page).waitFor({ state: 'detached' });
      await page.touchscreen.tap(width / 2, height / 2);
      await bare();
      const rest = await settled(page);
      const sunlit = await look(page, margin);
      assert.ok(sunlit.bright > plain.bright * 0.95 && sunlit.dark < plain.bright * 0.88, JSON.stringify({ plain, sunlit }));
      assert.equal((await rested(page)).page, 0);
      await page.touchscreen.tap(width * 0.93, height / 2);
      assert.equal((await rested(page)).page, 1);

      // The turned page stirs the leaves, and they settle where they were.
      const blown = await painted(page);
      await page.waitForTimeout(250);
      assert.notEqual(blown, rest);
      assert.notEqual(await painted(page), blown, 'they sway');
      assert.equal(await settled(page), rest);

      // A page on the move comes first: the light is painted while pages rest, never as one slides.
      await page.evaluate(() => {
        const { putImageData } = CanvasRenderingContext2D.prototype;
        window.paints = [];
        CanvasRenderingContext2D.prototype.putImageData = function (...args) {
          const frame = document.querySelector('.book-sheet.is-current iframe');
          window.paints.push(Math.abs(frame.contentDocument.scrollingElement.scrollLeft) % frame.clientWidth);
          return putImageData.apply(this, args);
        };
      });
      for (const key of ['ArrowRight', 'ArrowRight', 'ArrowLeft', 'ArrowLeft']) {
        await page.keyboard.press(key);
        await page.waitForTimeout(700);
      }
      const paints = await page.evaluate(() => window.paints);
      assert.ok(paints.length > 8, `painted ${paints.length} times`);
      assert.deepEqual(paints.filter((slid) => slid > 1), [], 'px a page had slid by when the light was painted');

      // It is there again in the next book, and gone when it is not wanted.
      assert.equal(await back(), true);
      await page.locator('.books-screen-wrap').waitFor();
      await page.getByRole('button', { name: 'Abrir O papel no jardim' }).first().click();
      await light(page).waitFor();
      await openSettings();
      assert.equal(await lights(page).getByRole('radio', { checked: true }).innerText(), 'Sol');
      await choose(page, 'Nenhuma');
      await light(page).waitFor({ state: 'detached' });
      assert.equal(await settings(page).getByRole('slider', { name: 'Intensidade da luz' }).count(), 0, 'nothing to set without one');
      assert.equal(await back(), true);
      await settings(page).waitFor({ state: 'detached' });
      assert.deepEqual(errors, []);
    }),

    t.test('on a computer, in the dark', async () => {
      const { page, errors } = await start({ viewport: { width: 1280, height: 800 }, colorScheme: 'light' });
      await page.getByRole('button', { name: /^Temas e ajustes/ }).first().click();
      await settings(page).getByRole('radio', { name: 'Noite' }).click();
      const box = await page.locator('.book-page').boundingBox();
      /** Blank paper by the flame, at the top right, and as far from it as the page goes. */
      const spot = {
        near: { x: box.x + box.width - 90, y: box.y + 70, width: 30, height: 30 },
        away: { x: box.x + 50, y: box.y + box.height - 110, width: 30, height: 30 },
      };
      /** What is seen there with the panel out of the way. */
      const measure = async () => {
        await settings(page).getByRole('button', { name: 'Fechar' }).click();
        await settings(page).waitFor({ state: 'detached' });
        const seen = { near: await look(page, spot.near), away: await look(page, spot.away) };
        await page.keyboard.press('a');
        await settings(page).waitFor();
        return seen;
      };
      await page.waitForTimeout(700);
      const night = await measure();

      // Dark paper has no shadow to give: a candle is a glow on it, warm, and stronger where the flame is.
      await choose(page, 'Vela');
      await move(page, 'Parado');
      await page.waitForTimeout(900);
      const candle = await measure();
      assert.ok(candle.near.bright > candle.away.bright + 6 && candle.away.dark >= night.away.dark, JSON.stringify({ night, candle }));
      assert.ok(candle.near.red > candle.near.blue + 10, 'the light of a flame is warm');

      // As strong as one wants it.
      const strength = settings(page).getByRole('slider', { name: 'Intensidade da luz' });
      await strength.press('Home');
      const soft = await measure();
      await strength.press('End');
      const strong = await measure();
      const steps = [night, soft, candle, strong].map((seen) => Math.round(seen.near.bright));
      assert.ok(steps.every((bright, i) => i === 0 || bright > steps[i - 1]), `brighter each time: ${steps}`);

      // Asked to be still, it is still, whatever is turned.
      const rest = await painted(page);
      await settings(page).getByRole('button', { name: 'Fechar' }).click();
      const word = await page.locator('.book-sheet.is-current iframe').evaluate((frame) => {
        const text = frame.contentDocument.querySelector('p').firstChild;
        const range = frame.contentDocument.createRange();
        range.setStart(text, 0);
        range.setEnd(text, 6);
        const [box] = range.getClientRects();
        const { left, top: above } = frame.getBoundingClientRect();
        return { x: left + box.left + box.width / 2, y: above + box.top + box.height / 2 };
      });
      await page.mouse.dblclick(word.x, word.y);
      const picked = await page.locator('.book-sheet.is-current iframe').evaluate((frame) => frame.contentWindow.getSelection().toString().trim());
      assert.equal(picked, 'Trecho', 'a word is picked through the light');
      await page.keyboard.press('Escape');
      await page.keyboard.press('ArrowRight');
      assert.equal((await rested(page)).page, 1);
      assert.equal(await painted(page), rest);

      // Nothing moves in a lamp: there is nothing to ask.
      await page.keyboard.press('a');
      await choose(page, 'Abajur');
      assert.equal(await settings(page).getByRole('radiogroup', { name: 'Movimento da luz' }).count(), 0);

      // A chapter that scrolls has no page to turn: each screenful stirs the leaves instead.
      await settings(page).getByRole('radio', { name: 'Rolagem' }).click();
      await choose(page, 'Luar');
      await move(page, 'Ao virar');
      await settings(page).getByRole('button', { name: 'Fechar' }).click();
      const calm = await settled(page);
      await page.keyboard.press('PageDown');
      await page.waitForFunction((was) => document.querySelector('.book-page > .book-light').toDataURL() !== was, calm);
      const stirred = await painted(page);
      await page.waitForTimeout(250);
      assert.notEqual(await painted(page), stirred, 'they sway as one scrolls');
      assert.deepEqual(errors, []);
    }),

    t.test('for who asked the system for less motion', async () => {
      const { page, errors } = await start({ viewport: { width: 1280, height: 800 }, reducedMotion: 'reduce' });
      await page.getByRole('button', { name: /^Temas e ajustes/ }).first().click();
      await choose(page, 'Sol');
      const rest = await painted(page);
      assert.equal(await settings(page).getByRole('radiogroup', { name: 'Movimento da luz' }).count(), 0, 'it is not offered to move');
      await settings(page).getByRole('button', { name: 'Fechar' }).click();
      await page.keyboard.press('ArrowRight');
      for (let i = 0; i < 4; i++) {
        await page.waitForTimeout(200);
        assert.equal(await painted(page), rest);
      }
      assert.deepEqual(errors, []);
    }),
  ]);
});
