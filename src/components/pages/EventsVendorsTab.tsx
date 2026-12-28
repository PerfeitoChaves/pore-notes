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
import { formatMoney } from '../../lib/finances';
import { getMediaBlobUrl } from '../../lib/mediaStore';
import { CheckIcon, DownloadIcon, EditIcon, PlusIcon, TrashIcon } from '../Icons';

type VendorViewMode = 'grouped' | 'all';

export function EventsVendorsTab({
  data,
  todayIso,
  readOnly,
  initialCategory = 'all',
  onClearInitialCategory,
  onAddVendor,
  onEditVendor,
  onDeleteVendor,
  onCloseContract,
  onDiscardCompetitors,
  onTogglePaymentPaid,
  onSyncPaymentToFinances,
  onNotify,
}: {
  data: EventData;
  todayIso: string;
  readOnly: boolean;
  initialCategory?: EventCategoryId | 'all';
  onClearInitialCategory?: () => void;
  onAddVendor: (category?: EventCategoryId) => void;
  onEditVendor: (vendor: EventVendor) => void;
  onDeleteVendor: (id: string) => void;
  onCloseContract: (vendor: EventVendor) => void;
  onDiscardCompetitors: (itemName: string, keepVendorId: string) => void;
  onTogglePaymentPaid: (vendorId: string, paymentId: string) => void;
  onSyncPaymentToFinances: (vendor: EventVendor, payment: EventVendorPayment) => void;
  onNotify?: (msg: string) => void;
}) {
  const [search, setSearch] = useState('');
  const [catFilter, setCatFilter] = useState<EventCategoryId | 'all'>(initialCategory);
  const [statusFilter, setStatusFilter] = useState<VendorStatus | 'all'>('all');
  const [viewMode, setViewMode] = useState<VendorViewMode>('grouped');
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
      const hay = `${v.itemName} ${v.vendorName} ${v.contactName ?? ''} ${v.notes ?? ''}`.toLocaleLowerCase('pt-BR');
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

        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', justifyContent: 'space-between', gap: 8 }}>
          <span className="ev-vendor-price">{formatMoney(effective, data.currency)}</span>
          {vendor.rating ? (
            <span className="ev-stars" aria-label={`Avaliação ${vendor.rating} de 5`}>
              {'★'.repeat(vendor.rating)}{'☆'.repeat(5 - vendor.rating)}
            </span>
          ) : null}
        </div>

        {contracted && vendor.quotedCents > 0 && vendor.contractedCents > 0 && vendor.contractedCents !== vendor.quotedCents && (
          <span style={{ fontSize: '0.75rem', color: 'var(--ink-muted)' }}>
            Orçado inicialmente: {formatMoney(vendor.quotedCents, data.currency)}
          </span>
        )}

        {(vendor.pros || vendor.cons) && (
          <div className="ev-vendor-notes-box">
            {vendor.pros && <span><strong>Prós:</strong> {vendor.pros}</span>}
            {vendor.cons && <span><strong>Ressalvas:</strong> {vendor.cons}</span>}
          </div>
        )}

        {vendor.notes && (
          <span style={{ fontSize: '0.8rem', color: 'var(--ink-secondary)' }}>{vendor.notes}</span>
        )}

        {(waUrl || igUrl || webUrl || vendor.email) && (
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
              <span style={{ fontSize: '0.76rem', color: 'var(--ink-muted)' }}>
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
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 6, marginTop: 'auto', paddingTop: 4 }}>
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
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div className="ev-toolbar">
        <input
          type="search"
          className="ev-search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Buscar item, fornecedor ou contato..."
          aria-label="Buscar fornecedores"
        />
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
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
              aria-selected={viewMode === 'all'}
              className={`ev-subtab${viewMode === 'all' ? ' is-active' : ''}`}
              onClick={() => setViewMode('all')}
            >
              Todos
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
      ) : viewMode === 'all' ? (
        <div className="ev-vendor-grid">{filtered.map(renderCard)}</div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          {groupedByCategory.map(({ meta, items }) => {
            const catContracted = items.filter(isVendorContracted).reduce((s, v) => s + getVendorEffectiveCents(v), 0);
            const catPlanned = data.categoryBudgets[meta.id] ?? 0;
            return (
              <section key={meta.id} className="ev-vendor-group">
                <div className="ev-vendor-group-head">
                  <h3 className="ev-vendor-group-title">
                    <span className="ev-cat-dot" style={{ background: meta.color }} />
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
