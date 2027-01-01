import { useMemo, useState } from 'react';
import {
  buildGoogleMapsUrl,
  formatCountdownLabel,
  getEventCategorySummary,
  getEventPhaseMeta,
  resolveEventModules,
  summarizeEvent,
  type EventCategoryId,
  type EventData,
} from '../../lib/events';
import type { RunUpMark } from '../../lib/eventRunUp';
import {
  computeEventReadiness,
  generateEventInsights,
  getEssentialCoverage,
  type EventInsightTab,
} from '../../lib/eventsAnalytics';
import { formatMoney } from '../../lib/finances';
import { plural } from '../../lib/plural';
import { useMenuButton } from '../ContextMenu';
import { CalendarIcon, ChevronRightIcon, ListChecksIcon, PlusIcon, UsersIcon, WalletIcon } from '../Icons';
import { EventRunUpField, runUpSentence, type PointedDays } from './EventRunUpField';
import { EventBar, EventCheck, EventEmpty, EventFigure, EventRow, EventSection, EventWhen } from './EventsParts';

export type EventsTabId = EventInsightTab;

const NEXT_ROWS = 8;
const SIDE_ROWS = 6;

interface EventDeadline extends RunUpMark {
  kind: string;
  meta?: string;
  onToggle: () => void;
  onOpen: () => void;
}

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
  onOpenDetails,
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
  onOpenDetails: () => void;
}) {
  const [pointed, setPointed] = useState<PointedDays | null>(null);
  const menuButton = useMenuButton();

  const summary = summarizeEvent(data, todayIso);
  const modules = resolveEventModules(data);
  const readiness = computeEventReadiness(data, todayIso);
  const insights = generateEventInsights(data, todayIso).filter((ins) => ins.id !== 'all-good');
  const coverage = data.preset === 'wedding' ? getEssentialCoverage(data) : [];
  const missing = coverage
    .filter((c) => !c.contracted)
    .sort((a, b) => b.slot.criticalByMonthsBefore - a.slot.criticalByMonthsBefore);
  const categories = getEventCategorySummary(data);

  /** Everything with a day of its own, done or not: the dots show both, the list only what is open. */
  const deadlines = useMemo<EventDeadline[]>(() => {
    const all: EventDeadline[] = [
      ...data.dates.map((d) => ({
        key: `dt:${d.id}`,
        date: d.date,
        done: d.done,
        title: d.title,
        kind: 'Data',
        meta: [d.time, d.location].filter(Boolean).join(', ') || undefined,
        onToggle: () => onToggleDate(d.id),
        onOpen: () => onNavigateTab('schedule'),
      })),
      ...data.milestones.flatMap((m) =>
        m.dueDate
          ? [{
              key: `ms:${m.id}`,
              date: m.dueDate,
              done: m.done,
              title: m.title,
              kind: getEventPhaseMeta(m.phase).label,
              meta: m.owner,
              onToggle: () => onToggleMilestone(m.id),
              onOpen: () => onNavigateTab('schedule'),
            }]
          : []),
      ...data.vendors.flatMap((v) =>
        v.status === 'descartado'
          ? []
          : v.payments.map((p) => ({
              key: `pay:${p.id}`,
              date: p.dueDate,
              done: p.paid,
              title: `${p.label}, ${v.vendorName}`,
              kind: 'Pagamento',
              meta: formatMoney(p.amountCents, data.currency),
              onToggle: () => onTogglePaymentPaid(v.id, p.id),
              onOpen: () => onNavigateTab('finances'),
            }))),
    ];
    return all.sort((a, b) => a.date.localeCompare(b.date));
  }, [data, onNavigateTab, onToggleDate, onToggleMilestone, onTogglePaymentPaid]);
  const open = deadlines.filter((d) => !d.done);

  const pctOf = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 100) : 0);
  const overBudget = summary.totalBudgetCents > 0 && summary.contractedCents > summary.totalBudgetCents;
  const guestTarget = data.expectedGuests || summary.guestsTotalPeople;
  const toPay = Math.max(0, summary.contractedCents - summary.paidCents);

  const receptionMaps = buildGoogleMapsUrl([data.venueName, data.venueAddress].filter(Boolean).join(', '));
  const ceremonyMaps = buildGoogleMapsUrl([data.ceremonyVenueName, data.ceremonyVenueAddress].filter(Boolean).join(', '));
  const twoPlaces = modules.ceremony && Boolean(data.ceremonyVenueName);
  const hasDetails = twoPlaces || data.dressCode || data.venueAddress || (data.palette?.length ?? 0) > 0;

  const openAdd = menuButton(() => [
    { label: 'Fornecedor', icon: <WalletIcon size={14} />, onSelect: onQuickAddVendor },
    { label: 'Data importante', icon: <CalendarIcon size={14} />, onSelect: onQuickAddDate },
    { label: 'Tarefa', icon: <ListChecksIcon size={14} />, onSelect: onQuickAddMilestone },
    modules.guests && { label: 'Convidado', icon: <UsersIcon size={14} />, onSelect: onQuickAddGuest },
  ]);

  return (
    <div className="ev-stack ev-overview">
      <section className="ev-lead" aria-label="Quanto falta">
        <div className="ev-lead-head">
          <div>
            <h2 className="ev-lead-title">{formatCountdownLabel(summary.countdownDays)}</h2>
            <p className="ev-lead-sub">{runUpSentence(data.eventDate, todayIso, deadlines)}</p>
          </div>
          {!readOnly && (
            <button type="button" className="ev-btn ev-btn--primary" aria-haspopup="menu" onClick={openAdd}>
              <PlusIcon size={14} />
              <span>Adicionar</span>
            </button>
          )}
        </div>
        <EventRunUpField eventDate={data.eventDate} todayIso={todayIso} marks={deadlines} pointed={pointed} onPoint={setPointed} />
      </section>

      <section className="ev-metric-strip" aria-label="Resumo do evento">
        <EventFigure
          label="Contratado"
          value={formatMoney(summary.contractedCents, data.currency)}
          pct={pctOf(summary.contractedCents, summary.totalBudgetCents)}
          tone={overBudget ? 'danger' : undefined}
          sub={summary.totalBudgetCents > 0 ? `de ${formatMoney(summary.totalBudgetCents, data.currency)}` : 'Sem teto definido'}
        />
        <EventFigure
          label="Pago"
          value={formatMoney(summary.paidCents, data.currency)}
          pct={pctOf(summary.paidCents, summary.contractedCents)}
          sub={toPay > 0 ? `faltam ${formatMoney(toPay, data.currency)}` : 'Nada a pagar'}
        />
        <EventFigure
          label="Tarefas"
          value={`${summary.milestonesDone} de ${summary.milestonesTotal}`}
          pct={pctOf(summary.milestonesDone, summary.milestonesTotal)}
          sub={summary.milestonesTotal > summary.milestonesDone
            ? plural(summary.milestonesTotal - summary.milestonesDone, 'aberta', 'abertas')
            : 'Nenhuma aberta'}
        />
        {modules.guests ? (
          <EventFigure
            label="Convidados"
            value={guestTarget > 0 ? `${summary.guestsConfirmedPeople} de ${guestTarget}` : '0'}
            pct={pctOf(summary.guestsConfirmedPeople, guestTarget)}
            sub={summary.costPerGuestCents > 0
              ? `${formatMoney(summary.costPerGuestCents, data.currency)} por pessoa`
              : 'confirmados'}
          />
        ) : (
          <EventFigure
            label="Fornecedores"
            value={`${summary.vendorsContracted} de ${summary.vendorsTotal}`}
            pct={pctOf(summary.vendorsContracted, summary.vendorsTotal)}
            sub={summary.vendorsQuoting > 0 ? `${summary.vendorsQuoting} em cotação` : 'fechados'}
          />
        )}
      </section>

      {insights.length > 0 && (
        <div className="ev-alerts-strip" aria-label="O que pede atenção">
          {insights.slice(0, 3).map((ins) => (
            <button
              key={ins.id}
              type="button"
              className={`ev-alert-row ev-alert-row--${ins.severity}`}
              onClick={() => {
                if (ins.filterCategory && ins.targetTab === 'vendors') onFilterVendorsCategory(ins.filterCategory);
                else onNavigateTab(ins.targetTab);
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

      <div className="ev-overview-grid">
        <div className="ev-overview-col">
          <EventSection
            title="Próximos passos"
            action={
              <button type="button" className="ev-link-action" onClick={() => onNavigateTab('schedule')}>
                Ver cronograma <ChevronRightIcon size={12} />
              </button>
            }
          >
            {open.length === 0 ? (
              <EventEmpty title="Nenhum prazo aberto.">
                Datas, tarefas com prazo e pagamentos aparecem aqui, do mais urgente ao mais distante.
              </EventEmpty>
            ) : (
              <ul className="ev-list">
                {open.slice(0, NEXT_ROWS).map((item) => (
                  <EventRow
                    key={item.key}
                    name={item.title}
                    check={!readOnly && <EventCheck done={false} label={`Concluir ${item.title}`} onToggle={item.onToggle} />}
                    title={item.title}
                    meta={<><span>{item.kind}</span>{item.meta && <span>{item.meta}</span>}</>}
                    side={<EventWhen date={item.date} todayIso={todayIso} />}
                    late={item.date < todayIso}
                    onOpen={item.onOpen}
                    pointed={Boolean(pointed && pointed.from <= item.date && pointed.to >= item.date)}
                    onPoint={(on) => setPointed(on ? { from: item.date, to: item.date } : null)}
                  />
                ))}
              </ul>
            )}
            {open.length > NEXT_ROWS && (
              <p className="ev-more-line">e mais {plural(open.length - NEXT_ROWS, 'prazo', 'prazos')} no cronograma e no orçamento</p>
            )}
          </EventSection>

          {data.notes && (
            <EventSection title="Notas">
              <p className="ev-notes-prose">{data.notes}</p>
            </EventSection>
          )}
        </div>

        <div className="ev-overview-col">
          <EventSection title="Prontidão" count={`${readiness.score}%`} action={<span className="ev-section-note">{readiness.label}</span>}>
            <ul className="ev-pillars">
              {Object.entries(readiness.pillars)
                .filter(([id]) => id !== 'guests' || modules.guests)
                .map(([id, pillar]) => (
                  <li key={id}>
                    <span>{pillar.label}</span>
                    <span>{pillar.detail}</span>
                    <EventBar pct={pillar.score} />
                  </li>
                ))}
            </ul>
          </EventSection>

          {coverage.length > 0 ? (
            <EventSection
              title="Falta fechar"
              count={`${missing.length} de ${coverage.length}`}
              action={
                <button type="button" className="ev-link-action" onClick={() => onNavigateTab('vendors')}>
                  Fornecedores <ChevronRightIcon size={12} />
                </button>
              }
            >
              {missing.length === 0 ? (
                <EventEmpty title="Todos os essenciais estão fechados." />
              ) : (
                <ul className="ev-list">
                  {missing.slice(0, SIDE_ROWS).map((c) => (
                    <EventRow
                      key={`${c.slot.category}:${c.slot.itemName}`}
                      name={c.slot.itemName}
                      title={c.slot.itemName}
                      meta={
                        <span>
                          {c.quoting
                            ? plural(c.vendors.length, 'cotação', 'cotações')
                            : `Ideal ${plural(c.slot.criticalByMonthsBefore, 'mês', 'meses')} antes`}
                        </span>
                      }
                      side={!readOnly && (
                        <button
                          type="button"
                          className="ev-link-action"
                          aria-label={`Cotar ${c.slot.itemName}`}
                          onClick={() => onQuoteEssentialSlot(c.slot.category, c.slot.itemName)}
                        >
                          <PlusIcon size={12} /> Cotar
                        </button>
                      )}
                    />
                  ))}
                </ul>
              )}
            </EventSection>
          ) : categories.length > 0 && (
            <EventSection
              title="Por categoria"
              action={
                <button type="button" className="ev-link-action" onClick={() => onNavigateTab('finances')}>
                  Orçamento <ChevronRightIcon size={12} />
                </button>
              }
            >
              <ul className="ev-pillars">
                {categories.slice(0, SIDE_ROWS).map((cat) => {
                  const over = cat.plannedCents > 0 && cat.contractedCents > cat.plannedCents;
                  return (
                    <li key={cat.category}>
                      <button type="button" className="ev-link-plain" onClick={() => onFilterVendorsCategory(cat.category)}>
                        {cat.shortLabel}
                      </button>
                      <span className={over ? 'ev-txt-danger' : undefined}>
                        {formatMoney(cat.contractedCents, data.currency)}
                        {cat.plannedCents > 0 && ` de ${formatMoney(cat.plannedCents, data.currency)}`}
                      </span>
                      <EventBar pct={pctOf(cat.contractedCents, cat.plannedCents || cat.contractedCents)} tone={over ? 'danger' : undefined} />
                    </li>
                  );
                })}
              </ul>
            </EventSection>
          )}

          {hasDetails && (
            <EventSection
              title="Detalhes"
              action={!readOnly && (
                <button type="button" className="ev-link-action" onClick={onOpenDetails}>Editar</button>
              )}
            >
              <dl className="ev-details">
                {twoPlaces && (
                  <div>
                    <dt>Cerimônia</dt>
                    <dd>
                      {data.ceremonyVenueName}{data.ceremonyTime ? `, às ${data.ceremonyTime}` : ''}
                      {ceremonyMaps && <a href={ceremonyMaps} target="_blank" rel="noopener noreferrer">Ver no mapa</a>}
                    </dd>
                  </div>
                )}
                {(twoPlaces || data.venueAddress) && (
                  <div>
                    <dt>{twoPlaces ? 'Recepção' : 'Endereço'}</dt>
                    <dd>
                      {[twoPlaces && data.venueName, data.venueAddress].filter(Boolean).join(', ')}
                      {receptionMaps && <a href={receptionMaps} target="_blank" rel="noopener noreferrer">Ver no mapa</a>}
                    </dd>
                  </div>
                )}
                {data.dressCode && <div><dt>Traje</dt><dd>{data.dressCode}</dd></div>}
                {data.palette && data.palette.length > 0 && (
                  <div>
                    <dt>Paleta</dt>
                    <dd className="ev-dots-palette">
                      {data.palette.map((sw) => (
                        <i key={sw.id} role="img" aria-label={sw.name} title={sw.name} style={{ background: sw.hex }} />
                      ))}
                    </dd>
                  </div>
                )}
              </dl>
            </EventSection>
          )}
        </div>
      </div>
    </div>
  );
}
