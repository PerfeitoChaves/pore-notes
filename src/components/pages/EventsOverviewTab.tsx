import {
  diffDaysIso,
  formatCountdownLabel,
  formatEventDatePt,
  formatEventShortDatePt,
  getEventCategorySummary,
  getEventPhaseMeta,
  summarizeEvent,
  type EventCategoryId,
  type EventData,
} from '../../lib/events';
import { formatMoney } from '../../lib/finances';
import { CalendarIcon, PlusIcon } from '../Icons';

export type EventsTabId = 'overview' | 'schedule' | 'vendors' | 'finances' | 'guests';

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
}) {
  const summary = summarizeEvent(data, todayIso);
  const categories = getEventCategorySummary(data);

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
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {/* Hero Banner */}
      <section className="ev-hero">
        <div className="ev-hero-main">
          <span className="ev-countdown-pill">
            <CalendarIcon size={14} />
            <span>{formatCountdownLabel(summary.countdownDays)}</span>
          </span>
          <div className="ev-hero-meta">
            <strong>
              {formatEventDatePt(data.eventDate)}
              {data.eventTime ? ` às ${data.eventTime}` : ''}
            </strong>
            <span>
              {data.venueName
                ? `${data.venueName}${data.venueAddress ? ` · ${data.venueAddress}` : ''}`
                : 'Local ainda não definido — clique em “Detalhes” para preencher.'}
            </span>
          </div>
        </div>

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
      </section>

      {/* 4 KPI Cards */}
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
              ? `${budgetPct}% de ${formatMoney(summary.totalBudgetCents, data.currency)}`
              : 'Defina um orçamento total em Finanças'}
          </span>
        </div>

        <div className="ev-kpi-card">
          <span className="ev-kpi-label">Pagamentos</span>
          <span className="ev-kpi-value ev-kpi-value--ok">
            {formatMoney(summary.paidCents, data.currency)}
          </span>
          <div className="ev-progress">
            <div className="ev-progress-fill ev-progress-fill--ok" style={{ width: `${paidPct}%` }} />
          </div>
          <span className="ev-kpi-sub">
            {summary.overdueCount > 0
              ? `${summary.overdueCount} vencida(s) · ${formatMoney(summary.pendingCents, data.currency)} pendente`
              : `${formatMoney(summary.pendingCents, data.currency)} a pagar`}
          </span>
        </div>

        <div className="ev-kpi-card">
          <span className="ev-kpi-label">Preparação</span>
          <span className="ev-kpi-value">{milestonePct}%</span>
          <div className="ev-progress">
            <div className="ev-progress-fill" style={{ width: `${milestonePct}%` }} />
          </div>
          <span className="ev-kpi-sub">
            {summary.milestonesDone}/{summary.milestonesTotal} tarefas · {summary.vendorsContracted} fechados
          </span>
        </div>

        <div className="ev-kpi-card">
          <span className="ev-kpi-label">Convidados</span>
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

      {/* Two-Column Details */}
      <div className="ev-two-col">
        <section className="ev-card">
          <div className="ev-card-head">
            <h2 className="ev-card-title">Próximos passos & Datas</h2>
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
            <h2 className="ev-card-title">Orçamento por categoria</h2>
            <button type="button" className="ev-btn ev-btn--sm ev-btn--ghost" onClick={() => onNavigateTab('finances')}>
              Abrir Finanças
            </button>
          </div>
          {categories.length === 0 ? (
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
                        <span className="ev-cat-dot" style={{ background: cat.color }} />
                        <span>{cat.shortLabel}</span>
                        {cat.quotingCount > 0 && (
                          <span className="ev-badge ev-badge--info">{cat.quotingCount} cotação</span>
                        )}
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
                        style={{
                          width: `${pct}%`,
                          ...(isOver ? {} : { background: cat.color }),
                        }}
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
          <p style={{ margin: 0, fontSize: '0.88rem', lineHeight: 1.55, color: 'var(--ink-secondary)', whiteSpace: 'pre-wrap' }}>
            {data.notes}
          </p>
        </section>
      )}
    </div>
  );
}
