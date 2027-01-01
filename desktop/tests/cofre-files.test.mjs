// What goes into the Cofre, how it is seen there, and how it gets out.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { strToU8, zipSync } from 'fflate';
import { skip } from './app.mjs';
import {
  FILM, LETTER, MANUAL, arrived, door, file, names, openCofre, plays, png, programIsAway, shown, store, unlock, write,
} from './cofre-app.mjs';

test('the files of the Cofre', { skip, timeout: 180000 }, async (t) => {
  const { url, start } = await openCofre(t);

  await t.test('shows a picture, a film, a PDF and a text, and gives them back as they were', async (t) => {
    const { page } = await start(t);
    const files = { 'praia.png': png(900, 600, [200, 60, 60]), 'festa.webm': FILM, 'manual.pdf': MANUAL, 'diário.txt': LETTER, 'coisa.xyz': Buffer.from([1, 0, 2, 0, 3]) };
    await store(page, files);

    // Each one that has a picture to show gets it, made here and kept scrambled with it.
    for (const name of ['praia.png', 'festa.webm', 'manual.pdf']) {
      const picture = page.locator('.file-tile', { has: file(page, name) }).locator('img');
      await picture.waitFor();
      assert.ok(await picture.evaluate((img) => img.decode().then(() => img.naturalWidth > 0)), name);
    }

    await file(page, 'praia.png').click();
    const viewer = page.locator('.viewer');
    const picture = viewer.locator('.is-current img');
    await page.waitForFunction(() => document.querySelector('.viewer .is-current img')?.naturalWidth === 900);
    assert.equal(await viewer.getByText('Baixar').count(), 0);
    await viewer.getByRole('button', { name: 'Salvar fora do Cofre' }).click();
    await page.getByText('está fora do Cofre, sem proteção').first().waitFor();
    await arrived(page, 'salvo-praia.png', files['praia.png']);
    await page.keyboard.press('Escape');
    await picture.waitFor({ state: 'detached' });

    // A film opens in its middle: only the pieces it asks for are unscrambled.
    await file(page, 'festa.webm').click();
    const film = viewer.locator('video');
    await plays(film);
    const colour = await film.evaluate(async (video) => {
      video.pause();
      // Now and then `seeked` comes a few milliseconds before the new picture does, so it is the picture that is waited for.
      const there = new Promise((done) => {
        video.requestVideoFrameCallback(function shown(_, { mediaTime }) {
          if (mediaTime > 2) done();
          else video.requestVideoFrameCallback(shown);
        });
      });
      video.currentTime = 3;
      await there;
      const canvas = document.createElement('canvas');
      canvas.getContext('2d').drawImage(video, 0, 0);
      return [...canvas.getContext('2d').getImageData(10, 10, 1, 1).data];
    });
    assert.ok(colour[2] > 180 && colour[0] < 80, `blue after the middle: ${colour}`);
    await page.keyboard.press('Escape');

    await file(page, 'manual.pdf').click();
    await viewer.locator('.reader canvas').first().waitFor();
    await page.keyboard.press('Escape');
    await file(page, 'diário.txt').click();
    await viewer.getByText('hoje choveu canivete').waitFor();
    await page.keyboard.press('Escape');

    // What no reader opens says so, and the way out is the one of the Cofre.
    await file(page, 'coisa.xyz').click();
    await viewer.getByText('não abre arquivos XYZ').waitFor();
    await viewer.locator('.file-card').getByRole('button', { name: 'Salvar fora do Cofre' }).click();
    await arrived(page, 'salvo-coisa.xyz', files['coisa.xyz']);
  });

  await t.test('makes a small picture of a big photo that is as sharp as it can be, whatever its name says', async (t) => {
    const { page } = await start(t);
    // Stripes that are still told apart at the size of the small picture, and no longer at half of it.
    const photo = Buffer.from(await page.evaluate(async () => {
      const canvas = new OffscreenCanvas(4000, 3000);
      const pen = canvas.getContext('2d');
      pen.fillStyle = '#fff';
      pen.fillRect(0, 0, 4000, 3000);
      pen.fillStyle = '#000';
      for (let x = 0; x < 4000; x += 14) pen.fillRect(x, 0, 7, 3000);
      const bytes = new Uint8Array(await (await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.9 })).arrayBuffer());
      return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
    }), 'hex');
    await store(page, { 'foto.jpg': photo, 'nome-errado.png': photo });
    for (const name of ['foto.jpg', 'nome-errado.png']) {
      const small = page.locator('.file-tile').filter({ has: file(page, name) }).locator('img');
      const { width, contrast } = await small.evaluate(async (img) => {
        await img.decode();
        const canvas = new OffscreenCanvas(img.naturalWidth, 1);
        const pen = canvas.getContext('2d');
        pen.drawImage(img, 0, -100);
        const row = pen.getImageData(0, 0, 120, 1).data.filter((_, n) => n % 4 === 0);
        return { width: img.naturalWidth, contrast: Math.max(...row) - Math.min(...row) };
      });
      assert.equal(width, 747);
      assert.ok(contrast > 60, `${name}: ${contrast}`);
    }
  });

  await t.test('opens what is inside a ZIP without taking it out, and takes out only what is asked', async (t) => {
    const { page } = await start(t);
    const drawing = strToU8('<svg xmlns="http://www.w3.org/2000/svg" width="90" height="60"><rect width="90" height="60" fill="teal"/></svg>');
    await store(page, { 'celular.zip': Buffer.from(zipSync({ 'IMG_0001.png': png(300, 200, [200, 90, 40]), 'IMG_0002.mov': FILM, 'planta.svg': drawing })) });
    await file(page, 'celular.zip').click();
    const inside = page.locator('.viewer .is-current');
    const open = async (name) => {
      await inside.getByRole('button', { name }).click();
      return inside.locator('.zip-inside');
    };
    for (const [name, width] of [['IMG_0001.png', 300], ['planta.svg', 90]]) {
      const picture = (await open(name)).locator('img');
      await picture.waitFor();
      assert.equal(await picture.evaluate((img) => img.decode().then(() => img.naturalWidth)), width);
      await inside.locator('.zip-back').click();
    }
    await plays((await open('IMG_0002.mov')).locator('video'));
    await page.keyboard.press('Escape');
    await page.locator('.viewer').waitFor({ state: 'detached' });
  });

  await t.test('leaves as a download where the browser does not ask where to', async (t) => {
    const { page } = await start(t);
    await store(page, { 'praia.png': png(900, 600, [200, 60, 60]) });
    await page.evaluate(() => { delete window.showSaveFilePicker; });
    await page.getByRole('button', { name: 'Opções de praia.png' }).click();
    const leaving = page.waitForEvent('download');
    await page.getByRole('menuitem', { name: 'Salvar fora do Cofre' }).click();
    const left = await leaving;
    assert.equal(left.suggestedFilename(), 'praia.png');
    assert.ok(readFileSync(await left.path()).equals(png(900, 600, [200, 60, 60])));
  });

  await t.test('finds, renames, picks many and deletes', async (t) => {
    const { page, cofre } = await start(t);
    await store(page, { 'Férias/mar.png': png(300, 200, [40, 90, 200]), 'Férias/areia.png': png(300, 200, [220, 200, 120]), 'conta.txt': LETTER });
    const search = page.getByRole('searchbox', { name: 'Buscar no Cofre' });
    await search.fill('aréia');
    await page.waitForFunction(() => document.querySelectorAll('.cofre-library .file-row-open').length === 1);
    assert.deepEqual(await shown(page), ['areia.png']);
    await search.fill('');

    // The end of the name stays: with another one, nothing outside would know how to open it.
    await page.getByRole('button', { name: 'Opções de conta.txt' }).click();
    await page.getByRole('menuitem', { name: 'Renomear' }).click();
    const name = page.getByRole('textbox', { name: 'Nome do arquivo' });
    assert.equal(await name.inputValue(), 'conta');
    await name.fill('aluguel');
    await name.press('Enter');
    await file(page, 'aluguel.txt').waitFor();

    const asked = [];
    page.on('dialog', (dialog) => { asked.push(dialog.message()); void dialog.accept(); });
    await page.locator('.file-tile', { has: file(page, 'mar.png') }).hover();
    await page.getByRole('checkbox', { name: 'Selecionar mar.png' }).click();
    // With one picked, a click anywhere on another picks it too.
    await page.locator('.file-tile', { hasText: 'aluguel.txt' }).click();
    await page.getByText('2 selecionados').waitFor();
    await page.getByRole('button', { name: 'Salvar fora do Cofre' }).click();
    await arrived(page, 'escolhida/aluguel.txt', LETTER);
    await arrived(page, 'escolhida/mar.png', png(300, 200, [40, 90, 200]));
    assert.deepEqual(await names(page, 'escolhida'), ['aluguel.txt', 'mar.png']);

    // Another one deleted by its own menu leaves these picked.
    await page.getByRole('button', { name: 'Opções de areia.png' }).click();
    await page.getByRole('menuitem', { name: 'Apagar' }).click();
    await page.waitForFunction(() => document.querySelectorAll('.cofre-library .file-row-open').length === 2);
    assert.match(asked[0], /“areia\.png”.*Não vai para a Lixeira/s);
    await page.getByText('2 selecionados').waitFor();
    await page.getByRole('button', { name: 'Apagar', exact: true }).click();
    await page.getByText('O Cofre está vazio').waitFor();
    assert.match(asked[1], /2 arquivos.*não vão para a Lixeira/s);
    assert.deepEqual(readdirSync(join(cofre.dir, 'arquivos')), []);
  });

  await t.test('draws again only the file that changed, of the thousands there may be', async (t) => {
    const { page } = await start(t);
    await store(page, { 'um.txt': LETTER, 'dois.txt': Buffer.from('Outra carta.') });
    // What React holds for a place on the page is a new object each time that place is drawn.
    await page.evaluate(() => {
      const held = (li) => li[Object.keys(li).find((key) => key.startsWith('__reactProps'))];
      const before = ['um.txt', 'dois.txt'].map((name) => {
        const li = document.querySelector(`.file-row-open[title="${name}"]`).closest('li');
        return [li, held(li)];
      });
      window.drawnAgain = () => before.map(([li, was]) => held(li) !== was);
    });
    await page.getByRole('button', { name: 'Opções de dois.txt' }).click();
    await page.getByRole('menuitem', { name: 'Renomear' }).click();
    await page.getByLabel('Nome do arquivo').fill('três');
    await page.keyboard.press('Enter');
    await file(page, 'três.txt').waitFor();
    assert.deepEqual(await page.evaluate(() => window.drawnAgain()), [false, true]);
  });

  await t.test('takes what is dropped on it, with the folders and what the app would keep for itself', async (t) => {
    const { page } = await start(t);
    await write(page, {
      'Viagem/mapa.txt': LETTER, 'Viagem/fotos/serra.png': png(320, 240, [70, 120, 70]), 'Viagem/Thumbs.db': LETTER, 'solta.txt': LETTER,
      'plano.pore-project.json': Buffer.from('{"app":"pore"}'),
    });
    const drop = (dropped) => page.evaluate((list) => {
      const dataTransfer = new DataTransfer();
      for (const name of list) dataTransfer.items.add(new File(['x'], name));
      const target = document.querySelector('.cofre-library');
      for (const type of ['dragenter', 'dragover', 'drop']) target.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer }));
    }, dropped);
    await drop(['Viagem', 'solta.txt']);
    await file(page, 'serra.png').waitFor();
    await page.getByText('3 arquivos guardados').waitFor();
    // A project of the app, dropped here, is one more file: it is not opened in the pages.
    await drop(['plano.pore-project.json']);
    await file(page, 'plano.pore-project.json').waitFor();

    await page.getByRole('group', { name: 'Forma de ver' }).getByRole('button', { name: 'Lista' }).click();
    await page.locator('.file-row', { has: file(page, 'serra.png') }).getByText('Viagem/fotos', { exact: true }).waitFor();
    assert.deepEqual((await shown(page)).sort(), ['mapa.txt', 'plano.pore-project.json', 'serra.png', 'solta.txt']);

    // Dropped again, after a stop in the middle: what is there already does not go in twice.
    await drop(['Viagem', 'solta.txt']);
    await page.getByText('já estavam no Cofre').waitFor();
    assert.equal((await shown(page)).length, 4);

    // They leave with the folders they came in.
    for (const name of ['mapa.txt', 'serra.png']) await page.getByRole('checkbox', { name: `Selecionar ${name}` }).click();
    await page.getByRole('button', { name: 'Salvar fora do Cofre' }).click();
    await arrived(page, 'escolhida/Viagem/mapa.txt', LETTER);
    await arrived(page, 'escolhida/Viagem/fotos/serra.png', png(320, 240, [70, 120, 70]));
  });

  await t.test('deletes the originals only when asked, and only the ones it has whole', async (t) => {
    const { page, cofre } = await start(t);
    const pictures = { 'Praia/a.png': png(300, 200, [200, 40, 40]), 'Praia/b.png': png(300, 200, [40, 200, 40]), 'Praia/c.png': png(300, 200, [40, 40, 200]) };
    await store(page, pictures);
    await page.getByText('Os originais continuam').waitFor();
    assert.deepEqual(await names(page, 'Praia'), ['a.png', 'b.png', 'c.png']);

    // One was changed outside after it went in, and the copy of another went bad on the disk.
    await write(page, { 'Praia/b.png': LETTER });
    const stored = readdirSync(join(cofre.dir, 'arquivos')).map((id) => join(cofre.dir, 'arquivos', id));
    const ids = await page.evaluate(() => [...document.querySelectorAll('.cofre-library .file-tile')].map((tile) => [tile.querySelector('.file-row-open').textContent, tile.dataset.id]));
    const spoiled = stored.find((path) => path.endsWith(Object.fromEntries(ids)['c.png']));
    const bytes = readFileSync(spoiled);
    bytes[bytes.length - 40] ^= 1;
    writeFileSync(spoiled, bytes);

    let asked = '';
    page.once('dialog', (dialog) => { asked = dialog.message(); void dialog.dismiss(); });
    await page.getByRole('button', { name: 'Apagar os originais' }).click();
    assert.match(asked, /3 arquivos originais.*não vão para a Lixeira/s);
    assert.equal((await names(page, 'Praia')).length, 3, 'a no is a no');

    page.once('dialog', (dialog) => void dialog.accept());
    await page.getByRole('button', { name: 'Apagar os originais' }).click();
    await page.getByText('1 original apagado').waitFor();
    assert.deepEqual(await names(page, 'Praia'), ['b.png', 'c.png']);
    await page.getByText(/b\.png.*mudou/s).waitFor();
    await page.getByText(/c\.png.*danificada/s).waitFor();
  });

  await t.test('says that it is looking through a big folder, and can be told to give up', async (t) => {
    const { page } = await start(t);
    await write(page, Object.fromEntries(Array.from({ length: 40 }, (_, n) => [`Backup/${n}.txt`, LETTER])));
    await page.evaluate(() => {
      const real = FileSystemFileHandle.prototype.getFile;
      FileSystemFileHandle.prototype.getFile = async function slowly() {
        await new Promise((ok) => { setTimeout(ok, 100); });
        return real.call(this);
      };
      window.showDirectoryPicker = () => window.disk.handle('Backup');
    });
    const addFolder = async () => {
      await page.getByRole('button', { name: 'Opções do Cofre' }).click();
      await page.getByRole('menuitem', { name: 'Adicionar uma pasta' }).click();
    };
    await addFolder();
    await page.getByText('Vendo o que tem na pasta').waitFor();
    await page.getByRole('button', { name: 'Cancelar' }).click();
    await page.getByText('Vendo o que tem na pasta').waitFor({ state: 'detached', timeout: 1500 });
    assert.deepEqual(await shown(page), []);
    // More than the disk takes is said before anything goes in.
    await page.evaluate(() => {
      const real = Object.getOwnPropertyDescriptor(Blob.prototype, 'size').get;
      Object.defineProperty(File.prototype, 'size', { configurable: true, get() { return real.call(this) * 1e15; } });
    });
    await addFolder();
    await page.getByText(/^Não cabe: são .* livres\.$/).first().waitFor();
    assert.equal(await page.locator('.cofre-dock .cofre-card').count(), 0);
  });

  await t.test('stops in the middle when told to, and says how far it went', async (t) => {
    const { page, context } = await start(t);
    const line = await context.newCDPSession(page);
    await line.send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: 400_000 });
    await write(page, { 'um.txt': LETTER, 'grande.bin': Buffer.alloc(3_000_000, 7) });
    await page.evaluate(() => { window.disk.picked = ['um.txt', 'grande.bin']; });
    await page.locator('.media-tools').getByRole('button', { name: 'Adicionar arquivos' }).click();
    await page.getByRole('progressbar', { name: /grande\.bin/ }).waitFor();
    // One thing at a time: what goes out would take the place of what goes in.
    await file(page, 'um.txt').click();
    await page.locator('.viewer').getByRole('button', { name: 'Salvar fora do Cofre' }).first().click();
    await page.getByText('Espere terminar o que está em andamento').waitFor();
    await page.keyboard.press('Escape');
    await page.locator('.viewer').waitFor({ state: 'detached' });
    assert.deepEqual(await names(page), ['grande.bin', 'um.txt']);
    await page.getByRole('button', { name: 'Cancelar' }).click();
    await page.getByText('1 de 2').waitFor();
    assert.deepEqual(await shown(page), ['um.txt']);
    await line.send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  });

  await t.test('ends what is going in before it locks, and stays open for who came back', async (t) => {
    const { page, context } = await start(t);
    const line = await context.newCDPSession(page);
    await line.send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: 600_000 });
    const storeSlowly = async (name) => {
      await write(page, { [name]: Buffer.alloc(900_000, name) });
      await page.evaluate((one) => { window.disk.picked = [one]; }, name);
      await page.locator('.media-tools').getByRole('button', { name: 'Adicionar arquivos' }).click();
      await page.getByRole('progressbar', { name: new RegExp(name) }).waitFor();
      await programIsAway(url);
    };
    await storeSlowly('primeiro.bin');
    await page.mouse.move(600, 400);
    await page.getByText('1 arquivo guardado').waitFor();
    assert.deepEqual(await shown(page), ['primeiro.bin']);

    await storeSlowly('segundo.bin');
    // A film that plays on is nobody's hand.
    await page.evaluate(() => document.body.dispatchEvent(new Event('timeupdate')));
    await door(page).waitFor();
    await unlock(page);
    await page.locator('.file-row-open').first().waitFor();
    assert.deepEqual((await shown(page)).sort(), ['primeiro.bin', 'segundo.bin']);
  });
});
