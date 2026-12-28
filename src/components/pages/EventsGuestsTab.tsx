import { useMemo, useState } from 'react';
import {
  GUEST_GROUPS,
  GUEST_RSVP_META,
  buildWhatsAppUrl,
  getGuestGroupLabel,
  summarizeEvent,
  type EventData,
  type EventGuest,
  type GuestGroup,
  type GuestRsvpStatus,
} from '../../lib/events';
import { DownloadIcon, EditIcon, PlusIcon, TrashIcon } from '../Icons';

type GuestViewMode = 'list' | 'tables';

export function EventsGuestsTab({
  data,
  todayIso,
  readOnly,
  onAddGuest,
  onEditGuest,
  onDeleteGuest,
  onCycleRsvp,
  onToggleInviteSent,
  onExportGuestsCsv,
}: {
  data: EventData;
  todayIso: string;
  readOnly: boolean;
  onAddGuest: () => void;
  onEditGuest: (guest: EventGuest) => void;
  onDeleteGuest: (id: string) => void;
  onCycleRsvp: (id: string) => void;
  onToggleInviteSent: (id: string) => void;
  onExportGuestsCsv: () => void;
}) {
  const summary = summarizeEvent(data, todayIso);
  const [search, setSearch] = useState('');
  const [groupFilter, setGroupFilter] = useState<GuestGroup | 'all'>('all');
  const [rsvpFilter, setRsvpFilter] = useState<GuestRsvpStatus | 'all'>('all');
  const [viewMode, setViewMode] = useState<GuestViewMode>('list');

  const filtered = useMemo(() => {
    const q = search.trim().toLocaleLowerCase('pt-BR');
    return data.guests.filter((g) => {
      if (groupFilter !== 'all' && g.group !== groupFilter) return false;
      if (rsvpFilter !== 'all' && g.rsvp !== rsvpFilter) return false;
      if (!q) return true;
      return `${g.name} ${g.table ?? ''} ${g.dietary ?? ''} ${g.notes ?? ''}`.toLocaleLowerCase('pt-BR').includes(q);
    });
  }, [data.guests, groupFilter, rsvpFilter, search]);

  const tables = useMemo(() => {
    const map = new Map<string, EventGuest[]>();
    for (const g of filtered) {
      if (g.rsvp === 'recusado') continue;
      const key = g.table?.trim() || 'Sem mesa';
      const list = map.get(key) ?? [];
      list.push(g);
      map.set(key, list);
    }
    return [...map.entries()]
      .sort(([a], [b]) => {
        if (a === 'Sem mesa') return 1;
        if (b === 'Sem mesa') return -1;
        return a.localeCompare(b, 'pt-BR', { numeric: true });
      })
      .map(([tableName, list]) => ({
        tableName,
        guests: list,
        seats: list.reduce((sum, g) => sum + g.adults + g.children, 0),
        confirmedSeats: list
          .filter((g) => g.rsvp === 'confirmado')
          .reduce((sum, g) => sum + g.adults + g.children, 0),
      }));
  }, [filtered]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {/* KPI Strip */}
      <div className="ev-kpi-grid ev-kpi-grid--6">
        <div className="ev-kpi-card">
          <span className="ev-kpi-label">Total pessoas</span>
          <span className="ev-kpi-value">
            {summary.guestsTotalPeople}
            {data.expectedGuests > 0 ? ` / ${data.expectedGuests}` : ''}
          </span>
        </div>
        <div className="ev-kpi-card">
          <span className="ev-kpi-label">Confirmados</span>
          <span className="ev-kpi-value ev-kpi-value--ok">{summary.guestsConfirmedPeople}</span>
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
        </div>
        <div className="ev-kpi-card">
          <span className="ev-kpi-label">Restrições</span>
          <span className="ev-kpi-value">{summary.dietaryCount}</span>
        </div>
      </div>

      {/* Toolbar */}
      <div className="ev-toolbar">
        <input
          type="search"
          className="ev-search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Buscar convidado, mesa ou restrição..."
          aria-label="Buscar convidados"
        />
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
          <div className="ev-subtabs" role="tablist" aria-label="Visualização de convidados">
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === 'list'}
              className={`ev-subtab${viewMode === 'list' ? ' is-active' : ''}`}
              onClick={() => setViewMode('list')}
            >
              Lista
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === 'tables'}
              className={`ev-subtab${viewMode === 'tables' ? ' is-active' : ''}`}
              onClick={() => setViewMode('tables')}
            >
              Por mesas
            </button>
          </div>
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

      {/* RSVP Chips */}
      <div className="ev-chip-row" role="group" aria-label="Filtrar por RSVP">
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
      </div>

      {filtered.length === 0 ? (
        <div className="ev-empty">
          <strong>Nenhum convidado cadastrado ainda.</strong>
          <span>Controle confirmações (RSVP), adultos, crianças, convites enviados, restrições alimentares e mesas.</span>
        </div>
      ) : viewMode === 'tables' ? (
        <div className="ev-table-grid">
          {tables.map((tbl) => (
            <section key={tbl.tableName} className="ev-table-card">
              <div className="ev-table-head">
                <h3 className="ev-table-title">{tbl.tableName}</h3>
                <span className="ev-badge ev-badge--ok">
                  {tbl.seats} lugar{tbl.seats === 1 ? '' : 'es'}
                </span>
              </div>
              <span style={{ fontSize: '0.75rem', color: 'var(--ink-muted)' }}>
                {tbl.confirmedSeats} confirmado(s)
              </span>
              <ul className="ev-row-list">
                {tbl.guests.map((g) => (
                  <li key={g.id} className="ev-row" style={{ padding: '7px 9px' }}>
                    <div className="ev-row-body">
                      <span className="ev-row-title" style={{ fontSize: '0.83rem' }}>{g.name}</span>
                      <div className="ev-row-meta">
                        <span>{g.adults + g.children} pess.</span>
                        <span>{GUEST_RSVP_META[g.rsvp].label}</span>
                        {g.dietary && <span className="ev-badge ev-badge--warn">{g.dietary}</span>}
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      ) : (
        <ul className="ev-row-list">
          {filtered.map((g) => {
            const total = g.adults + g.children;
            const waUrl = buildWhatsAppUrl(g.phone);
            return (
              <li key={g.id} className="ev-row">
                <div className="ev-row-body">
                  <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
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
                      {total} pessoa{total === 1 ? '' : 's'} ({g.adults} adulto{g.adults === 1 ? '' : 's'}
                      {g.children > 0 ? `, ${g.children} criança${g.children === 1 ? '' : 's'}` : ''})
                    </span>
                    {g.table && <span className="ev-badge ev-badge--info">{g.table}</span>}
                    {g.dietary && <span className="ev-badge ev-badge--warn">{g.dietary}</span>}
                    {waUrl && (
                      <a className="ev-link-pill" href={waUrl} target="_blank" rel="noopener noreferrer">
                        WhatsApp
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
