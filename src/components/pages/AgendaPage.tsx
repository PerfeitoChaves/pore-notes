import { useMemo, useState, type FormEvent } from 'react';
import {
  getTodayIso,
  makePageItemId,
  parseAgendaData,
  type AgendaEvent,
  type AgendaTag,
} from '../../lib/pageTypes';
import type { Note } from '../../types/note';
import {
  ArrowLeftIcon,
  CheckIcon,
  ChevronRightIcon,
  CloseIcon,
  FilePlusIcon,
} from '../Icons';
import { SubpageFooterStrip, useNoteJsonState } from './useNoteJsonState';

interface AgendaPageProps {
  note: Note;
  childSubpages: Note[];
  onUpdateTitle: (title: string) => void;
  onUpdateContent: (content: string) => void;
  onCreateSubpage: () => void;
  onSelectNote: (id: string) => void;
}

type AgendaView = 'day' | 'week' | 'upcoming';

const AGENDA_TAGS: AgendaTag[] = ['Foco', 'Reunião', 'Pessoal', 'Entrega'];
const MONTH_NAMES = [
  'Janeiro',
  'Fevereiro',
  'Março',
  'Abril',
  'Maio',
  'Junho',
  'Julho',
  'Agosto',
  'Setembro',
  'Outubro',
  'Novembro',
  'Dezembro',
];
const WEEKDAYS_SHORT = ['D', 'S', 'T', 'Q', 'Q', 'S', 'S'];

function parseIsoDate(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

function toIsoDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function formatDateHeading(iso: string, todayIso: string): string {
  const dt = parseIsoDate(iso);
  const label = dt.toLocaleDateString('pt-BR', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  });
  const cap = label.charAt(0).toUpperCase() + label.slice(1);
  if (iso === todayIso) return `Hoje · ${cap}`;
  return cap;
}

export function AgendaPage({
  note,
  childSubpages,
  onUpdateTitle,
  onUpdateContent,
  onCreateSubpage,
  onSelectNote,
}: AgendaPageProps) {
  const [data, commit] = useNoteJsonState(
    note.id,
    note.content,
    parseAgendaData,
    onUpdateContent,
  );
  const todayIso = useMemo(() => getTodayIso(), []);
  const [selectedDate, setSelectedDate] = useState<string>(() => todayIso);
  const [monthCursor, setMonthCursor] = useState<{ year: number; month: number }>(() => {
    const dt = parseIsoDate(todayIso);
    return { year: dt.getFullYear(), month: dt.getMonth() };
  });
  const [view, setView] = useState<AgendaView>('day');

  // New event form state
  const [newStart, setNewStart] = useState('09:00');
  const [newEnd, setNewEnd] = useState('');
  const [newTag, setNewTag] = useState<AgendaTag>('Foco');
  const [newTitle, setNewTitle] = useState('');
  const [expandedEventId, setExpandedEventId] = useState<string | null>(null);

  const eventDatesSet = useMemo(() => {
    const set = new Set<string>();
    for (const ev of data.events) {
      set.add(ev.date);
    }
    return set;
  }, [data.events]);

  const calendarCells = useMemo(() => {
    const { year, month } = monthCursor;
    const firstDay = new Date(year, month, 1).getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const prevMonthDays = new Date(year, month, 0).getDate();

    const cells: { iso: string; day: number; inMonth: boolean }[] = [];
    for (let i = firstDay - 1; i >= 0; i--) {
      const d = prevMonthDays - i;
      cells.push({ iso: toIsoDate(new Date(year, month - 1, d)), day: d, inMonth: false });
    }
    for (let d = 1; d <= daysInMonth; d++) {
      cells.push({ iso: toIsoDate(new Date(year, month, d)), day: d, inMonth: true });
    }
    const trailing = (7 - (cells.length % 7)) % 7;
    for (let d = 1; d <= trailing; d++) {
      cells.push({ iso: toIsoDate(new Date(year, month + 1, d)), day: d, inMonth: false });
    }
    return cells;
  }, [monthCursor]);

  const weekDates = useMemo(() => {
    const base = parseIsoDate(selectedDate);
    const sunday = new Date(base.getFullYear(), base.getMonth(), base.getDate() - base.getDay());
    return Array.from({ length: 7 }, (_, i) =>
      toIsoDate(new Date(sunday.getFullYear(), sunday.getMonth(), sunday.getDate() + i)),
    );
  }, [selectedDate]);

  const monthPrefix = `${monthCursor.year}-${String(monthCursor.month + 1).padStart(2, '0')}`;
  const monthEventCount = data.events.filter((e) => e.date.startsWith(monthPrefix)).length;
  const todayEventCount = data.events.filter((e) => e.date === todayIso && !e.done).length;

  const displayedEvents = useMemo(() => {
    const sortChrono = (a: AgendaEvent, b: AgendaEvent) =>
      `${a.date} ${a.startTime}`.localeCompare(`${b.date} ${b.startTime}`);

    if (view === 'day') {
      return data.events.filter((e) => e.date === selectedDate).sort(sortChrono);
    }
    if (view === 'week') {
      const weekSet = new Set(weekDates);
      return data.events.filter((e) => weekSet.has(e.date)).sort(sortChrono);
    }
    return data.events.filter((e) => e.date >= todayIso).sort(sortChrono);
  }, [data.events, view, selectedDate, weekDates, todayIso]);

  const shiftMonth = (delta: number) => {
    setMonthCursor((prev) => {
      const dt = new Date(prev.year, prev.month + delta, 1);
      return { year: dt.getFullYear(), month: dt.getMonth() };
    });
  };

  const jumpToToday = () => {
    const dt = parseIsoDate(todayIso);
    setSelectedDate(todayIso);
    setMonthCursor({ year: dt.getFullYear(), month: dt.getMonth() });
  };

  const handleAddEvent = (e: FormEvent) => {
    e.preventDefault();
    const title = newTitle.trim();
    if (!title) return;
    const item: AgendaEvent = {
      id: makePageItemId('evt'),
      date: selectedDate,
      startTime: newStart || '09:00',
      endTime: newEnd.trim() || undefined,
      title,
      tag: newTag,
      done: false,
    };
    commit((prev) => ({ events: [...prev.events, item] }));
    setNewTitle('');
    setNewEnd('');
  };

  const updateEvent = (id: string, patch: Partial<AgendaEvent>) => {
    commit((prev) => ({
      events: prev.events.map((ev) => (ev.id === id ? { ...ev, ...patch } : ev)),
    }));
  };

  const deleteEvent = (id: string) => {
    commit((prev) => ({
      events: prev.events.filter((ev) => ev.id !== id),
    }));
  };

  return (
    <div className="spec-page-scroll">
      <div className="spec-page-container spec-page-container--wide">
        <header className="spec-page-header">
          <div className="spec-page-title-row">
            <input
              type="text"
              className="spec-title-input"
              value={note.title}
              placeholder="Agenda sem título"
              onChange={(e) => onUpdateTitle(e.target.value)}
              aria-label="Título da agenda"
            />
            <div className="spec-header-actions">
              <div className="segmented-control" role="tablist" aria-label="Visão da agenda">
                {(
                  [
                    { id: 'day', label: 'Dia' },
                    { id: 'week', label: 'Semana' },
                    { id: 'upcoming', label: 'Próximos' },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={view === tab.id}
                    className={`segmented-btn${view === tab.id ? ' segmented-btn--active' : ''}`}
                    onClick={() => setView(tab.id)}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
              <button type="button" className="spec-ghost-btn" onClick={jumpToToday}>
                Hoje
              </button>
              <button
                type="button"
                className="spec-ghost-btn"
                onClick={onCreateSubpage}
                title="Criar subpágina"
              >
                <FilePlusIcon size={13} />
                <span>Subpágina</span>
              </button>
            </div>
          </div>
        </header>

        <div className="agenda-layout">
          <aside className="agenda-calendar-card" aria-label="Calendário mensal">
            <div className="agenda-cal-head">
              <span className="agenda-cal-month">
                {MONTH_NAMES[monthCursor.month]} {monthCursor.year}
              </span>
              <div className="agenda-cal-nav">
                <button
                  type="button"
                  className="icon-btn"
                  onClick={() => shiftMonth(-1)}
                  aria-label="Mês anterior"
                >
                  <ArrowLeftIcon size={14} />
                </button>
                <button
                  type="button"
                  className="icon-btn"
                  onClick={() => shiftMonth(1)}
                  aria-label="Próximo mês"
                >
                  <ChevronRightIcon size={14} />
                </button>
              </div>
            </div>

            <div className="agenda-cal-weekdays">
              {WEEKDAYS_SHORT.map((w, idx) => (
                <span key={idx}>{w}</span>
              ))}
            </div>

            <div className="agenda-cal-grid" role="grid">
              {calendarCells.map((cell) => {
                const isSelected = cell.iso === selectedDate;
                const isToday = cell.iso === todayIso;
                const hasEvent = eventDatesSet.has(cell.iso);
                return (
                  <button
                    key={cell.iso}
                    type="button"
                    className={`agenda-cal-day${cell.inMonth ? '' : ' agenda-cal-day--outside'}${
                      isToday ? ' agenda-cal-day--today' : ''
                    }${isSelected ? ' agenda-cal-day--selected' : ''}`}
                    onClick={() => {
                      setSelectedDate(cell.iso);
                      const dt = parseIsoDate(cell.iso);
                      setMonthCursor({ year: dt.getFullYear(), month: dt.getMonth() });
                      if (view === 'upcoming') setView('day');
                    }}
                    aria-pressed={isSelected}
                  >
                    <span>{cell.day}</span>
                    {hasEvent && <span className="agenda-cal-dot" aria-hidden="true" />}
                  </button>
                );
              })}
            </div>

            <div className="agenda-cal-summary">
              <span>{todayEventCount} pendentes hoje</span>
              <span>{monthEventCount} no mês</span>
            </div>
          </aside>

          <section className="agenda-timeline-pane">
            <div className="agenda-day-heading">
              {view === 'day'
                ? formatDateHeading(selectedDate, todayIso)
                : view === 'week'
                  ? 'Semana selecionada'
                  : 'Próximos compromissos'}
            </div>

            {view === 'week' && (
              <div className="agenda-week-strip">
                {weekDates.map((iso) => {
                  const dt = parseIsoDate(iso);
                  const count = data.events.filter((e) => e.date === iso).length;
                  return (
                    <button
                      key={iso}
                      type="button"
                      className={`agenda-week-pill${
                        iso === selectedDate ? ' agenda-week-pill--active' : ''
                      }`}
                      onClick={() => setSelectedDate(iso)}
                    >
                      <span>{dt.toLocaleDateString('pt-BR', { weekday: 'short' })}</span>
                      <strong>{dt.getDate()}</strong>
                      {count > 0 && <em>{count}</em>}
                    </button>
                  );
                })}
              </div>
            )}

            <form className="agenda-add-bar" onSubmit={handleAddEvent}>
              <input
                type="time"
                className="agenda-time-input"
                value={newStart}
                onChange={(e) => setNewStart(e.target.value)}
                aria-label="Horário inicial"
              />
              <input
                type="time"
                className="agenda-time-input agenda-time-input--end"
                value={newEnd}
                onChange={(e) => setNewEnd(e.target.value)}
                aria-label="Horário final opcional"
                title="Término (opcional)"
              />
              <select
                className="agenda-tag-select"
                value={newTag}
                onChange={(e) => setNewTag(e.target.value as AgendaTag)}
                aria-label="Categoria do evento"
              >
                {AGENDA_TAGS.map((tag) => (
                  <option key={tag} value={tag}>
                    {tag}
                  </option>
                ))}
              </select>
              <input
                type="text"
                className="agenda-title-input"
                placeholder={`Adicionar compromisso em ${selectedDate.split('-').reverse().join('/')}…`}
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                aria-label="Título do compromisso"
              />
              <button type="submit" className="spec-primary-btn">
                Adicionar
              </button>
            </form>

            {displayedEvents.length === 0 ? (
              <div className="spec-empty-card">
                Nenhum compromisso para este período. Adicione acima para organizar seu dia.
              </div>
            ) : (
              <div className="agenda-event-list">
                {displayedEvents.map((ev) => {
                  const isExpanded = expandedEventId === ev.id;
                  return (
                    <div
                      key={ev.id}
                      className={`agenda-event-row${ev.done ? ' agenda-event-row--done' : ''}`}
                    >
                      <button
                        type="button"
                        className={`spec-check-box${ev.done ? ' spec-check-box--on' : ''}`}
                        onClick={() => updateEvent(ev.id, { done: !ev.done })}
                        aria-label={ev.done ? 'Desmarcar evento' : 'Concluir evento'}
                      >
                        {ev.done && <CheckIcon size={11} />}
                      </button>

                      <div className="agenda-event-time">
                        {view !== 'day' && (
                          <span className="agenda-event-date-chip">
                            {ev.date.split('-').reverse().slice(0, 2).join('/')}
                          </span>
                        )}
                        <span>
                          {ev.startTime}
                          {ev.endTime ? `–${ev.endTime}` : ''}
                        </span>
                      </div>

                      <div className="agenda-event-main">
                        <input
                          type="text"
                          className="agenda-event-edit-title"
                          value={ev.title}
                          onChange={(e) => updateEvent(ev.id, { title: e.target.value })}
                          aria-label="Editar nome do compromisso"
                        />
                        {isExpanded && (
                          <textarea
                            className="agenda-event-notes"
                            rows={2}
                            value={ev.notes ?? ''}
                            placeholder="Anotações do compromisso…"
                            onChange={(e) => updateEvent(ev.id, { notes: e.target.value })}
                          />
                        )}
                      </div>

                      <button
                        type="button"
                        className="agenda-event-tag"
                        onClick={() => {
                          const idx = (AGENDA_TAGS.indexOf(ev.tag) + 1) % AGENDA_TAGS.length;
                          updateEvent(ev.id, { tag: AGENDA_TAGS[idx] });
                        }}
                        title="Alternar categoria"
                      >
                        {ev.tag}
                      </button>

                      <button
                        type="button"
                        className="spec-subtle-btn"
                        onClick={() => setExpandedEventId(isExpanded ? null : ev.id)}
                      >
                        {isExpanded ? 'Ocultar' : 'Notas'}
                      </button>

                      <button
                        type="button"
                        className="pore-block-remove"
                        onClick={() => deleteEvent(ev.id)}
                        aria-label="Excluir compromisso"
                      >
                        <CloseIcon size={12} />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>

        <SubpageFooterStrip
          subpages={childSubpages}
          onSelectNote={onSelectNote}
          onCreateSubpage={onCreateSubpage}
        />
      </div>
    </div>
  );
}
