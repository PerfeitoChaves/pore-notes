// A PDF sent again keeps the place and the notes only if it is the very file that was being read:
// one that merely looks like it would take them over.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openApp, skip } from './app.mjs';
import { addBook, pdf } from './book.mjs';

const READ = pdf('mapas.pdf', ['Capa', 'Rios', 'Lagos', 'Mares']);
const OTHER = pdf('flores.pdf', ['Capa', 'Rosa', 'Cravo', 'Lirio']);

test('Another PDF is not taken for the one being read, and the same one is', { skip, timeout: 120000 }, async (t) => {
  assert.equal(OTHER.buffer.length, READ.buffer.length, 'as long as the other, with as many pages');
  const { browser, url } = await openApp(t);
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const foot = page.locator('.book-pdf-foot');

  await addBook(page, url, READ);
  await foot.getByRole('button', { name: 'Próxima página' }).click();
  await foot.getByRole('button', { name: 'Próxima página' }).click();
  await foot.getByText('Pág. 3/4').waitFor();
  await page.reload();
  await foot.getByText('Pág. 3/4').waitFor();

  const question = page.waitForEvent('dialog');
  await page.locator('input[type=file][accept*=pdf]').first().setInputFiles(OTHER);
  assert.match((await question).message(), /outro livro/);
  await (await question).dismiss();

  // Dropped on the page this time.
  const files = await page.evaluateHandle(({ name, bytes }) => {
    const transfer = new DataTransfer();
    transfer.items.add(new File([new Uint8Array(bytes)], name, { type: 'application/pdf' }));
    return transfer;
  }, { name: READ.name, bytes: [...READ.buffer] });
  await page.locator('.book-page--pdf').dispatchEvent('drop', { dataTransfer: files });
  await page.getByText('Arquivo PDF atualizado: progresso e marcações mantidos').waitFor();
  await foot.getByText('Pág. 3/4').waitFor();
  assert.deepEqual(errors, []);
});
