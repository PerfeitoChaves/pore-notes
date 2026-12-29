import { useState, type CSSProperties } from 'react';
import { useMediaUrl } from '../../hooks/useMediaUrl';
import {
  formatCountdownLabel,
  formatEventDatePt,
  suggestEventMonogram,
  summarizeEvent,
  type EventData,
} from '../../lib/events';
import {
  renderEventCardToBlob,
  type EventCardFormat,
  type EventCardThemeMode,
} from '../../lib/eventCardCanvas';
import { buildEventInviteText, EVENT_COVER_THEMES } from '../../lib/eventsAnalytics';
import { CopyIcon, DownloadIcon } from '../Icons';
import { SegmentedControl } from '../SegmentedControl';
import { EventModalShell } from './EventsModals';

const FORMAT_OPTIONS = [
  { value: 'story' as const, label: 'Story 9:16' },
  { value: 'square' as const, label: 'Quadrado 1:1' },
  { value: 'landscape' as const, label: 'Convite 4:3' },
];

const MODE_OPTIONS = [
  { value: 'paper' as const, label: 'Editorial Claro' },
  { value: 'midnight' as const, label: 'Noturno' },
  { value: 'photo' as const, label: 'Foto de capa' },
];

export function EventInviteCardModal({
  title,
  data,
  todayIso,
  onNotify,
  onClose,
}: {
  title: string;
  data: EventData;
  todayIso: string;
  onNotify?: (msg: string) => void;
  onClose: () => void;
}) {
  const [format, setFormat] = useState<EventCardFormat>('story');
  const [mode, setMode] = useState<EventCardThemeMode>(data.coverImage ? 'photo' : 'paper');
  const [showCountdown, setShowCountdown] = useState(true);
  const [showVenue, setShowVenue] = useState(true);
  const [showDressPalette, setShowDressPalette] = useState(true);
  const [customNote, setCustomNote] = useState('Reserve esta data para celebrar conosco.');
  const [busy, setBusy] = useState(false);

  const coverMedia = useMediaUrl(data.coverImage ?? '');
  const summary = summarizeEvent(data, todayIso);
  const monogram = data.monogram?.trim() || suggestEventMonogram(title, data.subtitle);
  const themeId = data.coverStyle ?? 'champagne';
  const themeMeta = EVENT_COVER_THEMES.find((t) => t.id === themeId) ?? EVENT_COVER_THEMES[0];
  const hasPhotoReady = mode === 'photo' && Boolean(coverMedia.url);
  const isDarkPreview = mode === 'midnight' || hasPhotoReady;

  const handleDownloadPng = async () => {
    setBusy(true);
    try {
      const blob = await renderEventCardToBlob(data, title, {
        format,
        mode,
        showCountdown,
        showVenue,
        showDressPalette,
        customNote,
        todayIso,
      });
      const slug =
        (title || 'evento')
          .toLocaleLowerCase('pt-BR')
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-+|-+$/g, '')
          .slice(0, 40) || 'evento';
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${slug}-save-the-date-${format}.png`;
      a.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      onNotify?.('Convite em PNG baixado em alta resolução!');
    } catch {
      onNotify?.('Não foi possível gerar a imagem do convite.');
    } finally {
      setBusy(false);
    }
  };

  const handleCopyInviteText = async () => {
    const text = buildEventInviteText(data, title, customNote, todayIso);
    try {
      await navigator.clipboard.writeText(text);
      onNotify?.('Texto do convite copiado!');
    } catch {
      onNotify?.('Não foi possível copiar o texto automaticamente.');
    }
  };

  const previewStyle = {
    '--ev-card-accent': data.accentColor || themeMeta.swatch,
    '--ev-card-focus-y': `${data.coverFocusY ?? 50}%`,
  } as CSSProperties;

  return (
    <EventModalShell title="Cartão Save the Date & Convite" wide className="ev-modal--studio" onClose={onClose}>
      <div className="ev-invite-studio">
        <div className="ev-invite-stage">
          <div
            className={`ev-invite-preview ev-invite-preview--${format}${isDarkPreview ? ' is-dark' : ''}`}
            data-cover={themeId}
            data-font={data.fontStyle ?? 'editorial'}
            style={previewStyle}
          >
            {hasPhotoReady && coverMedia.url && (
              <>
                <img
                  src={coverMedia.url}
                  alt=""
                  className="ev-invite-preview-img"
                  style={{ objectPosition: `center ${data.coverFocusY ?? 50}%` }}
                />
                <span className="ev-invite-preview-scrim" aria-hidden="true" />
              </>
            )}
            <div className="ev-invite-preview-frame">
              <span className="ev-invite-overline">Save the date</span>
              <span className="ev-invite-monogram">{monogram}</span>
              <strong className="ev-invite-title">{title.trim() || 'Nosso Evento'}</strong>
              {data.subtitle && <span className="ev-invite-sub">{data.subtitle}</span>}
              <span className="ev-invite-divider" aria-hidden="true" />
              <span className="ev-invite-date">
                {formatEventDatePt(data.eventDate)}
                {data.eventTime ? ` · ${data.eventTime}` : ''}
              </span>
              {showCountdown && (
                <span className="ev-invite-pill">{formatCountdownLabel(summary.countdownDays)}</span>
              )}
              {showVenue && (data.ceremonyVenueName || data.venueName) && (
                <div className="ev-invite-venues">
                  {data.ceremonyVenueName && <span>Cerimônia: {data.ceremonyVenueName}</span>}
                  {data.venueName && (
                    <span>
                      {data.ceremonyVenueName ? 'Recepção: ' : ''}
                      {data.venueName}
                    </span>
                  )}
                </div>
              )}
              {customNote.trim() && <p className="ev-invite-note">{customNote.trim()}</p>}
              {showDressPalette && (data.dressCode || (data.palette && data.palette.length > 0)) && (
                <div className="ev-invite-foot">
                  {data.dressCode && <span>Traje: {data.dressCode}</span>}
                  {data.palette && data.palette.length > 0 && (
                    <span className="ev-dots-palette">
                      {data.palette.slice(0, 6).map((sw) => (
                        <i key={sw.id} style={{ background: sw.hex }} title={sw.name} />
                      ))}
                    </span>
                  )}
                </div>
              )}
            </div>
            {data.palette && data.palette.length > 0 && (
              <span className="ev-palette-ribbon" aria-hidden="true">
                {data.palette.slice(0, 6).map((sw) => (
                  <i key={sw.id} style={{ background: sw.hex }} />
                ))}
              </span>
            )}
          </div>
        </div>

        <div className="ev-invite-controls">
          <div className="ev-field">
            <span className="ev-field-label">Formato</span>
            <SegmentedControl
              options={FORMAT_OPTIONS}
              value={format}
              onChange={setFormat}
              ariaLabel="Formato do convite"
            />
          </div>

          <div className="ev-field">
            <span className="ev-field-label">Estilo do cartão</span>
            <SegmentedControl
              options={MODE_OPTIONS}
              value={mode}
              onChange={setMode}
              ariaLabel="Estilo do cartão"
            />
            {mode === 'photo' && !data.coverImage && (
              <span className="ev-kpi-sub">
                Envie uma foto de capa no banner ou em Personalizar para usar o fundo fotográfico.
              </span>
            )}
          </div>

          <div className="ev-field">
            <span className="ev-field-label">Informações exibidas</span>
            <div className="ev-check-group">
              <label className="ev-switch-row">
                <input
                  type="checkbox"
                  checked={showCountdown}
                  onChange={(e) => setShowCountdown(e.target.checked)}
                />
                <span>Contagem regressiva</span>
              </label>
              <label className="ev-switch-row">
                <input
                  type="checkbox"
                  checked={showVenue}
                  onChange={(e) => setShowVenue(e.target.checked)}
                />
                <span>Local da cerimônia e recepção</span>
              </label>
              <label className="ev-switch-row">
                <input
                  type="checkbox"
                  checked={showDressPalette}
                  onChange={(e) => setShowDressPalette(e.target.checked)}
                />
                <span>Traje e paleta de cores</span>
              </label>
            </div>
          </div>

          <div className="ev-field">
            <label className="ev-field-label" htmlFor="ev-invite-note">Mensagem no cartão</label>
            <textarea
              id="ev-invite-note"
              className="ev-textarea"
              rows={3}
              maxLength={180}
              value={customNote}
              onChange={(e) => setCustomNote(e.target.value)}
              placeholder="Escreva uma frase curta para os convidados..."
            />
          </div>

          <div className="ev-invite-actions">
            <button
              type="button"
              className="ev-btn ev-btn--primary"
              disabled={busy}
              onClick={() => void handleDownloadPng()}
            >
              <DownloadIcon size={14} />
              <span>{busy ? 'Gerando PNG…' : 'Baixar PNG'}</span>
            </button>
            <button
              type="button"
              className="ev-btn"
              onClick={() => void handleCopyInviteText()}
            >
              <CopyIcon size={14} />
              <span>Copiar texto</span>
            </button>
          </div>
        </div>
      </div>
    </EventModalShell>
  );
}
