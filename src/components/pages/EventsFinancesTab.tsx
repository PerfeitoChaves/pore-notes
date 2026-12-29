import { useState, type FormEvent } from 'react';
import {
  EVENT_CATEGORIES,
  formatEventShortDatePt,
  getEventCategorySummary,
  getEventMonthlyCashflow,
  summarizeEvent,
  type EventCategoryId,
  type EventContribution,
  type EventData,
  type EventVendor,
  type EventVendorPayment,
} from '../../lib/events';
import {
  computePayerBreakdown,
  computeSavingsPlan,
  simulateGuestScenario,
} from '../../lib/eventsAnalytics';
import { formatCentsForInput, formatMoney, parseMoneyInputToCents } from '../../lib/finances';
import { CheckIcon, DownloadIcon, EditIcon, PlusIcon, SparklesIcon, TrashIcon } from '../Icons';
import { EventCategoryBadge } from './EventIcons';
import { EventBudgetDonutChart, EventCashflowBarChart, PayerSplitBar } from './EventsCharts';

type CashflowFilter = 'all' | 'pending' | 'overdue' | 'paid';

export function EventsFinancesTab({
  data,
  todayIso,
  readOnly,
  onUpdateTotalBudget,
  onRedistributeBudgets,
  onUpdateContingencyPct,
  onUpdateCategoryBudget,
  onAddPayer,
  onRemovePayer,
  onAddContribution,
  onToggleContributionReceived,
  onDeleteContribution,
  onTogglePaymentPaid,
  onSyncPaymentToFinances,
  onSyncAllPendingToFinances,
  onExportBudgetCsv,
}: {
  data: EventData;
  todayIso: string;
  readOnly: boolean;
  onUpdateTotalBudget: (cents: number) => void;
  onRedistributeBudgets: () => void;
  onUpdateContingencyPct: (pct: number) => void;
  onUpdateCategoryBudget: (category: EventCategoryId, cents: number) => void;
  onAddPayer: (name: string) => void;
  onRemovePayer: (name: string) => void;
  onAddContribution: () => void;
  onToggleContributionReceived: (id: string) => void;
  onDeleteContribution: (id: string) => void;
  onTogglePaymentPaid: (vendorId: string, paymentId: string) => void;
  onSyncPaymentToFinances: (vendor: EventVendor, payment: EventVendorPayment) => void;
  onSyncAllPendingToFinances: () => void;
  onExportBudgetCsv: () => void;
}) {
  const summary = summarizeEvent(data, todayIso);
  const categories = getEventCategorySummary(data);
  const cashflow = getEventMonthlyCashflow(data, todayIso);
  const savings = computeSavingsPlan(data, todayIso);
  const payerInfo = computePayerBreakdown(data);

  const [editingTotal, setEditingTotal] = useState(false);
  const [totalDraft, setTotalDraft] = useState('');
  const [editingCat, setEditingCat] = useState<EventCategoryId | null>(null);
  const [catDraft, setCatDraft] = useState('');
  const [newPayerDraft, setNewPayerDraft] = useState('');
  const [flowFilter, setFlowFilter] = useState<CashflowFilter>('all');

  const defaultSimGuests = Math.max(20, summary.guestsConfirmedPeople || data.expectedGuests || 120);
  const [simGuests, setSimGuests] = useState(defaultSimGuests);
  const scenario = simulateGuestScenario(data, simGuests);

  const vendorById = new Map(data.vendors.map((v) => [v.id, v]));
  const unlinkedPendingCount = data.vendors
    .filter((v) => v.status !== 'descartado')
    .flatMap((v) => v.payments)
    .filter((p) => !p.paid && !p.linkedFinanceItemId).length;

  const pctBudget =
    summary.totalBudgetCents > 0
      ? Math.round((summary.contractedCents / summary.totalBudgetCents) * 100)
      : 0;
  const overBudget =
    summary.totalBudgetCents > 0 && summary.contractedCents > summary.totalBudgetCents;

  const handleSaveTotal = (e: FormEvent) => {
    e.preventDefault();
    onUpdateTotalBudget(parseMoneyInputToCents(totalDraft));
    setEditingTotal(false);
  };

  const handleSaveCat = (e: FormEvent, category: EventCategoryId) => {
    e.preventDefault();
    onUpdateCategoryBudget(category, parseMoneyInputToCents(catDraft));
    setEditingCat(null);
  };

  const handleAddPayerSubmit = (e: FormEvent) => {
    e.preventDefault();
    const clean = newPayerDraft.trim();
    if (!clean) return;
    onAddPayer(clean);
    setNewPayerDraft('');
  };

  const categoryRows = EVENT_CATEGORIES.map((meta) => {
    const existing = categories.find((c) => c.category === meta.id);
    return (
      existing ?? {
        category: meta.id,
        label: meta.label,
        shortLabel: meta.shortLabel,
        color: meta.color,
        plannedCents: data.categoryBudgets[meta.id] ?? 0,
        contractedCents: 0,
        paidCents: 0,
        pendingCents: 0,
        quotingCount: 0,
        vendorCount: 0,
        contractedCount: 0,
      }
    );
  });

  const contributions: readonly EventContribution[] = data.contributions ?? [];

  const filteredCashflow = cashflow
    .map((month) => ({
      ...month,
      rows: month.rows.filter((r) => {
        if (flowFilter === 'paid') return r.status === 'paid';
        if (flowFilter === 'overdue') return r.status === 'overdue';
        if (flowFilter === 'pending') return r.status === 'pending' || r.status === 'overdue';
        return true;
      }),
    }))
    .filter((m) => m.rows.length > 0);

  return (
    <div className="ev-stack">
      {/* 5-KPI Bar */}
      <div className="ev-metric-strip ev-metric-strip--5">
        <div className="ev-metric-cell">
          <span className="ev-kpi-label">Orçamento total</span>
          {editingTotal && !readOnly ? (
            <form onSubmit={handleSaveTotal} style={{ display: 'flex', gap: 4 }}>
              <input
                className="ev-input"
                value={totalDraft}
                onChange={(e) => setTotalDraft(e.target.value)}
                autoFocus
              />
              <button type="submit" className="ev-btn ev-btn--sm ev-btn--primary">OK</button>
            </form>
          ) : (
            <button
              type="button"
              className="ev-kpi-edit-btn ev-kpi-value"
              disabled={readOnly}
              onClick={() => {
                setTotalDraft(
                  summary.totalBudgetCents > 0
                    ? formatCentsForInput(summary.totalBudgetCents, data.currency)
                    : '',
                );
                setEditingTotal(true);
              }}
            >
              <span>{formatMoney(summary.totalBudgetCents, data.currency)}</span>
              {!readOnly && <EditIcon size={12} />}
            </button>
          )}
          <span className="ev-kpi-sub">
            {summary.remainingBudgetCents >= 0
              ? `Saldo livre: ${formatMoney(summary.remainingBudgetCents, data.currency)}`
              : `Acima em ${formatMoney(Math.abs(summary.remainingBudgetCents), data.currency)}`}
          </span>
        </div>

        <div className="ev-metric-cell">
          <span className="ev-kpi-label">Contratado</span>
          <span className={`ev-kpi-value${overBudget ? ' ev-kpi-value--danger' : ''}`}>
            {formatMoney(summary.contractedCents, data.currency)}
          </span>
          <span className="ev-kpi-sub">
            {summary.totalBudgetCents > 0 ? `${pctBudget}% do teto` : `${summary.vendorsContracted} fechado(s)`}
          </span>
        </div>

        <div className="ev-metric-cell">
          <span className="ev-kpi-label">Pago</span>
          <span className="ev-kpi-value ev-kpi-value--ok">
            {formatMoney(summary.paidCents, data.currency)}
          </span>
          <span className="ev-kpi-sub">
            Aportes recebidos: {formatMoney(summary.contributionsReceivedCents, data.currency)}
          </span>
        </div>

        <div className="ev-metric-cell">
          <span className="ev-kpi-label">A pagar</span>
          <span className={`ev-kpi-value${summary.overdueCents > 0 ? ' ev-kpi-value--danger' : ''}`}>
            {formatMoney(summary.pendingCents, data.currency)}
          </span>
          <span className="ev-kpi-sub">
            {summary.overdueCents > 0
              ? `${formatMoney(summary.overdueCents, data.currency)} vencido`
              : 'Sem atrasos'}
          </span>
        </div>

        <div className="ev-metric-cell">
          <span className="ev-kpi-label">Custo / convidado</span>
          <span className="ev-kpi-value">{formatMoney(summary.costPerGuestCents, data.currency)}</span>
          <span className="ev-kpi-sub">
            {summary.guestsConfirmedPeople > 0
              ? `${summary.guestsConfirmedPeople} confirmado(s)`
              : `${data.expectedGuests} previsto(s)`}
          </span>
        </div>
      </div>

      {/* Savings Plan & Contingency */}
      <section className="ev-card ev-savings-card">
        <div className="ev-card-head">
          <div>
            <h2 className="ev-card-title">Plano de Reserva Mensal & Contingência</h2>
            <span className="ev-kpi-sub">
              Base ({formatMoney(savings.baseCents, data.currency)}) + reserva de {savings.contingencyPct}% ({formatMoney(savings.contingencyCents, data.currency)}) ={' '}
              <strong>{formatMoney(savings.totalNeededCents, data.currency)}</strong>
            </span>
          </div>
          {!readOnly && (
            <div className="ev-chip-row" role="group" aria-label="Percentual de contingência">
              {[0, 5, 10, 15, 20].map((pct) => (
                <button
                  key={pct}
                  type="button"
                  className={`ev-chip${(data.contingencyPct ?? 0) === pct ? ' is-active' : ''}`}
                  onClick={() => onUpdateContingencyPct(pct)}
                >
                  {pct}%
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="ev-savings-metrics">
          <div>
            <span className="ev-kpi-label">Já coberto (Pago + Aportes)</span>
            <strong className="ev-kpi-value ev-kpi-value--ok">{formatMoney(savings.coveredCents, data.currency)}</strong>
          </div>
          <div>
            <span className="ev-kpi-label">Ainda falta juntar</span>
            <strong className="ev-kpi-value">{formatMoney(savings.remainingToSaveCents, data.currency)}</strong>
          </div>
          <div>
            <span className="ev-kpi-label">Meta mensal ({savings.monthsLeft} meses)</span>
            <strong className="ev-kpi-value">{formatMoney(savings.monthlyTargetCents, data.currency)}/mês</strong>
          </div>
        </div>
      </section>

      {/* Charts */}
      <div className="ev-two-col ev-two-col--even">
        <section className="ev-card">
          <h2 className="ev-card-title">Fluxo mensal (Pago / A vencer / Vencido)</h2>
          <EventCashflowBarChart cashflow={cashflow} currency={data.currency} />
        </section>
        <section className="ev-card">
          <h2 className="ev-card-title">Participação por categoria</h2>
          <EventBudgetDonutChart
            categories={categories}
            currency={data.currency}
            totalBudgetCents={summary.totalBudgetCents}
          />
        </section>
      </div>

      {/* What-If Guest Scenario Simulator */}
      <section className="ev-card ev-sim-card">
        <div className="ev-card-head">
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <SparklesIcon size={16} />
            <h2 className="ev-card-title">Simulador “E se…” de Convidados</h2>
          </div>
          <span className="ev-badge ev-badge--info">{simGuests} convidados</span>
        </div>
        <div className="ev-sim-controls">
          <input
            type="range"
            min="20"
            max="400"
            step="5"
            className="ev-range"
            value={simGuests}
            aria-label="Simular número de convidados"
            onChange={(e) => setSimGuests(Number(e.target.value))}
          />
          <div className="ev-sim-stats">
            <div>
              <span className="ev-kpi-label">Custo projetado</span>
              <strong>{formatMoney(scenario.simulatedTotalCents, data.currency)}</strong>
            </div>
            <div>
              <span className="ev-kpi-label">Diferença vs base ({scenario.baseGuests})</span>
              <strong style={{ color: scenario.deltaCents > 0 ? 'var(--ev-danger)' : scenario.deltaCents < 0 ? 'var(--ev-ok)' : 'var(--ink-primary)' }}>
                {scenario.deltaCents > 0 ? '+' : ''}
                {formatMoney(scenario.deltaCents, data.currency)}
              </strong>
            </div>
            <div>
              <span className="ev-kpi-label">Com reserva ({savings.contingencyPct}%)</span>
              <strong>{formatMoney(scenario.withContingencyCents, data.currency)}</strong>
            </div>
            <div>
              <span className="ev-kpi-label">Por convidado</span>
              <strong>{formatMoney(scenario.costPerGuestCents, data.currency)}</strong>
            </div>
          </div>
        </div>
        {scenario.affectedVendors.length > 0 && (
          <div className="ev-row-meta">
            <span>Impacto em:</span>
            {scenario.affectedVendors.map((av) => (
              <span key={av.name} className="ev-badge">
                {av.name}: {av.deltaCents >= 0 ? '+' : ''}{formatMoney(av.deltaCents, data.currency)}
                {av.estimated ? ' (est.)' : ''}
              </span>
            ))}
          </div>
        )}
      </section>

      {/* Payer Split & Contributions */}
      <div className="ev-two-col ev-two-col--even">
        <section className="ev-card">
          <div className="ev-card-head">
            <h2 className="ev-card-title">Rateio por Pagador</h2>
          </div>
          <PayerSplitBar
            rows={payerInfo.rows}
            unassignedCents={payerInfo.unassignedCents}
            currency={data.currency}
          />
          <div className="ev-chip-row">
            {(data.payers ?? []).map((p) => (
              <span key={p} className="ev-badge">
                <span>{p}</span>
                {!readOnly && (
                  <button
                    type="button"
                    className="ev-chip-x"
                    aria-label={`Remover pagador ${p}`}
                    onClick={() => onRemovePayer(p)}
                  >
                    ×
                  </button>
                )}
              </span>
            ))}
          </div>
          {!readOnly && (
            <form className="ev-inline-add" onSubmit={handleAddPayerSubmit}>
              <input
                className="ev-input"
                placeholder="Novo pagador (ex.: Pais da noiva)"
                value={newPayerDraft}
                onChange={(e) => setNewPayerDraft(e.target.value)}
              />
              <button type="submit" className="ev-btn ev-btn--sm">Adicionar</button>
            </form>
          )}
        </section>

        <section className="ev-card">
          <div className="ev-card-head">
            <div>
              <h2 className="ev-card-title">Entradas, Aportes & Presentes</h2>
              <span className="ev-kpi-sub">
                Recebido: {formatMoney(summary.contributionsReceivedCents, data.currency)} / Previsto:{' '}
                {formatMoney(summary.contributionsPlannedCents, data.currency)}
              </span>
            </div>
            {!readOnly && (
              <button type="button" className="ev-btn ev-btn--sm ev-btn--primary" onClick={onAddContribution}>
                <PlusIcon size={12} />
                <span>Aporte</span>
              </button>
            )}
          </div>
          {contributions.length === 0 ? (
            <div className="ev-empty">
              <strong>Nenhum aporte ou cota cadastrado.</strong>
              <span>Registre ajuda da família, depósitos mensais do casal ou presentes em dinheiro.</span>
            </div>
          ) : (
            <ul className="ev-row-list">
              {contributions.map((c) => (
                <li key={c.id} className={`ev-row${c.received ? ' is-done' : ''}`} style={{ padding: '8px 10px' }}>
                  <button
                    type="button"
                    className={`ev-check${c.received ? ' is-checked' : ''}`}
                    disabled={readOnly}
                    aria-label={c.received ? `Marcar ${c.label} como pendente` : `Confirmar recebimento de ${c.label}`}
                    onClick={() => onToggleContributionReceived(c.id)}
                  >
                    {c.received && <CheckIcon size={12} />}
                  </button>
                  <div className="ev-row-body">
                    <span className="ev-row-title" style={{ fontSize: '0.84rem' }}>{c.label}</span>
                    <span className="ev-kpi-sub">
                      {c.contributor} · {formatEventShortDatePt(c.date)}
                    </span>
                  </div>
                  <strong className="ev-payment-amount" style={{ color: c.received ? 'var(--ev-ok)' : 'var(--ink-primary)' }}>
                    {formatMoney(c.amountCents, data.currency)}
                  </strong>
                  {!readOnly && (
                    <button
                      type="button"
                      className="ev-icon-btn ev-icon-btn--bare ev-icon-btn--danger"
                      aria-label={`Excluir ${c.label}`}
                      onClick={() => onDeleteContribution(c.id)}
                    >
                      <TrashIcon size={12} />
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {/* Category Ceilings */}
      <section className="ev-card">
        <div className="ev-card-head">
          <h2 className="ev-card-title">Teto por categoria</h2>
          <div className="ev-toolbar-actions">
            {!readOnly && summary.totalBudgetCents > 0 && (
              <button type="button" className="ev-btn ev-btn--sm" onClick={onRedistributeBudgets}>
                Distribuir orçamento
              </button>
            )}
            <button type="button" className="ev-btn ev-btn--sm" onClick={onExportBudgetCsv}>
              <DownloadIcon size={14} />
              <span>Exportar CSV</span>
            </button>
          </div>
        </div>

        <div className="ev-cat-list">
          {categoryRows.map((cat) => {
            const pct =
              cat.plannedCents > 0
                ? Math.min(100, Math.round((cat.contractedCents / cat.plannedCents) * 100))
                : cat.contractedCents > 0
                  ? 100
                  : 0;
            const isOver = cat.plannedCents > 0 && cat.contractedCents > cat.plannedCents;
            const delta = cat.plannedCents - cat.contractedCents;
            return (
              <div key={cat.category} className="ev-cat-item">
                <div className="ev-cat-top">
                  <span className="ev-cat-name">
                    <EventCategoryBadge category={cat.category} size="sm" />
                    <span>{cat.label}</span>
                  </span>
                  <div className="ev-cat-numbers">
                    <span>
                      Contratado:{' '}
                      <strong style={{ color: isOver ? 'var(--ev-danger)' : 'var(--ink-primary)' }}>
                        {formatMoney(cat.contractedCents, data.currency)}
                      </strong>
                    </span>
                    <span>
                      Pago: <strong style={{ color: 'var(--ev-ok)' }}>{formatMoney(cat.paidCents, data.currency)}</strong>
                    </span>
                    {editingCat === cat.category && !readOnly ? (
                      <form onSubmit={(e) => handleSaveCat(e, cat.category)} style={{ display: 'inline-flex', gap: 4, alignItems: 'center' }}>
                        <input
                          className="ev-input"
                          style={{ width: 105, padding: '4px 7px' }}
                          value={catDraft}
                          onChange={(e) => setCatDraft(e.target.value)}
                          autoFocus
                        />
                        <button type="submit" className="ev-btn ev-btn--sm ev-btn--primary">OK</button>
                      </form>
                    ) : (
                      <button
                        type="button"
                        className="ev-kpi-edit-btn"
                        disabled={readOnly}
                        onClick={() => {
                          setCatDraft(
                            cat.plannedCents > 0 ? formatCentsForInput(cat.plannedCents, data.currency) : '',
                          );
                          setEditingCat(cat.category);
                        }}
                      >
                        Teto: <strong>{formatMoney(cat.plannedCents, data.currency)}</strong>
                      </button>
                    )}
                    {cat.plannedCents > 0 && (
                      <span className={`ev-badge${isOver ? ' ev-badge--danger' : ' ev-badge--ok'}`}>
                        {isOver ? `+${formatMoney(Math.abs(delta), data.currency)}` : `${formatMoney(delta, data.currency)} livre`}
                      </span>
                    )}
                  </div>
                </div>
                <div className="ev-progress">
                  <div
                    className={`ev-progress-fill${isOver ? ' ev-progress-fill--danger' : ''}`}
                    style={{ width: `${pct}%`, ...(isOver ? {} : { background: cat.color }) }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Monthly Cashflow */}
      <section className="ev-card">
        <div className="ev-card-head">
          <h2 className="ev-card-title">Fluxo de pagamentos por mês</h2>
          <div className="ev-toolbar-actions">
            {!readOnly && unlinkedPendingCount > 0 && (
              <button type="button" className="ev-btn ev-btn--sm ev-btn--primary" onClick={onSyncAllPendingToFinances}>
                Sincronizar pendentes com Finanças ({unlinkedPendingCount})
              </button>
            )}
          </div>
        </div>

        {cashflow.length > 0 && (
          <div className="ev-chip-row" role="group" aria-label="Filtrar parcelas">
            {(
              [
                ['all', 'Todas'],
                ['pending', 'A pagar'],
                ['overdue', 'Vencidas'],
                ['paid', 'Pagas'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                className={`ev-chip${flowFilter === id ? ' is-active' : ''}`}
                onClick={() => setFlowFilter(id)}
              >
                {label}
              </button>
            ))}
          </div>
        )}

        {filteredCashflow.length === 0 ? (
          <div className="ev-empty">
            <strong>Nenhuma parcela neste filtro.</strong>
            <span>Na aba Fornecedores, abra um fornecedor e use “Gerar parcelas automaticamente” para ver o fluxo mensal aqui.</span>
          </div>
        ) : (
          <div className="ev-stack">
            {filteredCashflow.map((month) => (
              <div key={month.monthKey} className="ev-stack ev-stack--sm">
                <div className="ev-cat-top">
                  <strong style={{ fontSize: '0.9rem' }}>{month.label}</strong>
                  <div className="ev-cat-numbers">
                    <span>Total: <strong>{formatMoney(month.totalCents, data.currency)}</strong></span>
                    <span className="ev-badge ev-badge--ok">Pago {formatMoney(month.paidCents, data.currency)}</span>
                    {month.overdueCents > 0 && (
                      <span className="ev-badge ev-badge--danger">Vencido {formatMoney(month.overdueCents, data.currency)}</span>
                    )}
                  </div>
                </div>
                <div className="ev-row-list">
                  {month.rows.map((row) => {
                    const vendor = vendorById.get(row.vendorId);
                    const linked = Boolean(row.payment.linkedFinanceItemId);
                    return (
                      <div key={row.payment.id} className="ev-payment-row">
                        <button
                          type="button"
                          className={`ev-check${row.payment.paid ? ' is-checked' : ''}`}
                          disabled={readOnly}
                          aria-label={row.payment.paid ? `Desmarcar ${row.payment.label}` : `Marcar ${row.payment.label} como pago`}
                          onClick={() => onTogglePaymentPaid(row.vendorId, row.payment.id)}
                        >
                          {row.payment.paid && <CheckIcon size={12} />}
                        </button>
                        <div className="ev-payment-main">
                          <span style={{ fontWeight: 600 }}>
                            {row.vendorName} · {row.payment.label}
                          </span>
                          <span style={{ fontSize: '0.73rem', color: row.status === 'overdue' ? 'var(--ev-danger)' : 'var(--ink-muted)' }}>
                            {row.itemName} · {formatEventShortDatePt(row.payment.dueDate)}
                            {row.payment.method ? ` · ${row.payment.method}` : ''}
                            {row.payment.paidBy ? ` · ${row.payment.paidBy}` : ''}
                          </span>
                        </div>
                        <span className="ev-payment-amount">{formatMoney(row.payment.amountCents, data.currency)}</span>
                        {!readOnly && vendor && (
                          <button
                            type="button"
                            className={`ev-btn ev-btn--sm${linked ? ' ev-btn--linked' : ''}`}
                            onClick={() => onSyncPaymentToFinances(vendor, row.payment)}
                          >
                            {linked ? 'Em Finanças ✓' : 'Lançar em Finanças'}
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
