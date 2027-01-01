// Windows Explorer-style Files screen: folder/subfolder creation, tree expansion,
// breadcrumbs, inline note/file rename (preserving extensions), Move submenu,
// drag-and-drop organization, and mobile folder drawer with zero overflow.
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openApp, skip } from './app.mjs';
import { pdf } from './book.mjs';

const SHOTS = process.env.PORE_FILES_SHOTS || '';

async function maybeShot(page, name) {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: join(SHOTS, name), fullPage: false });
}

test('Windows Explorer-style Files tree', { skip, timeout: 120000 }, async (t) => {
  const { browser, url } = await openApp(t);

  await t.test('desktop: tree navigation, inline CRUD, rename preserving ext, menu move, and drag-and-drop', async () => {
    const context = await browser.newContext({ locale: 'pt-BR', viewport: { width: 1280, height: 860 } });
    t.after(() => context.close());
    const page = await context.newPage();
    page.setDefaultTimeout(10_000);
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));

    await page.goto(url, { waitUntil: 'load' });
    await page.locator('.app-rail [aria-label^="Arquivos"]').first().click();
    await page.locator('.files-explorer').waitFor();

    // 1. Create root folder "Projetos"
    await page.getByRole('button', { name: 'Nova pasta', exact: true }).click();
    const folderInput = page.locator('.explorer-rename-input');
    await folderInput.waitFor();
    await folderInput.fill('Projetos');
    await folderInput.press('Enter');
    await page.locator('.files-tree-label', { hasText: 'Projetos' }).waitFor();

    // 2. Navigate into "Projetos" and create subfolder "Contratos"
    await page.locator('.files-tree-label', { hasText: 'Projetos' }).click();
    await page.locator('.files-breadcrumbs').getByText('Projetos').waitFor();
    await page.getByRole('button', { name: 'Nova pasta', exact: true }).click();
    await folderInput.waitFor();
    await folderInput.fill('Contratos');
    await folderInput.press('Enter');
    await page.locator('.explorer-row--folder', { hasText: 'Contratos' }).waitFor();

    // 3. Enter "Contratos" and verify breadcrumb chain
    await page.locator('.explorer-row--folder .explorer-row-open', { hasText: 'Contratos' }).click();
    const crumbs = await page.locator('.files-breadcrumbs').innerText();
    assert.match(crumbs, /Arquivos[\s\S]*Projetos[\s\S]*Contratos/);

    // 4. Create note inside "Contratos" and rename inline
    await page.getByRole('button', { name: 'Nova nota', exact: true }).click();
    await folderInput.waitFor();
    await folderInput.fill('Escopo 2026');
    await folderInput.press('Enter');
    await page.locator('.explorer-row--note', { hasText: 'Escopo 2026' }).waitFor();

    // 5. Add a CSV file inside "Contratos"
    const chooser = page.waitForEvent('filechooser');
    await page.locator('.media-tools [aria-label="Adicionar arquivos"]').click();
    await (await chooser).setFiles([
      { name: 'proposta.csv', mimeType: 'text/csv', buffer: Buffer.from('item,valor\nFoto,5000') },
    ]);
    await page.locator('.file-row', { hasText: 'proposta.csv' }).waitFor();

    // 6. Rename file inline via Options menu, preserving .csv extension
    const liveMenu = page.locator('[role="menu"]:not([data-ghost]):not([data-ghost] *)');
    await page.locator('.file-row', { hasText: 'proposta.csv' }).getByRole('button', { name: 'Opções de proposta.csv' }).click();
    await liveMenu.getByRole('menuitem', { name: 'Renomear' }).click();
    await folderInput.waitFor();
    assert.equal(await folderInput.inputValue(), 'proposta');
    await folderInput.fill('contrato_final');
    await folderInput.press('Enter');
    await page.locator('.file-row', { hasText: 'contrato_final.csv' }).waitFor();

    // 7. Verify tree shows expanded hierarchy: Projetos > Contratos > Escopo 2026 + contrato_final.csv
    const tree = page.locator('.files-tree-pane');
    await tree.getByText('Escopo 2026').waitFor();
    await tree.getByText('contrato_final.csv').waitFor();
    await maybeShot(page, 'files-desktop-folder.png');

    // 8. Create second root folder "Pessoal" from tree '+'
    await page.getByRole('button', { name: 'Nova pasta na árvore' }).click();
    await folderInput.waitFor();
    await folderInput.fill('Pessoal');
    await folderInput.press('Enter');
    await tree.locator('.files-tree-label', { hasText: 'Pessoal' }).waitFor();

    // 9. Move note "Escopo 2026" to "Pessoal" via context menu submenu
    await page.locator('.explorer-row--note').getByRole('button', { name: 'Opções de Escopo 2026' }).click();
    await liveMenu.getByRole('menuitem', { name: /Mover para/ }).hover();
    await liveMenu.getByRole('menuitem', { name: 'Pessoal' }).click();
    await page.waitForFunction(
      () => !document.querySelector('.files-explorer-main .explorer-row--note')?.textContent?.includes('Escopo 2026'),
    );

    // 10. Move file "contrato_final.csv" to "Pessoal" via drag-and-drop
    await page.locator('.file-row', { hasText: 'contrato_final.csv' }).dragTo(
      tree.locator('.files-tree-row', { hasText: 'Pessoal' }),
    );
    await page.waitForFunction(
      () => !document.querySelector('.files-explorer-main .file-row')?.textContent?.includes('contrato_final.csv'),
    );

    // 11. Open "Pessoal" and confirm both note and file arrived
    await tree.locator('.files-tree-label', { hasText: 'Pessoal' }).click();
    await page.locator('.explorer-row--note', { hasText: 'Escopo 2026' }).waitFor();
    await page.locator('.file-row', { hasText: 'contrato_final.csv' }).waitFor();
    await maybeShot(page, 'files-desktop-list.png');

    // 12. Switch to Grid view and verify folder/note/file tiles
    await page.locator('.media-views').getByRole('button', { name: 'Grade', exact: true }).click();
    await page.locator('.explorer-tile--note', { hasText: 'Escopo 2026' }).waitFor();
    await page.locator('.file-tile', { hasText: 'contrato_final.csv' }).waitFor();
    await maybeShot(page, 'files-desktop-grid.png');

    // 13. "Tudo" has every folder with what is in it, and "Todos os arquivos" the files alone
    await tree.getByRole('button', { name: /^Tudo/ }).click();
    await page.getByRole('region', { name: 'Projetos', exact: true }).waitFor();
    const personal = page.getByRole('region', { name: 'Pessoal', exact: true });
    await personal.locator('.explorer-tile--note', { hasText: 'Escopo 2026' }).waitFor();
    await personal.locator('.file-tile', { hasText: 'contrato_final.csv' }).waitFor();
    await tree.getByRole('button', { name: /Todos os arquivos/ }).click();
    await page.locator('.file-tile', { hasText: 'contrato_final.csv' }).waitFor();
    assert.equal(await page.locator('.explorer-tile').count(), 0);
    await maybeShot(page, 'files-desktop-all.png');

    // 14. Collapse all folders button & desktop tree pane toggle
    const collapseBtn = page.getByRole('button', { name: 'Recolher todas as pastas' });
    await collapseBtn.waitFor();
    await collapseBtn.click();
    await page.waitForFunction(
      () => !document.querySelector('.files-tree-pane [aria-expanded="true"]'),
    );

    const hideTreeBtn = page.getByRole('button', { name: 'Ocultar painel de pastas' });
    await hideTreeBtn.click();
    await page.waitForFunction(
      () => document.querySelector('.files-explorer')?.classList.contains('is-tree-collapsed'),
    );
    const showTreeBtn = page.getByRole('button', { name: 'Mostrar painel de pastas' });
    await showTreeBtn.click();
    await page.waitForFunction(
      () => !document.querySelector('.files-explorer')?.classList.contains('is-tree-collapsed'),
    );

    assert.deepEqual(errors, []);
  });

  await t.test('desktop: arrows walk the tree, and every option of a menu does what it says', async () => {
    const context = await browser.newContext({ locale: 'pt-BR', viewport: { width: 1280, height: 860 } });
    t.after(() => context.close());
    const page = await context.newPage();
    page.setDefaultTimeout(8_000);
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    const note = (id, title, folderId) => ({
      id, title, folderId, pageType: 'note', content: 'texto', parentId: null, pinned: false, archived: false, createdAt: 1, updatedAt: 1,
    });
    const folder = (id, name, parentId = null) => ({ id, name, parentId, collapsed: false, createdAt: 1 });
    await page.goto(url, { waitUntil: 'load' });
    await page.locator('input[type="file"][accept^=".json,.zip,.pore"]').first().setInputFiles({
      name: 'copia.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify({
        version: 1,
        exportedAt: new Date().toISOString(),
        structure: { folders: [folder('a', 'Alfa'), folder('b', 'Beta', 'a'), folder('z', 'Zeta')], categories: [] },
        notes: [note('n1', 'Nota de Beta', 'b'), note('n2', 'Nota de Zeta', 'z')],
      })),
    });
    await page.locator('[role="dialog"] button', { hasText: /Restaurar|Importar/ }).last().click();
    await page.locator('.app-rail [aria-label^="Arquivos"]').first().click();

    const tree = page.locator('.files-tree-pane');
    const input = page.locator('.explorer-rename-input');
    const liveMenu = page.locator('[role="menu"]:not([data-ghost]):not([data-ghost] *)');
    const label = (name) => tree.locator('.files-tree-label', { hasText: name });
    const focused = () => page.evaluate(() => document.activeElement?.textContent);

    // Right opens a folder and goes in, down goes on from where the focus is, left closes that folder only.
    await label('Alfa').focus();
    const walk = [];
    for (const key of ['ArrowRight', 'ArrowDown', 'ArrowRight', 'ArrowDown', 'ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowLeft']) {
      await page.keyboard.press(key);
      await page.waitForTimeout(80);
      walk.push(await focused());
    }
    assert.deepEqual(walk, ['Alfa', 'Beta', 'Beta', 'Nota de Beta', 'Zeta', 'Nota de Beta', 'Beta', 'Beta']);
    assert.equal(await label('Alfa').isVisible() && await label('Beta').isVisible(), true, 'the folder around it stayed open');

    // A new subfolder from the menu of a folder in the list.
    await page.locator('.explorer-group').getByRole('button', { name: 'Opções de Zeta' }).click();
    await liveMenu.getByRole('menuitem', { name: 'Nova subpasta' }).click();
    await input.fill('Dentro de Zeta');
    await input.press('Enter');
    await page.locator('.explorer-row--folder', { hasText: 'Dentro de Zeta' }).waitFor();
    assert.match(await page.locator('.files-breadcrumbs').innerText(), /Zeta/);

    // A folder is not offered itself, what is inside it, or the place where it already is.
    await tree.getByRole('button', { name: /^Tudo/ }).click();
    await page.locator('.explorer-group').getByRole('button', { name: 'Opções de Alfa' }).click();
    await liveMenu.getByRole('menuitem', { name: /Mover para/ }).hover();
    await liveMenu.getByRole('menuitem', { name: 'Zeta', exact: true }).waitFor();
    const places = (await liveMenu.last().getByRole('menuitem').allInnerTexts()).map((text) => text.trim());
    assert.deepEqual(places, ['Zeta', 'Dentro de Zeta']);
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');

    // The panel has the same options as the list.
    const chooser = page.waitForEvent('filechooser');
    await page.locator('.media-tools [aria-label="Adicionar arquivos"]').click();
    await (await chooser).setFiles([{ name: 'dados.csv', mimeType: 'text/csv', buffer: Buffer.from('a,b\n1,2') }]);
    await page.locator('.file-row', { hasText: 'dados.csv' }).waitFor();
    await page.locator('.media-views').getByRole('button', { name: 'Painel', exact: true }).click();
    const option = page.locator('.files-panel-option', { hasText: 'dados.csv' });
    await option.click({ button: 'right' });
    await liveMenu.getByRole('menuitem', { name: 'Renomear' }).click();
    await input.fill('planilha');
    await input.press('Enter');
    await page.locator('.files-panel-option', { hasText: 'planilha.csv' }).waitFor();
    await page.locator('.files-explorer-actions').getByRole('button', { name: 'Nova pasta' }).click();
    await input.fill('Criada no painel');
    await input.press('Enter');
    await label('Criada no painel').waitFor();
    await page.locator('.files-explorer-actions').getByRole('button', { name: 'Nova nota' }).click();
    await page.locator('.title-input:not(.stage-ghost *)').waitFor();
    assert.deepEqual(errors, []);
  });

  await t.test('desktop: progressive batching and bounded panel height across view switches with 60+ files', async () => {
    const context = await browser.newContext({ locale: 'pt-BR', viewport: { width: 1280, height: 820 } });
    t.after(() => context.close());
    const page = await context.newPage();
    page.setDefaultTimeout(15_000);
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));

    await page.goto(url, { waitUntil: 'load' });
    await page.locator('.app-rail [aria-label^="Arquivos"]').first().click();
    await page.locator('.files-explorer').waitFor();

    const batch = [];
    for (let i = 1; i <= 56; i += 1) {
      batch.push({
        name: `doc-${String(i).padStart(2, '0')}.csv`,
        mimeType: 'text/csv',
        buffer: Buffer.from(`id,val\n${i},${i * 10}`),
      });
    }
    for (let i = 1; i <= 4; i += 1) {
      batch.push(pdf(`guia-${i}.pdf`, [`Capa ${i}`, `Pagina 2 de ${i}`, `Pagina 3 de ${i}`]));
    }

    const chooser = page.waitForEvent('filechooser');
    await page.locator('.media-tools [aria-label="Adicionar arquivos"]').click();
    await (await chooser).setFiles(batch);

    // Progressive batching renders first 48 items immediately (including any default root folder) and offers "Mostrar mais"
    await page.locator('.files-list > li').nth(47).waitFor();
    assert.equal(await page.locator('.files-list > li').count(), 48);
    const loadMoreBtn = page.locator('.files-load-more button');
    await loadMoreBtn.waitFor();
    await loadMoreBtn.click();
    await page.locator('.file-row').nth(59).waitFor();
    assert.equal(await page.locator('.file-row').count(), 60);

    const viewBtn = (label) => page.locator('.media-views').getByRole('button', { name: label, exact: true });

    // Rapid view cycling: Lista -> Grade -> Painel -> Lista
    await viewBtn('Grade').click();
    await page.locator('.files-grid > li').nth(47).waitFor();
    // It starts at the top, and not as far down as the list was, where it would load the rest at once.
    await page.waitForTimeout(400);
    assert.equal(await page.locator('.explorer-scroll').evaluate((el) => el.scrollTop), 0);
    assert.equal(await page.locator('.files-grid > li').count(), 48);

    await viewBtn('Painel').click();
    await page.locator('.files-panel').waitFor();
    const panelHeight = await page.locator('.files-panel').evaluate((el) => el.getBoundingClientRect().height);
    assert.ok(panelHeight > 100 && panelHeight <= 820, `expected bounded panel height <= 820, got ${panelHeight}`);

    await viewBtn('Lista').click();
    await page.locator('.files-list > li').nth(47).waitFor();

    assert.deepEqual(errors, []);
  });

  await t.test('mobile: folders drawer toggles cleanly with zero horizontal overflow', async () => {
    const context = await browser.newContext({ locale: 'pt-BR', viewport: { width: 390, height: 844 } });
    t.after(() => context.close());
    const page = await context.newPage();
    page.setDefaultTimeout(10_000);
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));

    await page.goto(url, { waitUntil: 'load' });
    await page.locator('.mobile-bottom-nav').waitFor({ state: 'visible', timeout: 30_000 });
    await page.locator('.mobile-bottom-nav').getByRole('button', { name: /Pesquisar/i }).click();
    await page.locator('.palette-dialog input').fill('abrir Arquivos');
    await page.locator('.palette-dialog').getByText('Arquivos').first().click();
    await page.locator('.files-explorer').waitFor();

    const overflowClosed = await page.evaluate(
      () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
    );
    assert.ok(overflowClosed, 'mobile Files screen must not overflow horizontally');

    await page.locator('.files-tree-toggle').click();
    await page.locator('.files-tree-pane').waitFor({ state: 'visible' });
    await page.locator('.files-tree-pane').getByText('Todos os arquivos').waitFor();
    await page.locator('.files-tree-pane').getByText('Todas as páginas').waitFor();
    await page.locator('.files-tree-pane').getByText('Sem pasta').waitFor();

    const overflowOpen = await page.evaluate(
      () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
    );
    assert.ok(overflowOpen, 'mobile Files tree drawer must not overflow horizontally');
    await maybeShot(page, 'files-mobile-tree.png');

    assert.deepEqual(errors, []);
  });
});
