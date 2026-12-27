import {
  DEFAULT_BUDGET_RULE,
  FINANCE_CATEGORIES,
  clampDayToMonth,
  diffIsoDays,
  formatIsoDate,
  formatMoney,
  getCategoryMeta,
  getFinanceBrand,
  getItemNature,
  matchFinanceBrandByName,
  getMonthNamePt,
  getMonthlyEquivalentCents,
  getNextOccurrenceDate,
  getOccurrencesForMonth,
  getOccurrencesInRange,
  isValidIsoDate,
  makeFinanceItemId,
  parseIsoDateParts,
  shiftIsoDateDays,
  summarizeAccounts,
  summarizeMonth,
  type BudgetRule,
  type ExpenseNature,
  type FinanceAccount,
  type FinanceCategory,
  type FinanceItem,
  type FinanceKind,
  type FinanceOccurrence,
  type FinancesData,
} from './finances.ts';

const MONTHS_SHORT_PT = [
  'jan',
  'fev',
  'mar',
  'abr',
  'mai',
  'jun',
  'jul',
  'ago',
  'set',
  'out',
  'nov',
  'dez',
] as const;

export function monthKeyFromParts(year: number, monthIndex0: number): string {
  return `${String(year).padStart(4, '0')}-${String(monthIndex0 + 1).padStart(2, '0')}`;
}

export function shortMonthCap(monthIndex0: number): string {
  const m = MONTHS_SHORT_PT[((monthIndex0 % 12) + 12) % 12] ?? '';
  return m ? `${m[0].toUpperCase()}${m.slice(1)}` : '';
}

/* ───────────────────── Credit Card Billing Cycle Engine ───────────────────── */

export type CreditInvoiceStatus = 'open' | 'closed' | 'overdue' | 'paid';

export interface CreditCardInvoice {
  account: FinanceAccount;
  /** Due month identifier (`YYYY-MM`). */
  invoiceMonthKey: string;
  invoiceLabel: string;
  periodStart: string;
  periodEnd: string;
  closingDate: string;
  dueDate: string;
  status: CreditInvoiceStatus;
  charges: FinanceOccurrence[];
  payments: FinanceOccurrence[];
  totalChargesCents: number;
  totalPaymentsCents: number;
  openingBalanceCents: number;
  remainingCents: number;
  installmentsTotalCents: number;
  daysUntilClose: number;
  daysUntilDue: number;
  hasCustomCycle: boolean;
}

/**
 * Computes the exact Brazilian credit card invoice for a given due month `(year, monthIndex0)`.
 * - If `closingDay < dueDay` (e.g. closes 3, due 10): period is `(prev month closing+1) .. (this month closing)`.
 * - If `closingDay >= dueDay` (e.g. closes 28, due 5): closes in the previous month.
 * - If `closingDay` is unset, falls back cleanly to the calendar month.
 */
export function getCreditCardInvoice(
  data: FinancesData,
  account: FinanceAccount,
  year: number,
  monthIndex0: number,
  todayIso: string,
): CreditCardInvoice {
  const invoiceMonthKey = monthKeyFromParts(year, monthIndex0);
  const invoiceLabel = `${getMonthNamePt(monthIndex0)} ${year}`;
  const hasCustomCycle = Boolean(account.closingDay && account.closingDay >= 1 && account.closingDay <= 31);

  let closingDate: string;
  let periodStart: string;
  let dueDate: string;

  const dueDay = account.dueDay ?? (hasCustomCycle ? Math.min(28, (account.closingDay ?? 1) + 7) : 10);
  dueDate = formatIsoDate(year, monthIndex0, clampDayToMonth(year, monthIndex0, dueDay));

  if (hasCustomCycle && account.closingDay) {
    const closeDay = account.closingDay;
    const closesPrevMonth = closeDay >= dueDay;
    const closeDateObj = closesPrevMonth
      ? new Date(year, monthIndex0 - 1, 1)
      : new Date(year, monthIndex0, 1);
    const cy = closeDateObj.getFullYear();
    const cm0 = closeDateObj.getMonth();
    closingDate = formatIsoDate(cy, cm0, clampDayToMonth(cy, cm0, closeDay));

    const prevCloseMonthObj = new Date(cy, cm0 - 1, 1);
    const py = prevCloseMonthObj.getFullYear();
    const pm0 = prevCloseMonthObj.getMonth();
    const prevCloseIso = formatIsoDate(py, pm0, clampDayToMonth(py, pm0, closeDay));
    periodStart = shiftIsoDateDays(prevCloseIso, 1);
  } else {
    periodStart = formatIsoDate(year, monthIndex0, 1);
    closingDate = formatIsoDate(year, monthIndex0, clampDayToMonth(year, monthIndex0, 31));
  }

  const periodEnd = closingDate;

  // Gather occurrences in the billing window, plus any explicitly tagged `billMonth === invoiceMonthKey`.
  const windowOccs = getOccurrencesInRange(data, periodStart, periodEnd, todayIso);
  const monthOccs = getOccurrencesForMonth(data, year, monthIndex0, todayIso);
  const seenKeys = new Set<string>();
  const candidates: FinanceOccurrence[] = [];
  for (const occ of [...windowOccs, ...monthOccs]) {
    if (seenKeys.has(occ.key)) continue;
    seenKeys.add(occ.key);
    candidates.push(occ);
  }

  const charges: FinanceOccurrence[] = [];
  const payments: FinanceOccurrence[] = [];

  for (const occ of candidates) {
    if (occ.item.kind === 'transfer' && occ.item.toAccountId === account.id) {
      if (occ.item.billMonth) {
        if (occ.item.billMonth === invoiceMonthKey) payments.push(occ);
      } else if (occ.date >= periodStart && occ.date <= shiftIsoDateDays(dueDate, 10)) {
        payments.push(occ);
      }
      continue;
    }

    if (occ.item.accountId !== account.id) continue;
    if (occ.item.kind === 'income' || occ.item.kind === 'transfer') continue;

    if (occ.item.billMonth) {
      if (occ.item.billMonth === invoiceMonthKey) charges.push(occ);
    } else if (occ.date >= periodStart && occ.date <= periodEnd) {
      charges.push(occ);
    }
  }

  charges.sort((a, b) => a.date.localeCompare(b.date) || b.amountCents - a.amountCents);
  payments.sort((a, b) => a.date.localeCompare(b.date));

  const totalChargesCents = charges.reduce((sum, o) => sum + o.amountCents, 0);
  const installmentsTotalCents = charges.reduce(
    (sum, o) => sum + (o.installmentTotal ? o.amountCents : 0),
    0,
  );
  const totalPaymentsCents = payments.reduce((sum, o) => sum + o.amountCents, 0);

  // Only include account.balanceCents adjustment on the invoice containing today
  const todayInWindow = todayIso >= periodStart && todayIso <= dueDate;
  const openingBalanceCents = todayInWindow && account.balanceCents > 0 ? account.balanceCents : 0;

  const grossCents = totalChargesCents + openingBalanceCents;
  const remainingCents = Math.max(0, grossCents - totalPaymentsCents);
  const daysUntilClose = diffIsoDays(todayIso, closingDate);
  const daysUntilDue = diffIsoDays(todayIso, dueDate);

  let status: CreditInvoiceStatus;
  if (grossCents > 0 && remainingCents === 0) {
    status = 'paid';
  } else if (grossCents === 0 && totalPaymentsCents === 0) {
    status = todayIso > closingDate ? 'closed' : 'open';
  } else if (todayIso > dueDate && remainingCents > 0) {
    status = 'overdue';
  } else if (todayIso > closingDate) {
    status = 'closed';
  } else {
    status = 'open';
  }

  return {
    account,
    invoiceMonthKey,
    invoiceLabel,
    periodStart,
    periodEnd,
    closingDate,
    dueDate,
    status,
    charges,
    payments,
    totalChargesCents,
    totalPaymentsCents,
    openingBalanceCents,
    remainingCents,
    installmentsTotalCents,
    daysUntilClose,
    daysUntilDue,
    hasCustomCycle,
  };
}

/**
 * Returns the most relevant invoice for `todayIso`:
 * 1) Any closed/overdue invoice with remaining unpaid balance (within last..next month), else
 * 2) The currently open invoice whose billing period contains `todayIso` (`<= closingDate`).
 */
export function getActiveInvoiceForCard(
  data: FinancesData,
  account: FinanceAccount,
  todayIso: string,
): CreditCardInvoice {
  const { year, monthIndex0 } = parseIsoDateParts(todayIso);
  for (let offset = 0; offset <= 2; offset += 1) {
    const dt = new Date(year, monthIndex0 + offset, 1);
    const inv = getCreditCardInvoice(data, account, dt.getFullYear(), dt.getMonth(), todayIso);
    if ((inv.status === 'closed' || inv.status === 'overdue') && inv.remainingCents > 0) {
      return inv;
    }
    if (todayIso <= inv.closingDate) {
      return inv;
    }
  }
  return getCreditCardInvoice(data, account, year, monthIndex0, todayIso);
}

/**
 * Records a credit card bill payment as a paid transfer from `sourceAccountId` to `cardAccountId`.
 */
export function recordInvoicePayment(
  data: FinancesData,
  params: {
    cardAccountId: string;
    sourceAccountId: string;
    amountCents: number;
    date: string;
    billMonth: string;
    note?: string;
  },
): FinancesData {
  const card = (data.accounts ?? []).find((a) => a.id === params.cardAccountId);
  const source = (data.accounts ?? []).find((a) => a.id === params.sourceAccountId);
  if (!card || !source || params.amountCents <= 0) return data;

  const [, mStr] = params.billMonth.split('-');
  const mLabel = mStr ? getMonthNamePt(Number.parseInt(mStr, 10) - 1) : '';
  const name = `Fatura ${card.name}${mLabel ? ` (${mLabel})` : ''}`.slice(0, 80);

  const paymentItem: FinanceItem = {
    id: makeFinanceItemId(),
    name,
    amountCents: Math.round(params.amountCents),
    kind: 'transfer',
    cycle: 'once',
    category: 'transferencia',
    startDate: params.date,
    accountId: source.id,
    toAccountId: card.id,
    billMonth: params.billMonth,
    paymentMethod: source.name,
    notes: params.note?.trim().slice(0, 300) || `Pagamento fatura ${params.billMonth}`,
    active: true,
    autoPay: false,
    paidDates: [params.date],
  };

  return {
    ...data,
    items: [paymentItem, ...data.items],
  };
}

/* ───────────────────── Account Ledger (Extrato por conta) ───────────────────── */

export interface AccountLedgerRow {
  key: string;
  occurrence: FinanceOccurrence;
  direction: 'in' | 'out';
  signedDeltaCents: number;
  runningBalanceCents: number;
  counterparty?: string;
}

export function getAccountLedger(
  data: FinancesData,
  accountId: string,
  year: number,
  monthIndex0: number,
  todayIso: string,
): { rows: AccountLedgerRow[]; openingCents: number; closingCents: number } {
  const account = (data.accounts ?? []).find((a) => a.id === accountId);
  if (!account) return { rows: [], openingCents: 0, closingCents: 0 };

  const accMap = new Map((data.accounts ?? []).map((a) => [a.id, a.name]));
  const monthOccs = getOccurrencesForMonth(data, year, monthIndex0, todayIso);
  const openingCents = account.type === 'credit' ? 0 : account.balanceCents;
  let running = openingCents;
  const rows: AccountLedgerRow[] = [];

  for (const occ of monthOccs) {
    if (occ.item.kind === 'transfer') {
      if (occ.item.accountId === accountId) {
        const delta = -occ.amountCents;
        running += delta;
        rows.push({
          key: `${occ.key}:out`,
          occurrence: occ,
          direction: 'out',
          signedDeltaCents: delta,
          runningBalanceCents: running,
          counterparty: occ.item.toAccountId ? accMap.get(occ.item.toAccountId) : undefined,
        });
      } else if (occ.item.toAccountId === accountId) {
        const delta = account.type === 'credit' ? -occ.amountCents : occ.amountCents;
        running += delta;
        rows.push({
          key: `${occ.key}:in`,
          occurrence: occ,
          direction: 'in',
          signedDeltaCents: account.type === 'credit' ? occ.amountCents : delta,
          runningBalanceCents: running,
          counterparty: occ.item.accountId ? accMap.get(occ.item.accountId) : undefined,
        });
      }
      continue;
    }

    if (occ.item.accountId !== accountId) continue;

    if (occ.item.kind === 'income') {
      running += occ.amountCents;
      rows.push({
        key: occ.key,
        occurrence: occ,
        direction: 'in',
        signedDeltaCents: occ.amountCents,
        runningBalanceCents: running,
      });
    } else {
      const delta = account.type === 'credit' ? occ.amountCents : -occ.amountCents;
      running += delta;
      rows.push({
        key: occ.key,
        occurrence: occ,
        direction: 'out',
        signedDeltaCents: -occ.amountCents,
        runningBalanceCents: running,
      });
    }
  }

  return { rows, openingCents, closingCents: running };
}

/* ───────────────────── Month-over-Month Comparison ───────────────────── */

export interface MetricDelta {
  currentCents: number;
  previousCents: number;
  diffCents: number;
  diffPct: number | null;
}

export interface MonthComparison {
  prevLabel: string;
  income: MetricDelta;
  expense: MetricDelta;
  net: MetricDelta;
  categoryDeltas: {
    category: FinanceCategory;
    currentCents: number;
    previousCents: number;
    diffCents: number;
    diffPct: number | null;
  }[];
}

function makeDelta(currentCents: number, previousCents: number): MetricDelta {
  const diffCents = currentCents - previousCents;
  const diffPct =
    previousCents !== 0 ? Math.round((diffCents / Math.abs(previousCents)) * 100) : null;
  return { currentCents, previousCents, diffCents, diffPct };
}

export function getMonthComparison(
  data: FinancesData,
  year: number,
  monthIndex0: number,
  todayIso: string,
): MonthComparison {
  const curOccs = getOccurrencesForMonth(data, year, monthIndex0, todayIso);
  const cur = summarizeMonth(data, curOccs);

  const prevDt = new Date(year, monthIndex0 - 1, 1);
  const py = prevDt.getFullYear();
  const pm0 = prevDt.getMonth();
  const prevOccs = getOccurrencesForMonth(data, py, pm0, todayIso);
  const prev = summarizeMonth(data, prevOccs);

  const curCat = new Map(cur.byCategory.map((b) => [b.category, b.amountCents]));
  const prevCat = new Map(prev.byCategory.map((b) => [b.category, b.amountCents]));
  const allCats = new Set([...curCat.keys(), ...prevCat.keys()]);

  const categoryDeltas = Array.from(allCats)
    .map((category) => {
      const c = curCat.get(category) ?? 0;
      const p = prevCat.get(category) ?? 0;
      const d = makeDelta(c, p);
      return {
        category,
        currentCents: c,
        previousCents: p,
        diffCents: d.diffCents,
        diffPct: d.diffPct,
      };
    })
    .sort((a, b) => Math.abs(b.diffCents) - Math.abs(a.diffCents));

  return {
    prevLabel: getMonthNamePt(pm0).toLowerCase(),
    income: makeDelta(cur.incomeTotalCents, prev.incomeTotalCents),
    expense: makeDelta(cur.totalCents, prev.totalCents),
    net: makeDelta(cur.netBalanceCents, prev.netBalanceCents),
    categoryDeltas,
  };
}

/* ───────────────────── Daily Cash-flow & Safe-to-Spend ───────────────────── */

export interface DailyCashflowPoint {
  day: number;
  iso: string;
  incomeCents: number;
  expenseCents: number;
  netCents: number;
  cumulativeBalanceCents: number;
  isToday: boolean;
  isFuture: boolean;
}

export interface DailyCashflowOverview {
  points: DailyCashflowPoint[];
  startingBalanceCents: number;
  endingBalanceCents: number;
  lowestPoint: DailyCashflowPoint | null;
  peakPoint: DailyCashflowPoint | null;
  averageDailyExpenseCents: number;
  daysLeftInMonth: number;
  safeToSpendPerDayCents: number | null;
  projectedMonthEndFreeCents: number;
  usesAccountsBase: boolean;
}

export function getDailyCashflowSeries(
  data: FinancesData,
  year: number,
  monthIndex0: number,
  todayIso: string,
): DailyCashflowOverview {
  const monthOccs = getOccurrencesForMonth(data, year, monthIndex0, todayIso);
  const summary = summarizeMonth(data, monthOccs);
  const totalDays = new Date(year, monthIndex0 + 1, 0).getDate();
  const today = parseIsoDateParts(todayIso);
  const isCurrentMonth = year === today.year && monthIndex0 === today.monthIndex0;

  const nonCreditAccounts = (data.accounts ?? []).filter((a) => !a.archived && a.type !== 'credit');
  const usesAccountsBase = nonCreditAccounts.length > 0;
  const startingBalanceCents = usesAccountsBase
    ? nonCreditAccounts.reduce((s, a) => s + a.balanceCents, 0)
    : 0;

  const dayIn = new Map<number, number>();
  const dayOut = new Map<number, number>();

  for (const occ of monthOccs) {
    if (occ.item.kind === 'transfer') continue;
    if (occ.item.kind === 'income') {
      dayIn.set(occ.day, (dayIn.get(occ.day) ?? 0) + occ.amountCents);
    } else {
      dayOut.set(occ.day, (dayOut.get(occ.day) ?? 0) + occ.amountCents);
    }
  }

  let cumulative = startingBalanceCents;
  const points: DailyCashflowPoint[] = [];
  let lowestPoint: DailyCashflowPoint | null = null;
  let peakPoint: DailyCashflowPoint | null = null;

  for (let day = 1; day <= totalDays; day += 1) {
    const iso = formatIsoDate(year, monthIndex0, day);
    const incomeCents = dayIn.get(day) ?? 0;
    const expenseCents = dayOut.get(day) ?? 0;
    const netCents = incomeCents - expenseCents;
    cumulative += netCents;

    const pt: DailyCashflowPoint = {
      day,
      iso,
      incomeCents,
      expenseCents,
      netCents,
      cumulativeBalanceCents: cumulative,
      isToday: iso === todayIso,
      isFuture: iso > todayIso,
    };
    points.push(pt);
    if (!lowestPoint || pt.cumulativeBalanceCents < lowestPoint.cumulativeBalanceCents) {
      lowestPoint = pt;
    }
    if (!peakPoint || pt.cumulativeBalanceCents > peakPoint.cumulativeBalanceCents) {
      peakPoint = pt;
    }
  }

  const elapsedDays = isCurrentMonth ? Math.max(1, today.day) : totalDays;
  const averageDailyExpenseCents = Math.round(summary.paidCents / elapsedDays);
  const daysLeftInMonth = isCurrentMonth ? Math.max(1, totalDays - today.day + 1) : 0;

  const projectedMonthEndFreeCents = usesAccountsBase
    ? startingBalanceCents + summary.incomeTotalCents - summary.totalCents
    : summary.netBalanceCents;

  const safeToSpendPerDayCents =
    isCurrentMonth && (summary.incomeTotalCents > 0 || usesAccountsBase)
      ? Math.floor(Math.max(0, projectedMonthEndFreeCents) / daysLeftInMonth)
      : null;

  return {
    points,
    startingBalanceCents,
    endingBalanceCents: cumulative,
    lowestPoint,
    peakPoint,
    averageDailyExpenseCents,
    daysLeftInMonth,
    safeToSpendPerDayCents,
    projectedMonthEndFreeCents,
    usesAccountsBase,
  };
}

/* ───────────────────── 12-Month Rolling Projection ───────────────────── */

export interface YearlyProjectionPoint {
  year: number;
  monthIndex0: number;
  key: string;
  shortLabel: string;
  fullLabel: string;
  incomeCents: number;
  expenseCents: number;
  netCents: number;
  cumulativeNetWorthCents: number;
  finishingInstallments: { name: string; amountCents: number }[];
  reliefCents: number;
}

export function getYearlyProjection(
  data: FinancesData,
  anchorYear: number,
  anchorMonth0: number,
  todayIso: string,
  monthsCount = 12,
): YearlyProjectionPoint[] {
  const curOccs = getOccurrencesForMonth(data, anchorYear, anchorMonth0, todayIso);
  const portfolio = summarizeAccounts(data, curOccs);
  let runningNetWorth = portfolio.accounts.length > 0 ? portfolio.netWorthCents : 0;

  const points: YearlyProjectionPoint[] = [];

  for (let i = 0; i < monthsCount; i += 1) {
    const dt = new Date(anchorYear, anchorMonth0 + i, 1);
    const y = dt.getFullYear();
    const m0 = dt.getMonth();
    const key = monthKeyFromParts(y, m0);
    const occs = getOccurrencesForMonth(data, y, m0, todayIso);
    const sum = summarizeMonth(data, occs);

    const finishingInstallments: { name: string; amountCents: number }[] = [];
    for (const occ of occs) {
      if (
        occ.installmentTotal &&
        occ.installmentIndex &&
        occ.installmentIndex === occ.installmentTotal
      ) {
        finishingInstallments.push({ name: occ.item.name, amountCents: occ.amountCents });
      }
    }
    const reliefCents = finishingInstallments.reduce((s, f) => s + f.amountCents, 0);

    if (i > 0 || portfolio.accounts.length === 0) {
      runningNetWorth += sum.netBalanceCents;
    }

    points.push({
      year: y,
      monthIndex0: m0,
      key,
      shortLabel: shortMonthCap(m0),
      fullLabel: `${getMonthNamePt(m0)} ${y}`,
      incomeCents: sum.incomeTotalCents,
      expenseCents: sum.totalCents,
      netCents: sum.netBalanceCents,
      cumulativeNetWorthCents: runningNetWorth,
      finishingInstallments,
      reliefCents,
    });
  }

  return points;
}

/* ───────────────────── 50 / 30 / 20 Rule Engine ───────────────────── */

export interface BudgetRuleBucket {
  id: ExpenseNature;
  label: string;
  targetPct: number;
  actualCents: number;
  actualPctOfIncome: number | null;
  actualPctOfTotal: number;
  targetCents: number | null;
  deltaCents: number | null;
  status: 'ok' | 'warn' | 'over';
}

export interface BudgetRuleBreakdown {
  rule: BudgetRule;
  incomeBaseCents: number;
  totalSpentCents: number;
  buckets: BudgetRuleBucket[];
}

export function getBudgetRule503020(
  data: FinancesData,
  monthOccurrences: readonly FinanceOccurrence[],
): BudgetRuleBreakdown {
  const rule = data.budgetRule ?? DEFAULT_BUDGET_RULE;
  const summary = summarizeMonth(data, monthOccurrences);
  const incomeBaseCents = summary.incomeTotalCents;

  let essentialCents = 0;
  let lifestyleCents = 0;
  let savingsCents = 0;

  for (const occ of monthOccurrences) {
    if (occ.item.kind === 'income' || occ.item.kind === 'transfer') continue;
    const nat = getItemNature(occ.item);
    if (nat === 'essential') essentialCents += occ.amountCents;
    else if (nat === 'savings') savingsCents += occ.amountCents;
    else lifestyleCents += occ.amountCents;
  }

  // Positive leftover balance (income - total expenses) counts towards savings/future!
  if (incomeBaseCents > 0) {
    const leftover = Math.max(0, incomeBaseCents - summary.totalCents);
    savingsCents += leftover;
  }

  const totalSpentCents = essentialCents + lifestyleCents + savingsCents;
  const build = (
    id: ExpenseNature,
    label: string,
    targetPct: number,
    actualCents: number,
    higherIsBetter = false,
  ): BudgetRuleBucket => {
    const targetCents = incomeBaseCents > 0 ? Math.round((incomeBaseCents * targetPct) / 100) : null;
    const actualPctOfIncome =
      incomeBaseCents > 0 ? Math.round((actualCents / incomeBaseCents) * 100) : null;
    const actualPctOfTotal =
      totalSpentCents > 0 ? Math.round((actualCents / totalSpentCents) * 100) : 0;
    const deltaCents = targetCents !== null ? actualCents - targetCents : null;

    let status: 'ok' | 'warn' | 'over' = 'ok';
    if (actualPctOfIncome !== null) {
      if (higherIsBetter) {
        status = actualPctOfIncome >= targetPct ? 'ok' : actualPctOfIncome >= targetPct - 8 ? 'warn' : 'over';
      } else {
        status = actualPctOfIncome > targetPct + 5 ? 'over' : actualPctOfIncome > targetPct ? 'warn' : 'ok';
      }
    }

    return {
      id,
      label,
      targetPct,
      actualCents,
      actualPctOfIncome,
      actualPctOfTotal,
      targetCents,
      deltaCents,
      status,
    };
  };

  return {
    rule,
    incomeBaseCents,
    totalSpentCents,
    buckets: [
      build('essential', 'Essenciais', rule.essentialPct, essentialCents, false),
      build('lifestyle', 'Estilo de vida', rule.lifestylePct, lifestyleCents, false),
      build('savings', 'Invest. & Metas', rule.savingsPct, savingsCents, true),
    ],
  };
}

/* ───────────────────── 3-Month Average Category Suggestions ───────────────────── */

export function getAverageCategorySpend(
  data: FinancesData,
  anchorYear: number,
  anchorMonth0: number,
  todayIso: string,
  monthsBack = 3,
): Partial<Record<FinanceCategory, number>> {
  const totals = new Map<FinanceCategory, number>();
  let countedMonths = 0;

  for (let i = 1; i <= monthsBack; i += 1) {
    const dt = new Date(anchorYear, anchorMonth0 - i, 1);
    const occs = getOccurrencesForMonth(data, dt.getFullYear(), dt.getMonth(), todayIso);
    const hasOutflow = occs.some((o) => o.item.kind !== 'income' && o.item.kind !== 'transfer');
    if (!hasOutflow) continue;
    countedMonths += 1;
    for (const occ of occs) {
      if (occ.item.kind === 'income' || occ.item.kind === 'transfer') continue;
      totals.set(occ.item.category, (totals.get(occ.item.category) ?? 0) + occ.amountCents);
    }
  }

  const out: Partial<Record<FinanceCategory, number>> = {};
  if (countedMonths === 0) return out;
  for (const [cat, sum] of totals.entries()) {
    // Round up to nearest R$ 10,00 for tidy suggested ceilings
    const avg = sum / countedMonths;
    out[cat] = Math.ceil(avg / 1000) * 1000;
  }
  return out;
}

/* ───────────────────── Subscription Radar ───────────────────── */

export interface SubscriptionRadarItem {
  item: FinanceItem;
  monthlyCents: number;
  annualCents: number;
  nextDate: string | null;
  daysUntilNext: number | null;
}

export interface SubscriptionRadar {
  activeCount: number;
  pausedCount: number;
  monthlyTotalCents: number;
  annualTotalCents: number;
  pausedSavingsAnnualCents: number;
  ranked: SubscriptionRadarItem[];
  upcomingNonMonthlyRenewals: SubscriptionRadarItem[];
}

export function getSubscriptionRadar(
  data: FinancesData,
  todayIso: string,
  renewalWindowDays = 60,
): SubscriptionRadar {
  const subs = data.items.filter((i) => i.kind === 'subscription');
  const active = subs.filter((i) => i.active);
  const paused = subs.filter((i) => !i.active);

  const ranked: SubscriptionRadarItem[] = active
    .map((item) => {
      const monthlyCents = getMonthlyEquivalentCents(item);
      const nextDate = getNextOccurrenceDate(item, todayIso);
      const daysUntilNext = nextDate ? diffIsoDays(todayIso, nextDate) : null;
      return {
        item,
        monthlyCents,
        annualCents: monthlyCents * 12,
        nextDate,
        daysUntilNext,
      };
    })
    .sort((a, b) => b.monthlyCents - a.monthlyCents);

  const monthlyTotalCents = ranked.reduce((s, r) => s + r.monthlyCents, 0);
  const annualTotalCents = monthlyTotalCents * 12;

  const pausedSavingsAnnualCents = paused.reduce((s, item) => {
    const tempActive = { ...item, active: true };
    return s + getMonthlyEquivalentCents(tempActive) * 12;
  }, 0);

  const upcomingNonMonthlyRenewals = ranked
    .filter(
      (r) =>
        r.item.cycle !== 'monthly' &&
        r.item.cycle !== 'weekly' &&
        r.item.cycle !== 'once' &&
        r.daysUntilNext !== null &&
        r.daysUntilNext >= 0 &&
        r.daysUntilNext <= renewalWindowDays,
    )
    .sort((a, b) => (a.daysUntilNext ?? 999) - (b.daysUntilNext ?? 999));

  return {
    activeCount: active.length,
    pausedCount: paused.length,
    monthlyTotalCents,
    annualTotalCents,
    pausedSavingsAnnualCents,
    ranked,
    upcomingNonMonthlyRenewals,
  };
}

/* ───────────────────── Smart Actionable Insights ───────────────────── */

export type FinanceInsightTone = 'danger' | 'warn' | 'info' | 'ok';
export type FinanceInsightTarget =
  | 'overview'
  | 'ledger'
  | 'accounts'
  | 'calendar'
  | 'planning'
  | 'goals';

export interface FinanceInsight {
  id: string;
  tone: FinanceInsightTone;
  title: string;
  detail: string;
  actionLabel?: string;
  targetTab: FinanceInsightTarget;
  filterCategory?: FinanceCategory;
  filterStatus?: 'overdue';
}

export function getSmartInsights(
  data: FinancesData,
  year: number,
  monthIndex0: number,
  todayIso: string,
): FinanceInsight[] {
  const insights: FinanceInsight[] = [];
  const occs = getOccurrencesForMonth(data, year, monthIndex0, todayIso);
  const summary = summarizeMonth(data, occs);
  const comparison = getMonthComparison(data, year, monthIndex0, todayIso);
  const cashflow = getDailyCashflowSeries(data, year, monthIndex0, todayIso);
  const radar = getSubscriptionRadar(data, todayIso, 45);
  const projection = getYearlyProjection(data, year, monthIndex0, todayIso, 6);
  const cur = data.currency;

  if (summary.overdueCount > 0) {
    insights.push({
      id: 'overdue',
      tone: 'danger',
      title: `${summary.overdueCount} ${summary.overdueCount === 1 ? 'conta vencida' : 'contas vencidas'}`,
      detail: `Somam ${formatMoney(summary.overdueCents, cur)} pendentes neste mês.`,
      actionLabel: 'Ver vencidas',
      targetTab: 'ledger',
      filterStatus: 'overdue',
    });
  }

  for (const cat of summary.byCategory) {
    if (cat.budgetCents && cat.budgetPercent !== undefined && cat.budgetPercent !== null && cat.budgetPercent > 100) {
      const meta = getCategoryMeta(cat.category);
      insights.push({
        id: `budget-over-${cat.category}`,
        tone: 'danger',
        title: `Teto excedido em ${meta.label}`,
        detail: `${cat.budgetPercent}% do limite (${formatMoney(cat.amountCents, cur)} / ${formatMoney(cat.budgetCents, cur)}).`,
        actionLabel: 'Ver gastos',
        targetTab: 'ledger',
        filterCategory: cat.category,
      });
      break;
    }
  }

  if (cashflow.usesAccountsBase && cashflow.lowestPoint && cashflow.lowestPoint.cumulativeBalanceCents < 0) {
    const dayStr = `${cashflow.lowestPoint.day} ${shortMonthCap(monthIndex0).toLowerCase()}`;
    insights.push({
      id: 'negative-cashflow',
      tone: 'warn',
      title: `Atenção ao saldo em ${dayStr}`,
      detail: `Projeção mínima de ${formatMoney(cashflow.lowestPoint.cumulativeBalanceCents, cur)}.`,
      actionLabel: 'Ver contas',
      targetTab: 'accounts',
    });
  }

  for (const acc of (data.accounts ?? []).filter((a) => !a.archived && a.type === 'credit')) {
    const inv = getCreditCardInvoice(data, acc, year, monthIndex0, todayIso);
    if (acc.creditLimitCents && acc.creditLimitCents > 0) {
      const pct = Math.round((inv.remainingCents / acc.creditLimitCents) * 100);
      if (pct >= 80) {
        insights.push({
          id: `card-limit-${acc.id}`,
          tone: pct >= 95 ? 'danger' : 'warn',
          title: `${acc.name} em ${pct}% do limite`,
          detail: `Fatura aberta de ${formatMoney(inv.remainingCents, cur)} de ${formatMoney(acc.creditLimitCents, cur)}.`,
          actionLabel: 'Ver fatura',
          targetTab: 'accounts',
        });
        break;
      }
    }
  }

  if (
    comparison.expense.previousCents > 0 &&
    comparison.expense.diffPct !== null &&
    comparison.expense.diffPct >= 15
  ) {
    insights.push({
      id: 'mom-spike',
      tone: 'warn',
      title: `Gastos +${comparison.expense.diffPct}% vs ${comparison.prevLabel}`,
      detail: `Subiram ${formatMoney(comparison.expense.diffCents, cur)} em relação ao mês passado.`,
      actionLabel: 'Planejamento',
      targetTab: 'planning',
    });
  }

  if (radar.upcomingNonMonthlyRenewals.length > 0) {
    const first = radar.upcomingNonMonthlyRenewals[0];
    insights.push({
      id: `renewal-${first.item.id}`,
      tone: 'info',
      title: `Renovação de ${first.item.name}`,
      detail: `${formatMoney(first.item.amountCents, cur)} vence ${first.daysUntilNext === 0 ? 'hoje' : `em ${first.daysUntilNext} dia(s)`}.`,
      actionLabel: 'Assinaturas',
      targetTab: 'calendar',
    });
  }

  const nextRelief = projection.find((p, idx) => idx > 0 && p.reliefCents > 0);
  if (nextRelief) {
    insights.push({
      id: `relief-${nextRelief.key}`,
      tone: 'ok',
      title: `Alívio em ${nextRelief.shortLabel}/${String(nextRelief.year).slice(-2)}`,
      detail: `Encerram parcelas somando ${formatMoney(nextRelief.reliefCents, cur)}/mês.`,
      actionLabel: 'Ver projeção',
      targetTab: 'planning',
    });
  }

  const targetSavings = (data.budgetRule ?? DEFAULT_BUDGET_RULE).savingsPct;
  if (summary.savingsRatePercent !== null && summary.savingsRatePercent >= targetSavings && summary.incomeTotalCents > 0) {
    insights.push({
      id: 'savings-win',
      tone: 'ok',
      title: `Economia de ${summary.savingsRatePercent}% no mês`,
      detail: `Acima da sua meta de ${targetSavings}% — sobram ${formatMoney(summary.netBalanceCents, cur)}.`,
      actionLabel: 'Alocar em meta',
      targetTab: 'goals',
    });
  }

  return insights.slice(0, 4);
}

/* ───────────────────── CSV & OFX Statement Importer ───────────────────── */

export interface ImportedStatementRow {
  id: string;
  date: string;
  name: string;
  amountCents: number;
  kind: FinanceKind;
  category: FinanceCategory;
  detectedBrandId?: string;
  possibleDuplicate: boolean;
  selected: boolean;
  notes?: string;
}

export function guessCategoryFromMerchant(rawName: string, isIncome: boolean): FinanceCategory {
  const s = rawName.toLowerCase();
  if (isIncome) {
    if (/sal[aá]rio|folha|holerite|pro-?labore/.test(s)) return 'salario';
    if (/dividend|juros|rendimento|fii|tesouro|cdb|lci|lca|b3/.test(s)) return 'investimentos';
    if (/freela|consultoria|servi[cç]o/.test(s)) return 'freelance';
    return 'reembolso';
  }
  if (/netflix|spotify|prime\s*video|amazon\s*prime|disney|hbo|\bmax\b|youtube|deezer|crunchyroll|globoplay|apple\s*tv/.test(s)) {
    return 'streaming';
  }
  if (/openai|chatgpt|claude|anthropic|notion|figma|adobe|github|google\s*one|icloud|microsoft|dropbox|vercel|aws|cursor/.test(s)) {
    return 'software';
  }
  if (/ifood|rappi|mercado|supermercado|carrefour|assai|atacad|p[aã]o de a[cç][uú]car|padaria|restaurante|lanchonete|cafe|caf[eé]|starbucks|mcdonald|burger|pizza|sushi/.test(s)) {
    return 'alimentacao';
  }
  if (/uber|99pop|\b99\b|cabify|posto|shell|ipiranga|petrobras|combust|gasolina|estaciona|sem\s*parar|veloe|metr[oô]|bilhete/.test(s)) {
    return 'transporte';
  }
  if (/aluguel|condom[ií]nio|enel|cemig|copel|light|sabesp|sanepar|comgas|energia|luz|[aá]gua|vivo|claro|tim\b|oi\s*fibra|internet|iptu/.test(s)) {
    return 'moradia';
  }
  if (/farm[aá]cia|drogasil|droga\s*raia|pague\s*menos|panvel|academia|smart\s*fit|bluefit|unimed|amil|sulam[eé]rica|hospital|cl[ií]nica|m[eé]dic|dentista|psic[oó]log/.test(s)) {
    return 'saude';
  }
  if (/udemy|coursera|alura|rocketseat|faculdade|escola|curso|livro|livraria|amazon.*kindle/.test(s)) {
    return 'educacao';
  }
  if (/cinema|ingresso|sympla|steam|playstation|xbox|nintendo|viagem|hotel|airbnb|latam|gol\b|azul|decolar/.test(s)) {
    return 'lazer';
  }
  return 'outros';
}

function parseFlexibleDate(raw: string): string | null {
  const s = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return isValidIsoDate(s) ? s : null;
  // YYYYMMDD (OFX DTPOSTED)
  const ofxMatch = s.match(/^(\d{4})(\d{2})(\d{2})/);
  if (ofxMatch) {
    const iso = `${ofxMatch[1]}-${ofxMatch[2]}-${ofxMatch[3]}`;
    return isValidIsoDate(iso) ? iso : null;
  }
  // DD/MM/YYYY or DD-MM-YYYY (Brazilian banks)
  const brMatch = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
  if (brMatch) {
    const d = brMatch[1].padStart(2, '0');
    const m = brMatch[2].padStart(2, '0');
    const iso = `${brMatch[3]}-${m}-${d}`;
    return isValidIsoDate(iso) ? iso : null;
  }
  return null;
}

function parseSignedAmountFlexible(raw: string): number {
  const s = raw.trim().replace(/[R$€\s]/g, '');
  if (!s) return 0;
  const neg = s.startsWith('-') || s.startsWith('(') || /D$/i.test(s);
  const cleaned = s.replace(/[^\d.,]/g, '');
  if (!cleaned) return 0;
  const lastComma = cleaned.lastIndexOf(',');
  const lastDot = cleaned.lastIndexOf('.');
  let normalized: string;
  if (lastComma > -1 && lastDot > -1) {
    normalized =
      lastComma > lastDot
        ? cleaned.replace(/\./g, '').replace(',', '.')
        : cleaned.replace(/,/g, '');
  } else if (lastComma > -1) {
    const after = cleaned.slice(lastComma + 1);
    normalized = after.length <= 2 ? cleaned.replace(',', '.') : cleaned.replace(/,/g, '');
  } else if (lastDot > -1) {
    const after = cleaned.slice(lastDot + 1);
    normalized = after.length <= 2 ? cleaned : cleaned.replace(/\./g, '');
  } else {
    normalized = cleaned;
  }
  const num = Number.parseFloat(normalized);
  if (!Number.isFinite(num) || num === 0) return 0;
  const cents = Math.round(num * 100);
  return neg ? -cents : cents;
}

function splitDelimitedLine(line: string, sep: string): string[] {
  const cols: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === sep && !inQuotes) {
      cols.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  cols.push(cur.trim());
  return cols;
}

/**
 * Parses bank/credit-card CSV (Nubank, Inter, Itaú, Bradesco, C6, generic) or OFX statements.
 */
export function parseStatementImport(
  rawText: string,
  existingItems: readonly FinanceItem[],
): ImportedStatementRow[] {
  const text = rawText.replace(/^\uFEFF/, '').trim();
  if (!text) return [];

  const duplicateKey = (date: string, amountCents: number, name: string) =>
    `${date}|${amountCents}|${name.toLowerCase().slice(0, 12)}`;
  const existingKeys = new Set<string>();
  for (const it of existingItems) {
    existingKeys.add(duplicateKey(it.startDate, it.amountCents, it.name));
    for (const pd of it.paidDates) {
      existingKeys.add(duplicateKey(pd, it.amountCents, it.name));
    }
  }

  const parsedRows: ImportedStatementRow[] = [];

  // OFX format (<STMTTRN> blocks)
  if (/<STMTTRN>/i.test(text)) {
    const blocks = text.split(/<STMTTRN>/i).slice(1);
    blocks.forEach((blk, idx) => {
      const end = blk.split(/<\/STMTTRN>/i)[0] ?? blk;
      const getTag = (tag: string) => {
        const re = new RegExp(`<${tag}>([^<\\r\\n]+)`, 'i');
        return end.match(re)?.[1]?.trim() ?? '';
      };
      const date = parseFlexibleDate(getTag('DTPOSTED'));
      const signedCents = parseSignedAmountFlexible(getTag('TRNAMT'));
      const name = (getTag('MEMO') || getTag('NAME') || 'Lançamento OFX').slice(0, 80);
      if (!date || signedCents === 0) return;
      const isIncome = signedCents > 0;
      const amountCents = Math.abs(signedCents);
      const brand = matchFinanceBrandByName(name);
      let category = guessCategoryFromMerchant(name, isIncome);
      if (!isIncome && brand && brand.kind !== 'income' && category === 'outros') {
        category = brand.category;
      }
      const isDup = existingKeys.has(duplicateKey(date, amountCents, name));
      parsedRows.push({
        id: `imp_ofx_${idx}_${date}`,
        date,
        name,
        amountCents,
        kind: isIncome ? 'income' : 'expense',
        category,
        ...(brand ? { detectedBrandId: brand.id } : {}),
        possibleDuplicate: isDup,
        selected: !isDup,
        notes: 'Importado via OFX',
      });
    });
    return parsedRows;
  }

  // CSV format (auto-detect ';' vs ',' vs tab)
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lines.length === 0) return [];

  const first = lines[0];
  const sep =
    (first.match(/;/g)?.length ?? 0) >= (first.match(/,/g)?.length ?? 0) && first.includes(';')
      ? ';'
      : first.includes('\t')
        ? '\t'
        : ',';

  const headerCols = splitDelimitedLine(first, sep).map((h) => h.toLowerCase());
  const looksLikeHeader = headerCols.some((h) =>
    /data|date|valor|amount|descri|title|memo|estabelec|lan[cç]amento|nome/.test(h),
  );

  let dateIdx = -1;
  let nameIdx = -1;
  let amountIdx = -1;

  if (looksLikeHeader) {
    dateIdx = headerCols.findIndex((h) => /data|date|dt/.test(h));
    nameIdx = headerCols.findIndex((h) => /descri|title|estabelec|memo|nome|hist[oó]rico|lan[cç]amento/.test(h));
    amountIdx = headerCols.findIndex((h) => /valor|amount|total|quantia/.test(h));
  }

  const dataLines = looksLikeHeader ? lines.slice(1) : lines;
  // Heuristic fallback when no header is matched
  if (dateIdx < 0) dateIdx = 0;
  if (amountIdx < 0) amountIdx = headerCols.length >= 3 ? headerCols.length - 1 : 2;
  if (nameIdx < 0) nameIdx = headerCols.length >= 3 ? 1 : 1;

  dataLines.forEach((line, idx) => {
    const cols = splitDelimitedLine(line, sep);
    if (cols.length < 2) return;
    const rawDate = cols[dateIdx] ?? '';
    const date = parseFlexibleDate(rawDate);
    if (!date) return;

    const rawAmount = cols[amountIdx] ?? '';
    const signedCents = parseSignedAmountFlexible(rawAmount);
    if (signedCents === 0) return;

    const rawName = (cols[nameIdx] ?? 'Lançamento').replace(/^["']|["']$/g, '').trim();
    const name = (rawName || 'Lançamento').slice(0, 80);

    // For bank statements: negative = expense, positive = income.
    // Nubank card CSV exports positive amounts for charges! If header has "title" and no negative values at all, caller can toggle or flip.
    const isIncome = signedCents > 0 && !(looksLikeHeader && headerCols.includes('title') && headerCols.includes('amount'));
    const amountCents = Math.abs(signedCents);
    const brand = matchFinanceBrandByName(name);
    let category = guessCategoryFromMerchant(name, isIncome);
    if (!isIncome && brand && brand.kind !== 'income' && category === 'outros') {
      category = brand.category;
    }
    const isDup = existingKeys.has(duplicateKey(date, amountCents, name));

    parsedRows.push({
      id: `imp_csv_${idx}_${date}`,
      date,
      name,
      amountCents,
      kind: isIncome ? 'income' : 'expense',
      category,
      ...(brand ? { detectedBrandId: brand.id } : {}),
      possibleDuplicate: isDup,
      selected: !isDup,
      notes: 'Importado via CSV',
    });
  });

  return parsedRows;
}

export function buildItemsFromImport(
  rows: readonly ImportedStatementRow[],
  targetAccountId: string | undefined,
  markPaid = true,
): FinanceItem[] {
  return rows
    .filter((r) => r.selected && r.amountCents > 0)
    .map((r) => {
      const brand = r.detectedBrandId ? getFinanceBrand(r.detectedBrandId) : undefined;
      const catColor = getCategoryMeta(r.category).color;
      return {
        id: makeFinanceItemId(),
        name: r.name.slice(0, 80),
        amountCents: Math.round(r.amountCents),
        kind: r.kind,
        cycle: 'once',
        category: r.category,
        startDate: r.date,
        ...(brand ? { icon: brand.id } : {}),
        color: brand ? brand.color : catColor,
        ...(targetAccountId ? { accountId: targetAccountId } : {}),
        ...(r.notes ? { notes: r.notes } : {}),
        active: true,
        autoPay: false,
        paidDates: markPaid ? [r.date] : [],
      };
    });
}

/** Ensures every expense category label is easily accessible for UI filters. */
export const EXPENSE_CATEGORIES = FINANCE_CATEGORIES.filter((c) => c.flow === 'expense');
export const INCOME_CATEGORIES = FINANCE_CATEGORIES.filter((c) => c.flow === 'income');
