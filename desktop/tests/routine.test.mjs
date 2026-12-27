// E2E coverage for Treinos & Rotina (previously zero test coverage):
// create a habit, toggle completion, navigate the week strip, and verify reload persistence.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { guardPage, openApp, skip } from './app.mjs';

test('Treinos & Rotina creates habit, toggles completion, navigates weeks and persists', { skip, timeout: 120000 }, async (t) => {
  const { browser, url } = await openApp(t);
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const guard = guardPage(t, page);
  await page.goto(url, { waitUntil: 'networkidle' });

  const live = (selector, opts) => page.locator(`${selector}:not(.stage-ghost *)`, opts);

  // Create a Treinos & Rotina page
  const pagesBtn = page.locator('.app-rail [aria-label="Painel lateral"] button').first();
  const aria = (await pagesBtn.getAttribute('aria-label')) || '';
  if (!aria.includes('esconder painel')) {
    await pagesBtn.click();
  }
  const newPageBtn = page.locator('.sidebar .sidebar-section-add[aria-label="Nova página"]');
  await newPageBtn.waitFor({ state: 'visible' });
  await newPageBtn.click();
  const menuItem = page.locator('button[role="menuitem"]', { hasText: 'Treinos & Rotina' }).first();
  await menuItem.waitFor({ state: 'visible' });
  await menuItem.click();
  await live('.routine-container').waitFor({ state: 'visible' });

  // Open new habit form, enable all 7 weekdays (deterministic on weekends too), and submit
  await live('.routine-new-btn').click();
  await live('input[placeholder*="Nome da rotina"]').fill('Revisar inglês CI');
  const dayBtns = live('.routine-weekday-pills .routine-wday-btn');
  const dayCount = await dayBtns.count();
  for (let i = 0; i < dayCount; i += 1) {
    const cls = (await dayBtns.nth(i).getAttribute('class')) || '';
    if (!cls.includes('is-on')) await dayBtns.nth(i).click();
  }
  await live('.routine-save-btn').click();
  await live('.routine-rows').first().waitFor({ state: 'visible' });
  assert.match(await live('.routine-pillar-list').innerText(), /Revisar inglês CI/);

  // Toggle completion on the created habit row
  const checkBtn = live('.routine-row, .routine-item').filter({ hasText: 'Revisar inglês CI' }).locator('button[aria-pressed], input[type="checkbox"], button').first();
  await checkBtn.click();
  await page.waitForTimeout(200);

  // Navigate week strip backward and forward
  await live('button[aria-label="Semana anterior"]').click();
  await page.waitForTimeout(150);
  await live('button[aria-label="Próxima semana"]').click();
  await page.waitForTimeout(150);

  // Wait for IndexedDB persistence and reload
  await page.waitForTimeout(700);
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForTimeout(400);

  // Reopen the created routine page from sidebar if not already active
  if ((await live('.routine-container').count()) === 0) {
    await page.locator('.sidebar button', { hasText: 'Treinos & Rotina' }).first().click();
    await live('.routine-container').waitFor({ state: 'visible' });
  }
  assert.match(await live('.routine-pillar-list').innerText(), /Revisar inglês CI/);

  await guard.check();
});
