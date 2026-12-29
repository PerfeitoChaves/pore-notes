import { useMemo, useState } from 'react';
import {
  EVENT_CATEGORIES,
  VENDOR_STATUS_LIST,
  VENDOR_STATUS_META,
  buildWhatsAppUrl,
  formatEventShortDatePt,
  getEventCategoryMeta,
  getVendorEffectiveCents,
  isVendorContracted,
  normalizeInstagramUrl,
  sanitizeEventUrl,
  type EventAttachment,
  type EventCategoryId,
  type EventData,
  type EventVendor,
  type EventVendorPayment,
  type VendorStatus,
} from '../../lib/events';
import { getEssentialCoverage, groupVendorComparisons } from '../../lib/eventsAnalytics';
import { formatMoney } from '../../lib/finances';
import { getMediaBlobUrl } from '../../lib/mediaStore';
import { EventCategoryBadge, EventCategoryIcon } from './EventIcons';
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  CheckIcon,
  CopyIcon,
  DownloadIcon,
  EditIcon,
  PlusIcon,
  TrashIcon,
} from '../Icons';

type VendorViewMode = 'grouped' | 'funnel' | 'compare';

const FUNNEL_COLUMNS: readonly { id: VendorStatus; label: string }[] = [
  { id: 'pesquisando', label: 'Pesquisando' },
  { id: 'orcado', label: 'Orçado' },
  { id: 'negociando', label: 'Negociando' },
  { id: 'contratado', label: 'Contratado' },
  { id: 'pago', label: 'Quitado' },
];

export function EventsVendorsTab({
  data,
  todayIso,
  readOnly,
  initialCategory = 'all',
  onClearInitialCategory,
  onAddVendor,
  onEditVendor,
  onDeleteVendor,
  onChangeVendorStatus,
  onCloseContract,
  onDiscardCompetitors,
  onToggleDeliverable,
  onTogglePaymentPaid,
  onSyncPaymentToFinances,
  onNotify,
}: {
  data: EventData;
  todayIso: string;
  readOnly: boolean;
  initialCategory?: EventCategoryId | 'all';
  onClearInitialCategory?: () => void;
  onAddVendor: (category?: EventCategoryId, defaultItemName?: string) => void;
  onEditVendor: (vendor: EventVendor) => void;
  onDeleteVendor: (id: string) => void;
  onChangeVendorStatus: (vendorId: string, status: VendorStatus) => void;
  onCloseContract: (vendor: EventVendor) => void;
  onDiscardCompetitors: (itemName: string, keepVendorId: string) => void;
  onToggleDeliverable: (vendorId: string, deliverableId: string) => void;
  onTogglePaymentPaid: (vendorId: string, paymentId: string) => void;
  onSyncPaymentToFinances: (vendor: EventVendor, payment: EventVendorPayment) => void;
  onNotify?: (msg: string) => void;
}) {
  const [search, setSearch] = useState('');
  const [catFilter, setCatFilter] = useState<EventCategoryId | 'all'>(initialCategory);
  const [statusFilter, setStatusFilter] = useState<VendorStatus | 'all'>('all');
  const [viewMode, setViewMode] = useState<VendorViewMode>('grouped');
  const [showCoverage, setShowCoverage] = useState(data.preset === 'wedding');
  const [expandedPayments, setExpandedPayments] = useState<Record<string, boolean>>({});
  const [pendingDiscardOffer, setPendingDiscardOffer] = useState<{
    itemName: string;
    keepVendorId: string;
    count: number;
  } | null>(null);

  const activeCategory = initialCategory !== 'all' ? initialCategory : catFilter;

  const setCategory = (cat: EventCategoryId | 'all') => {
    setCatFilter(cat);
    if (initialCategory !== 'all') onClearInitialCategory?.();
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLocaleLowerCase('pt-BR');
    return data.vendors.filter((v) => {
      if (activeCategory !== 'all' && v.category !== activeCategory) return false;
      if (statusFilter !== 'all' && v.status !== statusFilter) return false;
      if (!q) return true;
      const hay = `${v.itemName} ${v.vendorName} ${v.contactName ?? ''} ${v.notes ?? ''} ${v.pros ?? ''} ${v.cons ?? ''}`.toLocaleLowerCase('pt-BR');
      return hay.includes(q);
    });
  }, [data.vendors, activeCategory, statusFilter, search]);

  const groupedByCategory = useMemo(() => {
    const map = new Map<EventCategoryId, EventVendor[]>();
    for (const v of filtered) {
      const list = map.get(v.category) ?? [];
      list.push(v);
      map.set(v.category, list);
    }
    return EVENT_CATEGORIES.filter((c) => map.has(c.id)).map((meta) => ({
      meta,
      items: map.get(meta.id)!.sort((a, b) => a.itemName.localeCompare(b.itemName, 'pt-BR') || a.vendorName.localeCompare(b.vendorName, 'pt-BR')),
    }));
  }, [filtered]);

  const comparisonGroups = useMemo(
    () => groupVendorComparisons(filtered, data.expectedGuests || 100),
    [filtered, data.expectedGuests],
  );

  const coverage = useMemo(
    () => (data.preset === 'wedding' ? getEssentialCoverage(data) : []),
    [data],
  );
  const missingCoverage = coverage.filter((c) => !c.contracted);

  const handleCloseClick = (vendor: EventVendor) => {
    onCloseContract(vendor);
    const competitors = data.vendors.filter(
      (other) =>
        other.id !== vendor.id &&
        other.itemName.trim().toLocaleLowerCase('pt-BR') === vendor.itemName.trim().toLocaleLowerCase('pt-BR') &&
        !isVendorContracted(other) &&
        other.status !== 'descartado',
    );
    if (competitors.length > 0) {
      setPendingDiscardOffer({
        itemName: vendor.itemName,
        keepVendorId: vendor.id,
        count: competitors.length,
      });
    }
  };

  const handleDownloadAttachment = async (att: EventAttachment) => {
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

  const handleCopyPix = async (pixKey: string, vendorName: string) => {
    try {
      await navigator.clipboard.writeText(pixKey);
      onNotify?.(`Chave Pix de ${vendorName} copiada!`);
    } catch {
      onNotify?.('Não foi possível copiar a chave Pix.');
    }
  };

  const renderCard = (vendor: EventVendor) => {
    const contracted = isVendorContracted(vendor);
    const effective = getVendorEffectiveCents(vendor);
    const paidSum = vendor.payments.filter((p) => p.paid).reduce((acc, p) => acc + p.amountCents, 0);
    const paidPct = effective > 0 ? Math.min(100, Math.round((paidSum / effective) * 100)) : 0;
    const waUrl = buildWhatsAppUrl(vendor.phone);
    const igUrl = normalizeInstagramUrl(vendor.instagram);
    const webUrl = sanitizeEventUrl(vendor.website);
    const showPay = expandedPayments[vendor.id] ?? (contracted && vendor.payments.length > 0);
    const catMeta = getEventCategoryMeta(vendor.category);
    const deliverables = vendor.deliverables ?? [];
    const dlvDone = deliverables.filter((d) => d.done).length;

    return (
      <article
        key={vendor.id}
        className={`ev-vendor-card${contracted ? ' is-contracted' : ''}${vendor.status === 'descartado' ? ' is-discarded' : ''}`}
      >
        <div className="ev-vendor-head">
          <div style={{ minWidth: 0 }}>
            <div className="ev-vendor-item">
              {vendor.itemName} · {catMeta.shortLabel}
            </div>
            <div className="ev-vendor-name">{vendor.vendorName}</div>
          </div>
          <span className={`ev-status-pill ev-status-pill--${vendor.status}`}>
            {VENDOR_STATUS_META[vendor.status].label}
          </span>
        </div>

        <div className="ev-vendor-price-row">
          <span className="ev-vendor-price">{formatMoney(effective, data.currency)}</span>
          {vendor.rating ? (
            <span className="ev-stars" aria-label={`Avaliação ${vendor.rating} de 5`}>
              {'★'.repeat(vendor.rating)}{'☆'.repeat(5 - vendor.rating)}
            </span>
          ) : null}
        </div>

        <div className="ev-row-meta">
          {contracted && (
            <span className={`ev-badge${vendor.contractSigned ? ' ev-badge--ok' : ' ev-badge--warn'}`}>
              {vendor.contractSigned ? 'Contrato assinado' : 'Contrato pendente'}
            </span>
          )}
          {vendor.pricingModel === 'per_guest' && vendor.unitPriceCents ? (
            <span className="ev-badge ev-badge--info">
              {formatMoney(vendor.unitPriceCents, data.currency)}/convidado
            </span>
          ) : null}
          {vendor.contractDate && <span className="ev-badge">Fechado em {formatEventShortDatePt(vendor.contractDate)}</span>}
        </div>

        {contracted && vendor.quotedCents > 0 && vendor.contractedCents > 0 && vendor.contractedCents !== vendor.quotedCents && (
          <span className="ev-kpi-sub">
            Orçado inicialmente: {formatMoney(vendor.quotedCents, data.currency)}
          </span>
        )}

        {(vendor.pros || vendor.cons) && (
          <div className="ev-vendor-notes-box">
            {vendor.pros && <span><strong>Prós:</strong> {vendor.pros}</span>}
            {vendor.cons && <span><strong>Ressalvas:</strong> {vendor.cons}</span>}
          </div>
        )}

        {deliverables.length > 0 && (
          <div className="ev-deliverables-box">
            <span className="ev-kpi-label">Entregáveis ({dlvDone}/{deliverables.length})</span>
            <ul className="ev-dlv-list">
              {deliverables.map((d) => (
                <li key={d.id}>
                  <button
                    type="button"
                    className={`ev-dlv-item${d.done ? ' is-done' : ''}`}
                    disabled={readOnly}
                    onClick={() => onToggleDeliverable(vendor.id, d.id)}
                  >
                    <span className={`ev-check ev-check--sm${d.done ? ' is-checked' : ''}`}>
                      {d.done && <CheckIcon size={12} />}
                    </span>
                    <span>{d.text}</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}

        {vendor.notes && <span className="ev-row-note">{vendor.notes}</span>}

        {(waUrl || igUrl || webUrl || vendor.email || vendor.pixKey) && (
          <div className="ev-vendor-links">
            {waUrl && (
              <a className="ev-link-pill" href={waUrl} target="_blank" rel="noopener noreferrer">
                WhatsApp
              </a>
            )}
            {igUrl && (
              <a className="ev-link-pill" href={igUrl} target="_blank" rel="noopener noreferrer">
                Instagram
              </a>
            )}
            {webUrl && (
              <a className="ev-link-pill" href={webUrl} target="_blank" rel="noopener noreferrer">
                Site
              </a>
            )}
            {vendor.email && (
              <a className="ev-link-pill" href={`mailto:${vendor.email}`}>
                E-mail
              </a>
            )}
            {vendor.pixKey && (
              <button
                type="button"
                className="ev-link-pill"
                onClick={() => void handleCopyPix(vendor.pixKey!, vendor.vendorName)}
              >
                <CopyIcon size={12} />
                <span>Copiar Pix</span>
              </button>
            )}
          </div>
        )}

        {vendor.attachments && vendor.attachments.length > 0 && (
          <div className="ev-vendor-links">
            {vendor.attachments.map((att) => (
              <button
                key={att.mediaId}
                type="button"
                className="ev-link-pill"
                onClick={() => void handleDownloadAttachment(att)}
              >
                <DownloadIcon size={12} />
                <span>{att.name}</span>
              </button>
            ))}
          </div>
        )}

        {/* Payment Progress Strip */}
        {(contracted || vendor.payments.length > 0) && (
          <div className="ev-payments-strip">
            <div className="ev-cat-top">
              <span className="ev-kpi-sub">
                Pago: <strong style={{ color: 'var(--ev-ok)' }}>{formatMoney(paidSum, data.currency)}</strong>
                {vendor.payments.length > 0 ? ` (${vendor.payments.filter((p) => p.paid).length}/${vendor.payments.length})` : ''}
              </span>
              {vendor.payments.length > 0 && (
                <button
                  type="button"
                  className="ev-btn ev-btn--sm ev-btn--ghost"
                  onClick={() => setExpandedPayments((prev) => ({ ...prev, [vendor.id]: !showPay }))}
                >
                  {showPay ? 'Ocultar parcelas' : 'Ver parcelas'}
                </button>
              )}
            </div>
            {effective > 0 && (
              <div className="ev-progress">
                <div className="ev-progress-fill ev-progress-fill--ok" style={{ width: `${paidPct}%` }} />
              </div>
            )}
            {showPay && vendor.payments.length > 0 && (
              <div className="ev-row-list">
                {vendor.payments.map((p) => {
                  const overdue = !p.paid && p.dueDate < todayIso;
                  const linked = Boolean(p.linkedFinanceItemId);
                  return (
                    <div key={p.id} className="ev-payment-row">
                      <button
                        type="button"
                        className={`ev-check${p.paid ? ' is-checked' : ''}`}
                        disabled={readOnly}
                        aria-label={p.paid ? `Desmarcar ${p.label}` : `Marcar ${p.label} como pago`}
                        onClick={() => onTogglePaymentPaid(vendor.id, p.id)}
                      >
                        {p.paid && <CheckIcon size={12} />}
                      </button>
                      <div className="ev-payment-main">
                        <span style={{ fontWeight: 600 }}>{p.label}</span>
                        <span style={{ fontSize: '0.72rem', color: overdue ? 'var(--ev-danger)' : 'var(--ink-muted)' }}>
                          {overdue ? 'Vencida · ' : ''}
                          {formatEventShortDatePt(p.dueDate)}
                          {p.method ? ` · ${p.method}` : ''}
                          {p.paidBy ? ` · ${p.paidBy}` : ''}
                        </span>
                      </div>
                      <span className="ev-payment-amount">{formatMoney(p.amountCents, data.currency)}</span>
                      {!readOnly && (
                        <button
                          type="button"
                          className={`ev-btn ev-btn--sm${linked ? ' ev-btn--linked' : ''}`}
                          onClick={() => onSyncPaymentToFinances(vendor, p)}
                        >
                          {linked ? 'Em Finanças ✓' : 'Lançar em Finanças'}
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Footer Actions */}
        {!readOnly && (
          <div className="ev-vendor-foot">
            {!contracted && vendor.status !== 'descartado' ? (
              <button
                type="button"
                className="ev-btn ev-btn--sm ev-btn--primary"
                onClick={() => handleCloseClick(vendor)}
              >
                <CheckIcon size={12} />
                <span>Fechar contrato</span>
              </button>
            ) : <span />}
            <div style={{ display: 'flex', gap: 4 }}>
              <button type="button" className="ev-btn ev-btn--sm" onClick={() => onEditVendor(vendor)}>
                <EditIcon size={12} />
                <span>Editar</span>
              </button>
              <button
                type="button"
                className="ev-icon-btn ev-icon-btn--bare ev-icon-btn--danger"
                aria-label={`Excluir ${vendor.vendorName}`}
                onClick={() => onDeleteVendor(vendor.id)}
              >
                <TrashIcon size={14} />
              </button>
            </div>
          </div>
        )}
      </article>
    );
  };

  return (
    <div className="ev-stack">
      <div className="ev-toolbar">
        <input
          type="search"
          className="ev-search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Buscar item, fornecedor ou contato..."
          aria-label="Buscar fornecedores"
        />
        <div className="ev-toolbar-actions">
          <div className="ev-subtabs" role="tablist" aria-label="Modo de visualização">
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === 'grouped'}
              className={`ev-subtab${viewMode === 'grouped' ? ' is-active' : ''}`}
              onClick={() => setViewMode('grouped')}
            >
              Por categoria
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === 'funnel'}
              className={`ev-subtab${viewMode === 'funnel' ? ' is-active' : ''}`}
              onClick={() => setViewMode('funnel')}
            >
              Funil
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === 'compare'}
              className={`ev-subtab${viewMode === 'compare' ? ' is-active' : ''}`}
              onClick={() => setViewMode('compare')}
            >
              Comparador
            </button>
          </div>
          {!readOnly && (
            <button
              type="button"
              className="ev-btn ev-btn--primary"
              onClick={() => onAddVendor(activeCategory === 'all' ? undefined : activeCategory)}
            >
              <PlusIcon size={14} />
              <span>Fornecedor / cotação</span>
            </button>
          )}
        </div>
      </div>

      {/* Category Chips */}
      <div className="ev-chip-row" role="group" aria-label="Filtrar por categoria">
        <button
          type="button"
          className={`ev-chip${activeCategory === 'all' ? ' is-active' : ''}`}
          aria-pressed={activeCategory === 'all'}
          onClick={() => setCategory('all')}
        >
          Todas
        </button>
        {EVENT_CATEGORIES.map((c) => (
          <button
            key={c.id}
            type="button"
            className={`ev-chip${activeCategory === c.id ? ' is-active' : ''}`}
            aria-pressed={activeCategory === c.id}
            onClick={() => setCategory(c.id)}
          >
            <span className="ev-chip-dot" style={{ background: c.color }} />
            <span>{c.shortLabel}</span>
          </button>
        ))}
      </div>

      {/* Status Chips */}
      <div className="ev-chip-row" role="group" aria-label="Filtrar por status">
        <button
          type="button"
          className={`ev-chip${statusFilter === 'all' ? ' is-active' : ''}`}
          aria-pressed={statusFilter === 'all'}
          onClick={() => setStatusFilter('all')}
        >
          Todos os status
        </button>
        {VENDOR_STATUS_LIST.map((s) => (
          <button
            key={s.id}
            type="button"
            className={`ev-chip${statusFilter === s.id ? ' is-active' : ''}`}
            aria-pressed={statusFilter === s.id}
            onClick={() => setStatusFilter(s.id)}
          >
            {s.shortLabel}
          </button>
        ))}
      </div>

      {/* Essential Wedding Coverage Strip */}
      {coverage.length > 0 && missingCoverage.length > 0 && (
        <section className="ev-coverage-drawer">
          <div className="ev-card-head">
            <strong style={{ fontSize: '0.84rem' }}>
              Itens essenciais sem contrato ({missingCoverage.length}/{coverage.length})
            </strong>
            <button
              type="button"
              className="ev-btn ev-btn--sm ev-btn--ghost"
              onClick={() => setShowCoverage((v) => !v)}
            >
              {showCoverage ? 'Recolher' : 'Mostrar'}
            </button>
          </div>
          {showCoverage && (
            <div className="ev-chip-row">
              {missingCoverage.map((c) => (
                <button
                  key={`${c.slot.category}:${c.slot.itemName}`}
                  type="button"
                  className="ev-chip"
                  disabled={readOnly}
                  onClick={() => onAddVendor(c.slot.category, c.slot.itemName)}
                >
                  <EventCategoryIcon category={c.slot.category} size={12} />
                  <span>{c.slot.itemName}</span>
                  <PlusIcon size={12} />
                </button>
              ))}
            </div>
          )}
        </section>
      )}

      {pendingDiscardOffer && (
        <div className="ev-compare-banner" role="status">
          <span>
            Contrato fechado para <strong>{pendingDiscardOffer.itemName}</strong>! Deseja marcar as outras{' '}
            <strong>{pendingDiscardOffer.count}</strong> cotação(ões) como descartadas?
          </span>
          <div style={{ display: 'flex', gap: 6 }}>
            <button
              type="button"
              className="ev-btn ev-btn--sm ev-btn--primary"
              onClick={() => {
                onDiscardCompetitors(pendingDiscardOffer.itemName, pendingDiscardOffer.keepVendorId);
                setPendingDiscardOffer(null);
              }}
            >
              Descartar concorrentes
            </button>
            <button type="button" className="ev-btn ev-btn--sm ev-btn--ghost" onClick={() => setPendingDiscardOffer(null)}>
              Manter
            </button>
          </div>
        </div>
      )}

      {filtered.length === 0 ? (
        <div className="ev-empty">
          <strong>Nenhum fornecedor encontrado.</strong>
          <span>Compare cotações de cada item (fotógrafo, buffet, local, música...) e controle contratos e parcelas aqui.</span>
          {!readOnly && (
            <button
              type="button"
              className="ev-btn ev-btn--primary"
              onClick={() => onAddVendor(activeCategory === 'all' ? undefined : activeCategory)}
            >
              <PlusIcon size={14} />
              <span>Adicionar primeiro fornecedor</span>
            </button>
          )}
        </div>
      ) : viewMode === 'funnel' ? (
        <div className="ev-kanban" role="region" aria-label="Funil de fornecedores">
          {FUNNEL_COLUMNS.map((col, colIdx) => {
            const items = filtered.filter((v) => v.status === col.id);
            const sumCents = items.reduce((s, v) => s + getVendorEffectiveCents(v), 0);
            const prevStatus = colIdx > 0 ? FUNNEL_COLUMNS[colIdx - 1].id : null;
            const nextStatus = colIdx < FUNNEL_COLUMNS.length - 1 ? FUNNEL_COLUMNS[colIdx + 1].id : null;
            return (
              <div key={col.id} className="ev-kanban-col">
                <div className="ev-kanban-head">
                  <strong>{col.label}</strong>
                  <span className="ev-badge">{items.length}</span>
                </div>
                <span className="ev-kanban-sum">{formatMoney(sumCents, data.currency)}</span>
                <div className="ev-kanban-cards">
                  {items.length === 0 ? (
                    <span className="ev-kanban-empty">Vazio</span>
                  ) : (
                    items.map((v) => (
                      <div key={v.id} className="ev-kanban-card">
                        <div className="ev-vendor-item">{v.itemName}</div>
                        <button
                          type="button"
                          className="ev-kpi-edit-btn ev-kanban-title"
                          onClick={() => onEditVendor(v)}
                        >
                          {v.vendorName}
                        </button>
                        <div className="ev-kanban-price">{formatMoney(getVendorEffectiveCents(v), data.currency)}</div>
                        {!readOnly && (
                          <div className="ev-kanban-move">
                            <button
                              type="button"
                              className="ev-icon-btn ev-icon-btn--bare"
                              disabled={!prevStatus}
                              aria-label={`Voltar ${v.vendorName}`}
                              onClick={() => prevStatus && onChangeVendorStatus(v.id, prevStatus)}
                            >
                              <ArrowLeftIcon size={12} />
                            </button>
                            <button
                              type="button"
                              className="ev-btn ev-btn--sm ev-btn--ghost"
                              onClick={() => onEditVendor(v)}
                            >
                              Abrir
                            </button>
                            <button
                              type="button"
                              className="ev-icon-btn ev-icon-btn--bare"
                              disabled={!nextStatus}
                              aria-label={`Avançar ${v.vendorName}`}
                              onClick={() => nextStatus && onChangeVendorStatus(v.id, nextStatus)}
                            >
                              <ArrowRightIcon size={12} />
                            </button>
                          </div>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </div>
            );
          })}
        </div>
      ) : viewMode === 'compare' ? (
        <div className="ev-stack">
          {comparisonGroups.map((group) => {
            const catMeta = getEventCategoryMeta(group.category);
            return (
              <section key={group.key} className="ev-card">
                <div className="ev-card-head">
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <EventCategoryBadge category={catMeta.id} size="sm" />
                    <h3 className="ev-card-title">{group.itemName}</h3>
                    <span className="ev-badge">{group.rows.length} proposta(s)</span>
                    {group.spreadCents > 0 && (
                      <span className="ev-badge ev-badge--info">
                        Economia de até {formatMoney(group.spreadCents, data.currency)}
                      </span>
                    )}
                  </div>
                  {!readOnly && (
                    <button
                      type="button"
                      className="ev-btn ev-btn--sm"
                      onClick={() => onAddVendor(group.category, group.itemName)}
                    >
                      <PlusIcon size={12} />
                      <span>Outra cotação</span>
                    </button>
                  )}
                </div>
                <div className="ev-compare-grid">
                  {group.rows.map((row) => {
                    const v = row.vendor;
                    const contracted = isVendorContracted(v);
                    return (
                      <article
                        key={v.id}
                        className={`ev-compare-card${contracted ? ' is-winner' : row.isLowest ? ' is-best' : ''}`}
                      >
                        <div className="ev-vendor-head">
                          <strong>{v.vendorName}</strong>
                          <span className={`ev-status-pill ev-status-pill--${v.status}`}>
                            {VENDOR_STATUS_META[v.status].shortLabel}
                          </span>
                        </div>
                        <div className="ev-compare-price-block">
                          <span className="ev-vendor-price">{formatMoney(row.effectiveCents, data.currency)}</span>
                          <div className="ev-row-meta">
                            {row.isLowest && <span className="ev-badge ev-badge--ok">Menor preço</span>}
                            {row.deltaVsMinCents > 0 && (
                              <span className="ev-badge ev-badge--warn">
                                +{formatMoney(row.deltaVsMinCents, data.currency)} (+{row.deltaPct}%)
                              </span>
                            )}
                            <span>{formatMoney(row.perGuestCents, data.currency)}/pess.</span>
                          </div>
                        </div>
                        {v.rating ? (
                          <span className="ev-stars">{'★'.repeat(v.rating)}{'☆'.repeat(5 - v.rating)}</span>
                        ) : null}
                        {(v.pros || v.cons) && (
                          <div className="ev-vendor-notes-box">
                            {v.pros && <span><strong>+</strong> {v.pros}</span>}
                            {v.cons && <span><strong>−</strong> {v.cons}</span>}
                          </div>
                        )}
                        {v.deliverables && v.deliverables.length > 0 && (
                          <span className="ev-kpi-sub">{v.deliverables.length} item(ns) no escopo</span>
                        )}
                        {!readOnly && (
                          <div className="ev-vendor-foot">
                            {!contracted ? (
                              <button type="button" className="ev-btn ev-btn--sm ev-btn--primary" onClick={() => handleCloseClick(v)}>
                                Fechar contrato
                              </button>
                            ) : (
                              <span className="ev-badge ev-badge--ok">Escolhido</span>
                            )}
                            <button type="button" className="ev-btn ev-btn--sm" onClick={() => onEditVendor(v)}>
                              Editar
                            </button>
                          </div>
                        )}
                      </article>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>
      ) : (
        <div className="ev-stack">
          {groupedByCategory.map(({ meta, items }) => {
            const catContracted = items.filter(isVendorContracted).reduce((s, v) => s + getVendorEffectiveCents(v), 0);
            const catPlanned = data.categoryBudgets[meta.id] ?? 0;
            return (
              <section key={meta.id} className="ev-vendor-group">
                <div className="ev-vendor-group-head">
                  <h3 className="ev-vendor-group-title">
                    <EventCategoryBadge category={meta.id} size="sm" />
                    <span>{meta.label}</span>
                    <span className="ev-badge">{items.length}</span>
                  </h3>
                  <span style={{ fontSize: '0.78rem', color: 'var(--ink-muted)', fontVariantNumeric: 'tabular-nums' }}>
                    {formatMoney(catContracted, data.currency)}
                    {catPlanned > 0 ? ` / ${formatMoney(catPlanned, data.currency)}` : ''}
                  </span>
                </div>
                <div className="ev-vendor-grid">{items.map(renderCard)}</div>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
