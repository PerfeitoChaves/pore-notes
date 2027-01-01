// The files of the pages between two devices, in the real app: what is deleted for good goes from
// Drive too, one that Drive does not take is named and holds nothing back, one of a page with a PIN
// is never left open, a book opens as soon as its file comes, and a browser that lost its pages gets
// them back instead of deleting them.
// How each of them travels is in tests/browser/driveFiles.ts.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { crc32, deflateSync } from 'node:zlib';
import { openApp, skip } from './app.mjs';
import { addBook, epub, pdf } from './book.mjs';
import { filesHere, openDrive, openNote, syncNow, until, waitForText } from './drive-devices.mjs';
import { newPage } from './new-page.mjs';
import { PIN, protect } from './pin.mjs';

/** A picture of one colour. */
function picture(name, colour) {
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const size = Buffer.alloc(4);
    const sum = Buffer.alloc(4);
    size.writeUInt32BE(data.length);
    sum.writeUInt32BE(crc32(body));
    return Buffer.concat([size, body, sum]);
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(300, 0);
  head.writeUInt32BE(200, 4);
  head.set([8, 2], 8);
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(900, Buffer.from(colour))]);
  return { name, mimeType: 'image/png', buffer: Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]), chunk('IHDR', head),
    chunk('IDAT', deflateSync(Buffer.concat(Array(200).fill(row)))), chunk('IEND', Buffer.alloc(0)),
  ]) };
}

/** Puts a file where a button of the screen asks for one. */
async function choose(page, button, file) {
  const asked = page.waitForEvent('filechooser');
  await button.click();
  await (await asked).setFiles([file]);
}
async function addToGallery(page, file) {
  await page.locator('.app-rail [aria-label^="Galeria"]').first().click();
  await choose(page, page.locator('.media-tools [aria-label="Adicionar imagens"], button:has-text("Adicionar imagens")')
    .locator('visible=true').last(), file);
  await page.getByRole('button', { name: `Ver ${file.name}` }).waitFor();
}
async function command(page, text, item) {
  await page.keyboard.press('Control+k');
  const palette = page.locator('.palette-dialog');
  await palette.locator('input').fill(text);
  await palette.getByText(item).first().click();
  await palette.waitFor({ state: 'detached' });
}
const filesOn = async (drive) => (await drive.files()).filter((f) => f.appProperties?.k === 'media');

test('the files of the pages between two devices', { skip, timeout: 240000, concurrency: 3 }, async (t) => {
  const app = await openApp(t);
  await Promise.all([
    t.test('a picture deleted for good goes from Drive and from the other device', async (t) => {
      const drive = await openDrive(t, app);
      const { page: phone } = await drive.openDevice('phone');
      phone.on('dialog', (dialog) => dialog.accept());
      // One page with a PIN used to be enough for no file to be ever deleted.
      await newPage(phone);
      await phone.keyboard.type('Cofre');
      await protect(phone);
      await addToGallery(phone, picture('praia.png', [90, 150, 200]));
      await until('the picture did not get to Drive', async () => (await filesOn(drive)).length);
      const { page: pc } = await drive.openDevice('pc');
      await until('the picture did not get to the PC', async () => (await filesHere(pc)).length);

      await phone.getByRole('button', { name: 'Ver praia.png' }).click();
      await phone.locator('.viewer').getByRole('button', { name: 'Excluir praia.png' }).click();
      await phone.locator('.viewer').waitFor({ state: 'detached' });
      await until('the picture is still on the phone', async () => !(await filesHere(phone)).length);
      await until('the picture is still on Drive', async () => !(await filesOn(drive)).length);
      await syncNow(pc);
      await until('the picture is still on the PC', async () => !(await filesHere(pc)).length);
      assert.deepEqual(drive.errors, []);
    }),

    t.test('a file that Drive does not take is named, and the notes go on', async (t) => {
      const drive = await openDrive(t, app);
      const { page } = await drive.openDevice('phone');
      await newPage(page);
      await page.keyboard.type('Viagem');
      let refused = 0;
      drive.refuses = (text) => text.includes('"k":"media"') && ++refused && { status: 413, message: 'Request Entity Too Large' };
      await addToGallery(page, picture('praia.png', [90, 150, 200]));
      await until('the picture was not sent', () => refused);
      await command(page, 'Viagem', 'Viagem');
      await page.locator('.title-input').first().click();
      await page.keyboard.press('End');
      await page.keyboard.type(' de verão');
      await until('the note waited for the picture', () => drive.uploads.some((u) => u.includes('Viagem de verão')));

      await page.keyboard.press('Control+Shift+S');
      const panel = page.getByRole('region', { name: 'Google Drive' });
      const waiting = panel.getByRole('list', { name: 'Arquivos que ainda não subiram ou desceram' });
      await waiting.getByText('praia.png').waitFor();
      await waiting.getByText('grande demais').waitFor();
      drive.refuses = () => undefined;
      await panel.getByRole('button', { name: 'Sincronizar agora' }).click();
      await waiting.waitFor({ state: 'detached' });
      assert.equal((await filesOn(drive)).length, 1);
      assert.deepEqual(drive.errors, []);
    }),

    // It syncs every few seconds, and as soon as its window is chosen. When that began under the
    // finger, the button went off before the click, which was lost, and the file waited on.
    t.test('a click on "Sincronizar agora" counts when the app begins to sync by itself under it', async (t) => {
      const drive = await openDrive(t, app);
      const { page } = await drive.openDevice('phone');
      drive.refuses = (text) => text.includes('"k":"media"') && { status: 413, message: 'Request Entity Too Large' };
      await addToGallery(page, picture('praia.png', [90, 150, 200]));
      await page.keyboard.press('Control+Shift+S');
      const panel = page.getByRole('region', { name: 'Google Drive' });
      const waiting = panel.getByRole('list', { name: 'Arquivos que ainda não subiram ou desceram' });
      await waiting.getByText('praia.png').waitFor();
      drive.refuses = () => undefined;
      await panel.getByRole('button', { name: 'Sincronizar agora' }).hover();
      // Drive answers nothing until the finger is up.
      let answer;
      const answered = new Promise((resolve) => { answer = resolve; });
      await page.route('https://www.googleapis.com/**', async (route) => {
        await answered;
        await route.fallback();
      });
      await page.mouse.down();
      await syncNow(page);
      await panel.getByRole('button', { name: 'Sincronizando…' }).waitFor();
      await page.mouse.up();
      answer();
      await waiting.waitFor({ state: 'detached' });
      assert.equal((await filesOn(drive)).length, 1);
      assert.deepEqual(drive.errors, []);
    }),

    t.test('a picture in a conversation with a PIN is locked here and on Drive, and opens on the other device', async (t) => {
      const drive = await openDrive(t, app);
      const { page: phone } = await drive.openDevice('phone');
      await command(phone, 'feed', 'Nova página: Feed (Discord)');
      await phone.getByLabel('Título do feed').fill('Conversa');
      await protect(phone);
      await choose(phone, phone.getByLabel('Anexar imagem'), picture('praia.png', [90, 150, 200]));
      await phone.getByText('Imagem pronta para envio').waitFor();
      await phone.getByLabel('Enviar mensagem').click();
      await phone.getByAltText('Anexo no feed').waitFor();
      const [stored] = await filesHere(phone);
      assert.ok(stored.locked && !stored.open, 'it was left open on the phone');
      const [sent] = await until('it did not get to Drive', async () => {
        const all = await filesOn(drive);
        return all.length && all;
      });
      assert.notEqual(sent.appProperties.rev, 'plain');

      const { page: pc } = await drive.openDevice('pc');
      await openNote(pc, 'Conversa');
      await pc.getByLabel('PIN dígito 1').first().focus();
      await pc.keyboard.type(PIN);
      const shown = pc.getByAltText('Anexo no feed');
      await shown.waitFor();
      assert.equal(await shown.evaluate((img) => img.decode().then(() => img.naturalWidth)), 300);
      assert.deepEqual(drive.errors, []);
    }),

    t.test('a book that gets here before its file opens when the file comes', async (t) => {
      const drive = await openDrive(t, app);
      const { page: phone } = await drive.openDevice('phone');
      await addBook(phone, phone.url(), { name: 'papel.epub', mimeType: 'application/epub+zip', buffer: epub() });
      await phone.locator('.book-frame-wrap.is-ready').waitFor();
      await command(phone, 'abrir livros', 'Abrir Livros');
      await phone.locator('.books-screen-wrap input[type=file]').setInputFiles(pdf('manual.pdf', ['Capa', 'Um']));
      await until('the books did not get to Drive', () => ['papel.epub', 'manual.pdf'].every((name) =>
        drive.uploads.some((sent) => sent.includes(`"name":"${name}"`))));

      let come;
      drive.holds = new Promise((resolve) => { come = resolve; });
      const [{ page: pc }, { page: tablet }] = await Promise.all([drive.openDevice('pc'), drive.openDevice('tablet')]);
      await openNote(pc, 'O papel no jardim');
      await pc.getByRole('heading', { name: 'O papel no jardim ainda não chegou' }).waitFor();
      await openNote(tablet, 'manual');
      await tablet.getByText('O arquivo está no Drive e ainda não chegou aqui. Ele abre sozinho quando chegar.').waitFor();
      come();
      await pc.locator('.book-frame-wrap.is-ready').waitFor();
      await tablet.locator('.pdf-pages').waitFor();
      assert.deepEqual(drive.errors, []);
    }),

    t.test('a browser that lost its pages gets them back from Drive', async (t) => {
      const drive = await openDrive(t, app);
      const { page } = await drive.openDevice('phone');
      const address = page.url();
      await newPage(page);
      await page.keyboard.type('Receita da avó');
      const pagesOn = async () => (await drive.files()).filter((f) => f.appProperties?.k === 'note').map((f) => f.id);
      /** The state of the sync has all of them: it is what would take the lost ones for deleted. */
      const agreed = () => page.evaluate(() => {
        const { notes } = JSON.parse(localStorage.getItem('pore.drive.state.v1'));
        return Object.values(notes).map((note) => note.f);
      });
      await until('the page did not get to Drive', () => drive.uploads.some((u) => u.includes('Receita da avó')));
      // Counted anew each time: the others may still be on their way to Drive.
      const before = await until('the sync did not end', async () => {
        const there = await pagesOn();
        return there.length > 0 && (await agreed()).length === there.length && there;
      });

      // Browsers clear what a site keeps when the disk fills up. What is small, as the state of the sync, stays.
      // From a picture of the same address: with the app open, its databases would not go.
      await page.goto(`${address}icon-192.png`);
      const lost = await page.evaluate(async () => {
        const all = (await indexedDB.databases()).map((d) => d.name);
        await Promise.all(all.map((name) => new Promise((resolve, reject) => {
          const gone = indexedDB.deleteDatabase(name);
          gone.onsuccess = resolve;
          gone.onerror = gone.onblocked = () => reject(new Error(`${name} did not go`));
        })));
        return all.length;
      });
      assert.ok(lost);
      await page.goto(address, { waitUntil: 'networkidle' });
      await syncNow(page);
      await openNote(page, 'Receita da avó');
      await waitForText(page, 'Receita da avó', 'the page that was lost');
      const after = await pagesOn();
      assert.deepEqual(before.filter((id) => !after.includes(id)), [], 'pages were deleted from Drive');
      assert.deepEqual(drive.errors, []);
    }),

    t.test('on mobile, a missing video shows Drive download status and plays once delivered', async (t) => {
      const drive = await openDrive(t, app);
      const { page: pc } = await drive.openDevice('pc');
      await newPage(pc);
      await pc.keyboard.type('Clipes');
      const TINY_WEBM_BASE64 =
        'GkXfo59ChoEBQveBAULygQRC84EIQoKEd2VibUKHgQRChYECGFOAZwEAAAAAAAFeEU2bdLlNu4tTq4QVSalmU6yBbk27i1OrhBZUrmtTrIGTTbuLU6uEH0O2dVOsgdRNu4xTq4QcU7trU6yCAUzsrgAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAVSalmoCrXsYMPQkBEiYQ/gAAATYCGQ2hyb21lV0GGQ2hyb21lFlSua7yuuteBAXPFh3PhBDR5W3GDgQFV7oEBhoVWX1ZQOOCdsIEQuoEQU8CBAVWwkFWxgQFVuYECVbqBDVW7gQEfQ7Z1AQAAAAAAAGzngQCg56G8gQAAAPACAJ0BKhAAEAAABwiFhYiZhIgBJBATrVAfwB/QEGpvcP7prf/+2f+FIMX/20D/+xk1BwDL/sR4daGmpqTugQGlnxACAJ0BKhAAEAAABwiFhYiZhIgBJBAAYGsA/v+6gwAcU7trjbuLs4EAt4b3gQHxgdQ=';
      const webmBytes = Array.from(Buffer.from(TINY_WEBM_BASE64, 'base64'));
      const mediaId = 'media_mobile_clip_1';
      await pc.evaluate(async ({ id, bytes }) => {
        const db = await new Promise((resolve, reject) => {
          const open = indexedDB.open('pore.media.v1', 1);
          open.onupgradeneeded = () => {
            if (!open.result.objectStoreNames.contains('files')) {
              open.result.createObjectStore('files', { keyPath: 'id' });
            }
          };
          open.onsuccess = () => resolve(open.result);
          open.onerror = () => reject(open.error);
        });
        const blob = new Blob([new Uint8Array(bytes)], { type: 'video/webm' });
        await new Promise((resolve, reject) => {
          const tx = db.transaction('files', 'readwrite');
          tx.objectStore('files').put({
            id,
            name: 'clipe.webm',
            mime: 'video/webm',
            size: blob.size,
            createdAt: Date.now(),
            blob,
          });
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error);
          tx.onabort = () => reject(tx.error);
        });
        db.close();
      }, { id: mediaId, bytes: webmBytes });
      await pc.getByRole('tab', { name: 'Markdown' }).click();
      await pc.locator('textarea.body-textarea').fill(`:::video[clipe](media:${mediaId})`);
      await until('the video did not get to Drive', async () => (await filesOn(drive)).length);

      let release;
      drive.holds = new Promise((resolve) => { release = resolve; });
      const { page: phone } = await drive.openDevice('mobile-video', { viewport: { width: 390, height: 844 } });
      await phone.getByRole('button', { name: 'Abrir menu e páginas' }).click();
      await openNote(phone, 'Clipes');
      // Wait for Drive download status message (not silent "Vídeo indisponível.")
      await phone.getByText(/Baixando vídeo do Google Drive|O arquivo está no Drive/i).first().waitFor({ timeout: 20000 });
      release();
      const video = phone.locator('video.pore-video-player');
      await video.waitFor({ timeout: 20000 });
      const src = await video.getAttribute('src');
      assert.ok(src && src.startsWith('blob:'), `expected blob: video src, got ${src}`);
      const videoWidth = await video.evaluate(async (el) => {
        if (el.readyState < 1) {
          await new Promise((resolve, reject) => {
            const timer = setTimeout(() => reject(new Error('timed out waiting for loadedmetadata')), 10_000);
            el.addEventListener('loadedmetadata', () => { clearTimeout(timer); resolve(); }, { once: true });
            el.addEventListener('error', () => { clearTimeout(timer); reject(new Error(`video decode error: ${el.error?.code}`)); }, { once: true });
          });
        }
        return el.videoWidth;
      });
      assert.ok(videoWidth > 0, `expected decodable video width > 0, got ${videoWidth}`);
      assert.deepEqual(drive.errors, []);
    }),

    t.test('on mobile in hybrid mode (Supabase on, Drive off), missing video prompts to connect Google Drive', async (t) => {
      const { browser, url } = app;
      const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
      t.after(() => context.close());
      await context.addInitScript(() => {
        localStorage.setItem('pore.supabase.state.v1', JSON.stringify({
          enabled: true,
          notes: {},
          accountEmail: 'user@example.test',
        }));
      });
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', (e) => errors.push(e.message));
      await page.goto(url, { waitUntil: 'networkidle' });
      await newPage(page);
      const titleInput = page.locator('.title-input').first();
      await titleInput.fill('Arquivos híbridos');
      await page.locator('.mobile-topbar-btn[data-page-dots-trigger]').click();
      await page.getByRole('menuitem', { name: /Modo Markdown/i }).click();
      await page.locator('textarea.body-textarea').fill(':::video[12 encontros](media:media_remote_only_1)');
      await page.locator('.mobile-mode-pill').click();

      await page.getByText('Vídeo no Google Drive').waitFor({ timeout: 15000 });
      await page.getByRole('button', { name: 'Conectar Google Drive' }).click();
      await page.locator('[aria-label="Sincronização"]').waitFor({ state: 'visible', timeout: 10000 });
      assert.deepEqual(errors, []);
    }),
  ]);
});
