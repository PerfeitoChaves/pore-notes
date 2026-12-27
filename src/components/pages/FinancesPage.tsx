import '../../styles/finances.css';
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from 'react';
import { useFocusTrap } from '../../hooks/useFocusTrap';
import { useTodayIso } from '../../hooks/useTodayIso';
import {
  FINANCE_CATEGORIES,
  FINANCE_CURRENCIES,
  FINANCE_CYCLES,
  FINANCE_SERVICE_PRESETS,
  contributeToGoal,
  daysInMonth,
  duplicateFinanceItem,
  exportFinancesToCsv,
  formatCentsForInput,
  formatIsoDate,
  formatMoney,
  formatMoneyParts,
  formatShortDateLabelPt,
  getBreakdownByKind,
  getCategoryMeta,
  getCycleLabel,
  getInstallmentProgress,
  getMonthNamePt,
  getMonthlyEquivalentCents,
  getMonthlyTrend,
  getNextOccurrenceDate,
  getOccurrencesForMonth,
  makeFinanceItemId,
  parseFinancesData,
  parseIsoDateParts,
  parseMoneyInputToCents,
  setCategoryBudget,
  summarizeAccounts,
  summarizeMonth,
  toggleFinanceItemActive,
  toggleOccurrencePaid,
  type BillingCycle,
  type CurrencyCode,
  type FinanceAccount,
  type FinanceCategory,
  type FinanceGoal,
  type FinanceItem,
  type FinanceKind,
  type FinanceOccurrence,
  type FinanceServicePreset,
} from '../../lib/finances';
import type { Note } from '../../types/note';
import { FinanceBadge } from '../FinanceBadge';
import {
  CheckIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  CloseIcon,
  CopyIcon,
  DownloadIcon,
  EditIcon,
  FilePlusIcon,
  MoreHorizontalIcon,
  PlusIcon,
  SearchIcon,
  TrashIcon,
} from '../Icons';
import { PoreMeter } from '../PoreMeter';
import { SegmentedControl } from '../SegmentedControl';
import { AccountsAndGoalsView, CategoryBudgetsCard } from './FinancesHubPanels';
import { SubpageFooterStrip, useNoteJsonState } from './useNoteJsonState';

interface FinancesPageProps {
  note: Note;
  childSubpages: Note[];
  allFinanceNotes?: readonly Note[];
  readOnly?: boolean;
  onUpdateTitle: (title: string) => void;
  onUpdateContent: (content: string) => void;
  onCreateSubpage: () => void;
  onCreateFinancePage?: () => void;
  onSelectNote: (id: string) => void;
  onNotify?: (msg: string) => void;
}

type MainView = 'calendar' | 'summary' | 'accounts' | 'catalog';
type MonthListTab = 'upcoming' | 'month';
type SortMode = 'date' | 'amount' | 'category';
type CatalogSortMode = 'name' | 'amount' | 'monthly' | 'category';
type KindFilter = 'all' | 'subscription' | 'expense' | 'income';

const MAIN_VIEW_OPTIONS = [
  { value: 'calendar' as const, label: 'Calendário' },
  { value: 'summary' as const, label: 'Resumo' },
  { value: 'accounts' as const, label: 'Contas & Metas' },
  { value: 'catalog' as const, label: 'Lançamentos' },
];

const WEEKDAYS_SHORT = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'] as const;

const COLOR_SWATCHES = [
  '#18181B',
  '#E50914',
  '#16A34A',
  '#2563EB',
  '#6366F1',
  '#9333EA',
  '#DB2777',
  '#EA580C',
  '#0284C7',
] as const;

const QUICK_START_IDS = ['salario', 'netflix', 'spotify', 'chatgpt', 'notion', 'aluguel'] as const;

const TILE_TILTS = [-4.5, 3.2, -2.8, 4.0, -3.6, 2.4] as const;

function tileTiltForId(id: string): number {
  let hash = 0;
  for (let i = 0; i < id.length; i += 1) {
    hash = (hash * 31 + id.charCodeAt(i)) | 0;
  }
  return TILE_TILTS[Math.abs(hash) % TILE_TILTS.length];
}

interface CalendarCell {
  iso: string;
  year: number;
  monthIndex0: number;
  day: number;
  inCurrentMonth: boolean;
}

function buildMonthCells(year: number, monthIndex0: number): CalendarCell[] {
  const firstDow = new Date(year, monthIndex0, 1).getDay();
  const totalDays = daysInMonth(year, monthIndex0);
  const prevMonthDate = new Date(year, monthIndex0, 0);
  const prevYear = prevMonthDate.getFullYear();
  const prevMonth0 = prevMonthDate.getMonth();
  const prevDays = prevMonthDate.getDate();

  const cells: CalendarCell[] = [];
  for (let i = firstDow - 1; i >= 0; i -= 1) {
    const day = prevDays - i;
    cells.push({
      iso: formatIsoDate(prevYear, prevMonth0, day),
      year: prevYear,
      monthIndex0: prevMonth0,
      day,
      inCurrentMonth: false,
    });
  }

  for (let day = 1; day <= totalDays; day += 1) {
    cells.push({
      iso: formatIsoDate(year, monthIndex0, day),
      year,
      monthIndex0,
      day,
      inCurrentMonth: true,
    });
  }

  const nextMonthDate = new Date(year, monthIndex0 + 1, 1);
  const nextYear = nextMonthDate.getFullYear();
  const nextMonth0 = nextMonthDate.getMonth();
  const targetLen = cells.length <= 35 ? 35 : 42;
  let nextDay = 1;
  while (cells.length < targetLen) {
    cells.push({
      iso: formatIsoDate(nextYear, nextMonth0, nextDay),
      year: nextYear,
      monthIndex0: nextMonth0,
      day: nextDay,
      inCurrentMonth: false,
    });
    nextDay += 1;
  }

  return cells;
}

function formatCompactMoney(cents: number, currency: CurrencyCode): string {
  const meta = FINANCE_CURRENCIES.find((c) => c.code === currency) ?? FINANCE_CURRENCIES[0];
  const val = cents / 100;
  if (val >= 1000) {
    const k = val / 1000;
    const str = k >= 10 ? Math.round(k).toString() : k.toFixed(1).replace('.', meta.decimalSep);
    return `${meta.symbol}${str}k`;
  }
  return `${meta.symbol}${Math.round(val)}`;
}

/* ─────────────────────────── Item Editor Modal ─────────────────────────── */

interface EditorDraft {
  editingId: string | null;
  name: string;
  amountText: string;
  kind: FinanceKind;
  cycle: BillingCycle;
  category: FinanceCategory;
  startDate: string;
  isInstallment: boolean;
  installments: number;
  icon: string;
  color: string;
  accountId: string;
  paymentMethod: string;
  notes: string;
  active: boolean;
  autoPay: boolean;
}

function createDraftFromItem(item: FinanceItem, currency: CurrencyCode): EditorDraft {
  return {
    editingId: item.id,
    name: item.name,
    amountText: formatCentsForInput(item.amountCents, currency),
    kind: item.kind,
    cycle: item.cycle,
    category: item.category,
    startDate: item.startDate,
    isInstallment: Boolean(item.installments && item.installments >= 2),
    installments: item.installments ?? 3,
    icon: item.icon ?? '',
    color: item.color ?? getCategoryMeta(item.category).color,
    accountId: item.accountId ?? '',
    paymentMethod: item.paymentMethod ?? '',
    notes: item.notes ?? '',
    active: item.active,
    autoPay: Boolean(item.autoPay),
  };
}

function createEmptyDraft(
  defaultDate: string,
  preset?: FinanceServicePreset,
  currency: CurrencyCode = 'BRL',
  defaultKind: FinanceKind = 'subscription',
): EditorDraft {
  if (preset) {
    return {
      editingId: null,
      name: preset.name,
      amountText: preset.suggestedCents ? formatCentsForInput(preset.suggestedCents, currency) : '',
      kind: preset.kind,
      cycle: preset.cycle,
      category: preset.category,
      startDate: defaultDate,
      isInstallment: false,
      installments: 3,
      icon: preset.id,
      color: preset.color,
      accountId: '',
      paymentMethod: '',
      notes: '',
      active: true,
      autoPay: preset.kind === 'subscription' || preset.kind === 'income',
    };
  }
  if (defaultKind === 'income') {
    return {
      editingId: null,
      name: '',
      amountText: '',
      kind: 'income',
      cycle: 'monthly',
      category: 'salario',
      startDate: defaultDate,
      isInstallment: false,
      installments: 3,
      icon: 'salario',
      color: '#15803D',
      accountId: '',
      paymentMethod: '',
      notes: '',
      active: true,
      autoPay: false,
    };
  }
  return {
    editingId: null,
    name: '',
    amountText: '',
    kind: defaultKind,
    cycle: defaultKind === 'subscription' ? 'monthly' : 'once',
    category: defaultKind === 'subscription' ? 'streaming' : 'outros',
    startDate: defaultDate,
    isInstallment: false,
    installments: 3,
    icon: '',
    color: '#18181B',
    accountId: '',
    paymentMethod: '',
    notes: '',
    active: true,
    autoPay: defaultKind === 'subscription',
  };
}

interface FinanceItemModalProps {
  draft: EditorDraft;
  currency: CurrencyCode;
  accounts: readonly FinanceAccount[];
  onSave: (draft: EditorDraft) => void;
  onDelete?: (id: string) => void;
  onClose: () => void;
}

function FinanceItemModal({
  draft: initialDraft,
  currency,
  accounts,
  onSave,
  onDelete,
  onClose,
}: FinanceItemModalProps) {
  const [draft, setDraft] = useState<EditorDraft>(initialDraft);
  const [error, setError] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const nameInputRef = useRef<HTMLInputElement>(null);
  useFocusTrap(dialogRef, true);

  useEffect(() => {
    nameInputRef.current?.focus();
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const applyPreset = (preset: FinanceServicePreset) => {
    setDraft((prev) => ({
      ...prev,
      name: preset.name,
      amountText:
        prev.amountText.trim() || !preset.suggestedCents
          ? prev.amountText
          : formatCentsForInput(preset.suggestedCents, currency),
      kind: preset.kind,
      cycle: preset.cycle,
      category: preset.category,
      icon: preset.id,
      color: preset.color,
      autoPay: preset.kind === 'subscription',
      isInstallment: false,
    }));
    setError(null);
  };

  const amountCentsPreview = parseMoneyInputToCents(draft.amountText);
  const currencySymbol =
    FINANCE_CURRENCIES.find((c) => c.code === currency)?.symbol ?? 'R$';
  const isIncome = draft.kind === 'income';
  const activeAccounts = accounts.filter((a) => !a.archived);
  const availableCategories = FINANCE_CATEGORIES.filter(
    (c) => (isIncome ? c.flow === 'income' : c.flow === 'expense') || c.id === draft.category,
  );

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!draft.name.trim()) {
      setError(
        isIncome
          ? 'Informe o nome da receita (ex.: Salário, Freelance).'
          : 'Informe o nome da assinatura ou gasto.',
      );
      nameInputRef.current?.focus();
      return;
    }
    if (parseMoneyInputToCents(draft.amountText) <= 0) {
      setError('Informe um valor maior que zero.');
      return;
    }
    onSave(draft);
  };

  return (
    <div className="picker-backdrop" role="presentation" onClick={onClose}>
      <div
        ref={dialogRef}
        className="fin-modal"
        role="dialog"
        aria-modal="true"
        aria-label={draft.editingId ? 'Editar lançamento' : 'Novo lançamento financeiro'}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="fin-modal-head">
          <h2 className="fin-modal-title">
            {draft.editingId
              ? 'Editar lançamento'
              : isIncome
                ? 'Nova receita / entrada'
                : 'Novo gasto ou assinatura'}
          </h2>
          <button
            type="button"
            className="icon-btn"
            onClick={onClose}
            aria-label="Fechar"
          >
            <CloseIcon size={14} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="fin-modal-body">
          <div className="fin-form-field">
            <label>Atalhos populares</label>
            <div className="fin-preset-strip">
              {FINANCE_SERVICE_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  className={`fin-preset-pill${draft.icon === preset.id ? ' is-selected' : ''}`}
                  onClick={() => applyPreset(preset)}
                >
                  <FinanceBadge
                    item={{
                      name: preset.name,
                      icon: preset.id,
                      color: preset.color,
                      category: preset.category,
                    }}
                    size="xs"
                  />
                  <span>{preset.name}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="fin-kind-toggle fin-kind-toggle--3" role="radiogroup" aria-label="Tipo de lançamento">
            <button
              type="button"
              role="radio"
              aria-checked={draft.kind === 'subscription'}
              className={`fin-kind-btn${draft.kind === 'subscription' ? ' is-active' : ''}`}
              onClick={() =>
                setDraft((p) => ({
                  ...p,
                  kind: 'subscription',
                  cycle: p.cycle === 'once' ? 'monthly' : p.cycle,
                  category:
                    getCategoryMeta(p.category).id === p.category &&
                    FINANCE_CATEGORIES.find((c) => c.id === p.category)?.flow === 'income'
                      ? 'streaming'
                      : p.category,
                  isInstallment: false,
                  autoPay: true,
                }))
              }
            >
              Assinatura
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={draft.kind === 'expense'}
              className={`fin-kind-btn${draft.kind === 'expense' ? ' is-active' : ''}`}
              onClick={() =>
                setDraft((p) => ({
                  ...p,
                  kind: 'expense',
                  category:
                    FINANCE_CATEGORIES.find((c) => c.id === p.category)?.flow === 'income'
                      ? 'outros'
                      : p.category,
                  autoPay: false,
                }))
              }
            >
              Gasto / Conta
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={draft.kind === 'income'}
              className={`fin-kind-btn fin-kind-btn--income${draft.kind === 'income' ? ' is-active' : ''}`}
              onClick={() =>
                setDraft((p) => ({
                  ...p,
                  kind: 'income',
                  category:
                    FINANCE_CATEGORIES.find((c) => c.id === p.category)?.flow === 'income'
                      ? p.category
                      : 'salario',
                  color: '#15803D',
                  isInstallment: false,
                  autoPay: false,
                }))
              }
            >
              Receita (+)
            </button>
          </div>

          <div className="fin-form-row">
            <div className="fin-form-field">
              <label htmlFor="fin-name-input">Nome</label>
              <input
                ref={nameInputRef}
                id="fin-name-input"
                type="text"
                className="fin-input"
                placeholder={
                  isIncome
                    ? 'Ex.: Salário, Freelance, Dividendos'
                    : 'Ex.: Netflix, Aluguel, Mercado'
                }
                maxLength={80}
                value={draft.name}
                onChange={(e) => {
                  setDraft((p) => ({ ...p, name: e.target.value }));
                  if (error) setError(null);
                }}
              />
            </div>

            <div className="fin-form-field">
              <label htmlFor="fin-amount-input">
                {draft.isInstallment
                  ? `Valor da parcela (${currencySymbol})`
                  : `Valor (${currencySymbol})`}
              </label>
              <input
                id="fin-amount-input"
                type="text"
                inputMode="decimal"
                className="fin-input"
                placeholder={currency === 'USD' ? '15.99' : '44,90'}
                value={draft.amountText}
                onChange={(e) => {
                  setDraft((p) => ({ ...p, amountText: e.target.value }));
                  if (error) setError(null);
                }}
              />
            </div>
          </div>

          <div className="fin-form-row">
            <div className="fin-form-field">
              <label htmlFor="fin-date-input">
                {isIncome
                  ? 'Data de recebimento'
                  : draft.isInstallment
                    ? '1ª parcela'
                    : draft.cycle === 'once'
                      ? 'Data'
                      : 'Data de cobrança'}
              </label>
              <input
                id="fin-date-input"
                type="date"
                className="fin-input"
                value={draft.startDate}
                onChange={(e) => setDraft((p) => ({ ...p, startDate: e.target.value }))}
              />
            </div>

            <div className="fin-form-field">
              <label htmlFor="fin-cycle-select">Frequência</label>
              <select
                id="fin-cycle-select"
                className="fin-input"
                disabled={draft.isInstallment}
                value={draft.isInstallment ? 'monthly' : draft.cycle}
                onChange={(e) =>
                  setDraft((p) => ({ ...p, cycle: e.target.value as BillingCycle }))
                }
              >
                {FINANCE_CYCLES.map((cy) => (
                  <option key={cy.id} value={cy.id}>
                    {cy.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {draft.kind === 'expense' && (
            <div className="fin-form-row">
              <label className="fin-check-row">
                <input
                  type="checkbox"
                  checked={draft.isInstallment}
                  onChange={(e) =>
                    setDraft((p) => ({
                      ...p,
                      isInstallment: e.target.checked,
                      cycle: e.target.checked ? 'monthly' : p.cycle,
                    }))
                  }
                />
                <span>Compra parcelada</span>
              </label>

              {draft.isInstallment && (
                <div className="fin-form-field">
                  <label htmlFor="fin-inst-input">
                    Parcelas
                    {amountCentsPreview > 0
                      ? ` · Total ${formatMoney(amountCentsPreview * draft.installments, currency)}`
                      : ''}
                  </label>
                  <input
                    id="fin-inst-input"
                    type="number"
                    min={2}
                    max={48}
                    className="fin-input"
                    value={draft.installments}
                    onChange={(e) => {
                      const val = Number.parseInt(e.target.value, 10);
                      setDraft((p) => ({
                        ...p,
                        installments: Number.isFinite(val) ? Math.max(2, Math.min(48, val)) : 2,
                      }));
                    }}
                  />
                </div>
              )}
            </div>
          )}

          <div className="fin-form-row">
            <div className="fin-form-field">
              <label htmlFor="fin-category-select">Categoria</label>
              <select
                id="fin-category-select"
                className="fin-input"
                value={draft.category}
                onChange={(e) => {
                  const nextCat = e.target.value as FinanceCategory;
                  setDraft((p) => {
                    const prevCatColor = getCategoryMeta(p.category).color.toUpperCase();
                    const isDefaultColor =
                      p.color.toUpperCase() === '#18181B' ||
                      p.color.toUpperCase() === prevCatColor;
                    return {
                      ...p,
                      category: nextCat,
                      ...(isDefaultColor && !p.icon
                        ? { color: getCategoryMeta(nextCat).color }
                        : {}),
                    };
                  });
                }}
              >
                {availableCategories.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.label}
                  </option>
                ))}
              </select>
            </div>

            {activeAccounts.length > 0 ? (
              <div className="fin-form-field">
                <label htmlFor="fin-account-select">Conta / Cartão</label>
                <select
                  id="fin-account-select"
                  className="fin-input"
                  value={draft.accountId}
                  onChange={(e) => {
                    const nextAccId = e.target.value;
                    const acc = activeAccounts.find((a) => a.id === nextAccId);
                    setDraft((p) => ({
                      ...p,
                      accountId: nextAccId,
                      paymentMethod: acc ? acc.name : p.paymentMethod,
                    }));
                  }}
                >
                  <option value="">Sem conta vinculada</option>
                  {activeAccounts.map((acc) => (
                    <option key={acc.id} value={acc.id}>
                      {acc.name}
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <div className="fin-form-field">
                <label htmlFor="fin-payment-input">Pagamento / Conta (opcional)</label>
                <input
                  id="fin-payment-input"
                  type="text"
                  className="fin-input"
                  placeholder="Ex.: Nubank, Pix, Débito"
                  maxLength={40}
                  value={draft.paymentMethod}
                  onChange={(e) => setDraft((p) => ({ ...p, paymentMethod: e.target.value }))}
                />
              </div>
            )}
          </div>

          <div className="fin-form-row">
            <div className="fin-form-field">
              <label htmlFor="fin-icon-input">Ícone / Emoji (opcional)</label>
              <input
                id="fin-icon-input"
                type="text"
                className="fin-input"
                placeholder="Ex.: 🎵, 🏠 ou deixe vazio"
                maxLength={16}
                value={draft.icon}
                onChange={(e) => setDraft((p) => ({ ...p, icon: e.target.value }))}
              />
            </div>

            <div className="fin-form-field">
              <label>Cor do selo</label>
              <div className="fin-swatches">
                {COLOR_SWATCHES.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    className={`fin-swatch${draft.color.toUpperCase() === hex ? ' is-selected' : ''}`}
                    style={{ background: hex }}
                    aria-label={`Cor ${hex}`}
                    onClick={() => setDraft((p) => ({ ...p, color: hex }))}
                  />
                ))}
              </div>
            </div>
          </div>

          <div className="fin-form-field">
            <label htmlFor="fin-notes-input">Observações (opcional)</label>
            <input
              id="fin-notes-input"
              type="text"
              className="fin-input"
              placeholder={
                isIncome
                  ? 'Ex.: Salário líquido, projeto cliente X…'
                  : 'Plano família, conta compartilhada, lembrete de cancelar…'
              }
              maxLength={300}
              value={draft.notes}
              onChange={(e) => setDraft((p) => ({ ...p, notes: e.target.value }))}
            />
          </div>

          <label className="fin-check-row">
            <input
              type="checkbox"
              checked={draft.autoPay}
              onChange={(e) => setDraft((p) => ({ ...p, autoPay: e.target.checked }))}
            />
            <span>
              {isIncome
                ? 'Marcar recebimentos de dias anteriores como recebidos automaticamente'
                : 'Marcar cobranças de dias anteriores como pagas automaticamente'}
            </span>
          </label>

          {draft.editingId && (
            <label className="fin-check-row">
              <input
                type="checkbox"
                checked={!draft.active}
                onChange={(e) => setDraft((p) => ({ ...p, active: !e.target.checked }))}
              />
              <span>Pausar lançamento (mantém histórico sem gerar novos lançamentos)</span>
            </label>
          )}

          {error && (
            <p style={{ margin: 0, fontSize: '0.78rem', color: 'var(--danger)' }} role="alert">
              {error}
            </p>
          )}

          <div className="fin-modal-foot">
            <div className="fin-modal-foot-left">
              {draft.editingId && onDelete && (
                <button
                  type="button"
                  className="fin-btn-danger"
                  onClick={() => onDelete(draft.editingId!)}
                >
                  <TrashIcon size={14} />
                  <span>Excluir</span>
                </button>
              )}
            </div>
            <div className="fin-modal-foot-right">
              <button type="button" className="spec-ghost-btn" onClick={onClose}>
                Cancelar
              </button>
              <button type="submit" className="spec-primary-btn">
                {draft.editingId ? 'Salvar' : 'Adicionar'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}

/* ─────────────────────────── Main FinancesPage ─────────────────────────── */

export function FinancesPage({
  note,
  childSubpages,
  allFinanceNotes,
  readOnly = false,
  onUpdateTitle,
  onUpdateContent,
  onCreateSubpage,
  onCreateFinancePage,
  onSelectNote,
  onNotify,
}: FinancesPageProps) {
  const [data, commit] = useNoteJsonState(
    note.id,
    note.content,
    parseFinancesData,
    onUpdateContent,
  );
  const todayIso = useTodayIso();
  const todayParts = useMemo(() => parseIsoDateParts(todayIso), [todayIso]);

  const [mainView, setMainView] = useState<MainView>('calendar');
  const [viewYear, setViewYear] = useState(todayParts.year);
  const [viewMonth0, setViewMonth0] = useState(todayParts.monthIndex0);
  const [flipDir, setFlipDir] = useState<'next' | 'prev' | null>(null);
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [heroShowsTotal, setHeroShowsTotal] = useState(false);

  const [monthTab, setMonthTab] = useState<MonthListTab>('upcoming');
  const [sortMode, setSortMode] = useState<SortMode>('date');
  const [catalogSort, setCatalogSort] = useState<CatalogSortMode>('name');
  const [catalogQuery, setCatalogQuery] = useState('');
  const [kindFilter, setKindFilter] = useState<KindFilter>('all');
  const [categoryFilter, setCategoryFilter] = useState<FinanceCategory | 'all'>('all');

  const [editorDraft, setEditorDraft] = useState<EditorDraft | null>(null);
  const [pageMenuOpen, setPageMenuOpen] = useState(false);
  const [budgetDraft, setBudgetDraft] = useState('');
  const pageMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!pageMenuOpen) return;
    setBudgetDraft(
      data.monthlyBudgetCents ? formatCentsForInput(data.monthlyBudgetCents, data.currency) : '',
    );
    const onPointerDown = (e: MouseEvent) => {
      if (pageMenuRef.current && !pageMenuRef.current.contains(e.target as Node)) {
        setPageMenuOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPageMenuOpen(false);
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [pageMenuOpen, data.monthlyBudgetCents, data.currency]);

  const isCurrentMonth =
    viewYear === todayParts.year && viewMonth0 === todayParts.monthIndex0;
  const isFutureMonth =
    viewYear > todayParts.year ||
    (viewYear === todayParts.year && viewMonth0 > todayParts.monthIndex0);

  const shiftMonth = (delta: number) => {
    const dt = new Date(viewYear, viewMonth0 + delta, 1);
    setFlipDir(delta >= 0 ? 'next' : 'prev');
    setViewYear(dt.getFullYear());
    setViewMonth0(dt.getMonth());
    setSelectedDate(null);
  };

  const jumpToMonth = (year: number, monthIndex0: number, switchToCalendar = false) => {
    const curKey = viewYear * 12 + viewMonth0;
    const targetKey = year * 12 + monthIndex0;
    setFlipDir(targetKey >= curKey ? 'next' : 'prev');
    setViewYear(year);
    setViewMonth0(monthIndex0);
    setSelectedDate(null);
    if (switchToCalendar) setMainView('calendar');
  };

  const jumpToToday = () => {
    jumpToMonth(todayParts.year, todayParts.monthIndex0);
  };

  const monthOccurrences = useMemo(
    () => getOccurrencesForMonth(data, viewYear, viewMonth0, todayIso),
    [data, viewYear, viewMonth0, todayIso],
  );

  const summary = useMemo(
    () => summarizeMonth(data, monthOccurrences),
    [data, monthOccurrences],
  );

  const portfolio = useMemo(
    () => summarizeAccounts(data, monthOccurrences),
    [data, monthOccurrences],
  );

  const accountNameMap = useMemo(
    () => new Map((data.accounts ?? []).map((a) => [a.id, a.name])),
    [data.accounts],
  );

  const trend = useMemo(
    () => getMonthlyTrend(data, viewYear, viewMonth0, todayIso, 3, 2),
    [data, viewYear, viewMonth0, todayIso],
  );

  const kindBreakdown = useMemo(
    () => getBreakdownByKind(monthOccurrences),
    [monthOccurrences],
  );

  const activeInstallments = useMemo(
    () =>
      data.items
        .filter((it) => it.active && it.installments && it.installments >= 2)
        .map((it) => getInstallmentProgress(it, todayIso))
        .filter((p): p is NonNullable<typeof p> => Boolean(p && p.remainingCount > 0))
        .sort((a, b) => b.remainingCents - a.remainingCents),
    [data.items, todayIso],
  );

  const occurrencesByDate = useMemo(() => {
    const map = new Map<string, FinanceOccurrence[]>();
    for (const occ of monthOccurrences) {
      const list = map.get(occ.date) ?? [];
      list.push(occ);
      map.set(occ.date, list);
    }
    return map;
  }, [monthOccurrences]);

  const calendarCells = useMemo(
    () => buildMonthCells(viewYear, viewMonth0),
    [viewYear, viewMonth0],
  );

  const usedCategories = useMemo(() => {
    const set = new Set<FinanceCategory>();
    for (const item of data.items) set.add(item.category);
    return FINANCE_CATEGORIES.filter((c) => set.has(c.id));
  }, [data.items]);

  const heroCents =
    isCurrentMonth && !heroShowsTotal ? summary.remainingCents : summary.totalCents;
  const heroParts = formatMoneyParts(heroCents, data.currency);
  const monthNameLower = getMonthNamePt(viewMonth0).toLowerCase();
  const heroCaption = isCurrentMonth
    ? heroShowsTotal
      ? `Total de gastos em ${monthNameLower}`
      : summary.remainingCents === 0 && summary.totalCents > 0
        ? 'Tudo pago neste mês ✓'
        : 'Restante a pagar neste mês'
    : isFutureMonth
      ? `Gastos previstos em ${monthNameLower}`
      : `Total de gastos em ${monthNameLower}`;

  const upcomingCount = useMemo(
    () => monthOccurrences.filter((o) => !o.paid).length,
    [monthOccurrences],
  );

  const outflowOccurrencesCount = useMemo(
    () => monthOccurrences.filter((o) => o.item.kind !== 'income').length,
    [monthOccurrences],
  );

  const monthListOptions = useMemo(
    () => [
      { value: 'upcoming' as const, label: `Próximas (${upcomingCount})` },
      { value: 'month' as const, label: `No mês (${monthOccurrences.length})` },
    ],
    [upcomingCount, monthOccurrences.length],
  );

  const visibleOccurrences = useMemo(() => {
    let list = monthOccurrences;
    if (selectedDate) {
      list = list.filter((occ) => occ.date === selectedDate);
    } else if (monthTab === 'upcoming') {
      list = list.filter((occ) => !occ.paid);
    }
    if (kindFilter !== 'all') {
      list = list.filter((occ) => occ.item.kind === kindFilter);
    }
    if (categoryFilter !== 'all') {
      list = list.filter((occ) => occ.item.category === categoryFilter);
    }

    const sorted = [...list];
    if (sortMode === 'amount') {
      sorted.sort((a, b) => b.amountCents - a.amountCents || a.date.localeCompare(b.date));
    } else if (sortMode === 'category') {
      sorted.sort(
        (a, b) =>
          getCategoryMeta(a.item.category).label.localeCompare(
            getCategoryMeta(b.item.category).label,
            'pt-BR',
          ) || a.date.localeCompare(b.date),
      );
    } else {
      sorted.sort((a, b) => {
        if (a.paid !== b.paid) return Number(a.paid) - Number(b.paid);
        return a.date.localeCompare(b.date) || b.amountCents - a.amountCents;
      });
    }
    return sorted;
  }, [monthOccurrences, selectedDate, monthTab, kindFilter, categoryFilter, sortMode]);

  const catalogItems = useMemo(() => {
    const q = catalogQuery.trim().toLowerCase();
    let list = data.items;
    if (kindFilter !== 'all') {
      list = list.filter((it) => it.kind === kindFilter);
    }
    if (categoryFilter !== 'all') {
      list = list.filter((it) => it.category === categoryFilter);
    }
    if (q) {
      list = list.filter((it) => {
        const accName = it.accountId ? accountNameMap.get(it.accountId) ?? '' : '';
        const hay = `${it.name} ${getCategoryMeta(it.category).label} ${accName} ${
          it.paymentMethod ?? ''
        } ${it.notes ?? ''}`.toLowerCase();
        return hay.includes(q);
      });
    }
    const sorted = [...list];
    if (catalogSort === 'amount') {
      sorted.sort((a, b) => b.amountCents - a.amountCents);
    } else if (catalogSort === 'monthly') {
      sorted.sort((a, b) => getMonthlyEquivalentCents(b) - getMonthlyEquivalentCents(a));
    } else if (catalogSort === 'category') {
      sorted.sort((a, b) =>
        getCategoryMeta(a.category).label.localeCompare(
          getCategoryMeta(b.category).label,
          'pt-BR',
        ),
      );
    } else {
      sorted.sort((a, b) => {
        if (a.active !== b.active) return Number(b.active) - Number(a.active);
        return a.name.localeCompare(b.name, 'pt-BR');
      });
    }
    return sorted;
  }, [data.items, kindFilter, categoryFilter, catalogQuery, catalogSort, accountNameMap]);

  const selectedDayTotal = useMemo(() => {
    if (!selectedDate) return 0;
    return (occurrencesByDate.get(selectedDate) ?? []).reduce(
      (sum, o) => sum + (o.item.kind === 'income' ? 0 : o.amountCents),
      0,
    );
  }, [selectedDate, occurrencesByDate]);

  /* ── Handlers ── */

  const handleOpenAdd = (
    dateOverride?: string,
    preset?: FinanceServicePreset,
    defaultKind: FinanceKind = 'subscription',
  ) => {
    if (readOnly) return;
    const defaultDate =
      dateOverride ??
      selectedDate ??
      (isCurrentMonth ? todayIso : formatIsoDate(viewYear, viewMonth0, 1));
    setEditorDraft(createEmptyDraft(defaultDate, preset, data.currency, defaultKind));
  };

  const handleOpenEdit = (item: FinanceItem) => {
    if (readOnly) return;
    setEditorDraft(createDraftFromItem(item, data.currency));
  };

  const handleSaveDraft = (draft: EditorDraft) => {
    const amountCents = parseMoneyInputToCents(draft.amountText);
    const cleanedName = draft.name.trim();
    const cleanedIcon = draft.icon.trim() || undefined;
    const cleanedAccountId = draft.accountId.trim() || undefined;
    const cleanedPayment =
      (cleanedAccountId && accountNameMap.get(cleanedAccountId)) ||
      draft.paymentMethod.trim() ||
      undefined;
    const cleanedNotes = draft.notes.trim() || undefined;
    const installments =
      draft.kind === 'expense' && draft.isInstallment
        ? Math.max(2, Math.min(48, Math.trunc(draft.installments)))
        : undefined;

    commit((prev) => {
      if (draft.editingId) {
        return {
          ...prev,
          items: prev.items.map((it) =>
            it.id === draft.editingId
              ? {
                  ...it,
                  name: cleanedName,
                  amountCents,
                  kind: draft.kind,
                  cycle: installments ? 'monthly' : draft.cycle,
                  category: draft.category,
                  startDate: draft.startDate,
                  installments,
                  icon: cleanedIcon,
                  color: draft.color,
                  accountId: cleanedAccountId,
                  paymentMethod: cleanedPayment,
                  notes: cleanedNotes,
                  active: draft.active,
                  autoPay: draft.autoPay,
                }
              : it,
          ),
        };
      }

      const created: FinanceItem = {
        id: makeFinanceItemId(),
        name: cleanedName,
        amountCents,
        kind: draft.kind,
        cycle: installments ? 'monthly' : draft.cycle,
        category: draft.category,
        startDate: draft.startDate,
        ...(installments ? { installments } : {}),
        ...(cleanedIcon ? { icon: cleanedIcon } : {}),
        color: draft.color,
        ...(cleanedAccountId ? { accountId: cleanedAccountId } : {}),
        ...(cleanedPayment ? { paymentMethod: cleanedPayment } : {}),
        ...(cleanedNotes ? { notes: cleanedNotes } : {}),
        active: draft.active,
        autoPay: draft.autoPay,
        paidDates: [],
      };
      return { ...prev, items: [created, ...prev.items] };
    });

    onNotify?.(draft.editingId ? `Atualizado: ${cleanedName}` : `Adicionado: ${cleanedName}`);
    setEditorDraft(null);
  };

  const handleDeleteItem = (id: string) => {
    const target = data.items.find((i) => i.id === id);
    commit((prev) => ({
      ...prev,
      items: prev.items.filter((i) => i.id !== id),
    }));
    setEditorDraft(null);
    if (target) onNotify?.(`Removido: ${target.name}`);
  };

  const handleSaveAccount = (account: FinanceAccount) => {
    if (readOnly) return;
    const existed = (data.accounts ?? []).some((a) => a.id === account.id);
    commit((prev) => {
      const list = prev.accounts ?? [];
      const next = existed
        ? list.map((a) => (a.id === account.id ? account : a))
        : [...list, account];
      return { ...prev, accounts: next };
    });
    onNotify?.(existed ? `Conta atualizada: ${account.name}` : `Conta adicionada: ${account.name}`);
  };

  const handleDeleteAccount = (id: string) => {
    if (readOnly) return;
    const target = (data.accounts ?? []).find((a) => a.id === id);
    commit((prev) => ({
      ...prev,
      accounts: (prev.accounts ?? []).filter((a) => a.id !== id),
      items: prev.items.map((it) => (it.accountId === id ? { ...it, accountId: undefined } : it)),
    }));
    if (target) onNotify?.(`Conta removida: ${target.name}`);
  };

  const handleSaveGoal = (goal: FinanceGoal) => {
    if (readOnly) return;
    const existed = (data.goals ?? []).some((g) => g.id === goal.id);
    commit((prev) => {
      const list = prev.goals ?? [];
      const next = existed ? list.map((g) => (g.id === goal.id ? goal : g)) : [...list, goal];
      return { ...prev, goals: next };
    });
    onNotify?.(existed ? `Meta atualizada: ${goal.name}` : `Meta criada: ${goal.name}`);
  };

  const handleDeleteGoal = (id: string) => {
    if (readOnly) return;
    const target = (data.goals ?? []).find((g) => g.id === id);
    commit((prev) => ({
      ...prev,
      goals: (prev.goals ?? []).filter((g) => g.id !== id),
    }));
    if (target) onNotify?.(`Meta removida: ${target.name}`);
  };

  const handleContributeGoal = (goalId: string, deltaCents: number) => {
    if (readOnly) return;
    const target = (data.goals ?? []).find((g) => g.id === goalId);
    commit((prev) => contributeToGoal(prev, goalId, deltaCents));
    if (target) {
      const sign = deltaCents > 0 ? '+' : '';
      onNotify?.(`${target.name}: ${sign}${formatMoney(deltaCents, data.currency)}`);
    }
  };

  const handleSetCategoryBudget = (category: FinanceCategory, cents: number) => {
    if (readOnly) return;
    commit((prev) => setCategoryBudget(prev, category, cents));
    const catLabel = getCategoryMeta(category).label;
    onNotify?.(
      cents > 0
        ? `Teto de ${catLabel}: ${formatMoney(cents, data.currency)}`
        : `Teto de ${catLabel} removido`,
    );
  };

  const handleTogglePaid = (occ: FinanceOccurrence) => {
    if (readOnly) return;
    commit((prev) => toggleOccurrencePaid(prev, occ.item.id, occ.date, todayIso));
  };

  const handleToggleActive = (item: FinanceItem) => {
    if (readOnly) return;
    commit((prev) => toggleFinanceItemActive(prev, item.id));
    onNotify?.(item.active ? `Pausado: ${item.name}` : `Reativado: ${item.name}`);
  };

  const handleDuplicate = (item: FinanceItem) => {
    if (readOnly) return;
    commit((prev) => duplicateFinanceItem(prev, item.id));
    onNotify?.(`Duplicado: ${item.name}`);
  };

  const handleChangeCurrency = (currency: CurrencyCode) => {
    if (readOnly) return;
    commit((prev) => ({ ...prev, currency }));
  };

  const handleSaveBudget = (e: FormEvent) => {
    e.preventDefault();
    if (readOnly) return;
    const cents = parseMoneyInputToCents(budgetDraft);
    commit((prev) => ({
      ...prev,
      monthlyBudgetCents: cents > 0 ? cents : undefined,
    }));
    setPageMenuOpen(false);
    onNotify?.(
      cents > 0
        ? `Orçamento mensal definido: ${formatMoney(cents, data.currency)}`
        : 'Orçamento mensal removido',
    );
  };

  const handleExportCsv = () => {
    const csv = exportFinancesToCsv(data, viewYear, viewMonth0, todayIso);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const monthTag = `${viewYear}-${String(viewMonth0 + 1).padStart(2, '0')}`;
    const safeTitle = (note.title.trim() || 'gastos-assinaturas')
      .toLowerCase()
      .replace(/[^a-z0-9-_]+/gi, '-')
      .replace(/^-+|-+$/g, '');
    a.href = url;
    a.download = `${safeTitle || 'financas'}-${monthTag}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    setPageMenuOpen(false);
    onNotify?.('Planilha CSV exportada');
  };

  const handleDayClick = (cell: CalendarCell) => {
    if (!cell.inCurrentMonth) {
      jumpToMonth(cell.year, cell.monthIndex0);
      setSelectedDate(cell.iso);
      return;
    }
    setSelectedDate((prev) => (prev === cell.iso ? null : cell.iso));
  };

  const monthKey = `${viewYear}-${String(viewMonth0 + 1).padStart(2, '0')}`;
  const budgetStateClass =
    summary.budgetPercent !== null
      ? summary.budgetPercent > 100
        ? ' is-over'
        : summary.budgetPercent >= 85
          ? ' is-warn'
          : ''
      : '';
  const budgetDiffCents =
    summary.budgetCents > 0 ? summary.budgetCents - summary.totalCents : 0;

  const trendMaxCents = Math.max(
    100,
    summary.budgetCents,
    ...trend.map((pt) => Math.max(pt.totalCents, pt.incomeCents)),
  );
  const hasAnyIncome =
    summary.incomeTotalCents > 0 || trend.some((pt) => pt.incomeCents > 0);

  return (
    <div className="spec-page-scroll">
      <div className="spec-page-container spec-page-container--wide fin-page">
        {/* Optional switcher when user keeps multiple finance books (e.g. Pessoal / Empresa) */}
        {allFinanceNotes && allFinanceNotes.length > 1 && (
          <div className="fin-books-bar" role="tablist" aria-label="Cadernos financeiros">
            {allFinanceNotes.map((fn) => (
              <button
                key={fn.id}
                type="button"
                role="tab"
                aria-selected={fn.id === note.id}
                className={`fin-book-pill${fn.id === note.id ? ' is-active' : ''}`}
                onClick={() => onSelectNote(fn.id)}
              >
                {fn.title.trim() || 'Finanças'}
              </button>
            ))}
            {!readOnly && onCreateFinancePage && (
              <button
                type="button"
                className="fin-book-pill fin-book-pill--add"
                onClick={onCreateFinancePage}
                title="Criar novo caderno financeiro"
              >
                <PlusIcon size={12} />
                <span>Novo caderno</span>
              </button>
            )}
          </div>
        )}

        {/* Pore-native page header */}
        <header className="spec-page-header fin-header">
          <div className="spec-page-title-row">
            <input
              type="text"
              className="spec-title-input"
              value={note.title}
              readOnly={readOnly}
              placeholder="Finanças"
              aria-label="Título da página"
              onChange={(e) => onUpdateTitle(e.target.value)}
            />

            <div className="spec-header-actions">
              <SegmentedControl
                options={MAIN_VIEW_OPTIONS}
                value={mainView}
                onChange={setMainView}
                ariaLabel="Visualização de Finanças"
              />

              {!readOnly && (
                <>
                  <button
                    type="button"
                    className="spec-ghost-btn fin-income-quick-btn"
                    onClick={() => handleOpenAdd(undefined, undefined, 'income')}
                    title="Registrar salário, freelance ou outra entrada"
                  >
                    <PlusIcon size={14} />
                    <span>Receita</span>
                  </button>
                  <button
                    type="button"
                    className="spec-primary-btn"
                    onClick={() => handleOpenAdd()}
                    title="Adicionar assinatura ou gasto"
                  >
                    <PlusIcon size={14} />
                    <span>Novo</span>
                  </button>
                </>
              )}

              <div className="cascade-wrap" ref={pageMenuRef}>
                <button
                  type="button"
                  className={`icon-btn${pageMenuOpen ? ' icon-btn--active' : ''}`}
                  onClick={() => setPageMenuOpen((o) => !o)}
                  aria-label="Opções de Finanças"
                  aria-expanded={pageMenuOpen}
                  title="Moeda, orçamento e exportação"
                >
                  <MoreHorizontalIcon size={16} />
                </button>

                {pageMenuOpen && (
                  <div
                    className="cascade-menu cascade-menu--right"
                    role="menu"
                    aria-label="Opções da página"
                    style={{ width: 256 }}
                  >
                    {!readOnly && (
                      <>
                        <div className="fin-menu-section">
                          <span className="fin-menu-label">Moeda</span>
                          <div className="fin-currency-row">
                            {FINANCE_CURRENCIES.map((cur) => (
                              <button
                                key={cur.code}
                                type="button"
                                className={`fin-currency-opt${
                                  data.currency === cur.code ? ' is-selected' : ''
                                }`}
                                onClick={() => handleChangeCurrency(cur.code)}
                              >
                                {cur.symbol} {cur.code}
                              </button>
                            ))}
                          </div>
                        </div>

                        <form onSubmit={handleSaveBudget} className="fin-menu-section">
                          <label htmlFor="fin-budget-input" className="fin-menu-label">
                            Orçamento mensal
                          </label>
                          <div className="fin-budget-input-row">
                            <input
                              id="fin-budget-input"
                              type="text"
                              inputMode="decimal"
                              className="fin-input"
                              placeholder="Ex.: 2500,00"
                              value={budgetDraft}
                              onChange={(e) => setBudgetDraft(e.target.value)}
                            />
                            <button type="submit" className="spec-primary-btn">
                              OK
                            </button>
                          </div>
                        </form>

                        <div className="fin-menu-divider" />
                      </>
                    )}

                    <button
                      type="button"
                      role="menuitem"
                      className="cascade-item"
                      onClick={handleExportCsv}
                    >
                      <DownloadIcon size={14} />
                      <span>Exportar CSV ({getMonthNamePt(viewMonth0)})</span>
                    </button>

                    {!readOnly && onCreateFinancePage && (
                      <button
                        type="button"
                        role="menuitem"
                        className="cascade-item"
                        onClick={() => {
                          setPageMenuOpen(false);
                          onCreateFinancePage();
                        }}
                      >
                        <PlusIcon size={14} />
                        <span>Novo caderno financeiro</span>
                      </button>
                    )}

                    {!readOnly && (
                      <button
                        type="button"
                        role="menuitem"
                        className="cascade-item"
                        onClick={() => {
                          setPageMenuOpen(false);
                          onCreateSubpage();
                        }}
                      >
                        <FilePlusIcon size={14} />
                        <span>Criar subpágina</span>
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        </header>

        {/* ═══════════════════════ VIEW 1: CALENDÁRIO ═══════════════════════ */}
        {mainView === 'calendar' && (
          <div className="fin-cal-layout">
            {/* Left stage: Big Numbers hero + tactile spiral calendar */}
            <div className="fin-cal-stage">
              <section className="fin-hero" aria-label="Resumo do mês">
                <button
                  type="button"
                  className="fin-hero-amount"
                  onClick={() => isCurrentMonth && setHeroShowsTotal((v) => !v)}
                  title={
                    isCurrentMonth
                      ? 'Clique para alternar entre restante e total de gastos do mês'
                      : undefined
                  }
                >
                  <span className="fin-hero-symbol">
                    {heroParts.negative ? '-' : ''}
                    {heroParts.symbol}
                  </span>
                  <span className="fin-hero-whole">{heroParts.whole}</span>
                  <span className="fin-hero-decimal">{heroParts.decimal}</span>
                </button>

                <span className="fin-hero-caption">{heroCaption}</span>

                {summary.incomeTotalCents > 0 && (
                  <div className="fin-cashflow-strip" aria-label="Fluxo de caixa do mês">
                    <span className="fin-cashflow-pill fin-cashflow-pill--in">
                      Entradas +{formatMoney(summary.incomeTotalCents, data.currency)}
                    </span>
                    <span className="fin-cashflow-pill fin-cashflow-pill--out">
                      Saídas {formatMoney(summary.totalCents, data.currency)}
                    </span>
                    <span
                      className={`fin-cashflow-pill ${
                        summary.netBalanceCents >= 0
                          ? 'fin-cashflow-pill--net-pos'
                          : 'fin-cashflow-pill--net-neg'
                      }`}
                    >
                      Saldo {summary.netBalanceCents >= 0 ? '+' : ''}
                      {formatMoney(summary.netBalanceCents, data.currency)}
                      {summary.savingsRatePercent !== null
                        ? ` (${summary.savingsRatePercent}%)`
                        : ''}
                    </span>
                  </div>
                )}

                {summary.budgetCents > 0 && summary.budgetPercent !== null && (
                  <div className="fin-budget-bar-wrap">
                    <div className={`fin-budget-bar-head${budgetStateClass}`}>
                      <span>
                        Orçamento ({formatMoney(summary.budgetCents, data.currency)})
                      </span>
                      <strong>
                        {budgetDiffCents >= 0
                          ? `${summary.budgetPercent}% · sobram ${formatMoney(budgetDiffCents, data.currency)}`
                          : `${summary.budgetPercent}% · +${formatMoney(Math.abs(budgetDiffCents), data.currency)}`}
                      </strong>
                    </div>
                    <div className="fin-budget-track" aria-hidden="true">
                      <div
                        className={`fin-budget-fill${budgetStateClass}`}
                        style={{ width: `${Math.min(100, summary.budgetPercent)}%` }}
                      />
                    </div>
                  </div>
                )}
              </section>

              <section className="fin-cal-shell" aria-label="Calendário de cobranças">
                <div className="fin-cal-rings" aria-hidden="true">
                  {Array.from({ length: 12 }, (_, idx) => (
                    <span key={idx} className="fin-ring">
                      <span className="fin-ring-hole" />
                      <span className="fin-ring-wire" />
                    </span>
                  ))}
                </div>

                <div
                  key={monthKey}
                  className={`fin-cal-sheet${flipDir ? ` fin-cal-sheet--flip-${flipDir}` : ''}`}
                >
                  <div className="fin-cal-header">
                    <h2 className="fin-cal-month-title">
                      <span className="fin-cal-month-name">{getMonthNamePt(viewMonth0)}</span>
                      <span className="fin-cal-month-year">{viewYear}</span>
                    </h2>

                    <div className="fin-cal-nav">
                      {!isCurrentMonth && (
                        <button
                          type="button"
                          className="fin-cal-today-btn"
                          onClick={jumpToToday}
                        >
                          Hoje
                        </button>
                      )}
                      <button
                        type="button"
                        className="fin-cal-nav-btn"
                        onClick={() => shiftMonth(-1)}
                        aria-label="Mês anterior"
                      >
                        <ChevronLeftIcon size={16} />
                      </button>
                      <button
                        type="button"
                        className="fin-cal-nav-btn"
                        onClick={() => shiftMonth(1)}
                        aria-label="Próximo mês"
                      >
                        <ChevronRightIcon size={16} />
                      </button>
                    </div>
                  </div>

                  <div className="fin-cal-weekdays" aria-hidden="true">
                    {WEEKDAYS_SHORT.map((wd) => (
                      <span key={wd} className="fin-cal-weekday">
                        {wd}
                      </span>
                    ))}
                  </div>

                  <div className="fin-cal-grid" role="grid">
                    {calendarCells.map((cell) => {
                      const occs = cell.inCurrentMonth
                        ? occurrencesByDate.get(cell.iso) ?? []
                        : [];
                      const isToday = cell.iso === todayIso;
                      const isSelected = selectedDate === cell.iso;
                      const primary = occs[0];
                      const allPaid = occs.length > 0 && occs.every((o) => o.paid);
                      const allIncome = occs.length > 0 && occs.every((o) => o.item.kind === 'income');
                      const hasOverdue = occs.some(
                        (o) => o.item.kind !== 'income' && o.status === 'overdue',
                      );

                      let pillVariant: 'paid' | 'overdue' | 'income' | 'active' | 'future' = 'active';
                      if (allPaid) pillVariant = 'paid';
                      else if (allIncome) pillVariant = 'income';
                      else if (hasOverdue) pillVariant = 'overdue';
                      else if (isFutureMonth) pillVariant = 'future';

                      const dayLabel =
                        occs.length > 0
                          ? `${cell.day} de ${getMonthNamePt(cell.monthIndex0)}: ${occs
                              .map(
                                (o) =>
                                  `${o.item.name} ${o.item.kind === 'income' ? '+' : ''}${formatMoney(o.amountCents, data.currency)}`,
                              )
                              .join(', ')}`
                          : `${cell.day} de ${getMonthNamePt(cell.monthIndex0)}`;

                      return (
                        <button
                          key={cell.iso}
                          type="button"
                          className={`fin-day${!cell.inCurrentMonth ? ' fin-day--outside' : ''}${
                            isToday && occs.length === 0 ? ' fin-day--today' : ''
                          }${isSelected ? ' fin-day--selected' : ''}`}
                          aria-label={dayLabel}
                          aria-pressed={isSelected}
                          onClick={() => handleDayClick(cell)}
                          onDoubleClick={() => {
                            if (cell.inCurrentMonth && !readOnly) {
                              handleOpenAdd(cell.iso);
                            }
                          }}
                        >
                          {primary ? (
                            <span
                              className="fin-day-tile-wrap"
                              style={{ animationDelay: `${Math.min(cell.day * 6, 150)}ms` }}
                            >
                              {occs.length > 1 && (
                                <span className="fin-day-stack-ghost" aria-hidden="true" />
                              )}
                              <FinanceBadge
                                item={primary.item}
                                size="cal"
                                tiltDeg={tileTiltForId(primary.item.id)}
                              />
                              {occs.length > 1 && (
                                <span className="fin-day-extra-count">+{occs.length - 1}</span>
                              )}
                              <span className={`fin-day-pill fin-day-pill--${pillVariant}`}>
                                {pillVariant === 'paid' && (
                                  <span className="fin-day-pill-check" aria-hidden="true">
                                    <CheckIcon size={12} style={{ width: 9, height: 9 }} />
                                  </span>
                                )}
                                {pillVariant === 'income' && (
                                  <span aria-hidden="true">+</span>
                                )}
                                <span>{cell.day}</span>
                              </span>
                            </span>
                          ) : (
                            <span className="fin-day-num">{cell.day}</span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </section>
            </div>

            {/* Right editorial panel: compact KPIs + upcoming/month charges */}
            <div className="fin-side-panel">
              {data.items.length > 0 && (
                <div className="fin-kpi-strip" aria-label="Indicadores do mês">
                  {summary.incomeTotalCents > 0 ? (
                    <>
                      <div className="fin-kpi-card">
                        <span className="fin-kpi-label">Receitas</span>
                        <span className="fin-kpi-value fin-pos-text">
                          +{formatMoney(summary.incomeTotalCents, data.currency)}
                        </span>
                        <span className="fin-kpi-sub">
                          {formatMoney(summary.incomeReceivedCents, data.currency)} recebido
                        </span>
                      </div>

                      <div className="fin-kpi-card">
                        <span className="fin-kpi-label">Gastos no mês</span>
                        <span className="fin-kpi-value">
                          {formatMoney(summary.totalCents, data.currency)}
                        </span>
                        <span className={`fin-kpi-sub${summary.overdueCount > 0 ? ' is-danger' : ''}`}>
                          {summary.overdueCount > 0
                            ? `${summary.overdueCount} ${summary.overdueCount === 1 ? 'vencida' : 'vencidas'}`
                            : `${summary.paidCount}/${outflowOccurrencesCount} pagos`}
                        </span>
                      </div>

                      <div className="fin-kpi-card">
                        <span className="fin-kpi-label">Saldo previsto</span>
                        <span
                          className={`fin-kpi-value ${
                            summary.netBalanceCents >= 0 ? 'fin-pos-text' : 'is-neg'
                          }`}
                        >
                          {summary.netBalanceCents >= 0 ? '+' : ''}
                          {formatMoney(summary.netBalanceCents, data.currency)}
                        </span>
                        <span className="fin-kpi-sub">
                          {summary.savingsRatePercent !== null
                            ? `${summary.savingsRatePercent}% de economia`
                            : 'Entradas − saídas'}
                        </span>
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="fin-kpi-card">
                        <span className="fin-kpi-label">Pago no mês</span>
                        <span className="fin-kpi-value">
                          {formatMoney(summary.paidCents, data.currency)}
                        </span>
                        <span className="fin-kpi-sub">
                          {summary.paidCount} de {outflowOccurrencesCount}{' '}
                          {outflowOccurrencesCount === 1 ? 'pago' : 'pagos'}
                        </span>
                      </div>

                      <div className="fin-kpi-card">
                        <span className="fin-kpi-label">Total no mês</span>
                        <span className="fin-kpi-value">
                          {formatMoney(summary.totalCents, data.currency)}
                        </span>
                        <span className={`fin-kpi-sub${summary.overdueCount > 0 ? ' is-danger' : ''}`}>
                          {summary.overdueCount > 0
                            ? `${summary.overdueCount} ${summary.overdueCount === 1 ? 'vencida' : 'vencidas'}`
                            : `${upcomingCount} ${upcomingCount === 1 ? 'pendente' : 'pendentes'}`}
                        </span>
                      </div>

                      <div className="fin-kpi-card">
                        <span className="fin-kpi-label">Projeção anual</span>
                        <span className="fin-kpi-value">
                          {formatMoney(summary.annualizedRecurringCents, data.currency)}
                        </span>
                        <span className="fin-kpi-sub">
                          {formatMoney(summary.recurringMonthlyEstimateCents, data.currency)}/mês
                        </span>
                      </div>
                    </>
                  )}
                </div>
              )}

              {selectedDate && (
                <div className="fin-day-focus">
                  <div className="fin-day-focus-title">
                    <span>{formatShortDateLabelPt(selectedDate, todayIso)}</span>
                    {selectedDayTotal > 0 && (
                      <span className="fin-day-focus-sub">
                        · {formatMoney(selectedDayTotal, data.currency)}
                      </span>
                    )}
                  </div>
                  <div className="fin-day-focus-actions">
                    {!readOnly && (
                      <button
                        type="button"
                        className="spec-ghost-btn"
                        onClick={() => handleOpenAdd(selectedDate)}
                      >
                        <PlusIcon size={12} />
                        <span>Lançar neste dia</span>
                      </button>
                    )}
                    <button
                      type="button"
                      className="icon-btn"
                      onClick={() => setSelectedDate(null)}
                      aria-label="Limpar filtro do dia"
                    >
                      <CloseIcon size={14} />
                    </button>
                  </div>
                </div>
              )}

              {data.items.length === 0 ? (
                <section className="fin-empty-box">
                  <p className="fin-empty-title">Comece montando seu controle financeiro</p>
                  <p className="fin-empty-desc">
                    Registre receitas, assinaturas e contas fixas — tudo aparece no calendário em espiral, com saldo mensal, contas/cartões e metas.
                  </p>
                  {!readOnly && (
                    <div className="fin-quick-presets">
                      {QUICK_START_IDS.map((pid) => {
                        const preset = FINANCE_SERVICE_PRESETS.find((p) => p.id === pid);
                        if (!preset) return null;
                        return (
                          <button
                            key={preset.id}
                            type="button"
                            className="fin-quick-preset-btn"
                            onClick={() => handleOpenAdd(undefined, preset)}
                          >
                            <FinanceBadge
                              item={{
                                name: preset.name,
                                icon: preset.id,
                                color: preset.color,
                                category: preset.category,
                              }}
                              size="xs"
                            />
                            <span>+ {preset.name}</span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </section>
              ) : (
                <section className="fin-panel-card" aria-label="Lançamentos do mês">
                  <div className="fin-list-bar">
                    <SegmentedControl
                      options={monthListOptions}
                      value={monthTab}
                      onChange={(next) => {
                        setSelectedDate(null);
                        setMonthTab(next);
                      }}
                      ariaLabel="Filtrar lançamentos do mês"
                    />

                    <div className="fin-sort-controls">
                      <select
                        className="fin-select"
                        aria-label="Filtrar por tipo"
                        value={kindFilter}
                        onChange={(e) => setKindFilter(e.target.value as KindFilter)}
                      >
                        <option value="all">Tudo</option>
                        <option value="subscription">Assinaturas</option>
                        <option value="expense">Gastos</option>
                        <option value="income">Receitas</option>
                      </select>

                      <select
                        className="fin-select"
                        aria-label="Ordenar lançamentos"
                        value={sortMode}
                        onChange={(e) => setSortMode(e.target.value as SortMode)}
                      >
                        <option value="date">Por data</option>
                        <option value="amount">Maior valor</option>
                        <option value="category">Categoria</option>
                      </select>
                    </div>
                  </div>

                  {usedCategories.length > 1 && (
                    <div className="fin-cat-strip" role="group" aria-label="Filtrar por categoria">
                      <button
                        type="button"
                        className={`fin-cat-chip${categoryFilter === 'all' ? ' is-active' : ''}`}
                        onClick={() => setCategoryFilter('all')}
                      >
                        Todas
                      </button>
                      {usedCategories.map((cat) => (
                        <button
                          key={cat.id}
                          type="button"
                          className={`fin-cat-chip${categoryFilter === cat.id ? ' is-active' : ''}`}
                          onClick={() =>
                            setCategoryFilter((prev) => (prev === cat.id ? 'all' : cat.id))
                          }
                        >
                          <span
                            className="fin-cat-dot"
                            style={{ background: cat.color }}
                            aria-hidden="true"
                          />
                          <span>{cat.label}</span>
                        </button>
                      ))}
                    </div>
                  )}

                  {visibleOccurrences.length === 0 ? (
                    <div className="fin-empty-box">
                      <p className="fin-empty-title">
                        {selectedDate
                          ? 'Nenhum lançamento neste dia'
                          : monthTab === 'upcoming'
                            ? 'Nenhum lançamento pendente neste mês'
                            : 'Nenhum lançamento corresponde aos filtros'}
                      </p>
                      {!readOnly && selectedDate && (
                        <button
                          type="button"
                          className="spec-primary-btn"
                          onClick={() => handleOpenAdd(selectedDate)}
                        >
                          <PlusIcon size={14} />
                          <span>Adicionar neste dia</span>
                        </button>
                      )}
                    </div>
                  ) : (
                    <ul className="fin-list">
                      {visibleOccurrences.map((occ) => {
                        const parts = formatMoneyParts(occ.amountCents, data.currency);
                        const dateLabel = formatShortDateLabelPt(occ.date, todayIso);
                        const isInc = occ.item.kind === 'income';
                        const cycleLabel = occ.installmentTotal
                          ? `Parcela ${occ.installmentIndex}/${occ.installmentTotal}`
                          : getCycleLabel(occ.item.cycle);
                        const accLabel =
                          (occ.item.accountId && accountNameMap.get(occ.item.accountId)) ||
                          occ.item.paymentMethod;

                        return (
                          <li
                            key={occ.key}
                            className={`fin-row${occ.paid ? ' is-paid' : ''}${isInc ? ' is-income' : ''}`}
                          >
                            <FinanceBadge item={occ.item} size="md" />
                            <button
                              type="button"
                              className="fin-row-body"
                              onClick={() => handleOpenEdit(occ.item)}
                            >
                              <span className="fin-row-title-line">
                                <span className="fin-row-title">{occ.item.name}</span>
                                {isInc && (
                                  <span className="fin-row-tag fin-row-tag--income">Receita</span>
                                )}
                                {occ.installmentTotal && (
                                  <span className="fin-row-tag">
                                    {occ.installmentIndex}/{occ.installmentTotal}
                                  </span>
                                )}
                                {!isInc && occ.status === 'overdue' && (
                                  <span className="fin-row-tag fin-row-tag--overdue">Vencida</span>
                                )}
                                {occ.status === 'today' && (
                                  <span className="fin-row-tag fin-row-tag--today">Hoje</span>
                                )}
                              </span>
                              <span className="fin-row-sub">
                                {dateLabel} · {cycleLabel}
                                {accLabel ? ` · ${accLabel}` : ''}
                              </span>
                            </button>

                            <div className="fin-row-right">
                              <span className={`fin-row-amount${isInc ? ' fin-pos-text' : ''}`}>
                                {isInc ? '+' : ''}
                                {parts.symbol}
                                {data.currency === 'USD' ? '' : ' '}
                                {parts.whole}
                                <span className="fin-row-amount-dec">{parts.decimal}</span>
                              </span>

                              {!readOnly && (
                                <button
                                  type="button"
                                  className={`fin-pay-toggle${occ.paid ? ' is-paid' : ''}`}
                                  onClick={() => handleTogglePaid(occ)}
                                  aria-pressed={occ.paid}
                                  aria-label={
                                    isInc
                                      ? occ.paid
                                        ? `Desmarcar ${occ.item.name} como recebida`
                                        : `Marcar ${occ.item.name} como recebida`
                                      : occ.paid
                                        ? `Desmarcar ${occ.item.name} como paga`
                                        : `Marcar ${occ.item.name} como paga`
                                  }
                                  title={
                                    isInc
                                      ? occ.paid
                                        ? 'Recebido (clique para desmarcar)'
                                        : 'Marcar como recebido'
                                      : occ.paid
                                        ? 'Pago (clique para desmarcar)'
                                        : 'Marcar como pago'
                                  }
                                >
                                  <CheckIcon size={14} />
                                </button>
                              )}
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </section>
              )}
            </div>
          </div>
        )}

        {/* ═══════════════════════ VIEW 2: RESUMO (ANALYTICS) ═══════════════════════ */}
        {mainView === 'summary' && (
          <>
            <div className="fin-summary-kpis">
              {hasAnyIncome ? (
                <>
                  <div className="fin-kpi-card">
                    <span className="fin-kpi-label">Receitas em {monthNameLower}</span>
                    <span className="fin-kpi-value fin-pos-text">
                      +{formatMoney(summary.incomeTotalCents, data.currency)}
                    </span>
                    <span className="fin-kpi-sub">
                      {summary.incomeCount}{' '}
                      {summary.incomeCount === 1 ? 'entrada' : 'entradas'}
                      {summary.incomePendingCents > 0
                        ? ` · ${formatMoney(summary.incomePendingCents, data.currency)} a receber`
                        : summary.incomeCount > 0
                          ? ' · tudo recebido'
                          : ''}
                    </span>
                  </div>
                  <div className="fin-kpi-card">
                    <span className="fin-kpi-label">Gastos em {monthNameLower}</span>
                    <span className="fin-kpi-value">
                      {formatMoney(summary.totalCents, data.currency)}
                    </span>
                    <span className={`fin-kpi-sub${summary.overdueCount > 0 ? ' is-danger' : ''}`}>
                      {summary.overdueCount > 0
                        ? `${summary.overdueCount} vencida(s) · faltam ${formatMoney(summary.remainingCents, data.currency)}`
                        : `${summary.paidCount}/${outflowOccurrencesCount} pagos · faltam ${formatMoney(summary.remainingCents, data.currency)}`}
                    </span>
                  </div>
                  <div className="fin-kpi-card">
                    <span className="fin-kpi-label">Saldo previsto</span>
                    <span
                      className={`fin-kpi-value${
                        summary.netBalanceCents > 0
                          ? ' fin-pos-text'
                          : summary.netBalanceCents < 0
                            ? ' is-neg'
                            : ''
                      }`}
                    >
                      {summary.netBalanceCents > 0 ? '+' : ''}
                      {formatMoney(summary.netBalanceCents, data.currency)}
                    </span>
                    <span className="fin-kpi-sub">
                      {summary.savingsRatePercent !== null
                        ? `Taxa de economia: ${summary.savingsRatePercent}%`
                        : 'Entradas − saídas do mês'}
                    </span>
                  </div>
                  <div className="fin-kpi-card">
                    <span className="fin-kpi-label">Projeção anual (gastos)</span>
                    <span className="fin-kpi-value">
                      {formatMoney(summary.annualizedRecurringCents, data.currency)}
                    </span>
                    <span className="fin-kpi-sub">
                      Base fixa: {formatMoney(summary.recurringMonthlyEstimateCents, data.currency)}/mês
                    </span>
                  </div>
                </>
              ) : (
                <>
                  <div className="fin-kpi-card">
                    <span className="fin-kpi-label">Total em {monthNameLower}</span>
                    <span className="fin-kpi-value">
                      {formatMoney(summary.totalCents, data.currency)}
                    </span>
                    <span className="fin-kpi-sub">
                      {outflowOccurrencesCount}{' '}
                      {outflowOccurrencesCount === 1 ? 'lançamento' : 'lançamentos'}
                    </span>
                  </div>
                  <div className="fin-kpi-card">
                    <span className="fin-kpi-label">Restante a pagar</span>
                    <span className="fin-kpi-value">
                      {formatMoney(summary.remainingCents, data.currency)}
                    </span>
                    <span className={`fin-kpi-sub${summary.overdueCount > 0 ? ' is-danger' : ''}`}>
                      {summary.overdueCount > 0
                        ? `${summary.overdueCount} vencida(s)`
                        : `${summary.paidCount}/${outflowOccurrencesCount} pagos`}
                    </span>
                  </div>
                  <div className="fin-kpi-card">
                    <span className="fin-kpi-label">Base recorrente / mês</span>
                    <span className="fin-kpi-value">
                      {formatMoney(summary.recurringMonthlyEstimateCents, data.currency)}
                    </span>
                    <span className="fin-kpi-sub">
                      {data.items.filter((i) => i.active && i.kind !== 'income').length} ativos
                    </span>
                  </div>
                  <div className="fin-kpi-card">
                    <span className="fin-kpi-label">Projeção anual</span>
                    <span className="fin-kpi-value">
                      {formatMoney(summary.annualizedRecurringCents, data.currency)}
                    </span>
                    <span className="fin-kpi-sub">Recorrentes + parcelas</span>
                  </div>
                </>
              )}
            </div>

            <div className="fin-analytics-grid">
              {/* 6-month evolution chart */}
              <section className="fin-panel-card" aria-label="Evolução mensal">
                <div className="fin-card-head">
                  <div>
                    <h3 className="fin-card-title">
                      {hasAnyIncome ? 'Entradas vs. Saídas (6 meses)' : 'Evolução de 6 meses'}
                    </h3>
                    <span className="fin-card-subtitle">Clique em um mês para abrir no calendário</span>
                  </div>
                  {hasAnyIncome && (
                    <div className="fin-trend-legend" aria-hidden="true">
                      <span className="fin-trend-legend-item">
                        <span className="fin-cat-dot fin-trend-dot--income" />
                        <span>Entradas</span>
                      </span>
                      <span className="fin-trend-legend-item">
                        <span className="fin-cat-dot fin-trend-dot--expense" />
                        <span>Saídas</span>
                      </span>
                    </div>
                  )}
                </div>

                <div className="fin-trend-chart">
                  {summary.budgetCents > 0 && (
                    <div
                      className="fin-trend-budget-line"
                      style={{
                        bottom: `${Math.min(
                          92,
                          Math.max(12, Math.round((summary.budgetCents / trendMaxCents) * 100) * 0.72 + 18),
                        )}%`,
                      }}
                    >
                      <span className="fin-trend-budget-tag">
                        Meta {formatCompactMoney(summary.budgetCents, data.currency)}
                      </span>
                    </div>
                  )}

                  {trend.map((pt) => {
                    const heightPct =
                      pt.totalCents > 0
                        ? Math.max(8, Math.round((pt.totalCents / trendMaxCents) * 100))
                        : 0;
                    const incomeHeightPct =
                      pt.incomeCents > 0
                        ? Math.max(8, Math.round((pt.incomeCents / trendMaxCents) * 100))
                        : 0;
                    const paidRatio = pt.totalCents > 0 ? (pt.paidCents / pt.totalCents) * 100 : 0;
                    const colTooltip = hasAnyIncome
                      ? `${pt.fullLabel}: Entradas +${formatMoney(pt.incomeCents, data.currency)} · Saídas ${formatMoney(pt.totalCents, data.currency)} · Saldo ${pt.netCents >= 0 ? '+' : ''}${formatMoney(pt.netCents, data.currency)}`
                      : `${pt.fullLabel}: ${formatMoney(pt.totalCents, data.currency)} (${pt.count} itens)`;
                    const topLabel = hasAnyIncome
                      ? pt.incomeCents > 0 || pt.totalCents > 0
                        ? `${pt.netCents >= 0 ? '+' : '-'}${formatCompactMoney(Math.abs(pt.netCents), data.currency)}`
                        : '—'
                      : pt.totalCents > 0
                        ? formatCompactMoney(pt.totalCents, data.currency)
                        : '—';

                    return (
                      <button
                        key={pt.key}
                        type="button"
                        className={`fin-trend-col${pt.isSelected ? ' is-selected' : ''}`}
                        title={colTooltip}
                        onClick={() => jumpToMonth(pt.year, pt.monthIndex0, true)}
                      >
                        <span
                          className={`fin-trend-val${
                            hasAnyIncome && (pt.incomeCents > 0 || pt.totalCents > 0)
                              ? pt.netCents >= 0
                                ? ' fin-pos-text'
                                : ' is-neg'
                              : ''
                          }`}
                        >
                          {topLabel}
                        </span>
                        {hasAnyIncome ? (
                          <span className="fin-trend-pair">
                            <span className="fin-trend-bar-track fin-trend-bar-track--slim">
                              {incomeHeightPct > 0 && (
                                <span
                                  className="fin-trend-bar-income"
                                  style={{ height: `${incomeHeightPct}%` }}
                                />
                              )}
                            </span>
                            <span className="fin-trend-bar-track fin-trend-bar-track--slim">
                              {heightPct > 0 && (
                                <span
                                  className="fin-trend-bar-stack"
                                  style={{ height: `${heightPct}%` }}
                                >
                                  {paidRatio < 100 && (
                                    <span
                                      className="fin-trend-bar-rem"
                                      style={{ height: `${100 - paidRatio}%` }}
                                    />
                                  )}
                                  {paidRatio > 0 && (
                                    <span
                                      className="fin-trend-bar-paid"
                                      style={{ height: `${paidRatio}%` }}
                                    />
                                  )}
                                </span>
                              )}
                            </span>
                          </span>
                        ) : (
                          <span className="fin-trend-bar-track">
                            {heightPct > 0 && (
                              <span
                                className="fin-trend-bar-stack"
                                style={{ height: `${heightPct}%` }}
                              >
                                {paidRatio < 100 && (
                                  <span
                                    className="fin-trend-bar-rem"
                                    style={{ height: `${100 - paidRatio}%` }}
                                  />
                                )}
                                {paidRatio > 0 && (
                                  <span
                                    className="fin-trend-bar-paid"
                                    style={{ height: `${paidRatio}%` }}
                                  />
                                )}
                              </span>
                            )}
                          </span>
                        )}
                        <span className="fin-trend-month">{pt.shortLabel}</span>
                      </button>
                    );
                  })}
                </div>
              </section>

              {/* Category breakdown */}
              <section className="fin-panel-card" aria-label="Gastos por categoria">
                <div className="fin-card-head">
                  <h3 className="fin-card-title">Por categoria ({getMonthNamePt(viewMonth0)})</h3>
                  <span className="fin-card-subtitle">Clique para filtrar</span>
                </div>

                {summary.byCategory.length === 0 ? (
                  <p className="fin-empty-desc">Nenhum gasto registrado neste mês.</p>
                ) : (
                  <div className="fin-cat-bars">
                    {summary.byCategory.map((entry) => {
                      const cat = getCategoryMeta(entry.category);
                      const pct = Math.round(entry.share * 100);
                      const capState =
                        entry.budgetPercent !== null && entry.budgetPercent !== undefined
                          ? entry.budgetPercent > 100
                            ? ' is-over'
                            : entry.budgetPercent >= 85
                              ? ' is-warn'
                              : ''
                          : '';
                      return (
                        <button
                          key={entry.category}
                          type="button"
                          className="fin-cat-bar-row"
                          onClick={() => {
                            setCategoryFilter(entry.category);
                            setMonthTab('month');
                            setMainView('calendar');
                          }}
                        >
                          <div className="fin-cat-bar-head">
                            <span className="fin-cat-bar-name">
                              <span
                                className="fin-cat-dot"
                                style={{ background: cat.color }}
                                aria-hidden="true"
                              />
                              <span>{cat.label}</span>
                              <span className="fin-cat-bar-count">({entry.count})</span>
                              {entry.budgetPercent !== null && entry.budgetPercent !== undefined && (
                                <span className={`fin-row-tag fin-cat-cap-tag${capState}`}>
                                  {entry.budgetPercent}% do teto
                                </span>
                              )}
                            </span>
                            <span className="fin-cat-bar-val">
                              {formatMoney(entry.amountCents, data.currency)}
                              <span className="fin-cat-bar-pct">{pct}%</span>
                            </span>
                          </div>
                          <div className="fin-cat-bar-track" aria-hidden="true">
                            <div
                              className="fin-cat-bar-fill"
                              style={{ width: `${Math.max(3, pct)}%`, background: cat.color }}
                            />
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </section>

              {/* Category monthly ceilings / budgets */}
              <CategoryBudgetsCard
                data={data}
                byCategory={summary.byCategory}
                readOnly={readOnly}
                onSetCategoryBudget={handleSetCategoryBudget}
              />

              {/* Kind distribution */}
              <section className="fin-panel-card" aria-label="Distribuição por tipo">
                <div className="fin-card-head">
                  <h3 className="fin-card-title">Composição do mês</h3>
                  <span className="fin-card-subtitle">Fixo, parcelado e avulso</span>
                </div>

                {summary.totalCents === 0 ? (
                  <p className="fin-empty-desc">Adicione assinaturas ou contas para visualizar a composição.</p>
                ) : (
                  <>
                    <div className="fin-split-track" aria-hidden="true">
                      {[
                        { val: kindBreakdown.subscriptionsCents, color: '#2563EB' },
                        { val: kindBreakdown.installmentsCents, color: '#9333EA' },
                        { val: kindBreakdown.recurringExpensesCents, color: '#16A34A' },
                        { val: kindBreakdown.oneOffCents, color: '#EA580C' },
                      ]
                        .filter((s) => s.val > 0)
                        .map((seg, i) => (
                          <span
                            key={i}
                            className="fin-split-seg"
                            style={{
                              width: `${(seg.val / summary.totalCents) * 100}%`,
                              background: seg.color,
                            }}
                          />
                        ))}
                    </div>

                    <div className="fin-split-legend">
                      <div className="fin-split-item">
                        <span className="fin-split-dot" style={{ background: '#2563EB' }} />
                        <div className="fin-split-text">
                          <span className="fin-split-label">
                            Assinaturas ({kindBreakdown.subscriptionsCount})
                          </span>
                          <span className="fin-split-val">
                            {formatMoney(kindBreakdown.subscriptionsCents, data.currency)}
                          </span>
                        </div>
                      </div>
                      <div className="fin-split-item">
                        <span className="fin-split-dot" style={{ background: '#9333EA' }} />
                        <div className="fin-split-text">
                          <span className="fin-split-label">
                            Parcelamentos ({kindBreakdown.installmentsCount})
                          </span>
                          <span className="fin-split-val">
                            {formatMoney(kindBreakdown.installmentsCents, data.currency)}
                          </span>
                        </div>
                      </div>
                      <div className="fin-split-item">
                        <span className="fin-split-dot" style={{ background: '#16A34A' }} />
                        <div className="fin-split-text">
                          <span className="fin-split-label">
                            Contas fixas ({kindBreakdown.recurringExpensesCount})
                          </span>
                          <span className="fin-split-val">
                            {formatMoney(kindBreakdown.recurringExpensesCents, data.currency)}
                          </span>
                        </div>
                      </div>
                      <div className="fin-split-item">
                        <span className="fin-split-dot" style={{ background: '#EA580C' }} />
                        <div className="fin-split-text">
                          <span className="fin-split-label">
                            Gastos avulsos ({kindBreakdown.oneOffCount})
                          </span>
                          <span className="fin-split-val">
                            {formatMoney(kindBreakdown.oneOffCents, data.currency)}
                          </span>
                        </div>
                      </div>
                    </div>
                  </>
                )}
              </section>

              {/* Active installments tracker */}
              <section className="fin-panel-card" aria-label="Parcelamentos em andamento">
                <div className="fin-card-head">
                  <h3 className="fin-card-title">Parcelamentos em andamento</h3>
                  <span className="fin-card-subtitle">
                    {activeInstallments.length > 0
                      ? `Restante: ${formatMoney(
                          activeInstallments.reduce((s, p) => s + p.remainingCents, 0),
                          data.currency,
                        )}`
                      : 'Nenhum parcelamento ativo'}
                  </span>
                </div>

                {activeInstallments.length === 0 ? (
                  <p className="fin-empty-desc">
                    Compras marcadas como parceladas aparecem aqui com saldo restante e previsão de quitação.
                  </p>
                ) : (
                  <div className="fin-inst-list">
                    {activeInstallments.map((prog) => (
                      <div key={prog.item.id} className="fin-inst-card">
                        <div className="fin-inst-head">
                          <div className="fin-inst-left">
                            <FinanceBadge item={prog.item} size="sm" />
                            <div>
                              <div className="fin-inst-name">{prog.item.name}</div>
                              <div className="fin-inst-meta">
                                {prog.paidCount}/{prog.totalInstallments} pagas · quita em{' '}
                                {prog.payoffLabel}
                              </div>
                            </div>
                          </div>
                          <span className="fin-inst-remaining">
                            Faltam {formatMoney(prog.remainingCents, data.currency)}
                          </span>
                        </div>
                        <PoreMeter
                          done={prog.paidCount}
                          total={prog.totalInstallments}
                          label={`${prog.paidCount} de ${prog.totalInstallments} parcelas pagas`}
                        />
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>
          </>
        )}

        {/* ═══════════════════════ VIEW 3: CONTAS & METAS ═══════════════════════ */}
        {mainView === 'accounts' && (
          <AccountsAndGoalsView
            data={data}
            portfolio={portfolio}
            todayIso={todayIso}
            monthName={monthNameLower}
            readOnly={readOnly}
            onSaveAccount={handleSaveAccount}
            onDeleteAccount={handleDeleteAccount}
            onSaveGoal={handleSaveGoal}
            onDeleteGoal={handleDeleteGoal}
            onContributeGoal={handleContributeGoal}
          />
        )}

        {/* ═══════════════════════ VIEW 4: LANÇAMENTOS (CATÁLOGO) ═══════════════════════ */}
        {mainView === 'catalog' && (
          <section className="fin-panel-card" aria-label="Catálogo completo">
            <div className="fin-catalog-bar">
              <div className="kanban-search-box fin-catalog-search">
                <SearchIcon size={14} />
                <input
                  type="text"
                  placeholder="Buscar assinatura, receita, categoria ou conta…"
                  value={catalogQuery}
                  onChange={(e) => setCatalogQuery(e.target.value)}
                  aria-label="Buscar nos lançamentos financeiros"
                />
              </div>

              <div className="fin-sort-controls">
                <select
                  className="fin-select"
                  aria-label="Filtrar por tipo"
                  value={kindFilter}
                  onChange={(e) => setKindFilter(e.target.value as KindFilter)}
                >
                  <option value="all">Tudo ({data.items.length})</option>
                  <option value="subscription">Assinaturas</option>
                  <option value="expense">Gastos</option>
                  <option value="income">Receitas</option>
                </select>

                <select
                  className="fin-select"
                  aria-label="Ordenar catálogo"
                  value={catalogSort}
                  onChange={(e) => setCatalogSort(e.target.value as CatalogSortMode)}
                >
                  <option value="name">Por nome</option>
                  <option value="amount">Maior valor</option>
                  <option value="monthly">Impacto mensal</option>
                  <option value="category">Categoria</option>
                </select>

                <button
                  type="button"
                  className="spec-ghost-btn"
                  onClick={handleExportCsv}
                  title="Exportar lançamentos em CSV"
                >
                  <DownloadIcon size={14} />
                  <span>CSV</span>
                </button>
              </div>
            </div>

            {usedCategories.length > 1 && (
              <div className="fin-cat-strip" role="group" aria-label="Filtrar por categoria">
                <button
                  type="button"
                  className={`fin-cat-chip${categoryFilter === 'all' ? ' is-active' : ''}`}
                  onClick={() => setCategoryFilter('all')}
                >
                  Todas
                </button>
                {usedCategories.map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    className={`fin-cat-chip${categoryFilter === cat.id ? ' is-active' : ''}`}
                    onClick={() =>
                      setCategoryFilter((prev) => (prev === cat.id ? 'all' : cat.id))
                    }
                  >
                    <span
                      className="fin-cat-dot"
                      style={{ background: cat.color }}
                      aria-hidden="true"
                    />
                    <span>{cat.label}</span>
                  </button>
                ))}
              </div>
            )}

            {catalogItems.length === 0 ? (
              <div className="fin-empty-box">
                <p className="fin-empty-title">
                  {data.items.length === 0
                    ? 'Nenhum item cadastrado ainda'
                    : 'Nenhum item encontrado para essa busca'}
                </p>
                {!readOnly && data.items.length === 0 && (
                  <button
                    type="button"
                    className="spec-primary-btn"
                    onClick={() => handleOpenAdd()}
                  >
                    <PlusIcon size={14} />
                    <span>Adicionar primeiro item</span>
                  </button>
                )}
              </div>
            ) : (
              <ul className="fin-list">
                {catalogItems.map((item) => {
                  const parts = formatMoneyParts(item.amountCents, data.currency);
                  const nextDate = getNextOccurrenceDate(item, todayIso);
                  const catLabel = getCategoryMeta(item.category).label;
                  const isInc = item.kind === 'income';
                  const accLabel =
                    (item.accountId && accountNameMap.get(item.accountId)) || item.paymentMethod;
                  const cycleText = item.installments
                    ? `${item.installments}x parcelado`
                    : getCycleLabel(item.cycle);
                  const monthlyEq = getMonthlyEquivalentCents(item);
                  const showMonthlyEq =
                    item.active &&
                    !item.installments &&
                    item.cycle !== 'monthly' &&
                    item.cycle !== 'once' &&
                    monthlyEq > 0;

                  return (
                    <li
                      key={item.id}
                      className={`fin-row${!item.active ? ' is-paused' : ''}${isInc ? ' is-income' : ''}`}
                    >
                      <FinanceBadge item={item} size="md" />
                      <button
                        type="button"
                        className="fin-row-body"
                        onClick={() => handleOpenEdit(item)}
                      >
                        <span className="fin-row-title-line">
                          <span className="fin-row-title">{item.name}</span>
                          {isInc && (
                            <span className="fin-row-tag fin-row-tag--income">Receita</span>
                          )}
                          {item.installments && (
                            <span className="fin-row-tag">{item.installments}x</span>
                          )}
                          {!item.active && <span className="fin-row-tag">Pausada</span>}
                        </span>
                        <span className="fin-row-sub">
                          {cycleText} · {catLabel}
                          {nextDate
                            ? ` · Próxima: ${formatShortDateLabelPt(nextDate, todayIso)}`
                            : ''}
                          {accLabel ? ` · ${accLabel}` : ''}
                        </span>
                      </button>

                      <div className="fin-row-right">
                        <div className="fin-row-amount-col">
                          <span className={`fin-row-amount${isInc ? ' fin-pos-text' : ''}`}>
                            {isInc ? '+' : ''}
                            {parts.symbol}
                            {data.currency === 'USD' ? '' : ' '}
                            {parts.whole}
                            <span className="fin-row-amount-dec">{parts.decimal}</span>
                          </span>
                          {showMonthlyEq && (
                            <span className="fin-row-equiv">
                              equiv. {formatMoney(monthlyEq, data.currency)}/mês
                            </span>
                          )}
                        </div>

                        {!readOnly && (
                          <>
                            <button
                              type="button"
                              className={`fin-status-pill${item.active ? ' is-active' : ''}`}
                              onClick={() => handleToggleActive(item)}
                              title={item.active ? 'Pausar ocorrências futuras' : 'Reativar item'}
                            >
                              {item.active ? 'Ativa' : 'Pausada'}
                            </button>
                            <button
                              type="button"
                              className="fin-row-action-btn"
                              onClick={() => handleDuplicate(item)}
                              aria-label={`Duplicar ${item.name}`}
                              title="Duplicar"
                            >
                              <CopyIcon size={14} />
                            </button>
                            <button
                              type="button"
                              className="fin-row-action-btn"
                              onClick={() => handleOpenEdit(item)}
                              aria-label={`Editar ${item.name}`}
                              title="Editar"
                            >
                              <EditIcon size={14} />
                            </button>
                          </>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        )}

        <SubpageFooterStrip
          subpages={childSubpages}
          onSelectNote={onSelectNote}
          onCreateSubpage={onCreateSubpage}
        />

        {editorDraft && (
          <FinanceItemModal
            draft={editorDraft}
            currency={data.currency}
            accounts={data.accounts ?? []}
            onSave={handleSaveDraft}
            onDelete={handleDeleteItem}
            onClose={() => setEditorDraft(null)}
          />
        )}
      </div>
    </div>
  );
}
