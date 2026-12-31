import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  clampDayToMonth,
  createDefaultFinancesData,
  getOccurrencesForMonth,
  parseFinancesData,
  parseMoneyInputToCents,
  serializeFinancesData,
  setOccurrenceAmountOverride,
  summarizeAccounts,
  summarizeMonth,
  type FinanceItem,
  type FinancesData,
} from '../src/lib/finances.ts';
import {
  buildItemsFromImport,
  getActiveInvoiceForCard,
  getBudgetRule503020,
  getCreditCardInvoice,
  parseStatementImport,
} from '../src/lib/financesAnalytics.ts';

function baseItem(overrides: Partial<FinanceItem> = {}): FinanceItem {
  return {
    id: 'm_1',
    name: 'Item',
    amountCents: 100_00,
    kind: 'expense',
    cycle: 'monthly',
    category: 'outros',
    startDate: '2026-01-10',
    active: true,
    autoPay: false,
    paidDates: [],
    ...overrides,
  };
}

describe('migrations and resilience edge cases', () => {
  it('migrates legacy Finances v1 payloads missing all v2 fields cleanly', () => {
    const legacyJson = JSON.stringify({
      version: 1,
      currency: 'BRL',
      monthlyBudgetCents: 300000,
      items: [
        {
          id: 'old_sub',
          name: 'Spotify',
          amountCents: 2190,
          kind: 'subscription',
          cycle: 'monthly',
          category: 'streaming',
          startDate: '2025-06-15',
          active: true,
          paidDates: ['2025-06-15'],
        },
      ],
    });
    const migrated = parseFinancesData(legacyJson);
    assert.equal(migrated.version, 1);
    assert.equal(migrated.currency, 'BRL');
    assert.equal(migrated.monthlyBudgetCents, 3000_00);
    assert.equal(migrated.hideValues, undefined);
    assert.equal(migrated.budgetRule, undefined);
    assert.equal(migrated.items.length, 1);
    assert.equal(migrated.items[0].name, 'Spotify');
    assert.deepEqual(migrated.items[0].paidDates, ['2025-06-15']);
    // Round-trip serializes without losing legacy item data
    const reparsed = parseFinancesData(serializeFinancesData(migrated));
    assert.equal(reparsed.items[0].id, 'old_sub');
  });

  it('recovers from empty, corrupt, array, or extreme numeric JSON payloads', () => {
    assert.deepEqual(parseFinancesData(''), createDefaultFinancesData());
    assert.deepEqual(parseFinancesData('{broken json'), createDefaultFinancesData());
    assert.deepEqual(parseFinancesData('["not-an-object"]'), createDefaultFinancesData());

    const extreme = parseFinancesData(
      JSON.stringify({
        version: 1,
        currency: 'JPY',
        monthlyBudgetCents: 999999999999999,
        budgetRule: { essentialPct: 90, lifestylePct: 90, savingsPct: 90 },
        accounts: [
          { id: 'dup', name: 'A', type: 'credit', balanceCents: 0, closingDay: 99, dueDay: -5 },
          { id: 'dup', name: 'B', type: 'invalid', balanceCents: Number.NaN },
        ],
        goals: [
          {
            id: 'g1',
            name: 'G',
            targetCents: -50,
            currentCents: -10,
            deadline: '2026-13-45',
            history: [{ id: 'h1', date: 'bad', deltaCents: 0 }],
          },
        ],
        items: [
          { id: 'x', name: 'Huge', amountCents: 9e15, kind: 'expense', cycle: 'once', category: 'outros', startDate: '2026-02-31', active: true, paidDates: [] },
        ],
      }),
    );

    assert.equal(extreme.currency, 'BRL');
    assert.ok((extreme.monthlyBudgetCents ?? 0) <= 999_999_999_99);
    // Invalid budgetRule that does not sum to 100 should be dropped/normalized safely
    if (extreme.budgetRule) {
      const sum =
        extreme.budgetRule.essentialPct +
        extreme.budgetRule.lifestylePct +
        extreme.budgetRule.savingsPct;
      assert.equal(sum, 100);
    }
    assert.equal(extreme.accounts?.length, 2);
    assert.notEqual(extreme.accounts?.[0].id, extreme.accounts?.[1].id);
    assert.equal(extreme.accounts?.[0].closingDay, undefined);
    assert.equal(extreme.accounts?.[0].dueDay, undefined);
    assert.equal(extreme.accounts?.[1].type, 'checking');
    assert.equal(extreme.accounts?.[1].balanceCents, 0);
    assert.equal(extreme.goals?.[0].targetCents, 100_00);
    assert.equal(extreme.goals?.[0].currentCents, 0);
    assert.equal(extreme.goals?.[0].deadline, undefined);
  });

  it('clamps recurring day 31 and Feb 29 accurately across leap and non-leap years', () => {
    assert.equal(clampDayToMonth(2024, 1, 29), 29);
    assert.equal(clampDayToMonth(2025, 1, 29), 28);
    assert.equal(clampDayToMonth(2026, 3, 31), 30);

    const data: FinancesData = {
      version: 1,
      currency: 'BRL',
      items: [baseItem({ id: 'leap', startDate: '2024-01-31' })],
    };
    const feb2024 = getOccurrencesForMonth(data, 2024, 1, '2024-02-01');
    const feb2026 = getOccurrencesForMonth(data, 2026, 1, '2026-02-01');
    assert.equal(feb2024[0].date, '2024-02-29');
    assert.equal(feb2026[0].date, '2026-02-28');
  });

  it('handles credit card closing/due cycle rollover across December -> February', () => {
    const card = {
      id: 'cc_nu',
      name: 'Nubank',
      type: 'credit' as const,
      balanceCents: 0,
      creditLimitCents: 5000_00,
      closingDay: 25,
      dueDay: 5,
    };
    const data: FinancesData = {
      version: 1,
      currency: 'BRL',
      accounts: [card],
      items: [
        baseItem({
          id: 'post_close',
          name: 'Compra após fechamento',
          cycle: 'once',
          startDate: '2026-12-27',
          amountCents: 250_00,
          accountId: 'cc_nu',
        }),
      ],
    };
    // On Dec 27 (after closing 25), the active open invoice closes Jan 25 and is due Feb 5 (2027-02)
    const active = getActiveInvoiceForCard(data, card, '2026-12-27');
    assert.equal(active.invoiceMonthKey, '2027-02');
    assert.equal(active.totalChargesCents, 250_00);
    const jan = getCreditCardInvoice(data, card, 2027, 0, '2026-12-27');
    assert.equal(jan.totalChargesCents, 0);
  });

  it('handles negative refunds and single-month amount overrides cleanly', () => {
    const data: FinancesData = {
      version: 1,
      currency: 'BRL',
      accounts: [{ id: 'chk', name: 'Conta', type: 'checking', balanceCents: 1000_00 }],
      items: [
        baseItem({ id: 'bill', name: 'Luz', startDate: '2026-11-10', amountCents: 200_00, accountId: 'chk', paidDates: ['2026-12-10'] }),
        baseItem({ id: 'refund', name: 'Estorno', kind: 'income', cycle: 'once', startDate: '2026-12-12', amountCents: 50_00, accountId: 'chk', paidDates: ['2026-12-12'] }),
      ],
    };
    const overridden = setOccurrenceAmountOverride(data, 'bill', '2026-12-10', 350_00);
    const novOccs = getOccurrencesForMonth(overridden, 2026, 10, '2026-12-27');
    const decOccs = getOccurrencesForMonth(overridden, 2026, 11, '2026-12-27');
    assert.equal(novOccs[0].amountCents, 200_00);
    assert.equal(decOccs.find((o) => o.item.id === 'bill')?.amountCents, 350_00);
    const summary = summarizeMonth(overridden, decOccs);
    assert.equal(summary.totalCents, 350_00);
    assert.equal(summary.incomeTotalCents, 50_00);
    const accounts = summarizeAccounts(overridden, 2026, 11, '2026-12-27');
    assert.equal(accounts.accounts[0].currentBalanceCents, 700_00);

    // 50/30/20 rule with zero income does not divide by zero
    const zeroIncomeRule = getBudgetRule503020(overridden, []);
    assert.equal(zeroIncomeRule.buckets[0].actualPctOfIncome, null);
    assert.equal(zeroIncomeRule.buckets[0].actualPctOfTotal, 0);
  });

  it('safely parses malicious CSV/OFX payloads and ignores invalid dates or zero values', () => {
    const csv = [
      'Data;Descrição;Valor',
      '2026-12-01;=CMD|\' /C calc\'!A0;-45,90',
      '2026-12-02;<script>alert(1)</script>;0,00',
      '99/99/9999;Data inválida;-10,00',
      '2026-12-05;Netflix;-59,90',
    ].join('\n');

    const rows = parseStatementImport(csv, [
      baseItem({ id: 'nf', name: 'Netflix', amountCents: 59_90, startDate: '2026-12-05' }),
    ]);
    assert.equal(rows.length, 2);
    const netflix = rows.find((r) => r.name === 'Netflix');
    assert.ok(netflix);
    assert.equal(netflix.possibleDuplicate, true);
    assert.equal(netflix.selected, false);

    const built = buildItemsFromImport(rows, 'acc_1', true);
    assert.equal(built.length, 1);
    assert.equal(built[0].accountId, 'acc_1');
    assert.equal(built[0].amountCents, 45_90);

    // OFX with malformed and valid entries
    const ofx = `
      <STMTTRN><DTPOSTED>20261210120000[-3:BRT]<TRNAMT>-120.50<MEMO>Supermercado</STMTTRN>
      <STMTTRN><DTPOSTED>bad<TRNAMT>-10.00<MEMO>Bad Date</STMTTRN>
      <STMTTRN><DTPOSTED>20261211<TRNAMT>0.00<MEMO>Zero</STMTTRN>
    `;
    const ofxRows = parseStatementImport(ofx, []);
    assert.equal(ofxRows.length, 1);
    assert.equal(ofxRows[0].amountCents, 120_50);
    assert.equal(ofxRows[0].kind, 'expense');
  });

  it('parses localized money inputs consistently', () => {
    assert.equal(parseMoneyInputToCents('1.234,56'), 1234_56);
    assert.equal(parseMoneyInputToCents('1234.56'), 1234_56);
    assert.equal(parseMoneyInputToCents('R$ 59,90'), 59_90);
    assert.equal(parseMoneyInputToCents('abc'), 0);
  });
});
