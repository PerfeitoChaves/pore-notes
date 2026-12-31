import { useTabGlider } from '../../hooks/useTabGlider';
import { ModalPresence } from '../ModalPresence';
import '../../styles/finances.css';
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from 'react';
import { useTodayIso } from '../../hooks/useTodayIso';
import {
  FINANCE_BRANDS,
  FINANCE_CURRENCIES,
  contributeToGoal,
  daysInMonth,
  deleteGoalEntry,
  MAX_FINANCE_ITEMS,
  addFinanceItems,
  duplicateFinanceItem,
  exportFinancesToCsv,
  formatCentsForInput,
  formatIsoDate,
  formatMoney,
  formatShortDateLabelPt,
  getCycleLabel,
  getFinanceBrand,
  getInstallmentProgress,
  getMonthNamePt,
  getMonthlyEquivalentCents,
  getMonthlyTrend,
  getNextOccurrenceDate,
  getOccurrencesForMonth,
  makeFinanceItemId,
  markOverduePaidInMonth,
  matchFinanceBrandByName,
  parseFinancesData,
  parseIsoDateParts,
  parseMoneyInputToCents,
  setCategoryBudget,
  setOccurrenceAmountOverride,
  summarizeAccounts,
  summarizeMonth,
  toggleFinanceItemActive,
  toggleOccurrencePaid,
  updateFinanceItem,
  type BudgetRule,
  type FinanceAccount,
  type FinanceCategory,
  type FinanceGoal,
  type FinanceItem,
  type FinanceKind,
  type FinanceOccurrence,
  type FinanceServicePreset,
} from '../../lib/finances';
import {
  getActiveInvoiceForCard,
  getAverageCategorySpend,
  getBudgetRule503020,
  getCreditCardInvoice,
  getDailyCashflowSeries,
  getMonthComparison,
  getSmartInsights,
  getSubscriptionRadar,
  getYearlyProjection,
  recordInvoicePayment,
  type FinanceInsightTarget,
} from '../../lib/financesAnalytics';
import { downloadBlob } from '../../lib/mediaStore';
import type { Note } from '../../types/note';
import { FinanceBadge } from '../FinanceBadge';
import {
  ArrowLeftRightIcon,
  CheckIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  CloseIcon,
  DownloadIcon,
  EditIcon,
  EyeIcon,
  EyeOffIcon,
  LockIcon,
  MoreHorizontalIcon,
  PauseIcon,
  PlayIcon,
  PlusIcon,
  TrashIcon,
  UnlockIcon,
  UploadIcon,
} from '../Icons';
import type { PinModalMode } from '../PinModal';
import { SegmentedControl } from '../SegmentedControl';
import { FinancesAccountsTab } from './FinancesAccountsTab';
import { formatDisplayMoney } from './FinancesCharts';
import { FinancesGoalsTab } from './FinancesGoalsTab';
import {
  FinancesLedgerTab,
  type LedgerKindFilter,
  type LedgerStatusFilter,
} from './FinancesLedgerTab';
import {
  FinanceItemModal,
  StatementImportModal,
  createDraftFromItem,
  createEmptyDraft,
  type EditorDraft,
} from './FinancesModals';
import { FinancesOverviewTab } from './FinancesOverviewTab';
import { FinancesPlanningTab } from './FinancesPlanningTab';
import { useNoteJsonState } from './useNoteJsonState';

interface FinancesPageProps {
  note: Note;
  allFinanceNotes?: readonly Note[];
  readOnly?: boolean;
  isProtected?: boolean;
  onUpdateTitle: (title: string) => void;
  onUpdateContent: (content: string) => void;
  onCreateFinancePage?: () => void;
  onDeleteFinancePage?: (noteId: string) => void;
  onSelectFinanceBook?: (id: string) => void;
  onLockNow?: () => void;
  onOpenPinModal?: (mode: PinModalMode) => void;
  onNotify?: (msg: string) => void;
}

type HubTab = 'overview' | 'ledger' | 'wallet' | 'plan';
type WalletSubTab = 'accounts' | 'subscriptions';
type PlanSubTab = 'planning' | 'goals';

const HUB_TABS: readonly {
  id: HubTab;
  label: string;
}[] = [
  { id: 'overview', label: 'Resumo' },
  { id: 'ledger', label: 'Extrato' },
  { id: 'wallet', label: 'Carteira & Assinaturas' },
  { id: 'plan', label: 'Plano & Metas' },
];

const WALLET_SUB_OPTIONS = [
  { value: 'accounts' as const, label: 'Contas & Cartões' },
  { value: 'subscriptions' as const, label: 'Assinaturas' },
];

const PLAN_SUB_OPTIONS = [
  { value: 'planning' as const, label: 'Planejamento' },
  { value: 'goals' as const, label: 'Metas' },
];

const CAL_FILTER_OPTIONS = [
  { value: 'all' as const, label: 'Tudo' },
  { value: 'subscriptions' as const, label: 'Assinaturas' },
  { value: 'bills' as const, label: 'Contas' },
];

const WEEKDAYS_SHORT = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'] as const;
const SUB_QUICK_PRESET_IDS = [
  'appletv',
  'netflix',
  'spotify',
  'youtube',
  'prime',
  'disney',
  'max',
  'globoplay',
  'icloud',
  'chatgpt',
  'claude',
  'gemini',
  'xbox',
  'playstation',
  'mercadolivre',
] as const;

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

export function FinancesPage({
  note,
  allFinanceNotes,
  readOnly = false,
  isProtected = false,
  onUpdateTitle,
  onUpdateContent,
  onCreateFinancePage,
  onDeleteFinancePage,
  onSelectFinanceBook,
  onLockNow,
  onOpenPinModal,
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

  const financeBookStats = useMemo(() => {
    if (!allFinanceNotes || allFinanceNotes.length === 0) return [];
    return allFinanceNotes.map((fn) => {
      if (fn.id === note.id) {
        const count = data.items.length + (data.accounts?.length ?? 0) + (data.goals?.length ?? 0);
        return { note: fn, count };
      }
      if (fn.lock) return { note: fn, count: null as number | null };
      const parsed = parseFinancesData(fn.content);
      const count =
        parsed.items.length + (parsed.accounts?.length ?? 0) + (parsed.goals?.length ?? 0);
      return { note: fn, count };
    });
  }, [allFinanceNotes, note.id, data.items.length, data.accounts?.length, data.goals?.length]);

  const currentBookStat = financeBookStats.find((s) => s.note.id === note.id);
  const currentBookCount = currentBookStat?.count ?? null;
  const populatedSibling = financeBookStats.find(
    (s) => s.note.id !== note.id && (s.count ?? 0) > 0,
  );

  const handleRemoveFinanceBook = (target: Note, count: number | null) => {
    if (!onDeleteFinancePage || readOnly || !allFinanceNotes || allFinanceNotes.length <= 1) {
      return;
    }
    const label = target.title.trim() || 'Finanças';
    if (count === null || count > 0) {
      const confirmed = window.confirm(
        `Excluir o caderno "${label}" permanentemente? Esta ação não pode ser desfeita.`,
      );
      if (!confirmed) return;
    }
    if (target.id === note.id) {
      const fallback = allFinanceNotes.find((n) => n.id !== target.id);
      if (fallback) onSelectFinanceBook?.(fallback.id);
    }
    onDeleteFinancePage(target.id);
    onNotify?.(`Caderno "${label}" excluído`);
  };

  const [activeTab, setActiveTab] = useState<HubTab>('overview');
  const tabsRef = useRef<HTMLElement | null>(null);
  const tabGlider = useTabGlider(tabsRef, activeTab);
  const [walletSubTab, setWalletSubTab] = useState<WalletSubTab>('accounts');
  const [planSubTab, setPlanSubTab] = useState<PlanSubTab>('planning');
  const [viewYear, setViewYear] = useState(todayParts.year);
  const [viewMonth0, setViewMonth0] = useState(todayParts.monthIndex0);
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [selectedAccountId, setSelectedAccountId] = useState<string | null>(null);

  // Shared ledger filters (so clicking Overview charts/insights drills straight into Extrato)
  const [kindFilter, setKindFilter] = useState<LedgerKindFilter>('all');
  const [statusFilter, setStatusFilter] = useState<LedgerStatusFilter>('all');
  const [categoryFilter, setCategoryFilter] = useState<FinanceCategory | 'all'>('all');
  const [accountFilter, setAccountFilter] = useState<string | 'all'>('all');
  const [tagFilter, setTagFilter] = useState<string | 'all'>('all');

  const [editorDraft, setEditorDraft] = useState<EditorDraft | null>(null);
  const [editorPickerOpen, setEditorPickerOpen] = useState(false);
  const [calFilter, setCalFilter] = useState<'all' | 'subscriptions' | 'bills'>('all');
  const [simCutIds, setSimCutIds] = useState<ReadonlySet<string>>(() => new Set());
  const [importOpen, setImportOpen] = useState(false);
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

  const isCurrentMonth = viewYear === todayParts.year && viewMonth0 === todayParts.monthIndex0;
  const isFutureMonth =
    viewYear > todayParts.year ||
    (viewYear === todayParts.year && viewMonth0 > todayParts.monthIndex0);
  const monthName = getMonthNamePt(viewMonth0);
  const monthNameLower = monthName.toLowerCase();
  const monthKey = `${viewYear}-${String(viewMonth0 + 1).padStart(2, '0')}`;

  const shiftMonth = (delta: number) => {
    const dt = new Date(viewYear, viewMonth0 + delta, 1);
    setViewYear(dt.getFullYear());
    setViewMonth0(dt.getMonth());
    setSelectedDate(null);
  };

  const jumpToMonth = (year: number, monthIndex0: number, targetTab?: HubTab) => {
    setViewYear(year);
    setViewMonth0(monthIndex0);
    setSelectedDate(null);
    if (targetTab) setActiveTab(targetTab);
  };

  /* ── Derived analytics (memoized) ── */
  const monthOccurrences = useMemo(
    () => getOccurrencesForMonth(data, viewYear, viewMonth0, todayIso),
    [data, viewYear, viewMonth0, todayIso],
  );
  const summary = useMemo(() => summarizeMonth(data, monthOccurrences), [data, monthOccurrences]);
  const portfolio = useMemo(() => summarizeAccounts(data, viewYear, viewMonth0, todayIso), [data, viewYear, viewMonth0, todayIso]);
  const comparison = useMemo(
    () => getMonthComparison(data, viewYear, viewMonth0, todayIso),
    [data, viewYear, viewMonth0, todayIso],
  );
  const cashflow = useMemo(
    () => getDailyCashflowSeries(data, viewYear, viewMonth0, todayIso),
    [data, viewYear, viewMonth0, todayIso],
  );
  const trend = useMemo(
    () => getMonthlyTrend(data, viewYear, viewMonth0, todayIso, 3, 2),
    [data, viewYear, viewMonth0, todayIso],
  );
  const cardInvoices = useMemo(
    () =>
      (data.accounts ?? [])
        .filter((a) => !a.archived && a.type === 'credit')
        .map((acc) =>
          isCurrentMonth
            ? getActiveInvoiceForCard(data, acc, todayIso)
            : getCreditCardInvoice(data, acc, viewYear, viewMonth0, todayIso),
        ),
    [data, viewYear, viewMonth0, todayIso, isCurrentMonth],
  );
  const insights = useMemo(
    () => getSmartInsights(data, viewYear, viewMonth0, todayIso),
    [data, viewYear, viewMonth0, todayIso],
  );
  const radar = useMemo(() => getSubscriptionRadar(data, todayIso, 60), [data, todayIso]);
  const budgetRuleBreakdown = useMemo(
    () => getBudgetRule503020(data, monthOccurrences),
    [data, monthOccurrences],
  );
  const avgByCategory = useMemo(
    () => getAverageCategorySpend(data, viewYear, viewMonth0, todayIso, 3),
    [data, viewYear, viewMonth0, todayIso],
  );
  const yearlyProjection = useMemo(
    () => getYearlyProjection(data, viewYear, viewMonth0, todayIso, 12),
    [data, viewYear, viewMonth0, todayIso],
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

  const accountNameMap = useMemo(
    () => new Map((data.accounts ?? []).map((a) => [a.id, a.name])),
    [data.accounts],
  );

  const occurrencesByDate = useMemo(() => {
    const map = new Map<string, FinanceOccurrence[]>();
    for (const occ of monthOccurrences) {
      if (occ.item.kind === 'transfer') continue;
      if (calFilter === 'subscriptions' && occ.item.kind !== 'subscription') continue;
      if (calFilter === 'bills' && occ.item.kind !== 'expense') continue;
      const list = map.get(occ.date) ?? [];
      list.push(occ);
      map.set(occ.date, list);
    }
    return map;
  }, [monthOccurrences, calFilter]);

  const calendarCells = useMemo(() => buildMonthCells(viewYear, viewMonth0), [viewYear, viewMonth0]);
  const calendarVisibleOccs = useMemo(() => {
    const list = selectedDate
      ? occurrencesByDate.get(selectedDate) ?? []
      : monthOccurrences.filter((occ) => {
          if (occ.item.kind === 'transfer') return false;
          if (calFilter === 'subscriptions') return occ.item.kind === 'subscription';
          if (calFilter === 'bills') return occ.item.kind === 'expense';
          return true;
        });
    return [...list].sort((a, b) => {
      if (a.paid !== b.paid) return Number(a.paid) - Number(b.paid);
      return a.date.localeCompare(b.date) || b.amountCents - a.amountCents;
    });
  }, [selectedDate, occurrencesByDate, monthOccurrences, calFilter]);

  const allSubscriptions = useMemo(
    () =>
      data.items
        .filter((it) => it.kind === 'subscription')
        .sort((a, b) => {
          if (a.active !== b.active) return Number(b.active) - Number(a.active);
          return getMonthlyEquivalentCents(b) - getMonthlyEquivalentCents(a);
        }),
    [data.items],
  );

  const simStats = useMemo(() => {
    let count = 0;
    let monthlyCents = 0;
    for (const sub of allSubscriptions) {
      if (sub.active && simCutIds.has(sub.id)) {
        count += 1;
        monthlyCents += getMonthlyEquivalentCents(sub);
      }
    }
    return { count, monthlyCents, annualCents: monthlyCents * 12 };
  }, [allSubscriptions, simCutIds]);

  const toggleSimCut = (id: string) => {
    setSimCutIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  /* ── Handlers ── */

  const warnFull = () =>
    onNotify?.(
      `Esta página chegou ao limite de ${MAX_FINANCE_ITEMS.toLocaleString('pt-BR')} lançamentos. Crie outra página de Finanças para continuar.`,
    );

  /** Adds entries, and says so when the page has no room for them all. */
  const addItems = (items: FinanceItem[]): number => {
    let added = 0;
    commit((prev) => {
      const result = addFinanceItems(prev, items);
      added = result.added;
      return result.data;
    });
    if (added < items.length) warnFull();
    return added;
  };

  const handleOpenAdd = (
    defaultKind: FinanceKind = 'expense',
    preset?: FinanceServicePreset,
    dateOverride?: string,
    defaultAccountId = '',
    openBrandPicker = false,
  ) => {
    if (readOnly) return;
    const defaultDate =
      dateOverride ??
      selectedDate ??
      (isCurrentMonth ? todayIso : formatIsoDate(viewYear, viewMonth0, 1));
    setEditorPickerOpen(openBrandPicker);
    setEditorDraft(createEmptyDraft(defaultDate, preset, data.currency, defaultKind, defaultAccountId));
  };

  const handleOpenEdit = (item: FinanceItem, occ?: FinanceOccurrence) => {
    if (readOnly) return;
    setEditorPickerOpen(false);
    setEditorDraft(createDraftFromItem(item, data.currency, occ?.date, occ?.amountCents));
  };

  const handleQuickAddItem = (input: {
    name: string;
    amountCents: number;
    kind: 'expense' | 'subscription' | 'income';
    accountId?: string;
  }) => {
    if (readOnly) return;
    const cleanedName = input.name.trim();
    if (!cleanedName || input.amountCents <= 0) return;
    const brand = matchFinanceBrandByName(cleanedName);
    const defaultDate = isCurrentMonth ? todayIso : formatIsoDate(viewYear, viewMonth0, 1);
    const accountId = input.accountId?.trim() || undefined;
    const category: FinanceCategory =
      input.kind === 'income'
        ? brand?.kind === 'income'
          ? brand.category
          : 'salario'
        : brand?.category ?? (input.kind === 'subscription' ? 'streaming' : 'outros');
    const created: FinanceItem = {
      id: makeFinanceItemId(),
      name: cleanedName,
      amountCents: input.amountCents,
      kind: input.kind,
      cycle: input.kind === 'subscription' ? (brand?.cycle ?? 'monthly') : 'once',
      category,
      startDate: defaultDate,
      ...(brand ? { icon: brand.id, color: brand.color } : {}),
      ...(accountId ? { accountId, paymentMethod: accountNameMap.get(accountId) } : {}),
      active: true,
      autoPay: input.kind === 'subscription',
      paidDates: input.kind !== 'subscription' && defaultDate <= todayIso ? [defaultDate] : [],
    };
    if (addItems([created]) > 0) onNotify?.(`Adicionado: ${cleanedName}`);
  };

  const handleSaveDraft = (draft: EditorDraft) => {
    const amountCents = parseMoneyInputToCents(draft.amountText);
    const cleanedName = draft.name.trim();
    const cleanedIcon = draft.icon.trim() || undefined;
    const cleanedAccountId = draft.accountId.trim() || undefined;
    const cleanedToAccountId =
      draft.kind === 'transfer' && draft.toAccountId.trim() && draft.toAccountId !== cleanedAccountId
        ? draft.toAccountId.trim()
        : undefined;
    const cleanedPayment =
      (cleanedAccountId && accountNameMap.get(cleanedAccountId)) ||
      draft.paymentMethod.trim() ||
      undefined;
    const cleanedNotes = draft.notes.trim() || undefined;
    const cleanedTags = draft.tagsText
      .split(',')
      .map((t) => t.trim().toLowerCase().replace(/^#+/, '').slice(0, 24))
      .filter(Boolean)
      .slice(0, 8);
    const uniqueTags = Array.from(new Set(cleanedTags));
    const installments =
      draft.kind === 'expense' && draft.isInstallment
        ? Math.max(2, Math.min(48, Math.trunc(draft.installments)))
        : undefined;

    if (draft.editingId) {
      const editingId = draft.editingId;
      commit((prev) => {
        if (draft.overrideOnly && draft.occurrenceDate) {
          const withOverride = setOccurrenceAmountOverride(
            prev,
            editingId,
            draft.occurrenceDate,
            amountCents,
          );
          return {
            ...withOverride,
            items: withOverride.items.map((it) =>
              it.id === draft.editingId
                ? {
                    ...it,
                    name: cleanedName,
                    category: draft.category,
                    nature: draft.nature || undefined,
                    tags: uniqueTags.length > 0 ? uniqueTags : undefined,
                    accountId: cleanedAccountId,
                    toAccountId: cleanedToAccountId,
                    paymentMethod: cleanedPayment,
                    notes: cleanedNotes,
                    icon: cleanedIcon,
                    color: draft.color,
                  }
                : it,
            ),
          };
        }

        return updateFinanceItem(
          prev,
          editingId,
          {
            name: cleanedName,
            amountCents,
            kind: draft.kind,
            cycle: installments ? 'monthly' : draft.cycle,
            category: draft.category,
            nature: draft.nature || undefined,
            tags: uniqueTags.length > 0 ? uniqueTags : undefined,
            startDate: draft.startDate,
            installments,
            icon: cleanedIcon,
            color: draft.color,
            accountId: cleanedAccountId,
            toAccountId: cleanedToAccountId,
            paymentMethod: cleanedPayment,
            notes: cleanedNotes,
            active: draft.active,
            autoPay: draft.autoPay,
          },
          todayIso,
        );
      });
    } else {
      const created: FinanceItem = {
        id: makeFinanceItemId(),
        name: cleanedName,
        amountCents,
        kind: draft.kind,
        cycle: installments ? 'monthly' : draft.cycle,
        category: draft.category,
        ...(draft.nature ? { nature: draft.nature } : {}),
        ...(uniqueTags.length > 0 ? { tags: uniqueTags } : {}),
        startDate: draft.startDate,
        ...(installments ? { installments } : {}),
        ...(cleanedIcon ? { icon: cleanedIcon } : {}),
        color: draft.color,
        ...(cleanedAccountId ? { accountId: cleanedAccountId } : {}),
        ...(cleanedToAccountId ? { toAccountId: cleanedToAccountId } : {}),
        ...(cleanedPayment ? { paymentMethod: cleanedPayment } : {}),
        ...(cleanedNotes ? { notes: cleanedNotes } : {}),
        active: draft.active,
        autoPay: draft.autoPay,
        paidDates: draft.kind === 'transfer' && draft.startDate <= todayIso ? [draft.startDate] : [],
      };
      // With no room for it the form stays open, so what was typed is not lost.
      if (addItems([created]) === 0) return;
    }

    onNotify?.(
      draft.editingId && draft.overrideOnly
        ? `Valor ajustado só em ${draft.occurrenceDate?.split('-').reverse().join('/')}`
        : draft.editingId
          ? `Atualizado: ${cleanedName}`
          : `Adicionado: ${cleanedName}`,
    );
    setEditorPickerOpen(false);
    setEditorDraft(null);
  };

  const handleDeleteItem = (id: string) => {
    const target = data.items.find((i) => i.id === id);
    commit((prev) => ({ ...prev, items: prev.items.filter((i) => i.id !== id) }));
    setEditorPickerOpen(false);
    setEditorDraft(null);
    if (target) onNotify?.(`Removido: ${target.name}`);
  };

  const handleSaveAccount = (account: FinanceAccount) => {
    if (readOnly) return;
    const existed = (data.accounts ?? []).some((a) => a.id === account.id);
    commit((prev) => {
      const list = prev.accounts ?? [];
      return {
        ...prev,
        accounts: existed
          ? list.map((a) => (a.id === account.id ? { ...account, ...(a.archived ? { archived: true } : {}) } : a))
          : [...list, account],
      };
    });
    onNotify?.(existed ? `Conta atualizada: ${account.name}` : `Conta adicionada: ${account.name}`);
  };

  const handleDeleteAccount = (id: string) => {
    if (readOnly) return;
    const target = (data.accounts ?? []).find((a) => a.id === id);
    commit((prev) => ({
      ...prev,
      accounts: (prev.accounts ?? []).filter((a) => a.id !== id),
      items: prev.items.map((it) => ({
        ...it,
        ...(it.accountId === id ? { accountId: undefined } : {}),
        ...(it.toAccountId === id ? { toAccountId: undefined } : {}),
      })),
    }));
    if (target) onNotify?.(`Conta removida: ${target.name}`);
  };

  const handlePayInvoice = (params: {
    cardAccountId: string;
    sourceAccountId: string;
    amountCents: number;
    date: string;
    billMonth: string;
    note?: string;
  }) => {
    if (readOnly) return;
    if (data.items.length >= MAX_FINANCE_ITEMS) {
      warnFull();
      return;
    }
    commit((prev) => recordInvoicePayment(prev, params));
    onNotify?.(`Pagamento de fatura registrado: ${formatMoney(params.amountCents, data.currency)}`);
  };

  const handleSaveGoal = (goal: FinanceGoal) => {
    if (readOnly) return;
    const existed = (data.goals ?? []).some((g) => g.id === goal.id);
    commit((prev) => {
      const list = prev.goals ?? [];
      return {
        ...prev,
        goals: existed ? list.map((g) => (g.id === goal.id ? goal : g)) : [...list, goal],
      };
    });
    onNotify?.(existed ? `Meta atualizada: ${goal.name}` : `Meta criada: ${goal.name}`);
  };

  const handleDeleteGoal = (id: string) => {
    if (readOnly) return;
    const target = (data.goals ?? []).find((g) => g.id === id);
    commit((prev) => ({ ...prev, goals: (prev.goals ?? []).filter((g) => g.id !== id) }));
    if (target) onNotify?.(`Meta removida: ${target.name}`);
  };

  const handleContributeGoal = (
    goalId: string,
    deltaCents: number,
    options?: { date?: string; note?: string; accountId?: string },
  ) => {
    if (readOnly) return;
    const target = (data.goals ?? []).find((g) => g.id === goalId);
    commit((prev) => contributeToGoal(prev, goalId, deltaCents, options));
    if (target) {
      const sign = deltaCents > 0 ? '+' : '';
      onNotify?.(`${target.name}: ${sign}${formatMoney(deltaCents, data.currency)}`);
    }
  };

  const handleDeleteGoalEntry = (goalId: string, entryId: string) => {
    if (readOnly) return;
    commit((prev) => deleteGoalEntry(prev, goalId, entryId, true));
    onNotify?.('Movimentação removida e saldo revertido');
  };

  const handleSetCategoryBudget = (category: FinanceCategory, cents: number) => {
    if (readOnly) return;
    commit((prev) => setCategoryBudget(prev, category, cents));
  };

  const handleSetMonthlyBudget = (cents: number) => {
    if (readOnly) return;
    commit((prev) => ({ ...prev, monthlyBudgetCents: cents > 0 ? cents : undefined }));
    onNotify?.(
      cents > 0 ? `Orçamento mensal: ${formatMoney(cents, data.currency)}` : 'Orçamento removido',
    );
  };

  const handleSetBudgetRule = (rule: BudgetRule) => {
    if (readOnly) return;
    commit((prev) => ({ ...prev, budgetRule: rule }));
    onNotify?.(`Regra atualizada para ${rule.essentialPct}/${rule.lifestylePct}/${rule.savingsPct}`);
  };

  const handleToggleHideValues = () => {
    if (readOnly) return;
    commit((prev) => ({ ...prev, hideValues: prev.hideValues ? undefined : true }));
  };

  const handleTogglePaid = (occ: FinanceOccurrence) => {
    if (readOnly) return;
    commit((prev) => toggleOccurrencePaid(prev, occ.item.id, occ.date, todayIso));
  };

  const handlePayAllOverdue = () => {
    if (readOnly) return;
    let paidCount = 0;
    commit((prev) => {
      const res = markOverduePaidInMonth(prev, viewYear, viewMonth0, todayIso);
      paidCount = res.count;
      return res.data;
    });
    if (paidCount > 0) {
      onNotify?.(`${paidCount} ${paidCount === 1 ? 'conta marcada' : 'contas marcadas'} como paga`);
    }
  };

  const handleOverrideOccurrenceAmount = (itemId: string, dateIso: string, cents: number | null) => {
    if (readOnly) return;
    commit((prev) => setOccurrenceAmountOverride(prev, itemId, dateIso, cents));
    onNotify?.('Valor ajustado apenas nesta data');
  };

  const handleToggleActive = (item: FinanceItem) => {
    if (readOnly) return;
    commit((prev) => toggleFinanceItemActive(prev, item.id, todayIso));
    onNotify?.(item.active ? `Pausado: ${item.name}` : `Reativado: ${item.name}`);
  };

  const handleDuplicate = (item: FinanceItem) => {
    if (readOnly) return;
    if (data.items.length >= MAX_FINANCE_ITEMS) {
      warnFull();
      return;
    }
    commit((prev) => duplicateFinanceItem(prev, item.id));
    onNotify?.(`Duplicado: ${item.name}`);
  };

  const handleImportItems = (items: FinanceItem[]) => {
    if (readOnly || items.length === 0) return;
    const added = addItems(items);
    setImportOpen(false);
    setActiveTab('ledger');
    if (added === items.length) onNotify?.(`${added} lançamento(s) importado(s)`);
  };

  const handleExportCsv = () => {
    const csv = exportFinancesToCsv(data, viewYear, viewMonth0, todayIso);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const safeTitle = (note.title.trim() || 'financas')
      .toLowerCase()
      .replace(/[^a-z0-9-_]+/gi, '-')
      .replace(/^-+|-+$/g, '');
    setPageMenuOpen(false);
    void downloadBlob(blob, `${safeTitle || 'financas'}-${monthKey}.csv`).then((ok) =>
      onNotify?.(ok ? 'Planilha CSV exportada' : 'Não foi possível salvar a planilha'),
    );
  };

  const handleSaveMenuBudget = (e: FormEvent) => {
    e.preventDefault();
    handleSetMonthlyBudget(parseMoneyInputToCents(budgetDraft));
    setPageMenuOpen(false);
  };

  const handleNavigateTab = (tab: FinanceInsightTarget) => {
    if (tab === 'accounts') {
      setWalletSubTab('accounts');
      setActiveTab('wallet');
    } else if (tab === 'calendar') {
      setWalletSubTab('subscriptions');
      setActiveTab('wallet');
    } else if (tab === 'planning') {
      setPlanSubTab('planning');
      setActiveTab('plan');
    } else if (tab === 'goals') {
      setPlanSubTab('goals');
      setActiveTab('plan');
    } else {
      setActiveTab(tab);
    }
  };

  return (
    <div className="spec-page-scroll">
      <div className="spec-page-container fin-page">
        {/* Optional switcher when user keeps multiple finance books (Pessoal / Empresa) */}
        {allFinanceNotes && allFinanceNotes.length > 1 && (
          <div className="fin-books-bar" role="tablist" aria-label="Cadernos financeiros">
            {financeBookStats.map(({ note: fn, count }) => {
              const isCur = fn.id === note.id;
              const label = fn.title.trim() || 'Finanças';
              return (
                <span key={fn.id} className={`fin-book-pill-wrap${isCur ? ' is-active' : ''}`}>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={isCur}
                    className={`fin-book-pill${isCur ? ' is-active' : ''}`}
                    onClick={() => onSelectFinanceBook?.(fn.id)}
                  >
                    <span>{label}</span>
                    <span className="fin-book-pill-meta">
                      {count === null ? '🔒' : count === 0 ? 'vazio' : count}
                    </span>
                  </button>
                  {!readOnly && onDeleteFinancePage && count === 0 && (
                    <button
                      type="button"
                      className="fin-book-pill-del"
                      aria-label={`Remover caderno vazio ${label}`}
                      title="Excluir caderno vazio"
                      onClick={() => handleRemoveFinanceBook(fn, count)}
                    >
                      <CloseIcon size={12} />
                    </button>
                  )}
                </span>
              );
            })}
            {!readOnly && onCreateFinancePage && (
              <button
                type="button"
                className="fin-book-pill fin-book-pill--add"
                onClick={onCreateFinancePage}
              >
                <PlusIcon size={12} />
                <span>Novo caderno</span>
              </button>
            )}
          </div>
        )}

        {currentBookCount === 0 && populatedSibling && (
          <div className="fin-empty-dup-banner" role="status">
            <span>
              Este caderno (<strong>{note.title.trim() || 'Finanças'}</strong>) está vazio. Seus
              dados estão em{' '}
              <strong>{populatedSibling.note.title.trim() || 'Finanças'}</strong> (
              {populatedSibling.count} registro(s)).
            </span>
            <div className="fin-empty-dup-actions">
              <button
                type="button"
                className="spec-primary-btn"
                onClick={() => onSelectFinanceBook?.(populatedSibling.note.id)}
              >
                Abrir &ldquo;{populatedSibling.note.title.trim() || 'Finanças'}&rdquo;
              </button>
              {!readOnly && onDeleteFinancePage && (
                <button
                  type="button"
                  className="spec-ghost-btn"
                  onClick={() => handleRemoveFinanceBook(note, 0)}
                >
                  <TrashIcon size={12} />
                  <span>Remover este vazio</span>
                </button>
              )}
            </div>
          </div>
        )}

        {/* Executive Hub Header */}
        <header className="fin-hub-header">
          <div className="fin-hub-title-group">
            {allFinanceNotes && allFinanceNotes.length > 1 ? (
              <input
                type="text"
                className="fin-title-input"
                size={Math.max(8, Math.min(24, (note.title || 'Finanças').length + 1))}
                value={note.title}
                readOnly={readOnly}
                placeholder="Finanças"
                aria-label="Nome do caderno financeiro"
                onChange={(e) => onUpdateTitle(e.target.value)}
              />
            ) : (
              <h1 className="fin-hub-heading">Finanças</h1>
            )}

            <div className="fin-month-nav" role="group" aria-label="Navegação de mês">
              <button
                type="button"
                className="fin-cal-nav-btn"
                onClick={() => shiftMonth(-1)}
                aria-label="Mês anterior"
              >
                <ChevronLeftIcon size={16} />
              </button>
              <span className="fin-month-nav-label">
                {monthName} <span>{viewYear}</span>
              </span>
              <button
                type="button"
                className="fin-cal-nav-btn"
                onClick={() => shiftMonth(1)}
                aria-label="Próximo mês"
              >
                <ChevronRightIcon size={16} />
              </button>
              {!isCurrentMonth && (
                <button
                  type="button"
                  className="fin-cal-today-btn"
                  onClick={() => jumpToMonth(todayParts.year, todayParts.monthIndex0)}
                >
                  Hoje
                </button>
              )}
            </div>
          </div>

          <div className="fin-hub-actions">
            {!readOnly && (
              <>
                <button
                  type="button"
                  className="icon-btn"
                  onClick={handleToggleHideValues}
                  aria-label={data.hideValues ? 'Mostrar valores' : 'Ocultar valores'}
                  title={data.hideValues ? 'Mostrar valores' : 'Ocultar valores'}
                >
                  {data.hideValues ? <EyeIcon size={16} /> : <EyeOffIcon size={16} />}
                </button>

                <button
                  type="button"
                  className="spec-ghost-btn fin-transfer-quick-btn"
                  onClick={() => handleOpenAdd('transfer')}
                  title="Transferência entre contas"
                >
                  <ArrowLeftRightIcon size={14} />
                  <span>Transferir</span>
                </button>

                <button
                  type="button"
                  className="spec-ghost-btn fin-income-quick-btn"
                  onClick={() => handleOpenAdd('income')}
                  title="Registrar salário, freelance ou receita"
                >
                  <PlusIcon size={14} />
                  <span>Receita</span>
                </button>

                <button
                  type="button"
                  className="spec-primary-btn fin-add-expense-btn"
                  onClick={() => handleOpenAdd('expense')}
                  title="Lançar despesa ou assinatura"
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
              >
                <MoreHorizontalIcon size={16} />
              </button>

              {pageMenuOpen && (
                <div
                  className="cascade-menu cascade-menu--right"
                  style={{ width: 264 }}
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
                              className={`fin-currency-opt${data.currency === cur.code ? ' is-selected' : ''}`}
                              onClick={() => commit((prev) => ({ ...prev, currency: cur.code }))}
                            >
                              {cur.symbol} {cur.code}
                            </button>
                          ))}
                        </div>
                      </div>

                      <form onSubmit={handleSaveMenuBudget} className="fin-menu-section">
                        <label htmlFor="fin-budget-input" className="fin-menu-label">
                          Orçamento mensal global
                        </label>
                        <div className="fin-budget-input-row">
                          <input
                            id="fin-budget-input"
                            type="text"
                            inputMode="decimal"
                            className="fin-input"
                            placeholder="Ex.: 3500,00"
                            value={budgetDraft}
                            onChange={(e) => setBudgetDraft(e.target.value)}
                          />
                          <button type="submit" className="spec-primary-btn">
                            OK
                          </button>
                        </div>
                      </form>
                      <div className="fin-menu-divider" role="separator" />
                    </>
                  )}

                  <div className="fin-menu-list" role="menu" aria-label="Opções de Finanças">
                    {!readOnly && (
                      <button
                        type="button"
                        role="menuitem"
                        className="cascade-item"
                        onClick={() => {
                          setPageMenuOpen(false);
                          setImportOpen(true);
                        }}
                      >
                        <UploadIcon size={14} />
                        <span>Importar extrato (CSV / OFX)</span>
                      </button>
                    )}

                    <button
                      type="button"
                      role="menuitem"
                      className="cascade-item"
                      onClick={handleExportCsv}
                    >
                      <DownloadIcon size={14} />
                      <span>Exportar CSV ({monthName})</span>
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

                    {!readOnly && onOpenPinModal && (
                      <>
                        <div className="fin-menu-divider" role="separator" />
                        {isProtected ? (
                          <>
                            {onLockNow && (
                              <button
                                type="button"
                                role="menuitem"
                                className="cascade-item"
                                onClick={() => {
                                  setPageMenuOpen(false);
                                  onLockNow();
                                }}
                              >
                                <LockIcon size={14} />
                                <span>Trancar agora</span>
                              </button>
                            )}
                            <button
                              type="button"
                              role="menuitem"
                              className="cascade-item"
                              onClick={() => {
                                setPageMenuOpen(false);
                                onOpenPinModal('change');
                              }}
                            >
                              <UnlockIcon size={14} />
                              <span>Alterar PIN</span>
                            </button>
                            <button
                              type="button"
                              role="menuitem"
                              className="cascade-item"
                              onClick={() => {
                                setPageMenuOpen(false);
                                onOpenPinModal('remove');
                              }}
                            >
                              <span>Remover PIN</span>
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            role="menuitem"
                            className="cascade-item"
                            onClick={() => {
                              setPageMenuOpen(false);
                              onOpenPinModal('set');
                            }}
                          >
                            <LockIcon size={14} />
                            <span>Proteger Finanças com PIN…</span>
                          </button>
                        )}
                      </>
                    )}

                    {!readOnly && onDeleteFinancePage && allFinanceNotes && allFinanceNotes.length > 1 && (
                      <>
                        <div className="fin-menu-divider" role="separator" />
                        <button
                          type="button"
                          role="menuitem"
                          className="cascade-item cascade-item--danger"
                          onClick={() => {
                            setPageMenuOpen(false);
                            handleRemoveFinanceBook(note, currentBookCount);
                          }}
                        >
                          <TrashIcon size={14} />
                          <span>Excluir este caderno</span>
                        </button>
                      </>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Primary Hub Tab Bar */}
        <nav
          ref={tabsRef}
          className={`fin-tabs-bar${tabGlider.ready ? ' has-glider' : ''}`}
          role="tablist"
          aria-label="Visualização de Finanças"
        >
          {HUB_TABS.map(({ id, label }) => {
            const selected = activeTab === id;
            const badgeCount =
              id === 'overview' && summary.overdueCount > 0 ? summary.overdueCount : 0;
            return (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={selected}
                className={`fin-tab-btn${selected ? ' is-active' : ''}`}
                onClick={() => setActiveTab(id)}
              >
                <span>{label}</span>
                {badgeCount > 0 && <span className="fin-tab-badge">{badgeCount}</span>}
              </button>
            );
          })}
          <span className="pore-tab-glider" aria-hidden="true" style={tabGlider.style} />
        </nav>

        <div key={activeTab} className="pore-view-enter">
        {/* ══════════════ TAB 1: RESUMO ══════════════ */}
        {activeTab === 'overview' && (
          <FinancesOverviewTab
            data={data}
            monthName={monthNameLower}
            isPastMonth={formatIsoDate(viewYear, viewMonth0, 1) < `${todayIso.slice(0, 7)}-01`}
            todayIso={todayIso}
            summary={summary}
            portfolio={portfolio}
            comparison={comparison}
            cashflow={cashflow}
            trend={trend}
            cardInvoices={cardInvoices}
            insights={insights}
            monthOccurrences={monthOccurrences}
            readOnly={readOnly}
            onTogglePaid={handleTogglePaid}
            onPayAllOverdue={handlePayAllOverdue}
            onOpenAdd={(kind, preset) => handleOpenAdd(kind ?? 'expense', preset)}
            onOpenEdit={handleOpenEdit}
            onNavigateTab={handleNavigateTab}
            onSelectMonth={(y, m0) => jumpToMonth(y, m0)}
            onFilterLedgerCategory={(cat) => {
              setCategoryFilter(cat);
              setStatusFilter('all');
              setKindFilter('all');
              setActiveTab('ledger');
            }}
            onFilterLedgerStatus={(st) => {
              setStatusFilter(st);
              setCategoryFilter('all');
              setKindFilter('all');
              setActiveTab('ledger');
            }}
            onOpenCardInvoice={(accId) => {
              setSelectedAccountId(accId);
              setWalletSubTab('accounts');
              setActiveTab('wallet');
            }}
          />
        )}

        {/* ══════════════ TAB 2: EXTRATO & LANÇAMENTOS ══════════════ */}
        {activeTab === 'ledger' && (
          <FinancesLedgerTab
            data={data}
            monthName={monthNameLower}
            todayIso={todayIso}
            monthOccurrences={monthOccurrences}
            readOnly={readOnly}
            kindFilter={kindFilter}
            statusFilter={statusFilter}
            categoryFilter={categoryFilter}
            accountFilter={accountFilter}
            tagFilter={tagFilter}
            onChangeKindFilter={setKindFilter}
            onChangeStatusFilter={setStatusFilter}
            onChangeCategoryFilter={setCategoryFilter}
            onChangeAccountFilter={setAccountFilter}
            onChangeTagFilter={setTagFilter}
            onTogglePaid={handleTogglePaid}
            onPayAllOverdue={handlePayAllOverdue}
            onOverrideOccurrenceAmount={handleOverrideOccurrenceAmount}
            onToggleActive={handleToggleActive}
            onDuplicate={handleDuplicate}
            onOpenEdit={handleOpenEdit}
            onOpenAdd={(kind) => handleOpenAdd(kind ?? 'expense')}
            onQuickAdd={handleQuickAddItem}
            onOpenImport={() => setImportOpen(true)}
            onExportCsv={handleExportCsv}
          />
        )}

        {/* ══════════════ TAB 3: CARTEIRA & ASSINATURAS ══════════════ */}
        {activeTab === 'wallet' && (
          <div className="fin-hub-stack">
            <div className="fin-subnav-bar">
              <SegmentedControl
                options={WALLET_SUB_OPTIONS}
                value={walletSubTab}
                onChange={setWalletSubTab}
                ariaLabel="Visões de carteira e assinaturas"
              />
              <span className="fin-subnav-meta">
                {portfolio.accounts.length > 0 && (
                  <>
                    PL {formatDisplayMoney(portfolio.netWorthCents, data.currency, data.hideValues)}
                    {radar.activeCount > 0 ? ' · ' : ''}
                  </>
                )}
                {radar.activeCount > 0 && (
                  <>
                    Assinaturas {formatDisplayMoney(radar.monthlyTotalCents, data.currency, data.hideValues)}/mês
                  </>
                )}
              </span>
            </div>

            {walletSubTab === 'accounts' && (
              <FinancesAccountsTab
                data={data}
                portfolio={portfolio}
                viewYear={viewYear}
                viewMonth0={viewMonth0}
                todayIso={todayIso}
                monthName={monthNameLower}
                initialSelectedAccountId={selectedAccountId}
                readOnly={readOnly}
                onSaveAccount={handleSaveAccount}
                onDeleteAccount={handleDeleteAccount}
                onPayInvoice={handlePayInvoice}
                onOpenAddOnAccount={(accId) => handleOpenAdd('expense', undefined, undefined, accId)}
                onOpenTransfer={(fromId) => handleOpenAdd('transfer', undefined, undefined, fromId)}
                onOpenEditItem={handleOpenEdit}
              />
            )}

            {walletSubTab === 'subscriptions' && (
              <div className="fin-hub-stack">
                <div className="fin-metric-strip" aria-label="Resumo de assinaturas">
                  <div className="fin-metric-cell">
                    <span className="fin-kpi-label">Assinaturas / mês</span>
                    <span className="fin-kpi-value">
                      {formatDisplayMoney(radar.monthlyTotalCents, data.currency, data.hideValues)}
                    </span>
                    <span className="fin-kpi-sub">{radar.activeCount} ativa(s)</span>
                  </div>
                  <div className="fin-metric-cell">
                    <span className="fin-kpi-label">Custo anualizado</span>
                    <span className="fin-kpi-value">
                      {formatDisplayMoney(radar.annualTotalCents, data.currency, data.hideValues)}
                    </span>
                    <span className="fin-kpi-sub">Recorrência fixa</span>
                  </div>
                  <div className="fin-metric-cell">
                    <span className="fin-kpi-label">Renovações (60 dias)</span>
                    <span className="fin-kpi-value">{radar.upcomingNonMonthlyRenewals.length}</span>
                    <span className="fin-kpi-sub">Anuais / trimestrais</span>
                  </div>
                  <div className="fin-metric-cell">
                    <span className="fin-kpi-label">Economia pausadas</span>
                    <span className="fin-kpi-value fin-pos-text">
                      {formatDisplayMoney(radar.pausedSavingsAnnualCents, data.currency, data.hideValues)}
                    </span>
                    <span className="fin-kpi-sub">{radar.pausedCount} pausada(s) / ano</span>
                  </div>
                </div>

                <div className="fin-cal-layout">
                  <div className="fin-cal-stage">
                    <section className="fin-cal-sheet" aria-label="Calendário de cobranças">
                      <div className="fin-cal-header">
                        <h2 className="fin-cal-month-title">
                          <span className="fin-cal-month-name">{monthName}</span>
                          <span className="fin-cal-month-year">{viewYear}</span>
                        </h2>
                        <div className="fin-cal-nav">
                          <button type="button" className="fin-cal-nav-btn" onClick={() => shiftMonth(-1)} aria-label="Mês anterior">
                            <ChevronLeftIcon size={16} />
                          </button>
                          <button type="button" className="fin-cal-nav-btn" onClick={() => shiftMonth(1)} aria-label="Próximo mês">
                            <ChevronRightIcon size={16} />
                          </button>
                        </div>
                      </div>

                      <div className="fin-cal-filter">
                        <SegmentedControl
                          options={CAL_FILTER_OPTIONS}
                          value={calFilter}
                          onChange={setCalFilter}
                          ariaLabel="Filtrar itens do calendário"
                          role="group"
                        />
                      </div>

                      <div className="fin-cal-weekdays" aria-hidden="true">
                        {WEEKDAYS_SHORT.map((wd) => (
                          <span key={wd} className="fin-cal-weekday">{wd}</span>
                        ))}
                      </div>

                      <div className="fin-cal-grid" role="group" aria-label={`Dias de ${monthName}`}>
                        {calendarCells.map((cell) => {
                          const occs = cell.inCurrentMonth ? occurrencesByDate.get(cell.iso) ?? [] : [];
                          const isToday = cell.iso === todayIso;
                          const isSelected = selectedDate === cell.iso;
                          const primary = occs[0];
                          const allPaid = occs.length > 0 && occs.every((o) => o.paid);
                          const allIncome = occs.length > 0 && occs.every((o) => o.item.kind === 'income');
                          const hasOverdue = occs.some((o) => o.item.kind !== 'income' && o.status === 'overdue');
                          const daySumCents = occs.reduce(
                            (s, o) => s + (o.item.kind === 'income' ? 0 : o.amountCents),
                            0,
                          );
                          const dayTitle =
                            occs.length > 0
                              ? `${occs.map((o) => o.item.name).join(', ')}${
                                  daySumCents > 0
                                    ? ` · ${formatDisplayMoney(daySumCents, data.currency, data.hideValues)}`
                                    : ''
                                }`
                              : undefined;

                          let pillVariant: 'paid' | 'overdue' | 'income' | 'active' | 'future' = 'active';
                          if (allPaid) pillVariant = 'paid';
                          else if (allIncome) pillVariant = 'income';
                          else if (hasOverdue) pillVariant = 'overdue';
                          else if (isFutureMonth) pillVariant = 'future';

                          return (
                            <button
                              key={cell.iso}
                              type="button"
                              className={`fin-day${!cell.inCurrentMonth ? ' fin-day--outside' : ''}${isToday && occs.length === 0 ? ' fin-day--today' : ''}${isSelected ? ' fin-day--selected' : ''}`}
                              aria-label={`${cell.day} de ${getMonthNamePt(cell.monthIndex0)}${dayTitle ? ` — ${dayTitle}` : ''}`}
                              aria-pressed={isSelected}
                              title={dayTitle}
                              onClick={() => {
                                if (!cell.inCurrentMonth) {
                                  jumpToMonth(cell.year, cell.monthIndex0);
                                  setSelectedDate(cell.iso);
                                } else {
                                  setSelectedDate((p) => (p === cell.iso ? null : cell.iso));
                                }
                              }}
                              onDoubleClick={() => cell.inCurrentMonth && !readOnly && handleOpenAdd('subscription', undefined, cell.iso)}
                            >
                              {primary ? (
                                <span className="fin-day-tile-wrap">
                                  <FinanceBadge item={primary.item} size="cal" tiltDeg={0} />
                                  {occs.length > 1 && <span className="fin-day-extra-count">+{occs.length - 1}</span>}
                                  <span className={`fin-day-pill fin-day-pill--${pillVariant}`}>
                                    {pillVariant === 'paid' && (
                                      <span className="fin-day-pill-check" aria-hidden="true">
                                        <CheckIcon size={12} style={{ width: 9, height: 9 }} />
                                      </span>
                                    )}
                                    {pillVariant === 'income' && <span aria-hidden="true">+</span>}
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
                    </section>
                  </div>

                  <div className="fin-side-panel">
                    {selectedDate && (
                      <div className="fin-day-focus">
                        <div className="fin-day-focus-title">
                          <span>{formatShortDateLabelPt(selectedDate, todayIso)}</span>
                        </div>
                        <div className="fin-day-focus-actions">
                          {!readOnly && (
                            <button
                              type="button"
                              className="spec-ghost-btn"
                              onClick={() => handleOpenAdd('subscription', undefined, selectedDate)}
                            >
                              <PlusIcon size={12} />
                              <span>Lançar neste dia</span>
                            </button>
                          )}
                          <button type="button" className="icon-btn" onClick={() => setSelectedDate(null)} aria-label="Limpar dia">
                            <CloseIcon size={14} />
                          </button>
                        </div>
                      </div>
                    )}

                    {radar.upcomingNonMonthlyRenewals.length > 0 && (
                      <section className="fin-panel-card" aria-label="Próximas renovações anuais">
                        <div className="fin-card-head">
                          <h3 className="fin-card-title">Radar de renovações (60 dias)</h3>
                        </div>
                        <ul className="fin-flat-list">
                          {radar.upcomingNonMonthlyRenewals.map((r) => (
                            <li key={r.item.id} className="fin-flat-row">
                              <FinanceBadge item={r.item} size="sm" />
                              <div className="fin-compact-body">
                                <span className="fin-compact-title">{r.item.name}</span>
                                <span className="fin-compact-sub">
                                  {getCycleLabel(r.item.cycle)} · vence em {r.daysUntilNext} dia(s)
                                </span>
                              </div>
                              <strong>{formatDisplayMoney(r.item.amountCents, data.currency, data.hideValues)}</strong>
                            </li>
                          ))}
                        </ul>
                      </section>
                    )}

                    <section className="fin-panel-card" aria-label="Vencimentos no calendário">
                      <div className="fin-card-head">
                        <h3 className="fin-card-title">
                          {selectedDate ? 'Cobranças do dia' : `Vencimentos em ${monthNameLower}`}
                        </h3>
                        {!readOnly && (
                          <button
                            type="button"
                            className="spec-ghost-btn"
                            onClick={() => handleOpenAdd('subscription')}
                          >
                            <PlusIcon size={12} />
                            <span>Assinatura</span>
                          </button>
                        )}
                      </div>

                      {calendarVisibleOccs.length === 0 ? (
                        <div className="fin-inline-empty">Nenhuma cobrança nesta seleção.</div>
                      ) : (
                        <ul className="fin-flat-list">
                          {calendarVisibleOccs.map((occ) => (
                            <li key={occ.key} className={`fin-flat-row${occ.paid ? ' is-paid' : ''}`}>
                              <FinanceBadge item={occ.item} size="sm" />
                              <button type="button" className="fin-row-body" onClick={() => handleOpenEdit(occ.item, occ)}>
                                <span className="fin-row-title-line">
                                  <span className="fin-row-title">{occ.item.name}</span>
                                  {occ.status === 'overdue' && occ.item.kind !== 'income' && (
                                    <span className="fin-row-tag fin-row-tag--overdue">Vencida</span>
                                  )}
                                </span>
                                <span className="fin-row-sub">
                                  {formatShortDateLabelPt(occ.date, todayIso)} · {getCycleLabel(occ.item.cycle)}
                                </span>
                              </button>
                              <strong className={`fin-row-amount${occ.item.kind === 'income' ? ' fin-pos-text' : ''}`}>
                                {occ.item.kind === 'income' && !data.hideValues ? '+' : ''}
                                {formatDisplayMoney(occ.amountCents, data.currency, data.hideValues)}
                              </strong>
                              {!readOnly && (
                                <button
                                  type="button"
                                  className={`fin-pay-toggle fin-pay-toggle--sm${occ.paid ? ' is-paid' : ''}`}
                                  onClick={() => handleTogglePaid(occ)}
                                  aria-label={`Alternar pago para ${occ.item.name}`}
                                >
                                  <CheckIcon size={12} />
                                </button>
                              )}
                            </li>
                          ))}
                        </ul>
                      )}
                    </section>

                    {radar.ranked.length > 0 && (
                      <section className="fin-panel-card" aria-label="Ranking de assinaturas">
                        <div className="fin-card-head">
                          <h3 className="fin-card-title">Assinaturas mais caras</h3>
                          <span className="fin-card-subtitle">Impacto anual</span>
                        </div>
                        <ul className="fin-flat-list">
                          {radar.ranked.slice(0, 6).map((r) => (
                            <li key={r.item.id} className="fin-flat-row">
                              <FinanceBadge item={r.item} size="sm" />
                              <button type="button" className="fin-compact-body" onClick={() => handleOpenEdit(r.item)}>
                                <span className="fin-compact-title">{r.item.name}</span>
                                <span className="fin-compact-sub">
                                  {formatDisplayMoney(r.monthlyCents, data.currency, data.hideValues)}/mês ·{' '}
                                  {formatDisplayMoney(r.annualCents, data.currency, data.hideValues)}/ano
                                </span>
                              </button>
                              {!readOnly && (
                                <button
                                  type="button"
                                  className="fin-row-action-btn"
                                  title={r.item.active ? 'Pausar assinatura' : 'Reativar'}
                                  onClick={() => handleToggleActive(r.item)}
                                >
                                  {r.item.active ? <PauseIcon size={14} /> : <PlayIcon size={14} />}
                                </button>
                              )}
                            </li>
                          ))}
                        </ul>
                      </section>
                    )}
                  </div>
                </div>

                {!readOnly && (
                  <section className="fin-panel-card fin-subs-quickbar" aria-label="Adicionar serviço popular">
                    <div className="fin-card-head">
                      <div>
                        <h3 className="fin-card-title">Adicionar serviço rápido</h3>
                        <span className="fin-card-subtitle">
                          Escolha uma plataforma com ícone oficial offline ou busque no catálogo completo
                        </span>
                      </div>
                      <button
                        type="button"
                        className="fin-link-btn"
                        onClick={() => handleOpenAdd('subscription', undefined, undefined, '', true)}
                      >
                        Ver todos ({FINANCE_BRANDS.length}) <ChevronRightIcon size={12} />
                      </button>
                    </div>
                    <div className="fin-quick-presets">
                      {SUB_QUICK_PRESET_IDS.map((pid) => {
                        const preset = getFinanceBrand(pid);
                        if (!preset) return null;
                        return (
                          <button
                            key={preset.id}
                            type="button"
                            className="fin-quick-preset-btn"
                            onClick={() => handleOpenAdd('subscription', preset)}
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
                        );
                      })}
                    </div>
                  </section>
                )}

                <section className="fin-panel-card" aria-label="Simulador e gestão de assinaturas">
                  <div className="fin-card-head">
                    <div>
                      <h3 className="fin-card-title">
                        Painel de Assinaturas &amp; Simulador de Corte
                      </h3>
                      <span className="fin-card-subtitle">
                        Marque assinaturas para simular economia mensal e anual sem alterar seus dados reais
                      </span>
                    </div>
                    {simStats.count > 0 && (
                      <button
                        type="button"
                        className="spec-ghost-btn"
                        onClick={() => setSimCutIds(new Set())}
                      >
                        Limpar simulação
                      </button>
                    )}
                  </div>

                  {simStats.count > 0 && (
                    <div className="fin-sim-banner" role="status">
                      <span>
                        Simulando corte de <strong>{simStats.count}</strong> assinatura(s): economia de{' '}
                        <strong>{formatDisplayMoney(simStats.monthlyCents, data.currency, data.hideValues)}/mês</strong>{' '}
                        ({formatDisplayMoney(simStats.annualCents, data.currency, data.hideValues)}/ano)
                      </span>
                      <button
                        type="button"
                        className="fin-link-btn"
                        onClick={() => setSimCutIds(new Set())}
                      >
                        Limpar
                      </button>
                    </div>
                  )}

                  {allSubscriptions.length === 0 ? (
                    <div className="fin-inline-empty">
                      Nenhuma assinatura cadastrada ainda. Use os botões acima para adicionar Apple TV+, Netflix, Spotify ou qualquer serviço.
                    </div>
                  ) : (
                    <div className="fin-subs-grid">
                      {allSubscriptions.map((sub) => {
                        const monthlyCents = getMonthlyEquivalentCents(sub);
                        const annualCents = monthlyCents * 12;
                        const sharePct =
                          sub.active && radar.monthlyTotalCents > 0
                            ? Math.round((monthlyCents / radar.monthlyTotalCents) * 100)
                            : null;
                        const nextDate = sub.active ? getNextOccurrenceDate(sub, todayIso) : null;
                        const accountLabel =
                          (sub.accountId && accountNameMap.get(sub.accountId)) || sub.paymentMethod;
                        const isSimCut = sub.active && simCutIds.has(sub.id);

                        return (
                          <article
                            key={sub.id}
                            className={`fin-sub-card${!sub.active ? ' is-paused' : ''}${isSimCut ? ' is-sim-cut' : ''}`}
                          >
                            <div className="fin-sub-card-head">
                              <FinanceBadge item={sub} size="md" />
                              <div className="fin-compact-body">
                                <span className="fin-compact-title">
                                  {sub.name}
                                  {!sub.active && <span className="fin-row-tag">Pausada</span>}
                                  {isSimCut && <span className="fin-row-tag fin-row-tag--overdue">Simulado</span>}
                                </span>
                                <span className="fin-compact-sub">
                                  {getCycleLabel(sub.cycle)}
                                  {accountLabel ? ` · ${accountLabel}` : ''}
                                </span>
                              </div>
                            </div>

                            <div className="fin-sub-card-metrics">
                              <div>
                                <span className="fin-kpi-label">Mensal</span>
                                <strong>{formatDisplayMoney(monthlyCents, data.currency, data.hideValues)}</strong>
                              </div>
                              <div>
                                <span className="fin-kpi-label">Anual</span>
                                <strong>{formatDisplayMoney(annualCents, data.currency, data.hideValues)}</strong>
                              </div>
                              {sharePct !== null && (
                                <div>
                                  <span className="fin-kpi-label">Peso</span>
                                  <strong>{sharePct}%</strong>
                                </div>
                              )}
                            </div>

                            {nextDate && (
                              <div className="fin-sub-card-next">
                                Próx. cobrança: {formatShortDateLabelPt(nextDate, todayIso)}
                              </div>
                            )}

                            {!readOnly && (
                              <div className="fin-sub-card-actions">
                                {sub.active && (
                                  <button
                                    type="button"
                                    className={`fin-sub-cut-btn${isSimCut ? ' is-active' : ''}`}
                                    aria-pressed={isSimCut}
                                    onClick={() => toggleSimCut(sub.id)}
                                  >
                                    {isSimCut ? 'Em simulação' : 'Simular corte'}
                                  </button>
                                )}
                                <button
                                  type="button"
                                  className="fin-row-action-btn"
                                  aria-label={sub.active ? `Pausar ${sub.name}` : `Reativar ${sub.name}`}
                                  title={sub.active ? 'Pausar assinatura' : 'Reativar'}
                                  onClick={() => handleToggleActive(sub)}
                                >
                                  {sub.active ? <PauseIcon size={14} /> : <PlayIcon size={14} />}
                                </button>
                                <button
                                  type="button"
                                  className="fin-row-action-btn"
                                  aria-label={`Editar ${sub.name}`}
                                  title="Editar assinatura"
                                  onClick={() => handleOpenEdit(sub)}
                                >
                                  <EditIcon size={14} />
                                </button>
                              </div>
                            )}
                          </article>
                        );
                      })}
                    </div>
                  )}
                </section>
              </div>
            )}
          </div>
        )}

        {/* ══════════════ TAB 4: PLANO & METAS ══════════════ */}
        {activeTab === 'plan' && (
          <div className="fin-hub-stack">
            <div className="fin-subnav-bar">
              <SegmentedControl
                options={PLAN_SUB_OPTIONS}
                value={planSubTab}
                onChange={setPlanSubTab}
                ariaLabel="Visões de planejamento e metas"
              />
              <span className="fin-subnav-meta">
                {data.monthlyBudgetCents
                  ? `Teto global ${formatDisplayMoney(data.monthlyBudgetCents, data.currency, data.hideValues)} · `
                  : ''}
                {(data.goals ?? []).length} meta(s)
              </span>
            </div>

            {planSubTab === 'planning' && (
              <FinancesPlanningTab
                data={data}
                monthName={monthNameLower}
                byCategory={summary.byCategory}
                avgByCategory={avgByCategory}
                budgetRuleBreakdown={budgetRuleBreakdown}
                yearlyProjection={yearlyProjection}
                activeInstallments={activeInstallments}
                readOnly={readOnly}
                onSetCategoryBudget={handleSetCategoryBudget}
                onSetBudgetRule={handleSetBudgetRule}
                onSetMonthlyBudget={handleSetMonthlyBudget}
              />
            )}

            {planSubTab === 'goals' && (
              <FinancesGoalsTab
                data={data}
                todayIso={todayIso}
                readOnly={readOnly}
                onSaveGoal={handleSaveGoal}
                onDeleteGoal={handleDeleteGoal}
                onContributeGoal={handleContributeGoal}
                onDeleteGoalEntry={handleDeleteGoalEntry}
              />
            )}
          </div>
        )}
        </div>

        <ModalPresence value={editorDraft}>
          {(draft) => (
            <FinanceItemModal
              draft={draft}
              currency={data.currency}
              accounts={data.accounts ?? []}
              initialPickerOpen={editorPickerOpen}
              onSave={handleSaveDraft}
              onDelete={handleDeleteItem}
              onClose={() => {
                setEditorPickerOpen(false);
                setEditorDraft(null);
              }}
            />
          )}
        </ModalPresence>

        <ModalPresence value={importOpen}>
          {() => (
            <StatementImportModal
              accounts={data.accounts ?? []}
              existingItems={data.items}
              currency={data.currency}
              onImport={handleImportItems}
              onClose={() => setImportOpen(false)}
            />
          )}
        </ModalPresence>
      </div>
    </div>
  );
}
