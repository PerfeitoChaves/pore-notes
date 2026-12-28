import { useMemo, useState } from 'react';
import {
  EVENT_CATEGORIES,
  EVENT_PHASES,
  buildGoogleMapsUrl,
  buildWhatsAppUrlWithText,
  diffDaysIso,
  exportEventScheduleMarkdown,
  formatEventShortDatePt,
  getEventCategoryMeta,
  type EventCategoryId,
  type EventData,
  type EventDateItem,
  type EventMilestone,
  type EventMilestonePhase,
  type EventScheduleBlock,
  type ScheduleTrack,
} from '../../lib/events';
import { SCHEDULE_TRACK_META, computeScheduleMetrics } from '../../lib/eventsAnalytics';
import { CheckIcon, ClockIcon, CopyIcon, EditIcon, MapPinIcon, PlusIcon, RefreshCwIcon, TrashIcon } from '../Icons';

type ScheduleSubView = 'dates' | 'milestones' | 'day';
type MilestoneFilter = 'all' | 'pending' | 'overdue' | 'done' | 'high';
type DateFilter = 'all' | 'upcoming' | 'done';

function formatDuration(mins: number): string {
  if (mins >= 60) {
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    return m > 0 ? `${h}h${String(m).padStart(2, '0')}` : `${h}h`;
  }
  return `${mins} min`;
}

export function EventsScheduleTab({
  title,
  data,
  todayIso,
  readOnly,
  onToggleDate,
  onAddDate,
  onEditDate,
  onDeleteDate,
  onToggleMilestone,
  onQuickAddMilestone,
  onAddMilestone,
  onEditMilestone,
  onDeleteMilestone,
  onRecalculateMilestones,
  onToggleScheduleBlock,
  onAddScheduleBlock,
  onEditScheduleBlock,
  onDeleteScheduleBlock,
  onNotify,
}: {
  title: string;
  data: EventData;
  todayIso: string;
  readOnly: boolean;
  onToggleDate: (id: string) => void;
  onAddDate: () => void;
  onEditDate: (item: EventDateItem) => void;
  onDeleteDate: (id: string) => void;
  onToggleMilestone: (id: string) => void;
  onQuickAddMilestone: (phase: EventMilestonePhase, title: string) => void;
  onAddMilestone: (phase: EventMilestonePhase) => void;
  onEditMilestone: (item: EventMilestone) => void;
  onDeleteMilestone: (id: string) => void;
  onRecalculateMilestones: () => void;
  onToggleScheduleBlock: (id: string) => void;
  onAddScheduleBlock: () => void;
  onEditScheduleBlock: (item: EventScheduleBlock) => void;
  onDeleteScheduleBlock: (id: string) => void;
  onNotify?: (msg: string) => void;
}) {
  const [subView, setSubView] = useState<ScheduleSubView>('milestones');
  const [msFilter, setMsFilter] = useState<MilestoneFilter>('all');
  const [msCatFilter, setMsCatFilter] = useState<EventCategoryId | 'all'>('all');
  const [msSearch, setMsSearch] = useState('');
  const [activePhase, setActivePhase] = useState<EventMilestonePhase | 'all'>('all');
  const [collapsedPhases, setCollapsedPhases] = useState<Partial<Record<EventMilestonePhase, boolean>>>({});
  const [dateFilter, setDateFilter] = useState<DateFilter>('all');
  const [trackFilter, setTrackFilter] = useState<ScheduleTrack | 'all'>('all');
  const [quickDrafts, setQuickDrafts] = useState<Partial<Record<EventMilestonePhase, string>>>({});

  const vendorMap = useMemo(
    () => new Map(data.vendors.map((v) => [v.id, v])),
    [data.vendors],
  );

  const sortedDates = useMemo(
    () =>
      [...data.dates]
        .filter((d) => {
          if (dateFilter === 'upcoming') return !d.done;
          if (dateFilter === 'done') return d.done;
          return true;
        })
        .sort((a, b) => a.date.localeCompare(b.date)),
    [data.dates, dateFilter],
  );

  const sortedSchedule = useMemo(
    () => [...data.schedule].sort((a, b) => a.startTime.localeCompare(b.startTime)),
    [data.schedule],
  );

  const schMetrics = useMemo(() => computeScheduleMetrics(sortedSchedule), [sortedSchedule]);

  const visibleSchedule = useMemo(
    () => sortedSchedule.filter((s) => trackFilter === 'all' || (s.track ?? 'cerimonia') === trackFilter),
    [sortedSchedule, trackFilter],
  );

  const handleCopySchedule = async () => {
    const md = exportEventScheduleMarkdown(data, title);
    try {
      await navigator.clipboard.writeText(md);
      onNotify?.('Roteiro copiado em Markdown!');
    } catch {
      onNotify?.('Não foi possível copiar automaticamente.');
    }
  };

  const pendingMilestones = data.milestones.filter((m) => !m.done).length;
  const msQuery = msSearch.trim().toLocaleLowerCase('pt-BR');

  return (
    <div className="ev-stack">
      <div className="ev-toolbar">
        <div className="ev-subtabs" role="tablist" aria-label="Visões de datas e cronograma">
          <button
            type="button"
            role="tab"
            aria-selected={subView === 'dates'}
            className={`ev-subtab${subView === 'dates' ? ' is-active' : ''}`}
            onClick={() => setSubView('dates')}
          >
            Datas importantes ({data.dates.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subView === 'milestones'}
            className={`ev-subtab${subView === 'milestones' ? ' is-active' : ''}`}
            onClick={() => setSubView('milestones')}
          >
            Cronograma ({data.milestones.filter((m) => m.done).length}/{data.milestones.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subView === 'day'}
            className={`ev-subtab${subView === 'day' ? ' is-active' : ''}`}
            onClick={() => setSubView('day')}
          >
            Roteiro do dia ({data.schedule.length})
          </button>
        </div>

        <div className="ev-toolbar-actions">
          {subView === 'dates' && !readOnly && (
            <button type="button" className="ev-btn ev-btn--primary" onClick={onAddDate}>
              <PlusIcon size={14} />
              <span>Nova data</span>
            </button>
          )}
          {subView === 'milestones' && !readOnly && (
            <>
              {pendingMilestones > 0 && (
                <button
                  type="button"
                  className="ev-btn"
                  title="Recalcular prazos das tarefas pendentes com base na data do evento"
                  onClick={onRecalculateMilestones}
                >
                  <RefreshCwIcon size={14} />
                  <span>Recalcular prazos</span>
                </button>
              )}
              <button type="button" className="ev-btn ev-btn--primary" onClick={() => onAddMilestone('6-9m')}>
                <PlusIcon size={14} />
                <span>Nova tarefa</span>
              </button>
            </>
          )}
          {subView === 'day' && (
            <>
              <button type="button" className="ev-btn" onClick={() => void handleCopySchedule()}>
                <CopyIcon size={14} />
                <span>Copiar roteiro</span>
              </button>
              {!readOnly && (
                <button type="button" className="ev-btn ev-btn--primary" onClick={onAddScheduleBlock}>
                  <PlusIcon size={14} />
                  <span>Novo bloco</span>
                </button>
              )}
            </>
          )}
        </div>
      </div>

      {/* ─────────── Datas Importantes ─────────── */}
      {subView === 'dates' && (
        <>
          <div className="ev-chip-row" role="group" aria-label="Filtrar datas">
            {(
              [
                ['all', 'Todas'],
                ['upcoming', 'Próximas'],
                ['done', 'Concluídas'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                className={`ev-chip${dateFilter === id ? ' is-active' : ''}`}
                aria-pressed={dateFilter === id}
                onClick={() => setDateFilter(id)}
              >
                {label}
              </button>
            ))}
          </div>

          {sortedDates.length === 0 ? (
            <div className="ev-empty">
              <strong>Nenhuma data importante neste filtro.</strong>
              <span>Registre degustações, provas de traje, cartório civil, ensaio e reuniões com fornecedores.</span>
            </div>
          ) : (
            <ul className="ev-row-list">
              {sortedDates.map((d) => {
                const days = diffDaysIso(todayIso, d.date);
                const overdue = !d.done && days < 0;
                const label =
                  d.done
                    ? 'Concluído'
                    : days === 0
                      ? 'Hoje'
                      : days === 1
                        ? 'Amanhã'
                        : days < 0
                          ? `Atrasado ${Math.abs(days)}d`
                          : `Em ${days}d`;
                const vendor = d.vendorId ? vendorMap.get(d.vendorId) : undefined;
                const mapsUrl = buildGoogleMapsUrl(d.location);
                return (
                  <li key={d.id} className={`ev-row${d.done ? ' is-done' : ''}`}>
                    <button
                      type="button"
                      className={`ev-check${d.done ? ' is-checked' : ''}`}
                      disabled={readOnly}
                      aria-label={d.done ? `Reabrir ${d.title}` : `Concluir ${d.title}`}
                      onClick={() => onToggleDate(d.id)}
                    >
                      {d.done && <CheckIcon size={12} />}
                    </button>
                    <div className="ev-row-body">
                      <span className="ev-row-title">{d.title}</span>
                      <div className="ev-row-meta">
                        <span className={`ev-badge${d.done ? ' ev-badge--ok' : overdue ? ' ev-badge--danger' : days === 0 ? ' ev-badge--warn' : ' ev-badge--info'}`}>
                          {label} · {formatEventShortDatePt(d.date)}
                          {d.time ? ` às ${d.time}` : ''}
                        </span>
                        {d.location && (
                          mapsUrl ? (
                            <a className="ev-link-pill" href={mapsUrl} target="_blank" rel="noopener noreferrer">
                              <MapPinIcon size={12} />
                              <span>{d.location}</span>
                            </a>
                          ) : (
                            <span>{d.location}</span>
                          )
                        )}
                        {vendor && <span className="ev-badge">{vendor.itemName} · {vendor.vendorName}</span>}
                      </div>
                      {d.notes && (
                        <span className="ev-row-note">{d.notes}</span>
                      )}
                    </div>
                    {!readOnly && (
                      <div className="ev-row-actions">
                        <button type="button" className="ev-icon-btn ev-icon-btn--bare" aria-label={`Editar ${d.title}`} onClick={() => onEditDate(d)}>
                          <EditIcon size={14} />
                        </button>
                        <button type="button" className="ev-icon-btn ev-icon-btn--bare ev-icon-btn--danger" aria-label={`Excluir ${d.title}`} onClick={() => onDeleteDate(d.id)}>
                          <TrashIcon size={14} />
                        </button>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}

      {/* ─────────── Cronograma por Fase ─────────── */}
      {subView === 'milestones' && (
        <>
          {/* Phase Stepper Strip */}
          <div className="ev-phase-strip" role="group" aria-label="Progresso por fase">
            <button
              type="button"
              className={`ev-phase-pill${activePhase === 'all' ? ' is-active' : ''}`}
              onClick={() => setActivePhase('all')}
            >
              <strong>Todas</strong>
              <span>{data.milestones.filter((m) => m.done).length}/{data.milestones.length}</span>
            </button>
            {EVENT_PHASES.map((phase) => {
              const all = data.milestones.filter((m) => m.phase === phase.id);
              const done = all.filter((m) => m.done).length;
              const pct = all.length > 0 ? Math.round((done / all.length) * 100) : 0;
              return (
                <button
                  key={phase.id}
                  type="button"
                  className={`ev-phase-pill${activePhase === phase.id ? ' is-active' : ''}${all.length > 0 && done === all.length ? ' is-complete' : ''}`}
                  onClick={() => setActivePhase((cur) => (cur === phase.id ? 'all' : phase.id))}
                >
                  <strong>{phase.shortLabel}</strong>
                  <span>{done}/{all.length}</span>
                  <i className="ev-phase-bar"><b style={{ width: `${pct}%` }} /></i>
                </button>
              );
            })}
          </div>

          <div className="ev-toolbar">
            <input
              type="search"
              className="ev-search"
              value={msSearch}
              onChange={(e) => setMsSearch(e.target.value)}
              placeholder="Buscar tarefa ou responsável..."
              aria-label="Buscar tarefas do cronograma"
            />
            <div className="ev-chip-row" role="group" aria-label="Filtrar tarefas">
              {(
                [
                  ['all', 'Todas'],
                  ['pending', 'Pendentes'],
                  ['overdue', 'Atrasadas'],
                  ['high', 'Alta prioridade'],
                  ['done', 'Concluídas'],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  className={`ev-chip${msFilter === id ? ' is-active' : ''}`}
                  aria-pressed={msFilter === id}
                  onClick={() => setMsFilter(id)}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="ev-chip-row" role="group" aria-label="Filtrar tarefas por categoria">
            <button
              type="button"
              className={`ev-chip${msCatFilter === 'all' ? ' is-active' : ''}`}
              onClick={() => setMsCatFilter('all')}
            >
              Todas categorias
            </button>
            {EVENT_CATEGORIES.map((c) => (
              <button
                key={c.id}
                type="button"
                className={`ev-chip${msCatFilter === c.id ? ' is-active' : ''}`}
                onClick={() => setMsCatFilter(c.id)}
              >
                <span className="ev-chip-dot" style={{ background: c.color }} />
                <span>{c.shortLabel}</span>
              </button>
            ))}
          </div>

          <div className="ev-stack ev-stack--sm">
            {EVENT_PHASES.filter((p) => activePhase === 'all' || p.id === activePhase).map((phase) => {
              const allInPhase = data.milestones.filter((m) => m.phase === phase.id);
              const visible = allInPhase.filter((m) => {
                if (msFilter === 'pending' && m.done) return false;
                if (msFilter === 'done' && !m.done) return false;
                if (msFilter === 'high' && m.priority !== 'alta') return false;
                if (msFilter === 'overdue' && (m.done || !m.dueDate || m.dueDate >= todayIso)) return false;
                if (msCatFilter !== 'all' && m.category !== msCatFilter) return false;
                if (msQuery && !`${m.title} ${m.owner ?? ''} ${m.notes ?? ''}`.toLocaleLowerCase('pt-BR').includes(msQuery)) {
                  return false;
                }
                return true;
              });
              if (allInPhase.length === 0 && (msFilter !== 'all' || msCatFilter !== 'all' || msQuery)) return null;
              if (visible.length === 0 && (msFilter !== 'all' || msCatFilter !== 'all' || msQuery)) return null;
              const doneCount = allInPhase.filter((m) => m.done).length;
              const pct = allInPhase.length > 0 ? Math.round((doneCount / allInPhase.length) * 100) : 0;
              const collapsed = Boolean(collapsedPhases[phase.id]);
              const draft = quickDrafts[phase.id] ?? '';

              return (
                <section key={phase.id} className="ev-card">
                  <div className="ev-card-head">
                    <button
                      type="button"
                      className="ev-kpi-edit-btn"
                      onClick={() =>
                        setCollapsedPhases((prev) => ({ ...prev, [phase.id]: !collapsed }))
                      }
                    >
                      <h3 className="ev-card-title">{phase.label}</h3>
                      <span className="ev-badge">
                        {doneCount}/{allInPhase.length}
                      </span>
                    </button>
                    {!readOnly && (
                      <button
                        type="button"
                        className="ev-btn ev-btn--sm ev-btn--ghost"
                        onClick={() => onAddMilestone(phase.id)}
                      >
                        <PlusIcon size={12} />
                        <span>Detalhada</span>
                      </button>
                    )}
                  </div>
                  {allInPhase.length > 0 && (
                    <div className="ev-progress">
                      <div className="ev-progress-fill ev-progress-fill--ok" style={{ width: `${pct}%` }} />
                    </div>
                  )}

                  {!collapsed && visible.length > 0 && (
                    <ul className="ev-row-list">
                      {visible.map((m) => {
                        const overdue = !m.done && Boolean(m.dueDate && m.dueDate < todayIso);
                        const catMeta = m.category ? getEventCategoryMeta(m.category) : null;
                        return (
                          <li key={m.id} className={`ev-row${m.done ? ' is-done' : ''}`}>
                            <button
                              type="button"
                              className={`ev-check${m.done ? ' is-checked' : ''}`}
                              disabled={readOnly}
                              aria-label={m.done ? `Reabrir ${m.title}` : `Concluir ${m.title}`}
                              onClick={() => onToggleMilestone(m.id)}
                            >
                              {m.done && <CheckIcon size={12} />}
                            </button>
                            <div className="ev-row-body">
                              <span className="ev-row-title">{m.title}</span>
                              <div className="ev-row-meta">
                                {m.priority === 'alta' && !m.done && (
                                  <span className="ev-badge ev-badge--warn">Alta</span>
                                )}
                                {m.dueDate && (
                                  <span className={`ev-badge${overdue ? ' ev-badge--danger' : ''}`}>
                                    {overdue ? 'Atrasado · ' : 'Até '}
                                    {formatEventShortDatePt(m.dueDate)}
                                  </span>
                                )}
                                {catMeta && (
                                  <span className="ev-badge">
                                    <span className="ev-chip-dot" style={{ background: catMeta.color }} />
                                    {catMeta.shortLabel}
                                  </span>
                                )}
                                {m.owner && <span>{m.owner}</span>}
                              </div>
                            </div>
                            {!readOnly && (
                              <div className="ev-row-actions">
                                <button type="button" className="ev-icon-btn ev-icon-btn--bare" aria-label={`Editar ${m.title}`} onClick={() => onEditMilestone(m)}>
                                  <EditIcon size={14} />
                                </button>
                                <button type="button" className="ev-icon-btn ev-icon-btn--bare ev-icon-btn--danger" aria-label={`Excluir ${m.title}`} onClick={() => onDeleteMilestone(m.id)}>
                                  <TrashIcon size={14} />
                                </button>
                              </div>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  )}

                  {!collapsed && !readOnly && (
                    <form
                      className="ev-inline-add"
                      onSubmit={(e) => {
                        e.preventDefault();
                        const text = draft.trim();
                        if (!text) return;
                        onQuickAddMilestone(phase.id, text);
                        setQuickDrafts((prev) => ({ ...prev, [phase.id]: '' }));
                      }}
                    >
                      <input
                        className="ev-input"
                        placeholder={`Adicionar tarefa em "${phase.shortLabel}"...`}
                        value={draft}
                        onChange={(e) => setQuickDrafts((prev) => ({ ...prev, [phase.id]: e.target.value }))}
                      />
                      <button type="submit" className="ev-btn ev-btn--sm">
                        Adicionar
                      </button>
                    </form>
                  )}
                </section>
              );
            })}
          </div>
        </>
      )}

      {/* ─────────── Roteiro do Dia (Run-of-Show Pro) ─────────── */}
      {subView === 'day' && (
        <>
          {sortedSchedule.length > 0 && (
            <div className="ev-runshow-bar">
              <div className="ev-runshow-stats">
                <span className="ev-badge">
                  <ClockIcon size={12} />
                  <span>{formatDuration(schMetrics.totalMinutes)} de programação</span>
                </span>
                <span className="ev-badge ev-badge--ok">
                  {schMetrics.doneCount}/{sortedSchedule.length} concluído(s)
                </span>
                {schMetrics.overlaps.size > 0 && (
                  <span className="ev-badge ev-badge--warn">
                    {schMetrics.overlaps.size} bloco(s) sobreposto(s)
                  </span>
                )}
              </div>
              <div className="ev-chip-row" role="group" aria-label="Filtrar trilha do roteiro">
                <button
                  type="button"
                  className={`ev-chip${trackFilter === 'all' ? ' is-active' : ''}`}
                  onClick={() => setTrackFilter('all')}
                >
                  Todas as trilhas
                </button>
                {(['cerimonia', 'festa', 'noivos', 'bastidores'] as const).map((tr) => (
                  <button
                    key={tr}
                    type="button"
                    className={`ev-chip${trackFilter === tr ? ' is-active' : ''}`}
                    onClick={() => setTrackFilter(tr)}
                  >
                    <span className="ev-chip-dot" style={{ background: SCHEDULE_TRACK_META[tr].color }} />
                    <span>{SCHEDULE_TRACK_META[tr].label}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {visibleSchedule.length === 0 ? (
            <div className="ev-empty">
              <strong>Roteiro do dia ainda vazio.</strong>
              <span>Monte o minuto a minuto da cerimônia e festa para compartilhar com cerimonial e fornecedores.</span>
            </div>
          ) : (
            <div className="ev-timeline">
              {visibleSchedule.map((block) => {
                const vendor = block.vendorId ? vendorMap.get(block.vendorId) : undefined;
                const track = block.track ?? 'cerimonia';
                const trackMeta = SCHEDULE_TRACK_META[track];
                const durMins = schMetrics.durationsById.get(block.id) ?? 0;
                const hasOverlap = schMetrics.overlaps.has(block.id);
                const vendorWa = vendor
                  ? buildWhatsAppUrlWithText(
                      vendor.phone,
                      `Olá! Sobre o roteiro de "${title}" às ${block.startTime} (${block.title}).`,
                    )
                  : undefined;

                return (
                  <div
                    key={block.id}
                    className={`ev-timeline-item ev-timeline-item--${track}${block.done ? ' is-done' : ''}${hasOverlap ? ' is-overlap' : ''}`}
                  >
                    <div className="ev-timeline-time">
                      <span>
                        {block.startTime}
                        {block.endTime ? `–${block.endTime}` : ''}
                      </span>
                      {block.endTime && durMins > 0 && (
                        <small className="ev-timeline-dur">{formatDuration(durMins)}</small>
                      )}
                    </div>
                    <div className="ev-timeline-content">
                      <span className="ev-timeline-title">{block.title}</span>
                      <div className="ev-row-meta">
                        <span className="ev-badge">
                          <span className="ev-chip-dot" style={{ background: trackMeta.color }} />
                          {trackMeta.label}
                        </span>
                        {hasOverlap && <span className="ev-badge ev-badge--warn">Conflito / paralelo</span>}
                        {block.location && <span>{block.location}</span>}
                        {block.owner && <span className="ev-badge">{block.owner}</span>}
                        {block.musicCue && <span className="ev-badge ev-badge--info">♪ {block.musicCue}</span>}
                        {vendor && <span className="ev-badge ev-badge--info">{vendor.itemName} · {vendor.vendorName}</span>}
                        {vendorWa && (
                          <a className="ev-link-pill" href={vendorWa} target="_blank" rel="noopener noreferrer">
                            WhatsApp
                          </a>
                        )}
                      </div>
                      {block.notes && <span className="ev-row-note">{block.notes}</span>}
                    </div>
                    <div className="ev-row-actions">
                      <button
                        type="button"
                        className={`ev-check${block.done ? ' is-checked' : ''}`}
                        disabled={readOnly}
                        aria-label={block.done ? `Desmarcar ${block.title}` : `Concluir ${block.title}`}
                        onClick={() => onToggleScheduleBlock(block.id)}
                      >
                        {block.done && <CheckIcon size={12} />}
                      </button>
                      {!readOnly && (
                        <>
                          <button type="button" className="ev-icon-btn ev-icon-btn--bare" aria-label={`Editar ${block.title}`} onClick={() => onEditScheduleBlock(block)}>
                            <EditIcon size={14} />
                          </button>
                          <button type="button" className="ev-icon-btn ev-icon-btn--bare ev-icon-btn--danger" aria-label={`Excluir ${block.title}`} onClick={() => onDeleteScheduleBlock(block.id)}>
                            <TrashIcon size={14} />
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}
    </div>
  );
}
