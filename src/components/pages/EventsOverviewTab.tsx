import {
  buildGoogleMapsUrl,
  diffDaysIso,
  formatCountdownLabel,
  formatEventDatePt,
  formatEventShortDatePt,
  getEventCategorySummary,
  getEventMonthlyCashflow,
  getEventPhaseMeta,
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
import { CalendarIcon, MapPinIcon, PlusIcon, SparklesIcon } from '../Icons';
import { EventCategoryBadge, EventSubIcon } from './EventIcons';
import { EventBudgetDonutChart, EventCashflowBarChart, ReadinessRingChart } from './EventsCharts';

export type EventsTabId = EventInsightTab;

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
  const summary = summarizeEvent(data, todayIso);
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
  const paidPct =
    summary.contractedCents > 0
      ? Math.min(100, Math.round((summary.paidCents / summary.contractedCents) * 100))
      : 0;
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

  return (
    <div className="ev-stack">
      {/* Editorial Hero Banner */}
      <section className="ev-hero ev-hero--command">
        <div className="ev-hero-main">
          <div className="ev-hero-top-row">
            <span className="ev-countdown-pill">
              <CalendarIcon size={14} />
              <span>{formatCountdownLabel(countdownDays)}</span>
            </span>
            {data.dressCode && <span className="ev-badge">Traje: {data.dressCode}</span>}
            {data.eventStyle && <span className="ev-badge">{data.eventStyle}</span>}
          </div>

          {countdownDays !== null && countdownDays > 0 && (
            <div className="ev-countdown-blocks" aria-hidden="true">
              {monthsPart > 0 && (
                <div className="ev-cd-unit">
                  <strong>{monthsPart}</strong>
                  <span>{monthsPart === 1 ? 'mês' : 'meses'}</span>
                </div>
              )}
              <div className="ev-cd-unit">
                <strong>{monthsPart > 0 ? daysPart : countdownDays}</strong>
                <span>{(monthsPart > 0 ? daysPart : countdownDays) === 1 ? 'dia' : 'dias'}</span>
              </div>
              <div className="ev-cd-unit ev-cd-unit--muted">
                <strong>{countdownDays}</strong>
                <span>dias totais</span>
              </div>
            </div>
          )}

          <div className="ev-hero-meta">
            <strong>
              {formatEventDatePt(data.eventDate)}
              {data.eventTime ? ` às ${data.eventTime}` : ''}
            </strong>
            <div className="ev-hero-venues">
              {data.ceremonyVenueName && (
                <span className="ev-venue-line">
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    <EventSubIcon kind="ceremony_venue" size={14} />
                    <span>
                      Cerimônia: <b>{data.ceremonyVenueName}</b>
                      {data.ceremonyTime ? ` (${data.ceremonyTime})` : ''}
                    </span>
                  </span>
                  {ceremonyMaps && (
                    <a className="ev-link-pill" href={ceremonyMaps} target="_blank" rel="noopener noreferrer">
                      <MapPinIcon size={12} />
                      <span>Maps</span>
                    </a>
                  )}
                </span>
              )}
              <span className="ev-venue-line">
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  <EventSubIcon kind="reception_venue" size={14} />
                  <span>
                    {data.venueName
                      ? `${data.ceremonyVenueName ? 'Recepção: ' : ''}${data.venueName}${data.venueAddress ? ` · ${data.venueAddress}` : ''}`
                      : 'Local ainda não definido — clique em “Detalhes” para preencher.'}
                  </span>
                </span>
                {receptionMaps && (
                  <a className="ev-link-pill" href={receptionMaps} target="_blank" rel="noopener noreferrer">
                    <MapPinIcon size={12} />
                    <span>Maps</span>
                  </a>
                )}
              </span>
            </div>
          </div>

          {data.palette && data.palette.length > 0 && (
            <div className="ev-hero-palette" aria-label="Paleta de cores do evento">
              {data.palette.slice(0, 6).map((sw) => (
                <span key={sw.id} className="ev-hero-swatch" title={`${sw.name} (${sw.hex})`}>
                  <i style={{ background: sw.hex }} />
                  <span>{sw.name}</span>
                </span>
              ))}
            </div>
          )}

          {!readOnly && (
            <div className="ev-hero-actions">
              <button type="button" className="ev-btn ev-btn--primary" onClick={onQuickAddVendor}>
                <PlusIcon size={14} />
                <span>Fornecedor</span>
              </button>
              <button type="button" className="ev-btn" onClick={onQuickAddDate}>
                <PlusIcon size={14} />
                <span>Data</span>
              </button>
              <button type="button" className="ev-btn" onClick={onQuickAddMilestone}>
                <PlusIcon size={14} />
                <span>Tarefa</span>
              </button>
              <button type="button" className="ev-btn" onClick={onQuickAddGuest}>
                <PlusIcon size={14} />
                <span>Convidado</span>
              </button>
            </div>
          )}
        </div>

        <ReadinessRingChart readiness={readiness} />
      </section>

      {/* Central de Alertas & Inteligência */}
      <section className="ev-insights-strip" aria-label="Central de alertas e inteligência">
        <div className="ev-insights-head">
          <SparklesIcon size={14} />
          <span>Central de Alertas ({insights.length})</span>
        </div>
        <div className="ev-insights-grid">
          {insights.slice(0, 6).map((ins) => (
            <div key={ins.id} className={`ev-insight-card ev-insight-card--${ins.severity}`}>
              <div className="ev-insight-copy">
                <strong>{ins.title}</strong>
                <span>{ins.detail}</span>
              </div>
              <button
                type="button"
                className="ev-btn ev-btn--sm"
                onClick={() => {
                  if (ins.filterCategory && ins.targetTab === 'vendors') {
                    onFilterVendorsCategory(ins.filterCategory);
                  } else {
                    onNavigateTab(ins.targetTab);
                  }
                }}
              >
                {ins.actionLabel}
              </button>
            </div>
          ))}
        </div>
      </section>

      {/* 4 Executive KPI Cards */}
      <div className="ev-kpi-grid">
        <div className="ev-kpi-card">
          <span className="ev-kpi-label">Orçamento contratado</span>
          <span className={`ev-kpi-value${overBudget ? ' ev-kpi-value--danger' : ''}`}>
            {formatMoney(summary.contractedCents, data.currency)}
          </span>
          <div className="ev-progress">
            <div
              className={`ev-progress-fill${overBudget ? ' ev-progress-fill--danger' : ''}`}
              style={{ width: `${budgetPct}%` }}
            />
          </div>
          <span className="ev-kpi-sub">
            {summary.totalBudgetCents > 0
              ? `${budgetPct}% de ${formatMoney(summary.totalBudgetCents, data.currency)} · Reserva +${formatMoney(savings.contingencyCents, data.currency)}`
              : 'Defina um orçamento total em Finanças'}
          </span>
        </div>

        <div className="ev-kpi-card">
          <span className="ev-kpi-label">Pagamentos & Poupança</span>
          <span className="ev-kpi-value ev-kpi-value--ok">
            {formatMoney(summary.paidCents, data.currency)}
          </span>
          <div className="ev-progress">
            <div className="ev-progress-fill ev-progress-fill--ok" style={{ width: `${paidPct}%` }} />
          </div>
          <span className="ev-kpi-sub">
            {savings.monthlyTargetCents > 0
              ? `Meta: ${formatMoney(savings.monthlyTargetCents, data.currency)}/mês (${savings.monthsLeft}m)`
              : summary.overdueCount > 0
                ? `${summary.overdueCount} vencida(s)`
                : 'Meta concluída'}
          </span>
        </div>

        <div className="ev-kpi-card">
          <span className="ev-kpi-label">Preparação & Essenciais</span>
          <span className="ev-kpi-value">{milestonePct}%</span>
          <div className="ev-progress">
            <div className="ev-progress-fill" style={{ width: `${milestonePct}%` }} />
          </div>
          <span className="ev-kpi-sub">
            {coverage.length > 0
              ? `${essentialDone}/${coverage.length} essenciais · ${summary.milestonesDone}/${summary.milestonesTotal} tarefas`
              : `${summary.milestonesDone}/${summary.milestonesTotal} tarefas · ${summary.vendorsContracted} fechados`}
          </span>
        </div>

        <div className="ev-kpi-card">
          <span className="ev-kpi-label">Convidados & Custo/Pess.</span>
          <span className="ev-kpi-value">
            {summary.guestsConfirmedPeople}
            {guestTarget > 0 ? ` / ${guestTarget}` : ''}
          </span>
          <div className="ev-progress">
            <div className="ev-progress-fill" style={{ width: `${guestPct}%` }} />
          </div>
          <span className="ev-kpi-sub">
            {summary.costPerGuestCents > 0
              ? `~${formatMoney(summary.costPerGuestCents, data.currency)} por pessoa`
              : `${summary.guestsTotalPeople} cadastrados`}
          </span>
        </div>
      </div>

      {/* Charts Two-Column */}
      <div className="ev-two-col ev-two-col--even">
        <section className="ev-card">
          <div className="ev-card-head">
            <h2 className="ev-card-title">Distribuição por categoria</h2>
            <button type="button" className="ev-btn ev-btn--sm ev-btn--ghost" onClick={() => onNavigateTab('finances')}>
              Abrir Finanças
            </button>
          </div>
          <EventBudgetDonutChart
            categories={categories}
            currency={data.currency}
            totalBudgetCents={summary.totalBudgetCents}
            onSelectCategory={onFilterVendorsCategory}
          />
        </section>

        <section className="ev-card">
          <div className="ev-card-head">
            <h2 className="ev-card-title">Fluxo mensal de pagamentos</h2>
            <button type="button" className="ev-btn ev-btn--sm ev-btn--ghost" onClick={() => onNavigateTab('finances')}>
              Detalhar
            </button>
          </div>
          <EventCashflowBarChart cashflow={cashflow} currency={data.currency} />
        </section>
      </div>

      {/* Coverage Radar + Next Items */}
      <div className="ev-two-col">
        <section className="ev-card">
          <div className="ev-card-head">
            <h2 className="ev-card-title">Próximos passos, Datas & Parcelas</h2>
            <button type="button" className="ev-btn ev-btn--sm ev-btn--ghost" onClick={() => onNavigateTab('schedule')}>
              Ver tudo
            </button>
          </div>
          {nextItems.length === 0 ? (
            <div className="ev-empty">
              <strong>Tudo em dia por aqui.</strong>
              <span>Adicione datas importantes, tarefas ou parcelas para acompanhar os próximos prazos.</span>
            </div>
          ) : (
            <ul className="ev-row-list">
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
                  <li key={item.key} className="ev-row">
                    {item.onToggle && (
                      <button
                        type="button"
                        className="ev-check"
                        onClick={item.onToggle}
                        aria-label={`Concluir ${item.title}`}
                      />
                    )}
                    <div className="ev-row-body">
                      <button
                        type="button"
                        className="ev-kpi-edit-btn"
                        style={{ display: 'block', width: '100%' }}
                        onClick={item.onOpen}
                      >
                        <span className="ev-row-title">{item.title}</span>
                      </button>
                      <div className="ev-row-meta">
                        <span className={`ev-badge${item.overdue ? ' ev-badge--danger' : days === 0 ? ' ev-badge--warn' : ''}`}>
                          {whenLabel} · {formatEventShortDatePt(item.date)}
                        </span>
                        <span className="ev-badge">{item.kindLabel}</span>
                        {item.meta && <span>{item.meta}</span>}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <section className="ev-card">
          <div className="ev-card-head">
            <h2 className="ev-card-title">
              {coverage.length > 0 ? 'Radar de fornecedores essenciais' : 'Orçamento por categoria'}
            </h2>
            <button type="button" className="ev-btn ev-btn--sm ev-btn--ghost" onClick={() => onNavigateTab('vendors')}>
              Fornecedores
            </button>
          </div>
          {coverage.length > 0 ? (
            <div className="ev-coverage-grid">
              {coverage.map((c) => (
                <div
                  key={`${c.slot.category}:${c.slot.itemName}`}
                  className={`ev-coverage-pill${c.contracted ? ' is-done' : c.quoting ? ' is-quoting' : ''}`}
                >
                  <div className="ev-coverage-info" style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <EventCategoryBadge category={c.slot.category} size="xs" />
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 1, minWidth: 0 }}>
                      <strong>{c.slot.itemName}</strong>
                      <span>
                        {c.contracted
                          ? c.vendors[0]?.vendorName || 'Fechado'
                          : c.quoting
                            ? `${c.vendors.length} cotação(ões)`
                            : `Ideal: ${c.slot.criticalByMonthsBefore}m antes`}
                      </span>
                    </div>
                  </div>
                  {!c.contracted && !readOnly ? (
                    <button
                      type="button"
                      className="ev-btn ev-btn--sm"
                      onClick={() => onQuoteEssentialSlot(c.slot.category, c.slot.itemName)}
                    >
                      + Cotar
                    </button>
                  ) : (
                    <span className={`ev-badge${c.contracted ? ' ev-badge--ok' : ''}`}>
                      {c.contracted ? 'Fechado' : 'Pendente'}
                    </span>
                  )}
                </div>
              ))}
            </div>
          ) : categories.length === 0 ? (
            <div className="ev-empty">
              <strong>Sem categorias com valores ainda.</strong>
              <span>Adicione fornecedores ou tetos por categoria na aba Finanças.</span>
            </div>
          ) : (
            <div className="ev-cat-list">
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
                    <div className="ev-progress">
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

      {data.notes && (
        <section className="ev-card">
          <div className="ev-card-head">
            <h2 className="ev-card-title">Notas gerais</h2>
          </div>
          <p className="ev-notes-prose">{data.notes}</p>
        </section>
      )}
    </div>
  );
}
