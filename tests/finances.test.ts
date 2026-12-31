import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { describe, it } from 'node:test';
import {
  FINANCE_BANK_BRANDS,
  FINANCE_BRANDS,
  FINANCE_CARD_PRESETS,
  collectUpcomingFinances,
  contributeToGoal,
  countTodayUnpaidFinances,
  createDefaultFinancesData,
  duplicateFinanceItem,
  exportFinancesToCsv,
  exportFinancesToMarkdown,
  formatMoney,
  formatMoneyParts,
  getBreakdownByKind,
  getFinanceBrandImagePath,
  getFinancesExcerpt,
  getFinancesSearchText,
  getGoalProgress,
  getInstallmentProgress,
  getMonthlyTrend,
  getNextOccurrenceDate,
  getOccurrencesForMonth,
  matchFinanceBankBrand,
  matchFinanceBrandByName,
  parseFinancesData,
  parseMoneyInputToCents,
  parseSignedMoneyInputToCents,
  resolveFinanceBrand,
  resolveFinanceCardArt,
  serializeFinancesData,
  setCategoryBudget,
  summarizeAccounts,
  summarizeMonth,
  toggleFinanceItemActive,
  toggleFinanceOccurrencePaidInContent,
  toggleOccurrencePaid,
  type FinanceItem,
  type FinancesData,
} from '../src/lib/finances.ts';
import { SYSTEM_MEDIA_LIBRARY_NOTE_ID } from '../src/lib/mediaLibrary.ts';
import type { Note } from '../src/types/note.ts';

function makeItem(overrides: Partial<FinanceItem> = {}): FinanceItem {
  return {
    id: 'item_1',
    name: 'Netflix',
    amountCents: 4490,
    kind: 'subscription',
    cycle: 'monthly',
    category: 'streaming',
    startDate: '2026-01-10',
    active: true,
    autoPay: true,
    paidDates: [],
    ...overrides,
  };
}

function makeNote(overrides: Partial<Note> = {}): Note {
  return {
    id: 'note_fin_1',
    title: 'Minhas Assinaturas',
    content: serializeFinancesData(createDefaultFinancesData()),
    pageType: 'finances',
    folderId: null,
    parentId: null,
    pinned: false,
    archived: false,
    createdAt: 1700000000000,
    updatedAt: 1700000000000,
    ...overrides,
  };
}

describe('finances money formatting and parsing', () => {
  it('formats BRL, USD, and EUR parts cleanly', () => {
    const brl = formatMoneyParts(124990, 'BRL');
    assert.equal(brl.symbol, 'R$');
    assert.equal(brl.whole, '1.249');
    assert.equal(brl.decimal, ',90');
    assert.equal(brl.formatted, 'R$\u00a01.249,90');

    const usd = formatMoneyParts(3198, 'USD');
    assert.equal(usd.symbol, '$');
    assert.equal(usd.whole, '31');
    assert.equal(usd.decimal, '.98');
    assert.equal(usd.formatted, '$31.98');

    assert.equal(formatMoney(500, 'EUR'), '€\u00a05,00');
    assert.equal(formatMoney(0, 'BRL'), 'R$\u00a00,00');
  });

  it('parses pt-BR and en-US currency inputs into exact integer cents', () => {
    assert.equal(parseMoneyInputToCents('31,98'), 3198);
    assert.equal(parseMoneyInputToCents('31.98'), 3198);
    assert.equal(parseMoneyInputToCents('R$ 1.250,50'), 125050);
    assert.equal(parseMoneyInputToCents('$1,250.50'), 125050);
    assert.equal(parseMoneyInputToCents('50'), 5000);
    assert.equal(parseMoneyInputToCents(''), 0);
    assert.equal(parseMoneyInputToCents('abc'), 0);
  });
});

describe('finances recurrence and installment engine', () => {
  it('clamps monthly billing day on short months and leap years', () => {
    const data: FinancesData = {
      version: 1,
      currency: 'BRL',
      items: [makeItem({ id: 'rent', name: 'Aluguel', startDate: '2026-01-31' })],
    };

    const feb2026 = getOccurrencesForMonth(data, 2026, 1, '2026-02-01');
    assert.equal(feb2026.length, 1);
    assert.equal(feb2026[0].date, '2026-02-28');

    const apr2026 = getOccurrencesForMonth(data, 2026, 3, '2026-04-01');
    assert.equal(apr2026[0].date, '2026-04-30');

    const feb2028 = getOccurrencesForMonth(data, 2028, 1, '2028-02-01');
    assert.equal(feb2028[0].date, '2028-02-29');
  });

  it('handles yearly, quarterly, semiannual, weekly, and one-off cycles accurately', () => {
    const data: FinancesData = {
      version: 1,
      currency: 'BRL',
      items: [
        makeItem({ id: 'yr', name: 'Domínio', cycle: 'yearly', startDate: '2025-12-05' }),
        makeItem({ id: 'qt', name: 'Trimestral', cycle: 'quarterly', startDate: '2026-03-10' }),
        makeItem({ id: 'sm', name: 'Semestral', cycle: 'semiannual', startDate: '2026-06-12' }),
        makeItem({ id: 'wk', name: 'Feira', cycle: 'weekly', startDate: '2026-12-03', autoPay: false }),
        makeItem({ id: 'one', name: 'Teclado', kind: 'expense', cycle: 'once', startDate: '2026-12-18', autoPay: false }),
      ],
    };

    const dec = getOccurrencesForMonth(data, 2026, 11, '2026-12-15');
    const byId = (id: string) => dec.filter((o) => o.item.id === id);

    assert.equal(byId('yr').length, 1);
    assert.equal(byId('yr')[0].date, '2026-12-05');
    assert.equal(byId('qt').length, 1);
    assert.equal(byId('qt')[0].date, '2026-12-10');
    assert.equal(byId('sm').length, 1);
    assert.equal(byId('sm')[0].date, '2026-12-12');
    // Dec 2026 Thursdays: 3, 10, 17, 24, 31
    assert.deepEqual(
      byId('wk').map((o) => o.date),
      ['2026-12-03', '2026-12-10', '2026-12-17', '2026-12-24', '2026-12-31'],
    );
    assert.equal(byId('one').length, 1);

    // Next month: yearly, quarterly, semiannual, and one-off should not fire in Jan 2027
    const jan = getOccurrencesForMonth(data, 2027, 0, '2027-01-01');
    assert.equal(jan.filter((o) => o.item.id === 'yr').length, 0);
    assert.equal(jan.filter((o) => o.item.id === 'qt').length, 0);
    assert.equal(jan.filter((o) => o.item.id === 'sm').length, 0);
    assert.equal(jan.filter((o) => o.item.id === 'one').length, 0);
  });

  it('tracks multi-month installments (1/N..N/N) and stops after the final installment', () => {
    const data: FinancesData = {
      version: 1,
      currency: 'BRL',
      items: [
        makeItem({
          id: 'notebook',
          name: 'Notebook',
          kind: 'expense',
          cycle: 'monthly',
          amountCents: 45000,
          startDate: '2026-10-15',
          installments: 3,
          autoPay: false,
        }),
      ],
    };

    const oct = getOccurrencesForMonth(data, 2026, 9, '2026-10-01');
    assert.equal(oct[0].installmentIndex, 1);
    assert.equal(oct[0].installmentTotal, 3);

    const dec = getOccurrencesForMonth(data, 2026, 11, '2026-12-01');
    assert.equal(dec[0].installmentIndex, 3);
    assert.equal(dec[0].installmentTotal, 3);

    const jan = getOccurrencesForMonth(data, 2027, 0, '2027-01-01');
    assert.equal(jan.length, 0);
  });

  it('stops generating future occurrences for paused items while preserving paid history', () => {
    const data: FinancesData = {
      version: 1,
      currency: 'BRL',
      items: [
        makeItem({
          id: 'paused',
          name: 'HBO',
          active: false,
          startDate: '2026-01-10',
          paidDates: ['2026-11-10'],
        }),
      ],
    };

    const nov = getOccurrencesForMonth(data, 2026, 10, '2026-12-26');
    assert.equal(nov.length, 1);
    assert.equal(nov[0].paid, true);

    const dec = getOccurrencesForMonth(data, 2026, 11, '2026-12-26');
    assert.equal(dec.length, 0);
    assert.equal(getNextOccurrenceDate(data.items[0], '2026-12-26'), null);
  });
});

describe('paid toggles, summaries, and Meu Dia aggregation', () => {
  it('reversibly toggles both auto-paid past dates and manual future dates', () => {
    const today = '2026-12-26';
    let data: FinancesData = {
      version: 1,
      currency: 'USD',
      monthlyBudgetCents: 10000,
      items: [
        makeItem({ id: 'past', name: 'Notion', amountCents: 1000, startDate: '2026-01-02', autoPay: true }),
        makeItem({ id: 'future', name: 'Netflix', amountCents: 1599, startDate: '2026-01-28', autoPay: true }),
      ],
    };

    let occs = getOccurrencesForMonth(data, 2026, 11, today);
    assert.equal(occs[0].paid, true);
    assert.equal(occs[0].status, 'paid');
    assert.equal(occs[1].paid, false);
    assert.equal(occs[1].status, 'upcoming');

    const initialSummary = summarizeMonth(data, occs);
    assert.equal(initialSummary.totalCents, 2599);
    assert.equal(initialSummary.paidCents, 1000);
    assert.equal(initialSummary.remainingCents, 1599);
    assert.equal(initialSummary.budgetPercent, 26);

    // Unmark auto-paid past date -> becomes overdue
    data = toggleOccurrencePaid(data, 'past', '2026-12-02', today);
    occs = getOccurrencesForMonth(data, 2026, 11, today);
    assert.equal(occs[0].paid, false);
    assert.equal(occs[0].status, 'overdue');

    // Mark it paid again -> restores paid status cleanly
    data = toggleOccurrencePaid(data, 'past', '2026-12-02', today);
    occs = getOccurrencesForMonth(data, 2026, 11, today);
    assert.equal(occs[0].paid, true);

    // Mark future date paid early via content helper
    const rawUpdated = toggleFinanceOccurrencePaidInContent(
      serializeFinancesData(data),
      'future',
      '2026-12-28',
      today,
    );
    const reparsed = parseFinancesData(rawUpdated);
    const updatedOccs = getOccurrencesForMonth(reparsed, 2026, 11, today);
    assert.equal(updatedOccs[1].paid, true);
    assert.equal(summarizeMonth(reparsed, updatedOccs).remainingCents, 0);
  });

  it('respects PIN lock, archive, and trash in Meu Dia collectors', () => {
    const today = '2026-12-26';
    const openData: FinancesData = {
      version: 1,
      currency: 'BRL',
      items: [
        makeItem({ id: 'due_today', name: 'Spotify', amountCents: 2190, startDate: '2026-12-26', autoPay: false }),
        makeItem({ id: 'due_soon', name: 'Netflix', amountCents: 4490, startDate: '2026-12-28', autoPay: true }),
      ],
    };
    const lockedData: FinancesData = {
      version: 1,
      currency: 'BRL',
      items: [
        makeItem({ id: 'secret', name: 'Cofre', amountCents: 9900, startDate: '2026-12-26', autoPay: false }),
      ],
    };

    const notes: Note[] = [
      makeNote({ id: 'open', content: serializeFinancesData(openData) }),
      makeNote({
        id: 'locked',
        content: serializeFinancesData(lockedData),
        lock: { v: 'aes-gcm', salt: 's', iv: 'i', ciphertext: 'c' },
      }),
      makeNote({ id: 'archived', archived: true, content: serializeFinancesData(lockedData) }),
      makeNote({ id: 'trashed', trashedAt: Date.now(), content: serializeFinancesData(lockedData) }),
    ];

    const overviewLocked = collectUpcomingFinances(notes, new Set(), today, 7);
    assert.equal(overviewLocked.pageCount, 1);
    assert.equal(overviewLocked.entries.length, 2);
    assert.equal(overviewLocked.remainingByCurrency.BRL, 6680);
    assert.equal(countTodayUnpaidFinances(notes, new Set(), today), 1);

    // Unlocking reveals the locked page
    const overviewUnlocked = collectUpcomingFinances(notes, new Set(['locked']), today, 7);
    assert.equal(overviewUnlocked.pageCount, 2);
    assert.equal(overviewUnlocked.entries.length, 3);
    assert.equal(countTodayUnpaidFinances(notes, new Set(['locked']), today), 2);
  });
});

describe('defensive parsing, search text, excerpt, and markdown export', () => {
  it('safely handles malformed JSON and invalid fields', () => {
    assert.deepEqual(parseFinancesData('not-json{').items, []);
    assert.deepEqual(parseFinancesData('[]').items, []);

    const parsed = parseFinancesData(
      JSON.stringify({
        version: 1,
        currency: 'XYZ',
        monthlyBudgetCents: -50,
        items: [
          {
            id: 'dup',
            name: '  Academia  ',
            amountCents: -100,
            kind: 'invalid',
            cycle: 'bogus',
            category: 'unknown',
            startDate: '9999-99-99',
            color: 'javascript:alert(1)',
            installments: 1,
            paidDates: ['2026-12-01', 'bad-date', '2026-12-01'],
          },
          { id: 'dup', name: 'Outro', amountCents: 1990 },
        ],
      }),
    );

    assert.equal(parsed.currency, 'BRL');
    assert.equal(parsed.monthlyBudgetCents, undefined);
    assert.equal(parsed.items.length, 2);
    assert.equal(parsed.items[0].amountCents, 0);
    assert.equal(parsed.items[0].color, undefined);
    assert.equal(parsed.items[0].installments, undefined);
    assert.deepEqual(parsed.items[0].paidDates, ['2026-12-01']);
    assert.notEqual(parsed.items[0].id, parsed.items[1].id);
  });

  it('produces readable excerpt, searchable text, and markdown export', () => {
    const raw = serializeFinancesData({
      version: 1,
      currency: 'BRL',
      monthlyBudgetCents: 50000,
      items: [
        makeItem({
          id: 'nf',
          name: 'Netflix',
          amountCents: 4490,
          startDate: '2026-12-28',
          paymentMethod: 'Nubank',
          notes: 'Plano 4K',
        }),
      ],
    });

    const excerpt = getFinancesExcerpt(raw, '2026-12-26');
    assert.match(excerpt, /R\$\u00a044,90 restante/);

    const searchText = getFinancesSearchText(raw);
    assert.match(searchText, /Netflix/);
    assert.match(searchText, /Nubank/);
    assert.match(searchText, /Plano 4K/);

    const md = exportFinancesToMarkdown(raw, '2026-12-26');
    assert.match(md, /## Resumo — Dezembro 2026/);
    assert.match(md, /Orçamento mensal/);
    // Out of the app, the sums have a space like any other.
    assert.match(md, /Restante a pagar:\*\* R\$ \d/);
    assert.doesNotMatch(md, /\u00a0/);
    assert.match(md, /\*\*Netflix\*\*/);
  });
});

describe('analytics, installment progress, catalog mutations, and safe CSV export', () => {
  it('computes 6-month trend window and installment payoff schedule', () => {
    const today = '2026-12-26';
    const data: FinancesData = {
      version: 1,
      currency: 'BRL',
      items: [
        makeItem({ id: 'sub', name: 'Spotify', amountCents: 2190, startDate: '2026-09-10', autoPay: true }),
        makeItem({
          id: 'inst',
          name: 'Fone',
          kind: 'expense',
          cycle: 'monthly',
          amountCents: 10000,
          startDate: '2026-11-15',
          installments: 3,
          autoPay: false,
          paidDates: ['2026-11-15'],
        }),
      ],
    };

    const trend = getMonthlyTrend(data, 2026, 11, today, 3, 2);
    assert.equal(trend.length, 6);
    // Sep, Oct, Nov, Dec, Jan, Feb
    assert.deepEqual(
      trend.map((t) => t.key),
      ['2026-09', '2026-10', '2026-11', '2026-12', '2027-01', '2027-02'],
    );
    // Feb 2027 only has Spotify after 3-month installment finishes in Jan 2027
    assert.equal(trend[3].totalCents, 12190);
    assert.equal(trend[4].totalCents, 12190);
    assert.equal(trend[5].totalCents, 2190);

    const progress = getInstallmentProgress(data.items[1], today);
    assert.ok(progress);
    assert.equal(progress.paidCount, 1);
    assert.equal(progress.remainingCount, 2);
    assert.equal(progress.remainingCents, 20000);
    assert.equal(progress.payoffDate, '2027-01-15');
  });

  it('breaks down occurrences by kind and supports duplicate/pause mutations', () => {
    const data: FinancesData = {
      version: 1,
      currency: 'BRL',
      items: [
        makeItem({ id: 's1', name: 'Netflix', kind: 'subscription', cycle: 'monthly', amountCents: 4490, startDate: '2026-12-05' }),
        makeItem({ id: 'i1', name: 'Monitor', kind: 'expense', cycle: 'monthly', installments: 4, amountCents: 25000, startDate: '2026-12-10' }),
        makeItem({ id: 'r1', name: 'Internet', kind: 'expense', cycle: 'monthly', amountCents: 11990, startDate: '2026-12-12' }),
        makeItem({ id: 'o1', name: 'Livro', kind: 'expense', cycle: 'once', amountCents: 6500, startDate: '2026-12-20' }),
      ],
    };

    const occs = getOccurrencesForMonth(data, 2026, 11, '2026-12-26');
    const breakdown = getBreakdownByKind(occs);
    assert.equal(breakdown.subscriptionsCents, 4490);
    assert.equal(breakdown.installmentsCents, 25000);
    assert.equal(breakdown.recurringExpensesCents, 11990);
    assert.equal(breakdown.oneOffCents, 6500);

    const toggled = toggleFinanceItemActive(data, 's1');
    assert.equal(toggled.items[0].active, false);

    const duped = duplicateFinanceItem(data, 's1');
    assert.equal(duped.items.length, 5);
    assert.equal(duped.items[1].name, 'Netflix (cópia)');
    assert.notEqual(duped.items[1].id, 's1');
  });

  it('exports UTF-8 BOM CSV and neutralizes spreadsheet formula injection', () => {
    const data: FinancesData = {
      version: 1,
      currency: 'BRL',
      items: [
        makeItem({
          id: 'evil',
          name: '=HYPERLINK("http://evil.example","Click")',
          amountCents: 1990,
          startDate: '2026-12-28',
          notes: '+cmd|calc',
        }),
      ],
    };

    const csv = exportFinancesToCsv(data, 2026, 11, '2026-12-26');
    assert.ok(csv.startsWith('\uFEFFData,Nome,'));
    assert.match(csv, /'=HYPERLINK/);
    assert.match(csv, /'\+cmd\|calc/);
  });
});

describe('financial control center: income, accounts, goals, and category budgets', () => {
  it('computes cash-flow, net balance, and savings rate while excluding income from unpaid bills', () => {
    const today = '2026-12-26';
    const data: FinancesData = {
      version: 1,
      currency: 'BRL',
      items: [
        makeItem({
          id: 'sal',
          name: 'Salário',
          kind: 'income',
          category: 'salario',
          amountCents: 10000_00,
          startDate: '2026-12-05',
          autoPay: true,
        }),
        makeItem({
          id: 'freela',
          name: 'Freela App',
          kind: 'income',
          category: 'freelance',
          amountCents: 2000_00,
          startDate: '2026-12-26',
          autoPay: false,
        }),
        makeItem({
          id: 'aluguel',
          name: 'Aluguel',
          kind: 'expense',
          category: 'moradia',
          amountCents: 3000_00,
          startDate: '2026-12-10',
          autoPay: true,
        }),
        makeItem({
          id: 'net',
          name: 'Internet',
          kind: 'subscription',
          category: 'servicos',
          amountCents: 600_00,
          startDate: '2026-12-26',
          autoPay: false,
        }),
      ],
    };

    const occs = getOccurrencesForMonth(data, 2026, 11, today);
    const summary = summarizeMonth(data, occs);

    assert.equal(summary.incomeTotalCents, 12000_00);
    assert.equal(summary.incomeReceivedCents, 10000_00);
    assert.equal(summary.incomePendingCents, 2000_00);
    assert.equal(summary.incomeCount, 2);
    assert.equal(summary.totalCents, 3600_00);
    assert.equal(summary.netBalanceCents, 8400_00);
    assert.equal(summary.savingsRatePercent, 70);

    // Trend carries incomeCents & netCents
    const trend = getMonthlyTrend(data, 2026, 11, today, 0, 1);
    assert.equal(trend[0].incomeCents, 12000_00);
    assert.equal(trend[0].netCents, 8400_00);

    // Kind breakdown ignores income
    const breakdown = getBreakdownByKind(occs);
    assert.equal(breakdown.subscriptionsCents, 600_00);
    assert.equal(breakdown.recurringExpensesCents, 3000_00);

    // My Day unpaid counter & upcoming collector ignore unpaid income occurring today
    const note = makeNote({ content: serializeFinancesData(data) });
    assert.equal(countTodayUnpaidFinances([note], new Set(), today), 1);
    const upcoming = collectUpcomingFinances([note], new Set(), today, 7);
    assert.equal(upcoming.entries.length, 1);
    assert.equal(upcoming.entries[0].occurrence.item.id, 'net');
  });

  it('summarizes bank accounts, credit card statements, limit usage, and net worth', () => {
    const today = '2026-12-26';
    const data: FinancesData = {
      version: 1,
      currency: 'BRL',
      accounts: [
        { id: 'acc_bank', name: 'Conta Inter', type: 'checking', balanceCents: 5000_00 },
        {
          id: 'acc_card',
          name: 'Nubank Ultravioleta',
          type: 'credit',
          balanceCents: 200_00,
          creditLimitCents: 4000_00,
          closingDay: 3,
          dueDay: 10,
        },
        { id: 'acc_old', name: 'Conta Antiga', type: 'savings', balanceCents: 9999_00, archived: true },
      ],
      items: [
        makeItem({
          id: 'sal',
          name: 'Salário',
          kind: 'income',
          category: 'salario',
          amountCents: 3000_00,
          startDate: '2026-12-05',
          autoPay: true,
          accountId: 'acc_bank',
        }),
        makeItem({
          id: 'luz',
          name: 'Energia',
          kind: 'expense',
          category: 'moradia',
          amountCents: 500_00,
          startDate: '2026-12-28',
          autoPay: false,
          accountId: 'acc_bank',
        }),
        makeItem({
          id: 'nf',
          name: 'Netflix',
          kind: 'subscription',
          category: 'streaming',
          amountCents: 800_00,
          startDate: '2026-12-15',
          autoPay: true,
          accountId: 'acc_card',
        }),
      ],
    };

    const portfolio = summarizeAccounts(data, 2026, 11, today);

    assert.equal(portfolio.accounts.length, 2); // archived excluded
    const bank = portfolio.accounts.find((a) => a.account.id === 'acc_bank')!;
    // Base 5000 + paid income 3000 = 8000 current; projected minus unpaid 500 = 7500
    assert.equal(bank.currentBalanceCents, 8000_00);
    assert.equal(bank.projectedBalanceCents, 7500_00);

    const card = portfolio.accounts.find((a) => a.account.id === 'acc_card')!;
    // Base 200 + 800 month outflow = 1000 statement out of 4000 limit = 25%
    assert.equal(card.statementCents, 1000_00);
    assert.equal(card.availableLimitCents, 3000_00);
    assert.equal(card.limitPercent, 25);

    assert.equal(portfolio.totalAssetsCents, 8000_00);
    assert.equal(portfolio.totalCreditStatementCents, 1000_00);
    assert.equal(portfolio.netWorthCents, 7000_00);
    assert.equal(parseSignedMoneyInputToCents('-250,50'), -25050);
    assert.equal(parseSignedMoneyInputToCents('+100'), 10000);
  });

  it('tracks savings goals, monthly deposit suggestions, contributions, and category budgets', () => {
    const today = '2026-12-26';
    let data: FinancesData = {
      version: 1,
      currency: 'BRL',
      goals: [
        {
          id: 'g1',
          name: 'Reserva de emergência',
          targetCents: 12000_00,
          currentCents: 3000_00,
          deadline: '2027-09-26',
          icon: '🛡️',
        },
      ],
      items: [
        makeItem({
          id: 'ifood',
          name: 'iFood',
          kind: 'expense',
          category: 'alimentacao',
          amountCents: 900_00,
          startDate: '2026-12-10',
        }),
      ],
    };

    const prog = getGoalProgress(data.goals![0], today);
    assert.equal(prog.percent, 25);
    assert.equal(prog.remainingCents, 9000_00);
    assert.equal(prog.monthsLeft, 9);
    assert.equal(prog.suggestedMonthlyCents, 1000_00);
    assert.equal(prog.completed, false);

    // Deposit and withdrawal clamping
    data = contributeToGoal(data, 'g1', 9000_00);
    assert.equal(getGoalProgress(data.goals![0], today).completed, true);
    data = contributeToGoal(data, 'g1', -999999_00);
    assert.equal(data.goals![0].currentCents, 0);

    // Per-category monthly budgets
    data = setCategoryBudget(data, 'alimentacao', 1000_00);
    const occs = getOccurrencesForMonth(data, 2026, 11, today);
    const summary = summarizeMonth(data, occs);
    assert.equal(summary.byCategory[0].budgetCents, 1000_00);
    assert.equal(summary.byCategory[0].budgetPercent, 90);

    // Round-trip serialization + search text + Markdown & CSV
    const raw = serializeFinancesData(data);
    const reparsed = parseFinancesData(raw);
    assert.equal(reparsed.goals?.length, 1);
    assert.equal(reparsed.categoryBudgets?.alimentacao, 1000_00);
    assert.match(getFinancesSearchText(raw), /Reserva de emergência/);
    assert.match(exportFinancesToMarkdown(raw, today), /## Metas & Reservas/);

    // Clearing category budget
    const cleared = setCategoryBudget(reparsed, 'alimentacao', 0);
    assert.equal(cleared.categoryBudgets, undefined);
  });
});

describe('brand catalog, auto-detection, bank matcher, and SVG coverage', () => {
  it('matches popular streaming, delivery, tech, games, health, and bank names accurately', () => {
    const cases: [string, string][] = [
      ['appleTV', 'appletv'],
      ['Apple TV+', 'appletv'],
      ['apple.com/bill tv', 'appletv'],
      ['Apple Music', 'applemusic'],
      ['Netflix', 'netflix'],
      ['Globoplay', 'globoplay'],
      ['HBO Max', 'max'],
      ['Max', 'max'],
      ['Disney+', 'disney'],
      ['Meli+', 'mercadolivre'],
      ['iFood', 'ifood'],
      ['Uber One', 'uber'],
      ['PlayStation Plus', 'playstation'],
      ['Xbox Game Pass', 'xbox'],
      ['Nubank', 'nubank'],
      ['Banco Inter', 'inter'],
      ['Itaú', 'itau'],
      ['Smart Fit', 'smartfit'],
      ['Wellhub', 'wellhub'],
      ['99Pop', 'ninety9'],
      ['99', 'ninety9'],
      ['X Premium', 'x'],
    ];

    for (const [input, expectedId] of cases) {
      assert.equal(matchFinanceBrandByName(input)?.id, expectedId, `Expected "${input}" -> "${expectedId}"`);
    }
  });

  it('avoids false-positive matches on generic words, substrings, and short tokens', () => {
    assert.equal(matchFinanceBrandByName('Internet Fibra')?.id, 'internet');
    assert.equal(matchFinanceBrandByName('Parcela 3 x 100'), undefined);
    assert.equal(matchFinanceBrandByName('Camisa 99 reais'), undefined);
    assert.equal(matchFinanceBrandByName('TV a cabo'), undefined);
    assert.equal(matchFinanceBrandByName('iPhone 16 Pro Max'), undefined);
    assert.equal(matchFinanceBrandByName('Taxa de juros'), undefined);
    assert.equal(matchFinanceBrandByName('Ótimo'), undefined);
    assert.equal(matchFinanceBrandByName('Máximo'), undefined);
  });

  it('respects explicit emoji and custom media icons in resolveFinanceBrand and matches bank brands', () => {
    assert.equal(resolveFinanceBrand(undefined, 'appleTV')?.id, 'appletv');
    assert.equal(resolveFinanceBrand('🎬', 'appleTV'), undefined);
    assert.equal(resolveFinanceBrand('media:custom_logo_1234', 'appleTV'), undefined);
    assert.equal(resolveFinanceBrand('netflix', 'Outro nome')?.id, 'netflix');

    assert.equal(matchFinanceBankBrand('Nubank')?.id, 'nubank');
    assert.equal(matchFinanceBankBrand('Banco Inter')?.id, 'inter');
    assert.equal(matchFinanceBankBrand(undefined, 'Cartão Itaú')?.id, 'itau');
  });

  it('preserves 64-char custom media icon IDs on both items and accounts during parsing', () => {
    const mediaIcon = 'media:custom_logo_1234567890_abcdef';
    const raw = JSON.stringify({
      version: 1,
      currency: 'BRL',
      accounts: [{ id: 'a1', name: 'Meu Banco', type: 'checking', balanceCents: 0, icon: mediaIcon }],
      items: [
        {
          id: 'i1',
          name: 'Serviço Próprio',
          amountCents: 1990,
          kind: 'subscription',
          cycle: 'monthly',
          category: 'outros',
          startDate: '2026-12-01',
          icon: mediaIcon,
        },
      ],
    });
    const parsed = parseFinancesData(raw);
    assert.equal(parsed.accounts?.[0]?.icon, mediaIcon);
    assert.equal(parsed.items[0]?.icon, mediaIcon);
  });

  it('has unique valid hex presets and an explicit SVG case for every brand in FinanceBrandIcons.tsx', () => {
    const svgSource = readFileSync(new URL('../src/components/FinanceBrandIcons.tsx', import.meta.url), 'utf8');
    const seenIds = new Set<string>();
    const hexRe = /^#[0-9a-fA-F]{6}$/;

    for (const brand of FINANCE_BRANDS) {
      assert.equal(seenIds.has(brand.id), false, `Duplicate brand id: ${brand.id}`);
      seenIds.add(brand.id);
      assert.match(brand.color, hexRe, `Invalid color hex on ${brand.id}`);
      assert.match(brand.tileBg, hexRe, `Invalid tileBg hex on ${brand.id}`);
      assert.match(brand.tileInk, hexRe, `Invalid tileInk hex on ${brand.id}`);
      assert.equal(
        svgSource.includes(`case '${brand.id}':`),
        true,
        `Missing SVG case for brand '${brand.id}' in FinanceBrandIcons.tsx`,
      );
    }
  });

  it('ships valid offline vector SVG files for all real brand icons and all bank credit cards', () => {
    const publicDir = new URL('../public/', import.meta.url);
    const assertValidSvg = (fileUrl: URL, label: string) => {
      const svg = readFileSync(fileUrl, 'utf8');
      assert.match(svg, /^\s*<svg\b/, `Invalid SVG root in ${label}`);
      assert.match(svg, /\bviewBox=/, `Missing viewBox in ${label}`);
      assert.match(svg, /\bwidth=/, `Missing width in ${label}`);
      assert.match(svg, /\bheight=/, `Missing height in ${label}`);
      assert.equal(/<script\b/i.test(svg), false, `Disallowed <script> in ${label}`);
      assert.equal(/\b(?:xlink:)?href\s*=\s*["']https?:/i.test(svg), false, `External href in ${label}`);
    };

    // Every bank must have both a real brand icon and at least one real credit card image
    for (const bank of FINANCE_BANK_BRANDS) {
      const iconPath = getFinanceBrandImagePath(bank.id);
      assert.ok(iconPath, `Missing real brand image mapping for bank '${bank.id}'`);
      const iconUrl = new URL(`.${iconPath}`, publicDir);
      assert.equal(existsSync(iconUrl), true, `Missing bank icon file: ${iconPath}`);
      assert.ok(statSync(iconUrl).size > 120, `Bank icon file too small: ${iconPath}`);

      assert.equal(
        FINANCE_CARD_PRESETS.some((card) => card.bankId === bank.id),
        true,
        `Missing credit card preset for bank '${bank.id}'`,
      );
    }

    // Check every mapped brand icon exists on disk as a safe vector SVG
    let mappedBrandCount = 0;
    for (const brand of FINANCE_BRANDS) {
      const imgPath = getFinanceBrandImagePath(brand.id);
      if (!imgPath) continue;
      mappedBrandCount += 1;
      assert.match(imgPath, /^\/finance\/brands\/[a-z0-9-]+\.svg$/);
      const fileUrl = new URL(`.${imgPath}`, publicDir);
      assert.equal(existsSync(fileUrl), true, `Missing brand image file: ${imgPath}`);
      assertValidSvg(fileUrl, imgPath);
    }
    assert.equal(mappedBrandCount, 80);

    // Check every credit card preset exists on disk as a safe vector SVG with unique IDs
    const seenCardIds = new Set<string>();
    for (const card of FINANCE_CARD_PRESETS) {
      assert.equal(seenCardIds.has(card.id), false, `Duplicate card id: ${card.id}`);
      seenCardIds.add(card.id);
      assert.match(card.imagePath, /^\/finance\/cards\/[a-z0-9-]+\.svg$/);
      const fileUrl = new URL(`.${card.imagePath}`, publicDir);
      assert.equal(existsSync(fileUrl), true, `Missing card image file: ${card.imagePath}`);
      assertValidSvg(fileUrl, card.imagePath);
    }
    assert.equal(FINANCE_CARD_PRESETS.length, 28);
  });

  it('resolves credit card presets by tier keyword, bank default, explicit override, and respects media: uploads', () => {
    assert.equal(
      resolveFinanceCardArt({ name: 'Nubank Black', institution: 'Nubank' })?.id,
      'nubank-ultravioleta',
    );
    assert.equal(
      resolveFinanceCardArt({ name: 'Nubank Ultravioleta', institution: 'Nubank' })?.id,
      'nubank-ultravioleta',
    );
    assert.equal(
      resolveFinanceCardArt({ name: 'Cartão Nubank', institution: 'Nubank' })?.id,
      'nubank',
    );
    assert.equal(
      resolveFinanceCardArt({ name: 'C6 Carbon', institution: 'C6 Bank' })?.id,
      'c6-carbon',
    );
    assert.equal(
      resolveFinanceCardArt({ name: 'Inter Black', institution: 'Inter' })?.id,
      'inter-black',
    );
    assert.equal(
      resolveFinanceCardArt({ name: 'Itaú Personnalité', institution: 'Itaú' })?.id,
      'itau-personnalite',
    );
    assert.equal(
      resolveFinanceCardArt({ name: 'Meu Cartão', institution: 'Nubank', cardArt: 'wise' })?.id,
      'wise',
    );
    assert.equal(
      resolveFinanceCardArt({ name: 'Nubank Black', institution: 'Nubank', cardArt: 'media:card_123' }),
      undefined,
    );
  });

  it('preserves cardArt on credit accounts and strips it from non-credit accounts in parseFinancesData', () => {
    const customCard = 'media:custom_card_1234567890_abcdef';
    const raw = JSON.stringify({
      version: 1,
      currency: 'BRL',
      accounts: [
        { id: 'c1', name: 'Nubank UV', type: 'credit', balanceCents: 0, cardArt: customCard },
        { id: 'b1', name: 'Conta Itaú', type: 'checking', balanceCents: 1000, cardArt: 'itau' },
      ],
      items: [],
    });
    const parsed = parseFinancesData(raw);
    assert.equal(parsed.accounts?.[0]?.cardArt, customCard);
    assert.equal(parsed.accounts?.[1]?.cardArt, undefined);
  });
});

describe('system modules classification', () => {
  it('treats finances and media library as system records outside user page lists', async () => {
    const { createServer } = await import('vite');
    const vite = await createServer({
      configFile: false,
      logLevel: 'error',
      appType: 'custom',
      server: { middlewareMode: true, hmr: false, ws: false, watch: null },
      optimizeDeps: { noDiscovery: true },
    });
    try {
      const { PAGE_TYPE_LIST, VALID_PAGE_TYPES, isMediaLibraryNote, isSystemNote } =
        (await vite.ssrLoadModule('/src/lib/pageTypes.ts')) as typeof import('../src/lib/pageTypes.ts');

      assert.equal(isSystemNote(makeNote({ pageType: 'finances' })), true);
      assert.equal(isSystemNote(makeNote({ pageType: 'library' })), true);
      assert.equal(isSystemNote(makeNote({ id: SYSTEM_MEDIA_LIBRARY_NOTE_ID, pageType: 'note' })), true);

      for (const pageType of ['note', 'kanban', 'book', 'calendar'] as const) {
        assert.equal(isSystemNote(makeNote({ id: `user_${pageType}`, pageType })), false);
      }

      assert.equal(isMediaLibraryNote(makeNote({ pageType: 'library' })), true);
      assert.equal(isMediaLibraryNote(makeNote({ id: SYSTEM_MEDIA_LIBRARY_NOTE_ID, pageType: 'note' })), true);
      assert.equal(isMediaLibraryNote(makeNote({ pageType: 'finances' })), false);
      assert.equal(isMediaLibraryNote(makeNote({ id: 'user_note', pageType: 'note' })), false);

      const creatableTypes = PAGE_TYPE_LIST.map((m) => m.type);
      assert.equal(creatableTypes.includes('finances'), false);
      assert.equal(creatableTypes.includes('library'), false);
      assert.equal(VALID_PAGE_TYPES.has('finances'), true);
      assert.equal(VALID_PAGE_TYPES.has('library'), true);
    } finally {
      await vite.close();
    }
  });
});


