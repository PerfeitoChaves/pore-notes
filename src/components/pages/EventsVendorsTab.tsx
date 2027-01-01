import { useMemo, useState, type ReactNode } from 'react';
import {
  EVENT_CATEGORIES,
  VENDOR_STATUS_LIST,
  VENDOR_STATUS_META,
  buildWhatsAppUrl,
  formatEventShortDatePt,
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
import { downloadMediaSrc } from '../../lib/mediaStore';
import { plural } from '../../lib/plural';
import { SegmentedControl } from '../SegmentedControl';
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  ChevronDownIcon,
  CopyIcon,
  DownloadIcon,
  PlusIcon,
} from '../Icons';
import { EventCategoryBadge } from './EventIcons';
import { EventBar, EventCheck, EventEmpty, EventPaymentRow, EventSearch, EventSection, EventSelect } from './EventsParts';

type VendorViewMode = 'grouped' | 'funnel' | 'compare';

const VENDOR_VIEW_OPTIONS = [
  { value: 'grouped' as const, label: 'Por categoria' },
  { value: 'funnel' as const, label: 'Funil' },
  { value: 'compare' as const, label: 'Comparador' },
];

const FUNNEL_COLUMNS: readonly { id: VendorStatus; label: string }[] = [
  { id: 'pesquisando', label: 'Pesquisando' },
  { id: 'orcado', label: 'Orçado' },
  { id: 'negociando', label: 'Negociando' },
  { id: 'contratado', label: 'Contratado' },
  { id: 'pago', label: 'Quitado' },
];

const VENDOR_TONES: Record<VendorStatus, 'ok' | 'warn' | 'info' | 'muted'> = {
  pesquisando: 'muted',
  orcado: 'info',
  negociando: 'warn',
  contratado: 'ok',
  pago: 'ok',
  descartado: 'muted',
};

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
  const [showCoverage, setShowCoverage] = useState(data.preset === 'wedding' && data.vendors.length === 0);
  const [openId, setOpenId] = useState<string | null>(null);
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
    try {
      await downloadMediaSrc(`media:${att.mediaId}`, att.name);
    } catch {
      onNotify?.('Arquivo indisponível neste dispositivo. Sincronize com o Google Drive.');
    }
  };

  const handleCopyPix = async (pixKey: string, vendorName: string) => {
    try {
      await navigator.clipboard.writeText(pixKey);
      onNotify?.(`Chave Pix de ${vendorName} copiada!`);
    } catch {
      onNotify?.('Não foi possível copiar a chave Pix.');
    }
  };

  const renderVendor = (vendor: EventVendor) => {
    const contracted = isVendorContracted(vendor);
    const effective = getVendorEffectiveCents(vendor);
    const paid = vendor.payments.filter((p) => p.paid).reduce((acc, p) => acc + p.amountCents, 0);
    const late = vendor.payments.some((p) => !p.paid && p.dueDate < todayIso);
    const isOpen = openId === vendor.id;
    const status = VENDOR_STATUS_META[vendor.status];
    const deliverables = vendor.deliverables ?? [];
    const links = [
      ['WhatsApp', buildWhatsAppUrl(vendor.phone)],
      ['Instagram', normalizeInstagramUrl(vendor.instagram)],
      ['Site', sanitizeEventUrl(vendor.website)],
      ['E-mail', vendor.email && `mailto:${vendor.email}`],
    ].filter((link): link is [string, string] => Boolean(link[1]));
    const facts: [string, ReactNode][] = (
      [
        ['Contato', vendor.contactName],
        ['Por convidado', vendor.pricingModel === 'per_guest' && vendor.unitPriceCents ? formatMoney(vendor.unitPriceCents, data.currency) : null],
        ['Orçado antes', contracted && vendor.quotedCents > 0 && vendor.contractedCents > 0 && vendor.contractedCents !== vendor.quotedCents ? formatMoney(vendor.quotedCents, data.currency) : null],
        ['Contrato', contracted ? (vendor.contractSigned ? 'Assinado' : <span className="ev-txt-warn">Falta assinar</span>) : null],
        ['Fechado em', vendor.contractDate ? formatEventShortDatePt(vendor.contractDate) : null],
        ['Prós', vendor.pros],
        ['Ressalvas', vendor.cons],
        ['Notas', vendor.notes],
      ] as [string, ReactNode][]
    ).filter(([, value]) => Boolean(value));

    return (
      <li key={vendor.id} className={`ev-vendor${isOpen ? ' is-open' : ''}${vendor.status === 'descartado' ? ' is-discarded' : ''}`}>
        <button type="button" className="ev-vendor-row" aria-expanded={isOpen} onClick={() => setOpenId(isOpen ? null : vendor.id)}>
          <span className="ev-vendor-who">
            <span className="ev-item-title">{vendor.vendorName}</span>
            <span className="ev-item-meta">
              <span>{vendor.itemName}</span>
              {vendor.rating ? <span role="img" aria-label={`Avaliação ${vendor.rating} de 5`}>★ {vendor.rating}</span> : null}
              {late && <span className="ev-txt-danger">Parcela vencida</span>}
            </span>
          </span>
          <span className="ev-vendor-status">
            <span className={`ev-status-dot ev-status-dot--${VENDOR_TONES[vendor.status]}`} aria-hidden="true" />
            {status.label}
          </span>
          <span className="ev-item-side">
            <strong>{formatMoney(effective, data.currency)}</strong>
            {contracted && effective > 0 && <span>{paid >= effective ? 'quitado' : `pago ${formatMoney(paid, data.currency)}`}</span>}
          </span>
          <ChevronDownIcon size={14} className="ev-vendor-chevron" />
        </button>

        {isOpen && (
          <div className="ev-vendor-body">
            {facts.length > 0 && (
              <dl className="ev-details">
                {facts.map(([name, value]) => (
                  <div key={name}><dt>{name}</dt><dd>{value}</dd></div>
                ))}
              </dl>
            )}

            {(links.length > 0 || vendor.pixKey || (vendor.attachments?.length ?? 0) > 0) && (
              <div className="ev-vendor-links">
                {links.map(([name, href]) => (
                  <a key={name} className="ev-btn ev-btn--sm" href={href} target="_blank" rel="noopener noreferrer">{name}</a>
                ))}
                {vendor.pixKey && (
                  <button type="button" className="ev-btn ev-btn--sm" onClick={() => void handleCopyPix(vendor.pixKey!, vendor.vendorName)}>
                    <CopyIcon size={12} />
                    <span>Copiar Pix</span>
                  </button>
                )}
                {vendor.attachments?.map((att) => (
                  <button key={att.mediaId} type="button" className="ev-btn ev-btn--sm" onClick={() => void handleDownloadAttachment(att)}>
                    <DownloadIcon size={12} />
                    <span>{att.name}</span>
                  </button>
                ))}
              </div>
            )}

            {deliverables.length > 0 && (
              <div>
                <h4 className="ev-vendor-sub">Entregas <span>{deliverables.filter((d) => d.done).length} de {deliverables.length}</span></h4>
                <ul className="ev-dlv-list">
                  {deliverables.map((d) => (
                    <li key={d.id} className={d.done ? 'is-done' : undefined}>
                      <EventCheck done={d.done} disabled={readOnly} label={d.done ? `Desmarcar ${d.text}` : `Marcar ${d.text} como entregue`} onToggle={() => onToggleDeliverable(vendor.id, d.id)} />
                      <span>{d.text}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {vendor.payments.length > 0 && (
              <div>
                <h4 className="ev-vendor-sub">Parcelas <span>{vendor.payments.filter((p) => p.paid).length} de {vendor.payments.length} pagas</span></h4>
                <ul className="ev-list">
                  {vendor.payments.map((p) => (
                    <EventPaymentRow
                      key={p.id}
                      payment={p}
                      currency={data.currency}
                      todayIso={todayIso}
                      readOnly={readOnly}
                      onToggle={() => onTogglePaymentPaid(vendor.id, p.id)}
                      onSync={() => onSyncPaymentToFinances(vendor, p)}
                    />
                  ))}
                </ul>
              </div>
            )}

            {!readOnly && (
              <div className="ev-vendor-foot">
                {!contracted && vendor.status !== 'descartado' && (
                  <button type="button" className="ev-btn ev-btn--sm ev-btn--primary" onClick={() => handleCloseClick(vendor)}>
                    Fechar contrato
                  </button>
                )}
                <button type="button" className="ev-btn ev-btn--sm" onClick={() => onEditVendor(vendor)}>Editar</button>
                <button type="button" className="ev-btn ev-btn--sm ev-btn--ghost ev-btn--danger" aria-label={`Excluir ${vendor.vendorName}`} onClick={() => onDeleteVendor(vendor.id)}>
                  Excluir
                </button>
              </div>
            )}
          </div>
        )}
      </li>
    );
  };

  return (
    <div className="ev-stack ev-folds">
      <div className="ev-toolbar">
        <SegmentedControl
          options={VENDOR_VIEW_OPTIONS}
          value={viewMode}
          onChange={setViewMode}
          ariaLabel="Modo de visualização"
          className="ev-subtabs"
        />
        {!readOnly && (
          <button
            type="button"
            className="ev-btn ev-btn--primary"
            onClick={() => onAddVendor(activeCategory === 'all' ? undefined : activeCategory)}
          >
            <PlusIcon size={14} />
            <span>Novo fornecedor</span>
          </button>
        )}
      </div>

      {data.vendors.length > 0 && (
        <div className="ev-toolbar-filters">
          <EventSearch value={search} onChange={setSearch} label="Buscar item, fornecedor ou contato" />
          <EventSelect
            label="Filtrar por categoria"
            value={activeCategory}
            onChange={setCategory}
            options={[['all', 'Todas as categorias'], ...EVENT_CATEGORIES.map((c) => [c.id, c.shortLabel] as const)]}
          />
          {viewMode !== 'funnel' && (
            <EventSelect
              label="Filtrar por status"
              value={statusFilter}
              onChange={setStatusFilter}
              options={[['all', 'Todos os status'], ...VENDOR_STATUS_LIST.map((st) => [st.id, st.shortLabel] as const)]}
            />
          )}
        </div>
      )}

      {missingCoverage.length > 0 && (
        <section className="ev-missing">
          <button type="button" className="ev-missing-head" aria-expanded={showCoverage} onClick={() => setShowCoverage((v) => !v)}>
            <span><strong>{missingCoverage.length} de {coverage.length}</strong> essenciais de um casamento ainda sem contrato</span>
            <ChevronDownIcon size={14} />
          </button>
          {showCoverage && (
            <div className="ev-chip-row">
              {missingCoverage.map((c) => (
                <button
                  key={`${c.slot.category}:${c.slot.itemName}`}
                  type="button"
                  className="ev-chip"
                  disabled={readOnly}
                  aria-label={`Cotar ${c.slot.itemName}`}
                  onClick={() => onAddVendor(c.slot.category, c.slot.itemName)}
                >
                  <PlusIcon size={12} />
                  <span>{c.slot.itemName}</span>
                </button>
              ))}
            </div>
          )}
        </section>
      )}

      {pendingDiscardOffer && (
        <div className="ev-offer" role="status">
          <span>
            Contrato de <strong>{pendingDiscardOffer.itemName}</strong> fechado. Descartar{' '}
            {pendingDiscardOffer.count === 1 ? 'a outra cotação' : `as outras ${pendingDiscardOffer.count} cotações`}?
          </span>
          <span>
            <button type="button" className="ev-btn ev-btn--sm ev-btn--ghost" onClick={() => setPendingDiscardOffer(null)}>
              Manter
            </button>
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
          </span>
        </div>
      )}

      {/* A view of its own: another one takes its place at once, and it moves as one when something opens above. */}
      <div>
        {filtered.length === 0 ? (
          data.vendors.length > 0 ? (
            <EventEmpty title="Nenhum fornecedor com esses filtros." />
          ) : (
            <EventEmpty title="Nenhum fornecedor ainda.">
              Guarde aqui as cotações de cada item, compare, e siga o contrato e as parcelas de quem você fechar.
            </EventEmpty>
          )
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
                    <strong>{col.label} <span>{items.length}</span></strong>
                    <span>{formatMoney(sumCents, data.currency)}</span>
                  </div>
                  {items.map((v) => (
                    <div key={v.id} className="ev-kanban-card" data-item={v.id}>
                      <button type="button" className="ev-item-text" onClick={() => onEditVendor(v)}>
                        <span className="ev-item-title">{v.vendorName}</span>
                        <span className="ev-item-meta"><span>{v.itemName}</span></span>
                      </button>
                      <span className="ev-kanban-foot">
                        <strong>{formatMoney(getVendorEffectiveCents(v), data.currency)}</strong>
                        {!readOnly && (
                          <span>
                            <button type="button" className="ev-icon-btn ev-icon-btn--bare" disabled={!prevStatus} aria-label={`Voltar ${v.vendorName}`} onClick={() => prevStatus && onChangeVendorStatus(v.id, prevStatus)}>
                              <ArrowLeftIcon size={14} />
                            </button>
                            <button type="button" className="ev-icon-btn ev-icon-btn--bare" disabled={!nextStatus} aria-label={`Avançar ${v.vendorName}`} onClick={() => nextStatus && onChangeVendorStatus(v.id, nextStatus)}>
                              <ArrowRightIcon size={14} />
                            </button>
                          </span>
                        )}
                      </span>
                    </div>
                  ))}
                </div>
              );
            })}
          </div>
        ) : viewMode === 'compare' ? (
          <div className="ev-sections">
            {comparisonGroups.map((group) => {
              const top = Math.max(1, ...group.rows.map((row) => row.effectiveCents));
              return (
                <EventSection
                  key={group.key}
                  title={group.itemName}
                  count={plural(group.rows.length, 'proposta', 'propostas')}
                  action={!readOnly && (
                    <button type="button" className="ev-link-action" onClick={() => onAddVendor(group.category, group.itemName)}>
                      <PlusIcon size={12} /> Outra cotação
                    </button>
                  )}
                >
                  <ul className="ev-compare-grid">
                    {group.rows.map((row) => {
                      const v = row.vendor;
                      const contracted = isVendorContracted(v);
                      return (
                        <li key={v.id} className={`ev-compare-row${contracted ? ' is-winner' : ''}${v.status === 'descartado' ? ' is-discarded' : ''}`}>
                          <button type="button" className="ev-item-text" onClick={() => onEditVendor(v)}>
                            <span className="ev-item-title">{v.vendorName}</span>
                            <span className="ev-item-meta">
                              {contracted ? <span className="ev-txt-ok">Escolhido</span> : <span>{VENDOR_STATUS_META[v.status].shortLabel}</span>}
                              {v.rating ? <span role="img" aria-label={`Avaliação ${v.rating} de 5`}>★ {v.rating}</span> : null}
                              {v.deliverables && v.deliverables.length > 0 && <span>{plural(v.deliverables.length, 'item incluso', 'itens inclusos')}</span>}
                            </span>
                            {v.pros && <span className="ev-item-note">Prós: {v.pros}</span>}
                            {v.cons && <span className="ev-item-note">Ressalvas: {v.cons}</span>}
                          </button>
                          <div className="ev-compare-price">
                            <span>
                              <strong>{formatMoney(row.effectiveCents, data.currency)}</strong>
                              <span>
                                {row.deltaVsMinCents > 0
                                  ? `${formatMoney(row.deltaVsMinCents, data.currency)} a mais`
                                  : group.rows.length > 1 ? 'Menor preço' : ''}
                              </span>
                            </span>
                            {group.rows.length > 1 && <EventBar pct={(row.effectiveCents / top) * 100} tone={row.isLowest ? 'ok' : undefined} />}
                            <span><span>{formatMoney(row.perGuestCents, data.currency)} por pessoa</span></span>
                          </div>
                          {!readOnly && !contracted && v.status !== 'descartado' && (
                            <button type="button" className="ev-btn ev-btn--sm" onClick={() => handleCloseClick(v)}>Fechar contrato</button>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                </EventSection>
              );
            })}
          </div>
        ) : (
          <div className="ev-sections">
            {groupedByCategory.map(({ meta, items }) => {
              const closed = items.filter(isVendorContracted).reduce((sum, v) => sum + getVendorEffectiveCents(v), 0);
              const planned = data.categoryBudgets[meta.id] ?? 0;
              return (
                <EventSection
                  key={meta.id}
                  icon={<EventCategoryBadge category={meta.id} />}
                  title={meta.label}
                  count={items.length}
                  action={(closed > 0 || planned > 0) && (
                    <span className={`ev-section-note${planned > 0 && closed > planned ? ' ev-txt-danger' : ''}`}>
                      {formatMoney(closed, data.currency)}{planned > 0 && ` de ${formatMoney(planned, data.currency)}`}
                    </span>
                  )}
                >
                  <ul className="ev-list">{items.map(renderVendor)}</ul>
                </EventSection>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
