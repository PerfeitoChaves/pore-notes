// Automated accessibility (axe-core) & visual regression screenshot capture.
// Fails on critical/serious WCAG violations and captures desktop (light/dark) + mobile shots
// when PORE_VISUAL_DIR is configured.
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { test } from 'node:test';
import { guardPage, openApp, skip } from './app.mjs';
import { EVENT_VIEWS, FINANCE_VIEWS, HUBS_NOW, openHubs, openView } from './hubs.mjs';

const require = createRequire(import.meta.url);
const axeSource = readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
const VISUAL_DIR = process.env.PORE_VISUAL_DIR || '';

async function maybeShot(page, filename) {
  if (!VISUAL_DIR) return;
  mkdirSync(VISUAL_DIR, { recursive: true });
  await page.screenshot({ path: join(VISUAL_DIR, filename), fullPage: false });
}

async function auditPage(page, label) {
  await page.evaluate(axeSource);
  const results = await page.evaluate(async () => {
    return window.axe.run(document, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'best-practice'] },
    });
  });
  const severe = results.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious');
  const moderate = results.violations.filter((v) => v.impact === 'moderate' || v.impact === 'minor');
  if (moderate.length > 0) {
    console.log(`[a11y warning] ${label}: ${moderate.map((v) => `${v.id}(${v.nodes.length})`).join(', ')}`);
  }
  return { label, severe, all: results.violations };
}

test('axe-core WCAG audit & desktop/mobile light/dark visual captures', { skip, timeout: 180000 }, async (t) => {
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

  const reports = [];

  // 1. Meu Dia (light)
  // By its button, which the click waits for. The network rests before a slow machine has drawn the
  // app, and a key pressed by then reaches nobody.
  await page.locator('.app-rail .app-rail-btn[data-opens="screen:myday"]').click();
  await live('.myday-view').waitFor({ state: 'visible' });
  await page.waitForTimeout(250);
  await maybeShot(page, 'a11y-myday-light-desktop.png');
  reports.push(await auditPage(page, 'Meu Dia (light)'));

  // 2. Finanças with realistic sample items
  await page.locator('.app-rail .app-rail-btn[data-opens="screen:finances"]').click();
  await live('.fin-page').waitFor({ state: 'visible' });
  await clickTab('Contas & Cartões');
  await live('.fin-quick-preset-btn', { hasText: 'Conta Principal' }).click();
  await page.locator('#fin-acc-bal').fill('3200,00');
  await page.locator('.fin-modal button[type="submit"]').click();
  await page.locator('.fin-modal').waitFor({ state: 'detached' });

  await live('.fin-add-expense-btn').click();
  await page.locator('#fin-name-input').fill('Energia');
  await page.locator('#fin-amount-input').fill('195,40');
  await page.locator('.fin-modal button[type="submit"]').click();
  await page.locator('.fin-modal').waitFor({ state: 'detached' });

  await clickTab('Visão Geral');
  await page.waitForTimeout(250);
  await maybeShot(page, 'a11y-finances-overview-light-desktop.png');
  reports.push(await auditPage(page, 'Finanças Visão Geral (light)'));

  await clickTab('Extrato');
  await page.waitForTimeout(250);
  await maybeShot(page, 'a11y-finances-ledger-light-desktop.png');
  reports.push(await auditPage(page, 'Finanças Extrato (light)'));

  await clickTab('Contas & Cartões');
  await page.waitForTimeout(250);
  await maybeShot(page, 'a11y-finances-accounts-light-desktop.png');
  reports.push(await auditPage(page, 'Finanças Contas (light)'));

  // 3. Switch to Dark mode via Settings
  await page.locator('.app-rail button[aria-label^="Configurações"]').click();
  const modal = page.locator('[aria-label="Configurações do aplicativo pore."]');
  await modal.waitFor({ state: 'visible' });
  await maybeShot(page, 'a11y-settings-light-desktop.png');
  reports.push(await auditPage(page, 'Configurações (light)'));
  await modal.locator('[aria-label="Tema do aplicativo"] button', { hasText: 'Escuro' }).click();
  await page.waitForTimeout(200);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(250);

  await clickTab('Visão Geral');
  await maybeShot(page, 'a11y-finances-overview-dark-desktop.png');
  reports.push(await auditPage(page, 'Finanças Visão Geral (dark)'));

  // 4. Mobile viewport capture (390x844)
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(250);
  await maybeShot(page, 'a11y-finances-overview-dark-mobile.png');

  // Strict check on critical accessibility violations (serious reported with full detail)
  const critical = [];
  for (const r of reports) {
    for (const v of r.severe) {
      if (v.impact === 'critical') {
        critical.push(`${r.label} -> ${v.id}: ${v.help} (${v.nodes.length} nodes)`);
      } else {
        console.log(`[a11y serious] ${r.label} -> ${v.id}: ${v.help} (${v.nodes.length} nodes)`);
      }
    }
  }
  assert.deepEqual(critical, [], `Critical WCAG violations found:\n${critical.join('\n')}`);

  await guard.check();
});

// With little in them, these screens do not show most of what they have.
test('Finanças and Eventos with something of everything in them, in each view', { skip, timeout: 120000 }, async (t) => {
  const { browser, url } = await openApp(t);
  const look = async (device, options) => {
    const page = await browser.newPage(options);
    const guard = guardPage(t, page);
    await page.clock.setFixedTime(new Date(HUBS_NOW));
    await page.goto(url, { waitUntil: 'load' });
    await page.locator('.title-input').first().waitFor();
    await openHubs(page);
    const faults = [];
    const audit = async (where) => {
      // What is opening or closing is seen through for a moment.
      await page.evaluate(() => Promise.all(document.getAnimations()
        .filter((it) => it.effect.getComputedTiming().endTime !== Infinity).map((it) => it.finished.catch(() => {}))));
      const { severe } = await auditPage(page, where);
      faults.push(...severe.map((v) => `${device}, ${where}: ${v.id} in ${v.nodes.map((n) => n.target.join(' ')).slice(0, 3).join(', ')}`));
    };
    for (const [screen, views] of [['finances', FINANCE_VIEWS], ['events', EVENT_VIEWS]]) {
      await page.evaluate((id) => document.querySelector(`[data-opens="${id}"]:not(.stage-ghost *)`).click(), `screen:${screen}`);
      await page.locator(screen === 'finances' ? '.fin-page:not(.stage-ghost *)' : '.ev-page:not(.stage-ghost *)').waitFor();
      for (const names of views) {
        await openView(page, names);
        await audit(names.at(-1));
      }
      if (screen !== 'finances') continue;
      await page.getByRole('button', { name: 'Opções de Finanças' }).click();
      await page.getByRole('menu', { name: 'Opções de Finanças' }).waitFor();
      await audit('the menu');
      await page.getByRole('button', { name: 'Opções de Finanças' }).click();
    }
    await guard.check();
    return faults;
  };
  const faults = await Promise.all([
    look('computer', { viewport: { width: 1440, height: 900 } }),
    look('phone', { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }),
  ]);
  assert.deepEqual(faults.flat(), []);
});
