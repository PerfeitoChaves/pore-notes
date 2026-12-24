// Importing a Pore project adds its folders, categories, pages, subpages, and structured views
// without overwriting existing workspace notes, persists across reloads, and round-trips through
// FolderOverview's "Exportar projeto" action.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { openApp, skip } from './app.mjs';

const CYBER_PROJECT = fileURLToPath(
  new URL('../../projects/ciberseguranca-do-zero.pore-project.json', import.meta.url),
);

test('Project import and export work end-to-end without overwriting workspace notes', { skip, timeout: 180000 }, async (t) => {
  const { browser, url } = await openApp(t);
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
  t.after(() => context.close());
  const page = await context.newPage();

  const errors = [];
  page.on('pageerror', (err) => errors.push(err.message));

  await page.goto(url, { waitUntil: 'networkidle' });
  const live = (selector) => page.locator(`${selector}:not(.stage-ghost *)`);
  const titleInput = live('.title-input');

  // Capture an existing seed note title before importing.
  const initialTitle = await titleInput.inputValue();
  assert.ok(initialTitle.length > 0, 'seed workspace opened with a note');

  // Import Cibersegurança do Zero via Command Palette (Ctrl+K).
  await page.keyboard.press('Control+k');
  const paletteInput = page.locator('.palette-input');
  await paletteInput.waitFor();
  await paletteInput.fill('Importar projeto');
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.locator('.palette-item', { hasText: 'Importar projeto' }).first().click(),
  ]);
  await chooser.setFiles(CYBER_PROJECT);

  // Confirm inside the new Import Preview modal.
  const importDialog = page.getByRole('dialog', { name: 'Importar projeto' });
  await importDialog.waitFor();
  await importDialog.getByText('Cibersegurança do Zero').waitFor();
  await importDialog.getByText('19 páginas').waitFor();
  await importDialog.getByRole('button', { name: 'Importar projeto' }).click();

  // Opens firstNoteId ("Comece aqui") and shows the imported area/project in the sidebar.
  await page.waitForFunction(() => {
    const el = document.querySelector('.title-input:not(.stage-ghost *)');
    return el && el.value === 'Comece aqui';
  }, { timeout: 15000 });

  await page.locator('.sidebar-list').getByText('Estudos', { exact: true }).first().waitFor();
  await page.locator('.sidebar-list').getByText('Cibersegurança do Zero', { exact: true }).first().waitFor();
  // Seed note still exists in the sidebar.
  await page.locator('.sidebar-list').getByText(initialTitle, { exact: false }).first().waitFor();

  // Clicking the remapped [[subpage:...]] embed opens the child page.
  await live('.block-subpage-card, .subpage-card, [data-subpage-id]').first().click();
  await page.waitForFunction(() => {
    const el = document.querySelector('.title-input:not(.stage-ghost *)');
    return el && el.value === 'Ética, leis e prática segura';
  }, { timeout: 10000 });

  // Reload and verify persistence.
  await page.reload({ waitUntil: 'networkidle' });
  await page.locator('.sidebar-list').getByText('Cibersegurança do Zero', { exact: true }).first().waitFor();

  // Open FolderOverview for Cibersegurança do Zero and verify live project progress bar.
  await page.locator('.sidebar-list').getByText('Cibersegurança do Zero', { exact: true }).first().click();
  const progressBar = live('.folder-progress-bar');
  await progressBar.waitFor();
  await progressBar.getByText(/Checklists:/).waitFor();
  await progressBar.getByText(/Kanban:/).waitFor();
  await progressBar.getByRole('button', { name: 'Revisar flashcards deste projeto' }).waitFor();

  // Export via the new Export Options modal.
  await page.locator('button[aria-label="Opções do projeto"]').waitFor();
  await page.locator('button[aria-label="Opções do projeto"]').click();
  await page.getByRole('menuitem', { name: 'Exportar projeto' }).click();

  const exportDialog = page.getByRole('dialog', { name: 'Exportar projeto' });
  await exportDialog.waitFor();
  await exportDialog.getByText('19 páginas').waitFor();

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    exportDialog.getByRole('button', { name: 'Exportar projeto' }).click(),
  ]);
  assert.match(download.suggestedFilename(), /^ciberseguranca-do-zero\.pore-project\.json$/);
  const downloadedPath = await download.path();
  assert.ok(downloadedPath, 'downloaded project file has a path');
  const exportedJson = JSON.parse(readFileSync(downloadedPath, 'utf-8'));
  assert.equal(exportedJson.app, 'pore.');
  assert.equal(exportedJson.kind, 'project');
  assert.equal(exportedJson.version, 1);
  assert.equal(exportedJson.notes.length, 19);
  assert.equal(exportedJson.categories.length, 4);

  // One-click study shortcut opens the project's Flashcards deck directly.
  await progressBar.getByRole('button', { name: 'Revisar flashcards deste projeto' }).click();
  await live('.fc-page .spec-title-input').waitFor();
  const deckTitle = await live('.fc-page .spec-title-input').inputValue();
  assert.match(deckTitle, /Flashcards/i);
  await live('.fc-page').getByRole('tab', { name: 'Anki / Lote' }).click().catch(async () => {
    await live('.fc-page').getByText('Anki / Lote', { exact: true }).click();
  });
  await live('.fc-anki-grid').waitFor();

  // Re-import the exported project via the Sidebar Pastas "+" menu and verify it lands cleanly.
  await page.locator('button[aria-label="Nova pasta ou categoria"]').click();
  const [reimportChooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.getByRole('menuitem', { name: 'Importar projeto…' }).click(),
  ]);
  await reimportChooser.setFiles(downloadedPath);

  const reimportDialog = page.getByRole('dialog', { name: 'Importar projeto' });
  await reimportDialog.waitFor();
  await reimportDialog.getByRole('button', { name: 'Importar projeto' }).click();

  await page.waitForFunction(() => {
    const el = document.querySelector('.title-input:not(.stage-ghost *)');
    return el && el.value === 'Comece aqui';
  }, { timeout: 15000 });

  assert.deepEqual(errors, [], `unexpected page errors: ${errors.join('; ')}`);
});
