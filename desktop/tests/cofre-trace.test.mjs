// What the browser writes to the disk by itself: the cache, the pages it keeps, the pictures it holds.
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { strToU8, zipSync } from 'fflate';
import { createCofre } from '../cofre.mjs';
import { launchKeeping, serveApp, skip } from './app.mjs';
import { pdf } from './book.mjs';
import { FILM, PASSWORD, behind, file, make, png, rail, unlock } from './cofre-app.mjs';

const MARK = 'SEGREDO-DE-ESTADO';
const SEARCHED = 'palavra-que-ninguem-busca';
const RENAMED = 'apelido-que-ninguem-conhece';
const FOUND = 'linha-que-ninguem-procura';
const TYPES = { png: 'image/png', txt: 'text/plain', pdf: 'application/pdf', webm: 'video/webm', zip: 'application/zip', docx: '' };

/** A document with a picture in it. */
const docx = (picture) => {
  const drawing = '<w:p><w:r><w:drawing><a:blip r:embed="rId1"/></w:drawing></w:r></w:p>';
  const spaces = 'xmlns:w="w" xmlns:a="a" xmlns:r="r"';
  return Buffer.from(zipSync({
    'word/document.xml': strToU8(`<w:document ${spaces}><w:body><w:p><w:r><w:t>${MARK}</w:t></w:r></w:p>${drawing}</w:body></w:document>`),
    'word/_rels/document.xml.rels': strToU8('<Relationships><Relationship Id="rId1" Target="media/image1.png"/></Relationships>'),
    'word/media/image1.png': [picture, { level: 0 }],
  }));
};

test('nothing of what was seen in the Cofre is left on the disk', { skip, timeout: 120000 }, async (t) => {
  const home = mkdtempSync(join(tmpdir(), 'pore-rastro-'));
  const profile = join(home, 'chrome');
  const engine = createCofre({ dir: join(home, 'cofre'), cost: 2 ** 10 });
  const url = await serveApp(t, { local: behind(() => engine) });
  t.after(() => rmSync(home, { recursive: true, force: true }));
  // Big enough not to be held in memory just for being small.
  const files = {
    'nome-que-ninguem-ve.png': png(1400, 900, [120, 60, 180], MARK),
    'carta-que-ninguem-le.txt': Buffer.from(`${MARK}\n`.repeat(400_000)),
    'papel-que-ninguem-acha.pdf': pdf('x.pdf', [MARK, 'fim']).buffer,
    'filme-que-ninguem-viu.webm': FILM,
    'texto-que-ninguem-abre.docx': docx(png(30, 20, [1, 2, 3], MARK)),
    'pacote-que-ninguem-desfaz.zip': Buffer.from(zipSync({ 'foto-de-dentro.png': [png(30, 20, [3, 2, 1], MARK), { level: 0 }], 'filme-de-dentro.webm': FILM })),
  };

  const context = await launchKeeping(profile, { locale: 'pt-BR', viewport: { width: 1280, height: 860 } });
  t.after(() => context.close().catch(() => {}));
  // A Blob is kept by the browser itself, which may write it down at any later time: none is made of these files.
  await context.addInitScript(() => {
    window.blobs = [];
    for (const [owner, name] of [[URL, 'createObjectURL'], [Response.prototype, 'blob'], [HTMLCanvasElement.prototype, 'toBlob']]) {
      const real = owner[name];
      owner[name] = function (...given) {
        window.blobs.push(name);
        return real.apply(this, given);
      };
    }
  });
  const page = await context.newPage();
  page.setDefaultTimeout(10_000);
  await page.goto(url);
  await page.locator('.title-input').first().waitFor({ timeout: 30000 });
  await rail(page).click();
  await make(page);
  await page.evaluate(() => { window.blobs.length = 0; });
  // As if taken from a folder that this Chrome does not keep: straight from the memory of the test.
  const chooser = page.waitForEvent('filechooser');
  await page.evaluate(() => { delete window.showOpenFilePicker; });
  await page.locator('.media-tools').getByRole('button', { name: 'Adicionar arquivos' }).click();
  await (await chooser).setFiles(Object.entries(files).map(([name, buffer]) => ({ name, mimeType: TYPES[name.split('.').pop()], buffer })));
  for (const name of Object.keys(files)) {
    await file(page, name).click();
    const seen = page.locator('.viewer .is-current');
    if (/zip$/.test(name)) {
      await seen.getByRole('button', { name: /filme-de-dentro/ }).click();
      await seen.locator('video').evaluate((film) => film.readyState > 1 || new Promise((ok) => { film.oncanplay = ok; }));
      await seen.locator('.zip-back').click();
      await seen.getByRole('button', { name: /foto-de-dentro/ }).click();
    }
    await seen.locator(/docx$|zip$/.test(name) ? '.reader img' : ':is(img, video, canvas, .reader)').first().waitFor();
    await page.waitForTimeout(400);
    await page.keyboard.press('Escape');
    await page.locator('.viewer').waitFor({ state: 'detached' });
  }
  await page.locator('.file-tile img').nth(2).waitFor();
  assert.deepEqual(await page.evaluate(() => window.blobs), []);

  // What is typed: Chrome writes down the fields of a page, to fill them in again. It does so every
  // few seconds, and at once when the page is left for another (but not when it is only reloaded).
  const leave = async () => {
    await page.goto('about:blank');
    await page.waitForTimeout(500);
    await page.goto(url);
    await page.locator('.title-input').first().waitFor();
  };
  const reopen = async () => {
    await rail(page).click();
    await unlock(page);
  };
  const rename = async () => {
    await page.locator('.file-tile', { hasText: 'carta-que' }).getByRole('button', { name: /^Opções de/ }).click();
    await page.getByRole('menuitem', { name: 'Renomear' }).click();
    await page.getByLabel('Nome do arquivo').fill(RENAMED);
  };
  await rename();
  await leave();
  await reopen();
  await rename();
  await page.keyboard.press('Enter');
  await file(page, `${RENAMED}.txt`).waitFor();
  await page.getByRole('searchbox').fill(SEARCHED);
  await page.getByText('Nada com essa busca').waitFor();
  await leave();
  await reopen();
  await file(page, 'papel-que-ninguem-acha.pdf').click();
  await page.getByRole('button', { name: 'Buscar no PDF' }).click();
  await page.getByRole('searchbox', { name: 'Buscar no PDF' }).fill(FOUND);
  await leave();
  await rail(page).click();
  await page.getByLabel('Senha do Cofre', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Mostrar senha' }).click();
  await leave();
  await context.close();

  const looked = [];
  const look = (folder) => {
    for (const entry of readdirSync(folder, { withFileTypes: true })) {
      const path = join(folder, entry.name);
      if (entry.isDirectory()) look(path);
      else if (entry.isFile()) looked.push([path, readFileSync(path)]);
    }
  };
  look(home);
  assert.ok(looked.length > 20, 'the profile was not written');
  // One line for each, so that all of them are told at once.
  const left = [];
  const tells = [MARK, SEARCHED, RENAMED, FOUND, ...Object.keys(files), 'foto-de-dentro', 'filme-de-dentro', PASSWORD, FILM.subarray(200, 260)];
  for (const [path, bytes] of looked) {
    for (const tell of tells) {
      if (bytes.includes(tell) || (typeof tell === 'string' && bytes.includes(Buffer.from(tell, 'utf16le')))) left.push(`${path.slice(home.length)} has ${tell}`);
    }
  }
  assert.deepEqual(left, []);
});
