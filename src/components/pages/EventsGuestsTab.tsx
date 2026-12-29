import { useMemo, useState } from 'react';
import {
  GUEST_GROUPS,
  GUEST_RSVP_META,
  buildWhatsAppUrlWithText,
  getGuestGroupLabel,
  summarizeEvent,
  type EventData,
  type EventGuest,
  type EventTableConfig,
  type GuestGroup,
  type GuestPriority,
  type GuestRsvpStatus,
} from '../../lib/events';
import {
  buildRsvpWhatsAppMessage,
  computeCateringCounts,
  exportEventCateringBrief,
} from '../../lib/eventsAnalytics';
import { CopyIcon, DownloadIcon, EditIcon, PlusIcon, TrashIcon, UploadIcon } from '../Icons';
import { EventSubIcon } from './EventIcons';
import { SeatingTableVisual } from './EventsCharts';

type GuestViewMode = 'list' | 'tables' | 'catering';
const PRIORITY_NEXT: Record<GuestPriority, GuestPriority> = { A: 'B', B: 'C', C: 'A' };

export function EventsGuestsTab({
  title,
  data,
  todayIso,
  readOnly,
  onAddGuest,
  onOpenBulkImport,
  onEditGuest,
  onDeleteGuest,
  onCycleRsvp,
  onCyclePriority,
  onToggleSaveTheDate,
  onToggleInviteSent,
  onAssignGuestTable,
  onAddTable,
  onGenerateTables,
  onEditTable,
  onDeleteTable,
  onExportGuestsCsv,
  onNotify,
}: {
  title: string;
  data: EventData;
  todayIso: string;
  readOnly: boolean;
  onAddGuest: () => void;
  onOpenBulkImport: () => void;
  onEditGuest: (guest: EventGuest) => void;
  onDeleteGuest: (id: string) => void;
  onCycleRsvp: (id: string) => void;
  onCyclePriority: (id: string) => void;
  onToggleSaveTheDate: (id: string) => void;
  onToggleInviteSent: (id: string) => void;
  onAssignGuestTable: (guestId: string, tableName: string) => void;
  onAddTable: () => void;
  onGenerateTables: (count: number, capacity: number) => void;
  onEditTable: (table: EventTableConfig) => void;
  onDeleteTable: (id: string) => void;
  onExportGuestsCsv: () => void;
  onNotify?: (msg: string) => void;
}) {
  const summary = summarizeEvent(data, todayIso);
  const catering = useMemo(() => computeCateringCounts(data.guests), [data.guests]);
  const [search, setSearch] = useState('');
  const [groupFilter, setGroupFilter] = useState<GuestGroup | 'all'>('all');
  const [rsvpFilter, setRsvpFilter] = useState<GuestRsvpStatus | 'all'>('all');
  const [priorityFilter, setPriorityFilter] = useState<GuestPriority | 'all'>('all');
  const [viewMode, setViewMode] = useState<GuestViewMode>('list');
  const [genTableCount, setGenTableCount] = useState('10');
  const [genTableCap, setGenTableCap] = useState('8');

  const tableConfigs = useMemo(() => data.tables ?? [], [data.tables]);
  const tableConfigByName = useMemo(
    () => new Map(tableConfigs.map((t) => [t.name, t])),
    [tableConfigs],
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLocaleLowerCase('pt-BR');
    return data.guests.filter((g) => {
      if (groupFilter !== 'all' && g.group !== groupFilter) return false;
      if (rsvpFilter !== 'all' && g.rsvp !== rsvpFilter) return false;
      if (priorityFilter !== 'all' && (g.priority ?? 'B') !== priorityFilter) return false;
      if (!q) return true;
      return `${g.name} ${g.table ?? ''} ${g.dietary ?? ''} ${g.giftReceived ?? ''} ${g.notes ?? ''}`
        .toLocaleLowerCase('pt-BR')
        .includes(q);
    });
  }, [data.guests, groupFilter, rsvpFilter, priorityFilter, search]);

  const allTableNames = useMemo(() => {
    const names = new Set<string>(tableConfigs.map((t) => t.name));
    for (const g of data.guests) {
      if (g.table?.trim()) names.add(g.table.trim());
    }
    return [...names].sort((a, b) => a.localeCompare(b, 'pt-BR', { numeric: true }));
  }, [tableConfigs, data.guests]);

  const tables = useMemo(() => {
    const map = new Map<string, EventGuest[]>();
    for (const cfg of tableConfigs) {
      map.set(cfg.name, []);
    }
    for (const g of data.guests) {
      if (g.rsvp === 'recusado') continue;
      const key = g.table?.trim();
      if (!key) continue;
      const list = map.get(key) ?? [];
      list.push(g);
      map.set(key, list);
    }
    return [...map.entries()]
      .sort(([a], [b]) => a.localeCompare(b, 'pt-BR', { numeric: true }))
      .map(([tableName, list]) => {
        const cfg = tableConfigByName.get(tableName);
        const seats = list.reduce((sum, g) => sum + g.adults + g.children + (g.babies ?? 0), 0);
        const confirmedSeats = list
          .filter((g) => g.rsvp === 'confirmado')
          .reduce((sum, g) => sum + g.adults + g.children + (g.babies ?? 0), 0);
        return {
          tableName,
          config: cfg,
          capacity: cfg?.capacity ?? Math.max(8, seats),
          shape: cfg?.shape ?? 'round',
          guests: list,
          seats,
          confirmedSeats,
          pendingSeats: Math.max(0, seats - confirmedSeats),
        };
      });
  }, [tableConfigs, tableConfigByName, data.guests]);

  const unseatedGuests = useMemo(
    () => data.guests.filter((g) => g.rsvp !== 'recusado' && !g.table?.trim()),
    [data.guests],
  );

  const confirmRate =
    summary.guestsTotalPeople > 0
      ? Math.round((summary.guestsConfirmedPeople / summary.guestsTotalPeople) * 100)
      : 0;

  const handleCopyCatering = async () => {
    try {
      await navigator.clipboard.writeText(exportEventCateringBrief(data, title));
      onNotify?.('Resumo para o buffet copiado!');
    } catch {
      onNotify?.('Não foi possível copiar automaticamente.');
    }
  };

  return (
    <div className="ev-stack">
      {/* KPI Strip */}
      <div className="ev-kpi-grid ev-kpi-grid--6">
        <div className="ev-kpi-card">
          <span className="ev-kpi-label">Total pessoas</span>
          <span className="ev-kpi-value">
            {summary.guestsTotalPeople}
            {data.expectedGuests > 0 ? ` / ${data.expectedGuests}` : ''}
          </span>
          <span className="ev-kpi-sub">
            {summary.guestsAdultsPeople} ad. · {summary.guestsChildrenPeople} cr.
            {summary.guestsBabiesPeople > 0 ? ` · ${summary.guestsBabiesPeople} bb.` : ''}
          </span>
        </div>
        <div className="ev-kpi-card">
          <span className="ev-kpi-label">Confirmados</span>
          <span className="ev-kpi-value ev-kpi-value--ok">{summary.guestsConfirmedPeople}</span>
          <span className="ev-kpi-sub">{confirmRate}% da lista</span>
        </div>
        <div className="ev-kpi-card">
          <span className="ev-kpi-label">Pendentes</span>
          <span className="ev-kpi-value">{summary.guestsPendingPeople}</span>
        </div>
        <div className="ev-kpi-card">
          <span className="ev-kpi-label">Recusados</span>
          <span className="ev-kpi-value">{summary.guestsDeclinedPeople}</span>
        </div>
        <div className="ev-kpi-card">
          <span className="ev-kpi-label">Convites enviados</span>
          <span className="ev-kpi-value">{summary.invitesSentCount}</span>
          <span className="ev-kpi-sub">de {data.guests.length} convite(s)</span>
        </div>
        <div className="ev-kpi-card">
          <span className="ev-kpi-label">Restrições</span>
          <span className="ev-kpi-value">{summary.dietaryCount}</span>
          <span className="ev-kpi-sub">Eq. buffet: {catering.buffetEquivalentTotal}</span>
        </div>
      </div>

      {/* Toolbar */}
      <div className="ev-toolbar">
        <input
          type="search"
          className="ev-search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Buscar convidado, mesa, presente ou restrição..."
          aria-label="Buscar convidados"
        />
        <div className="ev-toolbar-actions">
          <div className="ev-subtabs" role="tablist" aria-label="Visualização de convidados">
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === 'list'}
              className={`ev-subtab${viewMode === 'list' ? ' is-active' : ''}`}
              onClick={() => setViewMode('list')}
            >
              <EventSubIcon kind="guest_list" size={14} />
              <span>Lista</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === 'tables'}
              className={`ev-subtab${viewMode === 'tables' ? ' is-active' : ''}`}
              onClick={() => setViewMode('tables')}
            >
              <EventSubIcon kind="guest_tables" size={14} />
              <span>Por mesas</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === 'catering'}
              className={`ev-subtab${viewMode === 'catering' ? ' is-active' : ''}`}
              onClick={() => setViewMode('catering')}
            >
              <EventSubIcon kind="guest_catering" size={14} />
              <span>Buffet & Restrições</span>
            </button>
          </div>
          {!readOnly && (
            <button type="button" className="ev-btn" onClick={onOpenBulkImport}>
              <UploadIcon size={14} />
              <span>Importar lista</span>
            </button>
          )}
          <button type="button" className="ev-btn" onClick={onExportGuestsCsv}>
            <DownloadIcon size={14} />
            <span>CSV</span>
          </button>
          {!readOnly && (
            <button type="button" className="ev-btn ev-btn--primary" onClick={onAddGuest}>
              <PlusIcon size={14} />
              <span>Convidado</span>
            </button>
          )}
        </div>
      </div>

      {viewMode === 'list' && (
        <>
          {/* Group Chips */}
          <div className="ev-chip-row" role="group" aria-label="Filtrar por grupo">
            <button
              type="button"
              className={`ev-chip${groupFilter === 'all' ? ' is-active' : ''}`}
              aria-pressed={groupFilter === 'all'}
              onClick={() => setGroupFilter('all')}
            >
              Todos os grupos
            </button>
            {GUEST_GROUPS.map((g) => (
              <button
                key={g.id}
                type="button"
                className={`ev-chip${groupFilter === g.id ? ' is-active' : ''}`}
                aria-pressed={groupFilter === g.id}
                onClick={() => setGroupFilter(g.id)}
              >
                {g.label}
              </button>
            ))}
          </div>

          {/* RSVP & Priority Chips */}
          <div className="ev-chip-row" role="group" aria-label="Filtrar por RSVP e prioridade">
            {(
              [
                ['all', 'Todos RSVP'],
                ['confirmado', 'Confirmados'],
                ['pendente', 'Pendentes'],
                ['recusado', 'Recusados'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                className={`ev-chip${rsvpFilter === id ? ' is-active' : ''}`}
                aria-pressed={rsvpFilter === id}
                onClick={() => setRsvpFilter(id)}
              >
                {label}
              </button>
            ))}
            {(['all', 'A', 'B', 'C'] as const).map((p) => (
              <button
                key={`prio-${p}`}
                type="button"
                className={`ev-chip${priorityFilter === p ? ' is-active' : ''}`}
                onClick={() => setPriorityFilter(p)}
              >
                {p === 'all' ? 'Todas prio.' : `Lista ${p}`}
              </button>
            ))}
          </div>
        </>
      )}

      {viewMode === 'catering' ? (
        <div className="ev-stack">
          <section className="ev-card">
            <div className="ev-card-head">
              <h2 className="ev-card-title">Resumo para o Buffet & Catering</h2>
              <button type="button" className="ev-btn ev-btn--sm ev-btn--primary" onClick={() => void handleCopyCatering()}>
                <CopyIcon size={12} />
                <span>Copiar resumo para o Buffet</span>
              </button>
            </div>
            <div className="ev-kpi-grid">
              <div className="ev-kpi-card">
                <span className="ev-kpi-label">Adultos confirmados</span>
                <span className="ev-kpi-value ev-kpi-value--ok">{catering.adultsConfirmed}</span>
                <span className="ev-kpi-sub">de {catering.adultsTotal} na lista</span>
              </div>
              <div className="ev-kpi-card">
                <span className="ev-kpi-label">Crianças confirmadas</span>
                <span className="ev-kpi-value">{catering.childrenConfirmed}</span>
                <span className="ev-kpi-sub">de {catering.childrenTotal} (regra meia = 0,5)</span>
              </div>
              <div className="ev-kpi-card">
                <span className="ev-kpi-label">Bebês / Colo</span>
                <span className="ev-kpi-value">{catering.babiesConfirmed}</span>
                <span className="ev-kpi-sub">de {catering.babiesTotal} (geralmente isento)</span>
              </div>
              <div className="ev-kpi-card">
                <span className="ev-kpi-label">Equivalente Buffet</span>
                <span className="ev-kpi-value">{catering.buffetEquivalentConfirmed}</span>
                <span className="ev-kpi-sub">Total lista: {catering.buffetEquivalentTotal}</span>
              </div>
            </div>
          </section>

          <section className="ev-card">
            <h2 className="ev-card-title">Restrições Alimentares Agrupadas</h2>
            {catering.dietaryGroups.length === 0 ? (
              <div className="ev-empty">
                <strong>Nenhuma restrição cadastrada.</strong>
                <span>Adicione restrições (ex.: vegano, sem glúten, alergias) no cadastro dos convidados.</span>
              </div>
            ) : (
              <ul className="ev-row-list">
                {catering.dietaryGroups.map((dg) => (
                  <li key={dg.label} className="ev-row">
                    <div className="ev-row-body">
                      <span className="ev-row-title">{dg.label}</span>
                      <span className="ev-kpi-sub">{dg.guestNames.join(', ')}</span>
                    </div>
                    <span className="ev-badge ev-badge--warn">~{dg.count} pessoa(s)</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      ) : viewMode === 'tables' ? (
        <div className="ev-stack">
          {!readOnly && (
            <div className="ev-toolbar">
              <div className="ev-inline-add">
                <input
                  type="number"
                  min="1"
                  max="100"
                  className="ev-input"
                  style={{ width: 82 }}
                  value={genTableCount}
                  onChange={(e) => setGenTableCount(e.target.value)}
                  aria-label="Quantidade de mesas"
                />
                <span className="ev-kpi-sub">mesas ×</span>
                <input
                  type="number"
                  min="1"
                  max="40"
                  className="ev-input"
                  style={{ width: 72 }}
                  value={genTableCap}
                  onChange={(e) => setGenTableCap(e.target.value)}
                  aria-label="Lugares por mesa"
                />
                <span className="ev-kpi-sub">lugares</span>
                <button
                  type="button"
                  className="ev-btn ev-btn--sm"
                  onClick={() =>
                    onGenerateTables(
                      Math.max(1, Math.min(80, Math.round(Number(genTableCount) || 10))),
                      Math.max(2, Math.min(40, Math.round(Number(genTableCap) || 8))),
                    )
                  }
                >
                  Gerar mesas
                </button>
              </div>
              <button type="button" className="ev-btn ev-btn--sm ev-btn--primary" onClick={onAddTable}>
                <PlusIcon size={12} />
                <span>Nova mesa</span>
              </button>
            </div>
          )}

          {unseatedGuests.length > 0 && (
            <section className="ev-unseated-panel">
              <strong style={{ fontSize: '0.86rem' }}>
                Sem mesa ({unseatedGuests.length} convite{unseatedGuests.length === 1 ? '' : 's'})
              </strong>
              <div className="ev-unseated-list">
                {unseatedGuests.map((g) => (
                  <div key={g.id} className="ev-unseated-item">
                    <span>
                      <strong>{g.name}</strong> ({g.adults + g.children + (g.babies ?? 0)})
                    </span>
                    {!readOnly && allTableNames.length > 0 && (
                      <select
                        className="ev-select ev-select--compact"
                        value=""
                        aria-label={`Alocar ${g.name} em uma mesa`}
                        onChange={(e) => e.target.value && onAssignGuestTable(g.id, e.target.value)}
                      >
                        <option value="">Escolher mesa…</option>
                        {allTableNames.map((tn) => (
                          <option key={tn} value={tn}>{tn}</option>
                        ))}
                      </select>
                    )}
                  </div>
                ))}
              </div>
            </section>
          )}

          {tables.length === 0 ? (
            <div className="ev-empty">
              <strong>Nenhuma mesa configurada ainda.</strong>
              <span>Clique em “Gerar mesas” ou informe uma mesa ao cadastrar convidados.</span>
            </div>
          ) : (
            <div className="ev-table-grid">
              {tables.map((tbl) => {
                const over = tbl.seats > tbl.capacity;
                return (
                  <section key={tbl.tableName} className={`ev-table-card${over ? ' is-over' : ''}`}>
                    <div className="ev-table-head">
                      <div>
                        <h3 className="ev-table-title">{tbl.tableName}</h3>
                        {tbl.config?.zone && <span className="ev-kpi-sub">{tbl.config.zone}</span>}
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                        <span className={`ev-badge${over ? ' ev-badge--danger' : ' ev-badge--ok'}`}>
                          {tbl.seats} lugar{tbl.seats === 1 ? '' : 'es'}
                        </span>
                        {!readOnly && tbl.config && (
                          <>
                            <button
                              type="button"
                              className="ev-icon-btn ev-icon-btn--bare"
                              aria-label={`Editar ${tbl.tableName}`}
                              onClick={() => onEditTable(tbl.config!)}
                            >
                              <EditIcon size={12} />
                            </button>
                            <button
                              type="button"
                              className="ev-icon-btn ev-icon-btn--bare ev-icon-btn--danger"
                              aria-label={`Excluir ${tbl.tableName}`}
                              onClick={() => onDeleteTable(tbl.config!.id)}
                            >
                              <TrashIcon size={12} />
                            </button>
                          </>
                        )}
                      </div>
                    </div>

                    <SeatingTableVisual
                      shape={tbl.shape}
                      capacity={tbl.capacity}
                      confirmedSeats={tbl.confirmedSeats}
                      pendingSeats={tbl.pendingSeats}
                    />

                    <span className="ev-kpi-sub" style={{ textAlign: 'center' }}>
                      {tbl.confirmedSeats} confirmado(s) · capacidade {tbl.capacity}
                      {over ? ' · Acima do limite!' : ''}
                    </span>

                    {tbl.guests.length > 0 && (
                      <ul className="ev-row-list">
                        {tbl.guests.map((g) => (
                          <li key={g.id} className="ev-row" style={{ padding: '7px 9px' }}>
                            <div className="ev-row-body">
                              <span className="ev-row-title" style={{ fontSize: '0.82rem' }}>{g.name}</span>
                              <div className="ev-row-meta">
                                <span>{g.adults + g.children + (g.babies ?? 0)} pess.</span>
                                <span>{GUEST_RSVP_META[g.rsvp].label}</span>
                                {g.dietary && <span className="ev-badge ev-badge--warn">{g.dietary}</span>}
                              </div>
                            </div>
                          </li>
                        ))}
                      </ul>
                    )}
                  </section>
                );
              })}
            </div>
          )}
        </div>
      ) : filtered.length === 0 ? (
        <div className="ev-empty">
          <strong>Nenhum convidado cadastrado ainda.</strong>
          <span>Use “Importar lista” para colar vários nomes de uma vez ou adicione individualmente.</span>
        </div>
      ) : (
        <ul className="ev-row-list">
          {filtered.map((g) => {
            const babies = g.babies ?? 0;
            const total = g.adults + g.children + babies;
            const prio: GuestPriority = g.priority ?? 'B';
            const waUrl = buildWhatsAppUrlWithText(g.phone, buildRsvpWhatsAppMessage(title, data, g));
            return (
              <li key={g.id} className="ev-row">
                <div className="ev-row-body">
                  <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>
                    <button
                      type="button"
                      className={`ev-prio-badge ev-prio-badge--${prio}`}
                      disabled={readOnly}
                      title={`Prioridade Lista ${prio} (clique para alternar)`}
                      onClick={() => onCyclePriority(g.id)}
                    >
                      {prio}
                    </button>
                    <span className="ev-row-title">{g.name}</span>
                    <button
                      type="button"
                      className={`ev-status-pill ev-status-pill--${g.rsvp}`}
                      disabled={readOnly}
                      title="Clique para alternar RSVP"
                      onClick={() => onCycleRsvp(g.id)}
                    >
                      {GUEST_RSVP_META[g.rsvp].label}
                    </button>
                    <button
                      type="button"
                      className={`ev-status-pill${g.saveTheDateSent ? ' ev-status-pill--orcado' : ''}`}
                      disabled={readOnly}
                      onClick={() => onToggleSaveTheDate(g.id)}
                    >
                      {g.saveTheDateSent ? 'STD ✓' : 'Save-the-date'}
                    </button>
                    <button
                      type="button"
                      className={`ev-status-pill${g.inviteSent ? ' ev-status-pill--confirmado' : ''}`}
                      disabled={readOnly}
                      onClick={() => onToggleInviteSent(g.id)}
                    >
                      {g.inviteSent ? 'Convite enviado' : 'Enviar convite'}
                    </button>
                  </div>
                  <div className="ev-row-meta">
                    <span className="ev-badge">{getGuestGroupLabel(g.group)}</span>
                    <span>
                      {total} pessoa{total === 1 ? '' : 's'} ({g.adults} ad.
                      {g.children > 0 ? `, ${g.children} cr.` : ''}
                      {babies > 0 ? `, ${babies} bb.` : ''})
                    </span>
                    {!readOnly && allTableNames.length > 0 ? (
                      <select
                        className="ev-select ev-select--compact"
                        value={g.table ?? ''}
                        aria-label={`Mesa de ${g.name}`}
                        onChange={(e) => onAssignGuestTable(g.id, e.target.value)}
                      >
                        <option value="">Sem mesa</option>
                        {allTableNames.map((tn) => (
                          <option key={tn} value={tn}>{tn}</option>
                        ))}
                      </select>
                    ) : (
                      g.table && <span className="ev-badge ev-badge--info">{g.table}</span>
                    )}
                    {g.dietary && <span className="ev-badge ev-badge--warn">{g.dietary}</span>}
                    {g.giftReceived && (
                      <span className="ev-badge ev-badge--ok">
                        🎁 {g.giftReceived}{g.thankYouSent ? ' · Agradecido' : ''}
                      </span>
                    )}
                    {waUrl && (
                      <a className="ev-link-pill" href={waUrl} target="_blank" rel="noopener noreferrer">
                        WhatsApp RSVP
                      </a>
                    )}
                  </div>
                </div>
                {!readOnly && (
                  <div className="ev-row-actions">
                    <button type="button" className="ev-icon-btn ev-icon-btn--bare" aria-label={`Editar ${g.name}`} onClick={() => onEditGuest(g)}>
                      <EditIcon size={14} />
                    </button>
                    <button type="button" className="ev-icon-btn ev-icon-btn--bare ev-icon-btn--danger" aria-label={`Excluir ${g.name}`} onClick={() => onDeleteGuest(g.id)}>
                      <TrashIcon size={14} />
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

export { PRIORITY_NEXT };
