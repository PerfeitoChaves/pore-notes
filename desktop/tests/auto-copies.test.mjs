// The copies the app makes by itself, and the way back to one of them. On the PC they go to the disk
// through the real keeper of the local server; the phone is pretend, and keeps them in the memory.
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { strFromU8, unzipSync } from 'fflate';
import { createCopies } from '../copies.mjs';
import { guardPage, openApp, skip } from './app.mjs';
import { png } from './cofre-app.mjs';
import { copiesBehind } from './copies-fixture.mjs';
import { newPage } from './new-page.mjs';
import { protect } from './pin.mjs';

const PHOTO = png(40, 30, [200, 40, 40], 'foto-do-teste');
const DAY_ONE = '2027-01-05T09:00:00';
const PC = { viewport: { width: 1280, height: 860 }, locale: 'pt-BR', timezoneId: 'America/Sao_Paulo' };

const until = async (what, look) => {
  const end = Date.now() + 15_000;
  for (;;) {
    const found = await look();
    if (found) return found;
    assert.ok(Date.now() < end, `Timed out: ${what}`);
    await new Promise((done) => setTimeout(done, 100));
  }
};

/** What a person finds in the file. */
const inside = (bytes) => {
  const files = unzipSync(bytes);
  const { notes, mediaManifest } = JSON.parse(strFromU8(files['workspace.json']));
  return { files, text: strFromU8(files['workspace.json']), mediaManifest, titles: notes.map((n) => n.title), contents: notes.map((n) => n.content) };
};

async function start(t, context, url, guard = {}) {
  const page = await context.newPage();
  page.setDefaultTimeout(15_000);
  guardPage(t, page, guard);
  await page.clock.install({ time: new Date(`${DAY_ONE}-03:00`) });
  await page.goto(url);
  return page;
}

async function write(page, title, body) {
  await newPage(page);
  await page.keyboard.type(title);
  await page.keyboard.press('Enter');
  await page.keyboard.type(body);
  await saved(page, body);
}

/** Waits for a text to be in the notes on the disk. */
const saved = (page, text) => until(`"${text}" to be saved`, () => page.evaluate((wanted) => new Promise((done) => {
  const open = indexedDB.open('pore.data.v1');
  open.onsuccess = () => {
    const all = open.result.transaction('noteRows').objectStore('noteRows').getAll();
    all.onsuccess = () => {
      open.result.close();
      done(JSON.stringify(all.result).includes(wanted));
    };
  };
}), text));

const settings = (page) => page.locator('[aria-label="Configurações do aplicativo pore."]');
async function openCard(page) {
  await page.keyboard.press('Control+,');
  await settings(page).getByRole('button', { name: 'Dados & nuvem' }).click();
  return settings(page).locator('.copies-card');
}
async function closeSettings(page) {
  await page.keyboard.press('Escape');
  await settings(page).waitFor({ state: 'detached' });
}

test('on the PC', { skip, timeout: 240_000 }, async (t) => {
  const home = mkdtempSync(join(tmpdir(), 'pore-copias-'));
  const dir = join(home, 'copias');
  t.after(() => rmSync(home, { recursive: true, force: true }));
  let broken = false;
  const keeper = copiesBehind(() => createCopies({ dir }));
  const local = (req, res) => {
    if (broken && req.url.includes('/append')) {
      res.writeHead(507, { 'Content-Type': 'application/json' }).end(JSON.stringify({ ok: false, error: 'Sem espaço no disco' }));
      return true;
    }
    return keeper(req, res);
  };
  const { browser, url } = await openApp(t, { local });
  const names = (kind = 'copia') => {
    try {
      return readdirSync(dir).filter((name) => name.startsWith(`pore-${kind}-`)).sort();
    } catch {
      return [];
    }
  };
  const latest = () => inside(readFileSync(join(dir, names().at(-1))));
  const context = await browser.newContext(PC);
  const page = await start(t, context, url, { allowConsole: [/507/] });

  await t.test('the copy of the day is made without being asked, and holds pages and files', async () => {
    await write(page, 'Diário', 'manhã de chuva');
    await page.evaluate(async (bytes) => {
      const data = new DataTransfer();
      data.items.add(new File([new Uint8Array(bytes)], 'praia.png', { type: 'image/png' }));
      document.activeElement.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
    }, [...PHOTO]);
    await saved(page, '(media:');
    assert.deepEqual(names(), [], 'not while the app is still starting');
    await page.clock.fastForward(31_000);
    await until('the copy', () => names().length === 1);
    assert.match(names()[0], /^pore-copia-2027-01-05-09\d{4}\.zip$/);
    const copy = latest();
    assert.ok(copy.titles.includes('Diário') && copy.text.includes('manhã de chuva'));
    assert.equal(copy.mediaManifest.length, 1);
    assert.ok(Object.entries(copy.files).some(([name, bytes]) => name.startsWith('media/') && bytes.length > 50), 'the picture goes along');
  });

  await t.test('once a day, and only when something changed', async () => {
    await page.clock.fastForward('03:00:00');
    await page.waitForTimeout(500);
    assert.equal(names().length, 1, 'the same day');
    await page.clock.fastForward('24:00:00');
    await page.waitForFunction(() => new Date(JSON.parse(localStorage.getItem('pore.copies.v1')).okAt).getDate() === 6);
    assert.equal(names().length, 1, 'a day in which nothing was written');
    await write(page, 'Mercado', 'comprar manga');
    await page.clock.fastForward('24:00:00');
    await until('the copy of the next day', () => names().length === 2);
    assert.ok(latest().text.includes('comprar manga'));
  });

  await t.test('a page with a PIN goes locked', async () => {
    await write(page, 'Segredo', 'a senha do cofre da vovó');
    await protect(page);
    await saved(page, '"lock"');
    const card = await openCard(page);
    await card.getByRole('button', { name: 'Copiar agora' }).click();
    await until('the copy', () => latest().text.includes('"lock"'));
    assert.equal(latest().text.includes('vovó'), false);
    // The one before it only goes once the new one is whole on the disk, so for a moment there are both.
    await until('the newest of a day to take the place of the one before it', () => names().length === 2);
    assert.ok(latest().text.includes('"lock"'), 'it is the newest that stays');
    await closeSettings(page);
  });

  await t.test('going back to a day keeps what was here first', async () => {
    await write(page, 'Depois', 'escrito depois da cópia');
    const card = await openCard(page);
    await card.getByRole('button', { name: 'Voltar para uma cópia' }).click();
    await card.getByRole('button', { name: /^Restaurar a cópia de 5 de janeiro/ }).click();
    const dialog = page.getByRole('dialog').filter({ hasText: 'substituirá o espaço atual' });
    await dialog.getByText('é guardado antes').waitFor();
    assert.deepEqual(names('antes'), [], 'nothing is made before the person says yes');
    await dialog.getByRole('button', { name: 'Restaurar backup' }).click();
    await dialog.waitFor({ state: 'detached' });
    await until('the pages of that day', () => page.evaluate(() => new Promise((done) => {
      const open = indexedDB.open('pore.data.v1');
      open.onsuccess = () => {
        const all = open.result.transaction('noteRows').objectStore('noteRows').getAll();
        all.onsuccess = () => {
          open.result.close();
          const text = JSON.stringify(all.result);
          done(text.includes('manhã de chuva') && !text.includes('comprar manga'));
        };
      };
    })));
    assert.equal(names('antes').length, 1);
    assert.ok(inside(readFileSync(join(dir, names('antes')[0]))).text.includes('escrito depois da cópia'));
  });

  await t.test('a full disk is told, nothing is half done, and nothing is restored', async () => {
    broken = true;
    await write(page, 'Novo', 'não pode sumir');
    const card = await openCard(page);
    await card.getByRole('button', { name: 'Copiar agora' }).click();
    await card.getByText('A última tentativa falhou: Sem espaço no disco').waitFor();
    assert.deepEqual(readdirSync(dir).filter((name) => name.endsWith('.part')), []);
    await card.getByRole('button', { name: 'Voltar para uma cópia' }).click();
    await card.getByRole('button', { name: /^Restaurar/ }).last().click();
    const dialog = page.getByRole('dialog').filter({ hasText: 'substituirá o espaço atual' });
    await dialog.getByRole('button', { name: 'Restaurar backup' }).click();
    await dialog.getByText(/nada foi trocado/).waitFor();
    await dialog.getByRole('button', { name: 'Cancelar' }).click();
    await saved(page, 'não pode sumir');
    broken = false;
  });

  await t.test('turned off, it makes none', async () => {
    const before = names();
    const card = await openCard(page);
    await card.getByRole('switch', { name: 'Alternar cópia automática' }).click();
    await closeSettings(page);
    await page.clock.fastForward('48:00:00');
    await page.waitForTimeout(500);
    assert.deepEqual(names(), before);
  });
});

test('on the phone', { skip, timeout: 120_000 }, async (t) => {
  const { browser, url } = await openApp(t);
  const { devices } = await import('playwright-core');
  const { defaultBrowserType: _browser, ...pixel } = devices['Pixel 7'];
  const kept = new Map();
  const coming = new Map();
  const answer = {
    listCopies: () => ({ available: true, copies: [...kept].map(([name, bytes]) => ({ name, size: bytes.length })) }),
    beginSaveFile: () => {
      coming.set('t', []);
      return { token: 't' };
    },
    appendSaveFile: ({ token, dataBase64 }) => void coming.get(token).push(Buffer.from(dataBase64, 'base64')),
    cancelSaveFile: ({ token }) => void coming.delete(token),
    keepCopy: ({ token, filename }) => void kept.set(filename, Buffer.concat(coming.get(token))),
    readCopy: ({ filename, offset, length }) => ({ dataBase64: kept.get(filename).subarray(offset, offset + length).toString('base64') }),
    removeCopies: ({ filenames }) => filenames.forEach((name) => kept.delete(name)),
  };
  const context = await browser.newContext({ ...pixel, locale: 'pt-BR', timezoneId: 'America/Sao_Paulo' });
  await context.exposeFunction('askPhone', (method, options) => answer[method](options) ?? {});
  await context.addInitScript((methods) => {
    window.androidBridge = { postMessage() {} };
    window.Capacitor = {
      PluginHeaders: [{ name: 'PoreNative', methods: methods.map((name) => ({ name, rtype: 'promise' })) }],
      nativePromise: async (plugin, method, options) => (plugin === 'PoreNative' ? window.askPhone(method, options) : {}),
      nativeCallback: () => '1',
    };
  }, Object.keys(answer));
  const page = await start(t, context, url);
  await page.locator('.title-input').first().waitFor();
  const title = page.locator('.title-input:not(.stage-ghost *)').first();
  await title.fill('Escrito no celular');
  await saved(page, 'Escrito no celular');
  await page.clock.fastForward(31_000);
  await until('the copy', () => kept.size === 1);
  assert.ok(inside(new Uint8Array([...kept.values()][0])).titles.includes('Escrito no celular'));

  await title.fill('Mudou de nome');
  await saved(page, 'Mudou de nome');
  const ask = page.getByRole('dialog').filter({ hasText: 'substituirá o espaço atual' });
  const choose = async () => {
    const card = await openCard(page);
    await card.getByText('em Documentos/Pore').waitFor();
    await card.getByRole('button', { name: 'Voltar para uma cópia' }).click();
    await card.getByRole('button', { name: /^Restaurar/ }).click();
    // The settings make way for the question.
    await ask.waitFor();
    await card.waitFor({ state: 'detached' });
  };
  await choose();
  await ask.getByRole('button', { name: 'Cancelar' }).click();
  await ask.waitFor({ state: 'detached' });
  assert.equal(await title.inputValue(), 'Mudou de nome');
  await choose();
  await ask.getByRole('button', { name: 'Restaurar backup' }).click();
  await saved(page, 'Escrito no celular');
  await until('what was here before', () => [...kept.keys()].some((name) => name.startsWith('pore-antes-')));
  const before = [...kept].find(([name]) => name.startsWith('pore-antes-'))[1];
  assert.ok(inside(new Uint8Array(before)).titles.includes('Mudou de nome'));

  // A week in which none could be made is told: a copy that stopped and says nothing is worse than none.
  const reminder = page.locator('.topbar--mobile .backup-reminder-pill');
  assert.equal(await reminder.count(), 0);
  answer.beginSaveFile = () => { throw new Error('Sem espaço'); };
  await title.fill('Com o celular cheio');
  await saved(page, 'Com o celular cheio');
  for (let day = 0; day < 9; day++) await page.clock.fastForward('24:00:00');
  await reminder.getByText(/Sem backup há \d+ dias/).waitFor();
});

test('on the web there is no such card', { skip, timeout: 60_000 }, async (t) => {
  const { browser, url } = await openApp(t);
  const context = await browser.newContext(PC);
  const page = await start(t, context, url);
  await page.locator('.title-input').first().waitFor();
  assert.equal(await (await openCard(page)).count(), 0);
  await settings(page).getByRole('button', { name: /Exportar backup completo/ }).waitFor();
});
