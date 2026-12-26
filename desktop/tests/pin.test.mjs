// The window that asks for a PIN gives the focus to its first box a moment after it opens. A person
// who was faster than that must not be taken back to a box that is already filled.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openApp, skip } from './app.mjs';
import { newPage } from './new-page.mjs';
import { askForPin, PIN } from './pin.mjs';

test('a PIN typed as soon as its window opens goes in whole', { skip, timeout: 60000 }, async (t) => {
  const { browser, url } = await openApp(t);
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  await page.goto(url, { waitUntil: 'networkidle' });
  await newPage(page);

  const fields = ['Novo PIN', 'Confirmar PIN'];
  for (const late of fields) {
    // As on a busy computer: the next frame only comes in the middle of the typing.
    await page.evaluate(() => {
      const frame = window.requestAnimationFrame.bind(window);
      const waiting = [];
      window.requestAnimationFrame = (then) => waiting.push(then);
      window.nextFrame = () => new Promise((done) => {
        window.requestAnimationFrame = frame;
        for (const then of waiting) frame(then);
        frame(() => setTimeout(done));
      });
    });
    const dialog = await askForPin(page);
    for (const field of fields) {
      await dialog.getByLabel(`${field} dígito 1 de 6`).focus();
      await page.keyboard.type(PIN.slice(0, 2));
      if (field === late) await page.evaluate(() => window.nextFrame());
      await page.keyboard.type(PIN.slice(2));
    }
    const typed = await dialog.getByLabel(/PIN dígito/).evaluateAll((boxes) => boxes.map((box) => box.value).join(''));
    assert.equal(typed, PIN + PIN, `the frame came in "${late}"`);
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'detached' });
  }
});
