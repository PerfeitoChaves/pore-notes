// Verifies real persistence across full page reloads via IndexedDB:
// note, checklist, kanban, agenda, and Finanças (account + item + goal).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { guardPage, openApp, skip } from './app.mjs';

test('created note, checklist, kanban, agenda and Finanças persist across reload', { skip, timeout: 180000 }, async (t) => {
  const { browser, url } = await openApp(t);
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const guard = guardPage(t, page);
  await page.goto(url, { waitUntil: 'networkidle' });

  const live = (selector, opts) => page.locator(`${selector}:not(.stage-ghost *)`, opts);
  const ensureSidebar = async () => {
    const pagesBtn = page.locator('.app-rail [aria-label="Painel lateral"] button').first();
    const aria = (await pagesBtn.getAttribute('aria-label')) || '';
    if (!aria.includes('esconder painel')) {
      await pagesBtn.click();
    }
    const newPageBtn = page.locator('.sidebar .sidebar-section-add[aria-label="Nova página"]');
    await newPageBtn.waitFor({ state: 'visible' });
    return newPageBtn;
  };

  const createPageType = async (label, title) => {
    const newPageBtn = await ensureSidebar();
    await newPageBtn.click();
    const menuItem = page.locator('button[role="menuitem"]', { hasText: label }).first();
    await menuItem.waitFor({ state: 'visible' });
    await menuItem.click();
    await page.waitForTimeout(250);
    const titleInput = live('input.editor-title-input, textarea.editor-title-input, .spec-title-input, input[placeholder*="título" i]').first();
    if (await titleInput.count()) {
      await titleInput.fill(title);
      await titleInput.blur();
    }
    await page.waitForTimeout(200);
  };

  // 1. Standard note
  await createPageType('Nota', 'Nota Persistência CI');
  const body = live('.block-editor [contenteditable="true"], textarea.block-input').first();
  if (await body.count()) {
    await body.click();
    await page.keyboard.type('Conteúdo gravado antes do reload.');
  }

  // 2. Checklist
  await createPageType('Checklist', 'Checklist CI');

  // 3. Kanban
  await createPageType('Quadro Kanban', 'Kanban CI');

  // 4. Agenda
  await createPageType('Agenda', 'Agenda CI');

  const openFinTab = async (mainLabel, subAria, subLabel) => {
    await live('[role="tablist"][aria-label="Visualização de Finanças"] button', { hasText: mainLabel }).click();
    if (subAria && subLabel) {
      await live(`[role="tablist"][aria-label="${subAria}"] button`, { hasText: subLabel }).click();
    }
  };

  // 5. Finanças (via rail button)
  await page.locator('.app-rail .app-rail-btn[data-opens="screen:finances"]').click();
  await live('.fin-page').waitFor({ state: 'visible' });
  await openFinTab('Carteira & Assinaturas', 'Visões de carteira e assinaturas', 'Contas & Cartões');
  await live('.fin-quick-preset-btn', { hasText: 'Conta Principal' }).click();
  await page.locator('#fin-acc-bal').fill('1234,56');
  await page.locator('.fin-modal button[type="submit"]').click();
  await page.locator('.fin-modal').waitFor({ state: 'detached' });

  await live('.fin-add-expense-btn').click();
  await page.locator('#fin-name-input').fill('Internet CI');
  await page.locator('#fin-amount-input').fill('119,90');
  await page.locator('.fin-modal button[type="submit"]').click();
  await page.locator('.fin-modal').waitFor({ state: 'detached' });

  await openFinTab('Plano & Metas', 'Visões de planejamento e metas', 'Metas');
  await live('.fin-quick-preset-btn', { hasText: 'Reserva de emergência' }).click();
  await page.locator('.fin-modal button[type="submit"]').click();
  await page.locator('.fin-modal').waitFor({ state: 'detached' });

  // Give IndexedDB debounce flush time before reload
  await page.waitForTimeout(800);

  // Full browser reload
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForTimeout(500);

  // Verify sidebar retains all created pages
  const sidebarText = await page.locator('.sidebar').innerText();
  assert.match(sidebarText, /Nota Persistência CI/);
  assert.match(sidebarText, /Checklist CI/);
  assert.match(sidebarText, /Kanban CI/);
  assert.match(sidebarText, /Agenda CI/);

  // Reopen Finanças and verify account, expense, and goal persisted
  await page.locator('.app-rail .app-rail-btn[data-opens="screen:finances"]').click();
  await live('.fin-page').waitFor({ state: 'visible' });
  await openFinTab('Extrato');
  assert.match(await live('.fin-list').innerText(), /Internet CI/);
  await openFinTab('Carteira & Assinaturas', 'Visões de carteira e assinaturas', 'Contas & Cartões');
  assert.match(await live('.fin-page').innerText(), /Conta Principal/);
  await openFinTab('Plano & Metas', 'Visões de planejamento e metas', 'Metas');
  assert.match(await live('.fin-page').innerText(), /Reserva de emergência/);

  await guard.check();
});
