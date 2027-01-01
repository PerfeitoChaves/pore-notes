import { useMemo, useState, type CSSProperties } from 'react';
import { useMediaUrl } from '../../hooks/useMediaUrl';
import {
  EVENT_PRESETS,
  EVENT_STATUS_META,
  formatCountdownLabel,
  formatEventDatePt,
  getEffectiveEventStatus,
  parseEventsData,
  resolveEventModules,
  suggestEventMonogram,
  summarizeEvent,
  type EventData,
  type EventPresetKind,
  type EventStatus,
} from '../../lib/events';
import { computeEventReadiness } from '../../lib/eventsAnalytics';
import { formatMoney } from '../../lib/finances';
import { plural } from '../../lib/plural';
import type { Note } from '../../types/note';
import { useContextMenu, useMenuButton, type MenuEntry } from '../ContextMenu';
import {
  ArchiveIcon,
  ArchiveRestoreIcon,
  CopyIcon,
  ExternalLinkIcon,
  LockIcon,
  MoreHorizontalIcon,
  PlusIcon,
  SlidersAdjustIcon,
  TrashIcon,
} from '../Icons';
import { SegmentedControl } from '../SegmentedControl';
import { EventPresetIcon } from './EventIcons';
import { EventBar, EventEmpty, EventFigure, EventSearch, EventSection } from './EventsParts';

type GalleryFilter = 'active' | 'concluido' | 'arquivado' | 'all';

const GALLERY_FILTER_OPTIONS = [
  { value: 'active' as const, label: 'Ativos' },
  { value: 'concluido' as const, label: 'Concluídos' },
  { value: 'arquivado' as const, label: 'Arquivados' },
  { value: 'all' as const, label: 'Todos' },
];

const EMPTY_FILTER: Record<GalleryFilter, string> = {
  active: 'Nenhum evento em andamento.',
  concluido: 'Nenhum evento concluído.',
  arquivado: 'Nenhum evento arquivado.',
  all: 'Nenhum evento.',
};

const PRESET_DEFAULT_THEME: Record<EventPresetKind, string> = {
  wedding: 'champagne',
  party: 'rose',
  corporate: 'midnight',
  trip: 'botanical',
  custom: 'pearl',
};

interface GalleryEntry {
  note: Note;
  locked: boolean;
  data: EventData | null;
  status: EventStatus;
  readinessScore: number;
  countdownDays: number | null;
}

/** An event in the gallery: all of it opens the event, and what else can be done with it is in its menu. */
function EventGalleryCard({
  entry,
  readOnly,
  onOpen,
  onCustomize,
  onDuplicate,
  onToggleArchive,
  onDelete,
}: {
  entry: GalleryEntry;
  readOnly: boolean;
  onOpen: () => void;
  onCustomize: () => void;
  onDuplicate: () => void;
  onToggleArchive: () => void;
  onDelete: () => void;
}) {
  const { note, locked, data, status, readinessScore, countdownDays } = entry;
  const openMenu = useMenuButton();
  const contextMenu = useContextMenu();
  const coverMedia = useMediaUrl(!locked && data?.coverImage ? data.coverImage : '');
  const photo = !locked && data?.coverImage ? coverMedia.url : null;
  const name = note.title.trim() || 'Evento sem título';
  const summary = data ? summarizeEvent(data) : null;
  const isArchived = status === 'arquivado';
  const expected = data && summary ? data.expectedGuests || summary.guestsTotalPeople : 0;

  const menu = (): (MenuEntry | false)[] => [
    { label: 'Abrir', icon: <ExternalLinkIcon size={14} />, onSelect: onOpen },
    !locked && { label: 'Personalizar', icon: <SlidersAdjustIcon size={14} />, onSelect: onCustomize },
    !locked && { label: 'Duplicar', icon: <CopyIcon size={14} />, onSelect: onDuplicate },
    !locked && {
      label: isArchived ? 'Restaurar' : 'Arquivar',
      icon: isArchived ? <ArchiveRestoreIcon size={14} /> : <ArchiveIcon size={14} />,
      onSelect: onToggleArchive,
    },
    { kind: 'separator' },
    { label: 'Excluir', icon: <TrashIcon size={14} />, danger: true, onSelect: onDelete },
  ];

  return (
    <article
      className={`ev-hub-card${isArchived ? ' is-archived' : ''}`}
      data-font={data?.fontStyle ?? 'editorial'}
      onContextMenu={readOnly ? undefined : contextMenu(menu)}
    >
      <div
        className={`ev-hub-card-cover${photo ? ' has-photo' : ''}`}
        data-cover={data?.coverStyle ?? 'champagne'}
        style={data?.accentColor ? ({ '--ev-card-accent': data.accentColor } as CSSProperties) : undefined}
      >
        {photo ? (
          <img src={photo} alt="" className="ev-hub-card-photo" style={{ objectPosition: `center ${data?.coverFocusY ?? 50}%` }} />
        ) : (
          <span className="ev-hub-card-monogram" aria-hidden="true">
            {locked || !data ? <LockIcon size={20} /> : data.monogram?.trim() || suggestEventMonogram(note.title, data.subtitle)}
          </span>
        )}
      </div>

      <div className="ev-hub-card-body">
        <button type="button" className="ev-hub-card-open" aria-label={`Abrir ${name}`} onClick={onOpen}>
          <strong className="ev-hub-card-title">{name}</strong>
        </button>
        <span className="ev-item-meta">
          {locked || !data ? (
            <span>Protegido com PIN</span>
          ) : (
            <>
              <span>{data.eventDate ? formatEventDatePt(data.eventDate) : 'Sem data'}</span>
              {data.venueName && <span>{data.venueName}</span>}
            </>
          )}
        </span>

        {!locked && data && summary && (
          <>
            <div className="ev-hub-card-now">
              <span className="ev-hub-card-status">
                <span className={`ev-status-dot ev-status-dot--${EVENT_STATUS_META[status].tone}`} aria-hidden="true" />
                {EVENT_STATUS_META[status].shortLabel}
              </span>
              {data.eventDate && !isArchived && <strong>{formatCountdownLabel(countdownDays)}</strong>}
            </div>
            <EventBar pct={readinessScore} />
            <ul className="ev-hub-card-facts">
              <li>{readinessScore}% pronto</li>
              <li>
                {summary.totalBudgetCents > 0
                  ? `${formatMoney(summary.contractedCents, data.currency)} de ${formatMoney(summary.totalBudgetCents, data.currency)}`
                  : plural(summary.vendorsContracted, 'contrato fechado', 'contratos fechados')}
              </li>
              {resolveEventModules(data).guests && expected > 0 && (
                <li>
                  {summary.guestsConfirmedPeople} de {plural(expected, 'convidado', 'convidados')}
                </li>
              )}
            </ul>
          </>
        )}
      </div>

      {!readOnly && (
        <button type="button" className="ev-icon-btn ev-hub-card-menu" aria-label={`Mais ações de ${name}`} onClick={openMenu(menu)}>
          <MoreHorizontalIcon size={16} />
        </button>
      )}
    </article>
  );
}

export function EventsHubGallery({
  eventNotes,
  lockedNoteIds,
  todayIso,
  readOnly,
  onSelectEvent,
  onQuickStartWedding,
  onOpenCreateStudio,
  onCustomizeEvent,
  onDuplicateEvent,
  onToggleArchiveEvent,
  onDeleteEvent,
}: {
  eventNotes: readonly Note[];
  lockedNoteIds?: ReadonlySet<string>;
  todayIso: string;
  readOnly: boolean;
  onSelectEvent: (noteId: string) => void;
  onQuickStartWedding: () => void;
  onOpenCreateStudio: (preset?: EventPresetKind) => void;
  onCustomizeEvent: (noteId: string) => void;
  onDuplicateEvent: (noteId: string) => void;
  onToggleArchiveEvent: (noteId: string, nextStatus: EventStatus) => void;
  onDeleteEvent: (noteId: string, title: string) => void;
}) {
  const [filter, setFilter] = useState<GalleryFilter>('active');
  const [search, setSearch] = useState('');

  const entries = useMemo<GalleryEntry[]>(() => {
    return eventNotes.map((en) => {
      const locked = Boolean(en.lock && !lockedNoteIds?.has(en.id));
      if (locked) {
        return {
          note: en,
          locked: true,
          data: null,
          status: 'planejando',
          readinessScore: 0,
          countdownDays: null,
        };
      }
      const parsed = parseEventsData(en.content);
      const sum = summarizeEvent(parsed, todayIso);
      const readiness = computeEventReadiness(parsed, todayIso);
      return {
        note: en,
        locked: false,
        data: parsed,
        status: getEffectiveEventStatus(parsed),
        readinessScore: readiness.score,
        countdownDays: sum.countdownDays,
      };
    });
  }, [eventNotes, lockedNoteIds, todayIso]);

  const filtered = useMemo(() => {
    const q = search.trim().toLocaleLowerCase('pt-BR');
    return entries.filter((item) => {
      if (filter === 'active' && (item.status === 'concluido' || item.status === 'arquivado')) return false;
      if (filter === 'concluido' && item.status !== 'concluido') return false;
      if (filter === 'arquivado' && item.status !== 'arquivado') return false;
      if (!q) return true;
      const hay = `${item.note.title} ${item.data?.subtitle ?? ''} ${item.data?.venueName ?? ''}`.toLocaleLowerCase('pt-BR');
      return hay.includes(q);
    });
  }, [entries, filter, search]);

  if (eventNotes.length === 0) {
    return (
      <div className="spec-page-scroll">
        <div className="spec-page-container ev-page ev-hub">
          <section className="ev-hub-empty-hero">
            <h1 className="ev-hub-page-title">Planeje um evento do começo ao fim</h1>
            <p>
              Prazos, fornecedores, convidados, orçamento e o roteiro do dia no mesmo lugar. As parcelas podem ir para
              Finanças, e o convite sai pronto em imagem.
            </p>
            {!readOnly && (
              <div className="ev-hub-hero-actions">
                <button type="button" className="ev-btn ev-btn--primary" onClick={() => onOpenCreateStudio('wedding')}>
                  <PlusIcon size={14} />
                  <span>Novo evento</span>
                </button>
                <button type="button" className="ev-btn" onClick={onQuickStartWedding}>
                  <span>Planejar Casamento</span>
                </button>
              </div>
            )}
          </section>

          <EventSection title="Ou comece por um modelo">
            <ul className="ev-outputs">
              {EVENT_PRESETS.map((preset) => (
                <li key={preset.id}>
                  <button type="button" disabled={readOnly} onClick={() => onOpenCreateStudio(preset.id)}>
                    <span className="ev-seal ev-seal--sm" data-cover={PRESET_DEFAULT_THEME[preset.id]} aria-hidden="true">
                      <EventPresetIcon preset={preset.id} size={20} />
                    </span>
                    <span className="ev-item-text">
                      <span className="ev-item-title">{preset.label}</span>
                      <span className="ev-item-meta">{preset.description}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </EventSection>
        </div>
      </div>
    );
  }

  const activeEntries = entries.filter((e) => e.status !== 'arquivado' && e.status !== 'concluido');
  const nextUpcoming = [...activeEntries]
    .filter((e) => e.countdownDays !== null && e.countdownDays >= 0)
    .sort((a, b) => (a.countdownDays ?? 99999) - (b.countdownDays ?? 99999))[0];
  const managedBudgetCents = entries
    .filter((e) => !e.locked && e.data && e.status !== 'arquivado' && e.data.currency === 'BRL')
    .reduce((sum, e) => sum + (e.data?.totalBudgetCents ?? 0), 0);
  const scoredEntries = activeEntries.filter((e) => !e.locked);
  const avgReadiness =
    scoredEntries.length > 0
      ? Math.round(scoredEntries.reduce((sum, e) => sum + e.readinessScore, 0) / scoredEntries.length)
      : 0;

  return (
    <div className="spec-page-scroll">
      <div className="spec-page-container ev-page ev-hub">
        <header className="ev-hub-head">
          <h1 className="ev-hub-page-title">Meus Eventos</h1>
          {!readOnly && (
            <button type="button" className="ev-btn ev-btn--primary" onClick={() => onOpenCreateStudio('wedding')}>
              <PlusIcon size={14} />
              <span>Novo evento</span>
            </button>
          )}
        </header>

        {/* With only one event, its own card already says all of this. */}
        {activeEntries.length > 1 && (
          <section className="ev-metric-strip" aria-label="Resumo dos eventos">
            <EventFigure
              label="Próximo"
              value={nextUpcoming ? formatCountdownLabel(nextUpcoming.countdownDays) : 'Sem data'}
              sub={nextUpcoming ? nextUpcoming.note.title.trim() || 'Evento sem título' : 'Nenhum evento com data'}
            />
            <EventFigure label="Em andamento" value={activeEntries.length} sub={`${plural(entries.length, 'evento', 'eventos')} ao todo`} />
            <EventFigure label="Orçamento somado" value={formatMoney(managedBudgetCents, 'BRL')} sub="Só os eventos em reais" />
            <EventFigure label="Prontidão média" value={`${avgReadiness}%`} pct={avgReadiness} />
          </section>
        )}

        <div className="ev-toolbar">
          <SegmentedControl options={GALLERY_FILTER_OPTIONS} value={filter} onChange={setFilter} ariaLabel="Filtrar eventos por status" />
          {(eventNotes.length > 3 || search) && <EventSearch value={search} onChange={setSearch} label="Buscar evento ou local" />}
        </div>

        {filtered.length > 0 ? (
          <div className="ev-gallery-grid">
            {filtered.map((entry) => (
              <EventGalleryCard
                key={entry.note.id}
                entry={entry}
                readOnly={readOnly}
                onOpen={() => onSelectEvent(entry.note.id)}
                onCustomize={() => onCustomizeEvent(entry.note.id)}
                onDuplicate={() => onDuplicateEvent(entry.note.id)}
                onToggleArchive={() =>
                  onToggleArchiveEvent(entry.note.id, entry.status === 'arquivado' ? 'planejando' : 'arquivado')
                }
                onDelete={() => onDeleteEvent(entry.note.id, entry.note.title.trim() || 'Evento')}
              />
            ))}
          </div>
        ) : (
          <EventEmpty title={search.trim() ? 'Nenhum evento com esse nome ou local.' : EMPTY_FILTER[filter]} />
        )}
      </div>
    </div>
  );
}
