// The pages of Finanças and Eventos with something of every kind in them, for the tests that look at all of it.
import { createDefaultEventsData } from '../../src/lib/events.ts';

/** The day that these pages are written for. */
export const HUBS_NOW = '2026-12-22T10:00:00';

const finances = () => {
  const item = (id, name, amountCents, more) => ({
    id, name, amountCents, kind: 'expense', cycle: 'once', category: 'outros', startDate: '2026-12-10', accountId: 'a1', active: true, autoPay: false, paidDates: [], ...more,
  });
  return {
    version: 1,
    currency: 'BRL',
    monthlyBudgetCents: 400000,
    categoryBudgets: { alimentacao: 30000, moradia: 200000, lazer: 20000 },
    accounts: [
      { id: 'a1', name: 'Conta Principal', type: 'checking', balanceCents: 520000 },
      { id: 'a2', name: 'Reserva', type: 'savings', balanceCents: 1500000 },
      { id: 'a3', name: 'Conta no vermelho', type: 'checking', balanceCents: -30000 },
      { id: 'c1', name: 'Cartão do mês', type: 'credit', balanceCents: 0, creditLimitCents: 200000, closingDay: 26, dueDay: 3 },
      { id: 'c2', name: 'Cartão fechado com o nome comprido que o banco deu', type: 'credit', balanceCents: 0, creditLimitCents: 100000, closingDay: 15, dueDay: 28 },
    ],
    goals: [
      { id: 'g1', name: 'Viagem', targetCents: 2000000, currentCents: 450000, deadline: '2027-10-27', history: [{ id: 'h1', date: '2026-12-16', deltaCents: 50000 }, { id: 'h2', date: '2026-12-18', deltaCents: -20000 }] },
      { id: 'g2', name: 'Curso', targetCents: 100000, currentCents: 100000 },
      { id: 'g3', name: 'Bicicleta', targetCents: 300000, currentCents: 20000, deadline: '2026-11-01' },
    ],
    items: [
      item('i1', 'Salário', 750000, { kind: 'income', cycle: 'monthly', category: 'salario', startDate: '2026-09-05', autoPay: true }),
      item('i2', 'Freela', 90000, { kind: 'income', category: 'freelance', startDate: '2026-12-29' }),
      item('i3', 'Filmes', 5990, { kind: 'subscription', cycle: 'monthly', category: 'streaming', startDate: '2026-06-14', accountId: 'c1', autoPay: true }),
      item('i4', 'Academia', 9900, { kind: 'subscription', cycle: 'monthly', category: 'saude', startDate: '2026-10-24' }),
      item('i5', 'Aluguel', 180000, { cycle: 'monthly', category: 'moradia', startDate: '2026-09-12' }),
      item('i6', 'Notebook', 45000, { cycle: 'monthly', installments: 10, startDate: '2026-11-21', accountId: 'c1' }),
      item('i7', 'Passagem', 95000, { category: 'viagem', startDate: '2026-12-08', accountId: 'c2' }),
      item('i8', 'Mercado', 34590, { category: 'alimentacao', startDate: '2026-12-18', paidDates: ['2026-12-18'], tags: ['casa'] }),
      item('i9', 'Cinema', 18000, { category: 'lazer', startDate: '2026-12-19', paidDates: ['2026-12-19'] }),
      item('i10', 'Guardado', 50000, { kind: 'transfer', category: 'transferencia', toAccountId: 'a2', startDate: '2026-12-16', paidDates: ['2026-12-16'] }),
      item('i11', 'Presente', 12000, { startDate: '2026-12-22' }),
    ],
  };
};

const events = () => {
  const data = createDefaultEventsData('wedding', '2027-06-19', '2026-12-22');
  const payment = (id, label, dueDate, paid) => ({ id, label, dueDate, amountCents: 150000, paid, ...(paid ? { paidDate: dueDate } : {}) });
  const vendor = (id, itemName, category, status, more) => ({
    id, itemName, category, status, vendorName: `Fornecedor de ${itemName}`, quotedCents: 600000, contractedCents: 0, payments: [], ...more,
  });
  data.vendors = [
    vendor('v1', 'Salão', 'local', 'contratado', {
      contractedCents: 1400000, contractSigned: true, rating: 4, phone: '11900000000', pros: 'Perto de tudo', cons: 'Sem estacionamento',
      deliverables: [{ id: 'd1', text: 'Mesas', done: true }, { id: 'd2', text: 'Toalhas', done: false }],
      payments: [payment('p1', 'Sinal', '2026-12-01', true), payment('p2', 'Parcela 1', '2026-12-10', false), payment('p3', 'Parcela 2', '2026-12-26', false), payment('p4', 'Parcela 3', '2027-03-10', false)],
    }),
    ...['pesquisando', 'orcado', 'negociando', 'pago', 'descartado'].map((status, i) => vendor(`v${i + 2}`, ['Buffet', 'Flores', 'Fotos', 'Música', 'Convite'][i],
      ['buffet', 'decoracao', 'foto_video', 'musica', 'convites'][i], status, status === 'pago' ? { contractedCents: 150000, payments: [payment('p5', 'Tudo', '2026-12-05', true)] } : {})),
  ];
  data.tables = [{ id: 't1', name: 'Mesa 1', capacity: 2, shape: 'round' }, { id: 't2', name: 'Mesa 2', capacity: 8, shape: 'rect' }];
  const guest = (id, name, rsvp, more) => ({ id, name, group: 'familia', rsvp, adults: 1, children: 0, inviteSent: false, ...more });
  data.guests = [
    guest('g1', 'Convidado um', 'confirmado', { adults: 2, children: 1, table: 'Mesa 1', priority: 'A', dietary: 'Vegetariano', inviteSent: true, saveTheDateSent: true, giftReceived: 'Jogo de copos' }),
    guest('g2', 'Convidado dois', 'pendente', { priority: 'B', table: 'Mesa 2', phone: '11900000001' }),
    guest('g3', 'Convidado três', 'recusado', { priority: 'C' }),
    guest('g4', 'Convidado quatro', 'confirmado', {}),
  ];
  data.milestones[0].done = true;
  data.dates.push({ id: 'x1', title: 'Prova do cardápio', date: '2026-12-15', done: false });
  return data;
};

/** A backup that has the two pages. */
export const hubsBackup = () => ({
  version: 1,
  exportedAt: HUBS_NOW,
  structure: { folders: [], categories: [] },
  notes: [['hub-finances', 'Finanças', 'finances', finances()], ['hub-events', 'Casamento', 'events', events()]].map(([id, title, pageType, data]) => ({
    id, title, pageType, content: JSON.stringify(data), folderId: null, parentId: null, pinned: false, archived: false, createdAt: 1, updatedAt: 1,
  })),
});

/** Brings them into the app that is open in this page. */
export async function openHubs(page) {
  await page.locator('input[type="file"][accept^=".json,.zip,.pore"]').first()
    .setInputFiles({ name: 'hubs.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(hubsBackup())) });
  await page.getByRole('dialog').getByRole('button', { name: /Restaurar|Importar/ }).last().click();
  await page.getByRole('dialog').waitFor({ state: 'detached' });
}

/** Every view that a tab can have, by the names of the tabs that lead to it. */
export const FINANCE_VIEWS = [
  ['Resumo'],
  ['Extrato'],
  ['Carteira & Assinaturas', 'Contas & Cartões'],
  ['Carteira & Assinaturas', 'Assinaturas'],
  ['Plano & Metas', 'Planejamento'],
  ['Plano & Metas', 'Metas'],
];
export const EVENT_VIEWS = [['Visão Geral'], ['Cronograma'], ['Fornecedores'], ['Orçamento'], ['Convidados'], ['Dossiê']];

export async function openView(page, names) {
  for (const name of names) {
    // A tab can tell how many things there are in it.
    const tab = page.locator('[role=tab]:not(.stage-ghost *)').filter({ hasText: new RegExp(`^\\s*${name}\\s*\\d*\\s*$`) }).first();
    await tab.click();
    await page.waitForFunction((el) => el.getAttribute('aria-selected') === 'true', await tab.elementHandle());
  }
}
