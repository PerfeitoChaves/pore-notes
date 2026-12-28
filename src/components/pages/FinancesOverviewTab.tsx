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
  SparklesIcon,
} from '../Icons';
import {
  CashflowBarsChart,
  CategoryDonutChart,
  DailyCashflowChart,
  GoalProgressRing,
  formatDisplayMoney,
} from './FinancesCharts';

const QUICK_START_IDS = ['salario', 'appletv', 'netflix', 'spotify', 'chatgpt', 'aluguel', 'cartao'] as const;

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
  const cur: CurrencyCode = data.currency;
  const hide = data.hideValues;
  const goals = data.goals ?? [];
  const hasAccounts = portfolio.accounts.length > 0;

  const primaryBalance = hasAccounts ? portfolio.totalAssetsCents : summary.netBalanceCents;
  const pendingBills = monthOccurrences
    .filter((o) => !o.paid && o.item.kind !== 'income' && o.item.kind !== 'transfer')
    .sort((a, b) => a.date.localeCompare(b.date) || b.amountCents - a.amountCents);
  const dueSoon = pendingBills.slice(0, 6);
  const overdueCount = pendingBills.filter((o) => o.status === 'overdue' || o.status === 'today').length;

  const isEmpty =
    data.items.length === 0 && !hasAccounts && goals.length === 0;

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
          <span className="fin-welcome-eyebrow">
            <SparklesIcon size={14} /> Central Financeira Pore
          </span>
          <h2 className="fin-welcome-title">
            Seu dinheiro organizado em um só lugar — privado e sincronizado
          </h2>
          <p className="fin-welcome-desc">
            Acompanhe receitas, gastos diários, faturas de cartão com fechamento real, orçamentos 50/30/20, projeção de 12 meses e metas com histórico de aportes.
          </p>
          {!readOnly && (
            <div className="fin-welcome-actions">
              <button type="button" className="spec-primary-btn" onClick={() => onOpenAdd('income')}>
                <PlusIcon size={14} />
                <span>Cadastrar salário / receita</span>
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
      {/* Row 1: Executive 4-card KPI Hero */}
      <div className="fin-exec-kpis" aria-label="Indicadores principais do mês">
        <article className="fin-exec-card fin-exec-card--primary">
          <div className="fin-exec-card-top">
            <span className="fin-kpi-label">
              {hasAccounts ? 'Saldo em contas' : `Resultado de ${monthName}`}
            </span>
            {hasAccounts && (
              <span className="fin-kpi-chip">
                PL {formatDisplayMoney(portfolio.netWorthCents, cur, hide)}
              </span>
            )}
          </div>
          <div className={`fin-exec-value${primaryBalance < 0 ? ' is-neg' : ''}`}>
            {formatDisplayMoney(primaryBalance, cur, hide)}
          </div>
          <div className="fin-exec-sub">
            {hasAccounts ? (
              <>
                Faturas: <strong>{formatDisplayMoney(portfolio.totalCreditStatementCents, cur, hide)}</strong>
              </>
            ) : (
              <>
                {summary.savingsRatePercent !== null
                  ? `Taxa de economia: ${summary.savingsRatePercent}%`
                  : 'Entradas − despesas do mês'}
              </>
            )}
          </div>
        </article>

        <article className="fin-exec-card">
          <div className="fin-exec-card-top">
            <span className="fin-kpi-label">Receitas · {monthName}</span>
            <DeltaBadge diffPct={comparison.income.diffPct} label={comparison.prevLabel} />
          </div>
          <div className="fin-exec-value fin-pos-text">
            {hide ? formatDisplayMoney(0, cur, true) : `+${formatDisplayMoney(summary.incomeTotalCents, cur, false)}`}
          </div>
          <div className="fin-exec-meter-wrap">
            <div className="fin-budget-track" aria-hidden="true">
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
        </article>

        <article className="fin-exec-card">
          <div className="fin-exec-card-top">
            <span className="fin-kpi-label">Despesas · {monthName}</span>
            <DeltaBadge
              diffPct={comparison.expense.diffPct}
              label={comparison.prevLabel}
              invertGood
            />
          </div>
          <div className="fin-exec-value">
            {formatDisplayMoney(summary.totalCents, cur, hide)}
          </div>
          <div className="fin-exec-meter-wrap">
            <div className="fin-budget-track" aria-hidden="true">
              <div
                className={`fin-budget-fill${summary.overdueCount > 0 ? ' is-over' : ''}`}
                style={{ width: `${expensePaidRatio}%` }}
              />
            </div>
            <span className={`fin-exec-sub${summary.overdueCount > 0 ? ' is-danger' : ''}`}>
              {summary.overdueCount > 0
                ? `${summary.overdueCount} vencida(s) · ${formatDisplayMoney(summary.remainingCents, cur, hide)} pendente`
                : `${formatDisplayMoney(summary.paidCents, cur, hide)} pago · ${formatDisplayMoney(summary.remainingCents, cur, hide)} pendente`}
            </span>
          </div>
        </article>

        <article className="fin-exec-card">
          <div className="fin-exec-card-top">
            <span className="fin-kpi-label">
              {cashflow.safeToSpendPerDayCents !== null
                ? 'Livre para gastar / dia'
                : 'Saldo previsto do mês'}
            </span>
            {summary.savingsRatePercent !== null && (
              <span
                className={`fin-delta-pill${summary.savingsRatePercent >= 20 ? ' is-good' : summary.savingsRatePercent < 0 ? ' is-bad' : ''}`}
              >
                {summary.savingsRatePercent}% econ.
              </span>
            )}
          </div>
          <div
            className={`fin-exec-value${
              (cashflow.safeToSpendPerDayCents !== null
                ? cashflow.projectedMonthEndFreeCents
                : summary.netBalanceCents) < 0
                ? ' is-neg'
                : ' fin-pos-text'
            }`}
          >
            {cashflow.safeToSpendPerDayCents !== null
              ? formatDisplayMoney(cashflow.safeToSpendPerDayCents, cur, hide)
              : formatDisplayMoney(summary.netBalanceCents, cur, hide)}
          </div>
          <div className="fin-exec-sub">
            {cashflow.safeToSpendPerDayCents !== null
              ? `${cashflow.daysLeftInMonth} dia(s) restante(s) · sobram ${formatDisplayMoney(Math.max(0, cashflow.projectedMonthEndFreeCents), cur, hide)}`
              : `Média diária gasta: ${formatDisplayMoney(cashflow.averageDailyExpenseCents, cur, hide)}`}
          </div>
        </article>
      </div>

      {/* Row 2: Actionable Smart Insights */}
      {insights.length > 0 && (
        <div className="fin-insights-strip" aria-label="Alertas e diagnósticos financeiros">
          {insights.map((ins) => (
            <button
              key={ins.id}
              type="button"
              className={`fin-insight-card fin-insight-card--${ins.tone}`}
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
              <div className="fin-insight-body">
                <strong className="fin-insight-title">{ins.title}</strong>
                <span className="fin-insight-detail">{ins.detail}</span>
              </div>
              {ins.actionLabel && (
                <span className="fin-insight-cta">
                  {ins.actionLabel} <ChevronRightIcon size={12} />
                </span>
              )}
            </button>
          ))}
        </div>
      )}

      {/* Row 2.5: Active Subscriptions Showcase */}
      {activeSubs.length > 0 && (
        <section className="fin-subs-strip" aria-label="Assinaturas ativas em destaque">
          <div className="fin-subs-strip-head">
            <strong className="fin-card-title">Assinaturas ativas</strong>
            <span className="fin-card-subtitle">
              {activeSubs.length} ativa(s) · {formatDisplayMoney(subsMonthlyCents, cur, hide)}/mês (
              {formatDisplayMoney(subsMonthlyCents * 12, cur, hide)}/ano)
            </span>
          </div>
          <div className="fin-subs-icons-row">
            {activeSubs.slice(0, 10).map((sub) => (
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
            {activeSubs.length > 10 && (
              <button
                type="button"
                className="fin-subs-more-pill"
                onClick={() => onNavigateTab('calendar')}
              >
                +{activeSubs.length - 10}
              </button>
            )}
          </div>
          <button
            type="button"
            className="fin-link-btn"
            onClick={() => onNavigateTab('calendar')}
          >
            Gerenciar <ChevronRightIcon size={12} />
          </button>
        </section>
      )}

      {/* Row 3: Main Bento Grid (Charts left + Actionable Right Rail) */}
      <div className="fin-bento-main">
        <div className="fin-bento-col">
          <section className="fin-panel-card" aria-label="Fluxo de caixa diário">
            <div className="fin-card-head">
              <div>
                <h3 className="fin-card-title">Fluxo de caixa diário ({monthName})</h3>
                <span className="fin-card-subtitle">
                  Projeção acumulada dia a dia para evitar saldo negativo
                </span>
              </div>
              <button
                type="button"
                className="fin-link-btn"
                onClick={() => onNavigateTab('ledger')}
              >
                Ver extrato <ChevronRightIcon size={12} />
              </button>
            </div>
            <DailyCashflowChart
              overview={cashflow}
              currency={cur}
              hideValues={hide}
              monthName={monthName}
            />
          </section>

          <section className="fin-panel-card" aria-label="Entradas versus saídas 6 meses">
            <div className="fin-card-head">
              <div>
                <h3 className="fin-card-title">Entradas vs. Saídas (6 meses)</h3>
                <span className="fin-card-subtitle">Clique em um mês para navegar</span>
              </div>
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
            </div>
            <CashflowBarsChart
              trend={trend}
              currency={cur}
              budgetCents={summary.budgetCents}
              hideValues={hide}
              onSelectMonth={onSelectMonth}
            />
          </section>
        </div>

        <div className="fin-bento-col">
          <section className="fin-panel-card" aria-label="Próximos vencimentos">
            <div className="fin-card-head">
              <div>
                <h3 className="fin-card-title">Contas a pagar ({pendingBills.length})</h3>
                <span className="fin-card-subtitle">
                  {pendingBills.length > 0
                    ? `Faltam ${formatDisplayMoney(summary.remainingCents, cur, hide)}`
                    : 'Tudo quitado neste mês ✓'}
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
                  Calendário
                </button>
              </div>
            </div>

            {dueSoon.length === 0 ? (
              <div className="fin-inline-empty">
                Nenhum vencimento pendente em {monthName}.
              </div>
            ) : (
              <ul className="fin-compact-list">
                {dueSoon.map((occ) => (
                  <li key={occ.key} className="fin-compact-row">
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
              <div className="fin-mini-cards">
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
                        <div className="fin-budget-track">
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
        </div>
      </div>

      {/* Row 4: Bottom 3-column Bento */}
      <div className="fin-bento-bottom">
        <section className="fin-panel-card" aria-label="Maiores categorias do mês">
          <div className="fin-card-head">
            <h3 className="fin-card-title">Por categoria</h3>
            <span className="fin-card-subtitle">Clique para filtrar</span>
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
        </section>

        <section className="fin-panel-card" aria-label="Orçamentos em foco">
          <div className="fin-card-head">
            <h3 className="fin-card-title">Tetos em foco</h3>
            <button
              type="button"
              className="fin-link-btn"
              onClick={() => onNavigateTab('planning')}
            >
              Planejamento <ChevronRightIcon size={12} />
            </button>
          </div>
          {budgetRows.length === 0 && summary.budgetCents === 0 ? (
            <div className="fin-inline-empty">
              Nenhum teto configurado. Defina limites por categoria na aba Planejamento.
            </div>
          ) : (
            <div className="fin-focus-budgets">
              {summary.budgetCents > 0 && summary.budgetPercent !== null && (
                <div className="fin-focus-budget-item">
                  <div className="fin-focus-budget-top">
                    <strong>Orçamento global</strong>
                    <span>
                      {summary.budgetPercent}% ({formatDisplayMoney(summary.totalCents, cur, hide)} /{' '}
                      {formatDisplayMoney(summary.budgetCents, cur, hide)})
                    </span>
                  </div>
                  <div className="fin-budget-track">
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
                    <div className="fin-budget-track">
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

        <section className="fin-panel-card" aria-label="Resumo das metas">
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
              Crie caixinhas para acompanhar reserva de emergência, viagens e objetivos.
            </div>
          ) : (
            <div className="fin-mini-goals">
              {goals.slice(0, 3).map((g) => {
                const prog = getGoalProgress(g, todayIso);
                return (
                  <button
                    key={g.id}
                    type="button"
                    className="fin-mini-goal-row"
                    onClick={() => onNavigateTab('goals')}
                  >
                    <GoalProgressRing
                      percent={prog.percent}
                      color={g.color || '#16A34A'}
                      icon={g.icon || '🎯'}
                      size={42}
                    />
                    <div className="fin-compact-body">
                      <span className="fin-compact-title">{g.name}</span>
                      <span className="fin-compact-sub">
                        {formatDisplayMoney(g.currentCents, cur, hide)} de{' '}
                        {formatDisplayMoney(g.targetCents, cur, hide)}
                      </span>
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
        </section>
      </div>
    </div>
  );
}
