// The Arquivos screen as a map of the whole app: every page shows up in its folder or category as
// soon as it opens, and goes to another by dragging, by cut and paste or by a menu, with a way back.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openApp, skip } from './app.mjs';

const folder = (id, name, parentId = null) => ({ id, name, parentId, collapsed: false, createdAt: 1 });
const category = (id, name, folderId) => ({ id, name, folderId, collapsed: false, createdAt: 1 });
const note = (id, title, folderId = null, categoryId = null, extra = {}) => ({
  id, title, folderId, categoryId, pageType: 'note', content: 'texto', parentId: null, pinned: false, archived: false, createdAt: 1, updatedAt: 1000, ...extra,
});
const BACKUP = {
  version: 1,
  exportedAt: new Date().toISOString(),
  structure: {
    folders: [folder('tr', 'Trabalho'), folder('cl', 'Clientes', 'tr'), folder('ca', 'Casa')],
    categories: [category('ti', 'Servidores', 'tr'), category('re', 'Reuniões', 'tr'), category('id', 'Ideias', null)],
  },
  notes: [
    note('plano', 'Plano do mês', 'tr'),
    note('proxmox', 'Migração do Proxmox', 'tr', 'ti'),
    note('virada', 'Checklist da virada', 'tr', 'ti', { parentId: 'proxmox' }),
    note('ata', 'Ata de segunda', 'tr', 're'),
    note('padaria', 'Padaria Aurora', 'cl'),
    note('manual', 'Manual da geladeira', 'ca'),
    note('treino', 'App de treino', null, 'id'),
    note('solta', 'Rascunho solto'),
  ],
};

async function start(browser, url, options) {
  const context = await browser.newContext({ locale: 'pt-BR', ...options });
  const page = await context.newPage();
  page.setDefaultTimeout(8_000);
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(e.message));
  await page.goto(url, { waitUntil: 'load' });
  await page.locator('input[type="file"][accept^=".json,.zip,.pore"]').first().setInputFiles({
    name: 'copia.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(BACKUP)),
  });
  await page.locator('[role="dialog"] button', { hasText: /Restaurar|Importar/ }).last().click();
  await page.getByRole('dialog').waitFor({ state: 'detached' });
  return page;
}

/** The pages under each name on screen, as someone reads them. */
const pagesByGroup = (page) =>
  page.locator('.explorer-group').evaluateAll((all) =>
    Object.fromEntries(all.map((group) => [
      group.getAttribute('aria-label'),
      [...group.querySelectorAll('.explorer-row--note .explorer-row-open')].map((el) => el.textContent).sort(),
    ])));
const group = (page, name) => page.getByRole('region', { name, exact: true });
const line = (page, title) => page.locator('.explorer-row--note', { hasText: title });
const toast = (page, text) => page.locator('.toast', { hasText: text });
/** Where a page is in what the app saved, and not only on screen. */
const saved = (page, id) =>
  page.evaluate((wanted) => new Promise((resolve, reject) => {
    const open = indexedDB.open('pore.data.v1');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const get = db.transaction('noteRows').objectStore('noteRows').get(wanted);
      get.onerror = () => reject(get.error);
      get.onsuccess = () => {
        db.close();
        const { folderId = null, categoryId = null, parentId = null, updatedAt } = get.result ?? {};
        resolve({ folderId, categoryId, parentId, updatedAt });
      };
    };
  }), id);
const savedAs = async (page, id, place) => {
  let last;
  for (let i = 0; i < 50; i += 1) {
    last = await saved(page, id);
    if (Object.entries(place).every(([key, value]) => last[key] === value)) return last;
    await page.waitForTimeout(100);
  }
  return assert.deepEqual(last, place);
};

test('Every page of the app is in Arquivos, and moves from one group to another', { skip, timeout: 150000 }, async (t) => {
  const { browser, url } = await openApp(t);
  const desktop = { viewport: { width: 1280, height: 900 } };
  const openFiles = async (page) => {
    await page.locator('.app-rail [aria-label^="Arquivos"]').first().click();
    await page.locator('.explorer-group').first().waitFor();
  };

  await t.test('all of them are there when it opens, each in its place', async () => {
    const page = await start(browser, url, desktop);
    await openFiles(page);
    assert.deepEqual(await pagesByGroup(page), {
      'Casa': ['Manual da geladeira'],
      'Trabalho': ['Plano do mês'],
      'Trabalho › Clientes': ['Padaria Aurora'],
      'Trabalho › Servidores': ['Checklist da virada', 'Migração do Proxmox'],
      'Trabalho › Reuniões': ['Ata de segunda'],
      'Ideias': ['App de treino'],
      'Sem pasta': ['Rascunho solto'],
    });
    // Measured at the same instant: the screen may still be sliding in.
    const [parent, child] = await page.locator('.explorer-row--note').evaluateAll((rows, titles) =>
      titles.map((title) => rows.find((row) => row.textContent.includes(title)).querySelector('.explorer-row-open').getBoundingClientRect().left),
    ['Migração do Proxmox', 'Checklist da virada']);
    assert.ok(child > parent, `a page under another is further in: ${child} after ${parent}`);

    // The window fills the screen: the list scrolls inside it, and the address stays.
    const frame = await page.locator('.files-explorer').evaluate((el) => el.getBoundingClientRect().bottom);
    assert.ok(frame <= 900, `the window ends on screen, and not at ${frame}`);

    // A closed group hides what is in it and in what is inside it, and says how much that is.
    await group(page, 'Trabalho').getByRole('button', { name: 'Recolher Trabalho' }).click();
    await group(page, 'Trabalho › Clientes').waitFor({ state: 'detached' });
    assert.match(await group(page, 'Trabalho').innerText(), /5/);
    await page.getByRole('searchbox').fill('proxmox');
    await line(page, 'Migração do Proxmox').waitFor();
    assert.deepEqual(await pagesByGroup(page), { 'Trabalho › Servidores': ['Migração do Proxmox'] });
    // The name of a place finds what is in it.
    await page.getByRole('searchbox').fill('servidores');
    await line(page, 'Checklist da virada').waitFor();
    assert.deepEqual(page.errors, []);
    await page.context().close();
  });

  await t.test('dragging: one page, several, over the tree, and nothing where it does not fit', async () => {
    const page = await start(browser, url, desktop);
    await openFiles(page);

    // Dropped anywhere on a group, the page goes there and brings along the one under it.
    await line(page, 'Migração do Proxmox').dragTo(group(page, 'Trabalho › Reuniões').locator('.explorer-row--note'));
    await toast(page, '1 página movida para Reuniões').waitFor();
    assert.deepEqual((await pagesByGroup(page))['Trabalho › Reuniões'], ['Ata de segunda', 'Checklist da virada', 'Migração do Proxmox']);
    const moved = await savedAs(page, 'proxmox', { folderId: 'tr', categoryId: 're' });
    assert.ok(moved.updatedAt > Date.now() - 60_000, 'a move has the date it was made: of two devices, the newest one counts');
    await savedAs(page, 'virada', { categoryId: 're', parentId: 'proxmox' });

    // Desfazer puts both back, and under the same page.
    await page.locator('.toast').getByRole('button', { name: 'Desfazer' }).click();
    await toast(page, 'de volta').waitFor();
    await savedAs(page, 'virada', { categoryId: 'ti', parentId: 'proxmox' });
    assert.deepEqual((await pagesByGroup(page))['Trabalho › Servidores'], ['Checklist da virada', 'Migração do Proxmox']);

    // With more than one picked, dragging any of them takes them all.
    await line(page, 'Plano do mês').locator('.explorer-row-open').click({ modifiers: ['Control'] });
    await line(page, 'Rascunho solto').locator('.explorer-row-open').click();
    await page.locator('.explorer-status', { hasText: '2 selecionados' }).waitFor();
    await line(page, 'Plano do mês').dragTo(group(page, 'Casa'));
    await toast(page, '2 páginas movidas para Casa').waitFor();
    assert.deepEqual((await pagesByGroup(page)).Casa, ['Manual da geladeira', 'Plano do mês', 'Rascunho solto']);
    assert.equal(await page.locator('.is-picked').count(), 0);

    // Over a closed folder of the tree, waiting opens it, and what is inside takes the page.
    const tree = page.locator('.files-tree-pane');
    const row = (name) => tree.locator('.files-tree-row', { hasText: name });
    await line(page, 'App de treino').hover();
    await page.mouse.down();
    const to = async (target) => {
      const box = await target.boundingBox();
      await page.mouse.move(box.x + 60, box.y + box.height / 2, { steps: 4 });
      await page.mouse.move(box.x + 64, box.y + box.height / 2);
    };
    await to(row('Trabalho'));
    await row('Clientes').waitFor();
    await to(row('Clientes'));
    await page.mouse.up();
    await toast(page, '1 página movida para Clientes').waitFor();
    await savedAs(page, 'treino', { folderId: 'cl', categoryId: null });

    // A category takes pages only: a folder let go there stays where it was.
    await group(page, 'Casa').locator('.explorer-group-head').dragTo(group(page, 'Ideias').locator('.explorer-group-head'));
    await page.waitForTimeout(300);
    assert.ok(await group(page, 'Casa').isVisible());
    assert.equal(await page.locator('.is-drop-target').count(), 0);
    assert.deepEqual(page.errors, []);
    await page.context().close();
  });

  await t.test('keyboard: pick all, cut, paste, undo and walk as in any file explorer', async () => {
    const page = await start(browser, url, desktop);
    // The page that is open behind must not be the one that Ctrl+Z changes.
    await openFiles(page);
    const status = page.locator('.explorer-status');
    await group(page, 'Trabalho › Servidores').getByRole('button', { name: 'Servidores', exact: true }).click();
    assert.match(await page.locator('.files-breadcrumbs').innerText(), /Arquivos[\s\S]*Trabalho[\s\S]*Servidores/);
    await page.keyboard.press('Control+a');
    await status.getByText('2 selecionados').waitFor();
    await page.keyboard.press('Control+x');
    await status.getByText('2 recortados').waitFor();
    assert.equal(await page.locator('.explorer-row.is-cut').count(), 2);

    await page.locator('.files-tree-label', { hasText: 'Casa' }).click();
    await line(page, 'Manual da geladeira').waitFor();
    await page.keyboard.press('Control+v');
    await line(page, 'Migração do Proxmox').waitFor();
    await savedAs(page, 'virada', { folderId: 'ca', categoryId: null, parentId: 'proxmox' });

    await page.keyboard.press('Control+z');
    await line(page, 'Migração do Proxmox').waitFor({ state: 'detached' });
    await savedAs(page, 'proxmox', { folderId: 'tr', categoryId: 'ti' });
    await savedAs(page, 'plano', { folderId: 'tr', categoryId: null });

    // Back and forward go where the screen was, and Backspace goes up.
    await page.getByRole('button', { name: 'Voltar para a pasta anterior' }).click();
    await line(page, 'Migração do Proxmox').waitFor();
    await page.getByRole('button', { name: 'Avançar para a próxima pasta' }).click();
    await line(page, 'Manual da geladeira').waitFor();
    await page.getByRole('button', { name: 'Voltar para a pasta anterior' }).click();
    await line(page, 'Migração do Proxmox').waitFor();
    await page.keyboard.press('Backspace');
    await page.locator('.explorer-row--category', { hasText: 'Servidores' }).waitFor();
    await page.keyboard.press('Backspace');
    await page.locator('.explorer-group').first().waitFor();

    // A range with Shift, and Escape lets go of it.
    await line(page, 'Plano do mês').locator('.explorer-row-open').click({ modifiers: ['Control'] });
    await line(page, 'Padaria Aurora').locator('.explorer-row-open').click({ modifiers: ['Shift'] });
    await status.getByText('2 selecionados').waitFor();
    await page.keyboard.press('Escape');
    await status.getByText('2 selecionados').waitFor({ state: 'detached' });

    // In the search box the keys are for the text.
    await page.getByRole('searchbox').fill('ata');
    await page.keyboard.press('Control+a');
    await page.keyboard.press('Backspace');
    assert.equal(await page.getByRole('searchbox').inputValue(), '');
    assert.equal(await page.locator('.is-picked').count(), 0);

    // Opened from here, a page comes back to the same place.
    await group(page, 'Casa').getByRole('button', { name: 'Casa', exact: true }).click();
    await line(page, 'Manual da geladeira').locator('.explorer-row-open').click();
    await page.locator('.title-input:not(.stage-ghost *)').waitFor();
    await page.keyboard.press('Alt+ArrowLeft');
    await page.locator('.files-breadcrumbs', { hasText: 'Casa' }).waitFor();
    assert.deepEqual(page.errors, []);
    await page.context().close();
  });

  await t.test('undoing after the folder it came from was deleted does not lose the page', async () => {
    const page = await start(browser, url, desktop);
    await openFiles(page);
    await line(page, 'Manual da geladeira').dragTo(group(page, 'Ideias'));
    await savedAs(page, 'manual', { folderId: null, categoryId: 'id' });
    // Back to the top first: a menu closes when what is behind it scrolls.
    await page.locator('.explorer-scroll').evaluate((el) => new Promise((done) => {
      el.scrollTo(0, 0);
      requestAnimationFrame(() => requestAnimationFrame(done));
    }));
    await group(page, 'Casa').getByRole('button', { name: 'Opções de Casa' }).click();
    await page.getByRole('menuitem', { name: 'Excluir pasta' }).click();
    await group(page, 'Casa').waitFor({ state: 'detached' });
    await page.keyboard.press('Control+z');
    await group(page, 'Sem pasta').locator('.explorer-row--note', { hasText: 'Manual da geladeira' }).waitFor();
    await savedAs(page, 'manual', { folderId: null, categoryId: null });
    assert.deepEqual(page.errors, []);
    await page.context().close();
  });

  await t.test('a new category and a page in it', async () => {
    const page = await start(browser, url, desktop);
    await openFiles(page);
    const input = page.locator('.explorer-rename-input');
    await group(page, 'Casa').getByRole('button', { name: 'Casa', exact: true }).click();
    await page.getByRole('button', { name: 'Nova categoria', exact: true }).click();
    await input.fill('Reforma');
    await input.press('Enter');
    await page.locator('.explorer-row--category', { hasText: 'Reforma' }).locator('.explorer-row-open').click();
    await page.getByText('Categoria "Reforma" vazia').waitFor();
    await page.getByRole('button', { name: 'Nova nota', exact: true }).first().click();
    await input.fill('Orçamento do piso');
    await input.press('Enter');
    await line(page, 'Orçamento do piso').waitFor();
    await page.locator('.files-crumb', { hasText: 'Arquivos' }).click();
    assert.deepEqual((await pagesByGroup(page))['Casa › Reforma'], ['Orçamento do piso']);
    assert.deepEqual(page.errors, []);
    await page.context().close();
  });

  await t.test('on a phone, picking and the menu do it with the thumb', async () => {
    const page = await start(browser, url, { viewport: { width: 393, height: 851 }, hasTouch: true, isMobile: true });
    await page.reload();
    await page.locator('.mobile-bottom-nav').getByRole('button', { name: /Pesquisar/i }).click();
    await page.locator('.palette-dialog input').fill('abrir Arquivos');
    await page.locator('.palette-dialog').getByText('Arquivos').first().click();
    await page.locator('.explorer-group').first().waitFor();
    await line(page, 'Manual da geladeira').locator('.file-row-more').tap();
    const menu = page.locator('[role="menu"]:not([data-ghost]):not([data-ghost] *)');
    await menu.getByRole('menuitem', { name: 'Selecionar' }).tap();
    // From then on, a tap on a line picks it too.
    await line(page, 'Plano do mês').locator('.explorer-row-open').tap();
    const bar = page.locator('.explorer-status.is-busy');
    await bar.getByText('2 selecionados').waitFor();
    const { bottom, right } = await bar.evaluate((el) => el.getBoundingClientRect());
    const nav = await page.locator('.mobile-bottom-nav').evaluate((el) => el.getBoundingClientRect().top);
    assert.ok(bottom <= nav && right <= 393, 'what to do with them is at hand');
    const move = bar.getByRole('button', { name: 'Mover para…' });
    assert.ok(await move.locator('span').evaluate((el) => el.scrollWidth <= el.clientWidth), 'its name is whole');
    await move.tap();
    const textStart = (name) => menu.getByRole('menuitem', { name, exact: true }).evaluate((el) => {
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      const text = walker.nextNode();
      const range = document.createRange();
      range.setStart(text, text.data.length - text.data.trimStart().length);
      range.setEnd(text, text.data.length);
      return range.getBoundingClientRect().left;
    });
    assert.ok(await textStart('Servidores') > await textStart('Trabalho'), 'a category is further in than its folder');
    await menu.getByRole('menuitem', { name: 'Ideias' }).tap();
    await toast(page, '2 páginas movidas para Ideias').waitFor();
    // With the notice of the last move still there, the bar of the next one is above it.
    await line(page, 'Ata de segunda').locator('.file-row-more').tap();
    await menu.getByRole('menuitem', { name: 'Selecionar' }).tap();
    await bar.getByText('1 selecionado').waitFor();
    const notice = await page.locator('.toast').evaluate((el) => el.getBoundingClientRect().top);
    const over = await bar.evaluate((el) => el.getBoundingClientRect().bottom);
    assert.ok(over <= notice, `the bar ends at ${over}, and the notice starts at ${notice}`);
    assert.deepEqual((await pagesByGroup(page)).Ideias, ['App de treino', 'Manual da geladeira', 'Plano do mês']);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth));
    assert.deepEqual(page.errors, []);
    await page.context().close();
  });
});
