// Some windows need room. All start from the same small box, and each says how wide it is to be.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openApp, skip } from './app.mjs';
import { newPage } from './new-page.mjs';

test('The windows that ask for room get it', { skip, timeout: 60000 }, async (t) => {
  const { browser, url } = await openApp(t);
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  page.setDefaultTimeout(10_000);
  await page.goto(url);
  await newPage(page);
  await page.keyboard.type('Pão de casa');
  await page.keyboard.press('Enter');
  /** How wide the window is once it is open, before it is closed again. */
  const width = async (name) => {
    const open = page.getByRole('dialog', { name });
    await open.waitFor();
    // Not the box as drawn, which is still growing into place.
    const wide = await open.evaluate((el) => el.offsetWidth);
    await page.keyboard.press('Escape');
    await open.waitFor({ state: 'detached' });
    return wide;
  };

  await page.evaluate(async () => {
    const canvas = Object.assign(document.createElement('canvas'), { width: 60, height: 40 });
    canvas.getContext('2d').fillRect(0, 0, 60, 40);
    const picture = new File([await new Promise((done) => canvas.toBlob(done))], 'serra.png', { type: 'image/png' });
    const clipboardData = new DataTransfer();
    clipboardData.items.add(picture);
    document.activeElement.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }));
  });
  await page.locator('.block-row img').first().hover();
  await page.getByTitle('Editar imagem: cortar, girar, distorcer e ajustar').click();
  assert.equal(await width('Estúdio de edição de imagem'), 920);

  await page.keyboard.press('Control+Alt+f');
  assert.equal(await width('Busca e substituição em todo o espaço'), 760);

  await page.keyboard.press('Control+k');
  await page.locator('.palette-input').fill('Revisar ortografia');
  await page.locator('.palette-item').first().click();
  assert.equal(await width(/ortografia|Revis/i), 680);
});

test('What is typed as the command palette opens stays in it', { skip, timeout: 60000 }, async (t) => {
  const { browser, url } = await openApp(t);
  const page = await browser.newPage();
  page.setDefaultTimeout(10_000);
  await page.goto(url);
  await page.locator('.title-input').first().waitFor();
  // Fast fingers on a busy computer: they type the moment the box is there.
  await page.evaluate(() => {
    new MutationObserver((_, watch) => {
      const box = document.querySelector('.palette-input');
      if (!box) return;
      watch.disconnect();
      box.focus();
      document.execCommand('insertText', false, 'calendário');
    }).observe(document.body, { childList: true, subtree: true });
  });
  await page.keyboard.press('Control+k');
  await page.locator('.palette-dialog[data-motion=enter]').waitFor();
  assert.equal(await page.locator('.palette-input').inputValue(), 'calendário');

  await page.keyboard.press('Escape');
  await page.locator('.palette-dialog').waitFor({ state: 'detached' });
  await page.keyboard.press('Control+k');
  await page.locator('.palette-dialog[data-motion=enter]').waitFor();
  assert.equal(await page.locator('.palette-input').inputValue(), '', 'and is gone the next time');
});
