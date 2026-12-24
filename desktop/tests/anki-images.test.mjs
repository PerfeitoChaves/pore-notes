// The pictures of an Anki deck: seen while studying, known when the deck comes again, and sent back.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { strFromU8, unzipSync } from 'fflate';
import { buildAnkiApkgBytes } from '../../src/lib/ankiCodec.ts';
import { openApp, skip } from './app.mjs';

const PICTURE = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);
const DECK = {
  name: 'anatomia.apkg',
  mimeType: 'application/octet-stream',
  buffer: Buffer.from(
    buildAnkiApkgBytes(
      'Anatomia',
      [
        { front: 'Que órgão é este?\n![rim](media:media_rim)', back: 'É o rim' },
        { front: 'Quantos ossos tem um adulto?', back: '206' },
      ],
      { images: new Map([['media:media_rim', { name: 'rim.png', mime: 'image/png', bytes: PICTURE }]]) },
    ),
  ),
};

test('The pictures of an Anki deck come in, are seen and go out with it', { skip, timeout: 120000 }, async (t) => {
  const { browser, url } = await openApp(t);
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(url);
  await page.locator('.title-input').first().waitFor({ timeout: 30000 });
  await page.keyboard.press('Control+k');
  await page.locator('.palette-dialog input').fill('flashcards');
  await page.locator('.palette-dialog').getByText('Flashcards').first().waitFor();
  await page.keyboard.press('Enter');
  const deck = page.locator('.fc-page:not(.stage-ghost *)');
  const go = (name) => deck.getByRole('group', { name: 'Modo do Deck de Flashcards' }).getByText(name).click();

  await go('Cartões');
  await deck.getByTitle('Excluir cartão').first().click();
  await deck.getByTitle('Excluir cartão').first().click();
  await go('Anki / Lote');
  await deck.locator('input[type=file]').setInputFiles(DECK);
  await deck.getByText('2 cartões prontos · 1 imagem').waitFor();
  await deck.getByRole('button', { name: 'Confirmar importação' }).click();
  assert.equal(await deck.locator('.fc-list-q').first().innerText(), 'Que órgão é este? [imagem: rim]');

  await go('Revisar');
  const picture = deck.getByRole('img', { name: 'rim' });
  await picture.waitFor();
  assert.equal(await picture.evaluate((img) => img.naturalWidth), 1);
  assert.doesNotMatch(await deck.innerText(), /rim|media:/, 'neither the answer nor the address of the picture is written');

  await go('Anki / Lote');
  await deck.locator('input[type=file]').setInputFiles(DECK);
  await deck.getByRole('button', { name: 'Confirmar importação' }).click();
  await page.getByText('Todos os 2 cartões já existem neste deck').waitFor();

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    deck.getByRole('button', { name: 'Exportar .apkg' }).click(),
  ]);
  await page.getByText('Deck exportado em .apkg: 2 cartões e 1 imagem').waitFor();
  const files = unzipSync(readFileSync(await download.path()));
  assert.deepEqual(Object.keys(JSON.parse(strFromU8(files.media))), ['0']);
  assert.deepEqual(Buffer.from(files['0']), PICTURE);
  assert.deepEqual(errors, []);
});
