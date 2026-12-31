import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { useMediaUrl } from '../../hooks/useMediaUrl';
import {
  EVENT_PRESETS,
  EVENT_STATUS_LIST,
  EVENT_STATUS_META,
  buildGoogleMapsUrl,
  formatCountdownLabel,
  formatEventDatePt,
  getEffectiveEventStatus,
  suggestEventMonogram,
  type EventData,
  type EventPresetKind,
  type EventStatus,
} from '../../lib/events';
import { saveMediaFile } from '../../lib/mediaStore';
import {
  ArrowLeftIcon,
  CalendarIcon,
  ChevronDownIcon,
  CopyIcon,
  CoverBannerIcon,
  DownloadIcon,
  EditIcon,
  ListChecksIcon,
  LockIcon,
  MapPinIcon,
  MoreHorizontalIcon,
  PlusIcon,
  SlidersAdjustIcon,
  SparklesIcon,
  TrashIcon,
  UnlockIcon,
  WalletIcon,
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

function CornerFiligree({ className }: { className: string }) {
  return (
    <svg
      className={`ev-banner-filigree ${className}`}
      viewBox="0 0 48 48"
      fill="none"
      aria-hidden="true"
    >
      <path d="M2 46V6a4 4 0 0 1 4-4h40" stroke="currentColor" strokeWidth="1" />
      <path d="M2 24A22 22 0 0 0 24 2" stroke="currentColor" strokeWidth="0.9" opacity="0.6" />
      <circle cx="9" cy="9" r="2" fill="currentColor" opacity="0.7" />
    </svg>
  );
}

export function EventHeroBanner({
  noteId,
  title,
  data,
  countdownDays,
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
  countdownDays: number | null;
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
  const [menuOpen, setMenuOpen] = useState(false);
  const [statusMenuOpen, setStatusMenuOpen] = useState(false);
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [datePopoverOpen, setDatePopoverOpen] = useState(false);
  const [draftDate, setDraftDate] = useState(data.eventDate);
  const [draftTime, setDraftTime] = useState(data.eventTime ?? '');
  const [recalcOnDateChange, setRecalcOnDateChange] = useState(true);
  const [uploadingCover, setUploadingCover] = useState(false);

  const menuRef = useRef<HTMLDivElement>(null);
  const statusRef = useRef<HTMLDivElement>(null);
  const switcherRef = useRef<HTMLDivElement>(null);
  const datePopoverRef = useRef<HTMLDivElement>(null);
  const coverInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setDraftDate(data.eventDate);
    setDraftTime(data.eventTime ?? '');
  }, [data.eventDate, data.eventTime]);

  useEffect(() => {
    if (!menuOpen && !statusMenuOpen && !switcherOpen && !datePopoverOpen) return;
    const onOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (menuOpen && menuRef.current && !menuRef.current.contains(target)) {
        setMenuOpen(false);
      }
      if (statusMenuOpen && statusRef.current && !statusRef.current.contains(target)) {
        setStatusMenuOpen(false);
      }
      if (switcherOpen && switcherRef.current && !switcherRef.current.contains(target)) {
        setSwitcherOpen(false);
      }
      if (datePopoverOpen && datePopoverRef.current && !datePopoverRef.current.contains(target)) {
        setDatePopoverOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMenuOpen(false);
        setStatusMenuOpen(false);
        setSwitcherOpen(false);
        setDatePopoverOpen(false);
      }
    };
    window.addEventListener('mousedown', onOutside);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onOutside);
      window.removeEventListener('keydown', onKey);
    };
  }, [menuOpen, statusMenuOpen, switcherOpen, datePopoverOpen]);

  const coverMedia = useMediaUrl(data.coverImage ?? '');
  const hasPhoto = Boolean(data.coverImage && coverMedia.url);
  const status = getEffectiveEventStatus(data);
  const statusMeta = EVENT_STATUS_META[status];
  const presetLabel = EVENT_PRESETS.find((p) => p.id === data.preset)?.label ?? 'Evento';
  const monogram = data.monogram?.trim() || suggestEventMonogram(title, data.subtitle);

  const receptionMaps = buildGoogleMapsUrl(
    [data.venueName, data.venueAddress].filter(Boolean).join(', '),
  );

  const monthsPart = countdownDays !== null && countdownDays > 0 ? Math.floor(countdownDays / 30) : 0;
  const daysPart = countdownDays !== null && countdownDays > 0 ? countdownDays % 30 : 0;

  const handleCoverPick = async (file: File | null) => {
    if (!file) return;
    setUploadingCover(true);
    try {
      const saved = await saveMediaFile(file, file.name, noteId);
      const uri = `media:${saved.id}`;
      onUploadCover(uri);
      window.dispatchEvent(new CustomEvent('pore:media-updated', { detail: { ids: [saved.id] } }));
      onNotify?.('Foto de capa atualizada.');
    } catch {
      onNotify?.('Não foi possível salvar a foto de capa.');
    } finally {
      setUploadingCover(false);
      if (coverInputRef.current) coverInputRef.current.value = '';
    }
  };

  const handleApplyInlineDate = () => {
    if (!draftDate) return;
    onChangeDate(draftDate, draftTime.trim() || undefined, recalcOnDateChange && draftDate !== data.eventDate);
    setDatePopoverOpen(false);
  };

  const bannerStyle = data.accentColor
    ? ({ '--ev-hero-accent': data.accentColor } as CSSProperties)
    : undefined;

  return (
    <div className="ev-banner-shell">
      {/* Top control bar */}
      <div className="ev-top-bar">
        <div className="ev-top-bar-left">
          <button type="button" className="ev-btn ev-btn--sm ev-btn--ghost ev-back-btn" onClick={onOpenGallery}>
            <ArrowLeftIcon size={14} />
            <span>Todos os eventos</span>
            {eventSwitcherItems.length > 1 && (
              <span className="ev-tab-count">{eventSwitcherItems.length}</span>
            )}
          </button>

          {eventSwitcherItems.length > 1 && onSelectEventBook && (
            <div className="ev-menu-wrap" ref={switcherRef}>
              <button
                type="button"
                className="ev-btn ev-btn--sm"
                aria-haspopup="menu"
                aria-expanded={switcherOpen}
                onClick={() => setSwitcherOpen((prev) => !prev)}
              >
                <EventPresetIcon preset={data.preset} size={14} />
                <span className="ev-switcher-label">{title.trim() || 'Evento'}</span>
                <ChevronDownIcon size={12} />
              </button>
              {switcherOpen && (
                <div className="ev-menu ev-menu--left" role="menu">
                  {eventSwitcherItems.map((item) => {
                    const active = item.id === noteId;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        role="menuitem"
                        className={`ev-menu-item${active ? ' is-active' : ''}`}
                        onClick={() => {
                          setSwitcherOpen(false);
                          onSelectEventBook(item.id);
                        }}
                      >
                        <EventPresetIcon preset={item.preset} size={14} />
                        <span className="ev-menu-item-grow">{item.label}</span>
                        <span className="ev-kpi-sub">{item.countdown}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>

        <div className="ev-top-bar-right">
          {!readOnly && onOpenCreate && (
            <button type="button" className="ev-btn ev-btn--sm" onClick={onOpenCreate}>
              <PlusIcon size={14} />
              <span>Novo evento</span>
            </button>
          )}
          <button type="button" className="ev-btn ev-btn--sm ev-top-invite" onClick={onOpenInviteCard}>
            <SparklesIcon size={14} />
            <span>Convite</span>
          </button>
          {!readOnly && (
            <button
              type="button"
              className="ev-btn ev-btn--sm ev-btn--primary"
              onClick={() => onOpenCustomize('identity')}
            >
              <SlidersAdjustIcon size={14} />
              <span>Personalizar</span>
            </button>
          )}

          <div className="ev-menu-wrap" ref={menuRef}>
            <button
              type="button"
              className="ev-icon-btn"
              aria-label="Mais ações do evento"
              onClick={() => setMenuOpen((prev) => !prev)}
            >
              <MoreHorizontalIcon size={16} />
            </button>
            {menuOpen && (
              <div className="ev-menu" role="menu">
                {!readOnly && (
                  <button
                    type="button"
                    role="menuitem"
                    className="ev-menu-item"
                    onClick={() => {
                      setMenuOpen(false);
                      onOpenCustomize('identity');
                    }}
                  >
                    <EditIcon size={14} />
                    <span>Personalizar evento</span>
                  </button>
                )}
                <button
                  type="button"
                  role="menuitem"
                  className="ev-menu-item"
                  onClick={() => {
                    setMenuOpen(false);
                    onOpenInviteCard();
                  }}
                >
                  <SparklesIcon size={14} />
                  <span>Gerar cartão Save the Date (PNG)</span>
                </button>
                {!readOnly && onOpenDuplicate && (
                  <button
                    type="button"
                    role="menuitem"
                    className="ev-menu-item"
                    onClick={() => {
                      setMenuOpen(false);
                      onOpenDuplicate();
                    }}
                  >
                    <CopyIcon size={14} />
                    <span>Duplicar evento</span>
                  </button>
                )}
                <div className="ev-menu-sep" />
                <button
                  type="button"
                  role="menuitem"
                  className="ev-menu-item"
                  onClick={() => {
                    setMenuOpen(false);
                    onExportDossier();
                  }}
                >
                  <DownloadIcon size={14} />
                  <span>Exportar dossiê completo (.md)</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="ev-menu-item"
                  onClick={() => {
                    setMenuOpen(false);
                    onExportSummary();
                  }}
                >
                  <DownloadIcon size={14} />
                  <span>Exportar resumo (.md)</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="ev-menu-item"
                  onClick={() => {
                    setMenuOpen(false);
                    onExportBudgetCsv();
                  }}
                >
                  <WalletIcon size={14} />
                  <span>Exportar orçamento (.csv)</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="ev-menu-item"
                  onClick={() => {
                    setMenuOpen(false);
                    onExportGuestsCsv();
                  }}
                >
                  <ListChecksIcon size={14} />
                  <span>Exportar convidados (.csv)</span>
                </button>
                {onOpenPinModal && (
                  <>
                    <div className="ev-menu-sep" />
                    {isProtected ? (
                      <>
                        {onLockNow && (
                          <button
                            type="button"
                            role="menuitem"
                            className="ev-menu-item"
                            onClick={() => {
                              setMenuOpen(false);
                              onLockNow();
                            }}
                          >
                            <LockIcon size={14} />
                            <span>Trancar agora</span>
                          </button>
                        )}
                        <button
                          type="button"
                          role="menuitem"
                          className="ev-menu-item"
                          onClick={() => {
                            setMenuOpen(false);
                            onOpenPinModal('remove');
                          }}
                        >
                          <UnlockIcon size={14} />
                          <span>Remover PIN</span>
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        role="menuitem"
                        className="ev-menu-item"
                        onClick={() => {
                          setMenuOpen(false);
                          onOpenPinModal('set');
                        }}
                      >
                        <LockIcon size={14} />
                        <span>Proteger com PIN</span>
                      </button>
                    )}
                  </>
                )}
                {!readOnly && onDeleteEvent && (
                  <>
                    <div className="ev-menu-sep" />
                    <button
                      type="button"
                      role="menuitem"
                      className="ev-menu-item ev-menu-item--danger"
                      onClick={() => {
                        setMenuOpen(false);
                        onDeleteEvent();
                      }}
                    >
                      <TrashIcon size={14} />
                      <span>Excluir evento</span>
                    </button>
                  </>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Panoramic Invitation Banner */}
      <section
        className={`ev-banner${hasPhoto ? ' has-photo' : ''}`}
        data-cover={data.coverStyle ?? 'champagne'}
        data-font={data.fontStyle ?? 'editorial'}
        data-has-photo={hasPhoto ? 'true' : 'false'}
        style={bannerStyle}
        aria-label="Capa do evento"
      >
        {hasPhoto && coverMedia.url ? (
          <>
            <img
              src={coverMedia.url}
              alt=""
              className="ev-banner-photo"
              style={{ objectPosition: `center ${data.coverFocusY ?? 50}%` }}
            />
            <span className="ev-banner-scrim" aria-hidden="true" />
          </>
        ) : (
          <div className="ev-banner-ornaments" aria-hidden="true">
            <span className="ev-banner-frame" />
            <CornerFiligree className="ev-banner-filigree--tl" />
            <CornerFiligree className="ev-banner-filigree--tr" />
            <CornerFiligree className="ev-banner-filigree--bl" />
            <CornerFiligree className="ev-banner-filigree--br" />
          </div>
        )}

        <div className="ev-banner-content">
          {/* Top inside banner: status & cover upload */}
          <div className="ev-banner-top">
            <div className="ev-banner-top-left">
              <div className="ev-menu-wrap" ref={statusRef}>
                <button
                  type="button"
                  className={`ev-status-pill ev-status-pill--${statusMeta.tone}`}
                  disabled={readOnly}
                  aria-haspopup="menu"
                  aria-expanded={statusMenuOpen}
                  onClick={() => setStatusMenuOpen((prev) => !prev)}
                >
                  <span className="ev-status-dot" aria-hidden="true" />
                  <span>{statusMeta.label}</span>
                  {!readOnly && <ChevronDownIcon size={12} />}
                </button>
                {statusMenuOpen && !readOnly && (
                  <div className="ev-menu ev-menu--left" role="menu" aria-label="Status do evento">
                    {EVENT_STATUS_LIST.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        role="menuitem"
                        className={`ev-menu-item${opt.id === status ? ' is-active' : ''}`}
                        onClick={() => {
                          onChangeStatus(opt.id);
                          setStatusMenuOpen(false);
                        }}
                      >
                        <span className={`ev-status-dot ev-status-dot--${opt.tone}`} aria-hidden="true" />
                        <span>{opt.label}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <span className="ev-banner-preset-label">
                <EventPresetIcon preset={data.preset} size={12} />
                <span>{presetLabel}</span>
              </span>
            </div>

            {!readOnly && (
              <div className="ev-banner-top-right">
                <input
                  ref={coverInputRef}
                  type="file"
                  accept="image/*"
                  hidden
                  onChange={(e) => void handleCoverPick(e.target.files?.[0] ?? null)}
                />
                <button
                  type="button"
                  className="ev-banner-ghost-btn"
                  disabled={uploadingCover}
                  onClick={() => coverInputRef.current?.click()}
                >
                  <CoverBannerIcon size={14} />
                  <span>{uploadingCover ? 'Enviando…' : data.coverImage ? 'Trocar capa' : 'Foto de capa'}</span>
                </button>
              </div>
            )}
          </div>

          {/* Main editorial body */}
          <div className="ev-banner-main">
            <div className="ev-banner-identity">
              <button
                type="button"
                className="ev-monogram-seal"
                disabled={readOnly}
                title={readOnly ? monogram : 'Editar monograma e identidade'}
                onClick={() => !readOnly && onOpenCustomize('identity')}
              >
                <span>{monogram}</span>
              </button>

              <div className="ev-banner-titles">
                <input
                  type="text"
                  className="ev-banner-title-input"
                  value={title}
                  readOnly={readOnly}
                  placeholder="Nome do evento"
                  aria-label="Nome do evento"
                  onChange={(e) => onUpdateTitle(e.target.value)}
                />
                <button
                  type="button"
                  className="ev-banner-sub-btn"
                  disabled={readOnly}
                  onClick={() => !readOnly && onOpenCustomize('identity')}
                >
                  {[data.subtitle, data.eventStyle].filter(Boolean).join(' · ') ||
                    (readOnly ? presetLabel : 'Adicionar subtítulo ou estilo…')}
                </button>

                <div className="ev-banner-chips">
                  {/* Inline editable Date & Time chip */}
                  <div className="ev-menu-wrap" ref={datePopoverRef}>
                    <button
                      type="button"
                      className="ev-banner-chip"
                      disabled={readOnly}
                      aria-expanded={datePopoverOpen}
                      onClick={() => setDatePopoverOpen((prev) => !prev)}
                    >
                      <CalendarIcon size={12} />
                      <span>
                        {formatEventDatePt(data.eventDate)}
                        {data.eventTime ? ` às ${data.eventTime}` : ''}
                      </span>
                    </button>
                    {datePopoverOpen && !readOnly && (
                      <div className="ev-inline-popover" role="dialog" aria-label="Alterar data e horário">
                        <div className="ev-form-grid">
                          <div className="ev-field">
                            <label className="ev-field-label" htmlFor="ev-pop-date">Nova data</label>
                            <input
                              id="ev-pop-date"
                              type="date"
                              className="ev-input"
                              value={draftDate}
                              onChange={(e) => setDraftDate(e.target.value)}
                            />
                          </div>
                          <div className="ev-field">
                            <label className="ev-field-label" htmlFor="ev-pop-time">Horário</label>
                            <input
                              id="ev-pop-time"
                              type="time"
                              className="ev-input"
                              value={draftTime}
                              onChange={(e) => setDraftTime(e.target.value)}
                            />
                          </div>
                        </div>
                        {draftDate !== data.eventDate && (
                          <label className="ev-switch-row ev-popover-check">
                            <input
                              type="checkbox"
                              checked={recalcOnDateChange}
                              onChange={(e) => setRecalcOnDateChange(e.target.checked)}
                            />
                            <span>Recalcular prazos das tarefas pendentes</span>
                          </label>
                        )}
                        <div className="ev-popover-actions">
                          <button
                            type="button"
                            className="ev-btn ev-btn--sm ev-btn--ghost"
                            onClick={() => setDatePopoverOpen(false)}
                          >
                            Cancelar
                          </button>
                          <button
                            type="button"
                            className="ev-btn ev-btn--sm ev-btn--primary"
                            onClick={handleApplyInlineDate}
                          >
                            Aplicar
                          </button>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Venue chip */}
                  <button
                    type="button"
                    className="ev-banner-chip"
                    disabled={readOnly}
                    onClick={() => !readOnly && onOpenCustomize('schedule_venue')}
                  >
                    <MapPinIcon size={12} />
                    <span>{data.venueName || 'Definir local'}</span>
                  </button>

                  {receptionMaps && (
                    <a
                      className="ev-banner-chip ev-banner-chip--link"
                      href={receptionMaps}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      <span>Maps</span>
                    </a>
                  )}

                  {/* Dress code & palette chip */}
                  <button
                    type="button"
                    className="ev-banner-chip"
                    disabled={readOnly}
                    onClick={() => !readOnly && onOpenCustomize('identity')}
                  >
                    {data.palette && data.palette.length > 0 && (
                      <span className="ev-dots-palette" aria-hidden="true">
                        {data.palette.slice(0, 5).map((sw) => (
                          <i key={sw.id} style={{ background: sw.hex }} />
                        ))}
                      </span>
                    )}
                    <span>{data.dressCode ? `Traje: ${data.dressCode}` : 'Paleta & tema'}</span>
                  </button>
                </div>
              </div>
            </div>

            {/* Editorial Countdown Plaque */}
            <div className="ev-countdown-box">
              {countdownDays !== null && countdownDays > 0 ? (
                <>
                  <span className="ev-countdown-overline">Contagem regressiva</span>
                  <strong className="ev-countdown-number">
                    {monthsPart > 0 ? `${monthsPart}m ${daysPart}d` : `${countdownDays}d`}
                  </strong>
                  <span className="ev-countdown-sub">{formatCountdownLabel(countdownDays)}</span>
                </>
              ) : (
                <>
                  <span className="ev-countdown-overline">Momento</span>
                  <strong className="ev-countdown-number ev-countdown-number--sm">
                    {formatCountdownLabel(countdownDays)}
                  </strong>
                  <span className="ev-countdown-sub">{formatEventDatePt(data.eventDate)}</span>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Bottom 4px segmented palette ribbon */}
        {data.palette && data.palette.length > 0 && (
          <div className="ev-palette-ribbon" aria-hidden="true">
            {data.palette.slice(0, 6).map((sw) => (
              <i key={sw.id} style={{ background: sw.hex }} />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
