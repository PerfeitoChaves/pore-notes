import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openApp, skip } from './app.mjs';
import { HUBS_NOW, openHubs, openView } from './hubs.mjs';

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
  await page.locator('.ev-head').waitFor({ timeout: 10000 });
  await page.locator('.ev-lead').waitFor({ timeout: 10000 });

  // The status and the date, changed where they are read
  await page.locator('.ev-head .ev-fact--status').click();
  await page.getByRole('menuitem', { name: 'Confirmado' }).click();
  await page.locator('.ev-head .ev-fact--status', { hasText: 'Confirmado' }).waitFor();

  await page.locator('.ev-head-date .ev-fact').click();
  await page.locator('#ev-pop-date').fill('2028-06-15');
  await page.getByText('Recalcular prazos das tarefas pendentes').waitFor();
  await page.getByRole('button', { name: 'Aplicar' }).click();
  await page.locator('#ev-pop-date').waitFor({ state: 'detached' });

  // Add 2 competing vendors for "Fotógrafo"
  await page.getByRole('tab', { name: /Fornecedores/ }).click();
  const addVendor = async (name, quote) => {
    await page.getByRole('button', { name: 'Novo fornecedor' }).click();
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
  const winnerCard = page.locator('.ev-vendor', { hasText: 'Studio Luz' });
  await winnerCard.locator('.ev-vendor-row').click();
  await winnerCard.getByRole('button', { name: 'Fechar contrato' }).click();
  await page.getByRole('button', { name: 'Descartar concorrentes' }).click();
  await page.locator('.ev-vendor', { hasText: 'Atelier Foto' }).getByText('Descartado').waitFor();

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
  await page.locator('.ev-lead').waitFor({ timeout: 10000 });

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
  await page.getByRole('button', { name: 'Novo convidado' }).click();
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
  await page.getByRole('button', { name: /Dossiê completo/ }).waitFor();

  // Personalizar modal (4 tabs + smart actions + module toggle)
  await page.getByRole('button', { name: 'Personalizar', exact: true }).click();
  const cusDlg = page.getByRole('dialog');
  await cusDlg.locator('#ev-set-sub').fill('Ana & Pedro');
  await cusDlg.getByRole('button', { name: 'Sugerir' }).click();
  assert.equal(await cusDlg.locator('#ev-set-mono').inputValue(), 'A & P');
  await cusDlg.getByRole('radio', { name: /Botânico/ }).click();
  await cusDlg.locator('.ev-studio-preview-card[data-cover="botanical"]').waitFor();
  await cusDlg.getByRole('tab', { name: 'Data e local' }).click();
  await cusDlg.locator('#ev-set-venue').fill('Fazenda Imperial');
  await cusDlg.locator('#ev-set-date').fill('2028-09-20');
  await cusDlg.getByText(/Recalcular/).waitFor();
  await cusDlg.getByRole('tab', { name: 'Orçamento' }).click();
  await cusDlg.locator('#ev-set-budget').fill('80000,00');
  await cusDlg.getByText(/Redistribuir/).waitFor();
  await cusDlg.getByRole('tab', { name: 'Partes do evento' }).click();
  await cusDlg.getByRole('checkbox', { name: /^Convidados/ }).uncheck();
  await cusDlg.getByRole('button', { name: 'Salvar', exact: true }).click();
  await cusDlg.waitFor({ state: 'detached' });
  assert.equal(await page.locator('.ev-tabs [role="tab"]', { hasText: /Convidados/ }).count(), 0);
  await page.locator('.ev-seal[data-cover="botanical"]').waitFor();

  // Re-enable Convidados
  await page.getByRole('button', { name: 'Personalizar', exact: true }).click();
  const cusDlg2 = page.getByRole('dialog');
  await cusDlg2.getByRole('tab', { name: 'Partes do evento' }).click();
  await cusDlg2.getByRole('checkbox', { name: /^Convidados/ }).check();
  await cusDlg2.getByRole('button', { name: 'Salvar', exact: true }).click();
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
  await page.locator('.ev-seal[data-cover="lavender"]').waitFor();

  await page.getByRole('button', { name: /Todos os eventos/ }).click();
  assert.equal(await page.locator('.ev-hub-card').count(), 2);
  const inMenu = async (name, action) => {
    await page.locator('.ev-hub-card:not([data-ghost])').getByRole('button', { name: `Mais ações de ${name}`, exact: true }).click();
    await page.getByRole('menuitem', { name: action }).click();
  };
  await inMenu('Aniversário 30 Anos', 'Duplicar');
  const dupDlg = page.getByRole('dialog');
  await dupDlg.getByRole('button', { name: 'Duplicar evento' }).click();
  await dupDlg.waitFor({ state: 'detached' });
  await page.locator('.ev-head').waitFor();

  await page.getByRole('button', { name: /Todos os eventos/ }).click();
  assert.equal(await page.locator('.ev-hub-card').count(), 3);
  await inMenu('Aniversário 30 Anos (Cópia)', 'Arquivar');
  await page.waitForFunction(() => document.querySelectorAll('.ev-hub-card:not([data-ghost])').length === 2);
  assert.equal(await page.locator('.ev-hub-card:not([data-ghost])').count(), 2);
  await page.getByRole('tab', { name: 'Arquivados' }).click();
  await page.waitForFunction(() => document.querySelectorAll('.ev-hub-card:not([data-ghost])').length === 1);
  assert.equal(await page.locator('.ev-hub-card:not([data-ghost])').count(), 1);
  await inMenu('Aniversário 30 Anos (Cópia)', 'Restaurar');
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

  // The window of a new event opens at its top, from side to side, with its button in sight.
  await page.getByRole('button', { name: 'Novo evento', exact: true }).click();
  await page.waitForTimeout(600);
  const sheet = await page.getByRole('dialog').evaluate((box) => {
    const at = box.getBoundingClientRect();
    const next = [...box.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Continuar').getBoundingClientRect();
    return { left: at.left, right: at.right, scrolled: box.scrollTop, button: next.top > 0 && next.bottom <= window.innerHeight };
  });
  assert.deepEqual(sheet, { left: 0, right: 412, scrolled: 0, button: true });
  await page.keyboard.press('Escape');
  await page.getByRole('dialog').waitFor({ state: 'detached' });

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

test('The window of a supplier: what is folded away is kept, and what matters now is open', { skip, timeout: 120000 }, async (t) => {
  const { browser, url } = await openApp(t);
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  page.setDefaultTimeout(8000);
  await page.goto(url, { waitUntil: 'networkidle' });
  await openHubs(page);
  await page.locator('[data-opens="screen:events"]:visible:not(.stage-ghost *)').first().click();
  await openView(page, ['Fornecedores']);

  // A new one asks for little: the rest is folded, and tells what is in it.
  await page.getByRole('button', { name: 'Novo fornecedor' }).click();
  const dlg = page.getByRole('dialog');
  const group = (name) => dlg.locator('details').filter({ has: page.locator('summary', { hasText: name }) });
  assert.equal(await dlg.locator('details[open]').count(), 0);
  await dlg.locator('#ev-vnd-item').fill('Bolo');
  await dlg.locator('#ev-vnd-name').fill('Doce Lar');
  await dlg.locator('#ev-vnd-quoted').fill('900,00');
  await group('Contato').locator('summary').click();
  await dlg.locator('#ev-vnd-contact').fill('Lia');
  await group('Contato').locator('summary').click();
  await dlg.locator('#ev-vnd-contact').waitFor({ state: 'hidden' });
  await group('Contato').getByText('Lia').waitFor();
  await group('Entregas').locator('summary').click();
  await dlg.getByLabel('Nova entrega').fill('Bolo de três andares');

  // An instalment on its own. What is typed and was not added yet is saved with the rest.
  await group('Parcelas').locator('summary').click();
  await dlg.getByRole('button', { name: 'Uma parcela avulsa' }).click();
  await dlg.locator('#ev-pay-label').fill('Sinal do bolo');
  await dlg.locator('#ev-pay-amount').fill('300,00');
  await dlg.getByRole('button', { name: 'Adicionar parcela' }).click();
  await group('Parcelas').getByText('0 de 1 pagas').waitFor();
  await dlg.getByRole('button', { name: 'Uma parcela avulsa' }).click();
  await dlg.locator('#ev-pay-label').fill('Entrega do bolo');
  await dlg.locator('#ev-pay-amount').fill('600,00');
  await dlg.getByRole('button', { name: 'Salvar fornecedor' }).click();
  await dlg.waitFor({ state: 'detached' });

  const card = page.locator('.ev-vendor', { hasText: 'Doce Lar' });
  await card.locator('.ev-vendor-row').click();
  for (const text of ['Lia', 'Bolo de três andares', 'Sinal do bolo', 'Entrega do bolo']) await card.getByText(text).first().waitFor();

  // Opened again, its instalments are what is in sight.
  await card.getByRole('button', { name: 'Editar', exact: true }).click();
  await dlg.locator('#ev-vnd-item').waitFor();
  assert.deepEqual(await dlg.locator('details[open] summary > span:first-child').allTextContents(), ['Parcelas']);
});

test('The line of the money and the dots of the guests say what they show, with a mouse and with a finger', { skip, timeout: 120000 }, async (t) => {
  const { browser, url } = await openApp(t);
  const open = async (screen, look) => {
    const page = await browser.newPage(look);
    page.setDefaultTimeout(8000);
    await page.clock.setFixedTime(new Date(HUBS_NOW));
    await page.goto(url, { waitUntil: 'networkidle' });
    await openHubs(page);
    await page.locator(`[data-opens="screen:${screen}"]`).first().evaluate((el) => el.click());
    return page;
  };
  /** The place of the line at a part of its width, and where it is on the screen. */
  const spot = async (line, part) => {
    await line.scrollIntoViewIfNeeded();
    const box = await line.boundingBox();
    return { x: box.x + 12 + (box.width - 24) * part, y: box.y + box.height / 2, top: box.y };
  };

  // Tall enough for the line and its instalments to be in sight together.
  const page = await open('events', { viewport: { width: 1280, height: 1400 } });
  await openView(page, ['Orçamento']);
  const line = page.locator('.ev-flow svg');
  const said = page.locator('.ev-flow-said');
  assert.match(await line.getAttribute('aria-label'), /^Pagamentos ao longo do tempo: R\$\s3\.000,00 pagos de R\$\s7\.500,00$/);
  await said.getByText('vencidos').waitFor();

  // At the end of it everything is paid.
  const end = await spot(line, 1);
  await page.mouse.move(end.x, end.y);
  await said.getByText('19 de jun').waitFor();
  assert.match(await said.innerText(), /R\$\s7\.500,00/);

  // An instalment under the mouse shows where it falls, and the line points back at its instalments.
  await page.locator('.ev-item', { hasText: 'Parcela 3' }).hover();
  await said.getByText('Parcela 3 de Fornecedor de Salão').waitFor();
  const dot = await line.locator('.flow-dot').last().boundingBox();
  await page.mouse.move(dot.x + dot.width / 2, dot.y + dot.height / 2);
  await page.locator('.ev-item.is-pointed', { hasText: 'Parcela 3' }).waitFor();
  await page.mouse.move(5, 5);
  await said.getByText('Pago até hoje').waitFor();

  // Each person of an invitation is a dot, and they light up together.
  await openView(page, ['Convidados']);
  const people = page.locator('.ev-people');
  assert.equal(await people.getByRole('img').getAttribute('aria-label'), '4 pessoas confirmadas, 1 sem resposta, 115 lugares livres');
  await people.locator('.ev-people-dots i').first().hover();
  await people.getByText('Convidado um').waitFor();
  assert.equal(await people.locator('.is-lit').count(), 3);

  // The same line in Finanças.
  await page.locator('[data-opens="screen:finances"]').first().evaluate((el) => el.click());
  const balance = page.getByRole('img', { name: /^Fluxo de caixa diário/ });
  const first = await spot(balance, 0);
  await page.mouse.move(first.x, first.y);
  await page.getByText(/^Dia 1 de dezembro:/).waitFor();

  // What a finger chose stays after it is lifted, the line does not move, and a tap elsewhere lets it go.
  const phone = await open('events', { viewport: { width: 390, height: 640 }, isMobile: true, hasTouch: true });
  await openView(phone, ['Orçamento']);
  const small = phone.locator('.ev-flow svg');
  assert.equal(await phone.locator('.ev-flow .is-seen').count(), 0, 'it was drawn while it was out of sight');
  await small.scrollIntoViewIfNeeded();
  await phone.locator('.ev-flow .is-seen').waitFor();
  const middle = await spot(small, 0.5);
  await phone.touchscreen.tap(middle.x, middle.y);
  await phone.locator('.ev-flow-said').getByText('Sem parcelas').waitFor();
  await phone.waitForTimeout(300);
  assert.equal(await phone.locator('.ev-flow-said').getByText('Sem parcelas').count(), 1);
  assert.equal((await small.boundingBox()).y, middle.top);
  await phone.getByRole('heading', { name: 'Até o dia do evento' }).tap();
  await phone.locator('.ev-flow-said').getByText('Pago até hoje').waitFor();
});

test('What enters, leaves or opens in an event makes room for itself, and nothing jumps', { skip, timeout: 60000 }, async (t) => {
  const { browser, url } = await openApp(t);
  const page = await browser.newPage({ viewport: { width: 1280, height: 1400 } });
  page.setDefaultTimeout(8000);
  await page.clock.setFixedTime(new Date(HUBS_NOW));
  await page.goto(url, { waitUntil: 'networkidle' });
  await openHubs(page);
  await page.locator('[data-opens="screen:events"]:visible:not(.stage-ghost *)').first().click();
  await page.evaluate(() => {
    const animate = Element.prototype.animate;
    window.moved = [];
    Element.prototype.animate = function (frames, timing) {
      const what = Array.isArray(frames) ? Object.keys(frames[0])[0] : '';
      window.moved.push(`${this.className} ${what}`);
      return animate.call(this, frames, timing);
    };
  });
  /** What moved because of this: who it is, and how. */
  const moved = async (act) => {
    await page.evaluate(() => { window.moved.length = 0; });
    await act();
    await page.waitForTimeout(100);
    return page.evaluate(() => window.moved.join('\n'));
  };

  await openView(page, ['Cronograma']);
  const fold = page.locator('.ev-fold').first();
  const closed = await moved(() => fold.click());
  assert.match(closed, /^ev-list .*scale$/m, 'the tasks of a phase that closes shrink away');
  assert.match(closed, /^ev-section translate$/m, 'the phases after it come up');
  await fold.click();
  const add = page.getByRole('textbox', { name: /^Adicionar tarefa em/ }).first();
  await add.fill('Provar o bolo');
  const added = await moved(() => add.press('Enter'));
  assert.match(added, /^ev-item scale$/m, 'a new task grows in its place');
  assert.match(added, /^ev-add-line translate$/m, 'and the line to write the next one goes down');

  await openView(page, ['Fornecedores']);
  const opened = await moved(() => page.locator('.ev-vendor-row').first().click());
  assert.match(opened, /^ev-vendor-body scale$/m, 'what a supplier has inside opens');
  assert.match(opened, /^ev-section translate$/m, 'the suppliers after it go down');
  const missing = await moved(() => page.locator('.ev-missing-head').click());
  assert.match(missing, /^ev-chip-row scale$/m, 'what is still missing opens');
  assert.match(missing, /^ translate$/m, 'and all of the suppliers go down');
  const seen = await moved(() => page.getByRole('tab', { name: 'Funil' }).click());
  assert.doesNotMatch(seen, /^ev-sections /m, 'another view takes the place of this one at once');

  await openView(page, ['Convidados']);
  const found = await moved(() => page.locator('.ev-search-wrap input').first().fill('três'));
  assert.match(found, /^ev-item.* translate$/m, 'the guest that was found comes up');
});

test('The invite is shown as the picture that goes out, whatever the theme of the app', { skip, timeout: 60000 }, async (t) => {
  const { browser, url } = await openApp(t);
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  page.setDefaultTimeout(8000);
  await page.goto(url, { waitUntil: 'networkidle' });
  await openHubs(page);
  await page.locator('[data-opens="screen:events"]:visible:not(.stage-ghost *)').first().click();
  await page.getByRole('button', { name: 'Convite', exact: true }).click();
  const card = page.getByRole('dialog').locator('.ev-invite-preview');
  await card.waitFor();
  const looks = (theme) => card.evaluate((el, name) => {
    document.documentElement.dataset.theme = name;
    const { backgroundImage, color } = getComputedStyle(el);
    return { backgroundImage, color };
  }, theme);
  const light = await looks('light');
  assert.match(light.backgroundImage, /gradient/);
  assert.deepEqual(await looks('dark'), light);
});
