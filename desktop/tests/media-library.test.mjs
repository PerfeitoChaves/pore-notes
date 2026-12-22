// The gallery and the files screen, used the way a person does: files go in through the
// button, open, zoom, slide and close, on a computer and on a phone's touch screen.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'vite';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { extname, join, normalize } from 'node:path';
import { crc32, deflateSync } from 'node:zlib';

const chrome = process.env.CHROME_BIN || ['/usr/bin/google-chrome', '/usr/bin/chromium',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  join(process.env.PROGRAMFILES || '', 'Google/Chrome/Application/chrome.exe')].find(existsSync);

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };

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

test('Gallery and files', {
  skip: !chrome && !process.env.CI ? 'Install Chrome or set CHROME_BIN' : false, timeout: 180000,
}, async (t) => {
  assert.ok(chrome, 'Set CHROME_BIN to run browser tests');
  const { chromium, devices } = await import('playwright-core');
  const outDir = mkdtempSync(join(tmpdir(), 'pore-media-'));
  await build({ logLevel: 'error', build: { outDir, emptyOutDir: true } });
  const server = createServer((req, res) => {
    const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^(\.\.[/\\])+/, '');
    let file = join(outDir, path);
    if (!file.startsWith(outDir) || !existsSync(file) || /[\\/]$/.test(path)) file = join(outDir, 'index.html');
    res.writeHead(200, { 'Content-Type': TYPES[extname(file)] || 'application/octet-stream' });
    res.end(readFileSync(file));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const url = `http://127.0.0.1:${server.address().port}/`;
  const browser = await chromium.launch({ executablePath: chrome, headless: true });
  t.after(async () => {
    await browser.close();
    server.close();
    server.closeAllConnections();
    await rm(outDir, { recursive: true, force: true });
  });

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

    // Documents open inside the app from anywhere on their row.
    await page.locator('.app-rail [aria-label^="Arquivos"]').first().click();
    await add(page, 'arquivos', [
      { name: 'leituras.csv', mimeType: 'text/csv', buffer: Buffer.from('dia,temp\n1,21\n2,22') },
      { name: 'backup.zip', mimeType: 'application/zip', buffer: Buffer.from('PK') },
    ]);
    const row = page.locator('.file-row');
    await row.first().waitFor();
    assert.equal(await row.count(), 1);
    assert.match(await page.locator('body').innerText(), /backup\.zip não entrou/);
    const r = await box(row.first());
    await page.mouse.click(r.left + r.width * 0.45, r.top + r.height / 2);
    await page.locator('.viewer-sheet td', { hasText: '22' }).waitFor();

    // Its page opens at the block that shows it.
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
    assert.deepEqual(errors, []);
  });
});
