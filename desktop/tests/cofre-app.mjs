// The Cofre in the app, used the way a person does on the PC, with its real engine behind the page.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { crc32, deflateSync } from 'node:zlib';
import { createCofre } from '../cofre.mjs';
import { openApp } from './app.mjs';
import { pdf } from './book.mjs';

export const PASSWORD = 'manga verde no quintal';

/** A picture of one colour, with a mark in it that no compression hides. */
export function png(width, height, [r, g, b], mark = '') {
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
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]), chunk('IHDR', head),
    ...(mark ? [chunk('tEXt', Buffer.from(`Comment\0${mark}`))] : []),
    chunk('IDAT', deflateSync(Buffer.concat(Array(height).fill(row)))), chunk('IEND', Buffer.alloc(0)),
  ]);
}

/** Four seconds: two of red and two of blue. */
export const FILM = Buffer.from('GkXfo59ChoEBQveBAULygQRC84EIQoKEd2VibUKHgQJChYECGFOAZwEAAAAAAANLEU2bdLpNu4tTq4QVSalmU6yBoU27i1OrhBZUrmtTrIHGTbuMU6uEElTDZ1OsggEMTbuMU6uEHFO7a1OsggM17AEAAAAAAABZAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAVSalmoCrXsYMPQkBNgIRMYXZmV0GETGF2ZkSJiECvQAAAAAAAFlSua8GuAQAAAAAAADjXgQFzxYgAAAAAAAAAAZyBACK1nIN1bmSIgQCGhVZfVlA5g4EBI+ODhAvrwgDgibCBQLqBMJqBAhJUw2fUc3PRY8CLY8WIAAAAAAAAAAFnyJxFo4dFTkNPREVSRIePTGF2YyBsaWJ2cHgtdnA5Z8ihRaOIRFVSQVRJT05Eh5MwMDowMDowNC4wMDAwMDAwMDAAH0O2dUHK54EAo6mBAACAgkmDQgAD8AL2ADgkHBlwAAAwYAAAWg7/0IAP//2fL///8URIAKOTgQDIAIYAQJIcAF/gAAMgAABUcKOTgQGQAIYAQJIcAF8AAAMgAABUcKOTgQJYAIYAQJIcAF/gAAMgAABUcKOTgQMgAIYAQJIcAF3AAAMgAABUcKOTgQPoAIYAQJIcAF/gAAMgAABUcKOTgQSwAIYAQJIcAF8AAAMgAABUcKOTgQV4AIYAQJIcAF/gAAMgAABUcKOTgQZAAIYAQJIcAFuAAAMgAABUcKOTgQcIAIYAQJIcAF/gAAMgAABUcKOggQfQAIYAwJJwAW4AAAxgAAABM/9xEAAj///lwf/swACjk4EImACGAECSHABf4AADIAAAVHCjk4EJYACGAECSHABdwAADIAAAVHCjk4EKKACGAECSHABf4AADIAAAVHCjk4EK8ACGAECSHABfAAADIAAAVHCjk4ELuACGAECSHABf4AADIAAAVHCjk4EMgACGAECSHABbgAADIAAAVHCjk4ENSACGAECSHABf4AADIAAAVHCjk4EOEACGAECSHABfAAADIAAAVHCjk4EO2ACGAECSHABf4AADIAAAVHAcU7trkbuPs4EAt4r3gQHxggFl8IED', 'base64');
export const LETTER = Buffer.from('Querido diário, hoje choveu canivete.\n');
export const MANUAL = pdf('manual.pdf', ['Capa azul', 'Segunda folha']).buffer;

const readJson = async (req) => {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
};
const sendJson = (res, status, said) => res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(said));

/** Puts the engine behind the page, as the app's local server does. */
export const behind = (engine) => (req, res) => {
  const url = new URL(req.url, 'http://x');
  const cofre = engine();
  if (!cofre || !url.pathname.startsWith('/__pore_cofre/')) return false;
  cofre.handle(req, res, url, readJson, sendJson).catch(() => (res.headersSent ? res.destroy() : res.writeHead(500).end()));
  return true;
};

/**
 * The windows in which Windows asks for a file or a folder do not open in a test. What the person would
 * pick there is real all the same: files in the only folder of the disk that a page may write to alone.
 */
async function giveDisk(context) {
  await context.addInitScript(() => {
    const disk = () => navigator.storage.getDirectory();
    const at = async (path, make) => {
      const parts = path.split('/');
      const name = parts.pop();
      let folder = await disk();
      for (const part of parts) folder = await folder.getDirectoryHandle(part, { create: make });
      return { folder, name };
    };
    window.disk = {
      async write(path, base64) {
        const { folder, name } = await at(path, true);
        const out = await (await folder.getFileHandle(name, { create: true })).createWritable();
        await out.write(await (await fetch(`data:application/octet-stream;base64,${base64}`)).arrayBuffer());
        await out.close();
      },
      async read(path) {
        const { folder, name } = await at(path);
        const bytes = new Uint8Array(await (await (await folder.getFileHandle(name)).getFile()).arrayBuffer());
        return btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join(''));
      },
      async names(path = '') {
        let folder = await disk();
        for (const part of path.split('/').filter(Boolean)) folder = await folder.getDirectoryHandle(part);
        const found = [];
        for await (const name of folder.keys()) found.push(name);
        return found.sort();
      },
      async handle(path) {
        const { folder, name } = await at(path);
        return folder.getFileHandle(name).catch(() => folder.getDirectoryHandle(name));
      },
      picked: [],
    };
    window.showOpenFilePicker = async () => Promise.all(window.disk.picked.map(window.disk.handle));
    window.showSaveFilePicker = async ({ suggestedName }) => (await disk()).getFileHandle(`salvo-${suggestedName}`, { create: true });
    window.showDirectoryPicker = async () => (await disk()).getDirectoryHandle('escolhida', { create: true });
    DataTransferItem.prototype.getAsFileSystemHandle = function handle() {
      return window.disk.handle(this.getAsFile().name).catch(() => null);
    };
  });
}

export const write = async (page, files) => {
  for (const [path, bytes] of Object.entries(files)) {
    await page.evaluate(([p, b]) => window.disk.write(p, b), [path, bytes.toString('base64')]);
  }
};
export const read = async (page, path) => Buffer.from(await page.evaluate((p) => window.disk.read(p), path), 'base64');
export const names = (page, path) => page.evaluate((p) => window.disk.names(p), path);

/** Waits for a film to be going on. */
export const plays = (film) => film.evaluate((video) => new Promise((done, fail) => {
  setTimeout(() => fail(new Error(`stopped at ${video.currentTime}: ${video.error?.message ?? 'no error'}`)), 6000);
  video.addEventListener('timeupdate', () => video.currentTime > 0 && done());
  video.play().catch(fail);
}));

/** Waits for a file to be on the disk with these bytes. `waitForFunction` does not wait for what answers later. */
export async function arrived(page, path, bytes) {
  for (let left = 80; left > 0; left--) {
    if ((await read(page, path).catch(() => null))?.equals(bytes)) return;
    await page.waitForTimeout(100);
  }
  assert.fail(`${path} never arrived whole`);
}

/** What PoreDesktop.cs asks for when its window is closed or Windows is locked. */
export const programIsAway = (url) => fetch(new URL('/__pore_cofre/away', url), { method: 'POST', headers: { 'X-Pore-Client': '1' } });

export const rail = (page) => page.locator('.app-rail').getByRole('button', { name: /^Cofre/ });
export const door = (page) => page.getByRole('heading', { name: 'Cofre trancado' });
export const file = (page, name) => page.getByRole('button', { name: new RegExp(`^(Ver|Tocar) ${name.replace(/\W/g, '\\$&')}$`) });
export const shown = (page) => page.locator('.cofre-library .file-row-open').allTextContents();

export async function unlock(page, password = PASSWORD) {
  await page.getByLabel('Senha do Cofre', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Abrir', exact: true }).click();
}

/** Writes the files outside, and stores them with the button. */
export async function store(page, files) {
  await write(page, files);
  await page.evaluate((paths) => { window.disk.picked = paths; }, Object.keys(files));
  await page.locator('.media-tools').getByRole('button', { name: 'Adicionar arquivos' }).click();
  for (const path of Object.keys(files)) await file(page, path.split('/').pop()).waitFor();
}

/** Fills in the form of a new Cofre. */
export async function make(page, password = PASSWORD) {
  await page.getByLabel('Senha do Cofre', { exact: true }).fill(password);
  await page.getByLabel('Repita a senha').fill(password);
  await page.getByRole('checkbox', { name: /perco os arquivos/ }).check();
  await page.getByRole('button', { name: 'Criar Cofre' }).click();
  await page.getByText('O Cofre está vazio').waitFor();
}

/** A Chrome and an address where the app has the Cofre of the test that is running, if it made one. */
export async function openCofre(t) {
  let engine = null;
  const { browser, url } = await openApp(t, { local: behind(() => engine) });

  /** The app on a PC. With `password`, its Cofre is there and open. */
  const start = async (t, { password = PASSWORD, prefs, ...options } = {}) => {
    const home = mkdtempSync(join(tmpdir(), 'pore-tela-'));
    const cofre = createCofre({ dir: join(home, 'cofre'), cost: 2 ** 10, ...options });
    engine = cofre;
    const context = await browser.newContext({ locale: 'pt-BR', viewport: { width: 1280, height: 860 } });
    await giveDisk(context);
    if (prefs) await context.addInitScript((kept) => localStorage.setItem('pore.prefs.v1', JSON.stringify(kept)), prefs);
    const errors = [];
    t.after(async () => {
      await context.close();
      engine = null;
      rmSync(home, { recursive: true, force: true });
      assert.deepEqual(errors, []);
    });
    const page = await context.newPage();
    page.setDefaultTimeout(8000);
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto(url);
    await page.locator('.title-input').first().waitFor({ timeout: 30000 });
    await rail(page).click();
    if (password) await make(page, password);
    return { page, context, home, cofre };
  };
  return { browser, url, start };
}
