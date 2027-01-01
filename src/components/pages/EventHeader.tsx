import { useEffect, useRef, useState } from 'react';
import { useMediaUrl } from '../../hooks/useMediaUrl';
import {
  EVENT_STATUS_LIST,
  EVENT_STATUS_META,
  buildGoogleMapsUrl,
  formatEventDatePt,
  getEffectiveEventStatus,
  suggestEventMonogram,
  type EventData,
  type EventPresetKind,
  type EventStatus,
} from '../../lib/events';
import { saveMediaFile } from '../../lib/mediaStore';
import { useMenuButton } from '../ContextMenu';
import {
  ArrowLeftIcon,
  CalendarIcon,
  ChevronDownIcon,
  CopyIcon,
  CoverBannerIcon,
  DownloadIcon,
  ExternalLinkIcon,
  LockIcon,
  MapPinIcon,
  MoreHorizontalIcon,
  PlusIcon,
  SlidersAdjustIcon,
  SparklesIcon,
  TrashIcon,
  UnlockIcon,
} from '../Icons';
import type { PinModalMode } from '../PinModal';
import { EventPresetIcon } from './EventIcons';

export type CustomizeSectionId = 'identity' | 'schedule_venue' | 'budget' | 'modules';

export interface EventSwitcherItem {
  id: string;
  preset: EventPresetKind;
  label: string;
  countdown: string;
  status: EventStatus;
}

/** The top of an event, laid out as that of Finanças: its name, when, where, and what can be done with it. */
export function EventHeader({
  noteId,
  title,
  data,
  eventSwitcherItems,
  readOnly,
  isProtected,
  onUpdateTitle,
  onChangeStatus,
  onChangeDate,
  onUploadCover,
  onOpenGallery,
  onSelectEventBook,
  onOpenCreate,
  onOpenCustomize,
  onOpenInviteCard,
  onOpenDuplicate,
  onExportDossier,
  onExportSummary,
  onExportBudgetCsv,
  onExportGuestsCsv,
  onLockNow,
  onOpenPinModal,
  onDeleteEvent,
  onNotify,
}: {
  noteId: string;
  title: string;
  data: EventData;
  eventSwitcherItems: readonly EventSwitcherItem[];
  readOnly: boolean;
  isProtected: boolean;
  onUpdateTitle: (title: string) => void;
  onChangeStatus: (status: EventStatus) => void;
  onChangeDate: (nextDate: string, nextTime: string | undefined, recalculate: boolean) => void;
  onUploadCover: (mediaUri: string) => void;
  onOpenGallery: () => void;
  onSelectEventBook?: (noteId: string) => void;
  onOpenCreate?: () => void;
  onOpenCustomize: (section: CustomizeSectionId) => void;
  onOpenInviteCard: () => void;
  onOpenDuplicate?: () => void;
  onExportDossier: () => void;
  onExportSummary: () => void;
  onExportBudgetCsv: () => void;
  onExportGuestsCsv: () => void;
  onLockNow?: () => void;
  onOpenPinModal?: (mode: PinModalMode) => void;
  onDeleteEvent?: () => void;
  onNotify?: (msg: string) => void;
}) {
  const menuButton = useMenuButton();
  const [dateOpen, setDateOpen] = useState(false);
  const [draftDate, setDraftDate] = useState(data.eventDate);
  const [draftTime, setDraftTime] = useState(data.eventTime ?? '');
  const [recalcOnDateChange, setRecalcOnDateChange] = useState(true);
  const [uploadingCover, setUploadingCover] = useState(false);
  const dateRef = useRef<HTMLDivElement>(null);
  const coverInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setDraftDate(data.eventDate);
    setDraftTime(data.eventTime ?? '');
  }, [data.eventDate, data.eventTime]);

  useEffect(() => {
    if (!dateOpen) return;
    const onOutside = (e: MouseEvent) => {
      if (!dateRef.current?.contains(e.target as Node)) setDateOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDateOpen(false);
    };
    window.addEventListener('mousedown', onOutside);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onOutside);
      window.removeEventListener('keydown', onKey);
    };
  }, [dateOpen]);

  const coverMedia = useMediaUrl(data.coverImage ?? '');
  const status = getEffectiveEventStatus(data);
  const statusMeta = EVENT_STATUS_META[status];
  const monogram = data.monogram?.trim() || suggestEventMonogram(title, data.subtitle);
  const mapsUrl = buildGoogleMapsUrl([data.venueName, data.venueAddress].filter(Boolean).join(', '));

  const handleCoverPick = async (file: File | null) => {
    if (!file) return;
    setUploadingCover(true);
    try {
      const saved = await saveMediaFile(file, file.name, noteId);
      onUploadCover(`media:${saved.id}`);
      window.dispatchEvent(new CustomEvent('pore:media-updated', { detail: { ids: [saved.id] } }));
      onNotify?.('Foto de capa atualizada.');
    } catch {
      onNotify?.('Não foi possível salvar a foto de capa.');
    } finally {
      setUploadingCover(false);
      if (coverInputRef.current) coverInputRef.current.value = '';
    }
  };

  const applyDate = () => {
    if (!draftDate) return;
    onChangeDate(draftDate, draftTime.trim() || undefined, recalcOnDateChange && draftDate !== data.eventDate);
    setDateOpen(false);
  };

  const openSwitcher = menuButton(() => [
    ...eventSwitcherItems.map((item) => ({
      label: item.label,
      icon: <EventPresetIcon preset={item.preset} size={14} />,
      checked: item.id === noteId,
      shortcut: item.countdown,
      onSelect: () => onSelectEventBook?.(item.id),
    })),
    { kind: 'separator' as const },
    !readOnly && onOpenCreate && { label: 'Novo evento', icon: <PlusIcon size={14} />, onSelect: onOpenCreate },
  ]);

  const openStatus = menuButton(() =>
    EVENT_STATUS_LIST.map((opt) => ({
      label: opt.label,
      icon: <span className={`ev-status-dot ev-status-dot--${opt.tone}`} />,
      checked: opt.id === status,
      onSelect: () => onChangeStatus(opt.id),
    })),
  );

  const openMore = menuButton(() => [
    !readOnly && { label: 'Personalizar', icon: <SlidersAdjustIcon size={14} />, onSelect: () => onOpenCustomize('identity') },
    { label: 'Convite em imagem', icon: <SparklesIcon size={14} />, onSelect: onOpenInviteCard },
    !readOnly && {
      label: data.coverImage ? 'Trocar foto de capa' : 'Pôr foto de capa',
      icon: <CoverBannerIcon size={14} />,
      onSelect: () => coverInputRef.current?.click(),
    },
    !readOnly && onOpenDuplicate && { label: 'Duplicar evento', icon: <CopyIcon size={14} />, onSelect: onOpenDuplicate },
    !readOnly && onOpenCreate && { label: 'Novo evento', icon: <PlusIcon size={14} />, onSelect: onOpenCreate },
    { kind: 'separator' },
    {
      label: 'Exportar',
      icon: <DownloadIcon size={14} />,
      submenu: [
        { label: 'Dossiê completo (.md)', onSelect: onExportDossier },
        { label: 'Resumo (.md)', onSelect: onExportSummary },
        { label: 'Orçamento (.csv)', onSelect: onExportBudgetCsv },
        { label: 'Convidados (.csv)', onSelect: onExportGuestsCsv },
      ],
    },
    { kind: 'separator' },
    onOpenPinModal && !isProtected && { label: 'Proteger com PIN', icon: <LockIcon size={14} />, onSelect: () => onOpenPinModal('set') },
    onOpenPinModal && isProtected && onLockNow && { label: 'Trancar agora', icon: <LockIcon size={14} />, onSelect: onLockNow },
    onOpenPinModal && isProtected && { label: 'Remover PIN', icon: <UnlockIcon size={14} />, onSelect: () => onOpenPinModal('remove') },
    { kind: 'separator' },
    !readOnly && onDeleteEvent && { label: 'Excluir evento', icon: <TrashIcon size={14} />, danger: true, onSelect: onDeleteEvent },
  ]);

  return (
    <header className="ev-head">
      {data.coverImage && coverMedia.url && (
        <div className="page-cover-banner ev-head-cover">
          <img src={coverMedia.url} alt="" style={{ objectPosition: `center ${data.coverFocusY ?? 50}%` }} />
          {!readOnly && (
            <div className="page-cover-actions">
              <button type="button" className="page-cover-btn" disabled={uploadingCover} onClick={() => coverInputRef.current?.click()}>
                <CoverBannerIcon size={12} />
                <span>{uploadingCover ? 'Enviando…' : 'Trocar foto'}</span>
              </button>
            </div>
          )}
        </div>
      )}
      <input
        ref={coverInputRef}
        type="file"
        accept="image/*"
        hidden
        onChange={(e) => void handleCoverPick(e.target.files?.[0] ?? null)}
      />

      <button type="button" className="ev-head-back" onClick={onOpenGallery}>
        <ArrowLeftIcon size={14} />
        <span>Todos os eventos</span>
      </button>

      <div className="ev-head-row">
        <button
          type="button"
          className={`ev-seal${monogram.length > 3 ? ' is-long' : ''}`}
          disabled={readOnly}
          data-cover={data.coverStyle ?? 'champagne'}
          aria-label={`Monograma ${monogram}. Editar nome, tema e cores`}
          title="Editar nome, tema e cores"
          onClick={() => onOpenCustomize('identity')}
        >
          <span aria-hidden="true">{monogram}</span>
        </button>

        <div className="ev-head-main">
          <div className="ev-head-title">
            <input
              type="text"
              className="ev-head-title-input"
              value={title}
              readOnly={readOnly}
              placeholder="Nome do evento"
              aria-label="Nome do evento"
              onChange={(e) => onUpdateTitle(e.target.value)}
            />
            {eventSwitcherItems.length > 1 && onSelectEventBook && (
              <button
                type="button"
                className="ev-icon-btn ev-icon-btn--bare"
                aria-label="Trocar de evento"
                aria-haspopup="menu"
                title="Trocar de evento"
                onClick={openSwitcher}
              >
                <ChevronDownIcon size={16} />
              </button>
            )}
          </div>
          {data.subtitle && <p className="ev-head-sub">{data.subtitle}</p>}
          <div className="ev-head-facts">
            <div className="ev-head-date" ref={dateRef}>
              <button
                type="button"
                className="ev-fact"
                disabled={readOnly}
                aria-expanded={dateOpen}
                onClick={() => setDateOpen((prev) => !prev)}
              >
                <CalendarIcon size={14} />
                <span>
                  {formatEventDatePt(data.eventDate)}
                  {data.eventTime ? ` às ${data.eventTime}` : ''}
                </span>
              </button>
              {dateOpen && (
                <div className="ev-inline-popover" role="dialog" aria-label="Alterar data e horário">
                  <div className="ev-form-grid">
                    <div className="ev-field">
                      <label className="ev-field-label" htmlFor="ev-pop-date">Nova data</label>
                      <input id="ev-pop-date" type="date" className="ev-input" value={draftDate} onChange={(e) => setDraftDate(e.target.value)} />
                    </div>
                    <div className="ev-field">
                      <label className="ev-field-label" htmlFor="ev-pop-time">Horário</label>
                      <input id="ev-pop-time" type="time" className="ev-input" value={draftTime} onChange={(e) => setDraftTime(e.target.value)} />
                    </div>
                  </div>
                  {draftDate !== data.eventDate && (
                    <label className="ev-switch-row ev-popover-check">
                      <input type="checkbox" checked={recalcOnDateChange} onChange={(e) => setRecalcOnDateChange(e.target.checked)} />
                      <span>Recalcular prazos das tarefas pendentes</span>
                    </label>
                  )}
                  <div className="ev-popover-actions">
                    <button type="button" className="ev-btn ev-btn--ghost" onClick={() => setDateOpen(false)}>Cancelar</button>
                    <button type="button" className="ev-btn ev-btn--primary" onClick={applyDate}>Aplicar</button>
                  </div>
                </div>
              )}
            </div>

            <span className="ev-head-place">
              <button type="button" className="ev-fact" disabled={readOnly} onClick={() => onOpenCustomize('schedule_venue')}>
                <MapPinIcon size={14} />
                <span>{data.venueName || 'Definir local'}</span>
              </button>
              {mapsUrl && (
                <a className="ev-fact" href={mapsUrl} target="_blank" rel="noopener noreferrer" aria-label="Abrir o local no Google Maps" title="Abrir no Google Maps">
                  <ExternalLinkIcon size={12} />
                </a>
              )}
            </span>

            <button type="button" className="ev-fact ev-fact--status" disabled={readOnly} aria-haspopup="menu" onClick={openStatus}>
              <span className={`ev-status-dot ev-status-dot--${statusMeta.tone}`} aria-hidden="true" />
              <span>{statusMeta.label}</span>
              {!readOnly && <ChevronDownIcon size={12} />}
            </button>
          </div>
        </div>

        <div className="ev-head-actions">
          <button type="button" className="ev-btn ev-head-wide" onClick={onOpenInviteCard}>
            <SparklesIcon size={14} />
            <span>Convite</span>
          </button>
          {!readOnly && (
            <button type="button" className="ev-btn ev-head-wide" onClick={() => onOpenCustomize('identity')}>
              <SlidersAdjustIcon size={14} />
              <span>Personalizar</span>
            </button>
          )}
          <button type="button" className="ev-icon-btn" aria-label="Mais ações do evento" aria-haspopup="menu" onClick={openMore}>
            <MoreHorizontalIcon size={16} />
          </button>
        </div>
      </div>
    </header>
  );
}
