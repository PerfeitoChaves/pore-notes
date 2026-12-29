import { useMemo, useState } from 'react';
import {
  EXPENSE_NATURE_META,
  FINANCE_CATEGORIES,
  formatCentsForInput,
  formatMoneyParts,
  formatShortDateLabelPt,
  getCategoryMeta,
  getCycleLabel,
  getItemNature,
  getMonthlyEquivalentCents,
  getNextOccurrenceDate,
  getTagsFromData,
  matchFinanceBrandByName,
  parseMoneyInputToCents,
  type FinanceCategory,
  type FinanceItem,
  type FinanceKind,
  type FinanceOccurrence,
  type FinancesData,
} from '../../lib/finances';
import { FinanceBadge } from '../FinanceBadge';
import {
  CheckIcon,
  CloseIcon,
  CopyIcon,
  DownloadIcon,
  EditIcon,
  PlusIcon,
  SearchIcon,
  UploadIcon,
} from '../Icons';
import { SegmentedControl } from '../SegmentedControl';
import { formatDisplayMoney } from './FinancesCharts';

export type LedgerMode = 'month' | 'catalog';
export type LedgerKindFilter = 'all' | FinanceKind;
export type LedgerStatusFilter = 'all' | 'paid' | 'pending' | 'overdue';
type LedgerSort = 'date' | 'amount' | 'category';
type CatalogSort = 'name' | 'amount' | 'monthly' | 'category';
type QuickAddKind = 'expense' | 'subscription' | 'income';

const MODE_OPTIONS = [
  { value: 'month' as const, label: 'Extrato do mês' },
  { value: 'catalog' as const, label: 'Todos / Recorrentes' },
];

export function FinancesLedgerTab({
  data,
  monthName,
  todayIso,
  monthOccurrences,
  readOnly,
  kindFilter,
  statusFilter,
  categoryFilter,
  accountFilter,
  tagFilter,
  onChangeKindFilter,
  onChangeStatusFilter,
  onChangeCategoryFilter,
  onChangeAccountFilter,
  onChangeTagFilter,
  onTogglePaid,
  onPayAllOverdue,
  onOverrideOccurrenceAmount,
  onToggleActive,
  onDuplicate,
  onOpenEdit,
  onOpenAdd,
  onQuickAdd,
  onOpenImport,
  onExportCsv,
}: {
  data: FinancesData;
  monthName: string;
  todayIso: string;
  monthOccurrences: readonly FinanceOccurrence[];
  readOnly: boolean;
  kindFilter: LedgerKindFilter;
  statusFilter: LedgerStatusFilter;
  categoryFilter: FinanceCategory | 'all';
  accountFilter: string | 'all';
  tagFilter: string | 'all';
  onChangeKindFilter: (v: LedgerKindFilter) => void;
  onChangeStatusFilter: (v: LedgerStatusFilter) => void;
  onChangeCategoryFilter: (v: FinanceCategory | 'all') => void;
  onChangeAccountFilter: (v: string | 'all') => void;
  onChangeTagFilter: (v: string | 'all') => void;
  onTogglePaid: (occ: FinanceOccurrence) => void;
  onPayAllOverdue: () => void;
  onOverrideOccurrenceAmount: (itemId: string, dateIso: string, cents: number | null) => void;
  onToggleActive: (item: FinanceItem) => void;
  onDuplicate: (item: FinanceItem) => void;
  onOpenEdit: (item: FinanceItem, occ?: FinanceOccurrence) => void;
  onOpenAdd: (defaultKind?: FinanceKind) => void;
  onQuickAdd?: (input: {
    name: string;
    amountCents: number;
    kind: QuickAddKind;
    accountId?: string;
  }) => void;
  onOpenImport: () => void;
  onExportCsv: () => void;
}) {
  const [mode, setMode] = useState<LedgerMode>('month');
  const [query, setQuery] = useState('');
  const [sortMode, setSortMode] = useState<LedgerSort>('date');
  const [catalogSort, setCatalogSort] = useState<CatalogSort>('name');
  const [inlineEditKey, setInlineEditKey] = useState<string | null>(null);
  const [inlineAmountText, setInlineAmountText] = useState('');
  const [quickName, setQuickName] = useState('');
  const [quickAmount, setQuickAmount] = useState('');
  const [quickKind, setQuickKind] = useState<QuickAddKind>('expense');
  const [quickKindTouched, setQuickKindTouched] = useState(false);
  const [quickAccountId, setQuickAccountId] = useState('');

  const quickBrand = useMemo(() => matchFinanceBrandByName(quickName), [quickName]);
  const quickAmountCents = useMemo(() => parseMoneyInputToCents(quickAmount), [quickAmount]);

  const cur = data.currency;
  const hide = data.hideValues;
  const activeAccounts = useMemo(
    () => (data.accounts ?? []).filter((a) => !a.archived),
    [data.accounts],
  );
  const accountNameMap = useMemo(
    () => new Map((data.accounts ?? []).map((a) => [a.id, a.name])),
    [data.accounts],
  );
  const allTags = useMemo(() => getTagsFromData(data), [data]);
  const usedCategories = useMemo(() => {
    const set = new Set<FinanceCategory>();
    for (const it of data.items) set.add(it.category);
    return FINANCE_CATEGORIES.filter((c) => set.has(c.id));
  }, [data.items]);

  const filteredOccs = useMemo(() => {
    const q = query.trim().toLowerCase();
    let list = monthOccurrences;
    if (kindFilter !== 'all') list = list.filter((o) => o.item.kind === kindFilter);
    if (statusFilter === 'paid') list = list.filter((o) => o.paid);
    else if (statusFilter === 'pending') list = list.filter((o) => !o.paid);
    else if (statusFilter === 'overdue') list = list.filter((o) => !o.paid && o.status === 'overdue');
    if (categoryFilter !== 'all') list = list.filter((o) => o.item.category === categoryFilter);
    if (accountFilter !== 'all') {
      list = list.filter(
        (o) => o.item.accountId === accountFilter || o.item.toAccountId === accountFilter,
      );
    }
    if (tagFilter !== 'all') {
      list = list.filter((o) => (o.item.tags ?? []).includes(tagFilter));
    }
    if (q) {
      list = list.filter((o) => {
        const acc = o.item.accountId ? accountNameMap.get(o.item.accountId) ?? '' : '';
        const toAcc = o.item.toAccountId ? accountNameMap.get(o.item.toAccountId) ?? '' : '';
        const hay = `${o.item.name} ${getCategoryMeta(o.item.category).label} ${acc} ${toAcc} ${(o.item.tags ?? []).join(' ')} ${o.item.paymentMethod ?? ''} ${o.item.notes ?? ''}`.toLowerCase();
        return hay.includes(q);
      });
    }

    const sorted = [...list];
    if (sortMode === 'amount') {
      sorted.sort((a, b) => b.amountCents - a.amountCents || b.date.localeCompare(a.date));
    } else if (sortMode === 'category') {
      sorted.sort(
        (a, b) =>
          getCategoryMeta(a.item.category).label.localeCompare(
            getCategoryMeta(b.item.category).label,
            'pt-BR',
          ) || b.date.localeCompare(a.date),
      );
    } else {
      sorted.sort((a, b) => b.date.localeCompare(a.date) || b.amountCents - a.amountCents);
    }
    return sorted;
  }, [
    monthOccurrences,
    kindFilter,
    statusFilter,
    categoryFilter,
    accountFilter,
    tagFilter,
    query,
    sortMode,
    accountNameMap,
  ]);

  const filteredTotals = useMemo(() => {
    let income = 0;
    let expense = 0;
    let transfers = 0;
    let overdueCount = 0;
    for (const o of filteredOccs) {
      if (o.item.kind === 'income') income += o.amountCents;
      else if (o.item.kind === 'transfer') transfers += o.amountCents;
      else {
        expense += o.amountCents;
        if (!o.paid && o.status === 'overdue') overdueCount += 1;
      }
    }
    return { income, expense, transfers, net: income - expense, overdueCount };
  }, [filteredOccs]);

  const groupedByDate = useMemo(() => {
    if (sortMode !== 'date') return null;
    const groups: { date: string; occs: FinanceOccurrence[]; dayNet: number }[] = [];
    const map = new Map<string, { date: string; occs: FinanceOccurrence[]; dayNet: number }>();
    for (const o of filteredOccs) {
      let g = map.get(o.date);
      if (!g) {
        g = { date: o.date, occs: [], dayNet: 0 };
        map.set(o.date, g);
        groups.push(g);
      }
      g.occs.push(o);
      if (o.item.kind === 'income') g.dayNet += o.amountCents;
      else if (o.item.kind !== 'transfer') g.dayNet -= o.amountCents;
    }
    return groups;
  }, [filteredOccs, sortMode]);

  const catalogItems = useMemo(() => {
    const q = query.trim().toLowerCase();
    let list = data.items;
    if (kindFilter !== 'all') list = list.filter((it) => it.kind === kindFilter);
    if (categoryFilter !== 'all') list = list.filter((it) => it.category === categoryFilter);
    if (accountFilter !== 'all') {
      list = list.filter((it) => it.accountId === accountFilter || it.toAccountId === accountFilter);
    }
    if (tagFilter !== 'all') list = list.filter((it) => (it.tags ?? []).includes(tagFilter));
    if (q) {
      list = list.filter((it) => {
        const acc = it.accountId ? accountNameMap.get(it.accountId) ?? '' : '';
        const toAcc = it.toAccountId ? accountNameMap.get(it.toAccountId) ?? '' : '';
        const hay = `${it.name} ${getCategoryMeta(it.category).label} ${acc} ${toAcc} ${(it.tags ?? []).join(' ')} ${it.paymentMethod ?? ''} ${it.notes ?? ''}`.toLowerCase();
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
        getCategoryMeta(a.category).label.localeCompare(getCategoryMeta(b.category).label, 'pt-BR'),
      );
    } else {
      sorted.sort((a, b) => {
        if (a.active !== b.active) return Number(b.active) - Number(a.active);
        return a.name.localeCompare(b.name, 'pt-BR');
      });
    }
    return sorted;
  }, [data.items, kindFilter, categoryFilter, accountFilter, tagFilter, query, catalogSort, accountNameMap]);

  const hasActiveFilters =
    kindFilter !== 'all' ||
    statusFilter !== 'all' ||
    categoryFilter !== 'all' ||
    accountFilter !== 'all' ||
    tagFilter !== 'all' ||
    query.trim().length > 0;

  const clearFilters = () => {
    onChangeKindFilter('all');
    onChangeStatusFilter('all');
    onChangeCategoryFilter('all');
    onChangeAccountFilter('all');
    onChangeTagFilter('all');
    setQuery('');
  };

  const renderOccurrenceRow = (occ: FinanceOccurrence) => {
    const parts = formatMoneyParts(occ.amountCents, cur);
    const isInc = occ.item.kind === 'income';
    const isTrans = occ.item.kind === 'transfer';
    const fromAcc = (occ.item.accountId && accountNameMap.get(occ.item.accountId)) || occ.item.paymentMethod;
    const toAcc = occ.item.toAccountId ? accountNameMap.get(occ.item.toAccountId) : undefined;
    const accLabel = isTrans && toAcc ? `${fromAcc || 'Conta'} → ${toAcc}` : fromAcc;
    const natMeta =
      !isInc && !isTrans
        ? EXPENSE_NATURE_META.find((m) => m.id === getItemNature(occ.item))
        : undefined;
    const cycleLabel = occ.installmentTotal
      ? `Parcela ${occ.installmentIndex}/${occ.installmentTotal}`
      : getCycleLabel(occ.item.cycle);
    const isEditingAmount = inlineEditKey === occ.key;

    return (
      <li
        key={occ.key}
        className={`fin-row${occ.paid ? ' is-paid' : ''}${isInc ? ' is-income' : ''}${isTrans ? ' is-transfer' : ''}`}
      >
        <FinanceBadge item={occ.item} size="md" />
        <button
          type="button"
          className="fin-row-body"
          onClick={() => onOpenEdit(occ.item, occ)}
        >
          <span className="fin-row-title-line">
            <span className="fin-row-title">{occ.item.name}</span>
            {isInc && <span className="fin-row-tag fin-row-tag--income">Receita</span>}
            {isTrans && <span className="fin-row-tag fin-row-tag--transfer">Transf.</span>}
            {occ.installmentTotal && (
              <span className="fin-row-tag">
                {occ.installmentIndex}/{occ.installmentTotal}
              </span>
            )}
            {occ.overridden && (
              <span className="fin-row-tag fin-row-tag--override" title="Valor ajustado apenas neste mês">
                Ajustado
              </span>
            )}
            {!isInc && !isTrans && occ.status === 'overdue' && (
              <span className="fin-row-tag fin-row-tag--overdue">Vencida</span>
            )}
            {occ.status === 'today' && (
              <span className="fin-row-tag fin-row-tag--today">Hoje</span>
            )}
          </span>
          <span className="fin-row-sub">
            {sortMode !== 'date' && `${formatShortDateLabelPt(occ.date, todayIso)} · `}
            {getCategoryMeta(occ.item.category).label} · {cycleLabel}
            {accLabel ? ` · ${accLabel}` : ''}
            {natMeta ? ` · ${natMeta.shortLabel}` : ''}
            {occ.item.tags?.map((t) => (
              <span key={t} className="fin-inline-tag">#{t}</span>
            ))}
          </span>
        </button>

        <div className="fin-row-right">
          {isEditingAmount && !readOnly ? (
            <form
              className="fin-inline-override-form"
              onSubmit={(e) => {
                e.preventDefault();
                const cents = parseMoneyInputToCents(inlineAmountText);
                if (cents > 0) {
                  onOverrideOccurrenceAmount(occ.item.id, occ.date, cents);
                }
                setInlineEditKey(null);
              }}
            >
              <input
                type="text"
                inputMode="decimal"
                className="fin-input fin-input--compact"
                aria-label={`Novo valor para ${occ.item.name} neste mês`}
                autoFocus
                value={inlineAmountText}
                onChange={(e) => setInlineAmountText(e.target.value)}
              />
              <button type="submit" className="spec-primary-btn fin-btn-xs" title="Aplicar só neste mês">
                <CheckIcon size={12} />
              </button>
              <button
                type="button"
                className="icon-btn"
                onClick={() => setInlineEditKey(null)}
                aria-label="Cancelar ajuste"
              >
                <CloseIcon size={12} />
              </button>
            </form>
          ) : (
            <button
              type="button"
              className={`fin-row-amount-btn${isInc ? ' fin-pos-text' : isTrans ? ' fin-trans-text' : ''}`}
              disabled={readOnly}
              title={readOnly ? undefined : 'Clique para ajustar o valor apenas nesta data'}
              onClick={() => {
                if (readOnly) return;
                setInlineEditKey(occ.key);
                setInlineAmountText(formatCentsForInput(occ.amountCents, cur));
              }}
            >
              {hide ? (
                <span>{formatDisplayMoney(0, cur, true)}</span>
              ) : (
                <>
                  {isInc ? '+' : isTrans ? '⇄ ' : ''}
                  {parts.symbol}
                  {cur === 'USD' ? '' : ' '}
                  {parts.whole}
                  <span className="fin-row-amount-dec">{parts.decimal}</span>
                </>
              )}
            </button>
          )}

          {!readOnly && (
            <button
              type="button"
              className={`fin-pay-toggle${occ.paid ? ' is-paid' : ''}`}
              onClick={() => onTogglePaid(occ)}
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
            >
              <CheckIcon size={14} />
            </button>
          )}
        </div>
      </li>
    );
  };

  return (
    <div className="fin-hub-stack">
      {/* 1-line Quick Entry bar with live brand icon auto-detection */}
      {!readOnly && onQuickAdd && (
        <form
          className="fin-quick-add-bar"
          aria-label="Lançamento rápido"
          onSubmit={(e) => {
            e.preventDefault();
            const trimmed = quickName.trim();
            if (!trimmed || quickAmountCents <= 0) return;
            onQuickAdd({
              name: trimmed,
              amountCents: quickAmountCents,
              kind: quickKind,
              accountId: quickAccountId || undefined,
            });
            setQuickName('');
            setQuickAmount('');
            setQuickKind('expense');
            setQuickKindTouched(false);
          }}
        >
          <FinanceBadge
            item={{
              name: quickName || 'Novo',
              category:
                quickBrand?.category ??
                (quickKind === 'subscription'
                  ? 'streaming'
                  : quickKind === 'income'
                    ? 'salario'
                    : 'outros'),
              icon: quickBrand?.id,
              color: quickBrand?.color,
            }}
            size="sm"
          />
          <input
            type="text"
            className="fin-input fin-quick-add-name"
            aria-label="Descrição do lançamento rápido"
            placeholder="Lançamento rápido… Ex.: Apple TV+, iFood, Uber, Salário"
            maxLength={80}
            value={quickName}
            onChange={(e) => {
              const nextName = e.target.value;
              setQuickName(nextName);
              if (!quickKindTouched) {
                const match = matchFinanceBrandByName(nextName);
                if (match && (match.kind === 'expense' || match.kind === 'subscription' || match.kind === 'income')) {
                  setQuickKind(match.kind);
                }
              }
            }}
          />
          <input
            type="text"
            inputMode="decimal"
            className="fin-input fin-quick-add-amount"
            aria-label="Valor do lançamento rápido"
            placeholder="0,00"
            value={quickAmount}
            onChange={(e) => setQuickAmount(e.target.value)}
          />
          <select
            className="fin-select fin-quick-add-kind"
            aria-label="Tipo do lançamento rápido"
            value={quickKind}
            onChange={(e) => {
              setQuickKind(e.target.value as QuickAddKind);
              setQuickKindTouched(true);
            }}
          >
            <option value="expense">Gasto</option>
            <option value="subscription">Assinatura</option>
            <option value="income">Receita</option>
          </select>
          {activeAccounts.length > 0 && (
            <select
              className="fin-select fin-quick-add-acc"
              aria-label="Conta do lançamento rápido"
              value={quickAccountId}
              onChange={(e) => setQuickAccountId(e.target.value)}
            >
              <option value="">Sem conta</option>
              {activeAccounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          )}
          <button
            type="submit"
            className="spec-primary-btn fin-quick-add-submit"
            disabled={!quickName.trim() || quickAmountCents <= 0}
          >
            <PlusIcon size={14} />
            <span>Lançar</span>
          </button>
        </form>
      )}

      {/* Filtered totals summary strip */}
      {mode === 'month' && (
        <div className="fin-metric-strip" aria-label="Resumo do extrato filtrado">
          <div className="fin-metric-cell">
            <span className="fin-kpi-label">Entradas</span>
            <span className="fin-kpi-value fin-pos-text">
              {hide ? formatDisplayMoney(0, cur, true) : `+${formatDisplayMoney(filteredTotals.income, cur, false)}`}
            </span>
          </div>
          <div className="fin-metric-cell">
            <span className="fin-kpi-label">Saídas</span>
            <span className="fin-kpi-value">
              {formatDisplayMoney(filteredTotals.expense, cur, hide)}
            </span>
          </div>
          <div className="fin-metric-cell">
            <span className="fin-kpi-label">Saldo do filtro</span>
            <span className={`fin-kpi-value${filteredTotals.net < 0 ? ' is-neg' : filteredTotals.net > 0 ? ' fin-pos-text' : ''}`}>
              {filteredTotals.net > 0 && !hide ? '+' : ''}
              {formatDisplayMoney(filteredTotals.net, cur, hide)}
            </span>
          </div>
          <div className="fin-metric-cell">
            <span className="fin-kpi-label">Transferências</span>
            <span className="fin-kpi-value fin-trans-text">
              {formatDisplayMoney(filteredTotals.transfers, cur, hide)}
            </span>
            <span className="fin-kpi-sub">{filteredOccs.length} movimentação(ões)</span>
          </div>
        </div>
      )}

      <section className="fin-panel-card" aria-label="Extrato e lançamentos">
        <div className="fin-ledger-head">
          <SegmentedControl
            options={MODE_OPTIONS}
            value={mode}
            onChange={setMode}
            ariaLabel="Modo do extrato"
          />

          <div className="fin-sort-controls">
            {!readOnly && mode === 'month' && filteredTotals.overdueCount > 0 && (
              <button type="button" className="fin-mini-pill-btn" onClick={onPayAllOverdue}>
                <CheckIcon size={12} />
                <span>Pagar {filteredTotals.overdueCount} vencida(s)</span>
              </button>
            )}
            {!readOnly && (
              <button type="button" className="spec-ghost-btn" onClick={onOpenImport}>
                <UploadIcon size={14} />
                <span>Importar</span>
              </button>
            )}
            <button type="button" className="spec-ghost-btn" onClick={onExportCsv}>
              <DownloadIcon size={14} />
              <span>CSV</span>
            </button>
          </div>
        </div>

        {/* Search & multi-filter toolbar */}
        <div className="fin-catalog-bar">
          <div className="kanban-search-box fin-catalog-search">
            <SearchIcon size={14} />
            <input
              type="text"
              placeholder="Buscar nome, categoria, conta, #tag ou observação…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              aria-label="Buscar nos lançamentos financeiros"
            />
          </div>

          <div className="fin-sort-controls">
            <select
              className="fin-select"
              aria-label="Filtrar por tipo"
              value={kindFilter}
              onChange={(e) => onChangeKindFilter(e.target.value as LedgerKindFilter)}
            >
              <option value="all">Todos os tipos</option>
              <option value="expense">Gastos</option>
              <option value="subscription">Assinaturas</option>
              <option value="income">Receitas</option>
              <option value="transfer">Transferências</option>
            </select>

            {mode === 'month' && (
              <select
                className="fin-select"
                aria-label="Filtrar por status"
                value={statusFilter}
                onChange={(e) => onChangeStatusFilter(e.target.value as LedgerStatusFilter)}
              >
                <option value="all">Todos status</option>
                <option value="paid">Pagos / recebidos</option>
                <option value="pending">Pendentes</option>
                <option value="overdue">Vencidos</option>
              </select>
            )}

            {activeAccounts.length > 0 && (
              <select
                className="fin-select"
                aria-label="Filtrar por conta"
                value={accountFilter}
                onChange={(e) => onChangeAccountFilter(e.target.value)}
              >
                <option value="all">Todas contas</option>
                {activeAccounts.map((acc) => (
                  <option key={acc.id} value={acc.id}>
                    {acc.name}
                  </option>
                ))}
              </select>
            )}

            {mode === 'month' ? (
              <select
                className="fin-select"
                aria-label="Ordenar extrato"
                value={sortMode}
                onChange={(e) => setSortMode(e.target.value as LedgerSort)}
              >
                <option value="date">Agrupar por dia</option>
                <option value="amount">Maior valor</option>
                <option value="category">Categoria</option>
              </select>
            ) : (
              <select
                className="fin-select"
                aria-label="Ordenar catálogo"
                value={catalogSort}
                onChange={(e) => setCatalogSort(e.target.value as CatalogSort)}
              >
                <option value="name">Por nome</option>
                <option value="amount">Maior valor</option>
                <option value="monthly">Impacto mensal</option>
                <option value="category">Categoria</option>
              </select>
            )}

            {hasActiveFilters && (
              <button type="button" className="fin-link-btn" onClick={clearFilters}>
                Limpar filtros
              </button>
            )}
          </div>
        </div>

        {/* Category & Tag filter chips */}
        {(usedCategories.length > 1 || allTags.length > 0) && (
          <div className="fin-cat-strip" role="group" aria-label="Filtrar por categoria e tags">
            <button
              type="button"
              className={`fin-cat-chip${categoryFilter === 'all' && tagFilter === 'all' ? ' is-active' : ''}`}
              onClick={() => {
                onChangeCategoryFilter('all');
                onChangeTagFilter('all');
              }}
            >
              Todas
            </button>
            {usedCategories.map((cat) => (
              <button
                key={cat.id}
                type="button"
                className={`fin-cat-chip${categoryFilter === cat.id ? ' is-active' : ''}`}
                onClick={() =>
                  onChangeCategoryFilter(categoryFilter === cat.id ? 'all' : cat.id)
                }
              >
                <span className="fin-cat-dot" style={{ background: cat.color }} aria-hidden="true" />
                <span>{cat.label}</span>
              </button>
            ))}
            {allTags.map((tag) => (
              <button
                key={`tag-${tag}`}
                type="button"
                className={`fin-cat-chip fin-cat-chip--tag${tagFilter === tag ? ' is-active' : ''}`}
                onClick={() => onChangeTagFilter(tagFilter === tag ? 'all' : tag)}
              >
                #{tag}
              </button>
            ))}
          </div>
        )}

        {/* List content */}
        {mode === 'month' ? (
          filteredOccs.length === 0 ? (
            <div className="fin-empty-box">
              <p className="fin-empty-title">
                {monthOccurrences.length === 0
                  ? `Nenhuma movimentação em ${monthName}`
                  : 'Nenhum lançamento encontrado para os filtros'}
              </p>
              {!readOnly && (
                <div className="fin-sort-controls">
                  <button type="button" className="spec-primary-btn" onClick={() => onOpenAdd('expense')}>
                    <PlusIcon size={14} />
                    <span>Novo lançamento</span>
                  </button>
                  <button type="button" className="spec-ghost-btn" onClick={onOpenImport}>
                    <UploadIcon size={14} />
                    <span>Importar CSV / OFX</span>
                  </button>
                </div>
              )}
            </div>
          ) : groupedByDate ? (
            <div className="fin-day-groups">
              {groupedByDate.map((g) => (
                <div key={g.date} className="fin-day-group">
                  <div className="fin-day-group-head">
                    <strong>{formatShortDateLabelPt(g.date, todayIso)}</strong>
                    <span className={g.dayNet > 0 ? 'fin-pos-text' : g.dayNet < 0 ? 'fin-muted-val' : ''}>
                      {g.dayNet !== 0 && !hide ? (g.dayNet > 0 ? '+' : '') : ''}
                      {formatDisplayMoney(g.dayNet, cur, hide)}
                    </span>
                  </div>
                  <ul className="fin-list">{g.occs.map(renderOccurrenceRow)}</ul>
                </div>
              ))}
            </div>
          ) : (
            <ul className="fin-list">{filteredOccs.map(renderOccurrenceRow)}</ul>
          )
        ) : catalogItems.length === 0 ? (
          <div className="fin-empty-box">
            <p className="fin-empty-title">Nenhum item encontrado no catálogo</p>
          </div>
        ) : (
          <ul className="fin-list">
            {catalogItems.map((item) => {
              const parts = formatMoneyParts(item.amountCents, cur);
              const nextDate = getNextOccurrenceDate(item, todayIso);
              const isInc = item.kind === 'income';
              const isTrans = item.kind === 'transfer';
              const fromAcc = (item.accountId && accountNameMap.get(item.accountId)) || item.paymentMethod;
              const toAcc = item.toAccountId ? accountNameMap.get(item.toAccountId) : undefined;
              const accLabel = isTrans && toAcc ? `${fromAcc || 'Conta'} → ${toAcc}` : fromAcc;
              const cycleText = item.installments ? `${item.installments}x parcelado` : getCycleLabel(item.cycle);
              const monthlyEq = getMonthlyEquivalentCents(item);
              const showMonthlyEq =
                item.active && !isTrans && !item.installments && item.cycle !== 'monthly' && item.cycle !== 'once' && monthlyEq > 0;

              return (
                <li
                  key={item.id}
                  className={`fin-row${!item.active ? ' is-paused' : ''}${isInc ? ' is-income' : ''}${isTrans ? ' is-transfer' : ''}`}
                >
                  <FinanceBadge item={item} size="md" />
                  <button
                    type="button"
                    className="fin-row-body"
                    onClick={() => onOpenEdit(item)}
                  >
                    <span className="fin-row-title-line">
                      <span className="fin-row-title">{item.name}</span>
                      {isInc && <span className="fin-row-tag fin-row-tag--income">Receita</span>}
                      {isTrans && <span className="fin-row-tag fin-row-tag--transfer">Transf.</span>}
                      {item.installments && <span className="fin-row-tag">{item.installments}x</span>}
                      {!item.active && <span className="fin-row-tag">Pausada</span>}
                    </span>
                    <span className="fin-row-sub">
                      {cycleText} · {getCategoryMeta(item.category).label}
                      {nextDate ? ` · Próxima: ${formatShortDateLabelPt(nextDate, todayIso)}` : ''}
                      {accLabel ? ` · ${accLabel}` : ''}
                      {item.tags?.map((t) => (
                        <span key={t} className="fin-inline-tag">#{t}</span>
                      ))}
                    </span>
                  </button>

                  <div className="fin-row-right">
                    <div className="fin-row-amount-col">
                      <span className={`fin-row-amount${isInc ? ' fin-pos-text' : isTrans ? ' fin-trans-text' : ''}`}>
                        {hide ? (
                          formatDisplayMoney(0, cur, true)
                        ) : (
                          <>
                            {isInc ? '+' : isTrans ? '⇄ ' : ''}
                            {parts.symbol}
                            {cur === 'USD' ? '' : ' '}
                            {parts.whole}
                            <span className="fin-row-amount-dec">{parts.decimal}</span>
                          </>
                        )}
                      </span>
                      {showMonthlyEq && (
                        <span className="fin-row-equiv">
                          equiv. {formatDisplayMoney(monthlyEq, cur, hide)}/mês
                        </span>
                      )}
                    </div>

                    {!readOnly && (
                      <>
                        <button
                          type="button"
                          className={`fin-status-pill${item.active ? ' is-active' : ''}`}
                          onClick={() => onToggleActive(item)}
                        >
                          {item.active ? 'Ativa' : 'Pausada'}
                        </button>
                        <button
                          type="button"
                          className="fin-row-action-btn"
                          onClick={() => onDuplicate(item)}
                          aria-label={`Duplicar ${item.name}`}
                          title="Duplicar"
                        >
                          <CopyIcon size={14} />
                        </button>
                        <button
                          type="button"
                          className="fin-row-action-btn"
                          onClick={() => onOpenEdit(item)}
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
    </div>
  );
}
