import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import {
  EVENT_CATEGORIES,
  EVENT_PHASES,
  EVENT_PRESETS,
  GUEST_GROUPS,
  VENDOR_STATUS_LIST,
  addMonthsIso,
  generateInstallmentPlan,
  getLocalTodayIso,
  makeEventItemId,
  sanitizeEventUrl,
  type EventAttachment,
  type EventCategoryId,
  type EventContribution,
  type EventCoverTheme,
  type EventData,
  type EventDateItem,
  type EventGuest,
  type EventMilestone,
  type EventMilestonePhase,
  type EventPresetKind,
  type EventPriority,
  type EventScheduleBlock,
  type EventTableConfig,
  type EventTableShape,
  type EventVendor,
  type EventVendorDeliverable,
  type EventVendorPayment,
  type GuestGroup,
  type GuestPriority,
  type GuestRsvpStatus,
  type ScheduleTrack,
  type VendorStatus,
} from '../../lib/events';
import {
  EVENT_COVER_THEMES,
  SCHEDULE_TRACK_META,
  parseBulkGuestsText,
} from '../../lib/eventsAnalytics';
import {
  FINANCE_CURRENCIES,
  formatCentsForInput,
  formatMoney,
  parseMoneyInputToCents,
  type CurrencyCode,
} from '../../lib/finances';
import { getMediaBlobUrl, saveMediaFile } from '../../lib/mediaStore';
import { EventPresetBadge } from './EventIcons';
import { CheckIcon, CloseIcon, DownloadIcon, PlusIcon, TrashIcon, UploadIcon } from '../Icons';

/* ────────────────────── Shared Modal Shell ──────────────────────── */

function EventModalShell({
  title,
  wide = false,
  onClose,
  children,
}: {
  title: string;
  wide?: boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div
      className="ev-modal-backdrop"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={`ev-modal${wide ? ' ev-modal--wide' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <div className="ev-modal-head">
          <h2 className="ev-modal-title">{title}</h2>
          <button
            type="button"
            className="ev-icon-btn ev-icon-btn--bare"
            onClick={onClose}
            aria-label="Fechar"
          >
            <CloseIcon size={16} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

/* ─────────────────────── Create Event Modal ─────────────────────── */

export interface CreateEventFormValues {
  preset: EventPresetKind;
  title: string;
  subtitle?: string;
  eventDate: string;
  expectedGuests: number;
  totalBudgetCents: number;
}

export function CreateEventModal({
  onCreate,
  onClose,
}: {
  onCreate: (values: CreateEventFormValues) => void;
  onClose: () => void;
}) {
  const [preset, setPreset] = useState<EventPresetKind>('wedding');
  const [title, setTitle] = useState('Nosso Casamento');
  const [subtitle, setSubtitle] = useState('');
  const [eventDate, setEventDate] = useState(() => addMonthsIso(getLocalTodayIso(), 12));
  const [guests, setGuests] = useState('120');
  const [budget, setBudget] = useState('60000,00');

  const handleSelectPreset = (next: EventPresetKind) => {
    setPreset(next);
    const meta = EVENT_PRESETS.find((p) => p.id === next);
    if (meta) setTitle(meta.defaultTitle);
    if (next === 'wedding') {
      setGuests('120');
      setBudget('60000,00');
      setEventDate(addMonthsIso(getLocalTodayIso(), 12));
    } else if (next === 'party') {
      setGuests('50');
      setBudget('15000,00');
      setEventDate(addMonthsIso(getLocalTodayIso(), 2));
    } else if (next === 'corporate') {
      setGuests('80');
      setBudget('30000,00');
      setEventDate(addMonthsIso(getLocalTodayIso(), 3));
    } else if (next === 'trip') {
      setGuests('2');
      setBudget('12000,00');
      setEventDate(addMonthsIso(getLocalTodayIso(), 2));
    } else {
      setGuests('0');
      setBudget('');
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = title.trim() || EVENT_PRESETS.find((p) => p.id === preset)?.defaultTitle || 'Evento';
    onCreate({
      preset,
      title: trimmed,
      subtitle: subtitle.trim() || undefined,
      eventDate: eventDate || addMonthsIso(getLocalTodayIso(), 6),
      expectedGuests: Math.max(0, Math.round(Number(guests) || 0)),
      totalBudgetCents: parseMoneyInputToCents(budget),
    });
  };

  return (
    <EventModalShell title="Novo evento" onClose={onClose}>
      <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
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
          <div className="ev-field ev-field--full">
            <label className="ev-field-label" htmlFor="ev-create-sub">Subtítulo / casal (opcional)</label>
            <input
              id="ev-create-sub"
              className="ev-input"
              value={subtitle}
              onChange={(e) => setSubtitle(e.target.value)}
              placeholder="Ex.: Ana & Gustavo"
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
            <label className="ev-field-label" htmlFor="ev-create-guests">Previsão de convidados</label>
            <input
              id="ev-create-guests"
              type="number"
              min="0"
              className="ev-input"
              value={guests}
              onChange={(e) => setGuests(e.target.value)}
            />
          </div>
          <div className="ev-field ev-field--full">
            <label className="ev-field-label" htmlFor="ev-create-budget">Orçamento total estimado (R$)</label>
            <input
              id="ev-create-budget"
              className="ev-input"
              value={budget}
              onChange={(e) => setBudget(e.target.value)}
              placeholder="60000,00"
            />
          </div>
        </div>

        <div className="ev-modal-foot">
          <button type="button" className="ev-btn ev-btn--ghost" onClick={onClose}>
            Cancelar
          </button>
          <button type="submit" className="ev-btn ev-btn--primary">
            Criar evento
          </button>
        </div>
      </form>
    </EventModalShell>
  );
}

/* ────────────────────── Event Settings Modal ────────────────────── */

export function EventSettingsModal({
  data,
  onSave,
  onClose,
}: {
  data: EventData;
  onSave: (patch: Partial<EventData>) => void;
  onClose: () => void;
}) {
  const [coverStyle, setCoverStyle] = useState<EventCoverTheme>(data.coverStyle ?? 'champagne');
  const [subtitle, setSubtitle] = useState(data.subtitle ?? '');
  const [eventDate, setEventDate] = useState(data.eventDate);
  const [eventTime, setEventTime] = useState(data.eventTime ?? '');
  const [ceremonyVenueName, setCeremonyVenueName] = useState(data.ceremonyVenueName ?? '');
  const [ceremonyVenueAddress, setCeremonyVenueAddress] = useState(data.ceremonyVenueAddress ?? '');
  const [ceremonyTime, setCeremonyTime] = useState(data.ceremonyTime ?? '');
  const [venueName, setVenueName] = useState(data.venueName ?? '');
  const [venueAddress, setVenueAddress] = useState(data.venueAddress ?? '');
  const [dressCode, setDressCode] = useState(data.dressCode ?? '');
  const [eventStyle, setEventStyle] = useState(data.eventStyle ?? '');
  const [currency, setCurrency] = useState<CurrencyCode>(data.currency);
  const [expectedGuests, setExpectedGuests] = useState(String(data.expectedGuests));
  const [contingencyPct, setContingencyPct] = useState(String(data.contingencyPct ?? 10));
  const [totalBudget, setTotalBudget] = useState(
    data.totalBudgetCents > 0 ? formatCentsForInput(data.totalBudgetCents, data.currency) : '',
  );
  const [notes, setNotes] = useState(data.notes ?? '');

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    onSave({
      coverStyle,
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
      expectedGuests: Math.max(0, Math.round(Number(expectedGuests) || 0)),
      contingencyPct: Math.max(0, Math.min(50, Math.round(Number(contingencyPct) || 0))),
      totalBudgetCents: parseMoneyInputToCents(totalBudget),
      notes: notes.trim() || undefined,
    });
  };

  return (
    <EventModalShell title="Detalhes do evento" wide onClose={onClose}>
      <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div className="ev-form-grid">
          <div className="ev-field ev-field--full">
            <label className="ev-field-label" htmlFor="ev-set-sub">Subtítulo / casal</label>
            <input
              id="ev-set-sub"
              className="ev-input"
              value={subtitle}
              onChange={(e) => setSubtitle(e.target.value)}
              placeholder="Ex.: Ana & Gustavo"
              autoFocus
            />
          </div>
          <div className="ev-field">
            <label className="ev-field-label" htmlFor="ev-set-cover">Tema visual</label>
            <select
              id="ev-set-cover"
              className="ev-select"
              value={coverStyle}
              onChange={(e) => setCoverStyle(e.target.value as EventCoverTheme)}
            >
              {EVENT_COVER_THEMES.map((t) => (
                <option key={t.id} value={t.id}>{t.label} — {t.description}</option>
              ))}
            </select>
          </div>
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
            <label className="ev-field-label" htmlFor="ev-set-time">Horário da recepção</label>
            <input
              id="ev-set-time"
              type="time"
              className="ev-input"
              value={eventTime}
              onChange={(e) => setEventTime(e.target.value)}
            />
          </div>
          <div className="ev-field">
            <label className="ev-field-label" htmlFor="ev-set-cvenue">Local da cerimônia (opcional)</label>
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
          <div className="ev-field ev-field--full">
            <label className="ev-field-label" htmlFor="ev-set-venue">Local principal / recepção</label>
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
          <div className="ev-field">
            <label className="ev-field-label" htmlFor="ev-set-dress">Dress code / traje</label>
            <input
              id="ev-set-dress"
              className="ev-input"
              value={dressCode}
              onChange={(e) => setDressCode(e.target.value)}
              placeholder="Ex.: Passeio Completo, Esporte Fino"
            />
          </div>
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
            <label className="ev-field-label" htmlFor="ev-set-guests">Convidados previstos</label>
            <input
              id="ev-set-guests"
              type="number"
              min="0"
              className="ev-input"
              value={expectedGuests}
              onChange={(e) => setExpectedGuests(e.target.value)}
            />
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
          <div className="ev-field ev-field--full">
            <label className="ev-field-label" htmlFor="ev-set-notes">Observações gerais</label>
            <textarea
              id="ev-set-notes"
              className="ev-textarea"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Estilo, regras do local, horários de montagem..."
            />
          </div>
        </div>
        <div className="ev-modal-foot">
          <button type="button" className="ev-btn ev-btn--ghost" onClick={onClose}>
            Cancelar
          </button>
          <button type="submit" className="ev-btn ev-btn--primary">
            Salvar detalhes
          </button>
        </div>
      </form>
    </EventModalShell>
  );
}

/* ───────────────────────── Vendor Modal ─────────────────────────── */

export function VendorModal({
  noteId,
  currency,
  initial,
  defaultCategory = 'local',
  defaultItemName = '',
  payers = [],
  expectedGuests = 100,
  onSave,
  onDelete,
  onNotify,
  onClose,
}: {
  noteId: string;
  currency: CurrencyCode;
  initial: EventVendor | null;
  defaultCategory?: EventCategoryId;
  defaultItemName?: string;
  payers?: readonly string[];
  expectedGuests?: number;
  onSave: (vendor: EventVendor) => void;
  onDelete?: (id: string) => void;
  onNotify?: (msg: string) => void;
  onClose: () => void;
}) {
  const [itemName, setItemName] = useState(initial?.itemName ?? defaultItemName);
  const [category, setCategory] = useState<EventCategoryId>(initial?.category ?? defaultCategory);
  const [vendorName, setVendorName] = useState(initial?.vendorName ?? '');
  const [status, setStatus] = useState<VendorStatus>(initial?.status ?? 'orcado');
  const [pricingModel, setPricingModel] = useState<'fixed' | 'per_guest'>(initial?.pricingModel ?? 'fixed');
  const [unitPrice, setUnitPrice] = useState(
    initial?.unitPriceCents ? formatCentsForInput(initial.unitPriceCents, currency) : '',
  );
  const [quoted, setQuoted] = useState(
    initial && initial.quotedCents > 0 ? formatCentsForInput(initial.quotedCents, currency) : '',
  );
  const [contracted, setContracted] = useState(
    initial && initial.contractedCents > 0
      ? formatCentsForInput(initial.contractedCents, currency)
      : '',
  );
  const [contractSigned, setContractSigned] = useState(Boolean(initial?.contractSigned));
  const [pixKey, setPixKey] = useState(initial?.pixKey ?? '');
  const [deliverables, setDeliverables] = useState<EventVendorDeliverable[]>(initial?.deliverables ?? []);
  const [newDeliverable, setNewDeliverable] = useState('');
  const [rating, setRating] = useState(initial?.rating ? String(initial.rating) : '');
  const [contactName, setContactName] = useState(initial?.contactName ?? '');
  const [phone, setPhone] = useState(initial?.phone ?? '');
  const [email, setEmail] = useState(initial?.email ?? '');
  const [instagram, setInstagram] = useState(initial?.instagram ?? '');
  const [website, setWebsite] = useState(initial?.website ?? '');
  const [address, setAddress] = useState(initial?.address ?? '');
  const [contractDate, setContractDate] = useState(initial?.contractDate ?? '');
  const [pros, setPros] = useState(initial?.pros ?? '');
  const [cons, setCons] = useState(initial?.cons ?? '');
  const [notes, setNotes] = useState(initial?.notes ?? '');
  const [attachments, setAttachments] = useState<EventAttachment[]>(initial?.attachments ?? []);
  const [payments, setPayments] = useState<EventVendorPayment[]>(initial?.payments ?? []);

  // Inline payment add state
  const [newPayLabel, setNewPayLabel] = useState('');
  const [newPayDate, setNewPayDate] = useState(getLocalTodayIso());
  const [newPayAmount, setNewPayAmount] = useState('');
  const [newPayMethod, setNewPayMethod] = useState('');
  const [newPayBy, setNewPayBy] = useState(payers[0] ?? '');

  // Installment generator state
  const [genDown, setGenDown] = useState('');
  const [genCount, setGenCount] = useState('3');
  const [genStart, setGenStart] = useState(getLocalTodayIso());
  const [genMethod, setGenMethod] = useState('Pix');
  const [genPaidBy, setGenPaidBy] = useState(payers[0] ?? '');
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const handleAddDeliverable = () => {
    const clean = newDeliverable.trim();
    if (!clean) return;
    setDeliverables((prev) => [...prev, { id: makeEventItemId('dlv'), text: clean, done: false }]);
    setNewDeliverable('');
  };

  const handleAddManualPayment = () => {
    const amountCents = parseMoneyInputToCents(newPayAmount);
    if (amountCents <= 0) return;
    setPayments((prev) => [
      ...prev,
      {
        id: makeEventItemId('pay'),
        label: newPayLabel.trim() || `Pagamento ${prev.length + 1}`,
        dueDate: newPayDate || getLocalTodayIso(),
        amountCents,
        paid: false,
        method: newPayMethod.trim() || undefined,
        paidBy: newPayBy.trim() || undefined,
      },
    ]);
    setNewPayLabel('');
    setNewPayAmount('');
  };

  const handleGenerateInstallments = () => {
    const unitCents = parseMoneyInputToCents(unitPrice);
    const computedFromUnit = pricingModel === 'per_guest' && unitCents > 0 ? unitCents * Math.max(1, expectedGuests) : 0;
    const total = parseMoneyInputToCents(contracted) || parseMoneyInputToCents(quoted) || computedFromUnit;
    if (total <= 0) {
      onNotify?.('Informe o valor orçado ou contratado antes de gerar parcelas.');
      return;
    }
    const downPaymentCents = parseMoneyInputToCents(genDown);
    const installmentsCount = Math.max(1, Math.min(60, Math.round(Number(genCount) || 1)));
    const plan = generateInstallmentPlan({
      totalCents: total,
      downPaymentCents,
      downPaymentDate: genStart || getLocalTodayIso(),
      installmentsCount,
      firstInstallmentDate: genStart || getLocalTodayIso(),
      method: genMethod.trim() || undefined,
    }).map((p) => (genPaidBy.trim() ? { ...p, paidBy: genPaidBy.trim() } : p));
    setPayments(plan);
    onNotify?.(`${plan.length} parcela(s) gerada(s) somando ${formatMoney(total, currency)}.`);
  };

  const handleUploadFile = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setUploading(true);
    try {
      const added: EventAttachment[] = [];
      for (const file of Array.from(files)) {
        const saved = await saveMediaFile(file, file.name, noteId);
        added.push({ mediaId: saved.id, name: file.name });
      }
      if (added.length > 0) {
        setAttachments((prev) => [...prev, ...added]);
        window.dispatchEvent(
          new CustomEvent('pore:media-updated', { detail: { ids: added.map((a) => a.mediaId) } }),
        );
        onNotify?.(`${added.length} anexo(s) salvo(s).`);
      }
    } catch {
      onNotify?.('Não foi possível salvar o anexo.');
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const handleOpenAttachment = async (att: EventAttachment) => {
    const url = await getMediaBlobUrl(att.mediaId);
    if (!url) {
      onNotify?.('Arquivo indisponível neste dispositivo. Sincronize com o Google Drive.');
      return;
    }
    const a = document.createElement('a');
    a.href = url;
    a.download = att.name;
    a.click();
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const safeItem = itemName.trim() || vendorName.trim();
    const safeVendor = vendorName.trim() || itemName.trim();
    if (!safeItem) return;
    const unitPriceCents = parseMoneyInputToCents(unitPrice);
    const derivedFromGuests =
      pricingModel === 'per_guest' && unitPriceCents > 0
        ? unitPriceCents * Math.max(1, expectedGuests)
        : 0;
    const quotedCents = parseMoneyInputToCents(quoted) || derivedFromGuests;
    const contractedCentsRaw = parseMoneyInputToCents(contracted);
    const contractedCents =
      contractedCentsRaw > 0
        ? contractedCentsRaw
        : status === 'contratado' || status === 'pago'
          ? quotedCents
          : 0;
    const parsedRating = Number(rating);

    onSave({
      id: initial?.id ?? makeEventItemId('vnd'),
      itemName: safeItem,
      category,
      vendorName: safeVendor,
      status,
      quotedCents,
      contractedCents,
      pricingModel,
      unitPriceCents: pricingModel === 'per_guest' && unitPriceCents > 0 ? unitPriceCents : undefined,
      contractSigned: contractSigned || undefined,
      pixKey: pixKey.trim() || undefined,
      deliverables: deliverables.length > 0 ? deliverables : undefined,
      rating:
        Number.isFinite(parsedRating) && parsedRating >= 1 && parsedRating <= 5
          ? Math.round(parsedRating)
          : undefined,
      contactName: contactName.trim() || undefined,
      phone: phone.trim() || undefined,
      email: email.trim() || undefined,
      instagram: instagram.trim() || undefined,
      website: sanitizeEventUrl(website),
      address: address.trim() || undefined,
      contractDate: contractDate || undefined,
      pros: pros.trim() || undefined,
      cons: cons.trim() || undefined,
      notes: notes.trim() || undefined,
      attachments: attachments.length > 0 ? attachments : undefined,
      payments,
    });
  };

  return (
    <EventModalShell
      title={initial ? 'Editar fornecedor / cotação' : 'Novo fornecedor / cotação'}
      wide
      onClose={onClose}
    >
      <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div className="ev-form-grid">
          <div className="ev-field">
            <label className="ev-field-label" htmlFor="ev-vnd-item">Item / serviço</label>
            <input
              id="ev-vnd-item"
              className="ev-input"
              value={itemName}
              onChange={(e) => setItemName(e.target.value)}
              placeholder="Ex.: Fotógrafo, Buffet, Bolo"
              autoFocus
              required
            />
          </div>
          <div className="ev-field">
            <label className="ev-field-label" htmlFor="ev-vnd-name">Fornecedor</label>
            <input
              id="ev-vnd-name"
              className="ev-input"
              value={vendorName}
              onChange={(e) => setVendorName(e.target.value)}
              placeholder="Ex.: Studio Luz"
              required
            />
          </div>
          <div className="ev-field">
            <label className="ev-field-label" htmlFor="ev-vnd-cat">Categoria</label>
            <select
              id="ev-vnd-cat"
              className="ev-select"
              value={category}
              onChange={(e) => setCategory(e.target.value as EventCategoryId)}
            >
              {EVENT_CATEGORIES.map((c) => (
                <option key={c.id} value={c.id}>{c.label}</option>
              ))}
            </select>
          </div>
          <div className="ev-field">
            <label className="ev-field-label" htmlFor="ev-vnd-status">Status</label>
            <select
              id="ev-vnd-status"
              className="ev-select"
              value={status}
              onChange={(e) => setStatus(e.target.value as VendorStatus)}
            >
              {VENDOR_STATUS_LIST.map((s) => (
                <option key={s.id} value={s.id}>{s.label}</option>
              ))}
            </select>
          </div>
          <div className="ev-field">
            <label className="ev-field-label" htmlFor="ev-vnd-quoted">Valor orçado</label>
            <input
              id="ev-vnd-quoted"
              className="ev-input"
              value={quoted}
              onChange={(e) => setQuoted(e.target.value)}
              placeholder="0,00"
            />
          </div>
          <div className="ev-field">
            <label className="ev-field-label" htmlFor="ev-vnd-contracted">Valor contratado</label>
            <input
              id="ev-vnd-contracted"
              className="ev-input"
              value={contracted}
              onChange={(e) => setContracted(e.target.value)}
              placeholder="Igual ao orçado se fechar"
            />
          </div>
          <div className="ev-field">
            <label className="ev-field-label" htmlFor="ev-vnd-rating">Avaliação (1–5)</label>
            <select
              id="ev-vnd-rating"
              className="ev-select"
              value={rating}
              onChange={(e) => setRating(e.target.value)}
            >
              <option value="">Sem nota</option>
              <option value="5">5 ★ — Excelente</option>
              <option value="4">4 ★ — Muito bom</option>
              <option value="3">3 ★ — Bom</option>
              <option value="2">2 ★ — Regular</option>
              <option value="1">1 ★ — Baixo</option>
            </select>
          </div>
          <div className="ev-field">
            <label className="ev-field-label" htmlFor="ev-vnd-cdate">Data do contrato</label>
            <input
              id="ev-vnd-cdate"
              type="date"
              className="ev-input"
              value={contractDate}
              onChange={(e) => setContractDate(e.target.value)}
            />
          </div>
          <div className="ev-field">
            <label className="ev-field-label" htmlFor="ev-vnd-pricing">Modelo de cobrança</label>
            <select
              id="ev-vnd-pricing"
              className="ev-select"
              value={pricingModel}
              onChange={(e) => setPricingModel(e.target.value as 'fixed' | 'per_guest')}
            >
              <option value="fixed">Valor fixo</option>
              <option value="per_guest">Por convidado</option>
            </select>
          </div>
          {pricingModel === 'per_guest' ? (
            <div className="ev-field">
              <label className="ev-field-label" htmlFor="ev-vnd-unit">Valor por pessoa</label>
              <input
                id="ev-vnd-unit"
                className="ev-input"
                value={unitPrice}
                onChange={(e) => setUnitPrice(e.target.value)}
                placeholder="Ex.: 220,00"
              />
              {parseMoneyInputToCents(unitPrice) > 0 && (
                <small className="ev-kpi-sub">
                  ≈ {formatMoney(parseMoneyInputToCents(unitPrice) * Math.max(1, expectedGuests), currency)} para {expectedGuests} convidados
                </small>
              )}
            </div>
          ) : (
            <div className="ev-field">
              <label className="ev-field-label" htmlFor="ev-vnd-pix">Chave Pix</label>
              <input
                id="ev-vnd-pix"
                className="ev-input"
                value={pixKey}
                onChange={(e) => setPixKey(e.target.value)}
                placeholder="CNPJ, e-mail, telefone ou aleatória"
              />
            </div>
          )}
          {pricingModel === 'per_guest' && (
            <div className="ev-field">
              <label className="ev-field-label" htmlFor="ev-vnd-pix">Chave Pix</label>
              <input
                id="ev-vnd-pix"
                className="ev-input"
                value={pixKey}
                onChange={(e) => setPixKey(e.target.value)}
                placeholder="CNPJ, e-mail, telefone ou aleatória"
              />
            </div>
          )}
          <div className="ev-field ev-field--full">
            <label className="ev-field-label" style={{ display: 'inline-flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={contractSigned}
                onChange={(e) => setContractSigned(e.target.checked)}
              />
              <span>Contrato formal assinado</span>
            </label>
          </div>
          <div className="ev-field">
            <label className="ev-field-label" htmlFor="ev-vnd-contact">Pessoa de contato</label>
            <input
              id="ev-vnd-contact"
              className="ev-input"
              value={contactName}
              onChange={(e) => setContactName(e.target.value)}
            />
          </div>
          <div className="ev-field">
            <label className="ev-field-label" htmlFor="ev-vnd-phone">Telefone / WhatsApp</label>
            <input
              id="ev-vnd-phone"
              className="ev-input"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="(11) 99999-9999"
            />
          </div>
          <div className="ev-field">
            <label className="ev-field-label" htmlFor="ev-vnd-ig">Instagram</label>
            <input
              id="ev-vnd-ig"
              className="ev-input"
              value={instagram}
              onChange={(e) => setInstagram(e.target.value)}
              placeholder="@fornecedor"
            />
          </div>
          <div className="ev-field">
            <label className="ev-field-label" htmlFor="ev-vnd-site">Site / portfólio</label>
            <input
              id="ev-vnd-site"
              className="ev-input"
              value={website}
              onChange={(e) => setWebsite(e.target.value)}
              placeholder="https://..."
            />
          </div>
          <div className="ev-field">
            <label className="ev-field-label" htmlFor="ev-vnd-email">E-mail</label>
            <input
              id="ev-vnd-email"
              type="email"
              className="ev-input"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>
          <div className="ev-field">
            <label className="ev-field-label" htmlFor="ev-vnd-addr">Endereço</label>
            <input
              id="ev-vnd-addr"
              className="ev-input"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
            />
          </div>
          <div className="ev-field">
            <label className="ev-field-label" htmlFor="ev-vnd-pros">Pontos fortes</label>
            <textarea
              id="ev-vnd-pros"
              className="ev-textarea"
              value={pros}
              onChange={(e) => setPros(e.target.value)}
              placeholder="O que chamou atenção..."
            />
          </div>
          <div className="ev-field">
            <label className="ev-field-label" htmlFor="ev-vnd-cons">Ressalvas / dúvidas</label>
            <textarea
              id="ev-vnd-cons"
              className="ev-textarea"
              value={cons}
              onChange={(e) => setCons(e.target.value)}
              placeholder="Pontos de atenção..."
            />
          </div>
          <div className="ev-field ev-field--full">
            <label className="ev-field-label" htmlFor="ev-vnd-notes">Observações</label>
            <textarea
              id="ev-vnd-notes"
              className="ev-textarea"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Escopo, horas contratadas, entregas incluídas..."
            />
          </div>
        </div>

        {/* Deliverables / Scope Checklist */}
        <div className="ev-modal-section">
          <div className="ev-card-head">
            <h3 className="ev-modal-section-title">Entregáveis & Escopo ({deliverables.length})</h3>
          </div>
          {deliverables.length > 0 && (
            <ul className="ev-row-list">
              {deliverables.map((d) => (
                <li key={d.id} className="ev-payment-row" style={{ padding: '6px 10px' }}>
                  <button
                    type="button"
                    className={`ev-check ev-check--sm${d.done ? ' is-checked' : ''}`}
                    aria-label={d.done ? `Reabrir ${d.text}` : `Concluir ${d.text}`}
                    onClick={() =>
                      setDeliverables((prev) =>
                        prev.map((row) => (row.id === d.id ? { ...row, done: !row.done } : row)),
                      )
                    }
                  >
                    {d.done && <CheckIcon size={12} />}
                  </button>
                  <span style={{ flex: 1, fontSize: '0.82rem', textDecoration: d.done ? 'line-through' : 'none' }}>
                    {d.text}
                  </span>
                  <button
                    type="button"
                    className="ev-icon-btn ev-icon-btn--bare ev-icon-btn--danger"
                    aria-label={`Remover entregável ${d.text}`}
                    onClick={() => setDeliverables((prev) => prev.filter((row) => row.id !== d.id))}
                  >
                    <TrashIcon size={12} />
                  </button>
                </li>
              ))}
            </ul>
          )}
          <div className="ev-inline-add">
            <input
              className="ev-input"
              placeholder="Ex.: Álbum impresso 30x30, cobertura 10h, drone..."
              value={newDeliverable}
              onChange={(e) => setNewDeliverable(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleAddDeliverable();
                }
              }}
            />
            <button type="button" className="ev-btn ev-btn--sm" onClick={handleAddDeliverable}>
              <PlusIcon size={12} />
              <span>Adicionar</span>
            </button>
          </div>
        </div>

        {/* Payments & Installment generator */}
        <div className="ev-modal-section">
          <div className="ev-card-head">
            <h3 className="ev-modal-section-title">Parcelas & Pagamentos ({payments.length})</h3>
          </div>

          <datalist id="ev-payers-list">
            {payers.map((p) => (
              <option key={p} value={p} />
            ))}
          </datalist>

          <div className="ev-form-grid">
            <div className="ev-field">
              <label className="ev-field-label" htmlFor="ev-gen-down">Entrada / Sinal (opcional)</label>
              <input
                id="ev-gen-down"
                className="ev-input"
                value={genDown}
                onChange={(e) => setGenDown(e.target.value)}
                placeholder="0,00"
              />
            </div>
            <div className="ev-field">
              <label className="ev-field-label" htmlFor="ev-gen-count">Nº de parcelas</label>
              <input
                id="ev-gen-count"
                type="number"
                min="1"
                max="60"
                className="ev-input"
                value={genCount}
                onChange={(e) => setGenCount(e.target.value)}
              />
            </div>
            <div className="ev-field">
              <label className="ev-field-label" htmlFor="ev-gen-start">1º vencimento</label>
              <input
                id="ev-gen-start"
                type="date"
                className="ev-input"
                value={genStart}
                onChange={(e) => setGenStart(e.target.value)}
              />
            </div>
            <div className="ev-field">
              <label className="ev-field-label" htmlFor="ev-gen-method">Forma</label>
              <input
                id="ev-gen-method"
                className="ev-input"
                value={genMethod}
                onChange={(e) => setGenMethod(e.target.value)}
                placeholder="Pix, Cartão, Boleto..."
              />
            </div>
            <div className="ev-field ev-field--full">
              <label className="ev-field-label" htmlFor="ev-gen-paidby">Quem paga (rateio opcional)</label>
              <input
                id="ev-gen-paidby"
                list="ev-payers-list"
                className="ev-input"
                value={genPaidBy}
                onChange={(e) => setGenPaidBy(e.target.value)}
                placeholder="Ex.: Noiva, Noivo, Fundo do casal"
              />
            </div>
          </div>
          <div>
            <button
              type="button"
              className="ev-btn ev-btn--sm"
              onClick={handleGenerateInstallments}
            >
              Gerar parcelas automaticamente
            </button>
          </div>

          {payments.length > 0 && (
            <div className="ev-row-list">
              {payments.map((p) => (
                <div key={p.id} className="ev-payment-row">
                  <button
                    type="button"
                    className={`ev-check${p.paid ? ' is-checked' : ''}`}
                    aria-label={p.paid ? `Desmarcar ${p.label}` : `Marcar ${p.label} como pago`}
                    onClick={() =>
                      setPayments((prev) =>
                        prev.map((row) =>
                          row.id === p.id
                            ? { ...row, paid: !row.paid, paidDate: !row.paid ? getLocalTodayIso() : undefined }
                            : row,
                        ),
                      )
                    }
                  >
                    {p.paid ? '✓' : ''}
                  </button>
                  <div className="ev-payment-main">
                    <span style={{ fontWeight: 600 }}>{p.label}</span>
                    <span style={{ fontSize: '0.73rem', color: 'var(--ink-muted)' }}>
                      {p.dueDate}
                      {p.method ? ` · ${p.method}` : ''}
                      {p.paidBy ? ` · ${p.paidBy}` : ''}
                    </span>
                  </div>
                  <span className="ev-payment-amount">{formatMoney(p.amountCents, currency)}</span>
                  <button
                    type="button"
                    className="ev-icon-btn ev-icon-btn--bare ev-icon-btn--danger"
                    aria-label={`Remover ${p.label}`}
                    onClick={() => setPayments((prev) => prev.filter((row) => row.id !== p.id))}
                  >
                    <TrashIcon size={14} />
                  </button>
                </div>
              ))}
            </div>
          )}

          <div className="ev-inline-add">
            <input
              className="ev-input"
              placeholder="Descrição (ex.: Sinal)"
              value={newPayLabel}
              onChange={(e) => setNewPayLabel(e.target.value)}
            />
            <input
              type="date"
              className="ev-input"
              style={{ flex: '0 0 145px' }}
              value={newPayDate}
              onChange={(e) => setNewPayDate(e.target.value)}
            />
            <input
              className="ev-input"
              style={{ flex: '0 0 110px' }}
              placeholder="Valor"
              value={newPayAmount}
              onChange={(e) => setNewPayAmount(e.target.value)}
            />
            <input
              className="ev-input"
              style={{ flex: '0 0 100px' }}
              placeholder="Forma"
              value={newPayMethod}
              onChange={(e) => setNewPayMethod(e.target.value)}
            />
            <input
              list="ev-payers-list"
              className="ev-input"
              style={{ flex: '0 0 120px' }}
              placeholder="Pagador"
              value={newPayBy}
              onChange={(e) => setNewPayBy(e.target.value)}
            />
            <button type="button" className="ev-btn ev-btn--sm" onClick={handleAddManualPayment}>
              <PlusIcon size={14} />
              <span>Adicionar</span>
            </button>
          </div>
        </div>

        {/* Attachments */}
        <div className="ev-modal-section">
          <div className="ev-card-head">
            <h3 className="ev-modal-section-title">Contratos & Orçamentos anexos</h3>
            <input
              ref={fileRef}
              type="file"
              multiple
              hidden
              onChange={(e) => void handleUploadFile(e.target.files)}
            />
            <button
              type="button"
              className="ev-btn ev-btn--sm"
              disabled={uploading}
              onClick={() => fileRef.current?.click()}
            >
              <UploadIcon size={14} />
              <span>{uploading ? 'Enviando...' : 'Anexar arquivo'}</span>
            </button>
          </div>
          {attachments.length > 0 ? (
            <div className="ev-vendor-links">
              {attachments.map((att) => (
                <span key={att.mediaId} className="ev-link-pill" style={{ gap: 6 }}>
                  <button
                    type="button"
                    style={{ border: 0, background: 'transparent', color: 'inherit', padding: 0, display: 'inline-flex', alignItems: 'center', gap: 4, cursor: 'pointer' }}
                    onClick={() => void handleOpenAttachment(att)}
                  >
                    <DownloadIcon size={12} />
                    <span>{att.name}</span>
                  </button>
                  <button
                    type="button"
                    style={{ border: 0, background: 'transparent', color: 'var(--ev-danger)', padding: 0, cursor: 'pointer' }}
                    aria-label={`Remover anexo ${att.name}`}
                    onClick={() => setAttachments((prev) => prev.filter((a) => a.mediaId !== att.mediaId))}
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>
          ) : (
            <span style={{ fontSize: '0.78rem', color: 'var(--ink-muted)' }}>
              Nenhum contrato ou PDF anexado. Anexos sincronizam com o Google Drive.
            </span>
          )}
        </div>

        <div className="ev-modal-foot" style={{ justifyContent: initial && onDelete ? 'space-between' : 'flex-end' }}>
          {initial && onDelete && (
            <button
              type="button"
              className="ev-btn ev-btn--danger"
              onClick={() => onDelete(initial.id)}
            >
              <TrashIcon size={14} />
              <span>Excluir</span>
            </button>
          )}
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="ev-btn ev-btn--ghost" onClick={onClose}>
              Cancelar
            </button>
            <button type="submit" className="ev-btn ev-btn--primary">
              Salvar fornecedor
            </button>
          </div>
        </div>
      </form>
    </EventModalShell>
  );
}

/* ──────────────────────── Milestone Modal ───────────────────────── */

export function MilestoneModal({
  initial,
  defaultPhase = '6-9m',
  onSave,
  onDelete,
  onClose,
}: {
  initial: EventMilestone | null;
  defaultPhase?: EventMilestonePhase;
  onSave: (milestone: EventMilestone) => void;
  onDelete?: (id: string) => void;
  onClose: () => void;
}) {
  const [title, setTitle] = useState(initial?.title ?? '');
  const [phase, setPhase] = useState<EventMilestonePhase>(initial?.phase ?? defaultPhase);
  const [dueDate, setDueDate] = useState(initial?.dueDate ?? '');
  const [priority, setPriority] = useState<EventPriority>(initial?.priority ?? 'media');
  const [category, setCategory] = useState<EventCategoryId | ''>(initial?.category ?? '');
  const [owner, setOwner] = useState(initial?.owner ?? '');
  const [notes, setNotes] = useState(initial?.notes ?? '');

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    onSave({
      id: initial?.id ?? makeEventItemId('ms'),
      phase,
      title: title.trim(),
      dueDate: dueDate || undefined,
      done: initial?.done ?? false,
      priority,
      category: category || undefined,
      owner: owner.trim() || undefined,
      notes: notes.trim() || undefined,
    });
  };

  return (
    <EventModalShell title={initial ? 'Editar tarefa' : 'Nova tarefa do cronograma'} onClose={onClose}>
      <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div className="ev-form-grid">
          <div className="ev-field ev-field--full">
            <label className="ev-field-label" htmlFor="ev-ms-title">Tarefa</label>
            <input
              id="ev-ms-title"
              className="ev-input"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Ex.: Definir cardápio do buffet"
              autoFocus
              required
            />
          </div>
          <div className="ev-field">
            <label className="ev-field-label" htmlFor="ev-ms-phase">Fase</label>
            <select
              id="ev-ms-phase"
              className="ev-select"
              value={phase}
              onChange={(e) => setPhase(e.target.value as EventMilestonePhase)}
            >
              {EVENT_PHASES.map((p) => (
                <option key={p.id} value={p.id}>{p.label}</option>
              ))}
            </select>
          </div>
          <div className="ev-field">
            <label className="ev-field-label" htmlFor="ev-ms-due">Prazo</label>
            <input
              id="ev-ms-due"
              type="date"
              className="ev-input"
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
            />
          </div>
          <div className="ev-field">
            <label className="ev-field-label" htmlFor="ev-ms-prio">Prioridade</label>
            <select
              id="ev-ms-prio"
              className="ev-select"
              value={priority}
              onChange={(e) => setPriority(e.target.value as EventPriority)}
            >
              <option value="alta">Alta</option>
              <option value="media">Média</option>
              <option value="baixa">Baixa</option>
            </select>
          </div>
          <div className="ev-field">
            <label className="ev-field-label" htmlFor="ev-ms-cat">Categoria</label>
            <select
              id="ev-ms-cat"
              className="ev-select"
              value={category}
              onChange={(e) => setCategory(e.target.value as EventCategoryId | '')}
            >
              <option value="">Geral</option>
              {EVENT_CATEGORIES.map((c) => (
                <option key={c.id} value={c.id}>{c.label}</option>
              ))}
            </select>
          </div>
          <div className="ev-field ev-field--full">
            <label className="ev-field-label" htmlFor="ev-ms-owner">Responsável</label>
            <input
              id="ev-ms-owner"
              className="ev-input"
              value={owner}
              onChange={(e) => setOwner(e.target.value)}
              placeholder="Ex.: Casal, Cerimonial"
            />
          </div>
          <div className="ev-field ev-field--full">
            <label className="ev-field-label" htmlFor="ev-ms-notes">Observações</label>
            <textarea
              id="ev-ms-notes"
              className="ev-textarea"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
          </div>
        </div>
        <div className="ev-modal-foot" style={{ justifyContent: initial && onDelete ? 'space-between' : 'flex-end' }}>
          {initial && onDelete && (
            <button type="button" className="ev-btn ev-btn--danger" onClick={() => onDelete(initial.id)}>
              <TrashIcon size={14} />
              <span>Excluir</span>
            </button>
          )}
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="ev-btn ev-btn--ghost" onClick={onClose}>Cancelar</button>
            <button type="submit" className="ev-btn ev-btn--primary">Salvar</button>
          </div>
        </div>
      </form>
    </EventModalShell>
  );
}

/* ────────────────────── Important Date Modal ────────────────────── */

export function ImportantDateModal({
  initial,
  vendors,
  onSave,
  onDelete,
  onClose,
}: {
  initial: EventDateItem | null;
  vendors: readonly EventVendor[];
  onSave: (item: EventDateItem) => void;
  onDelete?: (id: string) => void;
  onClose: () => void;
}) {
  const [title, setTitle] = useState(initial?.title ?? '');
  const [date, setDate] = useState(initial?.date ?? getLocalTodayIso());
  const [time, setTime] = useState(initial?.time ?? '');
  const [location, setLocation] = useState(initial?.location ?? '');
  const [vendorId, setVendorId] = useState(initial?.vendorId ?? '');
  const [notes, setNotes] = useState(initial?.notes ?? '');

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !date) return;
    onSave({
      id: initial?.id ?? makeEventItemId('dt'),
      title: title.trim(),
      date,
      time: time.trim() || undefined,
      location: location.trim() || undefined,
      vendorId: vendorId || undefined,
      done: initial?.done ?? false,
      notes: notes.trim() || undefined,
    });
  };

  return (
    <EventModalShell title={initial ? 'Editar data importante' : 'Nova data importante'} onClose={onClose}>
      <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div className="ev-form-grid">
          <div className="ev-field ev-field--full">
            <label className="ev-field-label" htmlFor="ev-dt-title">Compromisso / marco</label>
            <input
              id="ev-dt-title"
              className="ev-input"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Ex.: Prova do vestido, Degustação, Cartório"
              autoFocus
              required
            />
          </div>
          <div className="ev-field">
            <label className="ev-field-label" htmlFor="ev-dt-date">Data</label>
            <input
              id="ev-dt-date"
              type="date"
              className="ev-input"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              required
            />
          </div>
          <div className="ev-field">
            <label className="ev-field-label" htmlFor="ev-dt-time">Horário</label>
            <input
              id="ev-dt-time"
              type="time"
              className="ev-input"
              value={time}
              onChange={(e) => setTime(e.target.value)}
            />
          </div>
          <div className="ev-field ev-field--full">
            <label className="ev-field-label" htmlFor="ev-dt-loc">Local</label>
            <input
              id="ev-dt-loc"
              className="ev-input"
              value={location}
              onChange={(e) => setLocation(e.target.value)}
            />
          </div>
          <div className="ev-field ev-field--full">
            <label className="ev-field-label" htmlFor="ev-dt-vendor">Fornecedor vinculado</label>
            <select
              id="ev-dt-vendor"
              className="ev-select"
              value={vendorId}
              onChange={(e) => setVendorId(e.target.value)}
            >
              <option value="">Nenhum</option>
              {vendors.filter((v) => v.status !== 'descartado').map((v) => (
                <option key={v.id} value={v.id}>{v.itemName} · {v.vendorName}</option>
              ))}
            </select>
          </div>
          <div className="ev-field ev-field--full">
            <label className="ev-field-label" htmlFor="ev-dt-notes">Observações</label>
            <textarea
              id="ev-dt-notes"
              className="ev-textarea"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
          </div>
        </div>
        <div className="ev-modal-foot" style={{ justifyContent: initial && onDelete ? 'space-between' : 'flex-end' }}>
          {initial && onDelete && (
            <button type="button" className="ev-btn ev-btn--danger" onClick={() => onDelete(initial.id)}>
              <TrashIcon size={14} />
              <span>Excluir</span>
            </button>
          )}
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="ev-btn ev-btn--ghost" onClick={onClose}>Cancelar</button>
            <button type="submit" className="ev-btn ev-btn--primary">Salvar</button>
          </div>
        </div>
      </form>
    </EventModalShell>
  );
}

/* ────────────────────── Schedule Block Modal ────────────────────── */

export function ScheduleBlockModal({
  initial,
  vendors,
  onSave,
  onDelete,
  onClose,
}: {
  initial: EventScheduleBlock | null;
  vendors: readonly EventVendor[];
  onSave: (block: EventScheduleBlock) => void;
  onDelete?: (id: string) => void;
  onClose: () => void;
}) {
  const [startTime, setStartTime] = useState(initial?.startTime ?? '16:00');
  const [endTime, setEndTime] = useState(initial?.endTime ?? '');
  const [title, setTitle] = useState(initial?.title ?? '');
  const [track, setTrack] = useState<ScheduleTrack>(initial?.track ?? 'cerimonia');
  const [musicCue, setMusicCue] = useState(initial?.musicCue ?? '');
  const [location, setLocation] = useState(initial?.location ?? '');
  const [owner, setOwner] = useState(initial?.owner ?? '');
  const [vendorId, setVendorId] = useState(initial?.vendorId ?? '');
  const [notes, setNotes] = useState(initial?.notes ?? '');

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !startTime) return;
    onSave({
      id: initial?.id ?? makeEventItemId('sch'),
      startTime,
      endTime: endTime.trim() || undefined,
      title: title.trim(),
      track,
      musicCue: musicCue.trim() || undefined,
      location: location.trim() || undefined,
      owner: owner.trim() || undefined,
      vendorId: vendorId || undefined,
      done: initial?.done ?? false,
      notes: notes.trim() || undefined,
    });
  };

  return (
    <EventModalShell title={initial ? 'Editar bloco do roteiro' : 'Novo bloco no roteiro do dia'} onClose={onClose}>
      <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div className="ev-form-grid">
          <div className="ev-field">
            <label className="ev-field-label" htmlFor="ev-sch-start">Início</label>
            <input
              id="ev-sch-start"
              type="time"
              className="ev-input"
              value={startTime}
              onChange={(e) => setStartTime(e.target.value)}
              required
            />
          </div>
          <div className="ev-field">
            <label className="ev-field-label" htmlFor="ev-sch-end">Término (opcional)</label>
            <input
              id="ev-sch-end"
              type="time"
              className="ev-input"
              value={endTime}
              onChange={(e) => setEndTime(e.target.value)}
            />
          </div>
          <div className="ev-field ev-field--full">
            <label className="ev-field-label" htmlFor="ev-sch-title">Momento</label>
            <input
              id="ev-sch-title"
              className="ev-input"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Ex.: Entrada dos padrinhos, Corte do bolo"
              autoFocus
              required
            />
          </div>
          <div className="ev-field">
            <label className="ev-field-label" htmlFor="ev-sch-track">Trilha</label>
            <select
              id="ev-sch-track"
              className="ev-select"
              value={track}
              onChange={(e) => setTrack(e.target.value as ScheduleTrack)}
            >
              {(['cerimonia', 'festa', 'noivos', 'bastidores'] as const).map((tr) => (
                <option key={tr} value={tr}>{SCHEDULE_TRACK_META[tr].label}</option>
              ))}
            </select>
          </div>
          <div className="ev-field">
            <label className="ev-field-label" htmlFor="ev-sch-music">Música / cue</label>
            <input
              id="ev-sch-music"
              className="ev-input"
              value={musicCue}
              onChange={(e) => setMusicCue(e.target.value)}
              placeholder="Ex.: Marcha Nupcial"
            />
          </div>
          <div className="ev-field">
            <label className="ev-field-label" htmlFor="ev-sch-loc">Local</label>
            <input
              id="ev-sch-loc"
              className="ev-input"
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              placeholder="Ex.: Altar, Salão principal"
            />
          </div>
          <div className="ev-field">
            <label className="ev-field-label" htmlFor="ev-sch-owner">Responsável</label>
            <input
              id="ev-sch-owner"
              className="ev-input"
              value={owner}
              onChange={(e) => setOwner(e.target.value)}
              placeholder="Ex.: Cerimonial, DJ"
            />
          </div>
          <div className="ev-field ev-field--full">
            <label className="ev-field-label" htmlFor="ev-sch-vendor">Fornecedor vinculado</label>
            <select
              id="ev-sch-vendor"
              className="ev-select"
              value={vendorId}
              onChange={(e) => setVendorId(e.target.value)}
            >
              <option value="">Nenhum</option>
              {vendors.filter((v) => v.status !== 'descartado').map((v) => (
                <option key={v.id} value={v.id}>{v.itemName} · {v.vendorName}</option>
              ))}
            </select>
          </div>
          <div className="ev-field ev-field--full">
            <label className="ev-field-label" htmlFor="ev-sch-notes">Detalhes / orientações</label>
            <textarea
              id="ev-sch-notes"
              className="ev-textarea"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
          </div>
        </div>
        <div className="ev-modal-foot" style={{ justifyContent: initial && onDelete ? 'space-between' : 'flex-end' }}>
          {initial && onDelete && (
            <button type="button" className="ev-btn ev-btn--danger" onClick={() => onDelete(initial.id)}>
              <TrashIcon size={14} />
              <span>Excluir</span>
            </button>
          )}
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="ev-btn ev-btn--ghost" onClick={onClose}>Cancelar</button>
            <button type="submit" className="ev-btn ev-btn--primary">Salvar</button>
          </div>
        </div>
      </form>
    </EventModalShell>
  );
}

/* ─────────────────────────── Guest Modal ────────────────────────── */

export function GuestModal({
  initial,
  tableNames = [],
  onSave,
  onDelete,
  onClose,
}: {
  initial: EventGuest | null;
  tableNames?: readonly string[];
  onSave: (guest: EventGuest) => void;
  onDelete?: (id: string) => void;
  onClose: () => void;
}) {
  const [name, setName] = useState(initial?.name ?? '');
  const [group, setGroup] = useState<GuestGroup>(initial?.group ?? 'amigos');
  const [priority, setPriority] = useState<GuestPriority>(initial?.priority ?? 'B');
  const [rsvp, setRsvp] = useState<GuestRsvpStatus>(initial?.rsvp ?? 'pendente');
  const [adults, setAdults] = useState(String(initial?.adults ?? 1));
  const [children, setChildren] = useState(String(initial?.children ?? 0));
  const [babies, setBabies] = useState(String(initial?.babies ?? 0));
  const [table, setTable] = useState(initial?.table ?? '');
  const [phone, setPhone] = useState(initial?.phone ?? '');
  const [dietary, setDietary] = useState(initial?.dietary ?? '');
  const [saveTheDateSent, setSaveTheDateSent] = useState(Boolean(initial?.saveTheDateSent));
  const [inviteSent, setInviteSent] = useState(initial?.inviteSent ?? false);
  const [giftReceived, setGiftReceived] = useState(initial?.giftReceived ?? '');
  const [thankYouSent, setThankYouSent] = useState(Boolean(initial?.thankYouSent));
  const [notes, setNotes] = useState(initial?.notes ?? '');

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    const babiesCount = Math.max(0, Math.round(Number(babies) || 0));
    onSave({
      id: initial?.id ?? makeEventItemId('gst'),
      name: name.trim(),
      group,
      priority,
      rsvp,
      adults: Math.max(0, Math.round(Number(adults) || 0)),
      children: Math.max(0, Math.round(Number(children) || 0)),
      babies: babiesCount > 0 ? babiesCount : undefined,
      table: table.trim() || undefined,
      phone: phone.trim() || undefined,
      dietary: dietary.trim() || undefined,
      saveTheDateSent: saveTheDateSent || undefined,
      inviteSent,
      giftReceived: giftReceived.trim() || undefined,
      thankYouSent: thankYouSent || undefined,
      notes: notes.trim() || undefined,
    });
  };

  return (
    <EventModalShell title={initial ? 'Editar convidado' : 'Novo convidado / família'} onClose={onClose}>
      <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <datalist id="ev-tables-datalist">
          {tableNames.map((tn) => (
            <option key={tn} value={tn} />
          ))}
        </datalist>
        <div className="ev-form-grid">
          <div className="ev-field ev-field--full">
            <label className="ev-field-label" htmlFor="ev-gst-name">Nome / família</label>
            <input
              id="ev-gst-name"
              className="ev-input"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Ex.: Mariana & João Silva"
              autoFocus
              required
            />
          </div>
          <div className="ev-field">
            <label className="ev-field-label" htmlFor="ev-gst-group">Grupo</label>
            <select
              id="ev-gst-group"
              className="ev-select"
              value={group}
              onChange={(e) => setGroup(e.target.value as GuestGroup)}
            >
              {GUEST_GROUPS.map((g) => (
                <option key={g.id} value={g.id}>{g.label}</option>
              ))}
            </select>
          </div>
          <div className="ev-field">
            <label className="ev-field-label" htmlFor="ev-gst-prio">Prioridade</label>
            <select
              id="ev-gst-prio"
              className="ev-select"
              value={priority}
              onChange={(e) => setPriority(e.target.value as GuestPriority)}
            >
              <option value="A">Lista A (Essenciais)</option>
              <option value="B">Lista B (Importantes)</option>
              <option value="C">Lista C (Se houver vaga)</option>
            </select>
          </div>
          <div className="ev-field">
            <label className="ev-field-label" htmlFor="ev-gst-rsvp">RSVP</label>
            <select
              id="ev-gst-rsvp"
              className="ev-select"
              value={rsvp}
              onChange={(e) => setRsvp(e.target.value as GuestRsvpStatus)}
            >
              <option value="pendente">Pendente</option>
              <option value="confirmado">Confirmado</option>
              <option value="recusado">Recusado</option>
            </select>
          </div>
          <div className="ev-field">
            <label className="ev-field-label" htmlFor="ev-gst-adults">Adultos</label>
            <input
              id="ev-gst-adults"
              type="number"
              min="0"
              className="ev-input"
              value={adults}
              onChange={(e) => setAdults(e.target.value)}
            />
          </div>
          <div className="ev-field">
            <label className="ev-field-label" htmlFor="ev-gst-kids">Crianças (meia)</label>
            <input
              id="ev-gst-kids"
              type="number"
              min="0"
              className="ev-input"
              value={children}
              onChange={(e) => setChildren(e.target.value)}
            />
          </div>
          <div className="ev-field">
            <label className="ev-field-label" htmlFor="ev-gst-babies">Bebês / Colo</label>
            <input
              id="ev-gst-babies"
              type="number"
              min="0"
              className="ev-input"
              value={babies}
              onChange={(e) => setBabies(e.target.value)}
            />
          </div>
          <div className="ev-field">
            <label className="ev-field-label" htmlFor="ev-gst-table">Mesa</label>
            <input
              id="ev-gst-table"
              list="ev-tables-datalist"
              className="ev-input"
              value={table}
              onChange={(e) => setTable(e.target.value)}
              placeholder="Ex.: Mesa 01, Família"
            />
          </div>
          <div className="ev-field">
            <label className="ev-field-label" htmlFor="ev-gst-phone">Telefone / WhatsApp</label>
            <input
              id="ev-gst-phone"
              className="ev-input"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
            />
          </div>
          <div className="ev-field ev-field--full">
            <label className="ev-field-label" htmlFor="ev-gst-diet">Restrição alimentar</label>
            <input
              id="ev-gst-diet"
              className="ev-input"
              value={dietary}
              onChange={(e) => setDietary(e.target.value)}
              placeholder="Ex.: Vegetariano, sem glúten, alergia a castanhas"
            />
          </div>
          <div className="ev-field ev-field--full">
            <label className="ev-field-label" htmlFor="ev-gst-gift">Presente recebido (opcional)</label>
            <input
              id="ev-gst-gift"
              className="ev-input"
              value={giftReceived}
              onChange={(e) => setGiftReceived(e.target.value)}
              placeholder="Ex.: Cafeteira, Cota lua de mel R$ 500"
            />
          </div>
          <div className="ev-field ev-field--full" style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 16 }}>
            <label className="ev-field-label" style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
              <input type="checkbox" checked={saveTheDateSent} onChange={(e) => setSaveTheDateSent(e.target.checked)} />
              <span>Save-the-date enviado</span>
            </label>
            <label className="ev-field-label" style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
              <input type="checkbox" checked={inviteSent} onChange={(e) => setInviteSent(e.target.checked)} />
              <span>Convite enviado</span>
            </label>
            <label className="ev-field-label" style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
              <input type="checkbox" checked={thankYouSent} onChange={(e) => setThankYouSent(e.target.checked)} />
              <span>Agradecimento enviado</span>
            </label>
          </div>
          <div className="ev-field ev-field--full">
            <label className="ev-field-label" htmlFor="ev-gst-notes">Observações</label>
            <textarea
              id="ev-gst-notes"
              className="ev-textarea"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
          </div>
        </div>
        <div className="ev-modal-foot" style={{ justifyContent: initial && onDelete ? 'space-between' : 'flex-end' }}>
          {initial && onDelete && (
            <button type="button" className="ev-btn ev-btn--danger" onClick={() => onDelete(initial.id)}>
              <TrashIcon size={14} />
              <span>Excluir</span>
            </button>
          )}
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="ev-btn ev-btn--ghost" onClick={onClose}>Cancelar</button>
            <button type="submit" className="ev-btn ev-btn--primary">Salvar</button>
          </div>
        </div>
      </form>
    </EventModalShell>
  );
}

/* ────────────────────── Bulk Guests Import Modal ─────────────────── */

export function BulkGuestsModal({
  onImport,
  onClose,
}: {
  onImport: (guests: EventGuest[]) => void;
  onClose: () => void;
}) {
  const [rawText, setRawText] = useState('');
  const [group, setGroup] = useState<GuestGroup>('amigos');
  const [priority, setPriority] = useState<GuestPriority>('B');

  const preview = parseBulkGuestsText(rawText, group, priority);
  const totalPeople = preview.reduce((s, g) => s + g.adults + g.children + (g.babies ?? 0), 0);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (preview.length === 0) return;
    onImport(preview);
  };

  return (
    <EventModalShell title="Importar lista de convidados" wide onClose={onClose}>
      <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <p className="ev-kpi-sub" style={{ margin: 0 }}>
          Cole 1 convidado ou família por linha. Aceita formatos como:{' '}
          <code>Ana &amp; Pedro (2)</code>, <code>Família Silva; 2 adultos, 1 criança; Mesa 1; Sem glúten</code> ou{' '}
          <code>Lucas Mendes - 3</code>.
        </p>
        <div className="ev-form-grid">
          <div className="ev-field">
            <label className="ev-field-label" htmlFor="ev-bulk-group">Grupo padrão</label>
            <select
              id="ev-bulk-group"
              className="ev-select"
              value={group}
              onChange={(e) => setGroup(e.target.value as GuestGroup)}
            >
              {GUEST_GROUPS.map((g) => (
                <option key={g.id} value={g.id}>{g.label}</option>
              ))}
            </select>
          </div>
          <div className="ev-field">
            <label className="ev-field-label" htmlFor="ev-bulk-prio">Prioridade padrão</label>
            <select
              id="ev-bulk-prio"
              className="ev-select"
              value={priority}
              onChange={(e) => setPriority(e.target.value as GuestPriority)}
            >
              <option value="A">Lista A</option>
              <option value="B">Lista B</option>
              <option value="C">Lista C</option>
            </select>
          </div>
          <div className="ev-field ev-field--full">
            <label className="ev-field-label" htmlFor="ev-bulk-text">Nomes</label>
            <textarea
              id="ev-bulk-text"
              className="ev-textarea"
              style={{ minHeight: 160 }}
              value={rawText}
              onChange={(e) => setRawText(e.target.value)}
              placeholder={'Ana & Pedro (2)\nFamília Souza; 2 adultos, 1 criança; Mesa 2; Vegetariano\nCarlos Lima'}
              autoFocus
            />
          </div>
        </div>
        {preview.length > 0 && (
          <div className="ev-modal-section">
            <strong style={{ fontSize: '0.82rem' }}>
              Prévia: {preview.length} convite(s) · {totalPeople} pessoa(s)
            </strong>
            <div className="ev-row-meta">
              {preview.slice(0, 6).map((g) => (
                <span key={g.id} className="ev-badge">
                  {g.name} ({g.adults + g.children + (g.babies ?? 0)})
                </span>
              ))}
              {preview.length > 6 && <span className="ev-kpi-sub">+{preview.length - 6} mais…</span>}
            </div>
          </div>
        )}
        <div className="ev-modal-foot">
          <button type="button" className="ev-btn ev-btn--ghost" onClick={onClose}>Cancelar</button>
          <button type="submit" className="ev-btn ev-btn--primary" disabled={preview.length === 0}>
            Importar {preview.length > 0 ? `(${preview.length})` : ''}
          </button>
        </div>
      </form>
    </EventModalShell>
  );
}

/* ────────────────────── Table Config Modal ───────────────────────── */

export function TableConfigModal({
  initial,
  onSave,
  onDelete,
  onClose,
}: {
  initial: EventTableConfig | null;
  onSave: (table: EventTableConfig) => void;
  onDelete?: (id: string) => void;
  onClose: () => void;
}) {
  const [name, setName] = useState(initial?.name ?? '');
  const [capacity, setCapacity] = useState(String(initial?.capacity ?? 8));
  const [shape, setShape] = useState<EventTableShape>(initial?.shape ?? 'round');
  const [zone, setZone] = useState(initial?.zone ?? '');
  const [notes, setNotes] = useState(initial?.notes ?? '');

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    onSave({
      id: initial?.id ?? makeEventItemId('tbl'),
      name: name.trim(),
      capacity: Math.max(1, Math.min(100, Math.round(Number(capacity) || 8))),
      shape,
      zone: zone.trim() || undefined,
      notes: notes.trim() || undefined,
    });
  };

  return (
    <EventModalShell title={initial ? 'Editar mesa' : 'Nova mesa'} onClose={onClose}>
      <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div className="ev-form-grid">
          <div className="ev-field ev-field--full">
            <label className="ev-field-label" htmlFor="ev-tbl-name">Nome da mesa</label>
            <input
              id="ev-tbl-name"
              className="ev-input"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Ex.: Mesa 01, Família da Noiva"
              autoFocus
              required
            />
          </div>
          <div className="ev-field">
            <label className="ev-field-label" htmlFor="ev-tbl-cap">Capacidade</label>
            <input
              id="ev-tbl-cap"
              type="number"
              min="1"
              max="100"
              className="ev-input"
              value={capacity}
              onChange={(e) => setCapacity(e.target.value)}
            />
          </div>
          <div className="ev-field">
            <label className="ev-field-label" htmlFor="ev-tbl-shape">Formato</label>
            <select
              id="ev-tbl-shape"
              className="ev-select"
              value={shape}
              onChange={(e) => setShape(e.target.value as EventTableShape)}
            >
              <option value="round">Redonda</option>
              <option value="rect">Retangular</option>
              <option value="imperial">Imperial (longa)</option>
            </select>
          </div>
          <div className="ev-field ev-field--full">
            <label className="ev-field-label" htmlFor="ev-tbl-zone">Setor / área (opcional)</label>
            <input
              id="ev-tbl-zone"
              className="ev-input"
              value={zone}
              onChange={(e) => setZone(e.target.value)}
              placeholder="Ex.: Próximo ao altar, Jardim, Pista"
            />
          </div>
          <div className="ev-field ev-field--full">
            <label className="ev-field-label" htmlFor="ev-tbl-notes">Observações</label>
            <textarea
              id="ev-tbl-notes"
              className="ev-textarea"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
          </div>
        </div>
        <div className="ev-modal-foot" style={{ justifyContent: initial && onDelete ? 'space-between' : 'flex-end' }}>
          {initial && onDelete && (
            <button type="button" className="ev-btn ev-btn--danger" onClick={() => onDelete(initial.id)}>
              <TrashIcon size={14} />
              <span>Excluir</span>
            </button>
          )}
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="ev-btn ev-btn--ghost" onClick={onClose}>Cancelar</button>
            <button type="submit" className="ev-btn ev-btn--primary">Salvar mesa</button>
          </div>
        </div>
      </form>
    </EventModalShell>
  );
}

/* ────────────────────── Contribution Modal ───────────────────────── */

export function ContributionModal({
  payers = [],
  onSave,
  onClose,
}: {
  payers?: readonly string[];
  onSave: (contribution: EventContribution) => void;
  onClose: () => void;
}) {
  const [label, setLabel] = useState('');
  const [contributor, setContributor] = useState(payers[0] ?? '');
  const [date, setDate] = useState(getLocalTodayIso());
  const [amount, setAmount] = useState('');
  const [received, setReceived] = useState(true);
  const [notes, setNotes] = useState('');

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const amountCents = parseMoneyInputToCents(amount);
    if (!label.trim() || amountCents <= 0) return;
    onSave({
      id: makeEventItemId('ctr'),
      label: label.trim(),
      contributor: contributor.trim() || 'Fundo do casal',
      date: date || getLocalTodayIso(),
      amountCents,
      received,
      notes: notes.trim() || undefined,
    });
  };

  return (
    <EventModalShell title="Novo aporte / entrada" onClose={onClose}>
      <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div className="ev-form-grid">
          <div className="ev-field ev-field--full">
            <label className="ev-field-label" htmlFor="ev-ctr-label">Descrição</label>
            <input
              id="ev-ctr-label"
              className="ev-input"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="Ex.: Ajuda dos pais, Depósito mensal, Presente em dinheiro"
              autoFocus
              required
            />
          </div>
          <div className="ev-field">
            <label className="ev-field-label" htmlFor="ev-ctr-who">Quem contribuiu</label>
            <input
              id="ev-ctr-who"
              list="ev-ctr-payers"
              className="ev-input"
              value={contributor}
              onChange={(e) => setContributor(e.target.value)}
              placeholder="Ex.: Pais da noiva, Noivo"
            />
            <datalist id="ev-ctr-payers">
              {payers.map((p) => (
                <option key={p} value={p} />
              ))}
            </datalist>
          </div>
          <div className="ev-field">
            <label className="ev-field-label" htmlFor="ev-ctr-amount">Valor</label>
            <input
              id="ev-ctr-amount"
              className="ev-input"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="0,00"
              required
            />
          </div>
          <div className="ev-field">
            <label className="ev-field-label" htmlFor="ev-ctr-date">Data</label>
            <input
              id="ev-ctr-date"
              type="date"
              className="ev-input"
              value={date}
              onChange={(e) => setDate(e.target.value)}
            />
          </div>
          <div className="ev-field" style={{ justifyContent: 'flex-end' }}>
            <label className="ev-field-label" style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer', minHeight: 34 }}>
              <input type="checkbox" checked={received} onChange={(e) => setReceived(e.target.checked)} />
              <span>Já recebido</span>
            </label>
          </div>
          <div className="ev-field ev-field--full">
            <label className="ev-field-label" htmlFor="ev-ctr-notes">Observações</label>
            <textarea
              id="ev-ctr-notes"
              className="ev-textarea"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
          </div>
        </div>
        <div className="ev-modal-foot">
          <button type="button" className="ev-btn ev-btn--ghost" onClick={onClose}>Cancelar</button>
          <button type="submit" className="ev-btn ev-btn--primary">Salvar aporte</button>
        </div>
      </form>
    </EventModalShell>
  );
}
