import { useState, type FormEvent } from 'react';
import {
  EVENT_CATEGORIES,
  formatEventShortDatePt,
  getEventCategorySummary,
  getEventMonthlyCashflow,
  summarizeEvent,
  type EventCategoryId,
  type EventData,
  type EventVendor,
  type EventVendorPayment,
} from '../../lib/events';
import { formatCentsForInput, formatMoney, parseMoneyInputToCents } from '../../lib/finances';
import { CheckIcon, DownloadIcon, EditIcon } from '../Icons';

export function EventsFinancesTab({
  data,
  todayIso,
  readOnly,
  onUpdateTotalBudget,
  onUpdateCategoryBudget,
  onTogglePaymentPaid,
  onSyncPaymentToFinances,
  onSyncAllPendingToFinances,
  onExportBudgetCsv,
}: {
  data: EventData;
  todayIso: string;
  readOnly: boolean;
  onUpdateTotalBudget: (cents: number) => void;
  onUpdateCategoryBudget: (category: EventCategoryId, cents: number) => void;
  onTogglePaymentPaid: (vendorId: string, paymentId: string) => void;
  onSyncPaymentToFinances: (vendor: EventVendor, payment: EventVendorPayment) => void;
  onSyncAllPendingToFinances: () => void;
  onExportBudgetCsv: () => void;
}) {
  const summary = summarizeEvent(data, todayIso);
  const categories = getEventCategorySummary(data);
  const cashflow = getEventMonthlyCashflow(data, todayIso);

  const [editingTotal, setEditingTotal] = useState(false);
  const [totalDraft, setTotalDraft] = useState('');
  const [editingCat, setEditingCat] = useState<EventCategoryId | null>(null);
  const [catDraft, setCatDraft] = useState('');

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

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {/* 5-KPI Bar */}
      <div className="ev-kpi-grid ev-kpi-grid--5">
        <div className="ev-kpi-card">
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

        <div className="ev-kpi-card">
          <span className="ev-kpi-label">Contratado</span>
          <span className={`ev-kpi-value${overBudget ? ' ev-kpi-value--danger' : ''}`}>
            {formatMoney(summary.contractedCents, data.currency)}
          </span>
          <span className="ev-kpi-sub">
            {summary.totalBudgetCents > 0 ? `${pctBudget}% do teto` : `${summary.vendorsContracted} fechado(s)`}
          </span>
        </div>

        <div className="ev-kpi-card">
          <span className="ev-kpi-label">Pago</span>
          <span className="ev-kpi-value ev-kpi-value--ok">
            {formatMoney(summary.paidCents, data.currency)}
          </span>
          <span className="ev-kpi-sub">Já quitado até hoje</span>
        </div>

        <div className="ev-kpi-card">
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

        <div className="ev-kpi-card">
          <span className="ev-kpi-label">Custo / convidado</span>
          <span className="ev-kpi-value">{formatMoney(summary.costPerGuestCents, data.currency)}</span>
          <span className="ev-kpi-sub">
            {summary.guestsConfirmedPeople > 0
              ? `${summary.guestsConfirmedPeople} confirmado(s)`
              : `${data.expectedGuests} previsto(s)`}
          </span>
        </div>
      </div>

      {/* Category Ceilings */}
      <section className="ev-card">
        <div className="ev-card-head">
          <h2 className="ev-card-title">Teto por categoria</h2>
          <button type="button" className="ev-btn ev-btn--sm" onClick={onExportBudgetCsv}>
            <DownloadIcon size={14} />
            <span>Exportar CSV</span>
          </button>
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
                    <span className="ev-cat-dot" style={{ background: cat.color }} />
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
          {!readOnly && unlinkedPendingCount > 0 && (
            <button type="button" className="ev-btn ev-btn--sm ev-btn--primary" onClick={onSyncAllPendingToFinances}>
              Sincronizar pendentes com Finanças ({unlinkedPendingCount})
            </button>
          )}
        </div>

        {cashflow.length === 0 ? (
          <div className="ev-empty">
            <strong>Nenhuma parcela cadastrada ainda.</strong>
            <span>Na aba Fornecedores, abra um fornecedor e use “Gerar parcelas automaticamente” para ver o fluxo mensal aqui.</span>
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            {cashflow.map((month) => (
              <div key={month.monthKey} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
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
