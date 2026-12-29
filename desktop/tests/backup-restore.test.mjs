// Full backup/restore E2E test: create data, export backup archive from Settings,
// wipe IndexedDB + localStorage completely, reload, restore backup, verify data returns.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { guardPage, openApp, skip } from './app.mjs';

test('export backup -> wipe local storage & IndexedDB -> restore recovers data', { skip, timeout: 150000 }, async (t) => {
  const { browser, url } = await openApp(t);
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
  t.after(() => context.close());
  const page = await context.newPage();
  const guard = guardPage(t, page);
  const dlDir = mkdtempSync(join(tmpdir(), 'pore-backup-'));
  t.after(() => rmSync(dlDir, { recursive: true, force: true }));

  await page.goto(url, { waitUntil: 'networkidle' });
  const live = (selector, opts) => page.locator(`${selector}:not(.stage-ghost *)`, opts);

  // Create recognizable finance data
  await page.locator('.app-rail .app-rail-btn[data-opens="screen:finances"]').click();
  await live('.fin-page').waitFor({ state: 'visible' });
  await live('.fin-add-expense-btn').click();
  await page.locator('#fin-name-input').fill('Sentinela Backup 991');
  await page.locator('#fin-amount-input').fill('777,77');
  await page.locator('.fin-modal button[type="submit"]').click();
  await page.locator('.fin-modal').waitFor({ state: 'detached' });
  await page.waitForTimeout(700);

  // Open Settings -> Dados & nuvem -> Exportar backup completo
  await page.locator('.app-rail button[aria-label^="Configurações"]').click();
  await page.locator('[aria-label="Configurações do aplicativo pore."]').waitFor({ state: 'visible' });
  await page.locator('[aria-label="Configurações do aplicativo pore."] button', { hasText: 'Dados & nuvem' }).click();

  await page.locator('button', { hasText: 'Exportar backup completo' }).click();
  const exportDialog = page.locator('[role="dialog"]').filter({ hasText: 'Exportar backup do espaço' });
  await exportDialog.waitFor({ state: 'visible' });
  const downloadPromise = page.waitForEvent('download', { timeout: 30000 });
  await exportDialog.locator('button[type="submit"]').click();
  const download = await downloadPromise;
  const backupPath = join(dlDir, download.suggestedFilename() || 'pore-backup.zip');
  await download.saveAs(backupPath);

  // Wipe IndexedDB + localStorage completely to simulate fresh device
  await page.evaluate(async () => {
    localStorage.clear();
    sessionStorage.clear();
    if (indexedDB.databases) {
      const dbs = await indexedDB.databases();
      await Promise.all(
        dbs.map(
          (info) =>
            new Promise((resolve) => {
              if (!info.name) return resolve();
              const req = indexedDB.deleteDatabase(info.name);
              req.onsuccess = () => resolve();
              req.onerror = () => resolve();
              req.onblocked = () => resolve();
            }),
        ),
      );
    }
  });
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForTimeout(500);

  // Auto-accept confirmation dialog if import asks to replace/confirm
  page.on('dialog', (dialog) => dialog.accept());

  // Upload exported backup into the hidden backup file input
  const backupInput = page.locator('input[type="file"][accept=".json,.zip,.pore,application/json,application/zip,application/octet-stream"]');
  await backupInput.setInputFiles(backupPath);
  await page.waitForTimeout(1500);

  // Handle in-app confirmation modal if shown instead of native dialog
  const confirmBtn = page.locator('[role="dialog"] button', { hasText: /Restaurar|Substituir|Confirmar|Importar/i }).last();
  if (await confirmBtn.isVisible().catch(() => false)) {
    await confirmBtn.click();
    await page.waitForTimeout(1200);
  }

  // Verify sentinel finance item returned
  await page.locator('.app-rail .app-rail-btn[data-opens="screen:finances"]').click();
  await live('.fin-page').waitFor({ state: 'visible' });
  await live('[role="tablist"][aria-label="Visualização de Finanças"] button', { hasText: 'Extrato' }).click();
  assert.match(await live('.fin-list').innerText(), /Sentinela Backup 991/);

  await guard.check();
});
