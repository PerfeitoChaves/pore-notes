// The gallery and the files screen, used the way a person does: files go in through the
// button, open, zoom, slide and close, on a computer and on a phone's touch screen.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crc32, deflateSync } from 'node:zlib';
import { strToU8, zipSync } from 'fflate';
import { openApp, skip } from './app.mjs';
import { pdf } from './book.mjs';

/** A plain picture of the given size, as a file to upload. */
function png(name, width, height, [r, g, b]) {
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc32(body), body.length + 4);
    return out;
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(width, 0);
  head.writeUInt32BE(height, 4);
  head.set([8, 2, 0, 0, 0], 8);
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(width * 3, Buffer.from([r, g, b]))]);
  const buffer = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]),
    chunk('IHDR', head), chunk('IDAT', deflateSync(Buffer.concat(Array(height).fill(row)))), chunk('IEND', Buffer.alloc(0)),
  ]);
  return { name, mimeType: 'image/png', buffer };
}

const MANUAL = pdf('manual.pdf', ['Capa', 'Primeiros passos', 'Rede sem fio', 'Rede com cabo', 'Garantia', 'Contato']);

const PICTURES = [
  png('larga.png', 1600, 600, [200, 80, 80]),
  png('alta.png', 400, 1600, [80, 160, 90]),
  png('quadrada.png', 900, 900, [80, 90, 200]),
];

const box = (locator) => locator.evaluate((el) => {
  const { left, top, right, bottom, width, height } = el.getBoundingClientRect();
  return { left, top, right, bottom, width, height };
});

/** Waits until something stops moving, so a spring is measured where it ends. */
const settled = (locator) => locator.evaluate(async (el) => {
  for (let same = 0, last = ''; same < 4;) {
    await new Promise(requestAnimationFrame);
    const now = JSON.stringify(el.getBoundingClientRect());
    same = now === last ? same + 1 : 0;
    last = now;
  }
});

/** `what` tells the two screens apart while one slides over the other. */
async function add(page, what, files) {
  const chooser = page.waitForEvent('filechooser');
  await page.locator(`.media-tools [aria-label="Adicionar ${what}"]`).click();
  await (await chooser).setFiles(files);
}

test('Gallery and files', { skip, timeout: 180000 }, async (t) => {
  const { devices } = await import('playwright-core');
  const { browser, url } = await openApp(t);

  const start = async (options, clock) => {
    const page = await (await browser.newContext({ locale: 'pt-BR', ...options })).newPage();
    if (clock) await page.clock.setFixedTime(clock);
    page.setDefaultTimeout(8000);
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(url);
    await page.locator('.title-input').first().waitFor({ timeout: 30000 });
    return { page, errors };
  };

  await t.test('on a computer', async () => {
    // The pages it starts with come from a device whose clock runs a day ahead.
    const now = Date.now();
    const { page, errors } = await start({ viewport: { width: 1280, height: 800 } }, now + 86_400_000);
    await page.clock.setFixedTime(now);
    await page.locator('.app-rail [aria-label^="Galeria"]').first().click();
    const tiles = page.locator('.gallery-tile');

    // From empty to three pictures, without leaving or reloading the screen.
    const chooser = page.waitForEvent('filechooser');
    await page.getByRole('button', { name: 'Adicionar imagens' }).last().click();
    await (await chooser).setFiles(PICTURES);
    await tiles.nth(2).waitFor();
    for (const [name, ratio] of [['larga', 2.4], ['alta', 0.56], ['quadrada', 1]]) {
      const b = await box(page.locator('.gallery-tile', { has: page.getByRole('button', { name: `Ver ${name}.png` }) }));
      assert.ok(Math.abs(b.width / b.height - ratio) < 0.03, `${name}: ${b.width}×${b.height}`);
    }

    // A picture taller than the screen is seen whole, clear of both bars.
    const picture = page.locator('.viewer-slide.is-current img');
    await page.getByRole('button', { name: 'Ver alta.png' }).click();
    await settled(picture);
    const [img, bar, foot] = [await box(picture), await box(page.locator('.viewer-bar')), await box(page.locator('.viewer-foot'))];
    assert.ok(img.height > 400 && img.top >= bar.bottom - 1 && img.bottom <= foot.top + 1, JSON.stringify({ img, bar, foot }));

    // The wheel zooms, and Escape closes from there.
    await page.mouse.move(640, 400);
    await page.mouse.wheel(0, -600);
    assert.ok((await box(picture)).height > img.height * 1.5, 'the wheel zooms in');
    await page.keyboard.press('Escape');
    await page.locator('.viewer').waitFor({ state: 'detached' });
    await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === 'Ver alta.png');

    // The dark around the picture closes too, and its tile is back in place.
    await page.getByRole('button', { name: 'Ver alta.png' }).click();
    await settled(picture);
    await page.mouse.click(200, 400);
    await page.locator('.viewer').waitFor({ state: 'detached' });
    assert.equal(await page.getByRole('button', { name: 'Ver alta.png' }).evaluate((el) => el.style.visibility), '');

    // A second batch joins the page of the day and shows up by itself, although
    // other pages claim to have been edited later.
    await add(page, 'imagens', [png('nova.png', 500, 500, [220, 200, 60])]);
    await tiles.nth(3).waitFor();
    assert.equal(await page.locator('.media-chip').count(), 0, 'one page holds them all');

    // A camera-sized photo is listed as a small copy (whole ones stop the scroll of
    // a phone) and still opens whole.
    await add(page, 'imagens', [png('camera.png', 3000, 2000, [60, 120, 140])]);
    const camera = page.getByRole('button', { name: 'Ver camera.png' });
    await page.waitForFunction((el) => el.querySelector('img')?.naturalWidth > 0, await camera.elementHandle());
    assert.equal(await camera.locator('img').evaluate((el) => el.naturalWidth), 840);
    await camera.click();
    await settled(picture);
    assert.equal(await picture.evaluate((el) => el.naturalWidth), 3000);
    await page.keyboard.press('Escape');
    await page.locator('.viewer').waitFor({ state: 'detached' });

    // The same pictures as squares and as lines; the choice is there the next time.
    const view = (name) => page.locator('.media-views').getByRole('button', { name, exact: true });
    await view('Quadrados').click();
    const tall = page.locator('.gallery-tile', { has: page.getByRole('button', { name: 'Ver alta.png' }) });
    await settled(tall);
    const square = await box(tall);
    assert.ok(Math.abs(square.width - square.height) < 1, JSON.stringify(square));
    await view('Lista').click();
    const row = page.locator('.file-row');
    assert.match(await row.filter({ hasText: 'alta.png' }).innerText(), /PNG · 400 × 1600/);
    assert.equal(await row.count(), 5);

    // Documents open inside the app from anywhere on their row.
    await page.locator('.app-rail [aria-label^="Arquivos"]').first().click();
    await add(page, 'arquivos', [
      { name: 'leituras.csv', mimeType: 'text/csv', buffer: Buffer.from('dia,temp\n1,21\n2,22') },
      { name: 'firmware.bin', mimeType: 'application/octet-stream', buffer: Buffer.from([0, 1, 2, 3, 0, 255]) },
      { name: 'projeto.zip', mimeType: 'application/zip', buffer: Buffer.from(zipSync({
        'projeto/leia.md': strToU8('# Homelab\n\nComo subir.'),
        'projeto/app/main.py': strToU8('import os\nprint(os.name)\n'),
        'projeto/app/logo.svg': strToU8('<svg xmlns="http://www.w3.org/2000/svg" width="90" height="60"><rect width="90" height="60" fill="teal"/></svg>'),
      })) },
      MANUAL,
    ]);
    await row.nth(3).waitFor();
    assert.equal(await row.count(), 4, 'any format is accepted');
    const table = row.filter({ hasText: 'leituras.csv' });
    const r = await box(table);
    await page.mouse.click(r.left + r.width * 0.45, r.top + r.height / 2);
    await page.locator('.viewer-sheet td', { hasText: '22' }).waitFor();
    const close = async () => {
      await page.keyboard.press('Escape');
      await page.locator('.viewer').waitFor({ state: 'detached' });
    };
    // Another one, opened while this is still on its way out, takes its place and stays.
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Ver firmware.bin' }).click();
    await page.waitForTimeout(700);
    await page.locator('.viewer').getByText('não abre arquivos BIN').waitFor();
    // Two in a row on their way out, and a third opened between the end of one and of the other.
    await page.evaluate(async () => {
      const wait = (ms) => new Promise((done) => { setTimeout(done, ms); });
      const press = () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      const open = (name) => document.querySelector(`.file-row-open[aria-label="Ver ${name}"]`).click();
      press();
      await wait(100);
      open('leituras.csv');
      await wait(40);
      press();
      // The first takes some 275 ms to be gone, counted from its own key.
      await wait(200);
      open('firmware.bin');
    });
    await page.waitForTimeout(700);
    await page.locator('.viewer').getByText('não abre arquivos BIN').waitFor({ timeout: 1000 });
    await page.locator('.viewer').getByRole('button', { name: 'Fechar' }).click();
    await page.locator('.viewer').waitFor({ state: 'detached' });

    // A file of a ZIP opens without leaving it.
    await page.getByRole('button', { name: 'Ver projeto.zip' }).click();
    await page.locator('.zip-row', { hasText: 'app' }).click();
    await page.locator('.zip-row', { hasText: 'main.py' }).click();
    await page.locator('.source-line').first().waitFor();
    assert.equal(await page.locator('.source-line').count(), 2);
    await page.locator('.zip-back').click();
    await page.locator('.zip-row', { hasText: 'app' }).click();
    await page.locator('.zip-row', { hasText: 'logo.svg' }).click();
    const drawing = page.locator('.zip-inside img');
    await drawing.waitFor();
    assert.equal(await drawing.evaluate((img) => img.decode().then(() => img.naturalWidth)), 90);
    await page.locator('.zip-back').click();
    await page.locator('.zip-row', { hasText: 'leia.md' }).click();
    await page.locator('.zip-inside h1, .zip-inside h2', { hasText: 'Homelab' }).waitFor();
    await close();

    // A PDF is drawn by the app itself, with words that can be searched.
    await page.getByRole('button', { name: 'Ver manual.pdf' }).click();
    const onPage = page.locator('.reader-page input');
    await page.locator('.pdf-sheet[data-page="1"] canvas').waitFor();
    await page.getByRole('button', { name: 'Buscar no PDF' }).click();
    await page.keyboard.type('REDE');
    const count = page.locator('.reader-search .reader-count');
    await page.waitForFunction((el) => el.textContent === '1 de 2', await count.elementHandle());
    await page.keyboard.press('Enter');
    assert.equal(await count.textContent(), '2 de 2');
    await page.keyboard.press('Escape');
    assert.equal(await onPage.inputValue(), '4', 'Escape closes the search and not the file');
    await onPage.fill('2');
    await onPage.press('Enter');
    await page.getByRole('button', { name: 'Aumentar' }).click();
    assert.equal(await onPage.inputValue(), '2', 'zooming stays on the page');
    await close();

    // Zooming right when a page begins to be drawn leaves it undone, which is no error.
    await page.evaluate(() => {
      const { getContext } = HTMLCanvasElement.prototype;
      HTMLCanvasElement.prototype.getContext = function begin(...args) {
        HTMLCanvasElement.prototype.getContext = getContext;
        queueMicrotask(() => {
          window.undone = !document.querySelector('.pdf-sheet canvas');
          document.querySelector('.reader [aria-label="Aumentar"]').click();
        });
        return getContext.apply(this, args);
      };
    });
    await page.getByRole('button', { name: 'Ver manual.pdf' }).click();
    await page.locator('.pdf-sheet[data-page="1"] canvas').waitFor();
    assert.ok(await page.evaluate(() => window.undone));
    await close();

    // Cards show the beginning of each file. Among the pages they come last, and are drawn when they are near.
    await page.locator('.files-tree-pane').getByRole('button', { name: /^Todos os arquivos/ }).click();
    await view('Grade').click();
    await page.waitForFunction(() => document.querySelector('.file-tile img.peek-paper')?.naturalWidth > 0);
    await page.locator('.peek-table td', { hasText: '22' }).waitFor();
    await page.locator('.peek-names', { hasText: 'main.py' }).waitFor();

    // The list and the picked file side by side.
    await view('Painel').click();
    const options = page.getByRole('option');
    await options.filter({ hasText: 'manual.pdf' }).click();
    await page.locator('.files-panel-preview .pdf-sheet canvas').first().waitFor();
    const names = await options.locator('.files-panel-name').allTextContents();
    await options.first().click();
    await page.keyboard.press('ArrowDown');
    await page.locator('.files-panel-title strong', { hasText: names[1] }).waitFor();
    assert.equal(await options.nth(1).getAttribute('aria-selected'), 'true');
    await page.keyboard.press('Enter');
    await page.locator('.viewer').waitFor();
    await close();

    await options.filter({ hasText: 'leituras.csv' }).dblclick();
    await page.locator('.viewer-sheet td', { hasText: '22' }).waitFor();
    assert.equal(await page.locator('.viewer-page').count(), 0, 'standalone library files should not belong to a fake page');
    await close();

    // Direct deletion removes a standalone library file from Arquivos.
    page.once('dialog', (dialog) => dialog.accept());
    await options.filter({ hasText: 'firmware.bin' }).dblclick();
    await page.locator('.viewer').getByRole('button', { name: 'Excluir firmware.bin' }).click();
    await page.locator('.viewer').waitFor({ state: 'detached' });
    await page.waitForFunction(
      () => ![...document.querySelectorAll('[role="option"]')].some((el) => el.textContent?.includes('firmware.bin')),
    );

    // No fake "Imagens de ..." or "Arquivos de ..." pages exist in the Sidebar pages tree.
    const pagesSection = page.locator('section.sidebar-section[aria-label="Páginas"]');
    if (!(await pagesSection.isVisible().catch(() => false))) {
      await page.locator('.app-rail button[aria-label*="barra lateral"], .topbar button[aria-label*="barra lateral"]').first().click();
      await pagesSection.waitFor({ state: 'visible' });
    }
    assert.doesNotMatch(await pagesSection.innerText(), /(Imagens|Arquivos) de \d/);

    // Attaching a PDF to a real user note lets Arquivos jump back to its block.
    await page.keyboard.press('Alt+n');
    await page.waitForFunction(() => {
      const el = document.activeElement;
      return !!el && el.classList.contains('title-input') && el.value === '';
    });
    await page.keyboard.type('Relatório Técnico');
    await page.keyboard.press('Control+k');
    const palette = page.locator('.palette-dialog');
    await palette.locator('input').fill('Anexar PDF');
    await palette.getByText('Anexar PDF (.pdf)').first().click();
    await palette.waitFor({ state: 'detached' });
    const insertDialog = page.locator('[role="dialog"]').filter({ has: page.locator('input[type="file"]') });
    await insertDialog.waitFor({ state: 'visible' });
    await insertDialog.locator('input[type="file"]').setInputFiles(pdf('anexo.pdf', ['Resumo do projeto']));
    await insertDialog.waitFor({ state: 'detached' });

    await page.locator('.app-rail [aria-label^="Arquivos"]').first().click();
    await options.filter({ hasText: 'anexo.pdf' }).dblclick();
    await page.locator('.viewer-page').first().click();
    const flashed = page.locator('.pore-media-flash');
    await flashed.waitFor();
    const at = await box(flashed);
    assert.ok(at.top >= 0 && at.bottom <= 800, JSON.stringify(at));

    // A file dropped where nothing takes it must not replace the app.
    const prevented = await page.evaluate(() => {
      const dataTransfer = new DataTransfer();
      dataTransfer.items.add(new File(['x'], 'x.pdf', { type: 'application/pdf' }));
      const drop = new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer });
      document.querySelector('.app-rail').dispatchEvent(drop);
      return drop.defaultPrevented;
    });
    assert.ok(prevented);
    assert.deepEqual(errors, []);
  });

  await t.test('on a phone', async () => {
    const { page, errors } = await start(devices['Pixel 7']);
    const touch = await page.context().newCDPSession(page);
    const fingers = (type, points) => touch.send('Input.dispatchTouchEvent', {
      type, touchPoints: points.map(([x, y], id) => ({ x, y, id })),
    });
    /** Moves each finger from its first point to its last. */
    const drag = async (from, to) => {
      await fingers('touchStart', from);
      for (let i = 1; i <= 8; i++) {
        await fingers('touchMove', from.map(([x, y], f) => [x + ((to[f][0] - x) * i) / 8, y + ((to[f][1] - y) * i) / 8]));
        await page.waitForTimeout(12);
      }
      await fingers('touchEnd', []);
    };
    const go = async (name) => {
      await page.keyboard.press('Control+k');
      await page.locator('.palette-dialog input').fill(`abrir ${name}`);
      await page.locator('.palette-dialog').getByText(name).first().waitFor();
      await page.keyboard.press('Enter');
      await page.locator('.media-library h1', { hasText: name }).waitFor({ state: 'attached' });
      await page.waitForFunction(() => document.querySelectorAll('.media-library').length === 1);
    };

    await go('Galeria');
    await add(page, 'imagens', PICTURES);
    await page.locator('.gallery-tile').nth(2).waitFor();
    const columns = () => page.locator('.gallery-grid').evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(' ').length);
    assert.equal(await columns(), 3);
    await drag([[180, 600], [230, 600]], [[120, 600], [290, 600]]);
    assert.equal(await columns(), 2, 'spreading two fingers makes the pictures bigger');

    const count = page.locator('.viewer-count');
    await page.locator('.gallery-tile-open').first().tap();
    const picture = page.locator('.viewer-slide.is-current img');
    await settled(picture);
    assert.equal(await count.textContent(), '1 de 3');
    await drag([[330, 450]], [[100, 455]]);
    await settled(picture);
    assert.equal(await count.textContent(), '2 de 3', 'sliding goes to the next one');

    const before = await box(picture);
    await page.touchscreen.tap(206, 450);
    await page.waitForTimeout(60);
    await page.touchscreen.tap(206, 450);
    await settled(picture);
    assert.ok((await box(picture)).width > before.width * 2, 'a double tap zooms in');
    await drag([[206, 450]], [[106, 450]]);
    assert.equal(await count.textContent(), '2 de 3', 'dragging a zoomed picture stays on it');
    await page.touchscreen.tap(206, 450);
    await page.waitForTimeout(60);
    await page.touchscreen.tap(206, 450);
    await settled(picture);
    await drag([[200, 400]], [[205, 640]]);
    await page.locator('.viewer').waitFor({ state: 'detached' });

    await go('Arquivos');
    await add(page, 'arquivos', [{ name: 'um nome de arquivo bem comprido para caber numa linha só do celular.csv', mimeType: 'text/csv', buffer: Buffer.from('a,b\n1,2') }]);
    const more = page.locator('.file-row-more').first();
    await more.waitFor();
    const { width } = page.viewportSize();
    assert.ok((await box(more)).right <= width, 'the options of a file are on the screen');
    await page.locator('.file-row-open').first().tap();
    await page.locator('.viewer-sheet td').first().waitFor();
    const sheet = await box(page.locator('.viewer-sheet'));
    assert.ok(sheet.left >= 0 && sheet.right <= width, JSON.stringify(sheet));
    await page.getByRole('button', { name: 'Fechar', exact: true }).tap();
    await page.locator('.viewer').waitFor({ state: 'detached' });

    // Two columns do not fit here, so they are not offered.
    assert.deepEqual(await page.locator('.media-views button').evaluateAll((all) => all.map((el) => el.title)), ['Lista', 'Grade']);

    // Two fingers zoom a PDF around the point between them.
    await add(page, 'arquivos', [MANUAL]);
    await page.getByRole('button', { name: 'Ver manual.pdf' }).tap();
    const paper = page.locator('.pdf-sheet[data-page="1"]');
    await paper.locator('canvas').waitFor();
    await settled(paper);
    const small = await box(paper);
    await drag([[180, 400], [230, 400]], [[130, 400], [280, 400]]);
    await settled(paper);
    const large = await box(paper);
    assert.ok(large.width / small.width > 2, `${small.width} → ${large.width}`);
    const place = (b) => (400 - b.top) / b.height;
    assert.ok(Math.abs(place(large) - place(small)) < 0.02, `${place(small)} → ${place(large)}`);
    assert.deepEqual(errors, []);
  });
});
