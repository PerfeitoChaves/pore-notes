import { useState } from 'react';
import {
  buildGoogleMapsUrl,
  diffDaysIso,
  formatCountdownLabel,
  formatEventDatePt,
  formatEventShortDatePt,
  getEventCategorySummary,
  getEventMonthlyCashflow,
  getEventPhaseMeta,
  resolveEventModules,
  summarizeEvent,
  type EventCategoryId,
  type EventData,
} from '../../lib/events';
import {
  computeEventReadiness,
  computeSavingsPlan,
  generateEventInsights,
  getEssentialCoverage,
  type EventInsightTab,
} from '../../lib/eventsAnalytics';
import { formatMoney } from '../../lib/finances';
import { CheckIcon, ChevronRightIcon, MapPinIcon, PlusIcon } from '../Icons';
import { PoreMeter } from '../PoreMeter';
import { SegmentedControl } from '../SegmentedControl';
import { EventCategoryBadge } from './EventIcons';
import { EventBudgetDonutChart, EventCashflowBarChart, ReadinessRingChart } from './EventsCharts';

export type EventsTabId = EventInsightTab;

const CHART_TAB_OPTIONS = [
  { value: 'donut' as const, label: 'Por categoria' },
  { value: 'cashflow' as const, label: 'Fluxo mensal' },
];

export function EventsOverviewTab({
  data,
  todayIso,
  readOnly,
  onNavigateTab,
  onQuickAddVendor,
  onQuickAddDate,
  onQuickAddMilestone,
  onQuickAddGuest,
  onToggleDate,
  onToggleMilestone,
  onTogglePaymentPaid,
  onFilterVendorsCategory,
  onQuoteEssentialSlot,
}: {
  data: EventData;
  todayIso: string;
  readOnly: boolean;
  onNavigateTab: (tab: EventsTabId) => void;
  onQuickAddVendor: () => void;
  onQuickAddDate: () => void;
  onQuickAddMilestone: () => void;
  onQuickAddGuest: () => void;
  onToggleDate: (id: string) => void;
  onToggleMilestone: (id: string) => void;
  onTogglePaymentPaid: (vendorId: string, paymentId: string) => void;
  onFilterVendorsCategory: (category: EventCategoryId) => void;
  onQuoteEssentialSlot: (category: EventCategoryId, itemName: string) => void;
}) {
  const [chartView, setChartView] = useState<'donut' | 'cashflow'>('donut');

  const summary = summarizeEvent(data, todayIso);
  const modules = resolveEventModules(data);
  const categories = getEventCategorySummary(data);
  const cashflow = getEventMonthlyCashflow(data, todayIso);
  const readiness = computeEventReadiness(data, todayIso);
  const insights = generateEventInsights(data, todayIso);
  const savings = computeSavingsPlan(data, todayIso);
  const coverage = data.preset === 'wedding' ? getEssentialCoverage(data) : [];
  const essentialDone = coverage.filter((c) => c.contracted).length;

  const budgetPct =
    summary.totalBudgetCents > 0
      ? Math.min(100, Math.round((summary.contractedCents / summary.totalBudgetCents) * 100))
      : 0;
  const overBudget =
    summary.totalBudgetCents > 0 && summary.contractedCents > summary.totalBudgetCents;
  const milestonePct =
    summary.milestonesTotal > 0
      ? Math.round((summary.milestonesDone / summary.milestonesTotal) * 100)
      : 0;
  const guestTarget = data.expectedGuests || summary.guestsTotalPeople;
  const guestPct =
    guestTarget > 0 ? Math.min(100, Math.round((summary.guestsConfirmedPeople / guestTarget) * 100)) : 0;

  const countdownDays = summary.countdownDays;
  const monthsPart = countdownDays !== null && countdownDays > 0 ? Math.floor(countdownDays / 30) : 0;
  const daysPart = countdownDays !== null && countdownDays > 0 ? countdownDays % 30 : 0;

  const receptionMaps = buildGoogleMapsUrl(
    [data.venueName, data.venueAddress].filter(Boolean).join(', '),
  );
  const ceremonyMaps = buildGoogleMapsUrl(
    [data.ceremonyVenueName, data.ceremonyVenueAddress].filter(Boolean).join(', '),
  );

  type NextItem = {
    key: string;
    date: string;
    kindLabel: string;
    title: string;
    meta?: string;
    overdue: boolean;
    onToggle?: () => void;
    onOpen: () => void;
  };

  const nextItems: NextItem[] = [];
  for (const d of data.dates) {
    if (d.done) continue;
    nextItems.push({
      key: `dt:${d.id}`,
      date: d.date,
      kindLabel: 'Data',
      title: d.title,
      meta: d.time ? `${d.time}${d.location ? ` · ${d.location}` : ''}` : d.location,
      overdue: d.date < todayIso,
      onToggle: readOnly ? undefined : () => onToggleDate(d.id),
      onOpen: () => onNavigateTab('schedule'),
    });
  }
  for (const m of data.milestones) {
    if (m.done || !m.dueDate) continue;
    nextItems.push({
      key: `ms:${m.id}`,
      date: m.dueDate,
      kindLabel: getEventPhaseMeta(m.phase).shortLabel,
      title: m.title,
      meta: m.owner,
      overdue: m.dueDate < todayIso,
      onToggle: readOnly ? undefined : () => onToggleMilestone(m.id),
      onOpen: () => onNavigateTab('schedule'),
    });
  }
  for (const v of data.vendors) {
    if (v.status === 'descartado') continue;
    for (const p of v.payments) {
      if (p.paid) continue;
      nextItems.push({
        key: `pay:${p.id}`,
        date: p.dueDate,
        kindLabel: 'Parcela',
        title: `${v.vendorName} · ${p.label}`,
        meta: `${v.itemName} · ${formatMoney(p.amountCents, data.currency)}`,
        overdue: p.dueDate < todayIso,
        onToggle: readOnly ? undefined : () => onTogglePaymentPaid(v.id, p.id),
        onOpen: () => onNavigateTab('finances'),
      });
    }
  }
  nextItems.sort((a, b) => a.date.localeCompare(b.date));

  const vendorContractPct =
    summary.vendorsTotal > 0 ? Math.round((summary.vendorsContracted / summary.vendorsTotal) * 100) : 0;

  return (
    <div className="ev-stack">
      {/* Structured Overview Summary Block */}
      <section className="ev-hero ev-hero--minimal" aria-label="Resumo do evento">
        <div className="ev-summary-strip">
          <div className="ev-summary-cell">
            <span className="ev-kpi-label">Contagem</span>
            <strong className="ev-summary-val">{formatCountdownLabel(countdownDays)}</strong>
            <span className="ev-kpi-sub">
              {monthsPart > 0
                ? `${monthsPart} ${monthsPart === 1 ? 'mês' : 'meses'} e ${daysPart}d · ${formatEventDatePt(data.eventDate)}`
                : formatEventDatePt(data.eventDate)}
            </span>
          </div>

          <div className="ev-summary-cell">
            <span className="ev-kpi-label">Orçamento</span>
            <strong className={`ev-summary-val${overBudget ? ' ev-kpi-value--danger' : ''}`}>
              {formatMoney(summary.contractedCents, data.currency)}
            </strong>
            <div className="ev-progress ev-progress--xs">
              <div
                className={`ev-progress-fill${overBudget ? ' ev-progress-fill--danger' : ''}`}
                style={{ width: `${budgetPct}%` }}
              />
            </div>
            <span className="ev-kpi-sub">
              {summary.totalBudgetCents > 0
                ? `${budgetPct}% de ${formatMoney(summary.totalBudgetCents, data.currency)}`
                : 'Defina teto em Orçamento'}
            </span>
          </div>

          <div className="ev-summary-cell">
            <span className="ev-kpi-label">Preparação</span>
            <strong className="ev-summary-val">{readiness.score}%</strong>
            <div className="ev-progress ev-progress--xs">
              <div className="ev-progress-fill" style={{ width: `${milestonePct}%` }} />
            </div>
            <span className="ev-kpi-sub">
              {coverage.length > 0
                ? `${essentialDone}/${coverage.length} essenciais · ${summary.milestonesDone}/${summary.milestonesTotal} tarefas`
                : `${summary.milestonesDone}/${summary.milestonesTotal} tarefas`}
            </span>
          </div>

          {modules.guests ? (
            <div className="ev-summary-cell">
              <span className="ev-kpi-label">Convidados</span>
              <strong className="ev-summary-val">
                {summary.guestsConfirmedPeople}
                {guestTarget > 0 ? ` / ${guestTarget}` : ''}
              </strong>
              <div className="ev-progress ev-progress--xs">
                <div className="ev-progress-fill" style={{ width: `${guestPct}%` }} />
              </div>
              <span className="ev-kpi-sub">
                {summary.costPerGuestCents > 0
                  ? `~${formatMoney(summary.costPerGuestCents, data.currency)}/pessoa`
                  : `${summary.guestsTotalPeople} cadastrados`}
              </span>
            </div>
          ) : (
            <div className="ev-summary-cell">
              <span className="ev-kpi-label">Fornecedores</span>
              <strong className="ev-summary-val">
                {summary.vendorsContracted}
                {summary.vendorsTotal > 0 ? ` / ${summary.vendorsTotal}` : ''}
              </strong>
              <div className="ev-progress ev-progress--xs">
                <div className="ev-progress-fill" style={{ width: `${vendorContractPct}%` }} />
              </div>
              <span className="ev-kpi-sub">
                {summary.vendorsQuoting > 0
                  ? `${summary.vendorsQuoting} em cotação`
                  : 'Nenhum em cotação'}
              </span>
            </div>
          )}
        </div>

        <div className="ev-hero-footer">
          <div className="ev-hero-meta-compact">
            {modules.ceremony && data.ceremonyVenueName && (
              <span className="ev-venue-inline">
                Cerimônia: <strong>{data.ceremonyVenueName}</strong>
                {data.ceremonyTime ? ` (${data.ceremonyTime})` : ''}
                {ceremonyMaps && (
                  <a className="ev-inline-link" href={ceremonyMaps} target="_blank" rel="noopener noreferrer">
                    <MapPinIcon size={12} /> Maps
                  </a>
                )}
              </span>
            )}
            <span className="ev-venue-inline">
              {data.venueName ? (
                <>
                  {modules.ceremony && data.ceremonyVenueName ? 'Recepção: ' : ''}
                  <strong>{data.venueName}</strong>
                  {receptionMaps && (
                    <a className="ev-inline-link" href={receptionMaps} target="_blank" rel="noopener noreferrer">
                      <MapPinIcon size={12} /> Maps
                    </a>
                  )}
                </>
              ) : (
                'Local não definido — ajuste em “Personalizar”.'
              )}
            </span>
            {((data.palette && data.palette.length > 0) || data.dressCode) && (
              <span className="ev-venue-inline">
                {data.palette && data.palette.length > 0 && (
                  <span className="ev-dots-palette" aria-label="Paleta de cores">
                    {data.palette.slice(0, 6).map((sw) => (
                      <i key={sw.id} title={`${sw.name} (${sw.hex})`} style={{ background: sw.hex }} />
                    ))}
                  </span>
                )}
                {data.dressCode && <span>Traje: {data.dressCode}</span>}
              </span>
            )}
          </div>

          {!readOnly && (
            <div className="ev-hero-actions">
              <button type="button" className="ev-btn ev-btn--primary ev-btn--sm" onClick={onQuickAddVendor}>
                <PlusIcon size={12} />
                <span>Fornecedor</span>
              </button>
              <button type="button" className="ev-btn ev-btn--sm" onClick={onQuickAddDate}>
                <PlusIcon size={12} />
                <span>Data</span>
              </button>
              <button type="button" className="ev-btn ev-btn--sm" onClick={onQuickAddMilestone}>
                <PlusIcon size={12} />
                <span>Tarefa</span>
              </button>
              {modules.guests && (
                <button type="button" className="ev-btn ev-btn--sm" onClick={onQuickAddGuest}>
                  <PlusIcon size={12} />
                  <span>Convidado</span>
                </button>
              )}
            </div>
          )}
        </div>
      </section>

      {/* Quiet Inline Alerts */}
      {insights.length > 0 && (
        <div className="ev-alerts-strip" aria-label="Central de alertas e inteligência">
          {insights.slice(0, 4).map((ins) => (
            <button
              key={ins.id}
              type="button"
              className={`ev-alert-row ev-alert-row--${ins.severity}`}
              onClick={() => {
                if (ins.filterCategory && ins.targetTab === 'vendors') {
                  onFilterVendorsCategory(ins.filterCategory);
                } else {
                  onNavigateTab(ins.targetTab);
                }
              }}
            >
              <span className="ev-alert-dot" aria-hidden="true" />
              <span className="ev-alert-inline">
                <strong>{ins.title}</strong>
                <span>{ins.detail}</span>
              </span>
              <span className="ev-alert-cta">
                {ins.actionLabel} <ChevronRightIcon size={12} />
              </span>
            </button>
          ))}
        </div>
      )}

      {/* Balanced 2-Column Workspace */}
      <div className="ev-overview-grid">
        <div className="ev-overview-col">
          {/* Próximos passos */}
          <section className="ev-card">
            <div className="ev-card-head">
              <h2 className="ev-card-title">Próximos passos</h2>
              <button type="button" className="ev-link-action" onClick={() => onNavigateTab('schedule')}>
                Ver cronograma <ChevronRightIcon size={12} />
              </button>
            </div>
            {nextItems.length === 0 ? (
              <div className="ev-empty">
                <strong>Tudo em dia por aqui.</strong>
                <span>Adicione datas importantes, tarefas ou parcelas para acompanhar os próximos prazos.</span>
              </div>
            ) : (
              <ul className="ev-flat-list">
                {nextItems.slice(0, 8).map((item) => {
                  const days = diffDaysIso(todayIso, item.date);
                  const whenLabel =
                    days === 0
                      ? 'Hoje'
                      : days === 1
                        ? 'Amanhã'
                        : days < 0
                          ? `Atrasado ${Math.abs(days)}d`
                          : `Em ${days}d`;
                  return (
                    <li key={item.key} className="ev-flat-row">
                      {item.onToggle && (
                        <button
                          type="button"
                          className="ev-check"
                          onClick={item.onToggle}
                          aria-label={`Concluir ${item.title}`}
                        />
                      )}
                      <button type="button" className="ev-flat-row-btn" onClick={item.onOpen}>
                        <span className="ev-row-title">{item.title}</span>
                        <span className="ev-flat-row-meta">
                          <span className={item.overdue ? 'ev-txt-danger' : undefined}>
                            {whenLabel} · {formatEventShortDatePt(item.date)}
                          </span>
                          <span>· {item.kindLabel}</span>
                          {item.meta && <span>· {item.meta}</span>}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          {/* Essential coverage (or category budget summary) */}
          <section className="ev-card">
            <div className="ev-card-head">
              <div>
                <h2 className="ev-card-title">
                  {coverage.length > 0 ? 'Essenciais do casamento' : 'Por categoria'}
                </h2>
                {coverage.length > 0 && (
                  <div className="ev-card-meter-row">
                    <span className="ev-kpi-sub">{essentialDone} de {coverage.length} fechados</span>
                    <PoreMeter
                      done={essentialDone}
                      total={coverage.length}
                      label={`${essentialDone} de ${coverage.length} essenciais fechados`}
                    />
                  </div>
                )}
              </div>
              <button type="button" className="ev-link-action" onClick={() => onNavigateTab('vendors')}>
                Fornecedores <ChevronRightIcon size={12} />
              </button>
            </div>
            {coverage.length > 0 ? (
              <div className="ev-essential-list">
                {coverage.map((c) => (
                  <div
                    key={`${c.slot.category}:${c.slot.itemName}`}
                    className={`ev-essential-row${c.contracted ? ' is-done' : ''}`}
                  >
                    <EventCategoryBadge category={c.slot.category} size="xs" />
                    <div className="ev-essential-copy">
                      <strong>{c.slot.itemName}</strong>
                      <span>
                        {c.contracted
                          ? c.vendors[0]?.vendorName || 'Fechado'
                          : c.quoting
                            ? `${c.vendors.length} cotação(ões)`
                            : `Ideal: ${c.slot.criticalByMonthsBefore}m antes`}
                      </span>
                    </div>
                    {c.contracted ? (
                      <span className="ev-essential-done" role="img" aria-label="Fechado">
                        <CheckIcon size={12} />
                      </span>
                    ) : !readOnly ? (
                      <button
                        type="button"
                        className="ev-link-action"
                        onClick={() => onQuoteEssentialSlot(c.slot.category, c.slot.itemName)}
                      >
                        + Cotar
                      </button>
                    ) : (
                      <span className="ev-kpi-sub">Pendente</span>
                    )}
                  </div>
                ))}
              </div>
            ) : categories.length === 0 ? (
              <div className="ev-empty">
                <strong>Sem categorias com valores ainda.</strong>
                <span>Adicione fornecedores ou tetos por categoria em Orçamento.</span>
              </div>
            ) : (
              <div className="ev-flat-list">
                {categories.slice(0, 8).map((cat) => {
                  const pct =
                    cat.plannedCents > 0
                      ? Math.min(100, Math.round((cat.contractedCents / cat.plannedCents) * 100))
                      : cat.contractedCents > 0
                        ? 100
                        : 0;
                  const isOver = cat.plannedCents > 0 && cat.contractedCents > cat.plannedCents;
                  return (
                    <button
                      key={cat.category}
                      type="button"
                      className="ev-cat-item ev-cat-item--clickable"
                      onClick={() => onFilterVendorsCategory(cat.category)}
                    >
                      <div className="ev-cat-top">
                        <span className="ev-cat-name">
                          <EventCategoryBadge category={cat.category} size="sm" />
                          <span>{cat.shortLabel}</span>
                        </span>
                        <span className="ev-cat-numbers">
                          <strong style={{ color: isOver ? 'var(--ev-danger)' : 'var(--ink-primary)' }}>
                            {formatMoney(cat.contractedCents, data.currency)}
                          </strong>
                          {cat.plannedCents > 0 && <span>/ {formatMoney(cat.plannedCents, data.currency)}</span>}
                        </span>
                      </div>
                      <div className="ev-progress ev-progress--xs">
                        <div
                          className={`ev-progress-fill${isOver ? ' ev-progress-fill--danger' : ''}`}
                          style={{ width: `${pct}%`, ...(isOver ? {} : { background: cat.color }) }}
                        />
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </section>
        </div>

        <div className="ev-overview-col">
          {/* Readiness ring */}
          <section className="ev-card">
            <div className="ev-card-head">
              <h2 className="ev-card-title">Prontidão</h2>
              <span className="ev-kpi-sub">{readiness.label}</span>
            </div>
            <ReadinessRingChart readiness={readiness} />
          </section>

          {/* Unified Finances chart card */}
          <section className="ev-card">
            <div className="ev-card-head">
              <h2 className="ev-card-title">Orçamento & Fluxo</h2>
              <div className="ev-card-head-right">
                <SegmentedControl
                  options={CHART_TAB_OPTIONS}
                  value={chartView}
                  onChange={setChartView}
                  ariaLabel="Alternar gráfico do evento"
                />
                <button type="button" className="ev-link-action" onClick={() => onNavigateTab('finances')}>
                  Abrir <ChevronRightIcon size={12} />
                </button>
              </div>
            </div>

            {chartView === 'donut' ? (
              <EventBudgetDonutChart
                categories={categories}
                currency={data.currency}
                totalBudgetCents={summary.totalBudgetCents}
                onSelectCategory={onFilterVendorsCategory}
              />
            ) : (
              <EventCashflowBarChart cashflow={cashflow} currency={data.currency} />
            )}

            <div className="ev-card-footnote">
              <span>
                Pago: <strong>{formatMoney(summary.paidCents, data.currency)}</strong>
              </span>
              {savings.monthlyTargetCents > 0 && (
                <span>
                  Meta mensal: <strong>{formatMoney(savings.monthlyTargetCents, data.currency)}/mês</strong> ({savings.monthsLeft}m)
                </span>
              )}
            </div>
          </section>

          {data.notes && (
            <section className="ev-card">
              <div className="ev-card-head">
                <h2 className="ev-card-title">Notas gerais</h2>
              </div>
              <p className="ev-notes-prose">{data.notes}</p>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
