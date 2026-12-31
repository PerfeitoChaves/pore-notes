// What a month leaves for the next one: balances, card debt, pauses and paid marks.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  addFinanceItems,
  collectUpcomingFinances,
  countTodayUnpaidFinances,
  getCardDebtOn,
  getOccurrencesForMonth,
  MAX_FINANCE_ITEMS,
  parseFinancesData,
  serializeFinancesData,
  setFinanceItemActive,
  summarizeAccounts,
  summarizeMonth,
  toggleOccurrencePaid,
  updateFinanceItem,
  type FinanceAccount,
  type FinanceItem,
  type FinancesData,
} from '../src/lib/finances.ts';
import {
  getAccountLedger,
  getActiveInvoiceForCard,
  getCreditCardInvoice,
  getDailyCashflowSeries,
  getYearlyProjection,
  parseStatementImport,
  recordInvoicePayment,
} from '../src/lib/financesAnalytics.ts';
import type { Note } from '../src/types/note.ts';

function item(overrides: Partial<FinanceItem>): FinanceItem {
  return {
    id: 'it',
    name: 'Item',
    amountCents: 100_00,
    kind: 'expense',
    cycle: 'once',
    category: 'outros',
    startDate: '2026-12-10',
    active: true,
    autoPay: false,
    paidDates: [],
    ...overrides,
  };
}

const bank: FinanceAccount = { id: 'bank', name: 'Banco', type: 'checking', balanceCents: 1000_00, balanceDate: '2026-12-01' };
const card: FinanceAccount = {
  id: 'card', name: 'Cartão', type: 'credit', balanceCents: 0, balanceDate: '2026-12-01',
  creditLimitCents: 5000_00, closingDay: 3, dueDay: 10,
};
const book = (accounts: FinanceAccount[], items: FinanceItem[]): FinancesData => ({ version: 1, currency: 'BRL', accounts, items });
const of = (data: FinancesData, id: string, year: number, month0: number, today: string) =>
  summarizeAccounts(data, year, month0, today).accounts.find((a) => a.account.id === id)!;

describe('account balances go from one month to the next', () => {
  const data = book([bank], [
    item({ id: 'sal', kind: 'income', category: 'salario', amountCents: 3000_00, startDate: '2026-12-05', accountId: 'bank', paidDates: ['2026-12-05'] }),
    item({ id: 'rent', amountCents: 1200_00, startDate: '2026-12-10', accountId: 'bank', paidDates: ['2026-12-10'] }),
    item({ id: 'food', amountCents: 300_00, startDate: '2027-01-02', accountId: 'bank', paidDates: ['2027-01-02'] }),
    item({ id: 'light', amountCents: 200_00, startDate: '2027-01-20', accountId: 'bank' }),
  ]);

  it('starts January with what December left', () => {
    assert.equal(of(data, 'bank', 2026, 11, '2026-12-31').currentBalanceCents, 2800_00);
    assert.equal(of(data, 'bank', 2027, 0, '2027-01-01').currentBalanceCents, 2500_00);
    const jan = of(data, 'bank', 2027, 0, '2027-01-05');
    assert.equal(jan.currentBalanceCents, 2500_00);
    assert.equal(jan.projectedBalanceCents, 2300_00);
    // The month's own columns still hold only the month.
    assert.equal(jan.monthOutflowCents, 500_00);
  });

  it('opens the statement and the cash flow with the same carried balance', () => {
    const ledger = getAccountLedger(data, 'bank', 2027, 0, '2027-01-05');
    assert.equal(ledger.openingCents, 2800_00);
    assert.equal(ledger.closingCents, 2300_00);
    const flow = getDailyCashflowSeries(data, 2027, 0, '2027-01-05');
    assert.equal(flow.startingBalanceCents, 2800_00);
    assert.equal(flow.endingBalanceCents, 2300_00);
  });

  it('counts from the day the balance was true, and backwards before it', () => {
    const typedToday = book([{ ...bank, balanceDate: '2026-12-20' }], data.items);
    // 1000 is what the bank showed on the 20th: December's earlier movements are already in it.
    assert.equal(of(typedToday, 'bank', 2026, 11, '2026-12-31').currentBalanceCents, 1000_00);
    assert.equal(of(typedToday, 'bank', 2027, 0, '2027-01-05').currentBalanceCents, 700_00);
    assert.equal(getAccountLedger(typedToday, 'bank', 2026, 11, '2026-12-31').openingCents, -800_00);
  });

  it('keeps the date through a save, and reads old accounts from the month they came out', () => {
    const saved = parseFinancesData(serializeFinancesData(book([{ ...bank, balanceDate: '2027-03-09' }], [])));
    assert.equal(saved.accounts![0].balanceDate, '2027-03-09');
    const { balanceDate: _gone, ...old } = bank;
    assert.equal(of(book([old], data.items), 'bank', 2027, 0, '2027-01-05').currentBalanceCents, 2500_00);
    const broken = parseFinancesData(JSON.stringify(book([{ ...bank, balanceDate: '0001-13-99' }], [])));
    assert.equal(broken.accounts![0].balanceDate, undefined);
  });

  it('still adds up more than two years later', () => {
    const later = book([bank], [item({ id: 'm', cycle: 'monthly', amountCents: 10_00, startDate: '2026-12-10', autoPay: true, accountId: 'bank' })]);
    assert.equal(of(later, 'bank', 2029, 11, '2029-12-31').currentBalanceCents, 1000_00 - 37 * 10_00);
  });

  it('projects the year from the end of this month, bills still to pay included', () => {
    const points = getYearlyProjection(data, 2027, 0, '2027-01-05', 3);
    assert.equal(points[0].cumulativeNetWorthCents, 2300_00);
    assert.equal(points[1].cumulativeNetWorthCents, 2300_00);
    // A month ahead starts where this one is expected to end.
    assert.equal(getDailyCashflowSeries(data, 2027, 1, '2027-01-05').startingBalanceCents, 2300_00);
  });
});

describe('what a card owes', () => {
  const buys = book([bank, card], [
    item({ id: 'a', amountCents: 400_00, startDate: '2026-12-02', accountId: 'card' }),
    item({ id: 'b', amountCents: 150_00, startDate: '2026-12-20', accountId: 'card' }),
  ]);

  it('does not forget December\'s purchases in January', () => {
    assert.equal(of(buys, 'card', 2026, 11, '2026-12-31').statementCents, 550_00);
    assert.equal(of(buys, 'card', 2027, 0, '2027-01-05').statementCents, 550_00);
    const sum = summarizeAccounts(buys, 2027, 0, '2027-01-05');
    assert.equal(sum.netWorthCents, 450_00);
  });

  it('shows last month\'s invoice while it is not paid, and takes a late payment', () => {
    const today = '2027-01-02';
    const late = getActiveInvoiceForCard(buys, card, today);
    assert.equal(late.invoiceMonthKey, '2026-12');
    assert.equal(late.status, 'overdue');
    const paid = recordInvoicePayment(buys, { cardAccountId: 'card', sourceAccountId: 'bank', amountCents: 400_00, date: today, billMonth: '2026-12' });
    assert.equal(getCreditCardInvoice(paid, card, 2026, 11, today).status, 'paid');
    assert.equal(getActiveInvoiceForCard(paid, card, today).invoiceMonthKey, '2027-01');
    // Paying the old invoice does not take from the new purchases.
    assert.equal(of(paid, 'card', 2027, 0, today).statementCents, 150_00);
    assert.equal(of(paid, 'bank', 2027, 0, today).currentBalanceCents, 600_00);
  });

  it('puts the opening amount in one invoice only', () => {
    const owing = { ...card, balanceCents: 90_00 };
    const data = book([bank, owing], buys.items);
    const at = (year: number, month0: number, today: string) => getCreditCardInvoice(data, owing, year, month0, today).openingBalanceCents;
    assert.equal(at(2026, 11, '2026-12-05'), 90_00);
    assert.equal(at(2027, 0, '2026-12-05'), 0);
    assert.equal(at(2027, 0, '2027-01-05'), 0);
    assert.equal(of(data, 'card', 2027, 0, '2027-01-05').statementCents, 640_00);
  });

  it('counts a plain transfer to the card once, and only when it was made', () => {
    const pay = item({ id: 'p', kind: 'transfer', category: 'transferencia', amountCents: 400_00, startDate: '2026-12-05', accountId: 'bank', toAccountId: 'card' });
    const today = '2026-12-06';
    const planned = book([bank, card], [...buys.items, pay]);
    assert.equal(getCreditCardInvoice(planned, card, 2026, 11, today).remainingCents, 400_00);
    const done = book([bank, card], [...buys.items, { ...pay, paidDates: ['2026-12-05'] }]);
    assert.equal(getCreditCardInvoice(done, card, 2026, 11, today).remainingCents, 0);
    assert.equal(getCreditCardInvoice(done, card, 2027, 0, today).remainingCents, 150_00);
  });

  it('takes a refund off the invoice', () => {
    const refund = item({ id: 'r', kind: 'income', category: 'outros', amountCents: 100_00, startDate: '2026-12-03', accountId: 'card', paidDates: ['2026-12-03'] });
    const data = book([bank, card], [...buys.items, refund]);
    assert.equal(getCreditCardInvoice(data, card, 2026, 11, '2026-12-06').remainingCents, 300_00);
    assert.equal(of(data, 'card', 2026, 11, '2026-12-31').statementCents, 450_00);
  });
});

describe('pausing', () => {
  const netflix = item({ id: 'nf', kind: 'subscription', cycle: 'monthly', amountCents: 50_00, startDate: '2026-09-15', autoPay: true });
  const dates = (data: FinancesData, year: number, month0: number, today: string) =>
    getOccurrencesForMonth(data, year, month0, today).map((o) => o.date);

  it('keeps the months already charged and stops the next ones', () => {
    const paused = parseFinancesData(serializeFinancesData(setFinanceItemActive(book([], [netflix]), 'nf', false, '2026-12-20')));
    assert.equal(paused.items[0].active, false);
    assert.deepEqual(dates(paused, 2026, 11, '2026-12-20'), ['2026-12-15']);
    assert.deepEqual(dates(paused, 2026, 9, '2026-12-20'), ['2026-10-15']);
    assert.deepEqual(dates(paused, 2027, 0, '2026-12-20'), []);
  });

  it('does not charge the paused months when it comes back', () => {
    let data = setFinanceItemActive(book([], [netflix]), 'nf', false, '2026-10-20');
    data = parseFinancesData(serializeFinancesData(setFinanceItemActive(data, 'nf', true, '2026-12-10')));
    assert.equal(data.items[0].active, true);
    const today = '2026-12-20';
    assert.deepEqual(dates(data, 2026, 9, today), ['2026-10-15']);
    assert.deepEqual(dates(data, 2026, 10, today), []);
    assert.deepEqual(dates(data, 2026, 11, today), ['2026-12-15']);
  });

  it('leaves items paused by an older version as they were', () => {
    const old = book([], [{ ...netflix, active: false, paidDates: ['2026-11-15'] }]);
    assert.deepEqual(dates(old, 2026, 10, '2026-12-20'), ['2026-11-15']);
    assert.deepEqual(dates(old, 2026, 9, '2026-12-20'), []);
  });
});

describe('editing an entry', () => {
  it('stays paid when its date changes', () => {
    const data = book([], [item({ id: 'x', startDate: '2026-12-10', paidDates: ['2026-12-10'] })]);
    const moved = updateFinanceItem(data, 'x', { startDate: '2026-12-12' }, '2026-12-20');
    const [occ] = getOccurrencesForMonth(moved, 2026, 11, '2026-12-20');
    assert.equal(occ.date, '2026-12-12');
    assert.equal(occ.paid, true);
    assert.deepEqual(moved.items[0].paidDates, ['2026-12-12']);
  });

  it('takes each month\'s mark and price to the new day', () => {
    const data = book([], [item({
      id: 'x', cycle: 'monthly', startDate: '2026-10-31', autoPay: true,
      paidDates: ['2026-12-31'], unpaidDates: ['2026-11-30'], amountOverrides: { '2026-11-30': 77_00 },
    })]);
    const [it2] = updateFinanceItem(data, 'x', { startDate: '2026-10-05' }, '2026-12-20').items;
    assert.deepEqual(it2.paidDates, ['2026-12-05']);
    assert.deepEqual(it2.unpaidDates, ['2026-11-05']);
    assert.deepEqual(it2.amountOverrides, { '2026-11-05': 77_00 });
  });

  it('changes nothing else when the date is the same', () => {
    const data = book([], [item({ id: 'x', paidDates: ['2026-12-10'] })]);
    const next = updateFinanceItem(data, 'x', { name: 'Novo' }, '2026-12-20').items[0];
    assert.equal(next.name, 'Novo');
    assert.deepEqual(next.paidDates, ['2026-12-10']);
  });
});

describe('a full page', () => {
  it('refuses new entries instead of dropping the oldest', () => {
    const many = Array.from({ length: MAX_FINANCE_ITEMS }, (_, i) => item({ id: `i${i}` }));
    const full = book([], many);
    const more = addFinanceItems(full, [item({ id: 'new' })]);
    assert.equal(more.added, 0);
    assert.equal(more.data.items.length, MAX_FINANCE_ITEMS);
    assert.equal(more.data.items.at(-1)!.id, `i${MAX_FINANCE_ITEMS - 1}`);
    const room = addFinanceItems(book([], many.slice(1)), [item({ id: 'n1' }), item({ id: 'n2' })]);
    assert.equal(room.added, 1);
    assert.equal(room.data.items[0].id, 'n1');
  });

  it('holds years of statements', () => {
    assert.ok(MAX_FINANCE_ITEMS >= 5000);
  });
});

describe('statement import', () => {
  it('reads dates with a time, two-digit years and dots', () => {
    const rows = parseStatementImport(
      'Data;Descrição;Valor\n2026-12-01 10:22;Mercado;-50,00\n02/12/26;Farmácia;-20,00\n03.12.2026;Padaria;-9,90\n2026-12-04T08:00:00;Uber;-15,00\n',
      [],
    );
    assert.deepEqual(rows.map((r) => r.date), ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04']);
  });
});

describe('the count on Meu Dia', () => {
  const note = (data: FinancesData): Note => ({
    id: 'n', title: 'Finanças', content: serializeFinancesData(data), pageType: 'finances',
    pinned: false, parentId: null, createdAt: 1, updatedAt: 1,
  });
  const both = (data: FinancesData, today: string) => [
    countTodayUnpaidFinances([note(data)], new Set(), today),
    collectUpcomingFinances([note(data)], new Set(), today).overdueCount + collectUpcomingFinances([note(data)], new Set(), today).todayCount,
  ];

  it('is the same on the button and on the page', () => {
    // The last days of December, seen on January 1st.
    assert.deepEqual(both(book([], [item({ startDate: '2026-12-29' })]), '2027-01-01'), [1, 1]);
    // The 5th, seen on the 20th.
    assert.deepEqual(both(book([], [item({ startDate: '2026-12-05' })]), '2026-12-20'), [1, 1]);
  });
});

describe('entries that name no account', () => {
  it('leave the month\'s line on the balance there really is', () => {
    // 1000 is what the bank shows today, with yesterday's market already out of it.
    const today = '2026-12-20';
    const data = book([{ ...bank, balanceDate: today }], [
      item({ id: 'm', amountCents: 50_00, startDate: '2026-12-19', paidDates: ['2026-12-19'] }),
      item({ id: 'l', amountCents: 200_00, startDate: '2026-12-28', accountId: 'bank' }),
    ]);
    const flow = getDailyCashflowSeries(data, 2026, 11, today);
    assert.equal(flow.points[19].cumulativeBalanceCents, 1000_00);
    assert.equal(flow.projectedMonthEndFreeCents, 800_00);
  });
});

describe('a card with no closing day', () => {
  it('is not overdue before its month ends', () => {
    const plain: FinanceAccount = { id: 'card', name: 'Cartão', type: 'credit', balanceCents: 0, balanceDate: '2026-12-15' };
    const data = book([plain], [item({ id: 'a', startDate: '2026-12-16', accountId: 'card' })]);
    assert.equal(getActiveInvoiceForCard(data, plain, '2026-12-20').status, 'open');
    assert.equal(of(data, 'card', 2026, 11, '2026-12-20').statementCents, 100_00);
    assert.equal(getActiveInvoiceForCard(data, plain, '2027-01-02').status, 'overdue');
  });

  it('starts with the invoice still to be paid when the card is added', () => {
    const late: FinanceAccount = { ...card, closingDay: 25, dueDay: 5, balanceDate: '2026-12-31', balanceCents: 30_00 };
    const data = book([late], [
      item({ id: 'old', startDate: '2026-11-10', accountId: 'card' }),
      item({ id: 'dec', startDate: '2026-12-10', accountId: 'card' }),
    ]);
    const inv = getActiveInvoiceForCard(data, late, '2026-12-31');
    assert.equal(inv.invoiceMonthKey, '2027-01');
    assert.equal(inv.remainingCents, 130_00);
    assert.equal(of(data, 'card', 2026, 11, '2026-12-31').statementCents, 130_00);
  });
});

describe('what is bought with a card', () => {
  const today = '2026-12-22';
  const data = book([bank, card], [
    item({ id: 'laptop', cycle: 'monthly', installments: 10, startDate: '2026-11-21', accountId: 'card' }),
    item({ id: 'now', startDate: today, accountId: 'card' }),
    item({ id: 'rent', cycle: 'monthly', startDate: '2026-12-12', accountId: 'bank' }),
  ]);
  const page = { id: 'n', title: 'Finanças', pageType: 'finances', content: serializeFinancesData(data) } as Note;
  const status = (d: FinancesData) => Object.fromEntries(getOccurrencesForMonth(d, 2026, 11, today).map((o) => [o.item.id, o.status]));

  it('is not late: the card has paid it, and its invoice is what has a date', () => {
    assert.deepEqual(status(data), { laptop: 'paid', now: 'paid', rent: 'overdue' });
    assert.equal(summarizeMonth(data, getOccurrencesForMonth(data, 2026, 11, today)).overdueCount, 1);
    assert.equal(countTodayUnpaidFinances([page], new Set(), today), 1);
    assert.equal(collectUpcomingFinances([page], new Set(), today).overdueCount, 1);
    // The next ones are still to come, and what is owed on the card is the same.
    assert.equal(getOccurrencesForMonth(data, 2027, 0, today).find((o) => o.item.id === 'laptop')!.status, 'upcoming');
    assert.equal(getCardDebtOn(data, card, today, today), 300_00);
  });

  it('can still be marked by hand, and back', () => {
    const off = toggleOccurrencePaid(data, 'laptop', '2026-12-21', today);
    assert.equal(status(off).laptop, 'overdue');
    assert.deepEqual(toggleOccurrencePaid(off, 'laptop', '2026-12-21', today).items[0], { ...data.items[0], unpaidDates: undefined });
  });
});
