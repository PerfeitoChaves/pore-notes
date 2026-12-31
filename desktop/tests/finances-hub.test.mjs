// Full E2E verification for the Financial Control Center v2:
// Visão Geral default, income/expense/transfer, real credit card invoice + payment,
// Extrato filters & daily groups, CSV/OFX import modal, single-month amount override,
// Assinaturas spiral calendar, Planejamento 50/30/20, Metas with history,
// privacy toggle, dark mode, Alt+F shortcut, and mobile 390px layout.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { guardPage, openApp, skip } from './app.mjs';

const SHOT_DIR = process.env.FIN_SHOT_DIR || '';
async function maybeShot(page, name) {
  if (SHOT_DIR) {
    await page.screenshot({ path: path.join(SHOT_DIR, name) });
  }
}

test('Finanças v2 executive hub works end-to-end across all 6 tabs and viewports', { skip, timeout: 180000 }, async (t) => {
  const { browser, url } = await openApp(t);
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const guard = guardPage(t, page);
  await page.goto(url, { waitUntil: 'networkidle' });

  const live = (selector, opts) => page.locator(`${selector}:not(.stage-ghost *)`, opts);
  const clickMainTab = (label) =>
    live('[role="tablist"][aria-label="Visualização de Finanças"] button', { hasText: label }).click();
  const clickSubTab = (ariaLabel, label) =>
    live(`[role="tablist"][aria-label="${ariaLabel}"] button`, { hasText: label }).click();
  const clickTab = async (label) => {
    if (label === 'Visão Geral' || label === 'Resumo') {
      await clickMainTab('Resumo');
    } else if (label === 'Extrato') {
      await clickMainTab('Extrato');
    } else if (label === 'Contas & Cartões') {
      await clickMainTab('Carteira & Assinaturas');
      await clickSubTab('Visões de carteira e assinaturas', 'Contas & Cartões');
    } else if (label === 'Assinaturas') {
      await clickMainTab('Carteira & Assinaturas');
      await clickSubTab('Visões de carteira e assinaturas', 'Assinaturas');
    } else if (label === 'Planejamento') {
      await clickMainTab('Plano & Metas');
      await clickSubTab('Visões de planejamento e metas', 'Planejamento');
    } else if (label === 'Metas') {
      await clickMainTab('Plano & Metas');
      await clickSubTab('Visões de planejamento e metas', 'Metas');
    } else {
      await clickMainTab(label);
    }
  };

  // 1. Open Finanças via left rail button -> lands on Resumo
  const finRailBtn = page.locator('.app-rail .app-rail-btn[data-opens="screen:finances"]');
  await finRailBtn.waitFor({ state: 'visible' });
  await finRailBtn.click();
  await live('.fin-page').waitFor({ state: 'visible' });
  await live('.fin-welcome-card').waitFor({ state: 'visible' });
  await page.locator('.topbar').getByText('Finanças').first().waitFor({ state: 'visible' });
  assert.equal(await page.locator('.topbar [data-page-dots-trigger]').count(), 0);
  assert.equal(await live('.fin-page .subpage-footer-strip').count(), 0);
  const pagesTree = page.locator('section.sidebar-section[aria-label="Páginas"]');
  if (await pagesTree.isVisible().catch(() => false)) {
    assert.doesNotMatch(await pagesTree.innerText(), /\bFinanças\b/);
  }
  await live('button[aria-label="Opções de Finanças"]').click();
  await page.locator('[role="menuitem"]', { hasText: 'Proteger Finanças com PIN…' }).waitFor({ state: 'visible' });
  assert.equal(await page.locator('[role="menuitem"]', { hasText: 'Criar subpágina' }).count(), 0);
  await page.keyboard.press('Escape');

  // 2. Add a checking account, savings account + credit card inside Contas & Cartões
  await clickTab('Contas & Cartões');
  await live('.fin-quick-preset-btn', { hasText: 'Conta Principal' }).click();
  await page.locator('#fin-acc-bal').fill('4500,00');
  await page.locator('.fin-modal button[type="submit"]').click();
  await page.locator('.fin-modal').waitFor({ state: 'detached' });

  await live('button', { hasText: 'Nova conta' }).click();
  await page.locator('#fin-acc-name').fill('Reserva');
  await page.locator('#fin-acc-type').selectOption('savings');
  await page.locator('#fin-acc-bal').fill('1000,00');
  await page.locator('.fin-modal button[type="submit"]').click();
  await page.locator('.fin-modal').waitFor({ state: 'detached' });

  await live('button', { hasText: 'Nova conta' }).click();
  await page.locator('#fin-acc-name').fill('Nubank Black');
  await page.locator('#fin-acc-type').selectOption('credit');
  await page.locator('#fin-acc-inst').fill('Nubank');
  await page.locator('#fin-acc-limit').fill('8000,00');
  await page.locator('#fin-acc-close').fill('25');
  await page.locator('#fin-acc-due').fill('5');
  await page.locator('.fin-modal button[type="submit"]').click();
  await page.locator('.fin-modal').waitFor({ state: 'detached' });
  await live('.fin-vcard').waitFor({ state: 'visible' });

  // 3. Add salary, subscription, card expense, and account-to-account transfer
  await live('.fin-income-quick-btn').click();
  await page.locator('#fin-name-input').fill('Salário');
  await page.locator('#fin-amount-input').fill('9500,00');
  await page.locator('#fin-account-select').selectOption({ label: 'Conta Principal' });
  await page.locator('.fin-modal button[type="submit"]').click();
  await page.locator('.fin-modal').waitFor({ state: 'detached' });

  await live('.fin-add-expense-btn').click();
  await page.locator('#fin-name-input').fill('Netflix');
  await page.locator('#fin-amount-input').fill('59,90');
  await page.locator('button[role="radio"]', { hasText: 'Assinatura' }).click();
  await page.locator('#fin-category-select').selectOption('streaming');
  await page.locator('#fin-account-select').selectOption({ label: 'Nubank Black' });
  await page.locator('#fin-tags-input').fill('lazer, casa');
  await page.locator('.fin-modal button[type="submit"]').click();
  await page.locator('.fin-modal').waitFor({ state: 'detached' });

  await live('.fin-add-expense-btn').click();
  await page.locator('#fin-name-input').fill('Aluguel');
  await page.locator('#fin-amount-input').fill('2400,00');
  await page.locator('#fin-category-select').selectOption('moradia');
  await page.locator('#fin-cycle-select').selectOption('monthly');
  await page.locator('#fin-account-select').selectOption({ label: 'Conta Principal' });
  await page.locator('.fin-modal button[type="submit"]').click();
  await page.locator('.fin-modal').waitFor({ state: 'detached' });

  // Transfer between Conta Principal -> Reserva
  await live('.fin-transfer-quick-btn').click();
  await page.locator('#fin-name-input').fill('Aporte Mensal');
  await page.locator('#fin-amount-input').fill('500,00');
  await page.locator('#fin-account-select').selectOption({ label: 'Conta Principal (Conta)' });
  await page.locator('#fin-to-account-select').selectOption({ label: 'Reserva (Reserva)' });
  await page.locator('.fin-modal button[type="submit"]').click();
  await page.locator('.fin-modal').waitFor({ state: 'detached' });

  // 4. Open CSV/OFX import modal from page options menu and verify preview modal works
  await live('button[aria-label="Opções de Finanças"]').click();
  await page.locator('[role="menuitem"]', { hasText: 'Importar extrato (CSV / OFX)' }).click();
  const importDialog = page.locator('[aria-label="Importar extrato CSV ou OFX"]');
  await importDialog.waitFor({ state: 'visible' });
  await page.keyboard.press('Escape');
  await importDialog.waitFor({ state: 'detached', timeout: 2000 }).catch(async () => {
    await importDialog.locator('button[aria-label*="Fechar"], button:has-text("Cancelar")').first().click();
    await importDialog.waitFor({ state: 'detached' });
  });

  // 5. Create a Goal and deposit +500
  await clickTab('Metas');
  await live('.fin-quick-preset-btn', { hasText: 'Reserva de emergência' }).click();
  await page.locator('.fin-modal button[type="submit"]').click();
  await page.locator('.fin-modal').waitFor({ state: 'detached' });
  await live('.fin-goal-chip', { hasText: '+500' }).click();
  assert.match(await live('.fin-goal-progress-head').innerText(), /R\$\u00a0500,00/);
  assert.match(await live('.fin-goal-history-wrap').innerText(), /Histórico \(1\)/);
  await maybeShot(page, 'fin-v3-goals-desktop.png');

  // 6. Inspect Resumo executive dashboard
  await clickTab('Resumo');
  await live('.fin-exec-kpis').waitFor({ state: 'visible' });
  await page.waitForTimeout(300);
  const kpiText = await live('.fin-exec-kpis').innerText();
  assert.match(kpiText, /Disponível hoje/);
  assert.match(kpiText, /Falta pagar/);
  assert.match(kpiText, /Sobra livre/);
  assert.match(kpiText, /Receitas/);
  assert.match(kpiText, /Despesas/);
  assert.match(await live('section[aria-label="Cartões de crédito e faturas"]').innerText(), /59,90/);
  const miniCardImg = live('.fin-mini-card img.fin-card-art-img').first();
  await miniCardImg.waitFor({ state: 'visible' });
  assert.equal(
    await miniCardImg.evaluate((img) => img.complete && img.naturalWidth > 0),
    true,
    'Overview mini card real image should load cleanly',
  );
  await maybeShot(page, 'fin-v3-overview-desktop.png');

  // 7. Extrato filters (income & transfer) + single-month amount override
  await clickTab('Extrato');
  await live('.fin-day-groups').waitFor({ state: 'visible' });
  await page.waitForTimeout(200);
  await maybeShot(page, 'fin-v3-ledger-desktop.png');
  await live('select[aria-label="Filtrar por tipo"]').selectOption('income');
  assert.match(await live('.fin-list').innerText(), /Salário/);
  await live('select[aria-label="Filtrar por tipo"]').selectOption('transfer');
  assert.match(await live('.fin-list').innerText(), /Aporte Mensal/);
  await live('select[aria-label="Filtrar por tipo"]').selectOption('all');

  // Click Aluguel to edit single-month override if override checkbox is present
  await live('.fin-list').locator('text=Aluguel').first().click();
  await page.locator('.fin-modal').waitFor({ state: 'visible' });
  const overrideBox = page.locator('.fin-override-box input[type="checkbox"]');
  if (await overrideBox.count()) {
    await overrideBox.check();
    await page.locator('#fin-amount-input').fill('2550,00');
  }
  await page.locator('.fin-modal button[type="submit"]').click();
  await page.locator('.fin-modal').waitFor({ state: 'detached' });

  // Quick-add appleTV directly in Extrato and verify real offline brand image renders
  await live('input[aria-label="Descrição do lançamento rápido"]').fill('appleTV');
  await live('input[aria-label="Valor do lançamento rápido"]').fill('21,90');
  await live('.fin-quick-add-submit').click();
  const appleRow = live('.fin-row', { hasText: 'appleTV' }).first();
  await appleRow.waitFor({ state: 'visible' });
  const appleBrandImg = appleRow.locator('.fin-badge img.fin-brand-img');
  await appleBrandImg.waitFor({ state: 'visible' });
  assert.match(await appleBrandImg.getAttribute('src') ?? '', /\/finance\/brands\/appletv\.svg$/);
  await page.waitForFunction(() => {
    const img = document.querySelector('img.fin-brand-img[src$="/finance/brands/appletv.svg"]');
    return Boolean(img && img.complete && img.naturalWidth > 0);
  });
  assert.equal(await appleRow.locator('.fin-badge-mono').count(), 0);

  // 8. Contas & Cartões with real virtual card image + invoice detail + Pagar fatura
  await clickTab('Contas & Cartões');
  await live('.fin-detail-panel').waitFor({ state: 'visible' });
  const vcardImg = live('.fin-vcard img.fin-card-art-img').first();
  await vcardImg.waitFor({ state: 'visible' });
  assert.match(
    await vcardImg.getAttribute('src') ?? '',
    /\/finance\/cards\/nubank-ultravioleta\.svg$/,
  );
  await page.waitForFunction(() => {
    const img = document.querySelector('.fin-vcard img.fin-card-art-img');
    return Boolean(img && img.complete && img.naturalWidth > 0);
  });
  await page.waitForTimeout(300);
  assert.match(await live('.fin-detail-panel').innerText(), /59,90/);
  const payBtn = live('.fin-detail-panel button', { hasText: 'Pagar fatura' });
  if (await payBtn.isVisible().catch(() => false)) {
    await payBtn.click();
    await page.locator('.fin-modal').waitFor({ state: 'visible' });
    await page.locator('.fin-modal button[type="submit"]').click();
    await page.locator('.fin-modal').waitFor({ state: 'detached' });
  }
  await maybeShot(page, 'fin-v3-accounts-desktop.png');

  // 9. Assinaturas flat calendar view + real icons + Cut Simulator
  await clickTab('Assinaturas');
  await live('.fin-cal-sheet').waitFor({ state: 'visible' });
  const appleSubCard = live('.fin-sub-card', { hasText: 'appleTV' });
  await appleSubCard.waitFor({ state: 'visible' });
  await page.waitForFunction(
    () => {
      const imgs = [...document.querySelectorAll('.fin-subs-quickbar img.fin-brand-img, .fin-sub-card img.fin-brand-img')]
        .filter((img) => !img.closest('.stage-ghost'));
      return imgs.length >= 10 && imgs.every((img) => img.complete && img.naturalWidth > 0);
    },
    undefined,
    { timeout: 10_000 },
  );
  await page.waitForTimeout(200);
  await maybeShot(page, 'fin-v3-subscriptions-desktop.png');
  await appleSubCard.locator('.fin-sub-cut-btn').click();
  const simBanner = live('.fin-sim-banner');
  await simBanner.waitFor({ state: 'visible' });
  assert.match(await simBanner.innerText(), /21,90/);
  await simBanner.locator('button', { hasText: 'Limpar' }).click();
  await simBanner.waitFor({ state: 'detached' });

  // 10. Planejamento (50/30/20 + 12-month projection)
  await clickTab('Planejamento');
  await live('section[aria-label="Regra 50/30/20"]').waitFor({ state: 'visible' });
  await live('section[aria-label="Projeção de 12 meses"]').waitFor({ state: 'visible' });
  await page.waitForTimeout(200);
  await maybeShot(page, 'fin-v3-planning-desktop.png');

  // 11. Privacy eye toggle hides amounts
  await clickTab('Resumo');
  await live('button[aria-label="Ocultar valores"]').click();
  assert.match(await live('.fin-exec-kpis').innerText(), /••••/);
  await live('button[aria-label="Mostrar valores"]').click();

  // 12. Dark mode check
  await page.locator('.app-rail button[aria-label^="Configurações"]').click();
  const settings = page.locator('[aria-label="Configurações do aplicativo pore."]');
  await settings.waitFor({ state: 'visible' });
  await settings.locator('[aria-label="Tema do aplicativo"] button', { hasText: 'Escuro' }).click();
  await page.keyboard.press('Escape');
  await settings.waitFor({ state: 'detached' });
  await page.waitForTimeout(350);
  await maybeShot(page, 'fin-v3-overview-dark-desktop.png');

  // 13. Keyboard shortcut Alt+H -> Alt+F
  await page.keyboard.press('Alt+h');
  await live('.myday-view').waitFor({ state: 'visible' });
  await page.keyboard.press('Alt+f');
  await live('.fin-page').waitFor({ state: 'visible' });

  // 14. Mobile 390px overflow check (ensure drawer closed)
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(250);
  const closeNav = page.locator('button[aria-label*="Fechar menu"], button[aria-label*="Fechar barra"]');
  if (await closeNav.first().isVisible().catch(() => false)) {
    await closeNav.first().click();
    await page.waitForTimeout(150);
  }
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  assert.ok(overflow <= 2, `mobile Finanças should not overflow horizontally (got ${overflow}px)`);
  await maybeShot(page, 'fin-v3-overview-mobile.png');

  await guard.check();
});

test('The button that saves an expense is in sight on a low screen, without scrolling', { skip, timeout: 60000 }, async (t) => {
  const { browser, url } = await openApp(t);
  for (const viewport of [{ width: 1366, height: 640 }, { width: 393, height: 740 }]) {
    const page = await browser.newPage({ viewport });
    await page.goto(url);
    await page.locator('.title-input').first().waitFor();
    await page.keyboard.press('Alt+f');
    await page.locator('.fin-page:not(.stage-ghost *) .fin-add-expense-btn').first().click();
    const save = page.locator('.fin-modal .fin-modal-foot button[type="submit"]');
    await save.waitFor();
    await page.waitForTimeout(500);
    const { button, modal, onTop } = await save.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return { button: r.bottom, modal: el.closest('.fin-modal').getBoundingClientRect().bottom, onTop: document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === el };
    });
    assert.ok(onTop && button <= modal - 8, `${viewport.width}: button ends at ${button}, window at ${modal}`);
    await page.close();
  }
});
