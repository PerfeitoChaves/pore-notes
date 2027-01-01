import { useMemo, useState, type FormEvent } from 'react';
import { budgetBars, moneyLine } from '../../lib/eventCharts';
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
import { plural } from '../../lib/plural';
import { DownloadIcon, EditIcon, PlusIcon } from '../Icons';
import { SegmentedControl } from '../SegmentedControl';
import { EventCategoryBadge } from './EventIcons';
import { EventBudgetBar, EventMoneyFlow, PayerSplit } from './EventsCharts';
import {
  EventCheck,
  EventEmpty,
  EventFigure,
  EventPaymentRow,
  EventRow,
  EventSection,
  EventSelect,
} from './EventsParts';

type CashflowFilter = 'all' | 'pending' | 'overdue' | 'paid';

const RESERVE_OPTIONS = ['0', '5', '10', '15', '20'].map((pct) => ({ value: pct, label: `${pct}%` }));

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
  const cashflow = useMemo(() => getEventMonthlyCashflow(data, todayIso), [data, todayIso]);
  const line = useMemo(() => moneyLine(cashflow.flatMap((m) => m.rows), todayIso, data.eventDate), [cashflow, todayIso, data.eventDate]);
  // The point of the line under the mouse, or the one of the instalment under it in the list.
  const [flowAt, setFlowAt] = useState<number | null>(null);
  const flowPoint = flowAt !== null ? line?.points[flowAt] : undefined;
  const pointAt = (id: string, on: boolean) => {
    const index = on && line ? line.points.findIndex((p) => p.payments.some((x) => x.id === id)) : -1;
    setFlowAt(index >= 0 ? index : null);
  };
  const savings = computeSavingsPlan(data, todayIso);
  const payerInfo = computePayerBreakdown(data);

  const [editingTotal, setEditingTotal] = useState(false);
  const [totalDraft, setTotalDraft] = useState('');
  const [editingCat, setEditingCat] = useState<EventCategoryId | null>(null);
  const [catDraft, setCatDraft] = useState('');
  const [newPayerDraft, setNewPayerDraft] = useState('');
  const [flowFilter, setFlowFilter] = useState<CashflowFilter>('all');
  const [showAllCats, setShowAllCats] = useState(false);

  // It opens on how many are expected, not on the few who answered so far.
  const [simGuests, setSimGuests] = useState(() => Math.max(20, data.expectedGuests || summary.guestsConfirmedPeople || 120));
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

  const usedRows = categoryRows.filter((c) => c.plannedCents > 0 || c.contractedCents > 0 || c.category === editingCat);
  const shownRows = showAllCats || usedRows.length === 0 ? categoryRows : usedRows;
  const money = (cents: number) => formatMoney(cents, data.currency);

  return (
    <div className="ev-stack ev-overview">
      <section className="ev-metric-strip ev-metric-strip--5" aria-label="Resumo do orçamento">
        <EventFigure
          label="Orçamento total"
          value={
            editingTotal && !readOnly ? (
              <form className="ev-edit-sum" onSubmit={handleSaveTotal}>
                <input className="ev-input" aria-label="Orçamento total" value={totalDraft} onChange={(e) => setTotalDraft(e.target.value)} autoFocus />
                <button type="submit" className="ev-btn ev-btn--sm ev-btn--primary">OK</button>
              </form>
            ) : (
              <button
                type="button"
                className="ev-kpi-edit-btn ev-kpi-value"
                disabled={readOnly}
                title={readOnly ? undefined : 'Mudar o orçamento total'}
                onClick={() => {
                  setTotalDraft(summary.totalBudgetCents > 0 ? formatCentsForInput(summary.totalBudgetCents, data.currency) : '');
                  setEditingTotal(true);
                }}
              >
                <span>{money(summary.totalBudgetCents)}</span>
                {!readOnly && <EditIcon size={12} />}
              </button>
            )
          }
          sub={summary.remainingBudgetCents >= 0 ? `${money(summary.remainingBudgetCents)} livres` : `${money(-summary.remainingBudgetCents)} acima`}
        />
        <EventFigure
          label="Contratado"
          value={money(summary.contractedCents)}
          tone={overBudget ? 'danger' : undefined}
          sub={summary.totalBudgetCents > 0 ? `${pctBudget}% do total` : plural(summary.vendorsContracted, 'fechado', 'fechados')}
        />
        <EventFigure label="Pago" value={money(summary.paidCents)} sub={summary.contractedCents > 0 ? `${Math.round((summary.paidCents / summary.contractedCents) * 100)}% do contratado` : 'Nada contratado'} />
        <EventFigure
          label="A pagar"
          value={money(summary.pendingCents)}
          sub={summary.overdueCents > 0 ? <span className="ev-txt-danger">{money(summary.overdueCents)} vencidos</span> : 'Sem atrasos'}
        />
        <EventFigure
          label="Por convidado"
          value={money(summary.costPerGuestCents)}
          sub={summary.guestsConfirmedPeople > 0
            ? plural(summary.guestsConfirmedPeople, 'confirmado', 'confirmados')
            : plural(data.expectedGuests, 'previsto', 'previstos')}
        />
      </section>

      {line && (
        <EventSection title="Até o dia do evento">
          <EventMoneyFlow line={line} contractedCents={summary.contractedCents} currency={data.currency} active={flowAt} onActive={setFlowAt} />
        </EventSection>
      )}

      <div className="ev-overview-grid">
        <div className="ev-overview-col">
          <EventSection
            title="Pagamentos"
            action={cashflow.length > 0 && (
              <EventSelect
                label="Filtrar parcelas"
                value={flowFilter}
                onChange={setFlowFilter}
                options={[['all', 'Todas'], ['pending', 'A pagar'], ['overdue', 'Vencidas'], ['paid', 'Pagas']]}
              />
            )}
          >
            {cashflow.length === 0 ? (
              <EventEmpty title="Nenhuma parcela ainda.">
                Em Fornecedores, edite quem você fechou e use “Gerar parcelas automaticamente”.
              </EventEmpty>
            ) : (
              <>
                {!readOnly && unlinkedPendingCount > 0 && (
                  <div className="ev-offer">
                    <span>{plural(unlinkedPendingCount, 'parcela em aberto fora', 'parcelas em aberto fora')} de Finanças</span>
                    <button type="button" className="ev-btn ev-btn--sm" onClick={onSyncAllPendingToFinances}>Lançar todas em Finanças</button>
                  </div>
                )}
                {filteredCashflow.length === 0 && <EventEmpty title="Nenhuma parcela neste filtro." />}
                {filteredCashflow.map((month) => (
                  <section key={month.monthKey} className="ev-month">
                    <h3>
                      {month.label}
                      <span>{money(month.rows.reduce((sum, r) => sum + r.payment.amountCents, 0))}</span>
                    </h3>
                    <ul className="ev-list">
                      {month.rows.map((row) => {
                        const vendor = vendorById.get(row.vendorId);
                        return (
                          <EventPaymentRow
                            key={row.payment.id}
                            payment={row.payment}
                            title={row.vendorName}
                            currency={data.currency}
                            todayIso={todayIso}
                            readOnly={readOnly || !vendor}
                            pointed={flowPoint?.payments.some((p) => p.id === row.payment.id)}
                            onPoint={(on) => pointAt(row.payment.id, on)}
                            onToggle={() => onTogglePaymentPaid(row.vendorId, row.payment.id)}
                            onSync={() => vendor && onSyncPaymentToFinances(vendor, row.payment)}
                          />
                        );
                      })}
                    </ul>
                  </section>
                ))}
              </>
            )}
          </EventSection>
        </div>

        <div className="ev-overview-col">
          <EventSection
            title="Por categoria"
            action={
              <button type="button" className="ev-link-action" onClick={onExportBudgetCsv}>
                <DownloadIcon size={12} /> CSV
              </button>
            }
          >
            <ul className="ev-budget">
              {budgetBars(shownRows).map(({ row: cat, ...bar }) => {
                const over = cat.plannedCents > 0 && cat.contractedCents > cat.plannedCents;
                return (
                  <li key={cat.category}>
                    <EventCategoryBadge category={cat.category} />
                    <span>{cat.label}</span>
                    {editingCat === cat.category && !readOnly ? (
                      <form className="ev-edit-sum" onSubmit={(e) => handleSaveCat(e, cat.category)}>
                        <input className="ev-input" aria-label={`Teto de ${cat.label}`} value={catDraft} onChange={(e) => setCatDraft(e.target.value)} autoFocus />
                        <button type="submit" className="ev-btn ev-btn--sm ev-btn--primary">OK</button>
                      </form>
                    ) : (
                      <button
                        type="button"
                        className={`ev-link-plain ev-cat-sum${over ? ' ev-txt-danger' : ''}`}
                        disabled={readOnly}
                        title={readOnly ? undefined : 'Mudar o teto'}
                        onClick={() => {
                          setCatDraft(cat.plannedCents > 0 ? formatCentsForInput(cat.plannedCents, data.currency) : '');
                          setEditingCat(cat.category);
                        }}
                      >
                        {cat.contractedCents > 0 || cat.plannedCents > 0 ? money(cat.contractedCents) : ''}
                        {cat.plannedCents > 0 ? ` de ${money(cat.plannedCents)}` : readOnly ? '' : cat.contractedCents > 0 ? ', sem teto' : 'Pôr teto'}
                      </button>
                    )}
                    <EventBudgetBar bar={bar} />
                  </li>
                );
              })}
            </ul>
            <div className="ev-section-foot">
              {usedRows.length > 0 && usedRows.length < categoryRows.length && (
                <button type="button" className="ev-link-action" aria-expanded={showAllCats} onClick={() => setShowAllCats((v) => !v)}>
                  {showAllCats ? 'Só as usadas' : `Mostrar todas (${categoryRows.length})`}
                </button>
              )}
              {!readOnly && summary.totalBudgetCents > 0 && (
                <button type="button" className="ev-link-action" title="Reparte o orçamento total entre as categorias" onClick={onRedistributeBudgets}>
                  Distribuir orçamento
                </button>
              )}
            </div>
          </EventSection>

          <EventSection
            title="Entradas"
            count={contributions.length > 0 ? `${money(summary.contributionsReceivedCents)} de ${money(summary.contributionsPlannedCents)}` : undefined}
            action={!readOnly && (
              <button type="button" className="ev-link-action" onClick={onAddContribution}>
                <PlusIcon size={12} /> Aporte
              </button>
            )}
          >
            {contributions.length === 0 ? (
              <EventEmpty title="Nenhum aporte ainda.">Ajuda da família, depósito do mês ou presente em dinheiro.</EventEmpty>
            ) : (
              <ul className="ev-list">
                {contributions.map((c) => (
                  <EventRow
                    key={c.id}
                    name={c.label}
                    done={c.received}
                    check={
                      <EventCheck
                        done={c.received}
                        disabled={readOnly}
                        label={c.received ? `Marcar ${c.label} como pendente` : `Confirmar recebimento de ${c.label}`}
                        onToggle={() => onToggleContributionReceived(c.id)}
                      />
                    }
                    title={c.label}
                    meta={<><span>{c.contributor}</span><span>{formatEventShortDatePt(c.date)}</span></>}
                    side={<strong>{money(c.amountCents)}</strong>}
                    onDelete={readOnly ? undefined : () => onDeleteContribution(c.id)}
                  />
                ))}
              </ul>
            )}
          </EventSection>
        </div>
      </div>

      <div className="ev-overview-grid ev-overview-grid--even">
        <EventSection title="Quanto guardar por mês" className="ev-savings-card">
          <p className="ev-say">
            {savings.remainingToSaveCents > 0 ? (
              <>
                <strong>{money(savings.monthlyTargetCents)} por mês</strong>, durante {plural(savings.monthsLeft, 'mês', 'meses')}, cobrem os {money(savings.remainingToSaveCents)} que faltam juntar.
              </>
            ) : (
              <><strong>Nada a juntar.</strong> O que já foi pago e recebido cobre o evento.</>
            )}
          </p>
          <div className="ev-choice">
            <span id="ev-reserve-label">Reserva para imprevistos</span>
            <SegmentedControl
              options={RESERVE_OPTIONS}
              value={String(data.contingencyPct ?? 0)}
              onChange={(pct) => !readOnly && onUpdateContingencyPct(Number(pct))}
              ariaLabel="Percentual de reserva"
            />
          </div>
          <p className="ev-more-line">
            {money(savings.baseCents)} do evento, mais {money(savings.contingencyCents)} de reserva, menos {money(savings.coveredCents)} já pagos ou recebidos.
          </p>
        </EventSection>

        <EventSection title="E se vier mais gente?" className="ev-sim-card">
          <p className="ev-say">
            <strong>Com {simGuests} convidados, {money(scenario.simulatedTotalCents)}</strong>
            {scenario.deltaCents !== 0 && `, ${money(Math.abs(scenario.deltaCents))} a ${scenario.deltaCents > 0 ? 'mais' : 'menos'} que com ${scenario.baseGuests}`}.
          </p>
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
          <p className="ev-more-line">
            {money(scenario.costPerGuestCents)} por pessoa. Com a reserva, {money(scenario.withContingencyCents)}.
            {scenario.affectedVendors.length > 0 && (
              <>
                {' '}Muda em {scenario.affectedVendors
                  .map((av) => `${av.name} (${av.deltaCents >= 0 ? '+' : '−'}${money(Math.abs(av.deltaCents))}${av.estimated ? ', estimado' : ''})`)
                  .join(', ')}.
              </>
            )}
          </p>
        </EventSection>

        <EventSection title="Quem paga">
          <PayerSplit
            rows={payerInfo.rows}
            unassignedCents={payerInfo.unassignedCents}
            currency={data.currency}
            onRemove={readOnly ? undefined : onRemovePayer}
          />
          {!readOnly && (
            <form className="ev-add-line" onSubmit={handleAddPayerSubmit}>
              <PlusIcon size={14} />
              <input
                placeholder="Novo pagador, como “Pais da noiva”"
                aria-label="Novo pagador"
                value={newPayerDraft}
                onChange={(e) => setNewPayerDraft(e.target.value)}
              />
              {newPayerDraft.trim() && <button type="submit" className="ev-btn ev-btn--sm">Adicionar</button>}
            </form>
          )}
        </EventSection>
      </div>
    </div>
  );
}
