import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useModalStage } from '../ModalPresence';
import {
  EVENT_CATEGORIES,
  EVENT_PHASES,
  GUEST_GROUPS,
  VENDOR_STATUS_LIST,
  formatEventDatePt,
  getLocalTodayIso,
  makeEventItemId,
  sanitizeEventUrl,
  type EventAttachment,
  type EventCategoryId,
  type EventContribution,
  type EventDateItem,
  type EventGuest,
  type EventMilestone,
  type EventMilestonePhase,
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
  SCHEDULE_TRACK_META,
  parseBulkGuestsText,
} from '../../lib/eventsAnalytics';
import { replanPayments } from '../../lib/eventFinances';
import {
  formatCentsForInput,
  formatMoney,
  parseMoneyInputToCents,
  type CurrencyCode,
} from '../../lib/finances';
import { downloadMediaSrc, saveMediaFile } from '../../lib/mediaStore';
import { plural } from '../../lib/plural';
import { ChevronDownIcon, CloseIcon, PlusIcon, TrashIcon, UploadIcon } from '../Icons';
import { EventCheck, EventRow } from './EventsParts';

/* ────────────────────── Shared Modal Shell ──────────────────────── */

export function EventModalShell({
  title,
  wide = false,
  className,
  onClose,
  children,
}: {
  title: string;
  wide?: boolean;
  className?: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const stage = useModalStage();
  const boxRef = useRef<HTMLDivElement>(null);
  // Where no field takes the focus by itself (on a phone it would call the keyboard), the window does.
  useEffect(() => {
    const box = boxRef.current;
    if (box && !box.contains(document.activeElement)) box.focus();
  }, []);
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
      data-motion={stage}
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={boxRef}
        tabIndex={-1}
        className={`ev-modal${wide ? ' ev-modal--wide' : ''}${className ? ` ${className}` : ''}`}
        data-motion={stage}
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

function EventField({ label, id, full = false, children }: { label: string; id: string; full?: boolean; children: ReactNode }) {
  return (
    <div className={`ev-field${full ? ' ev-field--full' : ''}`}>
      <label className="ev-field-label" htmlFor={id}>{label}</label>
      {children}
    </div>
  );
}

/** Fields that few need at first, folded under a line that tells what is in them. */
function EventGroup({ title, hint, open = false, children }: { title: string; hint: string; open?: boolean; children: ReactNode }) {
  return (
    <details className="ev-group" open={open}>
      <summary>
        <span>{title}</span>
        <span>{hint}</span>
        <ChevronDownIcon size={14} />
      </summary>
      <div className="ev-group-body">{children}</div>
    </details>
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
  const [addingPayment, setAddingPayment] = useState(false);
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

  // Saving also keeps what is typed in the two forms below and was not added yet. Adding it when
  // the field loses the focus would move the window under the very click that takes the focus.
  const withTypedDeliverable = () => {
    const text = newDeliverable.trim();
    return text ? [...deliverables, { id: makeEventItemId('dlv'), text, done: false }] : deliverables;
  };

  const withTypedPayment = () => {
    const amountCents = addingPayment ? parseMoneyInputToCents(newPayAmount) : 0;
    if (amountCents <= 0) return payments;
    return [
      ...payments,
      {
        id: makeEventItemId('pay'),
        label: newPayLabel.trim() || `Pagamento ${payments.length + 1}`,
        dueDate: newPayDate || getLocalTodayIso(),
        amountCents,
        paid: false,
        method: newPayMethod.trim() || undefined,
        paidBy: newPayBy.trim() || undefined,
      },
    ];
  };

  const handleAddDeliverable = () => {
    setDeliverables(withTypedDeliverable());
    setNewDeliverable('');
  };

  const handleAddManualPayment = () => {
    const next = withTypedPayment();
    if (next === payments) return;
    setPayments(next);
    setNewPayLabel('');
    setNewPayAmount('');
    setAddingPayment(false);
  };

  const handleGenerateInstallments = () => {
    const unitCents = parseMoneyInputToCents(unitPrice);
    const computedFromUnit = pricingModel === 'per_guest' && unitCents > 0 ? unitCents * Math.max(1, expectedGuests) : 0;
    const total = computedFromUnit || parseMoneyInputToCents(contracted) || parseMoneyInputToCents(quoted);
    if (total <= 0) {
      onNotify?.('Informe o valor orçado ou contratado antes de gerar parcelas.');
      return;
    }
    const downPaymentCents = parseMoneyInputToCents(genDown);
    const installmentsCount = Math.max(1, Math.min(60, Math.round(Number(genCount) || 1)));
    const plan = replanPayments(payments, {
      totalCents: total,
      downPaymentCents,
      downPaymentDate: genStart || getLocalTodayIso(),
      installmentsCount,
      firstInstallmentDate: genStart || getLocalTodayIso(),
      method: genMethod.trim() || undefined,
    }).map((p) => (genPaidBy.trim() && !p.paid ? { ...p, paidBy: genPaidBy.trim() } : p));
    const open = plan.filter((p) => !p.paid);
    if (open.length === 0) {
      onNotify?.('O que já foi pago cobre o valor inteiro: não há o que parcelar.');
      return;
    }
    setPayments(plan);
    const openCents = open.reduce((sum, p) => sum + p.amountCents, 0);
    onNotify?.(`${plural(open.length, 'parcela gerada', 'parcelas geradas')} somando ${formatMoney(openCents, currency)}.`);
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
        onNotify?.(`${plural(added.length, 'anexo salvo', 'anexos salvos')}.`);
      }
    } catch {
      onNotify?.('Não foi possível salvar o anexo.');
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const handleOpenAttachment = async (att: EventAttachment) => {
    try {
      await downloadMediaSrc(`media:${att.mediaId}`, att.name);
    } catch {
      onNotify?.('Arquivo indisponível neste dispositivo. Sincronize com o Google Drive.');
    }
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
    const included = withTypedDeliverable();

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
      deliverables: included.length > 0 ? included : undefined,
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
      payments: withTypedPayment(),
    });
  };

  const paidCount = payments.filter((p) => p.paid).length;
  const doneCount = deliverables.filter((d) => d.done).length;
  const unitCents = parseMoneyInputToCents(unitPrice);
  const signed = initial?.status === 'contratado' || initial?.status === 'pago';

  return (
    <EventModalShell title={initial ? 'Editar fornecedor' : 'Novo fornecedor'} wide onClose={onClose}>
      <form onSubmit={handleSubmit} className="ev-stack">
        <div className="ev-form-grid">
          <EventField label="O que é" id="ev-vnd-item">
            <input
              id="ev-vnd-item"
              className="ev-input"
              value={itemName}
              onChange={(e) => setItemName(e.target.value)}
              placeholder="Ex.: Fotógrafo, buffet, bolo"
              autoFocus
              required
            />
          </EventField>
          <EventField label="Fornecedor" id="ev-vnd-name">
            <input
              id="ev-vnd-name"
              className="ev-input"
              value={vendorName}
              onChange={(e) => setVendorName(e.target.value)}
              placeholder="Ex.: Studio Luz"
              required
            />
          </EventField>
          <EventField label="Categoria" id="ev-vnd-cat">
            <select id="ev-vnd-cat" className="ev-select" value={category} onChange={(e) => setCategory(e.target.value as EventCategoryId)}>
              {EVENT_CATEGORIES.map((c) => (
                <option key={c.id} value={c.id}>{c.label}</option>
              ))}
            </select>
          </EventField>
          <EventField label="Status" id="ev-vnd-status">
            <select id="ev-vnd-status" className="ev-select" value={status} onChange={(e) => setStatus(e.target.value as VendorStatus)}>
              {VENDOR_STATUS_LIST.map((s) => (
                <option key={s.id} value={s.id}>{s.label}</option>
              ))}
            </select>
          </EventField>
          <EventField label="Valor orçado" id="ev-vnd-quoted">
            <input
              id="ev-vnd-quoted"
              className="ev-input"
              inputMode="decimal"
              value={quoted}
              onChange={(e) => setQuoted(e.target.value)}
              placeholder={pricingModel === 'per_guest' ? 'Calculado por pessoa' : '0,00'}
            />
          </EventField>
          <EventField label="Valor contratado" id="ev-vnd-contracted">
            <input
              id="ev-vnd-contracted"
              className="ev-input"
              inputMode="decimal"
              value={contracted}
              onChange={(e) => setContracted(e.target.value)}
              placeholder="Igual ao orçado se fechar"
            />
          </EventField>
          <label className="ev-switch-row">
            <input
              type="checkbox"
              checked={pricingModel === 'per_guest'}
              onChange={(e) => setPricingModel(e.target.checked ? 'per_guest' : 'fixed')}
            />
            <span>Cobra por convidado</span>
          </label>
          {pricingModel === 'per_guest' && (
            <EventField label="Valor por pessoa" id="ev-vnd-unit">
              <input
                id="ev-vnd-unit"
                className="ev-input"
                inputMode="decimal"
                value={unitPrice}
                onChange={(e) => setUnitPrice(e.target.value)}
                placeholder="Ex.: 220,00"
              />
              {unitCents > 0 && (
                <span className="ev-kpi-sub">
                  {formatMoney(unitCents * Math.max(1, expectedGuests), currency)} para {plural(expectedGuests, 'convidado', 'convidados')}
                </span>
              )}
            </EventField>
          )}
        </div>

        <div className="ev-groups">
          <EventGroup
            title="Parcelas"
            hint={payments.length > 0 ? `${paidCount} de ${payments.length} pagas` : 'Nenhuma ainda'}
            open={signed || payments.length > 0}
          >
            <datalist id="ev-payers-list">
              {payers.map((p) => (
                <option key={p} value={p} />
              ))}
            </datalist>

            {payments.length > 0 && (
              <ul className="ev-list">
                {payments.map((p) => (
                  <EventRow
                    key={p.id}
                    name={p.label}
                    done={p.paid}
                    check={
                      <EventCheck
                        done={p.paid}
                        label={p.paid ? `Desmarcar ${p.label}` : `Marcar ${p.label} como pago`}
                        onToggle={() =>
                          setPayments((prev) =>
                            prev.map((row) =>
                              row.id === p.id
                                ? { ...row, paid: !row.paid, paidDate: !row.paid ? getLocalTodayIso() : undefined }
                                : row,
                            ),
                          )
                        }
                      />
                    }
                    title={p.label}
                    meta={
                      <>
                        <span>{formatEventDatePt(p.dueDate)}</span>
                        {p.method && <span>{p.method}</span>}
                        {p.paidBy && <span>{p.paidBy}</span>}
                      </>
                    }
                    side={<strong>{formatMoney(p.amountCents, currency)}</strong>}
                    onDelete={() => setPayments((prev) => prev.filter((row) => row.id !== p.id))}
                  />
                ))}
              </ul>
            )}

            <div className="ev-form-grid ev-form-grid--three">
              <EventField label="Entrada (opcional)" id="ev-gen-down">
                <input id="ev-gen-down" className="ev-input" inputMode="decimal" value={genDown} onChange={(e) => setGenDown(e.target.value)} placeholder="0,00" />
              </EventField>
              <EventField label="Nº de parcelas" id="ev-gen-count">
                <input id="ev-gen-count" type="number" min="1" max="60" className="ev-input" value={genCount} onChange={(e) => setGenCount(e.target.value)} />
              </EventField>
              <EventField label="1º vencimento" id="ev-gen-start">
                <input id="ev-gen-start" type="date" className="ev-input" value={genStart} onChange={(e) => setGenStart(e.target.value)} />
              </EventField>
              <EventField label="Forma de pagamento" id="ev-gen-method">
                <input id="ev-gen-method" className="ev-input" value={genMethod} onChange={(e) => setGenMethod(e.target.value)} placeholder="Pix, cartão, boleto" />
              </EventField>
              <EventField label="Quem paga" id="ev-gen-paidby">
                <input id="ev-gen-paidby" list="ev-payers-list" className="ev-input" value={genPaidBy} onChange={(e) => setGenPaidBy(e.target.value)} placeholder="Opcional" />
              </EventField>
            </div>
            <div className="ev-section-foot">
              <button type="button" className="ev-btn" onClick={handleGenerateInstallments}>
                Gerar parcelas automaticamente
              </button>
              {!addingPayment && (
                <button type="button" className="ev-link-action" onClick={() => setAddingPayment(true)}>
                  <PlusIcon size={14} />
                  Uma parcela avulsa
                </button>
              )}
            </div>

            {addingPayment && (
              <div className="ev-form-grid ev-form-grid--three">
                <EventField label="Descrição" id="ev-pay-label">
                  <input id="ev-pay-label" className="ev-input" value={newPayLabel} onChange={(e) => setNewPayLabel(e.target.value)} placeholder="Ex.: Sinal" autoFocus />
                </EventField>
                <EventField label="Valor" id="ev-pay-amount">
                  <input id="ev-pay-amount" className="ev-input" inputMode="decimal" value={newPayAmount} onChange={(e) => setNewPayAmount(e.target.value)} placeholder="0,00" />
                </EventField>
                <EventField label="Vencimento" id="ev-pay-date">
                  <input id="ev-pay-date" type="date" className="ev-input" value={newPayDate} onChange={(e) => setNewPayDate(e.target.value)} />
                </EventField>
                <EventField label="Forma" id="ev-pay-method">
                  <input id="ev-pay-method" className="ev-input" value={newPayMethod} onChange={(e) => setNewPayMethod(e.target.value)} placeholder="Opcional" />
                </EventField>
                <EventField label="Quem paga" id="ev-pay-by">
                  <input id="ev-pay-by" list="ev-payers-list" className="ev-input" value={newPayBy} onChange={(e) => setNewPayBy(e.target.value)} placeholder="Opcional" />
                </EventField>
                <div className="ev-field ev-field--end">
                  <button type="button" className="ev-btn" disabled={parseMoneyInputToCents(newPayAmount) <= 0} onClick={handleAddManualPayment}>
                    Adicionar parcela
                  </button>
                </div>
              </div>
            )}
          </EventGroup>

          <EventGroup title="Contato" hint={contactName.trim() || phone.trim() || 'Telefone, site, endereço'}>
            <div className="ev-form-grid">
              <EventField label="Pessoa de contato" id="ev-vnd-contact">
                <input id="ev-vnd-contact" className="ev-input" value={contactName} onChange={(e) => setContactName(e.target.value)} />
              </EventField>
              <EventField label="WhatsApp" id="ev-vnd-phone">
                <input id="ev-vnd-phone" type="tel" className="ev-input" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="(11) 99999-9999" />
              </EventField>
              <EventField label="Instagram" id="ev-vnd-ig">
                <input id="ev-vnd-ig" className="ev-input" value={instagram} onChange={(e) => setInstagram(e.target.value)} placeholder="@fornecedor" />
              </EventField>
              <EventField label="Site" id="ev-vnd-site">
                <input id="ev-vnd-site" className="ev-input" inputMode="url" value={website} onChange={(e) => setWebsite(e.target.value)} placeholder="https://" />
              </EventField>
              <EventField label="E-mail" id="ev-vnd-email">
                <input id="ev-vnd-email" type="email" className="ev-input" value={email} onChange={(e) => setEmail(e.target.value)} />
              </EventField>
              <EventField label="Endereço" id="ev-vnd-addr">
                <input id="ev-vnd-addr" className="ev-input" value={address} onChange={(e) => setAddress(e.target.value)} />
              </EventField>
            </div>
          </EventGroup>

          <EventGroup
            title="Contrato e anexos"
            hint={
              contractSigned
                ? 'Assinado'
                : attachments.length > 0
                  ? plural(attachments.length, 'anexo', 'anexos')
                  : 'Data, Pix, arquivos'
            }
          >
            <div className="ev-form-grid">
              <EventField label="Data do contrato" id="ev-vnd-cdate">
                <input id="ev-vnd-cdate" type="date" className="ev-input" value={contractDate} onChange={(e) => setContractDate(e.target.value)} />
              </EventField>
              <EventField label="Chave Pix" id="ev-vnd-pix">
                <input id="ev-vnd-pix" className="ev-input" value={pixKey} onChange={(e) => setPixKey(e.target.value)} placeholder="CNPJ, e-mail, telefone ou aleatória" />
              </EventField>
              <label className="ev-switch-row ev-field--full">
                <input type="checkbox" checked={contractSigned} onChange={(e) => setContractSigned(e.target.checked)} />
                <span>Contrato assinado</span>
              </label>
            </div>
            {attachments.length > 0 && (
              <ul className="ev-list">
                {attachments.map((att) => (
                  <EventRow
                    key={att.mediaId}
                    name={att.name}
                    title={att.name}
                    onOpen={() => void handleOpenAttachment(att)}
                    onDelete={() => setAttachments((prev) => prev.filter((a) => a.mediaId !== att.mediaId))}
                  />
                ))}
              </ul>
            )}
            <input ref={fileRef} type="file" multiple hidden onChange={(e) => void handleUploadFile(e.target.files)} />
            <div className="ev-section-foot">
              <button type="button" className="ev-btn" disabled={uploading} onClick={() => fileRef.current?.click()}>
                <UploadIcon size={14} />
                <span>{uploading ? 'Salvando…' : 'Anexar arquivo'}</span>
              </button>
              <span className="ev-kpi-sub">Contratos e orçamentos vão junto para o seu Drive.</span>
            </div>
          </EventGroup>

          <EventGroup title="Entregas" hint={deliverables.length > 0 ? `${doneCount} de ${deliverables.length}` : 'O que está incluído'}>
            {deliverables.length > 0 && (
              <ul className="ev-list">
                {deliverables.map((d) => (
                  <EventRow
                    key={d.id}
                    name={d.text}
                    done={d.done}
                    check={
                      <EventCheck
                        done={d.done}
                        label={d.done ? `Reabrir ${d.text}` : `Concluir ${d.text}`}
                        onToggle={() =>
                          setDeliverables((prev) => prev.map((row) => (row.id === d.id ? { ...row, done: !row.done } : row)))
                        }
                      />
                    }
                    title={d.text}
                    onDelete={() => setDeliverables((prev) => prev.filter((row) => row.id !== d.id))}
                  />
                ))}
              </ul>
            )}
            <label className="ev-add-line">
              <PlusIcon size={14} />
              <input
                aria-label="Nova entrega"
                placeholder="Nova entrega, como “Álbum impresso 30x30”"
                value={newDeliverable}
                onChange={(e) => setNewDeliverable(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddDeliverable();
                  }
                }}
              />
            </label>
          </EventGroup>

          <EventGroup title="Avaliação e notas" hint={rating ? `Nota ${rating} de 5` : 'Nota, prós e ressalvas'}>
            <div className="ev-form-grid">
              <EventField label="Nota" id="ev-vnd-rating" full>
                <select id="ev-vnd-rating" className="ev-select" value={rating} onChange={(e) => setRating(e.target.value)}>
                  <option value="">Sem nota</option>
                  <option value="5">5, excelente</option>
                  <option value="4">4, muito bom</option>
                  <option value="3">3, bom</option>
                  <option value="2">2, regular</option>
                  <option value="1">1, ruim</option>
                </select>
              </EventField>
              <EventField label="Prós" id="ev-vnd-pros">
                <textarea id="ev-vnd-pros" className="ev-textarea" value={pros} onChange={(e) => setPros(e.target.value)} placeholder="O que chamou atenção" />
              </EventField>
              <EventField label="Ressalvas" id="ev-vnd-cons">
                <textarea id="ev-vnd-cons" className="ev-textarea" value={cons} onChange={(e) => setCons(e.target.value)} placeholder="O que preocupa ou falta perguntar" />
              </EventField>
              <EventField label="Observações" id="ev-vnd-notes" full>
                <textarea id="ev-vnd-notes" className="ev-textarea" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Escopo, horas contratadas, o que combinaram" />
              </EventField>
            </div>
          </EventGroup>
        </div>

        <div className="ev-modal-foot">
          {initial && onDelete && (
            <button type="button" className="ev-btn ev-btn--danger" onClick={() => onDelete(initial.id)}>
              <TrashIcon size={14} />
              <span>Excluir</span>
            </button>
          )}
          <button type="button" className="ev-btn ev-btn--ghost" onClick={onClose}>
            Cancelar
          </button>
          <button type="submit" className="ev-btn ev-btn--primary">
            Salvar fornecedor
          </button>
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
    <EventModalShell title={initial ? 'Editar tarefa' : 'Nova tarefa'} onClose={onClose}>
      <form onSubmit={handleSubmit} className="ev-stack">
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
        <div className="ev-modal-foot">
          {initial && onDelete && (
            <button type="button" className="ev-btn ev-btn--danger" onClick={() => onDelete(initial.id)}>
              <TrashIcon size={14} />
              <span>Excluir</span>
            </button>
          )}
          <button type="button" className="ev-btn ev-btn--ghost" onClick={onClose}>Cancelar</button>
          <button type="submit" className="ev-btn ev-btn--primary">Salvar</button>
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
      <form onSubmit={handleSubmit} className="ev-stack">
        <div className="ev-form-grid">
          <div className="ev-field ev-field--full">
            <label className="ev-field-label" htmlFor="ev-dt-title">O que é</label>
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
            <label className="ev-field-label" htmlFor="ev-dt-vendor">Fornecedor</label>
            <select
              id="ev-dt-vendor"
              className="ev-select"
              value={vendorId}
              onChange={(e) => setVendorId(e.target.value)}
            >
              <option value="">Nenhum</option>
              {vendors.filter((v) => v.status !== 'descartado').map((v) => (
                <option key={v.id} value={v.id}>{v.itemName}, {v.vendorName}</option>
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
        <div className="ev-modal-foot">
          {initial && onDelete && (
            <button type="button" className="ev-btn ev-btn--danger" onClick={() => onDelete(initial.id)}>
              <TrashIcon size={14} />
              <span>Excluir</span>
            </button>
          )}
          <button type="button" className="ev-btn ev-btn--ghost" onClick={onClose}>Cancelar</button>
          <button type="submit" className="ev-btn ev-btn--primary">Salvar</button>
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
    <EventModalShell title={initial ? 'Editar bloco do roteiro' : 'Novo bloco do roteiro'} onClose={onClose}>
      <form onSubmit={handleSubmit} className="ev-stack">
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
            <label className="ev-field-label" htmlFor="ev-sch-music">Música</label>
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
            <label className="ev-field-label" htmlFor="ev-sch-vendor">Fornecedor</label>
            <select
              id="ev-sch-vendor"
              className="ev-select"
              value={vendorId}
              onChange={(e) => setVendorId(e.target.value)}
            >
              <option value="">Nenhum</option>
              {vendors.filter((v) => v.status !== 'descartado').map((v) => (
                <option key={v.id} value={v.id}>{v.itemName}, {v.vendorName}</option>
              ))}
            </select>
          </div>
          <div className="ev-field ev-field--full">
            <label className="ev-field-label" htmlFor="ev-sch-notes">Observações</label>
            <textarea
              id="ev-sch-notes"
              className="ev-textarea"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
          </div>
        </div>
        <div className="ev-modal-foot">
          {initial && onDelete && (
            <button type="button" className="ev-btn ev-btn--danger" onClick={() => onDelete(initial.id)}>
              <TrashIcon size={14} />
              <span>Excluir</span>
            </button>
          )}
          <button type="button" className="ev-btn ev-btn--ghost" onClick={onClose}>Cancelar</button>
          <button type="submit" className="ev-btn ev-btn--primary">Salvar</button>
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
    <EventModalShell title={initial ? 'Editar convidado' : 'Novo convidado'} onClose={onClose}>
      <form onSubmit={handleSubmit} className="ev-stack">
        <datalist id="ev-tables-datalist">
          {tableNames.map((tn) => (
            <option key={tn} value={tn} />
          ))}
        </datalist>
        <div className="ev-form-grid">
          <div className="ev-field ev-field--full">
            <label className="ev-field-label" htmlFor="ev-gst-name">Nome ou família</label>
            <input
              id="ev-gst-name"
              className="ev-input"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Ex.: Mariana e João Silva"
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
            <label className="ev-field-label" htmlFor="ev-gst-rsvp">Resposta</label>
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
            <label className="ev-field-label" htmlFor="ev-gst-kids">Crianças</label>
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
            <label className="ev-field-label" htmlFor="ev-gst-babies">Bebês de colo</label>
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
            <label className="ev-field-label" htmlFor="ev-gst-phone">WhatsApp</label>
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
            <label className="ev-field-label" htmlFor="ev-gst-gift">Presente recebido</label>
            <input
              id="ev-gst-gift"
              className="ev-input"
              value={giftReceived}
              onChange={(e) => setGiftReceived(e.target.value)}
              placeholder="Ex.: Cafeteira, Cota lua de mel R$ 500"
            />
          </div>
          <div className="ev-field--full ev-check-line">
            <label className="ev-switch-row">
              <input type="checkbox" checked={saveTheDateSent} onChange={(e) => setSaveTheDateSent(e.target.checked)} />
              <span>Save-the-date enviado</span>
            </label>
            <label className="ev-switch-row">
              <input type="checkbox" checked={inviteSent} onChange={(e) => setInviteSent(e.target.checked)} />
              <span>Convite enviado</span>
            </label>
            <label className="ev-switch-row">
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
        <div className="ev-modal-foot">
          {initial && onDelete && (
            <button type="button" className="ev-btn ev-btn--danger" onClick={() => onDelete(initial.id)}>
              <TrashIcon size={14} />
              <span>Excluir</span>
            </button>
          )}
          <button type="button" className="ev-btn ev-btn--ghost" onClick={onClose}>Cancelar</button>
          <button type="submit" className="ev-btn ev-btn--primary">Salvar</button>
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
      <form onSubmit={handleSubmit} className="ev-stack">
        <p className="ev-field-hint">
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
            <strong className="ev-field-label">
              {plural(preview.length, 'convite', 'convites')} para {plural(totalPeople, 'pessoa', 'pessoas')}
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
      <form onSubmit={handleSubmit} className="ev-stack">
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
            <label className="ev-field-label" htmlFor="ev-tbl-zone">Onde fica</label>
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
        <div className="ev-modal-foot">
          {initial && onDelete && (
            <button type="button" className="ev-btn ev-btn--danger" onClick={() => onDelete(initial.id)}>
              <TrashIcon size={14} />
              <span>Excluir</span>
            </button>
          )}
          <button type="button" className="ev-btn ev-btn--ghost" onClick={onClose}>Cancelar</button>
          <button type="submit" className="ev-btn ev-btn--primary">Salvar mesa</button>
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
    <EventModalShell title="Novo aporte" onClose={onClose}>
      <form onSubmit={handleSubmit} className="ev-stack">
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
              inputMode="decimal"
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
          <div className="ev-field ev-field--end">
            <label className="ev-switch-row">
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
