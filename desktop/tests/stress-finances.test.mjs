// Stress & performance smoke test: imports a backup containing 1,000 finance items,
// 6 accounts/cards, and 5 goals, then switches across all 6 tabs verifying responsiveness
// and zero runtime errors.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { guardPage, openApp, skip } from './app.mjs';

test('Finanças stays responsive with 1,000 items, 6 accounts, and 5 goals', { skip, timeout: 150000 }, async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'pore-stress-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));

  const today = new Date();
  const ym = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`;
  const accounts = [
    { id: 'a1', name: 'Conta Principal', type: 'checking', balanceCents: 12000_00 },
    { id: 'a2', name: 'Reserva CDB', type: 'savings', balanceCents: 45000_00 },
    { id: 'a3', name: 'Carteira', type: 'cash', balanceCents: 400_00 },
    { id: 'a4', name: 'Corretora', type: 'investment', balanceCents: 80000_00 },
    { id: 'c1', name: 'Cartão A', type: 'credit', balanceCents: 0, creditLimitCents: 15000_00, closingDay: 20, dueDay: 1 },
    { id: 'c2', name: 'Cartão B', type: 'credit', balanceCents: 0, creditLimitCents: 8000_00, closingDay: 10, dueDay: 18 },
  ];
  const goals = Array.from({ length: 5 }, (_, i) => ({
    id: `g${i}`,
    name: `Meta ${i + 1}`,
    targetCents: (i + 1) * 5000_00,
    currentCents: (i + 1) * 1200_00,
    history: [{ id: `h${i}`, date: `${ym}-01`, deltaCents: 1200_00 }],
  }));
  const cats = ['alimentacao', 'moradia', 'transporte', 'lazer', 'saude', 'educacao', 'streaming', 'outros'];
  const items = Array.from({ length: 1000 }, (_, i) => {
    const day = String((i % 28) + 1).padStart(2, '0');
    const isIncome = i % 20 === 0;
    const isSub = !isIncome && i % 15 === 0;
    return {
      id: `st_${i}`,
      name: isIncome ? `Receita ${i}` : isSub ? `Assinatura ${i}` : `Gasto ${i}`,
      amountCents: 1000 + (i % 40) * 750,
      kind: isIncome ? 'income' : isSub ? 'subscription' : 'expense',
      cycle: isSub ? 'monthly' : 'once',
      category: isIncome ? 'salario' : cats[i % cats.length],
      startDate: `${ym}-${day}`,
      accountId: isIncome ? 'a1' : i % 3 === 0 ? 'c1' : 'a1',
      active: true,
      autoPay: false,
      paidDates: i % 2 === 0 ? [`${ym}-${day}`] : [],
      tags: i % 5 === 0 ? ['stress'] : undefined,
    };
  });

  const backupFile = join(dir, 'stress-1000.json');
  const payload = {
    version: 1,
    exportedAt: new Date().toISOString(),
    structure: { folders: [], categories: [] },
    notes: [
      {
        id: 'fin-stress-1',
        title: 'Finanças',
        pageType: 'finances',
        content: JSON.stringify({ version: 1, currency: 'BRL', accounts, goals, items }),
        folderId: null,
        parentId: null,
        pinned: true,
        archived: false,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      },
    ],
  };
  writeFileSync(backupFile, JSON.stringify(payload));

  const { browser, url } = await openApp(t);
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const guard = guardPage(t, page);
  page.on('dialog', (d) => d.accept());

  await page.goto(url, { waitUntil: 'networkidle' });
  const backupInput = page.locator('input[type="file"][accept=".json,.zip,.pore,application/json,application/zip,application/octet-stream"]');
  await backupInput.setInputFiles(backupFile);
  await page.waitForTimeout(1500);

  const confirmBtn = page.locator('[role="dialog"] button', { hasText: /Restaurar|Substituir|Confirmar|Importar/i }).last();
  if (await confirmBtn.isVisible().catch(() => false)) {
    await confirmBtn.click();
    await page.waitForTimeout(1200);
  }

  const live = (selector, opts) => page.locator(`${selector}:not(.stage-ghost *)`, opts);
  const t0 = Date.now();
  await page.locator('.app-rail .app-rail-btn[data-opens="screen:finances"]').click();
  await live('.fin-exec-kpis').waitFor({ state: 'visible', timeout: 15000 });
  const loadMs = Date.now() - t0;
  console.log(`[stress] Finanças 1,000 items loaded in ${loadMs} ms`);
  assert.ok(loadMs < 15000, `Finanças 1,000 items took too long to load (${loadMs}ms)`);

  // Switch through all 4 main tabs and their sub-views
  const views = [
    { label: 'Extrato', main: 'Extrato' },
    { label: 'Contas & Cartões', main: 'Carteira & Assinaturas', subAria: 'Visões de carteira e assinaturas', sub: 'Contas & Cartões' },
    { label: 'Assinaturas', main: 'Carteira & Assinaturas', subAria: 'Visões de carteira e assinaturas', sub: 'Assinaturas' },
    { label: 'Planejamento', main: 'Plano & Metas', subAria: 'Visões de planejamento e metas', sub: 'Planejamento' },
    { label: 'Metas', main: 'Plano & Metas', subAria: 'Visões de planejamento e metas', sub: 'Metas' },
    { label: 'Resumo', main: 'Resumo' },
  ];
  for (const view of views) {
    const start = Date.now();
    await live('[role="tablist"][aria-label="Visualização de Finanças"] button', { hasText: view.main }).click();
    if (view.subAria && view.sub) {
      await live(`[role="tablist"][aria-label="${view.subAria}"] button`, { hasText: view.sub }).click();
    }
    await page.waitForTimeout(150);
    const elapsed = Date.now() - start;
    assert.ok(elapsed < 8000, `Tab ${view.label} took too long (${elapsed}ms)`);
  }

  await guard.check();
});
