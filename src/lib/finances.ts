import { randomToken } from './randomId.ts';
import {
  FINANCE_BANK_BRANDS,
  FINANCE_BRANDS,
  FINANCE_BRAND_GROUPS,
  getFinanceBrand,
  getFinanceBrandImagePath,
  matchFinanceBankBrand,
  matchFinanceBrandByName,
  resolveFinanceBrand,
  searchFinanceBrands,
  type FinanceBrandGroup,
  type FinanceBrandPreset,
} from '../data/financeBrands.ts';
import {
  FINANCE_CARD_PRESETS,
  getFinanceCardPreset,
  getFinanceCardsForBank,
  resolveFinanceCardArt,
  type FinanceCardPreset,
} from '../data/financeCards.ts';
import type { Note } from '../types/note.ts';

export {
  FINANCE_BANK_BRANDS,
  FINANCE_BRANDS,
  FINANCE_BRAND_GROUPS,
  FINANCE_CARD_PRESETS,
  getFinanceBrand,
  getFinanceBrandImagePath,
  getFinanceCardPreset,
  getFinanceCardsForBank,
  matchFinanceBankBrand,
  matchFinanceBrandByName,
  resolveFinanceBrand,
  resolveFinanceCardArt,
  searchFinanceBrands,
  type FinanceBrandGroup,
  type FinanceBrandPreset,
  type FinanceCardPreset,
};

/* ───────────────────────────── Types ───────────────────────────── */

export type CurrencyCode = 'BRL' | 'USD' | 'EUR';
export type FinanceKind = 'subscription' | 'expense' | 'income' | 'transfer';
export type ExpenseNature = 'essential' | 'lifestyle' | 'savings';
export type BillingCycle =
  | 'monthly'
  | 'yearly'
  | 'weekly'
  | 'quarterly'
  | 'semiannual'
  | 'once';
export type FinanceCategory =
  | 'streaming'
  | 'software'
  | 'moradia'
  | 'transporte'
  | 'alimentacao'
  | 'saude'
  | 'educacao'
  | 'lazer'
  | 'outros'
  | 'salario'
  | 'freelance'
  | 'investimentos'
  | 'reembolso'
  | 'transferencia';

export type AccountType = 'checking' | 'credit' | 'savings' | 'cash' | 'investment';

export interface FinanceAccount {
  id: string;
  name: string;
  type: AccountType;
  /** Optional bank/broker institution name (e.g. Nubank, Itaú, Inter). */
  institution?: string;
  /** Optional bank brand preset ID (e.g. 'nubank', 'inter') or media:<id> image. */
  icon?: string;
  /** Optional credit card visual preset ID (e.g. 'nubank-ultravioleta') or media:<id> image. */
  cardArt?: string;
  /** Valid 6-digit hex accent color (#rrggbb). */
  color?: string;
  /** Balance in integer cents at the start of `balanceDate` (can be negative). */
  balanceCents: number;
  /** Day the typed balance was true. What is paid from it on is added; what came before is in it. */
  balanceDate?: string;
  /** Credit limit in integer cents (used when type === 'credit'). */
  creditLimitCents?: number;
  /** Credit card closing day (1..31). */
  closingDay?: number;
  /** Credit card due day (1..31). */
  dueDay?: number;
  archived?: boolean;
}

export interface GoalEntry {
  id: string;
  date: string;
  /** Positive for deposit (aporte), negative for withdrawal (resgate). */
  deltaCents: number;
  note?: string;
  /** Optional source/destination account linked when recording the entry. */
  accountId?: string;
}

export interface FinanceGoal {
  id: string;
  name: string;
  targetCents: number;
  currentCents: number;
  /** Optional target ISO date YYYY-MM-DD. */
  deadline?: string;
  /** Valid 6-digit hex accent color (#rrggbb). */
  color?: string;
  /** Short emoji or monogram. */
  icon?: string;
  notes?: string;
  /** Optional log of deposits and withdrawals (newest first). */
  history?: GoalEntry[];
}

export interface BudgetRule {
  essentialPct: number;
  lifestylePct: number;
  savingsPct: number;
}

export interface FinanceItem {
  id: string;
  name: string;
  /** Stored as integer minor units (centavos / cents) to prevent float drift. */
  amountCents: number;
  kind: FinanceKind;
  cycle: BillingCycle;
  category: FinanceCategory;
  /** First charge / due / receipt date in local ISO format (YYYY-MM-DD). */
  startDate: string;
  /** Optional installment count (>= 2) for parcelado expenses (billed monthly). */
  installments?: number;
  /** Preset brand key (e.g. 'netflix', 'spotify') or short emoji/monogram. */
  icon?: string;
  /** Valid 6-digit hex accent color (#rrggbb). */
  color?: string;
  /** Optional linked account/card ID (or source account for transfers). */
  accountId?: string;
  /** Optional destination account/card ID when `kind === 'transfer'`. */
  toAccountId?: string;
  /** Optional credit card invoice due month (`YYYY-MM`) for bill payments or shifted purchases. */
  billMonth?: string;
  /** Optional 50/30/20 budget bucket override. */
  nature?: ExpenseNature;
  /** Optional short lowercase tags for grouping (e.g. 'viagem', 'trabalho'). */
  tags?: string[];
  /** Single-occurrence amount overrides keyed by ISO date (`YYYY-MM-DD`) in integer cents. */
  amountOverrides?: Record<string, number>;
  /** Optional payment method label (e.g. 'Nubank', 'Pix', 'Cartão'). */
  paymentMethod?: string;
  notes?: string;
  /** Paused subscriptions stay listed under "Lançamentos" without future occurrences. */
  active: boolean;
  /** When it was paused: from that day until the day it came back, which is charged again. */
  pauses?: { from: string; to?: string }[];
  /** Optional ISO date YYYY-MM-DD after which recurrences stop. */
  endDate?: string;
  /**
   * When true (default for recurring subscriptions), occurrences strictly before
   * today are considered automatically paid/received unless listed in `unpaidDates`.
   */
  autoPay?: boolean;
  /** Occurrence ISO dates explicitly marked paid/received. */
  paidDates: string[];
  /** Occurrence ISO dates explicitly marked unpaid (overrides autoPay). */
  unpaidDates?: string[];
}

export interface FinancesData {
  version: 1;
  currency: CurrencyCode;
  /** Optional monthly spending ceiling in integer cents. */
  monthlyBudgetCents?: number;
  /** Optional per-category monthly spending limits in integer cents. */
  categoryBudgets?: Partial<Record<FinanceCategory, number>>;
  /** Optional 50/30/20 rule target percentages (must sum to 100). */
  budgetRule?: BudgetRule;
  /** Privacy toggle to mask monetary amounts in the UI. */
  hideValues?: boolean;
  /** Optional bank accounts, wallets, and credit cards. */
  accounts?: FinanceAccount[];
  /** Optional savings goals / caixinhas. */
  goals?: FinanceGoal[];
  items: FinanceItem[];
}

export type OccurrenceStatus = 'paid' | 'today' | 'upcoming' | 'overdue';

export interface FinanceOccurrence {
  /** Stable identifier `${item.id}@${date}`. */
  key: string;
  item: FinanceItem;
  date: string;
  day: number;
  amountCents: number;
  paid: boolean;
  status: OccurrenceStatus;
  installmentIndex?: number;
  installmentTotal?: number;
  /** True when this occurrence uses a single-date amount override. */
  overridden?: boolean;
}

export interface CategoryBreakdown {
  category: FinanceCategory;
  amountCents: number;
  count: number;
  share: number;
  budgetCents?: number;
  budgetPercent?: number | null;
}

export interface MonthFinanceSummary {
  totalCents: number;
  paidCents: number;
  remainingCents: number;
  overdueCents: number;
  paidCount: number;
  upcomingCount: number;
  overdueCount: number;
  recurringMonthlyEstimateCents: number;
  annualizedRecurringCents: number;
  budgetCents: number;
  budgetPercent: number | null;
  byCategory: CategoryBreakdown[];
  incomeTotalCents: number;
  incomeReceivedCents: number;
  incomePendingCents: number;
  incomeCount: number;
  recurringMonthlyIncomeCents: number;
  transferTotalCents: number;
  netBalanceCents: number;
  realizedBalanceCents: number;
  savingsRatePercent: number | null;
}

export interface AccountMonthSummary {
  account: FinanceAccount;
  monthInflowCents: number;
  monthOutflowCents: number;
  paidInflowCents: number;
  paidOutflowCents: number;
  unpaidOutflowCents: number;
  transferInCents: number;
  transferOutCents: number;
  itemCount: number;
  currentBalanceCents: number;
  projectedBalanceCents: number;
  statementCents: number;
  availableLimitCents: number | null;
  limitPercent: number | null;
}

export interface AccountsPortfolioSummary {
  accounts: AccountMonthSummary[];
  totalAssetsCents: number;
  totalCreditStatementCents: number;
  netWorthCents: number;
}

export interface GoalProgress {
  goal: FinanceGoal;
  percent: number;
  remainingCents: number;
  completed: boolean;
  monthsLeft: number | null;
  suggestedMonthlyCents: number | null;
}

export interface UpcomingFinanceEntry {
  key: string;
  noteId: string;
  noteTitle: string;
  currency: CurrencyCode;
  occurrence: FinanceOccurrence;
}

export interface MyDayFinancesOverview {
  entries: UpcomingFinanceEntry[];
  /** Remaining unpaid amount in the current month per currency across unlocked pages. */
  remainingByCurrency: Partial<Record<CurrencyCode, number>>;
  pageCount: number;
  primaryNoteId: string | null;
  overdueCount: number;
  todayCount: number;
}

export interface FinanceServicePreset {
  id: string;
  name: string;
  monogram: string;
  color: string;
  tileBg: string;
  tileInk: string;
  category: FinanceCategory;
  cycle: BillingCycle;
  kind: FinanceKind;
  suggestedCents?: number;
}

/* ─────────────────────────── Constants ─────────────────────────── */

/** Some 1.8 MB of them. The cloud takes pages of up to 2 MB. */
export const MAX_FINANCE_ITEMS = 6000;
/** Accounts saved before balances had a date: the month this page came out in. */
export const FIRST_BALANCE_DATE = '2026-12-01';
export const MAX_FINANCE_ACCOUNTS = 30;
export const MAX_FINANCE_GOALS = 30;
export const MAX_GOAL_HISTORY = 100;
export const MAX_AMOUNT_CENTS = 999_999_999_99;

export const DEFAULT_BUDGET_RULE: BudgetRule = {
  essentialPct: 50,
  lifestylePct: 30,
  savingsPct: 20,
};

export const EXPENSE_NATURE_META: readonly {
  id: ExpenseNature;
  label: string;
  shortLabel: string;
  color: string;
  description: string;
}[] = [
  {
    id: 'essential',
    label: 'Essenciais',
    shortLabel: 'Essencial',
    color: '#2563EB',
    description: 'Moradia, contas, mercado, transporte, saúde e educação',
  },
  {
    id: 'lifestyle',
    label: 'Estilo de vida',
    shortLabel: 'Desejos',
    color: '#9333EA',
    description: 'Streaming, lazer, apps, restaurantes e compras livres',
  },
  {
    id: 'savings',
    label: 'Invest. & Metas',
    shortLabel: 'Futuro',
    color: '#16A34A',
    description: 'Aportes em reservas, caixinhas e investimentos',
  },
] as const;

export const FINANCE_ACCOUNT_TYPES: readonly {
  id: AccountType;
  label: string;
  shortLabel: string;
  color: string;
}[] = [
  { id: 'checking', label: 'Conta corrente', shortLabel: 'Conta', color: '#2563EB' },
  { id: 'credit', label: 'Cartão de crédito', shortLabel: 'Cartão', color: '#7C3AED' },
  { id: 'savings', label: 'Poupança / Reserva', shortLabel: 'Reserva', color: '#16A34A' },
  { id: 'investment', label: 'Investimentos', shortLabel: 'Invest.', color: '#0284C7' },
  { id: 'cash', label: 'Dinheiro / Carteira', shortLabel: 'Dinheiro', color: '#CA8A04' },
] as const;

export const FINANCE_CURRENCIES: readonly {
  code: CurrencyCode;
  symbol: string;
  label: string;
  thousandsSep: string;
  decimalSep: string;
  spaceAfterSymbol: boolean;
}[] = [
  {
    code: 'BRL',
    symbol: 'R$',
    label: 'Real (R$)',
    thousandsSep: '.',
    decimalSep: ',',
    spaceAfterSymbol: true,
  },
  {
    code: 'USD',
    symbol: '$',
    label: 'Dólar ($)',
    thousandsSep: ',',
    decimalSep: '.',
    spaceAfterSymbol: false,
  },
  {
    code: 'EUR',
    symbol: '€',
    label: 'Euro (€)',
    thousandsSep: '.',
    decimalSep: ',',
    spaceAfterSymbol: true,
  },
] as const;

export const FINANCE_CYCLES: readonly {
  id: BillingCycle;
  label: string;
  shortLabel: string;
}[] = [
  { id: 'monthly', label: 'Mensal', shortLabel: 'Mensal' },
  { id: 'yearly', label: 'Anual', shortLabel: 'Anual' },
  { id: 'weekly', label: 'Semanal', shortLabel: 'Semanal' },
  { id: 'quarterly', label: 'Trimestral', shortLabel: 'Trim.' },
  { id: 'semiannual', label: 'Semestral', shortLabel: 'Semest.' },
  { id: 'once', label: 'Avulso', shortLabel: 'Avulso' },
] as const;

export const FINANCE_CATEGORIES: readonly {
  id: FinanceCategory;
  label: string;
  color: string;
  flow: 'expense' | 'income' | 'transfer';
}[] = [
  { id: 'streaming', label: 'Streaming', color: '#E50914', flow: 'expense' },
  { id: 'software', label: 'Apps & IA', color: '#2563EB', flow: 'expense' },
  { id: 'moradia', label: 'Casa & Contas', color: '#6366F1', flow: 'expense' },
  { id: 'alimentacao', label: 'Alimentação', color: '#EA580C', flow: 'expense' },
  { id: 'transporte', label: 'Transporte', color: '#0284C7', flow: 'expense' },
  { id: 'saude', label: 'Saúde & Treino', color: '#16A34A', flow: 'expense' },
  { id: 'educacao', label: 'Educação', color: '#9333EA', flow: 'expense' },
  { id: 'lazer', label: 'Lazer', color: '#DB2777', flow: 'expense' },
  { id: 'outros', label: 'Outros', color: '#64748B', flow: 'expense' },
  { id: 'salario', label: 'Salário', color: '#15803D', flow: 'income' },
  { id: 'freelance', label: 'Freelance / Extra', color: '#0D9488', flow: 'income' },
  { id: 'investimentos', label: 'Rendimentos', color: '#0284C7', flow: 'income' },
  { id: 'reembolso', label: 'Reembolso / Pix', color: '#65A30D', flow: 'income' },
  { id: 'transferencia', label: 'Transferência', color: '#4F46E5', flow: 'transfer' },
] as const;

export function getDefaultNatureForCategory(category: FinanceCategory): ExpenseNature {
  switch (category) {
    case 'moradia':
    case 'alimentacao':
    case 'transporte':
    case 'saude':
    case 'educacao':
      return 'essential';
    case 'investimentos':
      return 'savings';
    default:
      return 'lifestyle';
  }
}

export function getItemNature(item: Pick<FinanceItem, 'nature' | 'category'>): ExpenseNature {
  return item.nature ?? getDefaultNatureForCategory(item.category);
}

export const FINANCE_SERVICE_PRESETS: readonly FinanceServicePreset[] = FINANCE_BRANDS;

const VALID_CURRENCIES = new Set<CurrencyCode>(['BRL', 'USD', 'EUR']);
const VALID_KINDS = new Set<FinanceKind>(['subscription', 'expense', 'income', 'transfer']);
const VALID_NATURES = new Set<ExpenseNature>(['essential', 'lifestyle', 'savings']);
const VALID_ACCOUNT_TYPES = new Set<AccountType>([
  'checking',
  'credit',
  'savings',
  'cash',
  'investment',
]);
const VALID_CYCLES = new Set<BillingCycle>([
  'monthly',
  'yearly',
  'weekly',
  'quarterly',
  'semiannual',
  'once',
]);
const VALID_CATEGORIES = new Set<FinanceCategory>(
  FINANCE_CATEGORIES.map((c) => c.id),
);
const CURRENCY_MAP = new Map(FINANCE_CURRENCIES.map((c) => [c.code, c]));
const CYCLE_MAP = new Map(FINANCE_CYCLES.map((c) => [c.id, c]));
const CATEGORY_MAP = new Map(FINANCE_CATEGORIES.map((c) => [c.id, c]));
const ACCOUNT_TYPE_MAP = new Map(FINANCE_ACCOUNT_TYPES.map((t) => [t.id, t]));

const MONTHS_PT = [
  'Janeiro',
  'Fevereiro',
  'Março',
  'Abril',
  'Maio',
  'Junho',
  'Julho',
  'Agosto',
  'Setembro',
  'Outubro',
  'Novembro',
  'Dezembro',
] as const;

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

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const YEAR_MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

/* ─────────────────────────── Date Helpers ─────────────────────────── */

export function isValidIsoDate(val: unknown): val is string {
  if (typeof val !== 'string' || !ISO_DATE_RE.test(val)) return false;
  const [y, m, d] = val.split('-').map((n) => Number.parseInt(n, 10));
  if (m < 1 || m > 12 || d < 1 || d > 31) return false;
  const maxDay = daysInMonth(y, m - 1);
  return d <= maxDay;
}

export function daysInMonth(year: number, monthIndex0: number): number {
  return new Date(year, monthIndex0 + 1, 0).getDate();
}

export function clampDayToMonth(year: number, monthIndex0: number, day: number): number {
  const maxDay = daysInMonth(year, monthIndex0);
  return Math.max(1, Math.min(maxDay, Math.trunc(day)));
}

export function formatIsoDate(year: number, monthIndex0: number, day: number): string {
  const y = String(year).padStart(4, '0');
  const m = String(monthIndex0 + 1).padStart(2, '0');
  const d = String(day).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function parseIsoDateParts(iso: string): { year: number; monthIndex0: number; day: number } {
  const parts = iso.split('-').map((n) => Number.parseInt(n, 10));
  return {
    year: parts[0] || 2026,
    monthIndex0: (parts[1] || 1) - 1,
    day: parts[2] || 1,
  };
}

export function shiftIsoDateDays(iso: string, deltaDays: number): string {
  const { year, monthIndex0, day } = parseIsoDateParts(iso);
  const dt = new Date(year, monthIndex0, day + deltaDays);
  return formatIsoDate(dt.getFullYear(), dt.getMonth(), dt.getDate());
}

function isoToUtcEpochDay(iso: string): number {
  const { year, monthIndex0, day } = parseIsoDateParts(iso);
  return Math.floor(Date.UTC(year, monthIndex0, day) / 86_400_000);
}

export function diffIsoDays(fromIso: string, toIso: string): number {
  return isoToUtcEpochDay(toIso) - isoToUtcEpochDay(fromIso);
}

export function getMonthNamePt(monthIndex0: number): string {
  const idx = ((monthIndex0 % 12) + 12) % 12;
  return MONTHS_PT[idx];
}

export function formatShortDateLabelPt(iso: string, todayIso: string): string {
  const diff = diffIsoDays(todayIso, iso);
  const { monthIndex0, day } = parseIsoDateParts(iso);
  const dateShort = `${day} ${MONTHS_SHORT_PT[monthIndex0] ?? ''}`.trim();
  if (diff === 0) return `Hoje, ${dateShort}`;
  if (diff === 1) return `Amanhã, ${dateShort}`;
  if (diff === -1) return `Ontem, ${dateShort}`;
  return dateShort;
}

export function getTodayIsoLocal(): string {
  const now = new Date();
  return formatIsoDate(now.getFullYear(), now.getMonth(), now.getDate());
}

/* ─────────────────────────── Lookups ─────────────────────────── */

export function getFinancePreset(key: string | undefined): FinanceServicePreset | undefined {
  return getFinanceBrand(key);
}

export function getCycleLabel(cycle: BillingCycle, short = false): string {
  const found = CYCLE_MAP.get(cycle);
  if (!found) return 'Mensal';
  return short ? found.shortLabel : found.label;
}

export function getCategoryMeta(category: FinanceCategory): {
  id: FinanceCategory;
  label: string;
  color: string;
} {
  return CATEGORY_MAP.get(category) ?? FINANCE_CATEGORIES[FINANCE_CATEGORIES.length - 1];
}

/* ─────────────────────────── Money Helpers ─────────────────────────── */

export interface MoneyParts {
  negative: boolean;
  symbol: string;
  whole: string;
  decimal: string;
  formatted: string;
}

export function formatMoneyParts(cents: number, currency: CurrencyCode = 'BRL'): MoneyParts {
  const meta = CURRENCY_MAP.get(currency) ?? FINANCE_CURRENCIES[0];
  const safe = Number.isFinite(cents) ? Math.round(cents) : 0;
  const negative = safe < 0;
  const abs = Math.abs(safe);
  const wholeInt = Math.floor(abs / 100);
  const decInt = abs % 100;

  const wholeStr = String(wholeInt).replace(/\B(?=(\d{3})+(?!\d))/g, meta.thousandsSep);
  const decimalStr = `${meta.decimalSep}${String(decInt).padStart(2, '0')}`;
  const sign = negative ? '-' : '';
  // One that a line does not break at: the symbol stays with its sum.
  const sep = meta.spaceAfterSymbol ? '\u00a0' : '';
  const formatted = `${sign}${meta.symbol}${sep}${wholeStr}${decimalStr}`;

  return {
    negative,
    symbol: meta.symbol,
    whole: wholeStr,
    decimal: decimalStr,
    formatted,
  };
}

export function formatMoney(cents: number, currency: CurrencyCode = 'BRL'): string {
  return formatMoneyParts(cents, currency).formatted;
}

/** Text that leaves the app, where a space that looks like the others and is not would get in the way. */
export function withPlainSpaces(text: string): string {
  return text.replace(/\u00a0/g, ' ');
}

/**
 * Parses user-typed monetary values in pt-BR or en-US formats into positive integer cents.
 * Examples: "31,98" -> 3198, "31.98" -> 3198, "1.250,50" -> 125050, "R$ 50" -> 5000.
 */
export function parseMoneyInputToCents(raw: string): number {
  const cleaned = raw.replace(/[^\d.,]/g, '').trim();
  if (!cleaned) return 0;

  const lastComma = cleaned.lastIndexOf(',');
  const lastDot = cleaned.lastIndexOf('.');
  let normalized: string;

  if (lastComma > -1 && lastDot > -1) {
    // Whichever appears last is the decimal separator.
    if (lastComma > lastDot) {
      normalized = cleaned.replace(/\./g, '').replace(',', '.');
    } else {
      normalized = cleaned.replace(/,/g, '');
    }
  } else if (lastComma > -1) {
    const after = cleaned.slice(lastComma + 1);
    normalized = after.length <= 2 ? cleaned.replace(',', '.') : cleaned.replace(/,/g, '');
  } else if (lastDot > -1) {
    const after = cleaned.slice(lastDot + 1);
    normalized = after.length <= 2 ? cleaned : cleaned.replace(/\./g, '');
  } else {
    normalized = cleaned;
  }

  const parsed = Number.parseFloat(normalized);
  if (!Number.isFinite(parsed) || parsed <= 0) return 0;
  return Math.min(MAX_AMOUNT_CENTS, Math.round(parsed * 100));
}

export function parseSignedMoneyInputToCents(raw: string): number {
  const isNegative = raw.trim().startsWith('-');
  const abs = parseMoneyInputToCents(raw);
  return isNegative ? -abs : abs;
}

export function formatCentsForInput(cents: number, currency: CurrencyCode = 'BRL'): string {
  if (!Number.isFinite(cents) || cents <= 0) return '';
  const meta = CURRENCY_MAP.get(currency) ?? FINANCE_CURRENCIES[0];
  const fixed = (Math.round(cents) / 100).toFixed(2);
  return meta.decimalSep === ',' ? fixed.replace('.', ',') : fixed;
}

export function formatSignedCentsForInput(cents: number, currency: CurrencyCode = 'BRL'): string {
  if (!Number.isFinite(cents) || cents === 0) return '0,00';
  const meta = CURRENCY_MAP.get(currency) ?? FINANCE_CURRENCIES[0];
  const fixed = (Math.round(Math.abs(cents)) / 100).toFixed(2);
  const formatted = meta.decimalSep === ',' ? fixed.replace('.', ',') : fixed;
  return cents < 0 ? `-${formatted}` : formatted;
}

export function getAccountTypeMeta(type: AccountType): {
  id: AccountType;
  label: string;
  shortLabel: string;
  color: string;
} {
  return ACCOUNT_TYPE_MAP.get(type) ?? FINANCE_ACCOUNT_TYPES[0];
}

/* ─────────────────────────── Parsing & Serialization ─────────────────────────── */

export function createDefaultFinancesData(): FinancesData {
  return {
    version: 1,
    currency: 'BRL',
    items: [],
  };
}

export function makeFinanceItemId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `fin_${crypto.randomUUID().slice(0, 8)}`;
  }
  return `fin_${Date.now().toString(36)}_${randomToken(4)}`;
}

export function makeFinanceAccountId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `acc_${crypto.randomUUID().slice(0, 8)}`;
  }
  return `acc_${Date.now().toString(36)}_${randomToken(4)}`;
}

export function makeFinanceGoalId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `goal_${crypto.randomUUID().slice(0, 8)}`;
  }
  return `goal_${Date.now().toString(36)}_${randomToken(4)}`;
}

export function makeGoalEntryId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `ge_${crypto.randomUUID().slice(0, 8)}`;
  }
  return `ge_${Date.now().toString(36)}_${randomToken(4)}`;
}

export function isValidYearMonth(val: unknown): val is string {
  return typeof val === 'string' && YEAR_MONTH_RE.test(val);
}

function sanitizeDateList(val: unknown): string[] {
  if (!Array.isArray(val)) return [];
  const unique = new Set<string>();
  for (const entry of val) {
    if (isValidIsoDate(entry)) {
      unique.add(entry);
      if (unique.size >= 400) break;
    }
  }
  return Array.from(unique).sort();
}

function sanitizePauses(val: unknown): { from: string; to?: string }[] | undefined {
  if (!Array.isArray(val)) return undefined;
  const out: { from: string; to?: string }[] = [];
  for (const entry of val.slice(-60)) {
    const rec = (entry ?? {}) as Record<string, unknown>;
    if (!isValidIsoDate(rec.from)) continue;
    if (rec.to === undefined) out.push({ from: rec.from });
    else if (isValidIsoDate(rec.to) && rec.to > rec.from) out.push({ from: rec.from, to: rec.to });
  }
  return out.length > 0 ? out : undefined;
}

function sanitizeTags(val: unknown): string[] {
  if (!Array.isArray(val)) return [];
  const unique = new Set<string>();
  for (const entry of val) {
    if (typeof entry !== 'string') continue;
    const cleaned = entry.trim().toLowerCase().replace(/^#+/, '').slice(0, 24);
    if (cleaned) {
      unique.add(cleaned);
      if (unique.size >= 8) break;
    }
  }
  return Array.from(unique);
}

function sanitizeAmountOverrides(val: unknown): Record<string, number> | undefined {
  if (!val || typeof val !== 'object' || Array.isArray(val)) return undefined;
  const out: Record<string, number> = {};
  let count = 0;
  for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
    if (count >= 240) break;
    if (isValidIsoDate(k) && typeof v === 'number' && Number.isFinite(v) && v >= 0) {
      out[k] = Math.min(MAX_AMOUNT_CENTS, Math.round(v));
      count += 1;
    }
  }
  return count > 0 ? out : undefined;
}

function sanitizeBudgetRule(val: unknown): BudgetRule | undefined {
  if (!val || typeof val !== 'object' || Array.isArray(val)) return undefined;
  const rec = val as Record<string, unknown>;
  const e = typeof rec.essentialPct === 'number' && Number.isFinite(rec.essentialPct) ? Math.round(rec.essentialPct) : NaN;
  const l = typeof rec.lifestylePct === 'number' && Number.isFinite(rec.lifestylePct) ? Math.round(rec.lifestylePct) : NaN;
  const s = typeof rec.savingsPct === 'number' && Number.isFinite(rec.savingsPct) ? Math.round(rec.savingsPct) : NaN;
  if (Number.isNaN(e) || Number.isNaN(l) || Number.isNaN(s)) return undefined;
  if (e < 0 || l < 0 || s < 0 || e + l + s !== 100) return undefined;
  return { essentialPct: e, lifestylePct: l, savingsPct: s };
}

function normalizeColor(val: unknown): string | undefined {
  if (typeof val !== 'string') return undefined;
  const trimmed = val.trim();
  if (HEX_COLOR_RE.test(trimmed)) return trimmed.toUpperCase();
  return undefined;
}

function sanitizeShortText(val: unknown, maxLen: number): string | undefined {
  if (typeof val !== 'string') return undefined;
  const trimmed = val.trim().slice(0, maxLen);
  return trimmed.length > 0 ? trimmed : undefined;
}

function sanitizeDayOfMonth(val: unknown): number | undefined {
  if (typeof val !== 'number' || !Number.isFinite(val)) return undefined;
  const d = Math.trunc(val);
  return d >= 1 && d <= 31 ? d : undefined;
}

export function parseFinancesData(raw: string): FinancesData {
  if (!raw || typeof raw !== 'string') return createDefaultFinancesData();
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return createDefaultFinancesData();
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return createDefaultFinancesData();
  }

  const obj = parsed as Record<string, unknown>;
  const currency: CurrencyCode =
    typeof obj.currency === 'string' && VALID_CURRENCIES.has(obj.currency as CurrencyCode)
      ? (obj.currency as CurrencyCode)
      : 'BRL';

  const rawBudget =
    typeof obj.monthlyBudgetCents === 'number' &&
    Number.isFinite(obj.monthlyBudgetCents) &&
    obj.monthlyBudgetCents > 0
      ? Math.min(MAX_AMOUNT_CENTS, Math.round(obj.monthlyBudgetCents))
      : undefined;

  const budgetRule = sanitizeBudgetRule(obj.budgetRule);
  const hideValues = typeof obj.hideValues === 'boolean' && obj.hideValues ? true : undefined;

  // Per-category monthly budgets
  let categoryBudgets: Partial<Record<FinanceCategory, number>> | undefined;
  if (obj.categoryBudgets && typeof obj.categoryBudgets === 'object' && !Array.isArray(obj.categoryBudgets)) {
    const cleanBudgets: Partial<Record<FinanceCategory, number>> = {};
    for (const [k, v] of Object.entries(obj.categoryBudgets as Record<string, unknown>)) {
      if (
        VALID_CATEGORIES.has(k as FinanceCategory) &&
        typeof v === 'number' &&
        Number.isFinite(v) &&
        v > 0
      ) {
        cleanBudgets[k as FinanceCategory] = Math.min(MAX_AMOUNT_CENTS, Math.round(v));
      }
    }
    if (Object.keys(cleanBudgets).length > 0) {
      categoryBudgets = cleanBudgets;
    }
  }

  // Bank accounts & credit cards
  const seenAccountIds = new Set<string>();
  const accounts: FinanceAccount[] = [];
  if (Array.isArray(obj.accounts)) {
    for (const entry of obj.accounts) {
      if (accounts.length >= MAX_FINANCE_ACCOUNTS) break;
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
      const rec = entry as Record<string, unknown>;
      const rawId = sanitizeShortText(rec.id, 64) ?? makeFinanceAccountId();
      const id = seenAccountIds.has(rawId) ? makeFinanceAccountId() : rawId;
      seenAccountIds.add(id);

      const name = sanitizeShortText(rec.name, 60) ?? 'Conta';
      const institution = sanitizeShortText(rec.institution, 40);
      const icon = sanitizeShortText(rec.icon, 64);
      const type: AccountType =
        typeof rec.type === 'string' && VALID_ACCOUNT_TYPES.has(rec.type as AccountType)
          ? (rec.type as AccountType)
          : 'checking';
      const cardArt = type === 'credit' ? sanitizeShortText(rec.cardArt, 64) : undefined;
      const balanceCents =
        typeof rec.balanceCents === 'number' && Number.isFinite(rec.balanceCents)
          ? Math.max(-MAX_AMOUNT_CENTS, Math.min(MAX_AMOUNT_CENTS, Math.round(rec.balanceCents)))
          : 0;
      const balanceDate =
        isValidIsoDate(rec.balanceDate) && rec.balanceDate >= '2000-01-01' && rec.balanceDate <= '2100-12-31'
          ? rec.balanceDate
          : undefined;
      const creditLimitCents =
        type === 'credit' &&
        typeof rec.creditLimitCents === 'number' &&
        Number.isFinite(rec.creditLimitCents) &&
        rec.creditLimitCents > 0
          ? Math.min(MAX_AMOUNT_CENTS, Math.round(rec.creditLimitCents))
          : undefined;
      const closingDay = type === 'credit' ? sanitizeDayOfMonth(rec.closingDay) : undefined;
      const dueDay = type === 'credit' ? sanitizeDayOfMonth(rec.dueDay) : undefined;
      const color = normalizeColor(rec.color);
      const archived = typeof rec.archived === 'boolean' && rec.archived ? true : undefined;

      accounts.push({
        id,
        name,
        type,
        ...(institution ? { institution } : {}),
        ...(icon ? { icon } : {}),
        ...(cardArt ? { cardArt } : {}),
        ...(color ? { color } : {}),
        balanceCents,
        ...(balanceDate ? { balanceDate } : {}),
        ...(creditLimitCents ? { creditLimitCents } : {}),
        ...(closingDay ? { closingDay } : {}),
        ...(dueDay ? { dueDay } : {}),
        ...(archived ? { archived } : {}),
      });
    }
  }

  // Savings goals / caixinhas
  const seenGoalIds = new Set<string>();
  const goals: FinanceGoal[] = [];
  if (Array.isArray(obj.goals)) {
    for (const entry of obj.goals) {
      if (goals.length >= MAX_FINANCE_GOALS) break;
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
      const rec = entry as Record<string, unknown>;
      const rawId = sanitizeShortText(rec.id, 64) ?? makeFinanceGoalId();
      const id = seenGoalIds.has(rawId) ? makeFinanceGoalId() : rawId;
      seenGoalIds.add(id);

      const name = sanitizeShortText(rec.name, 60) ?? 'Meta';
      const targetCents =
        typeof rec.targetCents === 'number' && Number.isFinite(rec.targetCents) && rec.targetCents > 0
          ? Math.min(MAX_AMOUNT_CENTS, Math.round(rec.targetCents))
          : 100_00;
      const currentCents =
        typeof rec.currentCents === 'number' && Number.isFinite(rec.currentCents) && rec.currentCents >= 0
          ? Math.min(MAX_AMOUNT_CENTS, Math.round(rec.currentCents))
          : 0;
      const deadline = isValidIsoDate(rec.deadline) ? rec.deadline : undefined;
      const color = normalizeColor(rec.color);
      const icon = sanitizeShortText(rec.icon, 16);
      const notes = sanitizeShortText(rec.notes, 200);

      const history: GoalEntry[] = [];
      if (Array.isArray(rec.history)) {
        for (const hEntry of rec.history) {
          if (history.length >= MAX_GOAL_HISTORY) break;
          if (!hEntry || typeof hEntry !== 'object' || Array.isArray(hEntry)) continue;
          const hRec = hEntry as Record<string, unknown>;
          if (!isValidIsoDate(hRec.date)) continue;
          if (typeof hRec.deltaCents !== 'number' || !Number.isFinite(hRec.deltaCents) || hRec.deltaCents === 0) continue;
          const hId = sanitizeShortText(hRec.id, 64) ?? makeGoalEntryId();
          const hNote = sanitizeShortText(hRec.note, 120);
          const rawHAcc = sanitizeShortText(hRec.accountId, 64);
          const hAcc = rawHAcc && seenAccountIds.has(rawHAcc) ? rawHAcc : undefined;
          history.push({
            id: hId,
            date: hRec.date,
            deltaCents: Math.max(-MAX_AMOUNT_CENTS, Math.min(MAX_AMOUNT_CENTS, Math.round(hRec.deltaCents))),
            ...(hNote ? { note: hNote } : {}),
            ...(hAcc ? { accountId: hAcc } : {}),
          });
        }
      }

      goals.push({
        id,
        name,
        targetCents,
        currentCents,
        ...(deadline ? { deadline } : {}),
        ...(color ? { color } : {}),
        ...(icon ? { icon } : {}),
        ...(notes ? { notes } : {}),
        ...(history.length > 0 ? { history } : {}),
      });
    }
  }

  const fallbackStart = getTodayIsoLocal();
  const seenIds = new Set<string>();
  const items: FinanceItem[] = [];

  if (Array.isArray(obj.items)) {
    for (const entry of obj.items) {
      if (items.length >= MAX_FINANCE_ITEMS) break;
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
      const rec = entry as Record<string, unknown>;

      const rawId = sanitizeShortText(rec.id, 64) ?? makeFinanceItemId();
      const id = seenIds.has(rawId) ? makeFinanceItemId() : rawId;
      seenIds.add(id);

      const name = sanitizeShortText(rec.name, 80) ?? 'Sem nome';
      const amountCents =
        typeof rec.amountCents === 'number' && Number.isFinite(rec.amountCents) && rec.amountCents >= 0
          ? Math.min(MAX_AMOUNT_CENTS, Math.round(rec.amountCents))
          : 0;

      const kind: FinanceKind =
        typeof rec.kind === 'string' && VALID_KINDS.has(rec.kind as FinanceKind)
          ? (rec.kind as FinanceKind)
          : 'subscription';

      const cycle: BillingCycle =
        typeof rec.cycle === 'string' && VALID_CYCLES.has(rec.cycle as BillingCycle)
          ? (rec.cycle as BillingCycle)
          : kind === 'subscription'
            ? 'monthly'
            : 'once';

      const category: FinanceCategory =
        typeof rec.category === 'string' && VALID_CATEGORIES.has(rec.category as FinanceCategory)
          ? (rec.category as FinanceCategory)
          : kind === 'income'
            ? 'salario'
            : kind === 'transfer'
              ? 'transferencia'
              : 'outros';

      const startDate = isValidIsoDate(rec.startDate) ? rec.startDate : fallbackStart;
      const endDate =
        isValidIsoDate(rec.endDate) && rec.endDate >= startDate ? rec.endDate : undefined;

      const rawInstallments =
        typeof rec.installments === 'number' && Number.isFinite(rec.installments)
          ? Math.trunc(rec.installments)
          : undefined;
      const installments =
        kind !== 'income' && kind !== 'transfer' && rawInstallments !== undefined && rawInstallments >= 2
          ? Math.min(120, rawInstallments)
          : undefined;

      const icon = sanitizeShortText(rec.icon, 64);
      const color = normalizeColor(rec.color);
      const rawAccountId = sanitizeShortText(rec.accountId, 64);
      const accountId = rawAccountId && seenAccountIds.has(rawAccountId) ? rawAccountId : undefined;
      const rawToAccountId = sanitizeShortText(rec.toAccountId, 64);
      const toAccountId =
        kind === 'transfer' && rawToAccountId && seenAccountIds.has(rawToAccountId) && rawToAccountId !== accountId
          ? rawToAccountId
          : undefined;
      const billMonth = isValidYearMonth(rec.billMonth) ? rec.billMonth : undefined;
      const nature: ExpenseNature | undefined =
        typeof rec.nature === 'string' && VALID_NATURES.has(rec.nature as ExpenseNature)
          ? (rec.nature as ExpenseNature)
          : undefined;
      const tags = sanitizeTags(rec.tags);
      const amountOverrides = sanitizeAmountOverrides(rec.amountOverrides);
      const paymentMethod = sanitizeShortText(rec.paymentMethod, 40);
      const notes = sanitizeShortText(rec.notes, 300);
      const active = typeof rec.active === 'boolean' ? rec.active : true;
      const autoPay =
        typeof rec.autoPay === 'boolean'
          ? rec.autoPay
          : kind === 'subscription';
      const paidDates = sanitizeDateList(rec.paidDates);
      const unpaidDates = sanitizeDateList(rec.unpaidDates);
      const pauses = sanitizePauses(rec.pauses);

      items.push({
        id,
        name,
        amountCents,
        kind,
        cycle: installments ? 'monthly' : cycle,
        category,
        startDate,
        ...(installments ? { installments } : {}),
        ...(icon ? { icon } : {}),
        ...(color ? { color } : {}),
        ...(accountId ? { accountId } : {}),
        ...(toAccountId ? { toAccountId } : {}),
        ...(billMonth ? { billMonth } : {}),
        ...(nature ? { nature } : {}),
        ...(tags.length > 0 ? { tags } : {}),
        ...(amountOverrides ? { amountOverrides } : {}),
        ...(paymentMethod ? { paymentMethod } : {}),
        ...(notes ? { notes } : {}),
        active,
        ...(pauses ? { pauses } : {}),
        ...(endDate ? { endDate } : {}),
        autoPay,
        paidDates,
        ...(unpaidDates.length > 0 ? { unpaidDates } : {}),
      });
    }
  }

  return {
    version: 1,
    currency,
    ...(rawBudget ? { monthlyBudgetCents: rawBudget } : {}),
    ...(categoryBudgets ? { categoryBudgets } : {}),
    ...(budgetRule ? { budgetRule } : {}),
    ...(hideValues ? { hideValues } : {}),
    ...(accounts.length > 0 ? { accounts } : {}),
    ...(goals.length > 0 ? { goals } : {}),
    items,
  };
}

export function serializeFinancesData(data: FinancesData): string {
  return JSON.stringify(data);
}

/* ─────────────────────────── Recurrence Engine ─────────────────────────── */

function getCardIds(data: FinancesData): ReadonlySet<string> {
  return new Set((data.accounts ?? []).filter((a) => a.type === 'credit').map((a) => a.id));
}

/**
 * Whether a charge needs nobody to mark it as paid. What is bought with a card is paid on the
 * spot, by the card: what can be late is the card's invoice.
 */
function paysItself(item: FinanceItem, date: string, todayIso: string, cardIds: ReadonlySet<string>): boolean {
  if (item.kind === 'expense' || item.kind === 'subscription') {
    if (item.accountId && cardIds.has(item.accountId)) return date <= todayIso;
  }
  return Boolean(item.autoPay) && date < todayIso;
}

function buildOccurrence(
  item: FinanceItem,
  date: string,
  todayIso: string,
  cardIds: ReadonlySet<string>,
  installmentIndex?: number,
  installmentTotal?: number,
): FinanceOccurrence {
  const isExplicitPaid = item.paidDates.includes(date);
  const isExplicitUnpaid = (item.unpaidDates ?? []).includes(date);
  const isAutoPaid = !isExplicitUnpaid && paysItself(item, date, todayIso, cardIds);
  const paid = isExplicitPaid || isAutoPaid;

  let status: OccurrenceStatus;
  if (paid) status = 'paid';
  else if (date === todayIso) status = 'today';
  else if (date < todayIso) status = 'overdue';
  else status = 'upcoming';

  const { day } = parseIsoDateParts(date);
  const hasOverride =
    item.amountOverrides !== undefined &&
    Object.prototype.hasOwnProperty.call(item.amountOverrides, date);
  const amountCents = hasOverride ? item.amountOverrides![date] : item.amountCents;

  return {
    key: `${item.id}@${date}`,
    item,
    date,
    day,
    amountCents,
    paid,
    status,
    ...(hasOverride ? { overridden: true } : {}),
    ...(installmentIndex !== undefined && installmentTotal !== undefined
      ? { installmentIndex, installmentTotal }
      : {}),
  };
}

/** Charges inside a pause do not exist, unless they were marked paid. */
function isPausedOn(item: FinanceItem, date: string): boolean {
  if (!item.pauses || item.paidDates.includes(date)) return false;
  return item.pauses.some((p) => date >= p.from && (p.to ? date < p.to : !item.active));
}

/**
 * Generates all billing/expense occurrences falling in `(year, monthIndex0)`.
 * Handles monthly day clamping (e.g. Jan 31 -> Feb 28/29), weekly, quarterly,
 * semiannual, yearly, one-off, and multi-month installments (1/N .. N/N).
 */
export function getOccurrencesForMonth(
  data: FinancesData,
  year: number,
  monthIndex0: number,
  todayIso: string,
): FinanceOccurrence[] {
  const results: FinanceOccurrence[] = [];
  const cardIds = getCardIds(data);
  const monthStartIso = formatIsoDate(year, monthIndex0, 1);
  const monthDays = daysInMonth(year, monthIndex0);
  const monthEndIso = formatIsoDate(year, monthIndex0, monthDays);

  const push = (item: FinanceItem, date: string, index?: number, total?: number) => {
    if (!isPausedOn(item, date)) results.push(buildOccurrence(item, date, todayIso, cardIds, index, total));
  };

  for (const item of data.items) {
    // Most entries of a long history happen once, in another month.
    const isOnce = item.cycle === 'once' && !(item.installments && item.installments >= 2);
    if (isOnce && (item.startDate < monthStartIso || item.startDate > monthEndIso)) continue;

    if (!item.active && !item.pauses?.some((p) => !p.to)) {
      // Paused by a version that did not write down when: only what was marked paid is known.
      for (const paidDate of item.paidDates) {
        if (paidDate >= monthStartIso && paidDate <= monthEndIso) {
          results.push(buildOccurrence(item, paidDate, todayIso, cardIds));
        }
      }
      continue;
    }

    const start = parseIsoDateParts(item.startDate);
    const monthsDiff = (year - start.year) * 12 + (monthIndex0 - start.monthIndex0);

    // Installments (parcelado): bills monthly from startDate for exactly `installments` months.
    if (item.installments && item.installments >= 2) {
      if (monthsDiff >= 0 && monthsDiff < item.installments) {
        const day = clampDayToMonth(year, monthIndex0, start.day);
        const occDate = formatIsoDate(year, monthIndex0, day);
        if (!item.endDate || occDate <= item.endDate) {
          push(item, occDate, monthsDiff + 1, item.installments);
        }
      }
      continue;
    }

    if (isOnce) {
      push(item, item.startDate);
      continue;
    }

    if (item.cycle === 'weekly') {
      if (item.startDate > monthEndIso) continue;
      if (item.endDate && item.endDate < monthStartIso) continue;
      const startEpoch = isoToUtcEpochDay(item.startDate);
      const monthStartEpoch = isoToUtcEpochDay(monthStartIso);
      const offsetWeeks =
        monthStartEpoch <= startEpoch ? 0 : Math.ceil((monthStartEpoch - startEpoch) / 7);
      let cursor = shiftIsoDateDays(item.startDate, offsetWeeks * 7);
      let guard = 0;
      while (cursor <= monthEndIso && guard < 6) {
        guard += 1;
        if (cursor >= monthStartIso && (!item.endDate || cursor <= item.endDate)) {
          push(item, cursor);
        }
        cursor = shiftIsoDateDays(cursor, 7);
      }
      continue;
    }

    if (monthsDiff < 0) continue;

    const matchesCycle =
      item.cycle === 'monthly' ||
      (item.cycle === 'quarterly' && monthsDiff % 3 === 0) ||
      (item.cycle === 'semiannual' && monthsDiff % 6 === 0) ||
      (item.cycle === 'yearly' && monthsDiff % 12 === 0);

    if (!matchesCycle) continue;

    const day = clampDayToMonth(year, monthIndex0, start.day);
    const occDate = formatIsoDate(year, monthIndex0, day);
    if (item.endDate && occDate > item.endDate) continue;

    push(item, occDate);
  }

  results.sort((a, b) => {
    const byDate = a.date.localeCompare(b.date);
    if (byDate !== 0) return byDate;
    if (b.amountCents !== a.amountCents) return b.amountCents - a.amountCents;
    return a.item.name.localeCompare(b.item.name, 'pt-BR');
  });

  return results;
}

/**
 * Generates occurrences across an arbitrary inclusive date range `[fromIso, toIso]`.
 */
export function getOccurrencesInRange(
  data: FinancesData,
  fromIso: string,
  toIso: string,
  todayIso: string,
): FinanceOccurrence[] {
  if (fromIso > toIso) return [];
  const start = parseIsoDateParts(fromIso);
  const end = parseIsoDateParts(toIso);

  const out: FinanceOccurrence[] = [];
  let y = start.year;
  let m0 = start.monthIndex0;
  let guard = 0;
  while ((y < end.year || (y === end.year && m0 <= end.monthIndex0)) && guard < 1500) {
    guard += 1;
    const monthOccs = getOccurrencesForMonth(data, y, m0, todayIso);
    for (const occ of monthOccs) {
      if (occ.date >= fromIso && occ.date <= toIso) {
        out.push(occ);
      }
    }
    m0 += 1;
    if (m0 > 11) {
      m0 = 0;
      y += 1;
    }
  }
  return out;
}

/**
 * Normalized monthly equivalent for recurring items (subscriptions & recurring expenses).
 */
export function getMonthlyEquivalentCents(item: FinanceItem): number {
  if (!item.active) return 0;
  if (item.installments && item.installments >= 2) return item.amountCents;
  switch (item.cycle) {
    case 'weekly':
      return Math.round((item.amountCents * 52) / 12);
    case 'monthly':
      return item.amountCents;
    case 'quarterly':
      return Math.round(item.amountCents / 3);
    case 'semiannual':
      return Math.round(item.amountCents / 6);
    case 'yearly':
      return Math.round(item.amountCents / 12);
    case 'once':
    default:
      return 0;
  }
}

export function summarizeMonth(
  data: FinancesData,
  occurrences: readonly FinanceOccurrence[],
): MonthFinanceSummary {
  let totalCents = 0;
  let paidCents = 0;
  let overdueCents = 0;
  let paidCount = 0;
  let upcomingCount = 0;
  let overdueCount = 0;

  let incomeTotalCents = 0;
  let incomeReceivedCents = 0;
  let incomeCount = 0;
  let transferTotalCents = 0;

  const catTotals = new Map<FinanceCategory, { amountCents: number; count: number }>();

  for (const occ of occurrences) {
    if (occ.item.kind === 'transfer') {
      transferTotalCents += occ.amountCents;
      continue;
    }

    if (occ.item.kind === 'income') {
      incomeTotalCents += occ.amountCents;
      incomeCount += 1;
      if (occ.paid) {
        incomeReceivedCents += occ.amountCents;
      }
      continue;
    }

    totalCents += occ.amountCents;
    if (occ.paid) {
      paidCents += occ.amountCents;
      paidCount += 1;
    } else if (occ.status === 'overdue') {
      overdueCents += occ.amountCents;
      overdueCount += 1;
    } else {
      upcomingCount += 1;
    }

    const prev = catTotals.get(occ.item.category) ?? { amountCents: 0, count: 0 };
    prev.amountCents += occ.amountCents;
    prev.count += 1;
    catTotals.set(occ.item.category, prev);
  }

  const remainingCents = Math.max(0, totalCents - paidCents);
  const incomePendingCents = Math.max(0, incomeTotalCents - incomeReceivedCents);
  const netBalanceCents = incomeTotalCents - totalCents;
  const realizedBalanceCents = incomeReceivedCents - paidCents;
  const savingsRatePercent =
    incomeTotalCents > 0
      ? Math.round(((incomeTotalCents - totalCents) / incomeTotalCents) * 100)
      : null;

  let recurringMonthlyEstimateCents = 0;
  let recurringMonthlyIncomeCents = 0;
  for (const item of data.items) {
    if (!item.active || item.kind === 'transfer') continue;
    if (item.cycle === 'once' && !item.installments) continue;
    if (item.kind === 'income') {
      recurringMonthlyIncomeCents += getMonthlyEquivalentCents(item);
    } else {
      recurringMonthlyEstimateCents += getMonthlyEquivalentCents(item);
    }
  }
  const annualizedRecurringCents = recurringMonthlyEstimateCents * 12;

  const catBudgets = data.categoryBudgets ?? {};
  const byCategory: CategoryBreakdown[] = Array.from(catTotals.entries())
    .map(([category, info]) => {
      const catBudget = catBudgets[category];
      const budgetCents = catBudget && catBudget > 0 ? catBudget : undefined;
      return {
        category,
        amountCents: info.amountCents,
        count: info.count,
        share: totalCents > 0 ? info.amountCents / totalCents : 0,
        ...(budgetCents
          ? {
              budgetCents,
              budgetPercent: Math.round((info.amountCents / budgetCents) * 100),
            }
          : {}),
      };
    })
    .sort((a, b) => b.amountCents - a.amountCents);

  const budgetCents = data.monthlyBudgetCents && data.monthlyBudgetCents > 0
    ? data.monthlyBudgetCents
    : 0;
  const budgetPercent = budgetCents > 0 ? Math.round((totalCents / budgetCents) * 100) : null;

  return {
    totalCents,
    paidCents,
    remainingCents,
    overdueCents,
    paidCount,
    upcomingCount,
    overdueCount,
    recurringMonthlyEstimateCents,
    annualizedRecurringCents,
    budgetCents,
    budgetPercent,
    byCategory,
    incomeTotalCents,
    incomeReceivedCents,
    incomePendingCents,
    incomeCount,
    recurringMonthlyIncomeCents,
    transferTotalCents,
    netBalanceCents,
    realizedBalanceCents,
    savingsRatePercent,
  };
}

/* ─────────────────────────── Balances & Card Invoices ─────────────────────────── */

function balanceDateOf(account: FinanceAccount): string {
  return account.balanceDate ?? FIRST_BALANCE_DATE;
}

/**
 * What each bank account holds when `dayIso` begins: the typed balance, plus everything paid from
 * its date until then. Before that date it goes backwards, taking out what came later.
 */
export function getAccountBalancesOn(
  data: FinancesData,
  dayIso: string,
  todayIso: string,
  countUnpaid = false,
): Map<string, number> {
  const balances = new Map<string, number>();
  const since = new Map<string, string>();
  let from = dayIso;
  let to = dayIso;
  for (const account of data.accounts ?? []) {
    if (account.type === 'credit') continue;
    const date = balanceDateOf(account);
    balances.set(account.id, account.balanceCents);
    since.set(account.id, date);
    if (date < from) from = date;
    if (date > to) to = date;
  }
  if (balances.size === 0 || from === to) return balances;

  const move = (id: string | undefined, date: string, cents: number) => {
    const start = id ? since.get(id) : undefined;
    if (!id || !start) return;
    if (date >= start && date < dayIso) balances.set(id, balances.get(id)! + cents);
    else if (date >= dayIso && date < start) balances.set(id, balances.get(id)! - cents);
  };
  for (const occ of getOccurrencesInRange(data, from, shiftIsoDateDays(to, -1), todayIso)) {
    if (!occ.paid && !countUnpaid) continue;
    if (occ.item.kind === 'transfer') {
      move(occ.item.accountId, occ.date, -occ.amountCents);
      move(occ.item.toAccountId, occ.date, occ.amountCents);
    } else {
      move(occ.item.accountId, occ.date, occ.item.kind === 'income' ? occ.amountCents : -occ.amountCents);
    }
  }
  return balances;
}

export interface InvoiceWindow {
  periodStart: string;
  closingDate: string;
  dueDate: string;
  hasCustomCycle: boolean;
}

/**
 * The dates of the invoice due in `(year, monthIndex0)`.
 * - If `closingDay < dueDay` (e.g. closes 3, due 10): period is `(prev month closing+1) .. (this month closing)`.
 * - If `closingDay >= dueDay` (e.g. closes 28, due 5): closes in the previous month.
 * - If `closingDay` is unset, falls back cleanly to the calendar month, and is not due before it ends.
 */
export function getInvoiceWindow(
  account: FinanceAccount,
  year: number,
  monthIndex0: number,
): InvoiceWindow {
  const closeDay = account.closingDay;
  const hasCustomCycle = Boolean(closeDay && closeDay >= 1 && closeDay <= 31);
  const dueDay = account.dueDay ?? (hasCustomCycle ? Math.min(28, (closeDay ?? 1) + 7) : 10);
  const dayIn = (offset: number, day: number) => {
    const dt = new Date(year, monthIndex0 + offset, 1);
    const y = dt.getFullYear();
    const m0 = dt.getMonth();
    return formatIsoDate(y, m0, clampDayToMonth(y, m0, day));
  };
  const dueDate = dayIn(0, dueDay);
  if (!hasCustomCycle || !closeDay) {
    const closingDate = dayIn(0, 31);
    return { periodStart: dayIn(0, 1), closingDate, dueDate: closingDate, hasCustomCycle: false };
  }
  const closes = closeDay >= dueDay ? -1 : 0;
  return {
    periodStart: shiftIsoDateDays(dayIn(closes - 1, closeDay), 1),
    closingDate: dayIn(closes, closeDay),
    dueDate,
    hasCustomCycle: true,
  };
}

/** The first invoice that counts: the one still to be paid on the day the card was added. */
export function getFirstInvoiceMonth(account: FinanceAccount): { year: number; monthIndex0: number } {
  const since = balanceDateOf(account);
  const { year, monthIndex0 } = parseIsoDateParts(since);
  if (getInvoiceWindow(account, year, monthIndex0).dueDate >= since) return { year, monthIndex0 };
  return monthIndex0 === 11 ? { year: year + 1, monthIndex0: 0 } : { year, monthIndex0: monthIndex0 + 1 };
}

export interface InvoiceMovements {
  charges: FinanceOccurrence[];
  /** Transfers to the card and refunds. The planned ones are listed too, and do not count yet. */
  payments: FinanceOccurrence[];
  /** The debt typed with the card goes into its first invoice, and into no other. */
  openingBalanceCents: number;
}

export function getInvoiceMovements(
  data: FinancesData,
  account: FinanceAccount,
  year: number,
  monthIndex0: number,
  todayIso: string,
): InvoiceMovements {
  const monthKey = `${String(year).padStart(4, '0')}-${String(monthIndex0 + 1).padStart(2, '0')}`;
  const { periodStart, closingDate, dueDate } = getInvoiceWindow(account, year, monthIndex0);
  const previous = new Date(year, monthIndex0 - 1, 1);
  // A payment that names no month is of the first invoice still within ten days of its due date.
  const paysFrom = shiftIsoDateDays(
    getInvoiceWindow(account, previous.getFullYear(), previous.getMonth()).dueDate, 11);
  const paysUntil = shiftIsoDateDays(dueDate, 10);

  const own = data.items.filter((it) => it.accountId === account.id || it.toAccountId === account.id);
  const found = new Map<string, FinanceOccurrence>();
  const from = paysFrom < periodStart ? paysFrom : periodStart;
  for (const occ of getOccurrencesInRange({ ...data, items: own }, from, paysUntil, todayIso)) {
    found.set(occ.key, occ);
  }
  // One that names its invoice may be dated any time: a bill paid a month late, for one.
  for (const item of own) {
    if (item.billMonth !== monthKey) continue;
    const at = parseIsoDateParts(item.startDate);
    for (const occ of getOccurrencesForMonth({ ...data, items: [item] }, at.year, at.monthIndex0, todayIso)) {
      found.set(occ.key, occ);
    }
  }

  const charges: FinanceOccurrence[] = [];
  const payments: FinanceOccurrence[] = [];
  for (const occ of found.values()) {
    const { item, date } = occ;
    const inPeriod = date >= periodStart && date <= closingDate;
    if (item.kind === 'transfer') {
      if (item.toAccountId !== account.id) continue;
      if (item.billMonth ? item.billMonth === monthKey : date >= paysFrom && date <= paysUntil) payments.push(occ);
    } else if (item.accountId === account.id) {
      if (item.billMonth ? item.billMonth !== monthKey : !inPeriod) continue;
      (item.kind === 'income' ? payments : charges).push(occ);
    }
  }
  charges.sort((a, b) => a.date.localeCompare(b.date) || b.amountCents - a.amountCents);
  payments.sort((a, b) => a.date.localeCompare(b.date));

  const first = getFirstInvoiceMonth(account);
  const isFirst = first.year === year && first.monthIndex0 === monthIndex0;
  return { charges, payments, openingBalanceCents: isFirst ? Math.max(0, account.balanceCents) : 0 };
}

/** What is still owed on a card with everything bought and paid until `endIso`. */
export function getCardDebtOn(
  data: FinancesData,
  account: FinanceAccount,
  endIso: string,
  todayIso: string,
): number {
  let { year, monthIndex0 } = getFirstInvoiceMonth(account);
  let owed = 0;
  for (let guard = 0; guard < 1500; guard += 1) {
    if (getInvoiceWindow(account, year, monthIndex0).periodStart > endIso) break;
    const inv = getInvoiceMovements(data, account, year, monthIndex0, todayIso);
    let left = inv.openingBalanceCents;
    for (const occ of inv.charges) if (occ.date <= endIso) left += occ.amountCents;
    for (const occ of inv.payments) if (occ.paid && occ.date <= endIso) left -= occ.amountCents;
    owed += Math.max(0, left);
    monthIndex0 += 1;
    if (monthIndex0 > 11) {
      monthIndex0 = 0;
      year += 1;
    }
  }
  return owed;
}

/**
 * Balances, card debts, and net worth across all active accounts at the end of a month. What came
 * before the month is in the balances; the inflow and outflow columns hold the month alone.
 */
export function summarizeAccounts(
  data: FinancesData,
  year: number,
  monthIndex0: number,
  todayIso: string,
): AccountsPortfolioSummary {
  const accounts = (data.accounts ?? []).filter((a) => !a.archived);
  const monthOccurrences = getOccurrencesForMonth(data, year, monthIndex0, todayIso);
  const monthEndIso = formatIsoDate(year, monthIndex0, daysInMonth(year, monthIndex0));
  const nextDayIso = shiftIsoDateDays(monthEndIso, 1);
  const balances = getAccountBalancesOn(data, nextDayIso, todayIso);
  const expected = getAccountBalancesOn(data, nextDayIso, todayIso, true);
  const byAcc = new Map<
    string,
    {
      monthInflowCents: number;
      monthOutflowCents: number;
      paidInflowCents: number;
      paidOutflowCents: number;
      unpaidOutflowCents: number;
      transferInCents: number;
      transferOutCents: number;
      itemCount: number;
    }
  >();

  for (const acc of accounts) {
    byAcc.set(acc.id, {
      monthInflowCents: 0,
      monthOutflowCents: 0,
      paidInflowCents: 0,
      paidOutflowCents: 0,
      unpaidOutflowCents: 0,
      transferInCents: 0,
      transferOutCents: 0,
      itemCount: 0,
    });
  }

  for (const occ of monthOccurrences) {
    if (occ.item.kind === 'transfer') {
      const fromStats = occ.item.accountId ? byAcc.get(occ.item.accountId) : undefined;
      if (fromStats) {
        fromStats.itemCount += 1;
        fromStats.transferOutCents += occ.amountCents;
      }
      const toStats = occ.item.toAccountId ? byAcc.get(occ.item.toAccountId) : undefined;
      if (toStats) {
        toStats.itemCount += 1;
        toStats.transferInCents += occ.amountCents;
      }
      continue;
    }

    const accId = occ.item.accountId;
    if (!accId) continue;
    const stats = byAcc.get(accId);
    if (!stats) continue;
    stats.itemCount += 1;
    if (occ.item.kind === 'income') {
      stats.monthInflowCents += occ.amountCents;
      if (occ.paid) stats.paidInflowCents += occ.amountCents;
    } else {
      stats.monthOutflowCents += occ.amountCents;
      if (occ.paid) stats.paidOutflowCents += occ.amountCents;
      else stats.unpaidOutflowCents += occ.amountCents;
    }
  }

  let totalAssetsCents = 0;
  let totalCreditStatementCents = 0;

  const summaries: AccountMonthSummary[] = accounts.map((account) => {
    const st = byAcc.get(account.id)!;
    const isCredit = account.type === 'credit';
    const statementCents = isCredit ? getCardDebtOn(data, account, monthEndIso, todayIso) : 0;
    const currentBalanceCents = isCredit ? -statementCents : balances.get(account.id)!;
    const projectedBalanceCents = isCredit ? -statementCents : expected.get(account.id)!;
    const availableLimitCents =
      isCredit && account.creditLimitCents && account.creditLimitCents > 0
        ? Math.max(0, account.creditLimitCents - statementCents)
        : null;
    const limitPercent =
      isCredit && account.creditLimitCents && account.creditLimitCents > 0
        ? Math.round((statementCents / account.creditLimitCents) * 100)
        : null;

    if (isCredit) {
      totalCreditStatementCents += statementCents;
    } else {
      totalAssetsCents += currentBalanceCents;
    }

    return {
      account,
      monthInflowCents: st.monthInflowCents,
      monthOutflowCents: st.monthOutflowCents,
      paidInflowCents: st.paidInflowCents,
      paidOutflowCents: st.paidOutflowCents,
      unpaidOutflowCents: st.unpaidOutflowCents,
      transferInCents: st.transferInCents,
      transferOutCents: st.transferOutCents,
      itemCount: st.itemCount,
      currentBalanceCents,
      projectedBalanceCents,
      statementCents,
      availableLimitCents,
      limitPercent,
    };
  });

  return {
    accounts: summaries,
    totalAssetsCents,
    totalCreditStatementCents,
    netWorthCents: totalAssetsCents - totalCreditStatementCents,
  };
}

/**
 * Evaluates progress and optional monthly contribution pace for a savings goal.
 */
export function getGoalProgress(goal: FinanceGoal, todayIso: string): GoalProgress {
  const target = Math.max(1, goal.targetCents);
  const remainingCents = Math.max(0, target - goal.currentCents);
  const percent = Math.min(100, Math.round((goal.currentCents / target) * 100));
  const completed = goal.currentCents >= target;

  let monthsLeft: number | null = null;
  let suggestedMonthlyCents: number | null = null;

  if (goal.deadline && isValidIsoDate(goal.deadline)) {
    const today = parseIsoDateParts(todayIso);
    const end = parseIsoDateParts(goal.deadline);
    const diffMonths = (end.year - today.year) * 12 + (end.monthIndex0 - today.monthIndex0);
    monthsLeft = Math.max(0, diffMonths);
    if (!completed && remainingCents > 0) {
      suggestedMonthlyCents = Math.ceil(remainingCents / Math.max(1, monthsLeft));
    }
  }

  return {
    goal,
    percent,
    remainingCents,
    completed,
    monthsLeft,
    suggestedMonthlyCents,
  };
}

/**
 * Computes the next upcoming charge date on or after `fromIso` for an active item.
 */
export function getNextOccurrenceDate(item: FinanceItem, fromIso: string): string | null {
  if (!item.active) return null;
  if (item.endDate && item.endDate < fromIso) return null;

  const from = parseIsoDateParts(fromIso);
  let y = from.year;
  let m0 = from.monthIndex0;

  // Search up to 13 months ahead (covers yearly cycles cleanly).
  for (let i = 0; i < 13; i += 1) {
    const occs = getOccurrencesForMonth(
      { version: 1, currency: 'BRL', items: [item] },
      y,
      m0,
      fromIso,
    );
    const next = occs.find((o) => o.date >= fromIso);
    if (next) return next.date;
    m0 += 1;
    if (m0 > 11) {
      m0 = 0;
      y += 1;
    }
  }
  return null;
}

/* ─────────────────────────── Mutations ─────────────────────────── */

/**
 * Toggles paid/unpaid state for a specific item occurrence date, cleanly
 * respecting what pays itself for past dates via `paidDates` and `unpaidDates`.
 */
export function toggleOccurrencePaid(
  data: FinancesData,
  itemId: string,
  dateIso: string,
  todayIso: string,
): FinancesData {
  const cardIds = getCardIds(data);
  return {
    ...data,
    items: data.items.map((item) => {
      if (item.id !== itemId) return item;
      const isAutomatic = paysItself(item, dateIso, todayIso, cardIds);
      const paidSet = new Set(item.paidDates);
      const unpaidSet = new Set(item.unpaidDates ?? []);
      const isAutoPaid = isAutomatic && !unpaidSet.has(dateIso);
      const currentlyPaid = paidSet.has(dateIso) || isAutoPaid;

      if (currentlyPaid) {
        paidSet.delete(dateIso);
        if (isAutomatic) {
          unpaidSet.add(dateIso);
        }
      } else {
        unpaidSet.delete(dateIso);
        if (!isAutomatic) {
          paidSet.add(dateIso);
        }
      }

      const nextUnpaid = Array.from(unpaidSet).sort();
      return {
        ...item,
        paidDates: Array.from(paidSet).sort(),
        ...(nextUnpaid.length > 0 ? { unpaidDates: nextUnpaid } : { unpaidDates: undefined }),
      };
    }),
  };
}

export function toggleFinanceOccurrencePaidInContent(
  rawContent: string,
  itemId: string,
  dateIso: string,
  todayIso: string,
): string {
  const data = parseFinancesData(rawContent);
  return serializeFinancesData(toggleOccurrencePaid(data, itemId, dateIso, todayIso));
}

export function contributeToGoal(
  data: FinancesData,
  goalId: string,
  deltaCents: number,
  options?: { date?: string; note?: string; accountId?: string },
): FinancesData {
  if (!Number.isFinite(deltaCents) || deltaCents === 0) return data;
  const roundedDelta = Math.round(deltaCents);
  const entryDate = options?.date && isValidIsoDate(options.date) ? options.date : getTodayIsoLocal();
  const entryNote = options?.note?.trim().slice(0, 120) || undefined;
  const entryAccountId = options?.accountId?.trim() || undefined;

  return {
    ...data,
    goals: (data.goals ?? []).map((g) => {
      if (g.id !== goalId) return g;
      const next = Math.max(0, Math.min(MAX_AMOUNT_CENTS, Math.round(g.currentCents + roundedDelta)));
      const appliedDelta = next - g.currentCents;
      if (appliedDelta === 0) return g;
      const entry: GoalEntry = {
        id: makeGoalEntryId(),
        date: entryDate,
        deltaCents: appliedDelta,
        ...(entryNote ? { note: entryNote } : {}),
        ...(entryAccountId ? { accountId: entryAccountId } : {}),
      };
      const prevHistory = g.history ?? [];
      return {
        ...g,
        currentCents: next,
        history: [entry, ...prevHistory].slice(0, MAX_GOAL_HISTORY),
      };
    }),
  };
}

export function deleteGoalEntry(
  data: FinancesData,
  goalId: string,
  entryId: string,
  revertBalance = true,
): FinancesData {
  return {
    ...data,
    goals: (data.goals ?? []).map((g) => {
      if (g.id !== goalId || !g.history) return g;
      const target = g.history.find((h) => h.id === entryId);
      if (!target) return g;
      const nextHistory = g.history.filter((h) => h.id !== entryId);
      const nextCurrent = revertBalance
        ? Math.max(0, Math.min(MAX_AMOUNT_CENTS, g.currentCents - target.deltaCents))
        : g.currentCents;
      return {
        ...g,
        currentCents: nextCurrent,
        ...(nextHistory.length > 0 ? { history: nextHistory } : { history: undefined }),
      };
    }),
  };
}

/**
 * Overrides the amount of a single occurrence date without altering other months.
 * Pass `null` (or the item's base amount) to clear the override.
 */
export function setOccurrenceAmountOverride(
  data: FinancesData,
  itemId: string,
  dateIso: string,
  amountCents: number | null,
): FinancesData {
  if (!isValidIsoDate(dateIso)) return data;
  return {
    ...data,
    items: data.items.map((item) => {
      if (item.id !== itemId) return item;
      const nextOverrides: Record<string, number> = { ...(item.amountOverrides ?? {}) };
      if (amountCents === null || !Number.isFinite(amountCents) || amountCents < 0) {
        delete nextOverrides[dateIso];
      } else {
        const clean = Math.min(MAX_AMOUNT_CENTS, Math.round(amountCents));
        if (clean === item.amountCents) delete nextOverrides[dateIso];
        else nextOverrides[dateIso] = clean;
      }
      const hasAny = Object.keys(nextOverrides).length > 0;
      return {
        ...item,
        ...(hasAny ? { amountOverrides: nextOverrides } : { amountOverrides: undefined }),
      };
    }),
  };
}

/**
 * Marks all unpaid overdue expenses/subscriptions in `(year, monthIndex0)` as paid.
 */
export function markOverduePaidInMonth(
  data: FinancesData,
  year: number,
  monthIndex0: number,
  todayIso: string,
): { data: FinancesData; count: number } {
  const occs = getOccurrencesForMonth(data, year, monthIndex0, todayIso);
  const targets = occs.filter(
    (o) =>
      o.item.kind !== 'income' &&
      o.item.kind !== 'transfer' &&
      !o.paid &&
      o.date <= todayIso,
  );
  if (targets.length === 0) return { data, count: 0 };
  let next = data;
  for (const t of targets) {
    next = toggleOccurrencePaid(next, t.item.id, t.date, todayIso);
  }
  return { data: next, count: targets.length };
}

export function getTagsFromData(data: FinancesData): string[] {
  const set = new Set<string>();
  for (const item of data.items) {
    for (const tag of item.tags ?? []) {
      set.add(tag);
    }
  }
  return Array.from(set).sort((a, b) => a.localeCompare(b, 'pt-BR'));
}

export function setCategoryBudget(
  data: FinancesData,
  category: FinanceCategory,
  cents: number,
): FinancesData {
  const next: Partial<Record<FinanceCategory, number>> = { ...(data.categoryBudgets ?? {}) };
  if (Number.isFinite(cents) && cents > 0) {
    next[category] = Math.min(MAX_AMOUNT_CENTS, Math.round(cents));
  } else {
    delete next[category];
  }
  return {
    ...data,
    categoryBudgets: Object.keys(next).length > 0 ? next : undefined,
  };
}

/* ─────────────────────────── Workspace & Meu Dia ─────────────────────────── */

/** Unpaid bills are shown from the start of the month, and for at least the last seven days. */
/** How far back an unpaid bill is still asked for: the month so far, and never less than a week. */
export function overdueSince(todayIso: string): string {
  const monthStart = `${todayIso.slice(0, 7)}-01`;
  const weekAgo = shiftIsoDateDays(todayIso, -7);
  return weekAgo < monthStart ? weekAgo : monthStart;
}

export function collectUpcomingFinances(
  notes: readonly Note[],
  unlockedIds: ReadonlySet<string>,
  todayIso: string,
  horizonDays = 7,
): MyDayFinancesOverview {
  const { year, monthIndex0 } = parseIsoDateParts(todayIso);
  const overdueFrom = overdueSince(todayIso);
  const horizonEnd = shiftIsoDateDays(todayIso, Math.max(0, horizonDays));

  const entries: UpcomingFinanceEntry[] = [];
  const remainingByCurrency: Partial<Record<CurrencyCode, number>> = {};
  let pageCount = 0;
  let primaryNoteId: string | null = null;
  let overdueCount = 0;
  let todayCount = 0;

  for (const n of notes) {
    if (n.archived || n.trashedAt) continue;
    if (n.pageType !== 'finances') continue;
    if (n.lock && !unlockedIds.has(n.id)) continue;

    pageCount += 1;
    if (!primaryNoteId) primaryNoteId = n.id;

    const data = parseFinancesData(n.content);
    const noteTitle = n.title.trim() || 'Finanças';

    // Current-month remaining total across this page.
    const monthOccs = getOccurrencesForMonth(data, year, monthIndex0, todayIso);
    const monthSummary = summarizeMonth(data, monthOccs);
    remainingByCurrency[data.currency] =
      (remainingByCurrency[data.currency] ?? 0) + monthSummary.remainingCents;

    // Collect overdue (unpaid) + upcoming (today..today+horizonDays) outflows.
    const windowOccs = getOccurrencesInRange(data, overdueFrom, horizonEnd, todayIso);
    for (const occ of windowOccs) {
      if (occ.item.kind === 'income' || occ.item.kind === 'transfer') continue;
      if (occ.date < todayIso && occ.paid) continue;
      if (occ.status === 'overdue') overdueCount += 1;
      if (occ.date === todayIso && !occ.paid) todayCount += 1;
      entries.push({
        key: `${n.id}:${occ.key}`,
        noteId: n.id,
        noteTitle,
        currency: data.currency,
        occurrence: occ,
      });
    }
  }

  entries.sort((a, b) => {
    // Unpaid first, then chronological, then highest value.
    if (a.occurrence.paid !== b.occurrence.paid) {
      return Number(a.occurrence.paid) - Number(b.occurrence.paid);
    }
    const byDate = a.occurrence.date.localeCompare(b.occurrence.date);
    if (byDate !== 0) return byDate;
    return b.occurrence.amountCents - a.occurrence.amountCents;
  });

  return {
    entries,
    remainingByCurrency,
    pageCount,
    primaryNoteId,
    overdueCount,
    todayCount,
  };
}

export function countTodayUnpaidFinances(
  notes: readonly Note[],
  unlockedIds: ReadonlySet<string>,
  todayIso: string,
): number {
  let count = 0;

  for (const n of notes) {
    if (n.archived || n.trashedAt) continue;
    if (n.pageType !== 'finances') continue;
    if (n.lock && !unlockedIds.has(n.id)) continue;

    const data = parseFinancesData(n.content);
    for (const occ of getOccurrencesInRange(data, overdueSince(todayIso), todayIso, todayIso)) {
      if (occ.item.kind === 'income' || occ.item.kind === 'transfer') continue;
      if (!occ.paid) count += 1;
    }
  }

  return count;
}

/* ─────────────────────────── Excerpt, Search & Markdown ─────────────────────────── */

export function getFinancesExcerpt(rawContent: string, todayIso = getTodayIsoLocal()): string {
  const data = parseFinancesData(rawContent);
  const activeCount = data.items.filter((i) => i.active).length;
  if (data.items.length === 0 && !(data.accounts?.length) && !(data.goals?.length)) {
    return 'Nenhuma assinatura ou lançamento cadastrado';
  }

  const { year, monthIndex0 } = parseIsoDateParts(todayIso);
  const occs = getOccurrencesForMonth(data, year, monthIndex0, todayIso);
  const summary = summarizeMonth(data, occs);

  const countLabel = `${activeCount} ${activeCount === 1 ? 'item ativo' : 'itens ativos'}`;
  if (summary.incomeTotalCents > 0) {
    const sign = summary.netBalanceCents >= 0 ? '+' : '';
    return `Saldo ${sign}${formatMoney(summary.netBalanceCents, data.currency)} · ${countLabel}`;
  }
  if (summary.remainingCents > 0) {
    return `${formatMoney(summary.remainingCents, data.currency)} restante · ${countLabel}`;
  }
  if (summary.totalCents > 0) {
    return `${formatMoney(summary.totalCents, data.currency)} pago no mês · ${countLabel}`;
  }
  return countLabel;
}

export function getFinancesSearchText(rawContent: string): string {
  const data = parseFinancesData(rawContent);
  const accMap = new Map((data.accounts ?? []).map((a) => [a.id, a.name]));
  const parts: string[] = [];
  for (const item of data.items) {
    const cat = getCategoryMeta(item.category).label;
    const cycle = getCycleLabel(item.cycle);
    const accName = item.accountId ? accMap.get(item.accountId) ?? '' : '';
    const toAccName = item.toAccountId ? accMap.get(item.toAccountId) ?? '' : '';
    const tags = (item.tags ?? []).join(' ');
    parts.push(`${item.name} ${cat} ${cycle} ${accName} ${toAccName} ${tags} ${item.paymentMethod ?? ''} ${item.notes ?? ''}`.trim());
  }
  for (const acc of data.accounts ?? []) {
    parts.push(`${acc.name} ${acc.institution ?? ''} ${getAccountTypeMeta(acc.type).label}`.trim());
  }
  for (const goal of data.goals ?? []) {
    parts.push(`${goal.name} ${goal.notes ?? ''}`.trim());
  }
  return parts.join('\n');
}

export function exportFinancesToMarkdown(
  rawContent: string,
  todayIso = getTodayIsoLocal(),
): string {
  const data = parseFinancesData(rawContent);
  if (data.items.length === 0 && !(data.accounts?.length) && !(data.goals?.length)) {
    return '_Nenhum lançamento cadastrado._';
  }

  const { year, monthIndex0 } = parseIsoDateParts(todayIso);
  const occs = getOccurrencesForMonth(data, year, monthIndex0, todayIso);
  const summary = summarizeMonth(data, occs);
  const portfolio = summarizeAccounts(data, year, monthIndex0, todayIso);
  const monthLabel = `${getMonthNamePt(monthIndex0)} ${year}`;
  const accMap = new Map((data.accounts ?? []).map((a) => [a.id, a.name]));
  const outflowCount = occs.filter((o) => o.item.kind !== 'income' && o.item.kind !== 'transfer').length;

  const lines: string[] = [`## Resumo — ${monthLabel}`, ''];

  if (summary.incomeTotalCents > 0) {
    lines.push(
      `- **Receitas do mês:** ${formatMoney(summary.incomeTotalCents, data.currency)} (${formatMoney(summary.incomeReceivedCents, data.currency)} recebido)`,
    );
  }

  lines.push(
    `- **Restante a pagar:** ${formatMoney(summary.remainingCents, data.currency)}`,
    `- **Total de gastos:** ${formatMoney(summary.totalCents, data.currency)} (${summary.paidCount}/${outflowCount} pagos)`,
  );

  if (summary.incomeTotalCents > 0) {
    lines.push(
      `- **Saldo previsto:** ${formatMoney(summary.netBalanceCents, data.currency)}${summary.savingsRatePercent !== null ? ` (${summary.savingsRatePercent}% economia)` : ''}`,
    );
  }

  lines.push(
    `- **Projeção anual (recorrentes):** ${formatMoney(summary.annualizedRecurringCents, data.currency)}`,
  );

  if (summary.budgetCents > 0) {
    lines.push(
      `- **Orçamento mensal:** ${formatMoney(summary.budgetCents, data.currency)} (${summary.budgetPercent ?? 0}% usado)`,
    );
  }

  if (portfolio.accounts.length > 0) {
    lines.push('', '## Contas & Cartões', '');
    for (const entry of portfolio.accounts) {
      const typeLabel = getAccountTypeMeta(entry.account.type).label;
      if (entry.account.type === 'credit') {
        lines.push(
          `- **${entry.account.name}** (${typeLabel}) — Fatura ${formatMoney(entry.statementCents, data.currency)}${entry.account.creditLimitCents ? ` / Limite ${formatMoney(entry.account.creditLimitCents, data.currency)}` : ''}`,
        );
      } else {
        lines.push(
          `- **${entry.account.name}** (${typeLabel}) — Saldo ${formatMoney(entry.currentBalanceCents, data.currency)}`,
        );
      }
    }
  }

  if ((data.goals ?? []).length > 0) {
    lines.push('', '## Metas & Reservas', '');
    for (const g of data.goals ?? []) {
      const p = getGoalProgress(g, todayIso);
      lines.push(
        `- **${g.name}** — ${formatMoney(g.currentCents, data.currency)} / ${formatMoney(g.targetCents, data.currency)} (${p.percent}%)${g.deadline ? ` · prazo ${g.deadline}` : ''}`,
      );
    }
  }

  if (data.items.length > 0) {
    lines.push('', '## Lançamentos', '');
    for (const item of data.items) {
      const statusTag = item.active ? '' : ' _(pausada)_';
      const kindPrefix = item.kind === 'income' ? '+' : item.kind === 'transfer' ? '⇄ ' : '';
      const cycleLabel = item.installments
        ? `${item.installments}x parcelado`
        : getCycleLabel(item.cycle);
      const catLabel = getCategoryMeta(item.category).label;
      const fromName = (item.accountId && accMap.get(item.accountId)) || item.paymentMethod;
      const toName = item.toAccountId ? accMap.get(item.toAccountId) : undefined;
      const pay = fromName ? (toName ? ` · ${fromName} → ${toName}` : ` · ${fromName}`) : '';
      const tagsStr = item.tags?.length ? ` · ${item.tags.map((t) => `#${t}`).join(' ')}` : '';
      lines.push(
        `- **${item.name}** — ${kindPrefix}${formatMoney(item.amountCents, data.currency)} (${cycleLabel} · ${catLabel} · início ${item.startDate}${pay}${tagsStr})${statusTag}${item.notes ? `\n  ${item.notes}` : ''}`,
      );
    }
  }

  return withPlainSpaces(lines.join('\n'));
}

/* ─────────────────────────── Analytics, Installments & CSV ─────────────────────────── */

export interface MonthlyTrendPoint {
  year: number;
  monthIndex0: number;
  key: string;
  shortLabel: string;
  fullLabel: string;
  totalCents: number;
  paidCents: number;
  remainingCents: number;
  incomeCents: number;
  netCents: number;
  count: number;
  isCurrent: boolean;
  isSelected: boolean;
}

/**
 * Computes a rolling window of monthly totals centered around `(anchorYear, anchorMonth0)`
 * (default: 3 prior months, the viewed month, and 2 upcoming months).
 */
export function getMonthlyTrend(
  data: FinancesData,
  anchorYear: number,
  anchorMonth0: number,
  todayIso: string,
  pastMonths = 3,
  futureMonths = 2,
): MonthlyTrendPoint[] {
  const today = parseIsoDateParts(todayIso);
  const points: MonthlyTrendPoint[] = [];

  for (let offset = -pastMonths; offset <= futureMonths; offset += 1) {
    const dt = new Date(anchorYear, anchorMonth0 + offset, 1);
    const y = dt.getFullYear();
    const m0 = dt.getMonth();
    const occs = getOccurrencesForMonth(data, y, m0, todayIso);
    const sum = summarizeMonth(data, occs);
    const shortMonth = MONTHS_SHORT_PT[m0] ?? '';
    const shortCap = shortMonth ? `${shortMonth[0].toUpperCase()}${shortMonth.slice(1)}` : '';

    points.push({
      year: y,
      monthIndex0: m0,
      key: `${y}-${String(m0 + 1).padStart(2, '0')}`,
      shortLabel: shortCap,
      fullLabel: `${getMonthNamePt(m0)} ${y}`,
      totalCents: sum.totalCents,
      paidCents: sum.paidCents,
      remainingCents: sum.remainingCents,
      incomeCents: sum.incomeTotalCents,
      netCents: sum.netBalanceCents,
      count: occs.length,
      isCurrent: y === today.year && m0 === today.monthIndex0,
      isSelected: y === anchorYear && m0 === anchorMonth0,
    });
  }

  return points;
}

export interface InstallmentProgress {
  item: FinanceItem;
  totalInstallments: number;
  paidCount: number;
  remainingCount: number;
  totalCents: number;
  paidCents: number;
  remainingCents: number;
  payoffDate: string;
  payoffLabel: string;
}

/**
 * Evaluates full installment schedule and payoff timeline for a parcelado item.
 */
export function getInstallmentProgress(
  item: FinanceItem,
  todayIso: string,
): InstallmentProgress | null {
  if (!item.installments || item.installments < 2) return null;
  const totalInstallments = item.installments;
  const start = parseIsoDateParts(item.startDate);
  const singleData: FinancesData = { version: 1, currency: 'BRL', items: [item] };

  let paidCount = 0;
  let totalCents = 0;
  let paidCents = 0;
  let payoffDate = item.startDate;
  let payoffMonth0 = start.monthIndex0;
  let payoffYear = start.year;

  for (let i = 0; i < totalInstallments; i += 1) {
    const dt = new Date(start.year, start.monthIndex0 + i, 1);
    const y = dt.getFullYear();
    const m0 = dt.getMonth();
    const day = clampDayToMonth(y, m0, start.day);
    const occDate = formatIsoDate(y, m0, day);
    if (i === totalInstallments - 1) {
      payoffDate = occDate;
      payoffMonth0 = m0;
      payoffYear = y;
    }
    const occs = getOccurrencesForMonth(singleData, y, m0, todayIso);
    const amt = occs[0]?.amountCents ?? item.amountCents;
    totalCents += amt;
    if (occs[0]?.paid) {
      paidCount += 1;
      paidCents += amt;
    }
  }

  const remainingCount = Math.max(0, totalInstallments - paidCount);
  const shortMonth = MONTHS_SHORT_PT[payoffMonth0] ?? '';
  const payoffMonthCap = shortMonth ? `${shortMonth[0].toUpperCase()}${shortMonth.slice(1)}` : '';

  return {
    item,
    totalInstallments,
    paidCount,
    remainingCount,
    totalCents,
    paidCents,
    remainingCents: Math.max(0, totalCents - paidCents),
    payoffDate,
    payoffLabel: `${payoffMonthCap} ${payoffYear}`,
  };
}

export interface KindBreakdown {
  subscriptionsCents: number;
  subscriptionsCount: number;
  installmentsCents: number;
  installmentsCount: number;
  recurringExpensesCents: number;
  recurringExpensesCount: number;
  oneOffCents: number;
  oneOffCount: number;
}

export function getBreakdownByKind(
  occurrences: readonly FinanceOccurrence[],
): KindBreakdown {
  const out: KindBreakdown = {
    subscriptionsCents: 0,
    subscriptionsCount: 0,
    installmentsCents: 0,
    installmentsCount: 0,
    recurringExpensesCents: 0,
    recurringExpensesCount: 0,
    oneOffCents: 0,
    oneOffCount: 0,
  };

  for (const occ of occurrences) {
    if (occ.item.kind === 'income' || occ.item.kind === 'transfer') continue;
    if (occ.item.kind === 'subscription') {
      out.subscriptionsCents += occ.amountCents;
      out.subscriptionsCount += 1;
    } else if (occ.item.installments && occ.item.installments >= 2) {
      out.installmentsCents += occ.amountCents;
      out.installmentsCount += 1;
    } else if (occ.item.cycle !== 'once') {
      out.recurringExpensesCents += occ.amountCents;
      out.recurringExpensesCount += 1;
    } else {
      out.oneOffCents += occ.amountCents;
      out.oneOffCount += 1;
    }
  }

  return out;
}

function withActive(item: FinanceItem, active: boolean, todayIso: string): FinanceItem {
  if (item.active === active) return item;
  if (!active) return { ...item, active, pauses: [...(item.pauses ?? []), { from: todayIso }] };
  const pauses = (item.pauses ?? [])
    .map((p) => ({ from: p.from, to: p.to ?? todayIso }))
    .filter((p) => p.from < p.to);
  return { ...item, active, pauses: pauses.length > 0 ? pauses : undefined };
}

/** Pauses or brings back an entry. What was charged before stays, and the pause is not charged. */
export function setFinanceItemActive(
  data: FinancesData,
  itemId: string,
  active: boolean,
  todayIso: string,
): FinancesData {
  return {
    ...data,
    items: data.items.map((it) => (it.id === itemId ? withActive(it, active, todayIso) : it)),
  };
}

export function toggleFinanceItemActive(
  data: FinancesData,
  itemId: string,
  todayIso = getTodayIsoLocal(),
): FinancesData {
  const item = data.items.find((it) => it.id === itemId);
  return item ? setFinanceItemActive(data, itemId, !item.active, todayIso) : data;
}

const CYCLE_MONTHS: Partial<Record<BillingCycle, number>> = {
  monthly: 1,
  quarterly: 3,
  semiannual: 6,
  yearly: 12,
};

/** Where the charge that fell on a date falls once the entry has another first date. */
function movedDate(before: FinanceItem, after: FinanceItem): (date: string) => string {
  const old = parseIsoDateParts(before.startDate);
  const now = parseIsoDateParts(after.startDate);
  const monthsOf = (it: FinanceItem) =>
    it.installments && it.installments >= 2 ? 1 : CYCLE_MONTHS[it.cycle];
  const step = monthsOf(before);

  if (before.cycle === 'weekly' && after.cycle === 'weekly') {
    const days = ((diffIsoDays(before.startDate, after.startDate) % 7) + 7) % 7;
    return (date) => shiftIsoDateDays(date, days > 3 ? days - 7 : days);
  }
  if (step && step === monthsOf(after)) {
    const apart = (now.year - old.year) * 12 + (now.monthIndex0 - old.monthIndex0);
    // An installment keeps its number. The others keep their month, when they still fall in it.
    const months = after.installments ? apart : apart % step;
    return (date) => {
      const at = parseIsoDateParts(date);
      const dt = new Date(at.year, at.monthIndex0 + months, 1);
      const y = dt.getFullYear();
      const m0 = dt.getMonth();
      return formatIsoDate(y, m0, clampDayToMonth(y, m0, now.day));
    };
  }
  return (date) => (date === before.startDate ? after.startDate : date);
}

/** Changes an entry. The months already marked keep their mark and price if the day changes. */
export function updateFinanceItem(
  data: FinancesData,
  itemId: string,
  patch: Partial<Omit<FinanceItem, 'id'>>,
  todayIso: string,
): FinancesData {
  return {
    ...data,
    items: data.items.map((item) => {
      if (item.id !== itemId) return item;
      const { active = item.active, ...rest } = patch;
      let next: FinanceItem = { ...item, ...rest };
      if (next.startDate !== item.startDate) {
        const move = movedDate(item, next);
        const moveAll = (dates: string[]) => Array.from(new Set(dates.map(move))).sort();
        next = {
          ...next,
          paidDates: moveAll(item.paidDates),
          unpaidDates: item.unpaidDates && moveAll(item.unpaidDates),
          amountOverrides:
            item.amountOverrides &&
            Object.fromEntries(Object.entries(item.amountOverrides).map(([d, cents]) => [move(d), cents])),
        };
      }
      return withActive(next, active, todayIso);
    }),
  };
}

export interface QuickFinanceEntry {
  name: string;
  amountCents: number;
  kind: 'expense' | 'subscription' | 'income';
  /** The day it is charged. One that is not ahead is already paid. */
  date: string;
  accountId?: string;
  category?: FinanceCategory;
  id?: string;
}

/** An entry made from little more than a name and a sum: a known brand brings its logo and category. */
export function createQuickFinanceItem(data: FinancesData, entry: QuickFinanceEntry, todayIso: string): FinanceItem {
  const { amountCents, kind, date } = entry;
  const name = entry.name.trim();
  const brand = matchFinanceBrandByName(name);
  const account = data.accounts?.find((a) => a.id === entry.accountId);
  const fallback: FinanceCategory =
    kind === 'income'
      ? brand?.kind === 'income' ? brand.category : 'salario'
      : brand?.category ?? (kind === 'subscription' ? 'streaming' : 'outros');
  return {
    id: entry.id ?? makeFinanceItemId(),
    name,
    amountCents,
    kind,
    cycle: kind === 'subscription' ? (brand?.cycle ?? 'monthly') : 'once',
    category: entry.category ?? fallback,
    startDate: date,
    ...(brand ? { icon: brand.id, color: brand.color } : {}),
    ...(account ? { accountId: account.id, paymentMethod: account.name } : {}),
    active: true,
    autoPay: kind === 'subscription',
    paidDates: kind !== 'subscription' && date <= todayIso ? [date] : [],
  };
}

/** Puts entries at the top. With no room for all of them, says how many went in. */
export function addFinanceItems(
  data: FinancesData,
  items: readonly FinanceItem[],
): { data: FinancesData; added: number } {
  const fits = items.slice(0, Math.max(0, MAX_FINANCE_ITEMS - data.items.length));
  if (fits.length === 0) return { data, added: 0 };
  return { data: { ...data, items: [...fits, ...data.items] }, added: fits.length };
}

export function duplicateFinanceItem(data: FinancesData, itemId: string): FinancesData {
  const idx = data.items.findIndex((it) => it.id === itemId);
  if (idx === -1 || data.items.length >= MAX_FINANCE_ITEMS) return data;
  const src = data.items[idx];
  const copy: FinanceItem = {
    ...src,
    id: makeFinanceItemId(),
    name: `${src.name} (cópia)`.slice(0, 80),
    paidDates: [],
    unpaidDates: undefined,
    amountOverrides: undefined,
  };
  const next = [...data.items];
  next.splice(idx + 1, 0, copy);
  return { ...data, items: next };
}

function escapeCsvCell(raw: string): string {
  // Defuse spreadsheet formula injection when exported CSV is opened in Excel/Sheets.
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  if (/[",\r\n;]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

/**
 * Exports all occurrences for the viewed month (or full catalog when empty) as UTF-8 BOM CSV.
 */
export function exportFinancesToCsv(
  data: FinancesData,
  viewYear: number,
  viewMonth0: number,
  todayIso: string,
): string {
  const occs = getOccurrencesForMonth(data, viewYear, viewMonth0, todayIso);
  const accMap = new Map((data.accounts ?? []).map((a) => [a.id, a.name]));
  const kindLabel = (k: FinanceKind) =>
    k === 'income'
      ? 'Receita'
      : k === 'transfer'
        ? 'Transferência'
        : k === 'subscription'
          ? 'Assinatura'
          : 'Gasto';
  const payLabel = (item: FinanceItem) => {
    const from = (item.accountId && accMap.get(item.accountId)) || item.paymentMethod || '';
    const to = item.toAccountId ? accMap.get(item.toAccountId) || '' : '';
    return to ? `${from} -> ${to}` : from;
  };

  const header = [
    'Data',
    'Nome',
    'Tipo',
    'Categoria',
    'Frequência',
    'Parcela',
    'Valor',
    'Moeda',
    'Status',
    'Pagamento',
    'Tags',
    'Observações',
  ];

  const rows: string[][] =
    occs.length > 0
      ? occs.map((occ) => [
          occ.date,
          occ.item.name,
          kindLabel(occ.item.kind),
          getCategoryMeta(occ.item.category).label,
          getCycleLabel(occ.item.cycle),
          occ.installmentTotal ? `${occ.installmentIndex}/${occ.installmentTotal}` : '',
          (occ.amountCents / 100).toFixed(2),
          data.currency,
          occ.item.kind === 'income'
            ? occ.paid
              ? 'Recebido'
              : 'Previsto'
            : occ.paid
              ? 'Pago'
              : occ.status === 'overdue'
                ? 'Vencida'
                : 'Pendente',
          payLabel(occ.item),
          (occ.item.tags ?? []).join(' '),
          occ.item.notes ?? '',
        ])
      : data.items.map((item) => [
          item.startDate,
          item.name,
          kindLabel(item.kind),
          getCategoryMeta(item.category).label,
          getCycleLabel(item.cycle),
          item.installments ? `${item.installments}x` : '',
          (item.amountCents / 100).toFixed(2),
          data.currency,
          item.active ? 'Ativo' : 'Pausado',
          payLabel(item),
          (item.tags ?? []).join(' '),
          item.notes ?? '',
        ]);

  const lines = [header, ...rows].map((cols) => cols.map(escapeCsvCell).join(','));
  return `\uFEFF${lines.join('\r\n')}\r\n`;
}

