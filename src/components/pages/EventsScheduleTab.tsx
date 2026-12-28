import { useMemo, useState } from 'react';
import {
  EVENT_PHASES,
  diffDaysIso,
  exportEventScheduleMarkdown,
  formatEventShortDatePt,
  getEventCategoryMeta,
  type EventData,
  type EventDateItem,
  type EventMilestone,
  type EventMilestonePhase,
  type EventScheduleBlock,
} from '../../lib/events';
import { CheckIcon, CopyIcon, EditIcon, PlusIcon, TrashIcon } from '../Icons';

type ScheduleSubView = 'dates' | 'milestones' | 'day';
type MilestoneFilter = 'all' | 'pending' | 'done' | 'high';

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
  onToggleScheduleBlock: (id: string) => void;
  onAddScheduleBlock: () => void;
  onEditScheduleBlock: (item: EventScheduleBlock) => void;
  onDeleteScheduleBlock: (id: string) => void;
  onNotify?: (msg: string) => void;
}) {
  const [subView, setSubView] = useState<ScheduleSubView>('milestones');
  const [msFilter, setMsFilter] = useState<MilestoneFilter>('all');
  const [quickDrafts, setQuickDrafts] = useState<Partial<Record<EventMilestonePhase, string>>>({});

  const vendorMap = useMemo(
    () => new Map(data.vendors.map((v) => [v.id, `${v.itemName} · ${v.vendorName}`])),
    [data.vendors],
  );

  const sortedDates = useMemo(
    () => [...data.dates].sort((a, b) => a.date.localeCompare(b.date)),
    [data.dates],
  );

  const sortedSchedule = useMemo(
    () => [...data.schedule].sort((a, b) => a.startTime.localeCompare(b.startTime)),
    [data.schedule],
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

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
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

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          {subView === 'dates' && !readOnly && (
            <button type="button" className="ev-btn ev-btn--primary" onClick={onAddDate}>
              <PlusIcon size={14} />
              <span>Nova data</span>
            </button>
          )}
          {subView === 'milestones' && !readOnly && (
            <button type="button" className="ev-btn ev-btn--primary" onClick={() => onAddMilestone('6-9m')}>
              <PlusIcon size={14} />
              <span>Nova tarefa</span>
            </button>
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
        sortedDates.length === 0 ? (
          <div className="ev-empty">
            <strong>Nenhuma data importante cadastrada.</strong>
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
              const vendorLabel = d.vendorId ? vendorMap.get(d.vendorId) : undefined;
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
                      {d.location && <span>{d.location}</span>}
                      {vendorLabel && <span className="ev-badge">{vendorLabel}</span>}
                    </div>
                    {d.notes && (
                      <span style={{ fontSize: '0.78rem', color: 'var(--ink-secondary)' }}>{d.notes}</span>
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
        )
      )}

      {/* ─────────── Cronograma por Fase ─────────── */}
      {subView === 'milestones' && (
        <>
          <div className="ev-chip-row" role="group" aria-label="Filtrar tarefas">
            {(
              [
                ['all', 'Todas'],
                ['pending', 'Pendentes'],
                ['done', 'Concluídas'],
                ['high', 'Alta prioridade'],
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

          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {EVENT_PHASES.map((phase) => {
              const allInPhase = data.milestones.filter((m) => m.phase === phase.id);
              const visible = allInPhase.filter((m) => {
                if (msFilter === 'pending') return !m.done;
                if (msFilter === 'done') return m.done;
                if (msFilter === 'high') return m.priority === 'alta';
                return true;
              });
              if (allInPhase.length === 0 && msFilter !== 'all') return null;
              const doneCount = allInPhase.filter((m) => m.done).length;
              const pct = allInPhase.length > 0 ? Math.round((doneCount / allInPhase.length) * 100) : 0;
              const draft = quickDrafts[phase.id] ?? '';

              return (
                <section key={phase.id} className="ev-card">
                  <div className="ev-card-head">
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <h3 className="ev-card-title">{phase.label}</h3>
                      <span className="ev-badge">
                        {doneCount}/{allInPhase.length}
                      </span>
                    </div>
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

                  {visible.length > 0 && (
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

                  {!readOnly && (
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

      {/* ─────────── Roteiro do Dia ─────────── */}
      {subView === 'day' && (
        sortedSchedule.length === 0 ? (
          <div className="ev-empty">
            <strong>Roteiro do dia ainda vazio.</strong>
            <span>Monte o minuto a minuto da cerimônia e festa para compartilhar com cerimonial e fornecedores.</span>
          </div>
        ) : (
          <div className="ev-timeline">
            {sortedSchedule.map((block) => {
              const vendorLabel = block.vendorId ? vendorMap.get(block.vendorId) : undefined;
              return (
                <div key={block.id} className={`ev-timeline-item${block.done ? ' is-done' : ''}`}>
                  <div className="ev-timeline-time">
                    {block.startTime}
                    {block.endTime ? `–${block.endTime}` : ''}
                  </div>
                  <div className="ev-timeline-content">
                    <span className="ev-timeline-title">{block.title}</span>
                    <div className="ev-row-meta">
                      {block.location && <span>{block.location}</span>}
                      {block.owner && <span className="ev-badge">{block.owner}</span>}
                      {vendorLabel && <span className="ev-badge ev-badge--info">{vendorLabel}</span>}
                    </div>
                    {block.notes && (
                      <span style={{ fontSize: '0.78rem', color: 'var(--ink-secondary)' }}>{block.notes}</span>
                    )}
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
        )
      )}
    </div>
  );
}
