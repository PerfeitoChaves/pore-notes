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

  // Open FolderOverview for Cibersegurança do Zero and export it as a portable project file.
  await page.locator('.sidebar-list').getByText('Cibersegurança do Zero', { exact: true }).first().click();
  await page.locator('button[aria-label="Opções do projeto"]').waitFor();
  await page.locator('button[aria-label="Opções do projeto"]').click();

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('menuitem', { name: 'Exportar projeto' }).click(),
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

  // Re-import the exported project via the Sidebar Pastas "+" menu and verify it lands cleanly.
  await page.locator('button[aria-label="Nova pasta ou categoria"]').click();
  const [reimportChooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.getByRole('menuitem', { name: 'Importar projeto…' }).click(),
  ]);
  await reimportChooser.setFiles(downloadedPath);

  await page.waitForFunction(() => {
    const el = document.querySelector('.title-input:not(.stage-ghost *)');
    return el && el.value === 'Comece aqui';
  }, { timeout: 15000 });

  assert.deepEqual(errors, [], `unexpected page errors: ${errors.join('; ')}`);
});
