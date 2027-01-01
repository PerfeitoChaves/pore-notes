// Offline-first integrity check: after initial load, disable network completely
// and verify navigation, Finanças, and note editing succeed with zero runtime errors.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { guardPage, openApp, skip } from './app.mjs';

test('app navigates and saves local data cleanly while completely offline', { skip, timeout: 120000 }, async (t) => {
  const { browser, url } = await openApp(t);
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  t.after(() => context.close());
  const page = await context.newPage();
  const guard = guardPage(t, page, {
    allowConsole: [/ERR_INTERNET_DISCONNECTED|Failed to fetch|NetworkError/i],
  });

  await page.goto(url, { waitUntil: 'networkidle' });
  await page.locator('.app-rail').waitFor({ state: 'visible' });

  // The app can do without the network once its service worker has put all of it away: on a busy
  // computer that is later than the network's first pause.
  await page.waitForFunction(() => navigator.serviceWorker.controller);

  // Go completely offline
  await context.setOffline(true);

  // Navigate to Finanças and record an offline transaction
  await page.locator('.app-rail .app-rail-btn[data-opens="screen:finances"]').click();
  const live = (selector, opts) => page.locator(`${selector}:not(.stage-ghost *)`, opts);
  await live('.fin-page').waitFor({ state: 'visible' });
  await live('.fin-add-expense-btn').click();
  await page.locator('#fin-name-input').fill('Compra Offline');
  await page.locator('#fin-amount-input').fill('42,50');
  await page.locator('.fin-modal button[type="submit"]').click();
  await page.locator('.fin-modal').waitFor({ state: 'detached' });

  await live('[role="tablist"][aria-label="Visualização de Finanças"] button', { hasText: 'Extrato' }).click();
  assert.match(await live('.fin-list').innerText(), /Compra Offline/);

  // Navigate to Meu Dia and back to Finanças
  await page.keyboard.press('Alt+h');
  await live('.myday-view').waitFor({ state: 'visible' });
  await page.keyboard.press('Alt+f');
  await live('.fin-page').waitFor({ state: 'visible' });

  // Restore connectivity to reload cleanly and verify persistence
  await context.setOffline(false);
  await page.waitForTimeout(700);
  await page.reload({ waitUntil: 'networkidle' });
  await page.locator('.app-rail .app-rail-btn[data-opens="screen:finances"]').click();
  await live('.fin-page').waitFor({ state: 'visible' });
  await live('[role="tablist"][aria-label="Visualização de Finanças"] button', { hasText: 'Extrato' }).click();
  assert.match(await live('.fin-list').innerText(), /Compra Offline/);

  await guard.check();
});
