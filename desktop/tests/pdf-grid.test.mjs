// All the pages of a PDF at once, as small pictures: only those near the screen are kept drawn.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openApp, skip } from './app.mjs';
import { pdf } from './book.mjs';

test('The small pages of a long PDF are drawn while they are near the screen', { skip, timeout: 60000 }, async (t) => {
  const { browser, url } = await openApp(t);
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  page.setDefaultTimeout(10_000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(url);
  await page.locator('.app-rail [aria-label^="Arquivos"]').first().click();
  const chooser = page.waitForEvent('filechooser');
  await page.locator('.media-tools [aria-label="Adicionar arquivos"]').click();
  await (await chooser).setFiles(pdf('longo.pdf', Array.from({ length: 200 }, (_, i) => `Folha ${i + 1}`)));
  await page.getByRole('button', { name: 'Ver longo.pdf' }).click();
  await page.getByRole('button', { name: 'Ver todas as páginas' }).click();

  const small = (number) => page.locator('.pdf-grid').getByRole('button', { name: `Página ${number}`, exact: true });
  await small(1).locator('canvas').waitFor();
  await small(200).scrollIntoViewIfNeeded();
  await small(200).locator('canvas').waitFor();
  await small(1).locator('canvas').waitFor({ state: 'detached' });
  await small(1).scrollIntoViewIfNeeded();
  await small(1).locator('canvas').waitFor();
  assert.deepEqual(errors, []);
});
