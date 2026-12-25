// A page that changed on two devices at once keeps both versions until one is chosen, and the other
// is only thrown away once the choice is in the page: a page with its editing locked takes none.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openApp, skip } from './app.mjs';
import { newPage } from './new-page.mjs';

const HERE = 'Duas xícaras de farinha';
const CLOUD = 'Três xícaras de farinha';
const MERGED = 'Duas xícaras e meia de farinha';

test('A page with its editing locked loses neither version of a conflict', { skip, timeout: 120000 }, async (t) => {
  const { browser, url } = await openApp(t);
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  /** The versions kept aside, after putting one more there if it is given. */
  const kept = (extra) => page.evaluate((snapshot) => new Promise((resolve, reject) => {
    const open = indexedDB.open('pore.versions.v1');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const store = open.result.transaction('snapshots', 'readwrite').objectStore('snapshots');
      if (snapshot) store.put({ ...snapshot, noteId: localStorage.getItem('pore.active.v1') });
      const all = store.getAll();
      all.onsuccess = () => {
        open.result.close();
        window.dispatchEvent(new Event('pore-drive-conflicts-changed'));
        resolve(all.result.filter((s) => s.reason === 'drive-conflict').map((s) => s.content));
      };
    };
  }), extra);

  await page.goto(url);
  await newPage(page);
  await page.keyboard.type('Pão de casa');
  await page.keyboard.press('Enter');
  await page.keyboard.type(HERE);
  await page.keyboard.press('Control+Shift+P');
  await page.getByRole('switch', { name: 'Travar edição desta página' }).click();
  await page.keyboard.press('Escape');

  // What the sync leaves when the page also changed in the cloud, a little earlier than here.
  const now = Date.now();
  await kept({
    id: 'ver_nuvem', createdAt: now, reason: 'drive-conflict', pageType: 'note', wordCount: 4,
    title: 'Pão de casa', content: CLOUD, conflictSide: 'remote', noteUpdatedAt: now - 60_000,
  });
  await page.getByRole('button', { name: 'Comparar e resolver' }).click();
  const dialog = page.getByRole('dialog', { name: 'Comparador de conflitos do Google Drive' });

  // The page cannot take the version of the cloud, so that version stays.
  await dialog.getByRole('button', { name: 'Manter Nuvem e remover cópia' }).click();
  await dialog.getByRole('alert').filter({ hasText: 'travada' }).waitFor();
  assert.deepEqual(await kept(), [CLOUD]);

  // What was merged by hand is still there after unlocking, and goes into the page.
  await dialog.getByRole('button', { name: 'Mesclar bloco a bloco' }).click();
  await dialog.getByLabel('Resultado final').fill(MERGED);
  await dialog.getByRole('button', { name: 'Destravar edição' }).click();
  await dialog.getByRole('button', { name: 'Destravar edição' }).waitFor({ state: 'detached' });
  await dialog.getByRole('button', { name: 'Salvar mescla e remover cópia' }).click();
  await dialog.waitFor({ state: 'detached' });
  await page.getByText(MERGED, { exact: true }).first().waitFor();
  assert.deepEqual(await kept(), []);
  assert.deepEqual(errors, []);
});
