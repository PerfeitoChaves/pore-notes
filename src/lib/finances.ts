import type { Note } from '../types/note.ts';

/* ───────────────────────────── Types ───────────────────────────── */

export type CurrencyCode = 'BRL' | 'USD' | 'EUR';
export type FinanceKind = 'subscription' | 'expense';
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
  | 'outros';

export interface FinanceItem {
  id: string;
  name: string;
  /** Stored as integer minor units (centavos / cents) to prevent float drift. */
  amountCents: number;
  kind: FinanceKind;
  cycle: BillingCycle;
  category: FinanceCategory;
  /** First charge / due date in local ISO format (YYYY-MM-DD). */
  startDate: string;
  /** Optional installment count (>= 2) for parcelado expenses (billed monthly). */
  installments?: number;
  /** Preset brand key (e.g. 'netflix', 'spotify') or short emoji/monogram. */
  icon?: string;
  /** Valid 6-digit hex accent color (#rrggbb). */
  color?: string;
  /** Optional payment method label (e.g. 'Nubank', 'Pix', 'Cartão'). */
  paymentMethod?: string;
  notes?: string;
  /** Paused subscriptions stay listed under "Todas" without future occurrences. */
  active: boolean;
  /** Optional ISO date YYYY-MM-DD after which recurrences stop. */
  endDate?: string;
  /**
   * When true (default for recurring subscriptions), occurrences strictly before
   * today are considered automatically paid unless listed in `unpaidDates`.
   */
  autoPay?: boolean;
  /** Occurrence ISO dates explicitly marked paid. */
  paidDates: string[];
  /** Occurrence ISO dates explicitly marked unpaid (overrides autoPay). */
  unpaidDates?: string[];
}

export interface FinancesData {
  version: 1;
  currency: CurrencyCode;
  /** Optional monthly spending ceiling in integer cents. */
  monthlyBudgetCents?: number;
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
}

export interface CategoryBreakdown {
  category: FinanceCategory;
  amountCents: number;
  count: number;
  share: number;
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

export const MAX_FINANCE_ITEMS = 500;
export const MAX_AMOUNT_CENTS = 999_999_999_99;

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
}[] = [
  { id: 'streaming', label: 'Streaming', color: '#E50914' },
  { id: 'software', label: 'Apps & IA', color: '#2563EB' },
  { id: 'moradia', label: 'Casa & Contas', color: '#6366F1' },
  { id: 'alimentacao', label: 'Alimentação', color: '#EA580C' },
  { id: 'transporte', label: 'Transporte', color: '#0284C7' },
  { id: 'saude', label: 'Saúde & Treino', color: '#16A34A' },
  { id: 'educacao', label: 'Educação', color: '#9333EA' },
  { id: 'lazer', label: 'Lazer', color: '#DB2777' },
  { id: 'outros', label: 'Outros', color: '#64748B' },
] as const;

export const FINANCE_SERVICE_PRESETS: readonly FinanceServicePreset[] = [
  {
    id: 'netflix',
    name: 'Netflix',
    monogram: 'N',
    color: '#E50914',
    tileBg: '#121214',
    tileInk: '#E50914',
    category: 'streaming',
    cycle: 'monthly',
    kind: 'subscription',
    suggestedCents: 4490,
  },
  {
    id: 'spotify',
    name: 'Spotify',
    monogram: 'S',
    color: '#1DB954',
    tileBg: '#16A34A',
    tileInk: '#0A1E11',
    category: 'streaming',
    cycle: 'monthly',
    kind: 'subscription',
    suggestedCents: 2190,
  },
  {
    id: 'youtube',
    name: 'YouTube Premium',
    monogram: 'YT',
    color: '#FF0000',
    tileBg: '#DC2626',
    tileInk: '#FFFFFF',
    category: 'streaming',
    cycle: 'monthly',
    kind: 'subscription',
    suggestedCents: 2490,
  },
  {
    id: 'notion',
    name: 'Notion',
    monogram: 'N',
    color: '#18181B',
    tileBg: '#F4F4F5',
    tileInk: '#18181B',
    category: 'software',
    cycle: 'monthly',
    kind: 'subscription',
    suggestedCents: 4990,
  },
  {
    id: 'figma',
    name: 'Figma',
    monogram: 'F',
    color: '#0ACF83',
    tileBg: '#27272A',
    tileInk: '#FFFFFF',
    category: 'software',
    cycle: 'monthly',
    kind: 'subscription',
    suggestedCents: 7500,
  },
  {
    id: 'dropbox',
    name: 'Dropbox',
    monogram: 'D',
    color: '#0061FF',
    tileBg: '#0061FF',
    tileInk: '#FFFFFF',
    category: 'software',
    cycle: 'monthly',
    kind: 'subscription',
    suggestedCents: 5990,
  },
  {
    id: 'chatgpt',
    name: 'ChatGPT Plus',
    monogram: 'AI',
    color: '#10A37F',
    tileBg: '#10A37F',
    tileInk: '#FFFFFF',
    category: 'software',
    cycle: 'monthly',
    kind: 'subscription',
    suggestedCents: 9990,
  },
  {
    id: 'claude',
    name: 'Claude Pro',
    monogram: 'C',
    color: '#D97757',
    tileBg: '#D97757',
    tileInk: '#FFFFFF',
    category: 'software',
    cycle: 'monthly',
    kind: 'subscription',
    suggestedCents: 9990,
  },
  {
    id: 'icloud',
    name: 'iCloud+',
    monogram: 'iC',
    color: '#007AFF',
    tileBg: '#EBF5FF',
    tileInk: '#007AFF',
    category: 'software',
    cycle: 'monthly',
    kind: 'subscription',
    suggestedCents: 1490,
  },
  {
    id: 'google',
    name: 'Google One',
    monogram: '1',
    color: '#4285F4',
    tileBg: '#F8FAFC',
    tileInk: '#2563EB',
    category: 'software',
    cycle: 'monthly',
    kind: 'subscription',
    suggestedCents: 999,
  },
  {
    id: 'github',
    name: 'GitHub',
    monogram: 'GH',
    color: '#24292F',
    tileBg: '#1F2328',
    tileInk: '#FFFFFF',
    category: 'software',
    cycle: 'monthly',
    kind: 'subscription',
    suggestedCents: 2490,
  },
  {
    id: 'prime',
    name: 'Amazon Prime',
    monogram: 'a',
    color: '#00A8E1',
    tileBg: '#0F172A',
    tileInk: '#38BDF8',
    category: 'streaming',
    cycle: 'monthly',
    kind: 'subscription',
    suggestedCents: 1990,
  },
  {
    id: 'disney',
    name: 'Disney+',
    monogram: 'D+',
    color: '#113CCF',
    tileBg: '#1E3A8A',
    tileInk: '#FFFFFF',
    category: 'streaming',
    cycle: 'monthly',
    kind: 'subscription',
    suggestedCents: 4390,
  },
  {
    id: 'max',
    name: 'Max',
    monogram: 'M',
    color: '#002BE7',
    tileBg: '#1D4ED8',
    tileInk: '#FFFFFF',
    category: 'streaming',
    cycle: 'monthly',
    kind: 'subscription',
    suggestedCents: 3990,
  },
  {
    id: 'academia',
    name: 'Academia',
    monogram: 'AC',
    color: '#F97316',
    tileBg: '#FFF7ED',
    tileInk: '#EA580C',
    category: 'saude',
    cycle: 'monthly',
    kind: 'subscription',
    suggestedCents: 12990,
  },
  {
    id: 'internet',
    name: 'Internet / Fibra',
    monogram: 'Wi',
    color: '#0EA5E9',
    tileBg: '#F0F9FF',
    tileInk: '#0284C7',
    category: 'moradia',
    cycle: 'monthly',
    kind: 'expense',
    suggestedCents: 11990,
  },
  {
    id: 'energia',
    name: 'Energia',
    monogram: 'En',
    color: '#CA8A04',
    tileBg: '#FEFCE8',
    tileInk: '#B45309',
    category: 'moradia',
    cycle: 'monthly',
    kind: 'expense',
  },
  {
    id: 'aluguel',
    name: 'Aluguel',
    monogram: 'Al',
    color: '#6366F1',
    tileBg: '#EEF2FF',
    tileInk: '#4F46E5',
    category: 'moradia',
    cycle: 'monthly',
    kind: 'expense',
  },
  {
    id: 'cartao',
    name: 'Fatura do Cartão',
    monogram: 'CC',
    color: '#8B5CF6',
    tileBg: '#F5F3FF',
    tileInk: '#7C3AED',
    category: 'outros',
    cycle: 'monthly',
    kind: 'expense',
  },
] as const;

const VALID_CURRENCIES = new Set<CurrencyCode>(['BRL', 'USD', 'EUR']);
const VALID_KINDS = new Set<FinanceKind>(['subscription', 'expense']);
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
const PRESET_MAP = new Map<string, FinanceServicePreset>(
  FINANCE_SERVICE_PRESETS.map((p) => [p.id, p]),
);
const CURRENCY_MAP = new Map(FINANCE_CURRENCIES.map((c) => [c.code, c]));
const CYCLE_MAP = new Map(FINANCE_CYCLES.map((c) => [c.id, c]));
const CATEGORY_MAP = new Map(FINANCE_CATEGORIES.map((c) => [c.id, c]));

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
  if (!key) return undefined;
  return PRESET_MAP.get(key.toLowerCase());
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
  const sep = meta.spaceAfterSymbol ? ' ' : '';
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

export function formatCentsForInput(cents: number, currency: CurrencyCode = 'BRL'): string {
  if (!Number.isFinite(cents) || cents <= 0) return '';
  const meta = CURRENCY_MAP.get(currency) ?? FINANCE_CURRENCIES[0];
  const fixed = (Math.round(cents) / 100).toFixed(2);
  return meta.decimalSep === ',' ? fixed.replace('.', ',') : fixed;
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
  return `fin_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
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
          : 'outros';

      const startDate = isValidIsoDate(rec.startDate) ? rec.startDate : fallbackStart;
      const endDate =
        isValidIsoDate(rec.endDate) && rec.endDate >= startDate ? rec.endDate : undefined;

      const rawInstallments =
        typeof rec.installments === 'number' && Number.isFinite(rec.installments)
          ? Math.trunc(rec.installments)
          : undefined;
      const installments =
        rawInstallments !== undefined && rawInstallments >= 2
          ? Math.min(120, rawInstallments)
          : undefined;

      const icon = sanitizeShortText(rec.icon, 24);
      const color = normalizeColor(rec.color);
      const paymentMethod = sanitizeShortText(rec.paymentMethod, 40);
      const notes = sanitizeShortText(rec.notes, 300);
      const active = typeof rec.active === 'boolean' ? rec.active : true;
      const autoPay =
        typeof rec.autoPay === 'boolean'
          ? rec.autoPay
          : kind === 'subscription';
      const paidDates = sanitizeDateList(rec.paidDates);
      const unpaidDates = sanitizeDateList(rec.unpaidDates);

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
        ...(paymentMethod ? { paymentMethod } : {}),
        ...(notes ? { notes } : {}),
        active,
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
    items,
  };
}

export function serializeFinancesData(data: FinancesData): string {
  return JSON.stringify(data);
}

/* ─────────────────────────── Recurrence Engine ─────────────────────────── */

function buildOccurrence(
  item: FinanceItem,
  date: string,
  todayIso: string,
  installmentIndex?: number,
  installmentTotal?: number,
): FinanceOccurrence {
  const isExplicitPaid = item.paidDates.includes(date);
  const isExplicitUnpaid = (item.unpaidDates ?? []).includes(date);
  const isAutoPaid = Boolean(item.autoPay) && date < todayIso && !isExplicitUnpaid;
  const paid = isExplicitPaid || isAutoPaid;

  let status: OccurrenceStatus;
  if (paid) status = 'paid';
  else if (date === todayIso) status = 'today';
  else if (date < todayIso) status = 'overdue';
  else status = 'upcoming';

  const { day } = parseIsoDateParts(date);

  return {
    key: `${item.id}@${date}`,
    item,
    date,
    day,
    amountCents: item.amountCents,
    paid,
    status,
    ...(installmentIndex !== undefined && installmentTotal !== undefined
      ? { installmentIndex, installmentTotal }
      : {}),
  };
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
  const monthStartIso = formatIsoDate(year, monthIndex0, 1);
  const monthDays = daysInMonth(year, monthIndex0);
  const monthEndIso = formatIsoDate(year, monthIndex0, monthDays);

  for (const item of data.items) {
    if (!item.active) {
      // Keep historical explicitly paid entries visible when looking at past months.
      for (const paidDate of item.paidDates) {
        if (paidDate >= monthStartIso && paidDate <= monthEndIso) {
          results.push(buildOccurrence(item, paidDate, todayIso));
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
          results.push(
            buildOccurrence(item, occDate, todayIso, monthsDiff + 1, item.installments),
          );
        }
      }
      continue;
    }

    if (item.cycle === 'once') {
      if (start.year === year && start.monthIndex0 === monthIndex0) {
        results.push(buildOccurrence(item, item.startDate, todayIso));
      }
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
          results.push(buildOccurrence(item, cursor, todayIso));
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

    results.push(buildOccurrence(item, occDate, todayIso));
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
  while ((y < end.year || (y === end.year && m0 <= end.monthIndex0)) && guard < 24) {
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

  const catTotals = new Map<FinanceCategory, { amountCents: number; count: number }>();

  for (const occ of occurrences) {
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

  let recurringMonthlyEstimateCents = 0;
  for (const item of data.items) {
    if (!item.active) continue;
    if (item.cycle === 'once' && !item.installments) continue;
    recurringMonthlyEstimateCents += getMonthlyEquivalentCents(item);
  }
  const annualizedRecurringCents = recurringMonthlyEstimateCents * 12;

  const byCategory: CategoryBreakdown[] = Array.from(catTotals.entries())
    .map(([category, info]) => ({
      category,
      amountCents: info.amountCents,
      count: info.count,
      share: totalCents > 0 ? info.amountCents / totalCents : 0,
    }))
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
 * respecting `autoPay` for past dates via `paidDates` and `unpaidDates`.
 */
export function toggleOccurrencePaid(
  data: FinancesData,
  itemId: string,
  dateIso: string,
  todayIso: string,
): FinancesData {
  return {
    ...data,
    items: data.items.map((item) => {
      if (item.id !== itemId) return item;
      const paidSet = new Set(item.paidDates);
      const unpaidSet = new Set(item.unpaidDates ?? []);
      const isAutoPaid = Boolean(item.autoPay) && dateIso < todayIso && !unpaidSet.has(dateIso);
      const currentlyPaid = paidSet.has(dateIso) || isAutoPaid;

      if (currentlyPaid) {
        paidSet.delete(dateIso);
        if (item.autoPay && dateIso < todayIso) {
          unpaidSet.add(dateIso);
        }
      } else {
        unpaidSet.delete(dateIso);
        if (!(item.autoPay && dateIso < todayIso)) {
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

/* ─────────────────────────── Workspace & Meu Dia ─────────────────────────── */

export function collectUpcomingFinances(
  notes: readonly Note[],
  unlockedIds: ReadonlySet<string>,
  todayIso: string,
  horizonDays = 7,
): MyDayFinancesOverview {
  const { year, monthIndex0 } = parseIsoDateParts(todayIso);
  const overdueFrom = shiftIsoDateDays(todayIso, -7);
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
    const noteTitle = n.title.trim() || 'Gastos & Assinaturas';

    // Current-month remaining total across this page.
    const monthOccs = getOccurrencesForMonth(data, year, monthIndex0, todayIso);
    const monthSummary = summarizeMonth(data, monthOccs);
    remainingByCurrency[data.currency] =
      (remainingByCurrency[data.currency] ?? 0) + monthSummary.remainingCents;

    // Collect overdue (up to 7 days back, unpaid) + upcoming (today..today+horizonDays).
    const windowOccs = getOccurrencesInRange(data, overdueFrom, horizonEnd, todayIso);
    for (const occ of windowOccs) {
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
  const { year, monthIndex0 } = parseIsoDateParts(todayIso);
  let count = 0;

  for (const n of notes) {
    if (n.archived || n.trashedAt) continue;
    if (n.pageType !== 'finances') continue;
    if (n.lock && !unlockedIds.has(n.id)) continue;

    const data = parseFinancesData(n.content);
    const monthOccs = getOccurrencesForMonth(data, year, monthIndex0, todayIso);
    for (const occ of monthOccs) {
      if (!occ.paid && occ.date <= todayIso) {
        count += 1;
      }
    }
  }

  return count;
}

/* ─────────────────────────── Excerpt, Search & Markdown ─────────────────────────── */

export function getFinancesExcerpt(rawContent: string, todayIso = getTodayIsoLocal()): string {
  const data = parseFinancesData(rawContent);
  const activeCount = data.items.filter((i) => i.active).length;
  if (data.items.length === 0) return 'Nenhuma assinatura ou gasto cadastrado';

  const { year, monthIndex0 } = parseIsoDateParts(todayIso);
  const occs = getOccurrencesForMonth(data, year, monthIndex0, todayIso);
  const summary = summarizeMonth(data, occs);

  const countLabel = `${activeCount} ${activeCount === 1 ? 'item ativo' : 'itens ativos'}`;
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
  return data.items
    .map((item) => {
      const cat = getCategoryMeta(item.category).label;
      const cycle = getCycleLabel(item.cycle);
      return `${item.name} ${cat} ${cycle} ${item.paymentMethod ?? ''} ${item.notes ?? ''}`.trim();
    })
    .join('\n');
}

export function exportFinancesToMarkdown(
  rawContent: string,
  todayIso = getTodayIsoLocal(),
): string {
  const data = parseFinancesData(rawContent);
  if (data.items.length === 0) return '_Nenhum gasto ou assinatura cadastrado._';

  const { year, monthIndex0 } = parseIsoDateParts(todayIso);
  const occs = getOccurrencesForMonth(data, year, monthIndex0, todayIso);
  const summary = summarizeMonth(data, occs);
  const monthLabel = `${getMonthNamePt(monthIndex0)} ${year}`;

  const lines: string[] = [
    `## Resumo — ${monthLabel}`,
    '',
    `- **Restante no mês:** ${formatMoney(summary.remainingCents, data.currency)}`,
    `- **Total do mês:** ${formatMoney(summary.totalCents, data.currency)} (${summary.paidCount}/${occs.length} pagos)`,
    `- **Projeção anual (recorrentes):** ${formatMoney(summary.annualizedRecurringCents, data.currency)}`,
  ];

  if (summary.budgetCents > 0) {
    lines.push(
      `- **Orçamento mensal:** ${formatMoney(summary.budgetCents, data.currency)} (${summary.budgetPercent ?? 0}% usado)`,
    );
  }

  lines.push('', '## Lançamentos', '');
  for (const item of data.items) {
    const statusTag = item.active ? '' : ' _(pausada)_';
    const cycleLabel = item.installments
      ? `${item.installments}x parcelado`
      : getCycleLabel(item.cycle);
    const catLabel = getCategoryMeta(item.category).label;
    const pay = item.paymentMethod ? ` · ${item.paymentMethod}` : '';
    lines.push(
      `- **${item.name}** — ${formatMoney(item.amountCents, data.currency)} (${cycleLabel} · ${catLabel} · início ${item.startDate}${pay})${statusTag}${item.notes ? `\n  ${item.notes}` : ''}`,
    );
  }

  return lines.join('\n');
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
    if (occs[0]?.paid) {
      paidCount += 1;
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
    totalCents: item.amountCents * totalInstallments,
    paidCents: item.amountCents * paidCount,
    remainingCents: item.amountCents * remainingCount,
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

export function toggleFinanceItemActive(data: FinancesData, itemId: string): FinancesData {
  return {
    ...data,
    items: data.items.map((it) => (it.id === itemId ? { ...it, active: !it.active } : it)),
  };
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
    'Observações',
  ];

  const rows: string[][] =
    occs.length > 0
      ? occs.map((occ) => [
          occ.date,
          occ.item.name,
          occ.item.kind === 'subscription' ? 'Assinatura' : 'Gasto',
          getCategoryMeta(occ.item.category).label,
          getCycleLabel(occ.item.cycle),
          occ.installmentTotal ? `${occ.installmentIndex}/${occ.installmentTotal}` : '',
          (occ.amountCents / 100).toFixed(2),
          data.currency,
          occ.paid ? 'Pago' : occ.status === 'overdue' ? 'Vencida' : 'Pendente',
          occ.item.paymentMethod ?? '',
          occ.item.notes ?? '',
        ])
      : data.items.map((item) => [
          item.startDate,
          item.name,
          item.kind === 'subscription' ? 'Assinatura' : 'Gasto',
          getCategoryMeta(item.category).label,
          getCycleLabel(item.cycle),
          item.installments ? `${item.installments}x` : '',
          (item.amountCents / 100).toFixed(2),
          data.currency,
          item.active ? 'Ativo' : 'Pausado',
          item.paymentMethod ?? '',
          item.notes ?? '',
        ]);

  const lines = [header, ...rows].map((cols) => cols.map(escapeCsvCell).join(','));
  return `\uFEFF${lines.join('\r\n')}\r\n`;
}

