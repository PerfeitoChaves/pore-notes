import { useState } from 'react';
import {
  FINANCE_SERVICE_PRESETS,
  formatShortDateLabelPt,
  getCategoryMeta,
  getGoalProgress,
  getMonthlyEquivalentCents,
  type AccountsPortfolioSummary,
  type CurrencyCode,
  type FinanceCategory,
  type FinanceItem,
  type FinanceOccurrence,
  type FinanceServicePreset,
  type FinancesData,
  type MonthFinanceSummary,
  type MonthlyTrendPoint,
} from '../../lib/finances';
import type {
  CreditCardInvoice,
  DailyCashflowOverview,
  FinanceInsight,
  FinanceInsightTarget,
  MonthComparison,
} from '../../lib/financesAnalytics';
import { FinanceBadge, FinanceCardArt } from '../FinanceBadge';
import {
  ArrowLeftRightIcon,
  CheckIcon,
  ChevronRightIcon,
  CreditCardIcon,
  PlusIcon,
} from '../Icons';
import { PoreMeter } from '../PoreMeter';
import { SegmentedControl } from '../SegmentedControl';
import {
  CashflowBarsChart,
  CategoryDonutChart,
  DailyCashflowChart,
  formatDisplayMoney,
} from './FinancesCharts';

const QUICK_START_IDS = ['salario', 'appletv', 'netflix', 'spotify', 'chatgpt', 'aluguel', 'cartao'] as const;

const CHART_VIEW_OPTIONS = [
  { value: 'daily' as const, label: 'Fluxo diário' },
  { value: 'trend' as const, label: '6 meses' },
];

function DeltaBadge({
  diffPct,
  label,
  invertGood = false,
}: {
  diffPct: number | null;
  label: string;
  invertGood?: boolean;
}) {
  if (diffPct === null || diffPct === 0) return null;
  const up = diffPct > 0;
  const good = invertGood ? !up : up;
  return (
    <span className={`fin-delta-pill${good ? ' is-good' : ' is-bad'}`}>
      {up ? '▲' : '▼'} {Math.abs(diffPct)}% vs {label}
    </span>
  );
}

export function FinancesOverviewTab({
  data,
  monthName,
  isPastMonth,
  todayIso,
  summary,
  portfolio,
  comparison,
  cashflow,
  trend,
  cardInvoices,
  insights,
  monthOccurrences,
  readOnly,
  onTogglePaid,
  onPayAllOverdue,
  onOpenAdd,
  onOpenEdit,
  onNavigateTab,
  onSelectMonth,
  onFilterLedgerCategory,
  onFilterLedgerStatus,
  onOpenCardInvoice,
}: {
  data: FinancesData;
  monthName: string;
  isPastMonth: boolean;
  todayIso: string;
  summary: MonthFinanceSummary;
  portfolio: AccountsPortfolioSummary;
  comparison: MonthComparison;
  cashflow: DailyCashflowOverview;
  trend: readonly MonthlyTrendPoint[];
  cardInvoices: readonly CreditCardInvoice[];
  insights: readonly FinanceInsight[];
  monthOccurrences: readonly FinanceOccurrence[];
  readOnly: boolean;
  onTogglePaid: (occ: FinanceOccurrence) => void;
  onPayAllOverdue: () => void;
  onOpenAdd: (defaultKind?: 'expense' | 'income' | 'subscription' | 'transfer', preset?: FinanceServicePreset) => void;
  onOpenEdit: (item: FinanceItem, occ?: FinanceOccurrence) => void;
  onNavigateTab: (tab: FinanceInsightTarget) => void;
  onSelectMonth: (year: number, monthIndex0: number) => void;
  onFilterLedgerCategory: (category: FinanceCategory) => void;
  onFilterLedgerStatus: (status: 'overdue') => void;
  onOpenCardInvoice: (accountId: string) => void;
}) {
  const [chartView, setChartView] = useState<'daily' | 'trend'>('daily');

  const cur: CurrencyCode = data.currency;
  const hide = data.hideValues;
  const goals = data.goals ?? [];
  const hasAccounts = portfolio.accounts.length > 0;

  const availableTodayCents = hasAccounts ? portfolio.totalAssetsCents : summary.realizedBalanceCents;
  // The same end the chart below shows, with the cards' invoices already taken out.
  const projectedFreeCents = cashflow.projectedMonthEndFreeCents;

  const pendingBills = monthOccurrences
    .filter((o) => !o.paid && o.item.kind !== 'income' && o.item.kind !== 'transfer')
    .sort((a, b) => a.date.localeCompare(b.date) || b.amountCents - a.amountCents);
  const dueSoon = pendingBills.slice(0, 6);
  const overdueCount = pendingBills.filter((o) => o.status === 'overdue' || o.status === 'today').length;

  const isEmpty = data.items.length === 0 && !hasAccounts && goals.length === 0;

  const activeSubs = data.items
    .filter((it) => it.active && it.kind === 'subscription')
    .sort((a, b) => getMonthlyEquivalentCents(b) - getMonthlyEquivalentCents(a));
  const subsMonthlyCents = activeSubs.reduce((s, it) => s + getMonthlyEquivalentCents(it), 0);

  const incomeReceivedRatio =
    summary.incomeTotalCents > 0
      ? Math.min(100, Math.round((summary.incomeReceivedCents / summary.incomeTotalCents) * 100))
      : 0;
  const expensePaidRatio =
    summary.totalCents > 0
      ? Math.min(100, Math.round((summary.paidCents / summary.totalCents) * 100))
      : 0;

  const budgetRows = Object.entries(data.categoryBudgets ?? {})
    .filter(([, cap]) => typeof cap === 'number' && cap > 0)
    .map(([catId, cap]) => {
      const cat = catId as FinanceCategory;
      const spent = summary.byCategory.find((b) => b.category === cat)?.amountCents ?? 0;
      const pct = Math.round((spent / (cap as number)) * 100);
      return { cat, spent, cap: cap as number, pct };
    })
    .sort((a, b) => b.pct - a.pct)
    .slice(0, 4);

  if (isEmpty) {
    return (
      <section className="fin-welcome-card">
        <div className="fin-welcome-copy">
          <h2 className="fin-welcome-title">
            Seu dinheiro organizado em um só lugar
          </h2>
          <p className="fin-welcome-desc">
            Acompanhe disponível hoje, contas a pagar, sobra livre do mês, cartões, assinaturas e metas em uma visão calma e privada.
          </p>
          {!readOnly && (
            <div className="fin-welcome-actions">
              <button type="button" className="spec-primary-btn" onClick={() => onOpenAdd('income')}>
                <PlusIcon size={14} />
                <span>Cadastrar receita</span>
              </button>
              <button type="button" className="spec-ghost-btn" onClick={() => onOpenAdd('expense')}>
                <PlusIcon size={14} />
                <span>Lançar gasto</span>
              </button>
              <button type="button" className="spec-ghost-btn" onClick={() => onNavigateTab('accounts')}>
                <CreditCardIcon size={14} />
                <span>Criar contas e cartões</span>
              </button>
            </div>
          )}
        </div>

        {!readOnly && (
          <div className="fin-welcome-presets">
            <span className="fin-menu-label">Comece em 1 clique</span>
            <div className="fin-quick-presets">
              {QUICK_START_IDS.map((pid) => {
                const preset = FINANCE_SERVICE_PRESETS.find((p) => p.id === pid);
                if (!preset) return null;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    className="fin-quick-preset-btn"
                    onClick={() => onOpenAdd(preset.kind === 'transfer' ? 'transfer' : preset.kind, preset)}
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
          </div>
        )}
      </section>
    );
  }

  return (
    <div className="fin-hub-stack">
      {/* Row 1: Unified Cash Clarity Block (Disponível hoje · Falta pagar · Sobra livre) */}
      <section className="fin-clarity-panel fin-exec-kpis" aria-label="Indicadores principais do mês">
        <div className="fin-clarity-primary">
          <div className="fin-clarity-cell">
            <span className="fin-kpi-label">{isPastMonth ? 'Saldo no fim do mês' : 'Disponível hoje'}</span>
            <strong className={`fin-clarity-val${availableTodayCents < 0 ? ' is-neg' : ''}`}>
              {formatDisplayMoney(availableTodayCents, cur, hide)}
            </strong>
            <span className="fin-exec-sub">
              {hasAccounts
                ? `Saldo em contas · PL ${formatDisplayMoney(portfolio.netWorthCents, cur, hide)}`
                : 'Recebido − pago no mês'}
            </span>
          </div>

          <div className="fin-clarity-cell">
            <span className="fin-kpi-label">Falta pagar</span>
            <strong className={`fin-clarity-val${summary.overdueCount > 0 ? ' is-neg' : ''}`}>
              {formatDisplayMoney(summary.remainingCents, cur, hide)}
            </strong>
            <span className={`fin-exec-sub${summary.overdueCount > 0 ? ' is-danger' : ''}`}>
              {summary.overdueCount > 0
                ? `${summary.overdueCount} vencida(s)`
                : `${pendingBills.length} conta(s) pendente(s)`}
              {portfolio.totalCreditStatementCents > 0
                ? ` · Faturas ${formatDisplayMoney(portfolio.totalCreditStatementCents, cur, hide)}`
                : ''}
            </span>
          </div>

          <div className="fin-clarity-cell">
            <span className="fin-kpi-label">Sobra livre</span>
            <strong className={`fin-clarity-val${projectedFreeCents < 0 ? ' is-neg' : ' fin-pos-text'}`}>
              {formatDisplayMoney(projectedFreeCents, cur, hide)}
            </strong>
            <span className="fin-exec-sub">
              {cashflow.safeToSpendPerDayCents !== null
                ? `Livre/dia ${formatDisplayMoney(cashflow.safeToSpendPerDayCents, cur, hide)}${
                    summary.savingsRatePercent !== null ? ` · ${summary.savingsRatePercent}% econ.` : ''
                  }`
                : summary.savingsRatePercent !== null
                  ? `Taxa de economia: ${summary.savingsRatePercent}%`
                  : `Resultado previsto de ${monthName}`}
            </span>
          </div>
        </div>

        <div className="fin-clarity-flows">
          <div className="fin-clarity-flow-item">
            <div className="fin-clarity-flow-top">
              <span className="fin-clarity-flow-label">
                Receitas · {monthName}
                <DeltaBadge diffPct={comparison.income.diffPct} label={comparison.prevLabel} />
              </span>
              <strong className="fin-pos-text">
                {hide ? formatDisplayMoney(0, cur, true) : `+${formatDisplayMoney(summary.incomeTotalCents, cur, false)}`}
              </strong>
            </div>
            <div className="fin-budget-track fin-budget-track--thin" aria-hidden="true">
              <div
                className="fin-budget-fill fin-budget-fill--income"
                style={{ width: `${incomeReceivedRatio}%` }}
              />
            </div>
            <span className="fin-exec-sub">
              {formatDisplayMoney(summary.incomeReceivedCents, cur, hide)} recebido
              {summary.incomePendingCents > 0
                ? ` · ${formatDisplayMoney(summary.incomePendingCents, cur, hide)} a receber`
                : ''}
            </span>
          </div>

          <div className="fin-clarity-flow-item">
            <div className="fin-clarity-flow-top">
              <span className="fin-clarity-flow-label">
                Despesas · {monthName}
                <DeltaBadge
                  diffPct={comparison.expense.diffPct}
                  label={comparison.prevLabel}
                  invertGood
                />
              </span>
              <strong>{formatDisplayMoney(summary.totalCents, cur, hide)}</strong>
            </div>
            <div className="fin-budget-track fin-budget-track--thin" aria-hidden="true">
              <div
                className={`fin-budget-fill${summary.overdueCount > 0 ? ' is-over' : ''}`}
                style={{ width: `${expensePaidRatio}%` }}
              />
            </div>
            <span className={`fin-exec-sub${summary.overdueCount > 0 ? ' is-danger' : ''}`}>
              {formatDisplayMoney(summary.paidCents, cur, hide)} pago ·{' '}
              {formatDisplayMoney(summary.remainingCents, cur, hide)} pendente
            </span>
          </div>
        </div>
      </section>

      {/* Row 2: Quiet Inline Alerts */}
      {insights.length > 0 && (
        <div className="fin-insights-strip" aria-label="Alertas e diagnósticos financeiros">
          {insights.slice(0, 3).map((ins) => (
            <button
              key={ins.id}
              type="button"
              className={`fin-insight-row fin-insight-row--${ins.tone}`}
              onClick={() => {
                if (ins.filterStatus === 'overdue') {
                  onFilterLedgerStatus('overdue');
                } else if (ins.filterCategory) {
                  onFilterLedgerCategory(ins.filterCategory);
                } else {
                  onNavigateTab(ins.targetTab);
                }
              }}
            >
              <span className="fin-insight-dot" aria-hidden="true" />
              <span className="fin-insight-inline">
                <strong className="fin-insight-title">{ins.title}</strong>
                <span className="fin-insight-detail">{ins.detail}</span>
              </span>
              {ins.actionLabel && (
                <span className="fin-insight-cta">
                  {ins.actionLabel} <ChevronRightIcon size={12} />
                </span>
              )}
            </button>
          ))}
        </div>
      )}

      {/* Row 3: 2-Column Structured Workspace */}
      <div className="fin-bento-main fin-bento-main--calm">
        <div className="fin-bento-col">
          {/* Actionable bills first */}
          <section className="fin-panel-card" aria-label="Próximos vencimentos">
            <div className="fin-card-head">
              <div>
                <h3 className="fin-card-title">Contas a pagar ({pendingBills.length})</h3>
                <span className="fin-card-subtitle">
                  {pendingBills.length > 0
                    ? `Faltam ${formatDisplayMoney(summary.remainingCents, cur, hide)}`
                    : `Tudo quitado em ${monthName}`}
                </span>
              </div>
              <div className="fin-card-head-actions">
                {!readOnly && overdueCount > 0 && (
                  <button
                    type="button"
                    className="fin-mini-pill-btn"
                    onClick={onPayAllOverdue}
                  >
                    <CheckIcon size={12} />
                    <span>Pagar vencidas</span>
                  </button>
                )}
                <button
                  type="button"
                  className="fin-link-btn"
                  onClick={() => onNavigateTab('calendar')}
                >
                  Calendário <ChevronRightIcon size={12} />
                </button>
              </div>
            </div>

            {dueSoon.length === 0 ? (
              <div className="fin-inline-empty">
                Nenhum vencimento pendente em {monthName}.
              </div>
            ) : (
              <ul className="fin-flat-list">
                {dueSoon.map((occ) => (
                  <li key={occ.key} className="fin-flat-row">
                    <FinanceBadge item={occ.item} size="sm" />
                    <button
                      type="button"
                      className="fin-compact-body"
                      onClick={() => onOpenEdit(occ.item, occ)}
                    >
                      <span className="fin-compact-title">
                        {occ.item.name}
                        {occ.status === 'overdue' && (
                          <span className="fin-row-tag fin-row-tag--overdue">Vencida</span>
                        )}
                        {occ.status === 'today' && (
                          <span className="fin-row-tag fin-row-tag--today">Hoje</span>
                        )}
                      </span>
                      <span className="fin-compact-sub">
                        {formatShortDateLabelPt(occ.date, todayIso)}
                        {occ.installmentTotal ? ` · ${occ.installmentIndex}/${occ.installmentTotal}` : ''}
                      </span>
                    </button>
                    <strong className="fin-compact-val">
                      {formatDisplayMoney(occ.amountCents, cur, hide)}
                    </strong>
                    {!readOnly && (
                      <button
                        type="button"
                        className={`fin-pay-toggle fin-pay-toggle--sm${occ.paid ? ' is-paid' : ''}`}
                        onClick={() => onTogglePaid(occ)}
                        aria-label={`Marcar ${occ.item.name} como paga`}
                      >
                        <CheckIcon size={12} />
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* Unified chart switcher */}
          <section className="fin-panel-card" aria-label="Evolução financeira">
            <div className="fin-card-head">
              <div>
                <h3 className="fin-card-title">Evolução financeira</h3>
                <span className="fin-card-subtitle">
                  {chartView === 'daily'
                    ? `Saldo acumulado dia a dia em ${monthName}`
                    : 'Entradas vs. saídas nos últimos 6 meses'}
                </span>
              </div>
              <div className="fin-card-head-actions">
                <SegmentedControl
                  options={CHART_VIEW_OPTIONS}
                  value={chartView}
                  onChange={setChartView}
                  ariaLabel="Alternar gráfico financeiro"
                />
                <button
                  type="button"
                  className="fin-link-btn"
                  onClick={() => onNavigateTab('ledger')}
                >
                  Extrato <ChevronRightIcon size={12} />
                </button>
              </div>
            </div>

            {chartView === 'daily' ? (
              <DailyCashflowChart
                overview={cashflow}
                currency={cur}
                hideValues={hide}
                monthName={monthName}
              />
            ) : (
              <CashflowBarsChart
                trend={trend}
                currency={cur}
                budgetCents={summary.budgetCents}
                hideValues={hide}
                onSelectMonth={onSelectMonth}
              />
            )}
          </section>
        </div>

        <div className="fin-bento-col">
          {/* Credit Cards & Invoices */}
          <section className="fin-panel-card" aria-label="Cartões de crédito e faturas">
            <div className="fin-card-head">
              <div>
                <h3 className="fin-card-title">Cartões & Faturas</h3>
                <span className="fin-card-subtitle">Ciclo real por fechamento e vencimento</span>
              </div>
              <button
                type="button"
                className="fin-link-btn"
                onClick={() => onNavigateTab('accounts')}
              >
                Gerenciar <ChevronRightIcon size={12} />
              </button>
            </div>

            {cardInvoices.length === 0 ? (
              <div className="fin-inline-empty">
                {hasAccounts
                  ? 'Nenhum cartão de crédito cadastrado.'
                  : 'Cadastre seus cartões para acompanhar faturas e limites.'}
                {!readOnly && (
                  <button
                    type="button"
                    className="fin-link-btn"
                    style={{ marginLeft: 8 }}
                    onClick={() => onNavigateTab('accounts')}
                  >
                    + Adicionar
                  </button>
                )}
              </div>
            ) : (
              <div className="fin-flat-list">
                {cardInvoices.map((inv) => {
                  const limit = inv.account.creditLimitCents ?? 0;
                  const pct = limit > 0 ? Math.round((inv.remainingCents / limit) * 100) : null;
                  const statusLabel =
                    inv.status === 'paid'
                      ? 'Paga'
                      : inv.status === 'overdue'
                        ? 'Vencida'
                        : inv.status === 'closed'
                          ? 'Fechada'
                          : 'Aberta';
                  return (
                    <button
                      key={inv.account.id}
                      type="button"
                      className="fin-mini-card"
                      onClick={() => onOpenCardInvoice(inv.account.id)}
                    >
                      <div className="fin-mini-card-head">
                        <span className="fin-mini-card-name">
                          <FinanceCardArt account={inv.account} variant="mini" />
                          {inv.account.name}
                        </span>
                        <span className={`fin-inv-badge fin-inv-badge--${inv.status}`}>
                          {statusLabel}
                        </span>
                      </div>
                      <div className="fin-mini-card-mid">
                        <strong>{formatDisplayMoney(inv.remainingCents, cur, hide)}</strong>
                        <span className="fin-compact-sub">
                          Fatura {inv.invoiceLabel.split(' ')[0].toLowerCase().slice(0, 3)} · vence{' '}
                          {inv.dueDate.split('-').reverse().slice(0, 2).join('/')}
                        </span>
                      </div>
                      {pct !== null && (
                        <div className="fin-budget-track fin-budget-track--thin">
                          <div
                            className={`fin-budget-fill${pct >= 95 ? ' is-over' : pct >= 75 ? ' is-warn' : ''}`}
                            style={{ width: `${Math.min(100, pct)}%` }}
                          />
                        </div>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </section>

          {/* Combined Category Donut + Focus Budgets */}
          <section className="fin-panel-card" aria-label="Maiores categorias e tetos">
            <div className="fin-card-head">
              <div>
                <h3 className="fin-card-title">Por categoria & Tetos</h3>
                <span className="fin-card-subtitle">Clique em uma fatia para filtrar</span>
              </div>
              <button
                type="button"
                className="fin-link-btn"
                onClick={() => onNavigateTab('planning')}
              >
                Planejar <ChevronRightIcon size={12} />
              </button>
            </div>
            {summary.byCategory.length === 0 ? (
              <div className="fin-inline-empty">Sem gastos registrados neste mês.</div>
            ) : (
              <CategoryDonutChart
                byCategory={summary.byCategory}
                totalCents={summary.totalCents}
                currency={cur}
                hideValues={hide}
                onSelectCategory={onFilterLedgerCategory}
              />
            )}

            {(budgetRows.length > 0 || summary.budgetCents > 0) && (
              <div className="fin-section-divider fin-focus-budgets">
                {summary.budgetCents > 0 && summary.budgetPercent !== null && (
                  <div className="fin-focus-budget-item">
                    <div className="fin-focus-budget-top">
                      <strong>Orçamento global</strong>
                      <span>
                        {summary.budgetPercent}% ({formatDisplayMoney(summary.totalCents, cur, hide)} /{' '}
                        {formatDisplayMoney(summary.budgetCents, cur, hide)})
                      </span>
                    </div>
                    <div className="fin-budget-track fin-budget-track--thin">
                      <div
                        className={`fin-budget-fill${
                          summary.budgetPercent > 100
                            ? ' is-over'
                            : summary.budgetPercent >= 85
                              ? ' is-warn'
                              : ''
                        }`}
                        style={{ width: `${Math.min(100, summary.budgetPercent)}%` }}
                      />
                    </div>
                  </div>
                )}

                {budgetRows.map((row) => {
                  const meta = getCategoryMeta(row.cat);
                  return (
                    <button
                      key={row.cat}
                      type="button"
                      className="fin-focus-budget-item fin-focus-budget-item--btn"
                      onClick={() => onFilterLedgerCategory(row.cat)}
                    >
                      <div className="fin-focus-budget-top">
                        <span className="fin-cat-bar-name">
                          <span className="fin-cat-dot" style={{ background: meta.color }} />
                          {meta.label}
                        </span>
                        <span className={row.pct > 100 ? 'is-neg' : ''}>
                          {row.pct}% · {formatDisplayMoney(row.spent, cur, hide)}
                        </span>
                      </div>
                      <div className="fin-budget-track fin-budget-track--thin">
                        <div
                          className={`fin-budget-fill${row.pct > 100 ? ' is-over' : row.pct >= 85 ? ' is-warn' : ''}`}
                          style={{ width: `${Math.min(100, row.pct)}%` }}
                        />
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </section>

          {/* Combined Subscriptions & Goals */}
          <section className="fin-panel-card" aria-label="Assinaturas e metas">
            <div className="fin-card-head">
              <div>
                <h3 className="fin-card-title">Assinaturas</h3>
                <span className="fin-card-subtitle">
                  {activeSubs.length > 0
                    ? `${activeSubs.length} ativa(s) · ${formatDisplayMoney(subsMonthlyCents, cur, hide)}/mês (${formatDisplayMoney(subsMonthlyCents * 12, cur, hide)}/ano)`
                    : 'Nenhuma assinatura ativa'}
                </span>
              </div>
              <button
                type="button"
                className="fin-link-btn"
                onClick={() => onNavigateTab('calendar')}
              >
                Gerenciar <ChevronRightIcon size={12} />
              </button>
            </div>

            {activeSubs.length > 0 && (
              <div className="fin-subs-icons-row fin-subs-icons-row--left">
                {activeSubs.slice(0, 8).map((sub) => (
                  <button
                    key={sub.id}
                    type="button"
                    className="fin-subs-icon-btn"
                    title={`${sub.name} · ${formatDisplayMoney(getMonthlyEquivalentCents(sub), cur, hide)}/mês`}
                    aria-label={`Editar ${sub.name}`}
                    onClick={() => onOpenEdit(sub)}
                  >
                    <FinanceBadge item={sub} size="sm" />
                  </button>
                ))}
                {activeSubs.length > 8 && (
                  <button
                    type="button"
                    className="fin-subs-more-pill"
                    onClick={() => onNavigateTab('calendar')}
                  >
                    +{activeSubs.length - 8}
                  </button>
                )}
              </div>
            )}

            <div className="fin-section-divider">
              <div className="fin-card-head">
                <h3 className="fin-card-title">Metas & Reservas</h3>
                <button
                  type="button"
                  className="fin-link-btn"
                  onClick={() => onNavigateTab('goals')}
                >
                  Ver metas <ChevronRightIcon size={12} />
                </button>
              </div>
              {goals.length === 0 ? (
                <div className="fin-inline-empty">
                  Crie caixinhas para reserva de emergência, viagens e objetivos.
                </div>
              ) : (
                <div className="fin-flat-list">
                  {goals.slice(0, 3).map((g) => {
                    const prog = getGoalProgress(g, todayIso);
                    return (
                      <button
                        key={g.id}
                        type="button"
                        className="fin-mini-goal-row"
                        onClick={() => onNavigateTab('goals')}
                      >
                        <div className="fin-compact-body">
                          <span className="fin-compact-title">
                            <span>{g.icon || '🎯'}</span> {g.name}
                          </span>
                          <span className="fin-compact-sub">
                            {formatDisplayMoney(g.currentCents, cur, hide)} de{' '}
                            {formatDisplayMoney(g.targetCents, cur, hide)}
                          </span>
                          <PoreMeter
                            done={g.currentCents}
                            total={Math.max(1, g.targetCents)}
                            label={`${prog.percent}% de ${g.name}`}
                          />
                        </div>
                        <strong className="fin-compact-val">{prog.percent}%</strong>
                      </button>
                    );
                  })}
                </div>
              )}

              {summary.transferTotalCents > 0 && (
                <div className="fin-transfer-footnote">
                  <ArrowLeftRightIcon size={12} />
                  <span>
                    {formatDisplayMoney(summary.transferTotalCents, cur, hide)} em transferências no mês
                  </span>
                </div>
              )}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
