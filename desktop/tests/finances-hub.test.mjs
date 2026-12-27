// The Finanças icon on the left rail opens the Financial Control Center,
// where subscriptions, income/cash-flow, accounts, goals, category budgets,
// and the Alt+F shortcut all work end to end.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openApp, skip } from './app.mjs';

test('Finanças rail icon opens the financial control center with income, accounts, and goals', { skip, timeout: 180000 }, async (t) => {
  const { browser, url } = await openApp(t);
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  await page.goto(url, { waitUntil: 'networkidle' });

  const live = (selector, opts) => page.locator(`${selector}:not(.stage-ghost *)`, opts);

  // 1. Click the dedicated Finanças icon on the desktop left rail
  const finRailBtn = page.locator('.app-rail .app-rail-btn[data-opens="*finances"]');
  await finRailBtn.waitFor({ state: 'visible' });
  await finRailBtn.click();

  await live('.fin-page').waitFor({ state: 'visible' });
  await live('.fin-cal-sheet').waitFor({ state: 'visible' });
  assert.ok(
    await finRailBtn.evaluate((el) => el.classList.contains('is-active')),
    'Finanças rail button becomes active',
  );

  // 2. Add a monthly salary via the quick "+ Receita" button
  await live('.fin-income-quick-btn').click();
  await page.locator('#fin-name-input').fill('Salário');
  await page.locator('#fin-amount-input').fill('8000,00');
  await page.locator('.fin-modal button[type="submit"]').click();
  await page.locator('.fin-modal').waitFor({ state: 'detached' });

  // Cash-flow strip surfaces Entradas / Saídas / Saldo
  const cashflowText = await live('.fin-cashflow-strip').innerText();
  assert.match(cashflowText, /Entradas \+R\$ 8\.000,00/);

  // 3. Add a subscription via "Novo"
  await live('.fin-header .spec-primary-btn').click();
  await page.locator('#fin-name-input').fill('Netflix');
  await page.locator('#fin-amount-input').fill('55,90');
  await page.locator('.fin-modal button[type="submit"]').click();
  await page.locator('.fin-modal').waitFor({ state: 'detached' });

  // 4. Open "Contas & Metas" tab and create a bank account + savings goal
  await live('[role="tablist"][aria-label="Visualização de Finanças"] button', { hasText: 'Contas & Metas' }).click();
  await live('.fin-hub-stack').waitFor({ state: 'visible' });

  await live('.fin-quick-preset-btn', { hasText: 'Conta Principal' }).click();
  await page.locator('#fin-acc-bal').fill('5000,00');
  await page.locator('.fin-modal button[type="submit"]').click();
  await page.locator('.fin-modal').waitFor({ state: 'detached' });
  await live('.fin-account-card').waitFor({ state: 'visible' });
  assert.match(await live('.fin-account-card').innerText(), /Conta Principal/);

  await live('.fin-quick-preset-btn', { hasText: 'Reserva de emergência' }).click();
  await page.locator('.fin-modal button[type="submit"]').click();
  await page.locator('.fin-modal').waitFor({ state: 'detached' });
  await live('.fin-goal-card').waitFor({ state: 'visible' });

  // Quick deposit +100
  await live('.fin-goal-chip', { hasText: '+100' }).click();
  assert.match(await live('.fin-goal-progress-head').innerText(), /R\$ 100,00/);

  // 5. Open "Resumo" tab and confirm cash-flow KPIs + category budgets card render
  await live('[role="tablist"][aria-label="Visualização de Finanças"] button', { hasText: 'Resumo' }).click();
  const kpisText = await live('.fin-summary-kpis').innerText();
  assert.match(kpisText, /Receitas em/);
  assert.match(kpisText, /Saldo previsto/);
  assert.match(kpisText, /Taxa de economia:/);
  await live('section[aria-label="Orçamento por categoria"]').waitFor({ state: 'visible' });

  // 6. Open "Lançamentos" tab and filter by Receitas
  await live('[role="tablist"][aria-label="Visualização de Finanças"] button', { hasText: 'Lançamentos' }).click();
  await live('select[aria-label="Filtrar por tipo"]').selectOption('income');
  const catalogText = await live('.fin-list').innerText();
  assert.match(catalogText, /Salário/);
  assert.doesNotMatch(catalogText, /Netflix/);

  // 7. Navigate away with Alt+H, then return directly to Finanças with Alt+F
  await page.keyboard.press('Alt+h');
  await live('.myday-view').waitFor({ state: 'visible' });
  await page.keyboard.press('Alt+f');
  await live('.fin-page').waitFor({ state: 'visible' });

  // 8. Verify mobile viewport has zero horizontal overflow across tabs
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(200);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  assert.ok(overflow <= 2, `mobile Finanças should not overflow horizontally (got ${overflow}px)`);
});
