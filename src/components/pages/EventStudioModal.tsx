import { useMemo, useRef, useState, type CSSProperties, type FormEvent } from 'react';
import { useMediaUrl } from '../../hooks/useMediaUrl';
import {
  EVENT_FONT_STYLES,
  EVENT_PRESETS,
  EVENT_STATUS_LIST,
  addMonthsIso,
  buildGoogleMapsUrl,
  formatCountdownLabel,
  formatEventDatePt,
  getDefaultModulesForPreset,
  getEffectiveEventStatus,
  getLocalTodayIso,
  makeEventItemId,
  resolveEventModules,
  suggestEventMonogram,
  summarizeEvent,
  type EventColorSwatch,
  type EventCoverTheme,
  type EventData,
  type EventFontStyle,
  type EventModulesConfig,
  type EventPresetKind,
  type EventStatus,
} from '../../lib/events';
import {
  EVENT_COVER_THEMES,
  type DuplicateEventOptions,
} from '../../lib/eventsAnalytics';
import {
  FINANCE_CURRENCIES,
  formatCentsForInput,
  formatMoney,
  parseMoneyInputToCents,
  type CurrencyCode,
} from '../../lib/finances';
import { saveMediaFile } from '../../lib/mediaStore';
import {
  ArchiveIcon,
  ArchiveRestoreIcon,
  CalendarIcon,
  CheckIcon,
  CopyIcon,
  CoverBannerIcon,
  MapPinIcon,
  PlusIcon,
  SparklesIcon,
  TrashIcon,
} from '../Icons';
import { SegmentedControl } from '../SegmentedControl';
import type { CustomizeSectionId } from './EventHeroBanner';
import { EventPresetBadge, EventPresetIcon } from './EventIcons';
import { EventModalShell } from './EventsModals';

/* ─────────────────────────── Shared Types ───────────────────────── */

export interface CreateEventFormValues {
  preset: EventPresetKind;
  title: string;
  subtitle?: string;
  monogram?: string;
  eventDate: string;
  eventTime?: string;
  coverStyle: EventCoverTheme;
  coverImage?: string;
  coverFocusY?: number;
  fontStyle: EventFontStyle;
  accentColor?: string;
  palette: EventColorSwatch[];
  venueName?: string;
  venueAddress?: string;
  ceremonyVenueName?: string;
  ceremonyVenueAddress?: string;
  ceremonyTime?: string;
  dressCode?: string;
  eventStyle?: string;
  expectedGuests: number;
  totalBudgetCents: number;
  modules: EventModulesConfig;
  includeStarterPlan: boolean;
}

export interface CustomizeEventSavePayload {
  title: string;
  patch: Partial<EventData>;
  recalculateDates: boolean;
  redistributeBudgets: boolean;
}

const FONT_OPTIONS = EVENT_FONT_STYLES.map((f) => ({ value: f.id, label: f.label }));

const CUSTOMIZE_TABS: { value: CustomizeSectionId; label: string }[] = [
  { value: 'identity', label: 'Identidade' },
  { value: 'schedule_venue', label: 'Data & Locais' },
  { value: 'budget', label: 'Orçamento & Escala' },
  { value: 'modules', label: 'Módulos & Controle' },
];

const MODULE_ITEMS: { key: keyof EventModulesConfig; label: string; description: string }[] = [
  {
    key: 'guests',
    label: 'Convidados & RSVP',
    description: 'Lista de convidados, confirmação de presença, prioridades e restrições.',
  },
  {
    key: 'tables',
    label: 'Mapa de Mesas',
    description: 'Organização de mesas, formatos e lugares por convidado.',
  },
  {
    key: 'ceremony',
    label: 'Cerimônia separada',
    description: 'Local, endereço e horário independentes para a cerimônia.',
  },
  {
    key: 'music',
    label: 'Trilha Sonora',
    description: 'Lista de músicas por momento e playlist para DJ/banda.',
  },
  {
    key: 'packing',
    label: 'Kit do Dia & Compras',
    description: 'Checklist de documentos, itens DIY, envelopes e responsáveis.',
  },
];

const BUDGET_PRESETS_BRL = [
  { label: 'R$ 15 mil', value: '15000,00' },
  { label: 'R$ 30 mil', value: '30000,00' },
  { label: 'R$ 60 mil', value: '60000,00' },
  { label: 'R$ 100 mil', value: '100000,00' },
];

const ACCENT_PRESETS = ['#8b5e3c', '#4a6b52', '#a84d32', '#2e4a73', '#a55268', '#6b5b95', '#3d3b42'];

const PRESET_DEFAULT_THEME: Record<EventPresetKind, EventCoverTheme> = {
  wedding: 'champagne',
  party: 'rose',
  corporate: 'midnight',
  trip: 'botanical',
  custom: 'pearl',
};

function makeThemePalette(themeId: EventCoverTheme): EventColorSwatch[] {
  const meta = EVENT_COVER_THEMES.find((t) => t.id === themeId) ?? EVENT_COVER_THEMES[0];
  return meta.defaultPalette.map((sw) => ({
    id: makeEventItemId('clr'),
    name: sw.name,
    hex: sw.hex,
  }));
}

/* ───────────────────── Mini Live Preview Card ───────────────────── */

function StudioLivePreview({
  preset,
  title,
  subtitle,
  monogram,
  eventDate,
  eventTime,
  venueName,
  dressCode,
  coverStyle,
  coverImage,
  coverFocusY,
  fontStyle,
  accentColor,
  palette,
  status,
  expectedGuests,
  totalBudgetCents,
  currency,
}: {
  preset: EventPresetKind;
  title: string;
  subtitle?: string;
  monogram: string;
  eventDate: string;
  eventTime?: string;
  venueName?: string;
  dressCode?: string;
  coverStyle: EventCoverTheme;
  coverImage?: string;
  coverFocusY: number;
  fontStyle: EventFontStyle;
  accentColor?: string;
  palette: readonly EventColorSwatch[];
  status: EventStatus;
  expectedGuests: number;
  totalBudgetCents: number;
  currency: CurrencyCode;
}) {
  const coverMedia = useMediaUrl(coverImage ?? '');
  const hasPhoto = Boolean(coverImage && coverMedia.url);
  const tempSum = useMemo(
    () =>
      summarizeEvent({
        version: 1,
        preset,
        eventDate,
        currency,
        expectedGuests,
        totalBudgetCents,
        categoryBudgets: {},
        vendors: [],
        milestones: [],
        dates: [],
        schedule: [],
        guests: [],
      }),
    [preset, eventDate, currency, expectedGuests, totalBudgetCents],
  );
  const costPerGuest =
    expectedGuests > 0 && totalBudgetCents > 0 ? Math.round(totalBudgetCents / expectedGuests) : 0;

  const style = accentColor
    ? ({ '--ev-hero-accent': accentColor } as CSSProperties)
    : undefined;

  return (
    <aside className="ev-studio-preview-col" aria-label="Prévia ao vivo do evento">
      <div className="ev-studio-preview-label">Prévia ao vivo</div>
      <div
        className={`ev-studio-preview-card${hasPhoto ? ' has-photo' : ''}`}
        data-cover={coverStyle}
        data-font={fontStyle}
        style={style}
      >
        {hasPhoto && coverMedia.url && (
          <>
            <img
              src={coverMedia.url}
              alt=""
              className="ev-studio-preview-photo"
              style={{ objectPosition: `center ${coverFocusY}%` }}
            />
            <span className="ev-studio-preview-scrim" aria-hidden="true" />
          </>
        )}
        <div className="ev-studio-preview-inner">
          <div className="ev-studio-preview-top">
            <span className="ev-studio-preview-status">
              <EventPresetIcon preset={preset} size={12} />
              <span>{EVENT_STATUS_LIST.find((s) => s.id === status)?.label ?? 'Planejando'}</span>
            </span>
            <span className="ev-studio-preview-count">{formatCountdownLabel(tempSum.countdownDays)}</span>
          </div>

          <div className="ev-studio-preview-center">
            <span className="ev-studio-preview-seal">{monogram || 'EV'}</span>
            <strong className="ev-studio-preview-title">{title.trim() || 'Nome do evento'}</strong>
            {subtitle?.trim() && <span className="ev-studio-preview-sub">{subtitle.trim()}</span>}
          </div>

          <div className="ev-studio-preview-meta">
            <span>
              <CalendarIcon size={12} />
              {formatEventDatePt(eventDate)}
              {eventTime ? ` às ${eventTime}` : ''}
            </span>
            {venueName?.trim() && (
              <span>
                <MapPinIcon size={12} />
                {venueName.trim()}
              </span>
            )}
            {dressCode?.trim() && <span>Traje: {dressCode.trim()}</span>}
          </div>
        </div>

        {palette.length > 0 && (
          <div className="ev-palette-ribbon" aria-hidden="true">
            {palette.slice(0, 6).map((sw) => (
              <i key={sw.id} style={{ background: sw.hex }} />
            ))}
          </div>
        )}
      </div>

      <div className="ev-studio-preview-stats">
        <div>
          <span className="ev-kpi-label">Orçamento</span>
          <strong>{totalBudgetCents > 0 ? formatMoney(totalBudgetCents, currency) : 'Livre'}</strong>
        </div>
        <div>
          <span className="ev-kpi-label">Convidados</span>
          <strong>{expectedGuests > 0 ? expectedGuests : '—'}</strong>
        </div>
        <div>
          <span className="ev-kpi-label">Por pessoa</span>
          <strong>{costPerGuest > 0 ? `~${formatMoney(costPerGuest, currency)}` : '—'}</strong>
        </div>
      </div>

      {palette.length > 0 && (
        <div className="ev-studio-preview-palette">
          {palette.slice(0, 6).map((sw) => (
            <span key={sw.id} className="ev-studio-palette-chip">
              <i style={{ background: sw.hex }} />
              <span>{sw.name}</span>
            </span>
          ))}
        </div>
      )}
    </aside>
  );
}

/* ─────────────────── 3-Step Creation Studio Modal ───────────────── */

export function EventCreationStudioModal({
  initialPreset = 'wedding',
  onCreate,
  onNotify,
  onClose,
}: {
  initialPreset?: EventPresetKind;
  onCreate: (values: CreateEventFormValues) => void;
  onNotify?: (msg: string) => void;
  onClose: () => void;
}) {
  const initialTheme = PRESET_DEFAULT_THEME[initialPreset];
  const initialMeta = EVENT_PRESETS.find((p) => p.id === initialPreset);

  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [preset, setPreset] = useState<EventPresetKind>(initialPreset);
  const [title, setTitle] = useState(initialMeta?.defaultTitle ?? 'Nosso Casamento');
  const [subtitle, setSubtitle] = useState('');
  const [monogram, setMonogram] = useState('');
  const [monogramTouched, setMonogramTouched] = useState(false);
  const [eventDate, setEventDate] = useState(() =>
    addMonthsIso(
      getLocalTodayIso(),
      initialPreset === 'wedding' ? 12 : initialPreset === 'corporate' ? 3 : 2,
    ),
  );
  const [eventTime, setEventTime] = useState(
    initialPreset === 'wedding' ? '16:30' : initialPreset === 'corporate' ? '09:00' : '19:00',
  );
  const [coverStyle, setCoverStyle] = useState<EventCoverTheme>(initialTheme);
  const [coverImage, setCoverImage] = useState<string | undefined>(undefined);
  const [coverFocusY, setCoverFocusY] = useState(50);
  const [fontStyle, setFontStyle] = useState<EventFontStyle>(
    initialPreset === 'wedding' ? 'editorial' : 'modern',
  );
  const [accentColor, setAccentColor] = useState<string | undefined>(undefined);
  const [palette, setPalette] = useState<EventColorSwatch[]>(() => makeThemePalette(initialTheme));
  const [venueName, setVenueName] = useState('');
  const [venueAddress, setVenueAddress] = useState('');
  const [ceremonyVenueName, setCeremonyVenueName] = useState('');
  const [ceremonyVenueAddress, setCeremonyVenueAddress] = useState('');
  const [ceremonyTime, setCeremonyTime] = useState('');
  const [dressCode, setDressCode] = useState(initialPreset === 'wedding' ? 'Passeio Completo' : '');
  const [eventStyle, setEventStyle] = useState(
    initialPreset === 'wedding' ? 'Clássico contemporâneo' : '',
  );
  const [guests, setGuests] = useState(
    initialPreset === 'wedding'
      ? '120'
      : initialPreset === 'party'
        ? '50'
        : initialPreset === 'corporate'
          ? '80'
          : initialPreset === 'trip'
            ? '2'
            : '0',
  );
  const [budget, setBudget] = useState(
    initialPreset === 'wedding'
      ? '60000,00'
      : initialPreset === 'party'
        ? '15000,00'
        : initialPreset === 'corporate'
          ? '30000,00'
          : initialPreset === 'trip'
            ? '12000,00'
            : '',
  );
  const [modules, setModules] = useState<EventModulesConfig>(() =>
    getDefaultModulesForPreset(initialPreset),
  );
  const [includeStarterPlan, setIncludeStarterPlan] = useState(initialPreset !== 'custom');
  const [uploadingCover, setUploadingCover] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const effectiveMonogram = monogramTouched
    ? monogram
    : suggestEventMonogram(title, subtitle);
  const totalBudgetCents = parseMoneyInputToCents(budget);
  const expectedGuests = Math.max(0, Math.round(Number(guests) || 0));

  const handleSelectPreset = (next: EventPresetKind) => {
    setPreset(next);
    const meta = EVENT_PRESETS.find((p) => p.id === next);
    if (meta) setTitle(meta.defaultTitle);
    const theme = PRESET_DEFAULT_THEME[next];
    setCoverStyle(theme);
    setPalette(makeThemePalette(theme));
    setAccentColor(undefined);
    setFontStyle(next === 'wedding' ? 'editorial' : 'modern');
    setModules(getDefaultModulesForPreset(next));
    setIncludeStarterPlan(next !== 'custom');
    if (next === 'wedding') {
      setGuests('120');
      setBudget('60000,00');
      setEventDate(addMonthsIso(getLocalTodayIso(), 12));
      setEventTime('16:30');
      setDressCode('Passeio Completo');
      setEventStyle('Clássico contemporâneo');
    } else if (next === 'party') {
      setGuests('50');
      setBudget('15000,00');
      setEventDate(addMonthsIso(getLocalTodayIso(), 2));
      setEventTime('19:00');
      setDressCode('Esporte Fino');
      setEventStyle('');
    } else if (next === 'corporate') {
      setGuests('80');
      setBudget('30000,00');
      setEventDate(addMonthsIso(getLocalTodayIso(), 3));
      setEventTime('09:00');
      setDressCode('Business Casual');
      setEventStyle('');
    } else if (next === 'trip') {
      setGuests('2');
      setBudget('12000,00');
      setEventDate(addMonthsIso(getLocalTodayIso(), 2));
      setEventTime('08:00');
      setDressCode('');
      setEventStyle('');
    } else {
      setGuests('0');
      setBudget('');
      setDressCode('');
      setEventStyle('');
    }
  };

  const handleUploadCover = async (file: File | null) => {
    if (!file) return;
    setUploadingCover(true);
    try {
      // With no page yet it has no owner: the first page that uses it and gets a PIN locks it.
      const saved = await saveMediaFile(file, file.name);
      setCoverImage(`media:${saved.id}`);
      window.dispatchEvent(new CustomEvent('pore:media-updated', { detail: { ids: [saved.id] } }));
      onNotify?.('Foto de capa carregada.');
    } catch {
      onNotify?.('Não foi possível salvar a foto de capa.');
    } finally {
      setUploadingCover(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const safeTitle =
      title.trim() || EVENT_PRESETS.find((p) => p.id === preset)?.defaultTitle || 'Evento';
    onCreate({
      preset,
      title: safeTitle,
      subtitle: subtitle.trim() || undefined,
      monogram: (effectiveMonogram || suggestEventMonogram(safeTitle, subtitle)).trim().slice(0, 16),
      eventDate: eventDate || addMonthsIso(getLocalTodayIso(), 6),
      eventTime: eventTime.trim() || undefined,
      coverStyle,
      coverImage,
      coverFocusY,
      fontStyle,
      accentColor,
      palette,
      venueName: venueName.trim() || undefined,
      venueAddress: venueAddress.trim() || undefined,
      ceremonyVenueName: modules.ceremony ? ceremonyVenueName.trim() || undefined : undefined,
      ceremonyVenueAddress: modules.ceremony ? ceremonyVenueAddress.trim() || undefined : undefined,
      ceremonyTime: modules.ceremony ? ceremonyTime.trim() || undefined : undefined,
      dressCode: dressCode.trim() || undefined,
      eventStyle: eventStyle.trim() || undefined,
      expectedGuests,
      totalBudgetCents,
      modules,
      includeStarterPlan,
    });
  };

  return (
    <EventModalShell title="Estúdio de Criação" wide className="ev-modal--studio" onClose={onClose}>
      <div className="ev-studio-layout">
        <form className="ev-studio-form-col" onSubmit={handleSubmit}>
          <div className="ev-studio-stepper" role="tablist" aria-label="Etapas de criação">
            {[
              { id: 1 as const, label: '1. Essência' },
              { id: 2 as const, label: '2. Identidade' },
              { id: 3 as const, label: '3. Escala & Módulos' },
            ].map((s) => (
              <button
                key={s.id}
                type="button"
                role="tab"
                aria-selected={step === s.id}
                className={`ev-studio-step${step === s.id ? ' is-active' : ''}${step > s.id ? ' is-done' : ''}`}
                onClick={() => setStep(s.id)}
              >
                {step > s.id && <CheckIcon size={12} />}
                <span>{s.label}</span>
              </button>
            ))}
          </div>

          <div className="ev-studio-step-body">
            {step === 1 && (
              <>
                <div className="ev-preset-grid" role="radiogroup" aria-label="Modelo de evento">
                  {EVENT_PRESETS.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      role="radio"
                      aria-checked={preset === p.id}
                      className={`ev-preset-card${preset === p.id ? ' is-selected' : ''}`}
                      onClick={() => handleSelectPreset(p.id)}
                    >
                      <span className="ev-preset-card-head">
                        <EventPresetBadge preset={p.id} size="sm" />
                        <strong>{p.label}</strong>
                      </span>
                      <span>{p.description}</span>
                    </button>
                  ))}
                </div>

                <div className="ev-form-grid">
                  <div className="ev-field ev-field--full">
                    <label className="ev-field-label" htmlFor="ev-create-title">Nome do evento</label>
                    <input
                      id="ev-create-title"
                      className="ev-input"
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      placeholder="Ex.: Nosso Casamento"
                      autoFocus
                    />
                  </div>
                  <div className="ev-field">
                    <label className="ev-field-label" htmlFor="ev-create-sub">Subtítulo / casal</label>
                    <input
                      id="ev-create-sub"
                      className="ev-input"
                      value={subtitle}
                      onChange={(e) => setSubtitle(e.target.value)}
                      placeholder="Ex.: Ana & Gustavo"
                    />
                  </div>
                  <div className="ev-field">
                    <label className="ev-field-label" htmlFor="ev-create-mono">Monograma</label>
                    <input
                      id="ev-create-mono"
                      className="ev-input"
                      maxLength={12}
                      value={effectiveMonogram}
                      onChange={(e) => {
                        setMonogramTouched(true);
                        setMonogram(e.target.value);
                      }}
                      placeholder="Ex.: A & G"
                    />
                  </div>
                  <div className="ev-field">
                    <label className="ev-field-label" htmlFor="ev-create-date">Data do evento</label>
                    <input
                      id="ev-create-date"
                      type="date"
                      className="ev-input"
                      value={eventDate}
                      onChange={(e) => setEventDate(e.target.value)}
                    />
                  </div>
                  <div className="ev-field">
                    <label className="ev-field-label" htmlFor="ev-create-time">Horário</label>
                    <input
                      id="ev-create-time"
                      type="time"
                      className="ev-input"
                      value={eventTime}
                      onChange={(e) => setEventTime(e.target.value)}
                    />
                  </div>
                </div>
              </>
            )}

            {step === 2 && (
              <>
                <div className="ev-field">
                  <span className="ev-field-label">Foto de capa (opcional)</span>
                  <div className="ev-cover-upload-row">
                    <input
                      ref={fileRef}
                      type="file"
                      accept="image/*"
                      hidden
                      onChange={(e) => void handleUploadCover(e.target.files?.[0] ?? null)}
                    />
                    <button
                      type="button"
                      className="ev-btn ev-btn--sm"
                      disabled={uploadingCover}
                      onClick={() => fileRef.current?.click()}
                    >
                      <CoverBannerIcon size={14} />
                      <span>{uploadingCover ? 'Enviando…' : coverImage ? 'Trocar foto' : 'Enviar foto panorâmica'}</span>
                    </button>
                    {coverImage && (
                      <button
                        type="button"
                        className="ev-btn ev-btn--sm ev-btn--ghost"
                        onClick={() => setCoverImage(undefined)}
                      >
                        <TrashIcon size={14} />
                        <span>Remover</span>
                      </button>
                    )}
                  </div>
                  {coverImage && (
                    <label className="ev-focus-slider-row">
                      <span className="ev-kpi-sub">Enquadramento vertical ({coverFocusY}%)</span>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        value={coverFocusY}
                        onChange={(e) => setCoverFocusY(Number(e.target.value))}
                      />
                    </label>
                  )}
                </div>

                <div className="ev-field">
                  <div className="ev-cat-top">
                    <span className="ev-field-label">Tema editorial</span>
                    <button
                      type="button"
                      className="ev-link-action"
                      onClick={() => setPalette(makeThemePalette(coverStyle))}
                    >
                      Aplicar paleta do tema
                    </button>
                  </div>
                  <div className="ev-theme-grid ev-theme-grid--compact" role="radiogroup" aria-label="Tema visual">
                    {EVENT_COVER_THEMES.map((t) => {
                      const active = coverStyle === t.id;
                      return (
                        <button
                          key={t.id}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          className={`ev-theme-card${active ? ' is-selected' : ''}`}
                          onClick={() => {
                            setCoverStyle(t.id);
                            setAccentColor(undefined);
                            setPalette(makeThemePalette(t.id));
                          }}
                        >
                          <span className="ev-theme-swatch" style={{ background: t.previewGradient }}>
                            <i style={{ background: t.swatch }} />
                          </span>
                          <strong>{t.label}</strong>
                          <small>{t.description}</small>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="ev-field">
                  <span className="ev-field-label">Tipografia do convite</span>
                  <SegmentedControl
                    options={FONT_OPTIONS}
                    value={fontStyle}
                    onChange={setFontStyle}
                    ariaLabel="Tipografia do evento"
                  />
                </div>

                <div className="ev-field">
                  <div className="ev-cat-top">
                    <span className="ev-field-label">Cor de destaque</span>
                    {accentColor && (
                      <button type="button" className="ev-link-action" onClick={() => setAccentColor(undefined)}>
                        Usar padrão do tema
                      </button>
                    )}
                  </div>
                  <div className="ev-accent-row">
                    {ACCENT_PRESETS.map((hex) => (
                      <button
                        key={hex}
                        type="button"
                        aria-label={`Cor de destaque ${hex}`}
                        className={`ev-accent-dot${accentColor === hex ? ' is-selected' : ''}`}
                        style={{ background: hex }}
                        onClick={() => setAccentColor(hex)}
                      />
                    ))}
                    <input
                      type="color"
                      className="ev-color-input"
                      aria-label="Escolher cor de destaque personalizada"
                      value={accentColor ?? EVENT_COVER_THEMES.find((t) => t.id === coverStyle)?.swatch ?? '#8b5e3c'}
                      onChange={(e) => setAccentColor(e.target.value)}
                    />
                  </div>
                </div>
              </>
            )}

            {step === 3 && (
              <>
                <div className="ev-form-grid">
                  <div className="ev-field">
                    <label className="ev-field-label" htmlFor="ev-create-budget">Orçamento total (R$)</label>
                    <input
                      id="ev-create-budget"
                      className="ev-input"
                      value={budget}
                      onChange={(e) => setBudget(e.target.value)}
                      placeholder="60000,00"
                    />
                    <div className="ev-chip-row ev-chip-row--tight">
                      {BUDGET_PRESETS_BRL.map((bp) => (
                        <button
                          key={bp.label}
                          type="button"
                          className="ev-chip"
                          onClick={() => setBudget(bp.value)}
                        >
                          {bp.label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="ev-field">
                    <label className="ev-field-label" htmlFor="ev-create-guests">Previsão de convidados</label>
                    <input
                      id="ev-create-guests"
                      type="number"
                      min="0"
                      className="ev-input"
                      value={guests}
                      onChange={(e) => setGuests(e.target.value)}
                    />
                    {expectedGuests > 0 && totalBudgetCents > 0 && (
                      <span className="ev-kpi-sub">
                        ~{formatMoney(Math.round(totalBudgetCents / expectedGuests), 'BRL')} por pessoa
                      </span>
                    )}
                  </div>
                  <div className="ev-field">
                    <label className="ev-field-label" htmlFor="ev-create-venue">Local principal</label>
                    <input
                      id="ev-create-venue"
                      className="ev-input"
                      value={venueName}
                      onChange={(e) => setVenueName(e.target.value)}
                      placeholder="Ex.: Fazenda Vista Alegre"
                    />
                  </div>
                  <div className="ev-field">
                    <label className="ev-field-label" htmlFor="ev-create-dress">Dress code / traje</label>
                    <input
                      id="ev-create-dress"
                      className="ev-input"
                      value={dressCode}
                      onChange={(e) => setDressCode(e.target.value)}
                      placeholder="Ex.: Passeio Completo"
                    />
                  </div>
                  <div className="ev-field ev-field--full">
                    <label className="ev-field-label" htmlFor="ev-create-addr">Endereço do local</label>
                    <input
                      id="ev-create-addr"
                      className="ev-input"
                      value={venueAddress}
                      onChange={(e) => setVenueAddress(e.target.value)}
                      placeholder="Rua, número, cidade"
                    />
                  </div>
                </div>

                {modules.ceremony && (
                  <div className="ev-form-grid">
                    <div className="ev-field">
                      <label className="ev-field-label" htmlFor="ev-create-cvenue">Local da cerimônia</label>
                      <input
                        id="ev-create-cvenue"
                        className="ev-input"
                        value={ceremonyVenueName}
                        onChange={(e) => setCeremonyVenueName(e.target.value)}
                        placeholder="Ex.: Capela São Pedro"
                      />
                    </div>
                    <div className="ev-field">
                      <label className="ev-field-label" htmlFor="ev-create-ctime">Horário da cerimônia</label>
                      <input
                        id="ev-create-ctime"
                        type="time"
                        className="ev-input"
                        value={ceremonyTime}
                        onChange={(e) => setCeremonyTime(e.target.value)}
                      />
                    </div>
                    <div className="ev-field ev-field--full">
                      <label className="ev-field-label" htmlFor="ev-create-caddr">Endereço da cerimônia</label>
                      <input
                        id="ev-create-caddr"
                        className="ev-input"
                        value={ceremonyVenueAddress}
                        onChange={(e) => setCeremonyVenueAddress(e.target.value)}
                        placeholder="Rua, número, cidade"
                      />
                    </div>
                  </div>
                )}

                <div className="ev-field">
                  <span className="ev-field-label">Módulos ativos neste evento</span>
                  <div className="ev-module-list">
                    {MODULE_ITEMS.map((m) => (
                      <label key={m.key} className="ev-module-toggle">
                        <input
                          type="checkbox"
                          checked={modules[m.key]}
                          onChange={(e) =>
                            setModules((prev) => ({
                              ...prev,
                              [m.key]: e.target.checked,
                              ...(m.key === 'guests' && !e.target.checked ? { tables: false } : {}),
                            }))
                          }
                        />
                        <div>
                          <strong>{m.label}</strong>
                          <span>{m.description}</span>
                        </div>
                      </label>
                    ))}
                  </div>
                </div>

                {preset !== 'custom' && (
                  <label className="ev-switch-row">
                    <input
                      type="checkbox"
                      checked={includeStarterPlan}
                      onChange={(e) => setIncludeStarterPlan(e.target.checked)}
                    />
                    <span>Incluir cronograma, datas e roteiro sugeridos do modelo</span>
                  </label>
                )}
              </>
            )}
          </div>

          <div className="ev-modal-foot ev-studio-foot">
            <button type="button" className="ev-btn ev-btn--ghost" onClick={onClose}>
              Cancelar
            </button>
            <div className="ev-studio-foot-nav">
              {step > 1 && (
                <button
                  type="button"
                  className="ev-btn"
                  onClick={() => setStep((prev) => (prev === 3 ? 2 : 1))}
                >
                  Voltar
                </button>
              )}
              {step < 3 ? (
                <button
                  key="studio-next"
                  type="button"
                  className="ev-btn ev-btn--primary"
                  onClick={(e) => {
                    e.preventDefault();
                    setStep((prev) => (prev === 1 ? 2 : 3));
                  }}
                >
                  Continuar
                </button>
              ) : (
                <button key="studio-submit" type="submit" className="ev-btn ev-btn--primary">
                  Criar evento
                </button>
              )}
            </div>
          </div>
        </form>

        <StudioLivePreview
          preset={preset}
          title={title}
          subtitle={subtitle}
          monogram={effectiveMonogram}
          eventDate={eventDate}
          eventTime={eventTime}
          venueName={venueName}
          dressCode={dressCode}
          coverStyle={coverStyle}
          coverImage={coverImage}
          coverFocusY={coverFocusY}
          fontStyle={fontStyle}
          accentColor={accentColor}
          palette={palette}
          status="planejando"
          expectedGuests={expectedGuests}
          totalBudgetCents={totalBudgetCents}
          currency="BRL"
        />
      </div>
    </EventModalShell>
  );
}

/* ───────────────────── Tabbed Personalize Modal ─────────────────── */

export function EventCustomizeModal({
  noteId,
  title: initialTitle,
  data,
  initialSection = 'identity',
  onSave,
  onOpenInviteCard,
  onOpenDuplicate,
  onDeleteEvent,
  onNotify,
  onClose,
}: {
  noteId: string;
  title: string;
  data: EventData;
  initialSection?: CustomizeSectionId;
  onSave: (payload: CustomizeEventSavePayload) => void;
  onOpenInviteCard: () => void;
  onOpenDuplicate?: () => void;
  onDeleteEvent?: () => void;
  onNotify?: (msg: string) => void;
  onClose: () => void;
}) {
  const [section, setSection] = useState<CustomizeSectionId>(initialSection);
  const [title, setTitle] = useState(initialTitle);
  const [subtitle, setSubtitle] = useState(data.subtitle ?? '');
  const [monogram, setMonogram] = useState(
    data.monogram?.trim() || suggestEventMonogram(initialTitle, data.subtitle),
  );
  const [status, setStatus] = useState<EventStatus>(getEffectiveEventStatus(data));
  const [coverStyle, setCoverStyle] = useState<EventCoverTheme>(data.coverStyle ?? 'champagne');
  const [coverImage, setCoverImage] = useState<string | undefined>(data.coverImage);
  const [coverFocusY, setCoverFocusY] = useState(data.coverFocusY ?? 50);
  const [fontStyle, setFontStyle] = useState<EventFontStyle>(data.fontStyle ?? 'editorial');
  const [accentColor, setAccentColor] = useState<string | undefined>(data.accentColor);
  const [palette, setPalette] = useState<EventColorSwatch[]>(data.palette ?? []);
  const [newSwatchName, setNewSwatchName] = useState('');
  const [newSwatchHex, setNewSwatchHex] = useState('#8b5e3c');

  const [eventDate, setEventDate] = useState(data.eventDate);
  const [eventTime, setEventTime] = useState(data.eventTime ?? '');
  const [recalcDates, setRecalcDates] = useState(true);
  const [venueName, setVenueName] = useState(data.venueName ?? '');
  const [venueAddress, setVenueAddress] = useState(data.venueAddress ?? '');
  const [modules, setModules] = useState<EventModulesConfig>(() => resolveEventModules(data));
  const [ceremonyVenueName, setCeremonyVenueName] = useState(data.ceremonyVenueName ?? '');
  const [ceremonyVenueAddress, setCeremonyVenueAddress] = useState(data.ceremonyVenueAddress ?? '');
  const [ceremonyTime, setCeremonyTime] = useState(data.ceremonyTime ?? '');
  const [dressCode, setDressCode] = useState(data.dressCode ?? '');
  const [eventStyle, setEventStyle] = useState(data.eventStyle ?? '');

  const [currency, setCurrency] = useState<CurrencyCode>(data.currency);
  const [totalBudget, setTotalBudget] = useState(
    data.totalBudgetCents > 0 ? formatCentsForInput(data.totalBudgetCents, data.currency) : '',
  );
  const [redistributeBudgets, setRedistributeBudgets] = useState(true);
  const [expectedGuests, setExpectedGuests] = useState(String(data.expectedGuests));
  const [contingencyPct, setContingencyPct] = useState(String(data.contingencyPct ?? 10));
  const [payers, setPayers] = useState<string[]>(data.payers ?? []);
  const [newPayer, setNewPayer] = useState('');
  const [notes, setNotes] = useState(data.notes ?? '');

  const [uploadingCover, setUploadingCover] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const parsedBudgetCents = parseMoneyInputToCents(totalBudget);
  const parsedGuests = Math.max(0, Math.round(Number(expectedGuests) || 0));
  const dateChanged = Boolean(eventDate && eventDate !== data.eventDate);
  const budgetChanged = parsedBudgetCents !== data.totalBudgetCents && parsedBudgetCents > 0;
  const receptionMaps = buildGoogleMapsUrl([venueName, venueAddress].filter(Boolean).join(', '));

  const handleUploadCover = async (file: File | null) => {
    if (!file) return;
    setUploadingCover(true);
    try {
      const saved = await saveMediaFile(file, file.name, noteId);
      setCoverImage(`media:${saved.id}`);
      window.dispatchEvent(new CustomEvent('pore:media-updated', { detail: { ids: [saved.id] } }));
      onNotify?.('Foto de capa atualizada.');
    } catch {
      onNotify?.('Não foi possível salvar a foto de capa.');
    } finally {
      setUploadingCover(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const handleAddSwatch = () => {
    const clean = newSwatchName.trim();
    if (!clean) return;
    setPalette((prev) => [...prev, { id: makeEventItemId('clr'), name: clean, hex: newSwatchHex }]);
    setNewSwatchName('');
  };

  const handleAddPayer = () => {
    const clean = newPayer.trim();
    if (!clean || payers.includes(clean)) return;
    setPayers((prev) => [...prev, clean]);
    setNewPayer('');
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    onSave({
      title: title.trim() || initialTitle || 'Evento',
      recalculateDates: dateChanged && recalcDates,
      redistributeBudgets: budgetChanged && redistributeBudgets,
      patch: {
        status,
        monogram: monogram.trim().slice(0, 16) || undefined,
        coverStyle,
        coverImage,
        coverFocusY,
        fontStyle,
        accentColor,
        palette: palette.length > 0 ? palette : undefined,
        subtitle: subtitle.trim() || undefined,
        eventDate: eventDate || data.eventDate,
        eventTime: eventTime.trim() || undefined,
        ceremonyVenueName: ceremonyVenueName.trim() || undefined,
        ceremonyVenueAddress: ceremonyVenueAddress.trim() || undefined,
        ceremonyTime: ceremonyTime.trim() || undefined,
        venueName: venueName.trim() || undefined,
        venueAddress: venueAddress.trim() || undefined,
        dressCode: dressCode.trim() || undefined,
        eventStyle: eventStyle.trim() || undefined,
        currency,
        expectedGuests: parsedGuests,
        contingencyPct: Math.max(0, Math.min(50, Math.round(Number(contingencyPct) || 0))),
        totalBudgetCents: parsedBudgetCents,
        payers: payers.length > 0 ? payers : undefined,
        modules,
        notes: notes.trim() || undefined,
      },
    });
  };

  return (
    <EventModalShell title="Personalizar evento" wide className="ev-modal--studio" onClose={onClose}>
      <div className="ev-studio-layout">
        <form className="ev-studio-form-col" onSubmit={handleSubmit}>
          <div className="ev-studio-tabs-wrap">
            <SegmentedControl
              options={CUSTOMIZE_TABS}
              value={section}
              onChange={setSection}
              ariaLabel="Seções de personalização do evento"
            />
          </div>

          <div className="ev-studio-step-body">
            {section === 'identity' && (
              <>
                <div className="ev-form-grid">
                  <div className="ev-field ev-field--full">
                    <label className="ev-field-label" htmlFor="ev-set-title">Nome do evento</label>
                    <input
                      id="ev-set-title"
                      className="ev-input"
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      autoFocus
                    />
                  </div>
                  <div className="ev-field">
                    <label className="ev-field-label" htmlFor="ev-set-sub">Subtítulo / casal</label>
                    <input
                      id="ev-set-sub"
                      className="ev-input"
                      value={subtitle}
                      onChange={(e) => setSubtitle(e.target.value)}
                      placeholder="Ex.: Ana & Gustavo"
                    />
                  </div>
                  <div className="ev-field">
                    <div className="ev-cat-top">
                      <label className="ev-field-label" htmlFor="ev-set-mono">Monograma</label>
                      <button
                        type="button"
                        className="ev-link-action"
                        onClick={() => setMonogram(suggestEventMonogram(title, subtitle))}
                      >
                        Sugerir
                      </button>
                    </div>
                    <input
                      id="ev-set-mono"
                      className="ev-input"
                      maxLength={12}
                      value={monogram}
                      onChange={(e) => setMonogram(e.target.value)}
                    />
                  </div>
                  <div className="ev-field ev-field--full">
                    <label className="ev-field-label" htmlFor="ev-set-status">Status do evento</label>
                    <select
                      id="ev-set-status"
                      className="ev-select"
                      value={status}
                      onChange={(e) => setStatus(e.target.value as EventStatus)}
                    >
                      {EVENT_STATUS_LIST.map((st) => (
                        <option key={st.id} value={st.id}>{st.label}</option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="ev-field">
                  <span className="ev-field-label">Foto de capa panorâmica</span>
                  <div className="ev-cover-upload-row">
                    <input
                      ref={fileRef}
                      type="file"
                      accept="image/*"
                      hidden
                      onChange={(e) => void handleUploadCover(e.target.files?.[0] ?? null)}
                    />
                    <button
                      type="button"
                      className="ev-btn ev-btn--sm"
                      disabled={uploadingCover}
                      onClick={() => fileRef.current?.click()}
                    >
                      <CoverBannerIcon size={14} />
                      <span>{uploadingCover ? 'Enviando…' : coverImage ? 'Trocar foto' : 'Enviar foto'}</span>
                    </button>
                    {coverImage && (
                      <button
                        type="button"
                        className="ev-btn ev-btn--sm ev-btn--ghost"
                        onClick={() => setCoverImage(undefined)}
                      >
                        <TrashIcon size={14} />
                        <span>Remover capa</span>
                      </button>
                    )}
                  </div>
                  {coverImage && (
                    <label className="ev-focus-slider-row">
                      <span className="ev-kpi-sub">Foco vertical ({coverFocusY}%)</span>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        value={coverFocusY}
                        onChange={(e) => setCoverFocusY(Number(e.target.value))}
                      />
                    </label>
                  )}
                </div>

                <div className="ev-field">
                  <div className="ev-cat-top">
                    <span className="ev-field-label">Tema visual</span>
                    <button
                      type="button"
                      className="ev-link-action"
                      onClick={() => setPalette(makeThemePalette(coverStyle))}
                    >
                      Aplicar paleta do tema
                    </button>
                  </div>
                  <div className="ev-theme-grid ev-theme-grid--compact" role="radiogroup" aria-label="Tema visual">
                    {EVENT_COVER_THEMES.map((t) => {
                      const active = coverStyle === t.id;
                      return (
                        <button
                          key={t.id}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          className={`ev-theme-card${active ? ' is-selected' : ''}`}
                          onClick={() => {
                            setCoverStyle(t.id);
                            setAccentColor(undefined);
                          }}
                        >
                          <span className="ev-theme-swatch" style={{ background: t.previewGradient }}>
                            <i style={{ background: t.swatch }} />
                          </span>
                          <strong>{t.label}</strong>
                          <small>{t.description}</small>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="ev-field">
                  <span className="ev-field-label">Tipografia</span>
                  <SegmentedControl
                    options={FONT_OPTIONS}
                    value={fontStyle}
                    onChange={setFontStyle}
                    ariaLabel="Tipografia do evento"
                  />
                </div>

                <div className="ev-field">
                  <div className="ev-cat-top">
                    <span className="ev-field-label">Cor de destaque</span>
                    {accentColor && (
                      <button type="button" className="ev-link-action" onClick={() => setAccentColor(undefined)}>
                        Resetar
                      </button>
                    )}
                  </div>
                  <div className="ev-accent-row">
                    {ACCENT_PRESETS.map((hex) => (
                      <button
                        key={hex}
                        type="button"
                        aria-label={`Cor de destaque ${hex}`}
                        className={`ev-accent-dot${accentColor === hex ? ' is-selected' : ''}`}
                        style={{ background: hex }}
                        onClick={() => setAccentColor(hex)}
                      />
                    ))}
                    <input
                      type="color"
                      className="ev-color-input"
                      aria-label="Cor de destaque personalizada"
                      value={accentColor ?? EVENT_COVER_THEMES.find((t) => t.id === coverStyle)?.swatch ?? '#8b5e3c'}
                      onChange={(e) => setAccentColor(e.target.value)}
                    />
                  </div>
                </div>

                <div className="ev-field">
                  <span className="ev-field-label">Paleta de cores ({palette.length})</span>
                  {palette.length > 0 && (
                    <div className="ev-palette-row">
                      {palette.map((sw) => (
                        <div key={sw.id} className="ev-swatch-card">
                          <span className="ev-swatch-color" style={{ background: sw.hex }} />
                          <div className="ev-swatch-meta">
                            <strong>{sw.name}</strong>
                            <small>{sw.hex.toUpperCase()}</small>
                          </div>
                          <button
                            type="button"
                            className="ev-icon-btn ev-icon-btn--bare ev-icon-btn--danger"
                            aria-label={`Remover cor ${sw.name}`}
                            onClick={() => setPalette((prev) => prev.filter((item) => item.id !== sw.id))}
                          >
                            <TrashIcon size={12} />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                  <div className="ev-inline-add">
                    <input
                      type="color"
                      className="ev-color-input"
                      value={newSwatchHex}
                      onChange={(e) => setNewSwatchHex(e.target.value)}
                      aria-label="Cor da nova amostra"
                    />
                    <input
                      className="ev-input"
                      placeholder="Nome (ex.: Verde Sálvia)"
                      value={newSwatchName}
                      onChange={(e) => setNewSwatchName(e.target.value)}
                    />
                    <button type="button" className="ev-btn ev-btn--sm" onClick={handleAddSwatch}>
                      <PlusIcon size={12} />
                      <span>Adicionar</span>
                    </button>
                  </div>
                </div>
              </>
            )}

            {section === 'schedule_venue' && (
              <>
                <div className="ev-form-grid">
                  <div className="ev-field">
                    <label className="ev-field-label" htmlFor="ev-set-date">Data do evento</label>
                    <input
                      id="ev-set-date"
                      type="date"
                      className="ev-input"
                      value={eventDate}
                      onChange={(e) => setEventDate(e.target.value)}
                    />
                  </div>
                  <div className="ev-field">
                    <label className="ev-field-label" htmlFor="ev-set-time">Horário principal / recepção</label>
                    <input
                      id="ev-set-time"
                      type="time"
                      className="ev-input"
                      value={eventTime}
                      onChange={(e) => setEventTime(e.target.value)}
                    />
                  </div>
                </div>

                {dateChanged && (
                  <label className="ev-smart-banner ev-switch-row">
                    <input
                      type="checkbox"
                      checked={recalcDates}
                      onChange={(e) => setRecalcDates(e.target.checked)}
                    />
                    <span>
                      <strong>Recalcular prazos automaticamente:</strong> ajustar datas importantes e tarefas pendentes para a nova data.
                    </span>
                  </label>
                )}

                <div className="ev-form-grid">
                  <div className="ev-field ev-field--full">
                    <div className="ev-cat-top">
                      <label className="ev-field-label" htmlFor="ev-set-venue">Local principal / recepção</label>
                      {receptionMaps && (
                        <a className="ev-inline-link" href={receptionMaps} target="_blank" rel="noopener noreferrer">
                          <MapPinIcon size={12} /> Ver no Maps
                        </a>
                      )}
                    </div>
                    <input
                      id="ev-set-venue"
                      className="ev-input"
                      value={venueName}
                      onChange={(e) => setVenueName(e.target.value)}
                      placeholder="Ex.: Fazenda Vista Alegre"
                    />
                  </div>
                  <div className="ev-field ev-field--full">
                    <label className="ev-field-label" htmlFor="ev-set-addr">Endereço da recepção</label>
                    <input
                      id="ev-set-addr"
                      className="ev-input"
                      value={venueAddress}
                      onChange={(e) => setVenueAddress(e.target.value)}
                      placeholder="Rua, número, cidade"
                    />
                  </div>
                </div>

                <label className="ev-switch-row">
                  <input
                    type="checkbox"
                    checked={modules.ceremony}
                    onChange={(e) => setModules((prev) => ({ ...prev, ceremony: e.target.checked }))}
                  />
                  <span>Cerimônia em local separado</span>
                </label>

                {modules.ceremony && (
                  <div className="ev-form-grid">
                    <div className="ev-field">
                      <label className="ev-field-label" htmlFor="ev-set-cvenue">Local da cerimônia</label>
                      <input
                        id="ev-set-cvenue"
                        className="ev-input"
                        value={ceremonyVenueName}
                        onChange={(e) => setCeremonyVenueName(e.target.value)}
                        placeholder="Ex.: Capela São Pedro"
                      />
                    </div>
                    <div className="ev-field">
                      <label className="ev-field-label" htmlFor="ev-set-ctime">Horário da cerimônia</label>
                      <input
                        id="ev-set-ctime"
                        type="time"
                        className="ev-input"
                        value={ceremonyTime}
                        onChange={(e) => setCeremonyTime(e.target.value)}
                      />
                    </div>
                    <div className="ev-field ev-field--full">
                      <label className="ev-field-label" htmlFor="ev-set-caddr">Endereço da cerimônia</label>
                      <input
                        id="ev-set-caddr"
                        className="ev-input"
                        value={ceremonyVenueAddress}
                        onChange={(e) => setCeremonyVenueAddress(e.target.value)}
                        placeholder="Rua, número, cidade"
                      />
                    </div>
                  </div>
                )}

                <div className="ev-form-grid">
                  <div className="ev-field">
                    <label className="ev-field-label" htmlFor="ev-set-style">Estilo</label>
                    <input
                      id="ev-set-style"
                      className="ev-input"
                      value={eventStyle}
                      onChange={(e) => setEventStyle(e.target.value)}
                      placeholder="Ex.: Clássico, Boho, Jardim"
                    />
                  </div>
                  <div className="ev-field">
                    <label className="ev-field-label" htmlFor="ev-set-dress">Dress code / traje</label>
                    <input
                      id="ev-set-dress"
                      className="ev-input"
                      value={dressCode}
                      onChange={(e) => setDressCode(e.target.value)}
                      placeholder="Ex.: Passeio Completo"
                    />
                  </div>
                </div>
              </>
            )}

            {section === 'budget' && (
              <>
                <div className="ev-form-grid">
                  <div className="ev-field">
                    <label className="ev-field-label" htmlFor="ev-set-budget">Orçamento total</label>
                    <input
                      id="ev-set-budget"
                      className="ev-input"
                      value={totalBudget}
                      onChange={(e) => setTotalBudget(e.target.value)}
                      placeholder="60000,00"
                    />
                  </div>
                  <div className="ev-field">
                    <label className="ev-field-label" htmlFor="ev-set-currency">Moeda</label>
                    <select
                      id="ev-set-currency"
                      className="ev-select"
                      value={currency}
                      onChange={(e) => setCurrency(e.target.value as CurrencyCode)}
                    >
                      {FINANCE_CURRENCIES.map((c) => (
                        <option key={c.code} value={c.code}>{c.label}</option>
                      ))}
                    </select>
                  </div>
                </div>

                {budgetChanged && (
                  <label className="ev-smart-banner ev-switch-row">
                    <input
                      type="checkbox"
                      checked={redistributeBudgets}
                      onChange={(e) => setRedistributeBudgets(e.target.checked)}
                    />
                    <span>
                      <strong>Redistribuir tetos automaticamente:</strong> ajustar as categorias proporcionalmente ao novo orçamento total.
                    </span>
                  </label>
                )}

                <div className="ev-form-grid">
                  <div className="ev-field">
                    <label className="ev-field-label" htmlFor="ev-set-guests">Convidados previstos</label>
                    <input
                      id="ev-set-guests"
                      type="number"
                      min="0"
                      className="ev-input"
                      value={expectedGuests}
                      onChange={(e) => setExpectedGuests(e.target.value)}
                    />
                    {parsedGuests > 0 && parsedBudgetCents > 0 && (
                      <span className="ev-kpi-sub">
                        ~{formatMoney(Math.round(parsedBudgetCents / parsedGuests), currency)} por convidado
                      </span>
                    )}
                  </div>
                  <div className="ev-field">
                    <label className="ev-field-label" htmlFor="ev-set-cont">Reserva de contingência (%)</label>
                    <input
                      id="ev-set-cont"
                      type="number"
                      min="0"
                      max="50"
                      className="ev-input"
                      value={contingencyPct}
                      onChange={(e) => setContingencyPct(e.target.value)}
                    />
                  </div>
                </div>

                <div className="ev-field">
                  <span className="ev-field-label">Pagadores / centros de custo</span>
                  <div className="ev-chip-row">
                    {payers.map((p) => (
                      <span key={p} className="ev-chip ev-chip--removable">
                        <span>{p}</span>
                        <button
                          type="button"
                          aria-label={`Remover pagador ${p}`}
                          onClick={() => setPayers((prev) => prev.filter((item) => item !== p))}
                        >
                          ×
                        </button>
                      </span>
                    ))}
                  </div>
                  <div className="ev-inline-add">
                    <input
                      className="ev-input"
                      placeholder="Ex.: Pais da noiva"
                      value={newPayer}
                      onChange={(e) => setNewPayer(e.target.value)}
                    />
                    <button type="button" className="ev-btn ev-btn--sm" onClick={handleAddPayer}>
                      <PlusIcon size={12} />
                      <span>Adicionar</span>
                    </button>
                  </div>
                </div>

                <div className="ev-field">
                  <label className="ev-field-label" htmlFor="ev-set-notes">Observações gerais</label>
                  <textarea
                    id="ev-set-notes"
                    className="ev-textarea"
                    rows={4}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Estilo, regras do local, horários de montagem..."
                  />
                </div>
              </>
            )}

            {section === 'modules' && (
              <>
                <div className="ev-field">
                  <span className="ev-field-label">Módulos visíveis neste evento</span>
                  <div className="ev-module-list">
                    {MODULE_ITEMS.map((m) => (
                      <label key={m.key} className="ev-module-toggle">
                        <input
                          type="checkbox"
                          checked={modules[m.key]}
                          onChange={(e) =>
                            setModules((prev) => ({
                              ...prev,
                              [m.key]: e.target.checked,
                              ...(m.key === 'guests' && !e.target.checked ? { tables: false } : {}),
                            }))
                          }
                        />
                        <div>
                          <strong>{m.label}</strong>
                          <span>{m.description}</span>
                        </div>
                      </label>
                    ))}
                  </div>
                </div>

                <div className="ev-field">
                  <span className="ev-field-label">Ações do evento</span>
                  <div className="ev-control-grid">
                    <button
                      type="button"
                      className="ev-dossier-card"
                      onClick={() => {
                        onClose();
                        onOpenInviteCard();
                      }}
                    >
                      <SparklesIcon size={16} />
                      <strong>Cartão Convite (PNG)</strong>
                      <span>Exportar Save the Date</span>
                    </button>
                    {onOpenDuplicate && (
                      <button
                        type="button"
                        className="ev-dossier-card"
                        onClick={() => {
                          onClose();
                          onOpenDuplicate();
                        }}
                      >
                        <CopyIcon size={16} />
                        <strong>Duplicar evento</strong>
                        <span>Usar como modelo</span>
                      </button>
                    )}
                    <button
                      type="button"
                      className="ev-dossier-card"
                      onClick={() => setStatus(status === 'arquivado' ? 'planejando' : 'arquivado')}
                    >
                      {status === 'arquivado' ? <ArchiveRestoreIcon size={16} /> : <ArchiveIcon size={16} />}
                      <strong>{status === 'arquivado' ? 'Restaurar evento' : 'Arquivar evento'}</strong>
                      <span>{status === 'arquivado' ? 'Voltar para ativos' : 'Ocultar dos ativos'}</span>
                    </button>
                    {onDeleteEvent && (
                      <button
                        type="button"
                        className="ev-dossier-card ev-dossier-card--danger"
                        onClick={() => {
                          onClose();
                          onDeleteEvent();
                        }}
                      >
                        <TrashIcon size={16} />
                        <strong>Excluir evento</strong>
                        <span>Remover permanentemente</span>
                      </button>
                    )}
                  </div>
                </div>
              </>
            )}
          </div>

          <div className="ev-modal-foot">
            <button type="button" className="ev-btn ev-btn--ghost" onClick={onClose}>
              Cancelar
            </button>
            <button type="submit" className="ev-btn ev-btn--primary">
              Salvar personalização
            </button>
          </div>
        </form>

        <StudioLivePreview
          preset={data.preset}
          title={title}
          subtitle={subtitle}
          monogram={monogram}
          eventDate={eventDate}
          eventTime={eventTime}
          venueName={venueName}
          dressCode={dressCode}
          coverStyle={coverStyle}
          coverImage={coverImage}
          coverFocusY={coverFocusY}
          fontStyle={fontStyle}
          accentColor={accentColor}
          palette={palette}
          status={status}
          expectedGuests={parsedGuests}
          totalBudgetCents={parsedBudgetCents}
          currency={currency}
        />
      </div>
    </EventModalShell>
  );
}

/* ────────────────────── Duplicate Event Modal ───────────────────── */

export function DuplicateEventModal({
  sourceTitle,
  sourceData,
  onDuplicate,
  onClose,
}: {
  sourceTitle: string;
  sourceData: EventData;
  onDuplicate: (newTitle: string, opts: DuplicateEventOptions) => void;
  onClose: () => void;
}) {
  const [title, setTitle] = useState(`${sourceTitle.trim() || 'Evento'} (Cópia)`);
  const [newDate, setNewDate] = useState(() => addMonthsIso(sourceData.eventDate, 12));
  const [recalculateDates, setRecalculateDates] = useState(true);
  const [resetProgress, setResetProgress] = useState(true);
  const [keepVendors, setKeepVendors] = useState(true);
  const [keepGuests, setKeepGuests] = useState(false);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    onDuplicate(title.trim() || `${sourceTitle} (Cópia)`, {
      newDate,
      recalculateDates,
      resetProgress,
      keepVendors,
      keepGuests,
    });
  };

  return (
    <EventModalShell title="Duplicar evento" onClose={onClose}>
      <form onSubmit={handleSubmit} className="ev-stack">
        <div className="ev-form-grid">
          <div className="ev-field ev-field--full">
            <label className="ev-field-label" htmlFor="ev-dup-title">Nome do novo evento</label>
            <input
              id="ev-dup-title"
              className="ev-input"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              autoFocus
            />
          </div>
          <div className="ev-field ev-field--full">
            <label className="ev-field-label" htmlFor="ev-dup-date">Nova data</label>
            <input
              id="ev-dup-date"
              type="date"
              className="ev-input"
              value={newDate}
              onChange={(e) => setNewDate(e.target.value)}
            />
          </div>
        </div>

        <div className="ev-check-group">
          <label className="ev-switch-row">
            <input
              type="checkbox"
              checked={recalculateDates}
              onChange={(e) => setRecalculateDates(e.target.checked)}
            />
            <span>Recalcular prazos do cronograma e datas importantes</span>
          </label>
          <label className="ev-switch-row">
            <input
              type="checkbox"
              checked={resetProgress}
              onChange={(e) => setResetProgress(e.target.checked)}
            />
            <span>Zerar progresso (tarefas, pagamentos, RSVP e checklists)</span>
          </label>
          <label className="ev-switch-row">
            <input
              type="checkbox"
              checked={keepVendors}
              onChange={(e) => setKeepVendors(e.target.checked)}
            />
            <span>Manter fornecedores e cotações (desvinculados de Finanças)</span>
          </label>
          <label className="ev-switch-row">
            <input
              type="checkbox"
              checked={keepGuests}
              onChange={(e) => setKeepGuests(e.target.checked)}
            />
            <span>Manter lista de convidados e mesas</span>
          </label>
        </div>

        <div className="ev-modal-foot">
          <button type="button" className="ev-btn ev-btn--ghost" onClick={onClose}>
            Cancelar
          </button>
          <button type="submit" className="ev-btn ev-btn--primary">
            Duplicar evento
          </button>
        </div>
      </form>
    </EventModalShell>
  );
}
