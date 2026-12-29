import { useMemo, useState, type CSSProperties } from 'react';
import { useMediaUrl } from '../../hooks/useMediaUrl';
import {
  EVENT_PRESETS,
  EVENT_STATUS_META,
  formatCountdownLabel,
  formatEventDatePt,
  getDefaultModulesForPreset,
  getEffectiveEventStatus,
  parseEventsData,
  resolveEventModules,
  suggestEventMonogram,
  summarizeEvent,
  type EventData,
  type EventPresetKind,
  type EventStatus,
} from '../../lib/events';
import { EVENT_COVER_THEMES, computeEventReadiness } from '../../lib/eventsAnalytics';
import { formatMoney } from '../../lib/finances';
import type { Note } from '../../types/note';
import {
  ArchiveIcon,
  ArchiveRestoreIcon,
  CopyIcon,
  LockIcon,
  PlusIcon,
  SearchIcon,
  SlidersAdjustIcon,
  TrashIcon,
} from '../Icons';
import { SegmentedControl } from '../SegmentedControl';
import { EventPresetBadge, EventPresetIcon } from './EventIcons';

type GalleryFilter = 'active' | 'concluido' | 'arquivado' | 'all';

const GALLERY_FILTER_OPTIONS = [
  { value: 'active' as const, label: 'Ativos' },
  { value: 'concluido' as const, label: 'Concluídos' },
  { value: 'arquivado' as const, label: 'Arquivados' },
  { value: 'all' as const, label: 'Todos' },
];

const PRESET_DEFAULT_THEME: Record<EventPresetKind, string> = {
  wedding: 'champagne',
  party: 'rose',
  corporate: 'midnight',
  trip: 'botanical',
  custom: 'pearl',
};

const MODULE_LABELS: { key: 'guests' | 'tables' | 'ceremony' | 'music' | 'packing'; label: string }[] = [
  { key: 'guests', label: 'Convidados' },
  { key: 'tables', label: 'Mesas' },
  { key: 'ceremony', label: 'Cerimônia' },
  { key: 'music', label: 'Trilha' },
  { key: 'packing', label: 'Kit do dia' },
];

interface GalleryEntry {
  note: Note;
  locked: boolean;
  data: EventData | null;
  status: EventStatus;
  readinessScore: number;
  countdownDays: number | null;
}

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
  const coverMedia = useMediaUrl(!locked && data?.coverImage ? data.coverImage : '');
  const hasPhoto = Boolean(!locked && data?.coverImage && coverMedia.url);
  const themeId = data?.coverStyle ?? 'champagne';
  const statusMeta = EVENT_STATUS_META[status];
  const monogram = data ? data.monogram?.trim() || suggestEventMonogram(note.title, data.subtitle) : 'EV';
  const summary = data ? summarizeEvent(data) : null;
  const modules = data ? resolveEventModules(data) : null;
  const isArchived = status === 'arquivado';

  const coverStyle = data?.accentColor
    ? ({ '--ev-card-accent': data.accentColor } as CSSProperties)
    : undefined;

  return (
    <article className={`ev-hub-card${isArchived ? ' is-archived' : ''}`} data-font={data?.fontStyle ?? 'editorial'}>
      <button type="button" className="ev-hub-card-cover-btn" onClick={onOpen}>
        <div
          className={`ev-hub-card-cover${hasPhoto ? ' has-photo' : ''}`}
          data-cover={themeId}
          style={coverStyle}
        >
          {hasPhoto && coverMedia.url && (
            <>
              <img
                src={coverMedia.url}
                alt=""
                className="ev-hub-card-photo"
                style={{ objectPosition: `center ${data?.coverFocusY ?? 50}%` }}
              />
              <span className="ev-hub-card-scrim" aria-hidden="true" />
            </>
          )}
          <div className="ev-hub-card-cover-top">
            <span className={`ev-status-pill ev-status-pill--${statusMeta.tone}`}>
              <span className="ev-status-dot" aria-hidden="true" />
              <span>{statusMeta.shortLabel}</span>
            </span>
            {locked ? (
              <span className="ev-hub-card-lock" aria-label="Protegido com PIN">
                <LockIcon size={12} />
              </span>
            ) : (
              <span className="ev-hub-card-countdown">{formatCountdownLabel(countdownDays)}</span>
            )}
          </div>
          <div className="ev-hub-card-monogram-row">
            <span className="ev-hub-card-monogram">{locked ? '••' : monogram}</span>
            {data && !locked && (
              <EventPresetIcon preset={data.preset} size={14} className="ev-hub-card-preset-icon" />
            )}
          </div>
        </div>
      </button>

      <div className="ev-hub-card-body">
        <button type="button" className="ev-hub-card-title-btn" onClick={onOpen}>
          <strong className="ev-hub-card-title">{note.title.trim() || 'Evento sem título'}</strong>
          <span className="ev-kpi-sub">
            {locked
              ? 'Conteúdo protegido por PIN'
              : [
                  data?.eventDate ? formatEventDatePt(data.eventDate) : '',
                  data?.venueName ?? '',
                ]
                  .filter(Boolean)
                  .join(' · ') || 'Defina data e local'}
          </span>
        </button>

        {!locked && data && summary && (
          <>
            <div className="ev-hub-card-progress">
              <div className="ev-cat-top">
                <span className="ev-kpi-sub">Prontidão</span>
                <strong className="ev-hub-card-pct">{readinessScore}%</strong>
              </div>
              <div className="ev-progress ev-progress--xs">
                <div className="ev-progress-fill" style={{ width: `${readinessScore}%` }} />
              </div>
            </div>

            <div className="ev-hub-card-metrics">
              <span>
                {summary.totalBudgetCents > 0
                  ? `${formatMoney(summary.contractedCents, data.currency)} / ${formatMoney(summary.totalBudgetCents, data.currency)}`
                  : 'Orçamento livre'}
              </span>
              {modules?.guests ? (
                <span>{summary.guestsConfirmedPeople}/{data.expectedGuests || summary.guestsTotalPeople} conf.</span>
              ) : (
                <span>{summary.vendorsContracted} forn.</span>
              )}
            </div>

            {data.palette && data.palette.length > 0 && (
              <div className="ev-dots-palette" aria-label="Paleta">
                {data.palette.slice(0, 6).map((sw) => (
                  <i key={sw.id} style={{ background: sw.hex }} title={sw.name} />
                ))}
              </div>
            )}
          </>
        )}

        {!readOnly && (
          <div className="ev-hub-card-actions">
            <button type="button" className="ev-btn ev-btn--sm" onClick={onOpen}>
              Abrir
            </button>
            {!locked && (
              <>
                <button
                  type="button"
                  className="ev-icon-btn ev-icon-btn--bare"
                  title="Personalizar"
                  aria-label={`Personalizar ${note.title || 'evento'}`}
                  onClick={onCustomize}
                >
                  <SlidersAdjustIcon size={14} />
                </button>
                <button
                  type="button"
                  className="ev-icon-btn ev-icon-btn--bare"
                  title="Duplicar"
                  aria-label={`Duplicar ${note.title || 'evento'}`}
                  onClick={onDuplicate}
                >
                  <CopyIcon size={14} />
                </button>
                <button
                  type="button"
                  className="ev-icon-btn ev-icon-btn--bare"
                  title={isArchived ? 'Restaurar' : 'Arquivar'}
                  aria-label={isArchived ? `Restaurar ${note.title || 'evento'}` : `Arquivar ${note.title || 'evento'}`}
                  onClick={onToggleArchive}
                >
                  {isArchived ? <ArchiveRestoreIcon size={14} /> : <ArchiveIcon size={14} />}
                </button>
              </>
            )}
            <button
              type="button"
              className="ev-icon-btn ev-icon-btn--bare ev-icon-btn--danger"
              title="Excluir"
              aria-label={`Excluir ${note.title || 'evento'}`}
              onClick={onDelete}
            >
              <TrashIcon size={14} />
            </button>
          </div>
        )}
      </div>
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
            <span className="ev-hub-eyebrow">Central de Eventos</span>
            <h1 className="ev-hub-hero-title">Planeje momentos memoráveis com clareza</h1>
            <p className="ev-hub-hero-sub">
              Organize casamentos, festas, retiros e encontros com identidade própria, convite Save the Date em PNG,
              orçamento sincronizado com Finanças, fornecedores e cronograma.
            </p>
            {!readOnly && (
              <div className="ev-hub-hero-actions">
                <button
                  type="button"
                  className="ev-btn ev-btn--primary"
                  onClick={() => onOpenCreateStudio('wedding')}
                >
                  <PlusIcon size={14} />
                  <span>Criar evento personalizado</span>
                </button>
                <button
                  type="button"
                  className="ev-btn"
                  onClick={onQuickStartWedding}
                >
                  <span>Planejar Casamento</span>
                </button>
              </div>
            )}
          </section>

          <section className="ev-hub-templates">
            <div className="ev-card-head">
              <h2 className="ev-card-title">Escolha um modelo para começar</h2>
              <span className="ev-kpi-sub">Todos os módulos e temas podem ser ajustados depois</span>
            </div>
            <div className="ev-hub-template-grid">
              {EVENT_PRESETS.map((preset) => {
                const themeId = PRESET_DEFAULT_THEME[preset.id];
                const themeMeta = EVENT_COVER_THEMES.find((t) => t.id === themeId) ?? EVENT_COVER_THEMES[0];
                const mods = getDefaultModulesForPreset(preset.id);
                return (
                  <button
                    key={preset.id}
                    type="button"
                    disabled={readOnly}
                    className="ev-hub-template-card"
                    onClick={() => onOpenCreateStudio(preset.id)}
                  >
                    <div
                      className="ev-hub-template-swatch"
                      data-cover={themeId}
                    >
                      <EventPresetBadge preset={preset.id} size="md" />
                      <span className="ev-dots-palette" aria-hidden="true">
                        {themeMeta.defaultPalette.map((sw) => (
                          <i key={sw.name} style={{ background: sw.hex }} />
                        ))}
                      </span>
                    </div>
                    <div className="ev-hub-template-body">
                      <strong>{preset.label}</strong>
                      <span>{preset.description}</span>
                      <div className="ev-hub-template-mods">
                        {MODULE_LABELS.filter((m) => mods[m.key]).map((m) => (
                          <span key={m.key} className="ev-hub-mod-tag">{m.label}</span>
                        ))}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>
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
        <header className="ev-header">
          <div className="ev-title-group">
            <h1 className="ev-hub-page-title">Meus Eventos</h1>
            <p className="ev-subtitle">
              <span>{entries.length} {entries.length === 1 ? 'evento cadastrado' : 'eventos cadastrados'}</span>
              <span>· Controle visual, personalização e acompanhamento</span>
            </p>
          </div>
          {!readOnly && (
            <button
              type="button"
              className="ev-btn ev-btn--primary"
              onClick={() => onOpenCreateStudio('wedding')}
            >
              <PlusIcon size={14} />
              <span>Novo evento</span>
            </button>
          )}
        </header>

        <section className="ev-metric-strip" aria-label="Resumo geral dos eventos">
          <div className="ev-metric-cell">
            <span className="ev-kpi-label">Eventos ativos</span>
            <strong className="ev-kpi-value">{activeEntries.length}</strong>
            <span className="ev-kpi-sub">{entries.length} no total</span>
          </div>
          <div className="ev-metric-cell">
            <span className="ev-kpi-label">Próximo evento</span>
            <strong className="ev-kpi-value">
              {nextUpcoming ? formatCountdownLabel(nextUpcoming.countdownDays) : '—'}
            </strong>
            <span className="ev-kpi-sub">{nextUpcoming ? nextUpcoming.note.title || 'Evento' : 'Nenhum agendado'}</span>
          </div>
          <div className="ev-metric-cell">
            <span className="ev-kpi-label">Orçamento ativo (BRL)</span>
            <strong className="ev-kpi-value">{formatMoney(managedBudgetCents, 'BRL')}</strong>
            <span className="ev-kpi-sub">Soma dos tetos</span>
          </div>
          <div className="ev-metric-cell">
            <span className="ev-kpi-label">Prontidão média</span>
            <strong className="ev-kpi-value">{avgReadiness}%</strong>
            <span className="ev-kpi-sub">{scoredEntries.length} em andamento</span>
          </div>
        </section>

        <div className="ev-toolbar">
          <div className="ev-toolbar-filters">
            <div className="ev-search-wrap">
              <SearchIcon size={14} className="ev-search-icon" />
              <input
                type="search"
                className="ev-search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar evento ou local..."
                aria-label="Buscar eventos"
              />
            </div>
          </div>
          <SegmentedControl
            options={GALLERY_FILTER_OPTIONS}
            value={filter}
            onChange={setFilter}
            ariaLabel="Filtrar eventos por status"
          />
        </div>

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
                onToggleArchiveEvent(
                  entry.note.id,
                  entry.status === 'arquivado' ? 'planejando' : 'arquivado',
                )
              }
              onDelete={() => onDeleteEvent(entry.note.id, entry.note.title.trim() || 'Evento')}
            />
          ))}

          {!readOnly && (
            <button
              type="button"
              className="ev-hub-add-card"
              onClick={() => onOpenCreateStudio('wedding')}
            >
              <PlusIcon size={20} />
              <strong>Novo evento</strong>
              <span>Criar no Estúdio com prévia ao vivo</span>
            </button>
          )}
        </div>

        {filtered.length === 0 && (
          <div className="ev-empty">
            <strong>Nenhum evento neste filtro.</strong>
            <span>Troque o filtro de status ou crie um novo evento.</span>
          </div>
        )}
      </div>
    </div>
  );
}
