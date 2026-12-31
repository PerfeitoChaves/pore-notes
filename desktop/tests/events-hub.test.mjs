import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openApp, skip } from './app.mjs';

function findOverflow() {
  const vw = document.documentElement.clientWidth;
  const sideways = (box, child) => {
    const cs = getComputedStyle(box);
    if (cs.display.includes('flex') && !cs.flexDirection.startsWith('column') && cs.flexWrap === 'nowrap') return true;
    if (cs.display.includes('grid') && cs.gridAutoFlow.includes('column')) return true;
    if (cs.whiteSpace === 'nowrap' || box.tagName === 'PRE') return true;
    return ['TABLE', 'PRE', 'CODE', 'IMG', 'VIDEO', 'CANVAS', 'svg'].includes(child.tagName);
  };
  const isFine = (el) => {
    for (let child = el, a = el.parentElement; a && a !== document.body; child = a, a = a.parentElement) {
      const ox = getComputedStyle(a).overflowX;
      if (ox === 'visible') continue;
      if (a.getBoundingClientRect().right > vw + 1) return true;
      if (ox === 'hidden' || ox === 'clip') {
        const b = a.getBoundingClientRect();
        return !(b.width >= vw - 2 && b.height >= window.innerHeight * 0.5);
      }
      return sideways(a, child);
    }
    return false;
  };
  const found = [];
  for (const el of document.querySelectorAll('body *')) {
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height || r.right <= vw + 1 || r.left >= vw) continue;
    if (getComputedStyle(el).position === 'fixed' && r.left >= vw - 2) continue;
    if (typeof el.className === 'string' && el.className.includes('pore-typing-')) continue;
    if (isFine(el)) continue;
    const parent = el.parentElement;
    if (parent && parent !== document.body && parent.getBoundingClientRect().right > vw + 1 && !isFine(parent)) continue;
    const cls = typeof el.className === 'string' && el.className ? '.' + el.className.trim().split(/\s+/).join('.') : '';
    found.push(`${el.tagName.toLowerCase()}${cls} reaches ${Math.round(r.right)}px of ${vw}px`);
  }
  return [...new Set(found)].slice(0, 8);
}

function findLabelsToSelect() {
  const controls = [
    '.ev-page button',
    '.ev-page label',
    '.ev-page [role=tab]',
    '.ev-page [role=button]',
  ];
  const found = [...document.querySelectorAll(controls.join())].filter(
    (el) => el.offsetWidth && el.textContent.trim() && getComputedStyle(el).userSelect !== 'none',
  );
  return [...new Set(found.map((el) => `${el.tagName.toLowerCase()}.${el.className} has selectable label`))].slice(0, 8);
}

test('Eventos hub: wedding workflow, Finanças sync, and mobile layout', { skip, timeout: 180000 }, async (t) => {
  const { browser, url } = await openApp(t);
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  t.after(() => context.close());
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(url, { waitUntil: 'networkidle' });

  // Open Eventos via rail button (empty Central de Eventos gallery)
  await page.locator('.app-rail [aria-label^="Eventos"]').click();
  await page.locator('.ev-hub-empty-hero').waitFor({ timeout: 10000 });
  await page.getByRole('button', { name: 'Planejar Casamento' }).click();
  await page.locator('.ev-banner').waitFor({ timeout: 10000 });
  await page.locator('.ev-hero').waitFor({ timeout: 10000 });

  // Inline banner status switcher & date popover
  await page.locator('.ev-banner .ev-status-pill').click();
  await page.getByRole('menuitem', { name: 'Confirmado' }).click();
  await page.locator('.ev-banner .ev-status-pill', { hasText: 'Confirmado' }).waitFor();

  await page.locator('.ev-banner-chip').first().click();
  await page.locator('#ev-pop-date').fill('2028-06-15');
  await page.getByText('Recalcular prazos das tarefas pendentes').waitFor();
  await page.getByRole('button', { name: 'Aplicar' }).click();
  await page.locator('#ev-pop-date').waitFor({ state: 'detached' });

  // Add 2 competing vendors for "Fotógrafo"
  await page.getByRole('tab', { name: /Fornecedores/ }).click();
  const addVendor = async (name, quote) => {
    await page.getByRole('button', { name: 'Fornecedor / cotação' }).click();
    const dlg = page.getByRole('dialog');
    await dlg.locator('#ev-vnd-item').fill('Fotógrafo');
    await dlg.locator('#ev-vnd-name').fill(name);
    await dlg.locator('#ev-vnd-cat').selectOption('foto_video');
    await dlg.locator('#ev-vnd-quoted').fill(quote);
    await dlg.getByRole('button', { name: 'Salvar fornecedor' }).click();
    await dlg.waitFor({ state: 'detached' });
  };
  await addVendor('Studio Luz', '4500,00');
  await addVendor('Atelier Foto', '5200,00');

  // Close contract on Studio Luz and discard competitor
  const winnerCard = page.locator('.ev-vendor-card', { hasText: 'Studio Luz' });
  await winnerCard.getByRole('button', { name: 'Fechar contrato' }).click();
  await page.getByRole('button', { name: 'Descartar concorrentes' }).click();
  await page.locator('.ev-vendor-card', { hasText: 'Atelier Foto' }).getByText('Descartado').waitFor();

  // Generate 3 installments on Studio Luz, mark first paid, save
  await winnerCard.getByRole('button', { name: 'Editar' }).click();
  const dlg = page.getByRole('dialog');
  await dlg.locator('#ev-gen-count').fill('3');
  await dlg.getByRole('button', { name: 'Gerar parcelas automaticamente' }).click();
  await dlg.getByRole('button', { name: 'Marcar Parcela 1/3 como pago' }).click();
  await dlg.getByRole('button', { name: 'Salvar fornecedor' }).click();
  await dlg.waitFor({ state: 'detached' });

  // Sync first installment to Finanças
  await winnerCard.getByRole('button', { name: 'Lançar em Finanças' }).first().click();
  await winnerCard.getByRole('button', { name: 'Em Finanças ✓' }).waitFor({ timeout: 10000 });

  // Verify expense arrived inside Finanças module
  await page.locator('.app-rail [aria-label^="Finanças"]').click();
  await page.getByRole('tab', { name: 'Extrato' }).waitFor({ timeout: 10000 });
  await page.getByRole('tab', { name: 'Extrato' }).click();
  await page.getByText(/Studio Luz/).first().waitFor({ timeout: 10000 });

  // Return to Eventos via Alt+E shortcut
  await page.keyboard.press('Alt+e');
  await page.locator('.ev-hero').waitFor({ timeout: 10000 });

  // Datas & Cronograma workflow
  await page.getByRole('tab', { name: /Cronograma/ }).click();
  await page.getByRole('tab', { name: /Datas importantes/ }).click();
  await page.getByRole('button', { name: 'Nova data' }).click();
  const dtDlg = page.getByRole('dialog');
  await dtDlg.locator('#ev-dt-title').fill('Prova do vestido');
  await dtDlg.getByRole('button', { name: 'Salvar' }).click();
  await dtDlg.waitFor({ state: 'detached' });
  await page.locator('.ev-page').getByText('Prova do vestido').waitFor();

  await page.locator('.ev-subtabs [role="tab"]', { hasText: /Cronograma/ }).click();
  const firstCheck = page.locator('.ev-check').first();
  await firstCheck.click();
  await page.locator('.ev-subtabs [role="tab"]', { hasText: /Cronograma \(1\// }).waitFor();

  await page.locator('.ev-subtabs [role="tab"]', { hasText: /Roteiro do dia/ }).click();
  await page.getByRole('button', { name: 'Novo bloco' }).click();
  const schDlg = page.getByRole('dialog');
  await schDlg.locator('#ev-sch-start').fill('15:30');
  await schDlg.locator('#ev-sch-title').fill('Passagem de som');
  await schDlg.getByRole('button', { name: 'Salvar' }).click();
  await schDlg.waitFor({ state: 'detached' });
  await page.locator('.ev-page').getByText('Passagem de som').waitFor();

  // Convidados & mesas workflow
  await page.getByRole('tab', { name: /Convidados/ }).click();
  await page.getByRole('button', { name: 'Convidado' }).click();
  const gstDlg = page.getByRole('dialog');
  await gstDlg.locator('#ev-gst-name').fill('Mariana & João');
  await gstDlg.locator('#ev-gst-adults').fill('2');
  await gstDlg.locator('#ev-gst-table').fill('Mesa 1');
  await gstDlg.getByRole('button', { name: 'Salvar' }).click();
  await gstDlg.waitFor({ state: 'detached' });
  await page.getByRole('button', { name: 'Pendente', exact: true }).click();
  await page.locator('button[title="Clique para alternar RSVP"]', { hasText: 'Confirmado' }).waitFor();
  await page.locator('.ev-subtabs [role="tab"]', { hasText: 'Por mesas' }).click();
  await page.locator('.ev-page').getByText('Mesa 1').waitFor();
  await page.locator('.ev-page').getByText('2 lugares').waitFor();

  // Verify Kanban Funnel & Comparator views in Fornecedores
  await page.locator('.ev-tabs [role="tab"]', { hasText: 'Fornecedores' }).click();
  await page.locator('.ev-subtabs [role="tab"]', { hasText: 'Funil' }).click();
  await page.getByRole('region', { name: 'Funil de fornecedores' }).waitFor();
  await page.locator('.ev-subtabs [role="tab"]', { hasText: 'Comparador' }).click();
  await page.locator('.ev-compare-grid').waitFor();

  // Verify Orçamento simulator & Aporte modal
  await page.locator('.ev-tabs [role="tab"]', { hasText: 'Orçamento' }).click();
  await page.locator('.ev-sim-card').waitFor();
  await page.getByRole('button', { name: 'Aporte' }).click();
  const ctrDlg = page.getByRole('dialog');
  await ctrDlg.locator('#ev-ctr-label').fill('Depósito casal');
  await ctrDlg.locator('#ev-ctr-amount').fill('5000,00');
  await ctrDlg.getByRole('button', { name: 'Salvar aporte' }).click();
  await ctrDlg.waitFor({ state: 'detached' });
  await page.locator('.ev-page').getByText('Depósito casal').waitFor();

  // Bulk guest import
  await page.locator('.ev-tabs [role="tab"]', { hasText: /Convidados/ }).click();
  await page.getByRole('button', { name: 'Importar lista' }).click();
  const bulkDlg = page.getByRole('dialog');
  await bulkDlg.locator('#ev-bulk-text').fill('Ana & Pedro (2)\nCarlos Lima');
  await bulkDlg.getByRole('button', { name: /Importar \(2\)/ }).click();
  await bulkDlg.waitFor({ state: 'detached' });
  await page.locator('.ev-page').getByText('Ana & Pedro').waitFor();

  // Studio / Dossiê tab
  await page.locator('.ev-tabs [role="tab"]', { hasText: 'Dossiê' }).click();
  await page.getByRole('radio', { name: /Botânico/ }).click();
  await page.locator('.ev-page[data-cover="botanical"]').waitFor();
  await page.getByRole('button', { name: /Dossiê Completo/ }).waitFor();

  // Personalizar modal (4 tabs + smart actions + module toggle)
  await page.getByRole('button', { name: 'Personalizar', exact: true }).click();
  const cusDlg = page.getByRole('dialog');
  await cusDlg.locator('#ev-set-sub').fill('Ana & Pedro');
  await cusDlg.getByRole('button', { name: 'Sugerir' }).click();
  assert.equal(await cusDlg.locator('#ev-set-mono').inputValue(), 'A & P');
  await cusDlg.getByRole('tab', { name: 'Data & Locais' }).click();
  await cusDlg.locator('#ev-set-venue').fill('Fazenda Imperial');
  await cusDlg.locator('#ev-set-date').fill('2028-09-20');
  await cusDlg.getByText(/Recalcular/).waitFor();
  await cusDlg.getByRole('tab', { name: 'Orçamento & Escala' }).click();
  await cusDlg.locator('#ev-set-budget').fill('80000,00');
  await cusDlg.getByText(/Redistribuir/).waitFor();
  await cusDlg.getByRole('tab', { name: 'Módulos & Controle' }).click();
  await cusDlg.getByLabel(/Convidados & RSVP/).uncheck();
  await cusDlg.getByRole('button', { name: 'Salvar personalização' }).click();
  await cusDlg.waitFor({ state: 'detached' });
  assert.equal(await page.locator('.ev-tabs [role="tab"]', { hasText: /Convidados/ }).count(), 0);

  // Re-enable Convidados & RSVP
  await page.getByRole('button', { name: 'Personalizar', exact: true }).click();
  const cusDlg2 = page.getByRole('dialog');
  await cusDlg2.getByRole('tab', { name: 'Módulos & Controle' }).click();
  await cusDlg2.getByLabel(/Convidados & RSVP/).check();
  await cusDlg2.getByRole('button', { name: 'Salvar personalização' }).click();
  await cusDlg2.waitFor({ state: 'detached' });
  await page.locator('.ev-tabs [role="tab"]', { hasText: /Convidados/ }).waitFor();

  // Save the Date PNG studio modal
  await page.getByRole('button', { name: 'Convite', exact: true }).click();
  const invDlg = page.getByRole('dialog');
  await invDlg.getByRole('tab', { name: 'Quadrado 1:1' }).click();
  await invDlg.getByRole('tab', { name: 'Noturno' }).click();
  await invDlg.locator('.ev-invite-preview--square.is-dark').waitFor();
  await page.keyboard.press('Escape');
  await invDlg.waitFor({ state: 'detached' });

  // Gallery ("Todos os eventos"), 3-step Creation Studio, Duplicate & Archive/Restore
  await page.getByRole('button', { name: /Todos os eventos/ }).click();
  await page.locator('.ev-hub-page-title', { hasText: 'Meus Eventos' }).waitFor();
  assert.equal(await page.locator('.ev-hub-card').count(), 1);

  await page.getByRole('button', { name: 'Novo evento', exact: true }).click();
  const wizDlg = page.getByRole('dialog');
  await wizDlg.locator('.ev-studio-preview-card').waitFor();
  await wizDlg.getByRole('radio', { name: /Festa/ }).click();
  await wizDlg.locator('#ev-create-title').fill('Aniversário 30 Anos');
  await wizDlg.getByRole('button', { name: 'Continuar' }).click();
  await wizDlg.getByRole('radio', { name: /Lavanda/ }).click();
  await wizDlg.getByRole('button', { name: 'Continuar' }).click();
  await wizDlg.getByRole('button', { name: 'Criar evento' }).click();
  await wizDlg.waitFor({ state: 'detached' });
  await page.locator('.ev-banner[data-cover="lavender"]').waitFor();

  await page.getByRole('button', { name: /Todos os eventos/ }).click();
  assert.equal(await page.locator('.ev-hub-card').count(), 2);
  await page.getByRole('button', { name: 'Duplicar Aniversário 30 Anos' }).click();
  const dupDlg = page.getByRole('dialog');
  await dupDlg.getByRole('button', { name: 'Duplicar evento' }).click();
  await dupDlg.waitFor({ state: 'detached' });
  await page.locator('.ev-banner').waitFor();

  await page.getByRole('button', { name: /Todos os eventos/ }).click();
  assert.equal(await page.locator('.ev-hub-card').count(), 3);
  await page.getByRole('button', { name: 'Arquivar Aniversário 30 Anos (Cópia)' }).click();
  await page.waitForFunction(() => document.querySelectorAll('.ev-hub-card:not([data-ghost])').length === 2);
  assert.equal(await page.locator('.ev-hub-card:not([data-ghost])').count(), 2);
  await page.getByRole('tab', { name: 'Arquivados' }).click();
  await page.waitForFunction(() => document.querySelectorAll('.ev-hub-card:not([data-ghost])').length === 1);
  assert.equal(await page.locator('.ev-hub-card:not([data-ghost])').count(), 1);
  await page.getByRole('button', { name: 'Restaurar Aniversário 30 Anos (Cópia)' }).click();
  await page.getByRole('tab', { name: 'Ativos' }).click();
  await page.waitForFunction(() => document.querySelectorAll('.ev-hub-card:not([data-ghost])').length === 3);
  assert.equal(await page.locator('.ev-hub-card:not([data-ghost])').count(), 3);

  // Mobile layout check on populated gallery + all 6 tabs of the wedding event at 412x915
  await page.setViewportSize({ width: 412, height: 915 });
  await page.waitForTimeout(300);
  const drawerVisible = await page.locator('.sidebar[aria-hidden="false"]').isVisible().catch(() => false);
  if (drawerVisible) {
    await page.locator('.sidebar-mobile-close-btn').click();
    await page.locator('.sidebar[aria-hidden="true"]').waitFor({ state: 'attached', timeout: 5000 }).catch(() => {});
    await page.waitForTimeout(250);
  }
  const problems = [];
  for (const line of await page.evaluate(findOverflow)) problems.push(`Galeria: ${line}`);
  for (const line of await page.evaluate(findLabelsToSelect)) problems.push(`Galeria: ${line}`);

  await page.locator('.ev-hub-card', { hasText: 'Nosso Casamento' }).getByRole('button', { name: 'Abrir' }).click();
  await page.locator('.ev-tabs [role="tab"]').first().waitFor({ timeout: 5000 });
  await page.waitForTimeout(300);
  const tabs = ['Visão Geral', 'Cronograma', 'Fornecedores', 'Orçamento', 'Convidados', 'Dossiê'];
  for (const name of tabs) {
    await page.locator('.ev-tabs [role="tab"]', { hasText: name }).click();
    await page.waitForTimeout(250);
    for (const line of await page.evaluate(findOverflow)) problems.push(`${name}: ${line}`);
    for (const line of await page.evaluate(findLabelsToSelect)) problems.push(`${name}: ${line}`);
  }
  assert.deepEqual(problems, [], `mobile layout issues:\n${problems.join('\n')}`);
  assert.deepEqual(errors, []);
});

test('A bill of an event in Finanças is one bill: asked for once, and paid on both sides', { skip, timeout: 120000 }, async (t) => {
  const { browser, url } = await openApp(t);
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.setDefaultTimeout(8000);
  const pad = (n) => String(n).padStart(2, '0');
  const now = new Date();
  const today = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  const note = (id, title, pageType, content) => ({
    id, title, pageType, content: JSON.stringify(content), folderId: null, parentId: null, pinned: false, archived: false, createdAt: 1, updatedAt: 1,
  });
  await page.goto(url, { waitUntil: 'networkidle' });
  await page.locator('input[type="file"][accept^=".json,.zip,.pore"]').first().setInputFiles({
    name: 'copia.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({
      version: 1,
      exportedAt: now.toISOString(),
      structure: { folders: [], categories: [] },
      notes: [
        note('fin', 'Finanças', 'finances', { version: 1, currency: 'BRL', items: [], monthlyBudgetCents: 0 }),
        note('party', 'Festa', 'events', {
          version: 3, preset: 'custom', eventDate: today, currency: 'BRL', dates: [], milestones: [], schedule: [], guests: [],
          vendors: [{
            id: 'v1', itemName: 'Jantar', category: 'buffet', vendorName: 'Buffet Sol', status: 'contratado', quotedCents: 40000, contractedCents: 40000,
            payments: [{ id: 'p1', label: 'Sinal', dueDate: today, amountCents: 40000, paid: false }],
          }],
        }),
      ],
    })),
  });
  await page.locator('[role="dialog"] button', { hasText: /Restaurar|Importar/ }).last().click();
  const go = async (screen) => {
    await page.locator(`[data-opens="screen:${screen}"]:visible:not(.stage-ghost *)`).first().click();
    await page.waitForTimeout(900);
  };
  const live = (selector) => page.locator(`${selector}:not(.stage-ghost *)`);
  const bills = () => live('.workspace').getByText(/Buffet Sol/).count();

  await go('events');
  await page.getByRole('tab', { name: /Orçamento/ }).click();
  await page.getByRole('button', { name: 'Lançar em Finanças' }).click();
  await page.getByRole('button', { name: 'Em Finanças ✓' }).waitFor();
  await go('myday');
  assert.equal(await bills(), 1, 'the same bill was asked for twice');

  // Paid on Meu Dia, where it stands as an entry of Finanças: the event knows.
  await live('.workspace').getByRole('button', { name: /Marcar.*pag/i }).first().click();
  await go('events');
  await page.getByRole('tab', { name: /Orçamento/ }).click();
  await page.getByRole('button', { name: 'Desmarcar Sinal' }).click();
  await page.getByRole('button', { name: 'Marcar Sinal como pago' }).waitFor();

  // The mark taken off in the event, Finanças asks for it again.
  await go('myday');
  assert.equal(await live('.workspace').getByRole('button', { name: /Marcar.*pag/i }).count(), 1);
});
