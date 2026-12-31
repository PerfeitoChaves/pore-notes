import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  contributeToGoal,
  deleteGoalEntry,
  getOccurrencesForMonth,
  markOverduePaidInMonth,
  parseFinancesData,
  serializeFinancesData,
  setOccurrenceAmountOverride,
  summarizeAccounts,
  summarizeMonth,
  type FinanceItem,
  type FinancesData,
} from '../src/lib/finances.ts';
import {
  buildItemsFromImport,
  getAccountLedger,
  getAverageCategorySpend,
  getBudgetRule503020,
  getCreditCardInvoice,
  getDailyCashflowSeries,
  getMonthComparison,
  getSmartInsights,
  getSubscriptionRadar,
  getYearlyProjection,
  parseStatementImport,
  recordInvoicePayment,
} from '../src/lib/financesAnalytics.ts';

function makeItem(overrides: Partial<FinanceItem> = {}): FinanceItem {
  return {
    id: 'it_1',
    name: 'Item',
    amountCents: 100_00,
    kind: 'expense',
    cycle: 'monthly',
    category: 'outros',
    startDate: '2026-12-10',
    active: true,
    autoPay: false,
    paidDates: [],
    ...overrides,
  };
}

describe('finances v2 core: transfers, amountOverrides, goal history, and batch pay', () => {
  it('moves balances across both transfer legs without distorting income/expense totals', () => {
    const today = '2026-12-27';
    const data: FinancesData = {
      version: 1,
      currency: 'BRL',
      accounts: [
        { id: 'cc', name: 'Conta Corrente', type: 'checking', balanceCents: 5000_00 },
        { id: 'res', name: 'Reserva CDB', type: 'savings', balanceCents: 2000_00 },
      ],
      items: [
        makeItem({
          id: 'tr_1',
          name: 'Aporte Reserva',
          kind: 'transfer',
          cycle: 'once',
          category: 'transferencia',
          amountCents: 1500_00,
          startDate: '2026-12-15',
          accountId: 'cc',
          toAccountId: 'res',
          paidDates: ['2026-12-15'],
        }),
      ],
    };

    const occs = getOccurrencesForMonth(data, 2026, 11, today);
    const sum = summarizeMonth(data, occs);
    assert.equal(sum.incomeTotalCents, 0);
    assert.equal(sum.totalCents, 0);
    assert.equal(sum.transferTotalCents, 1500_00);

    const portfolio = summarizeAccounts(data, 2026, 11, today);
    const cc = portfolio.accounts.find((a) => a.account.id === 'cc')!;
    const res = portfolio.accounts.find((a) => a.account.id === 'res')!;
    assert.equal(cc.currentBalanceCents, 3500_00);
    assert.equal(res.currentBalanceCents, 3500_00);
    assert.equal(portfolio.netWorthCents, 7000_00);

    const ledger = getAccountLedger(data, 'cc', 2026, 11, today);
    assert.equal(ledger.rows.length, 1);
    assert.equal(ledger.rows[0].counterparty, 'Reserva CDB');
    assert.equal(ledger.closingCents, 3500_00);
  });

  it('overrides a single occurrence date amount without changing other months', () => {
    const today = '2026-12-27';
    let data: FinancesData = {
      version: 1,
      currency: 'BRL',
      items: [
        makeItem({ id: 'luz', name: 'Energia', amountCents: 180_00, startDate: '2026-10-10' }),
      ],
    };

    data = setOccurrenceAmountOverride(data, 'luz', '2026-12-10', 265_50);
    const roundTrip = parseFinancesData(serializeFinancesData(data));

    const nov = getOccurrencesForMonth(roundTrip, 2026, 10, today);
    const dec = getOccurrencesForMonth(roundTrip, 2026, 11, today);
    const jan = getOccurrencesForMonth(roundTrip, 2027, 0, today);

    assert.equal(nov[0].amountCents, 180_00);
    assert.equal(nov[0].overridden, undefined);
    assert.equal(dec[0].amountCents, 265_50);
    assert.equal(dec[0].overridden, true);
    assert.equal(jan[0].amountCents, 180_00);

    // Clearing override reverts cleanly
    const cleared = setOccurrenceAmountOverride(roundTrip, 'luz', '2026-12-10', null);
    assert.equal(getOccurrencesForMonth(cleared, 2026, 11, today)[0].amountCents, 180_00);
  });

  it('tracks goal history entries with reversal and marks overdue bills paid in batch', () => {
    const today = '2026-12-27';
    let data: FinancesData = {
      version: 1,
      currency: 'BRL',
      accounts: [{ id: 'cc', name: 'Nubank', type: 'checking', balanceCents: 1000_00 }],
      goals: [{ id: 'g1', name: 'Viagem', targetCents: 5000_00, currentCents: 0 }],
      items: [
        makeItem({ id: 'a1', name: 'Água', startDate: '2026-12-05' }),
        makeItem({ id: 'a2', name: 'Gás', startDate: '2026-12-12' }),
        makeItem({ id: 'a3', name: 'Futuro', startDate: '2026-12-30' }),
      ],
    };

    data = contributeToGoal(data, 'g1', 500_00, { date: today, note: '13º', accountId: 'cc' });
    assert.equal(data.goals![0].history?.length, 1);
    assert.equal(data.goals![0].history![0].note, '13º');
    const entryId = data.goals![0].history![0].id;

    data = deleteGoalEntry(data, 'g1', entryId, true);
    assert.equal(data.goals![0].currentCents, 0);
    assert.equal(data.goals![0].history, undefined);

    const paidBatch = markOverduePaidInMonth(data, 2026, 11, today);
    assert.equal(paidBatch.count, 2);
    const occs = getOccurrencesForMonth(paidBatch.data, 2026, 11, today);
    assert.equal(occs.filter((o) => o.paid).length, 2);
    assert.equal(occs.find((o) => o.item.id === 'a3')!.paid, false);
  });
});

describe('credit card billing cycle engine', () => {
  it('groups charges into real closing/due cycle and marks invoice paid after payment transfer', () => {
    const today = '2026-12-06';
    let data: FinancesData = {
      version: 1,
      currency: 'BRL',
      accounts: [
        { id: 'bank', name: 'Conta Inter', type: 'checking', balanceCents: 5000_00 },
        {
          id: 'card',
          name: 'Nubank',
          type: 'credit',
          balanceCents: 0,
          creditLimitCents: 4000_00,
          closingDay: 3,
          dueDay: 10,
        },
      ],
      items: [
        // Falls in Dec invoice (period 2026-11-04 .. 2026-12-03)
        makeItem({ id: 'c1', name: 'iFood Nov', cycle: 'once', amountCents: 200_00, startDate: '2026-11-20', accountId: 'card' }),
        makeItem({ id: 'c2', name: 'Spotify Dez', cycle: 'once', amountCents: 50_00, startDate: '2026-12-02', accountId: 'card' }),
        // Falls AFTER Dec 3 closing -> belongs to Jan invoice!
        makeItem({ id: 'c3', name: 'Mercado Dez', cycle: 'once', amountCents: 300_00, startDate: '2026-12-05', accountId: 'card' }),
      ],
    };

    const decInv = getCreditCardInvoice(data, data.accounts![1], 2026, 11, today);
    assert.equal(decInv.periodStart, '2026-11-04');
    assert.equal(decInv.periodEnd, '2026-12-03');
    assert.equal(decInv.dueDate, '2026-12-10');
    assert.equal(decInv.totalChargesCents, 250_00);
    assert.equal(decInv.status, 'closed');

    const janInv = getCreditCardInvoice(data, data.accounts![1], 2027, 0, today);
    assert.equal(janInv.totalChargesCents, 300_00);
    assert.equal(janInv.status, 'open');

    // Pay the December invoice
    data = recordInvoicePayment(data, {
      cardAccountId: 'card',
      sourceAccountId: 'bank',
      amountCents: 250_00,
      date: '2026-12-06',
      billMonth: '2026-12',
    });

    const decAfter = getCreditCardInvoice(data, data.accounts![1], 2026, 11, today);
    assert.equal(decAfter.totalPaymentsCents, 250_00);
    assert.equal(decAfter.remainingCents, 0);
    assert.equal(decAfter.status, 'paid');

    // Checking account balance reflects the invoice payment transfer
    const bankLedger = getAccountLedger(data, 'bank', 2026, 11, today);
    assert.equal(bankLedger.closingCents, 4750_00);
  });
});

describe('analytics: MoM comparison, daily cashflow, 50/30/20, 12m projection, radar, insights', () => {
  it('computes comparison, cashflow dip, 50/30/20, 12m relief, radar, and insights', () => {
    const today = '2026-12-15';
    const data: FinancesData = {
      version: 1,
      currency: 'BRL',
      categoryBudgets: { alimentacao: 400_00 },
      accounts: [{ id: 'cc', name: 'Banco', type: 'checking', balanceCents: 500_00 }],
      items: [
        makeItem({ id: 'sal', name: 'Salário', kind: 'income', category: 'salario', amountCents: 5000_00, startDate: '2026-11-25' }),
        makeItem({ id: 'rent', name: 'Aluguel', category: 'moradia', amountCents: 2000_00, startDate: '2026-11-10', autoPay: true }),
        makeItem({ id: 'food', name: 'iFood', category: 'alimentacao', amountCents: 600_00, startDate: '2026-12-05', cycle: 'once' }),
        makeItem({ id: 'inst', name: 'Notebook', category: 'software', amountCents: 400_00, startDate: '2026-11-18', installments: 3 }),
        makeItem({ id: 'yr', name: 'Domínio', kind: 'subscription', category: 'software', cycle: 'yearly', amountCents: 120_00, startDate: '2025-12-28' }),
      ],
    };

    const mom = getMonthComparison(data, 2026, 11, today);
    assert.ok(mom.expense.diffCents > 0);
    assert.equal(mom.prevLabel, 'novembro');

    const cf = getDailyCashflowSeries(data, 2026, 11, today);
    assert.equal(cf.points.length, 31);
    // Before salary on day 25, cumulative dips below zero (500 - 2000 - 600 - 400)
    assert.ok(cf.lowestPoint && cf.lowestPoint.cumulativeBalanceCents < 0);
    assert.ok(cf.safeToSpendPerDayCents !== null && cf.safeToSpendPerDayCents > 0);

    const decOccs = getOccurrencesForMonth(data, 2026, 11, today);
    const rule = getBudgetRule503020(data, decOccs);
    assert.equal(rule.incomeBaseCents, 5000_00);
    assert.equal(rule.buckets.length, 3);

    const avg = getAverageCategorySpend(data, 2026, 11, today, 3);
    assert.equal(avg.moradia, 2000_00);

    const proj = getYearlyProjection(data, 2026, 11, today, 6);
    assert.equal(proj.length, 6);
    // 3rd installment of Notebook finishes in Jan 2027 (index 1)
    assert.equal(proj[1].reliefCents, 400_00);

    const radar = getSubscriptionRadar(data, today, 30);
    assert.equal(radar.upcomingNonMonthlyRenewals.length, 1);
    assert.equal(radar.upcomingNonMonthlyRenewals[0].item.name, 'Domínio');

    const insights = getSmartInsights(data, 2026, 11, today);
    assert.ok(insights.length >= 2);
    assert.ok(insights.some((i) => i.id.startsWith('budget-over-')));
  });
});

describe('statement import parser (CSV & OFX)', () => {
  it('parses Brazilian semicolon CSV with merchant auto-categorization and duplicate check', () => {
    const existing = [
      makeItem({ id: 'e1', name: 'Spotify', amountCents: 21_90, startDate: '2026-12-10', paidDates: ['2026-12-10'] }),
    ];
    const csv = [
      'Data;Descrição;Valor',
      '10/12/2026;Spotify;-21,90',
      '12/12/2026;iFood Restaurante;-64,50',
      '13/12/2026;Apple TV+;-21,90',
      '14/12/2026;Netflix;-44,90',
      '05/12/2026;Salário Empresa;7.500,00',
    ].join('\n');

    const rows = parseStatementImport(csv, existing);
    assert.equal(rows.length, 5);
    assert.equal(rows[0].possibleDuplicate, true);
    assert.equal(rows[0].selected, false);
    assert.equal(rows[0].detectedBrandId, 'spotify');
    assert.equal(rows[1].category, 'alimentacao');
    assert.equal(rows[1].kind, 'expense');
    assert.equal(rows[1].amountCents, 64_50);
    assert.equal(rows[1].detectedBrandId, 'ifood');
    assert.equal(rows[2].detectedBrandId, 'appletv');
    assert.equal(rows[2].category, 'streaming');
    assert.equal(rows[3].detectedBrandId, 'netflix');
    assert.equal(rows[4].category, 'salario');
    assert.equal(rows[4].kind, 'income');
    assert.equal(rows[4].amountCents, 7500_00);

    const built = buildItemsFromImport(rows, 'acc_1', true);
    assert.equal(built.length, 4); // skips probable duplicate
    const appleItem = built.find((i) => i.name.includes('Apple TV+'));
    assert.ok(appleItem);
    assert.equal(appleItem.icon, 'appletv');
    assert.equal(appleItem.color, '#111114');
    const netflixItem = built.find((i) => i.name === 'Netflix');
    assert.ok(netflixItem);
    assert.equal(netflixItem.icon, 'netflix');
    assert.equal(netflixItem.color, '#E50914');
  });

  it('parses OFX STMTTRN blocks cleanly', () => {
    const ofx = `
<OFX>
  <STMTTRN>
    <TRNTYPE>DEBIT
    <DTPOSTED>20261214120000[-3:BRT]
    <TRNAMT>-89.90
    <MEMO>Uber Viagem
  </STMTTRN>
  <STMTTRN>
    <TRNTYPE>CREDIT
    <DTPOSTED>20261215
    <TRNAMT>1200.00
    <NAME>Freelance Design
  </STMTTRN>
</OFX>`;
    const rows = parseStatementImport(ofx, []);
    assert.equal(rows.length, 2);
    assert.equal(rows[0].date, '2026-12-14');
    assert.equal(rows[0].category, 'transporte');
    assert.equal(rows[0].kind, 'expense');
    assert.equal(rows[0].detectedBrandId, 'uber');
    assert.equal(rows[1].date, '2026-12-15');
    assert.equal(rows[1].category, 'freelance');
    assert.equal(rows[1].kind, 'income');
  });
});
