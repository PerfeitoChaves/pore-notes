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
import { plural } from '../../lib/plural';
import type { MenuEntry } from '../ContextMenu';
import { CopyIcon, DownloadIcon, EditIcon, ExternalLinkIcon, PlusIcon, TrashIcon, UploadIcon } from '../Icons';
import { SegmentedControl } from '../SegmentedControl';
import { EventGuestField, SeatingTableVisual } from './EventsCharts';
import { EventEmpty, EventFigure, EventRow, EventSearch, EventSection, EventSelect } from './EventsParts';

type GuestViewMode = 'list' | 'tables' | 'catering';
const GUEST_VIEW_OPTIONS = [
  { value: 'list' as const, label: 'Lista' },
  { value: 'tables' as const, label: 'Por mesas' },
  { value: 'catering' as const, label: 'Para o buffet' },
];
const RSVP_OPTIONS = [
  ['all', 'Todas as respostas'],
  ['confirmado', 'Confirmados'],
  ['pendente', 'Pendentes'],
  ['recusado', 'Recusados'],
] as const;
const PRIORITY_OPTIONS = [
  ['all', 'Todas as listas'],
  ['A', 'Lista A'],
  ['B', 'Lista B'],
  ['C', 'Lista C'],
] as const;
const plates = (n: number) => n.toLocaleString('pt-BR');
/** People in one invitation. */
const peopleOf = (g: EventGuest) => g.adults + g.children + (g.babies ?? 0);

function peopleText(g: EventGuest): string {
  const babies = g.babies ?? 0;
  if (g.children === 0 && babies === 0) return plural(g.adults, 'pessoa', 'pessoas');
  return [
    g.adults > 0 && plural(g.adults, 'adulto', 'adultos'),
    g.children > 0 && plural(g.children, 'criança', 'crianças'),
    babies > 0 && plural(babies, 'bebê', 'bebês'),
  ].filter(Boolean).join(', ');
}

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
  showTables = true,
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
  showTables?: boolean;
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

  const viewOptions = useMemo(
    () => (showTables ? GUEST_VIEW_OPTIONS : GUEST_VIEW_OPTIONS.filter((o) => o.value !== 'tables')),
    [showTables],
  );
  const activeViewMode: GuestViewMode = !showTables && viewMode === 'tables' ? 'list' : viewMode;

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
        const seats = list.reduce((sum, g) => sum + peopleOf(g), 0);
        const confirmedSeats = list
          .filter((g) => g.rsvp === 'confirmado')
          .reduce((sum, g) => sum + peopleOf(g), 0);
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

  const handleCopyCatering = async () => {
    try {
      await navigator.clipboard.writeText(exportEventCateringBrief(data, title));
      onNotify?.('Resumo para o buffet copiado!');
    } catch {
      onNotify?.('Não foi possível copiar automaticamente.');
    }
  };

  const guestMenu = (g: EventGuest) => (): (MenuEntry | false)[] => {
    const next = PRIORITY_NEXT[g.priority ?? 'B'];
    return [
      { label: 'Editar convidado', onSelect: () => onEditGuest(g) },
      { label: 'Save the date enviado', checked: Boolean(g.saveTheDateSent), onSelect: () => onToggleSaveTheDate(g.id) },
      { label: 'Convite enviado', checked: Boolean(g.inviteSent), onSelect: () => onToggleInviteSent(g.id) },
      { label: `Passar para a lista ${next}`, onSelect: () => onCyclePriority(g.id) },
      showTables && allTableNames.length > 0 && {
        label: 'Mesa',
        submenu: [
          { label: 'Sem mesa', checked: !g.table?.trim(), onSelect: () => onAssignGuestTable(g.id, '') },
          ...allTableNames.map((name) => ({
            label: name,
            checked: g.table?.trim() === name,
            onSelect: () => onAssignGuestTable(g.id, name),
          })),
        ],
      },
      { kind: 'separator' },
      { label: 'Excluir', danger: true, onSelect: () => onDeleteGuest(g.id) },
    ];
  };

  const askUrl = (g: EventGuest) => buildWhatsAppUrlWithText(g.phone, buildRsvpWhatsAppMessage(title, data, g));

  return (
    <div className="ev-stack">
      <div className="ev-toolbar">
        <SegmentedControl
          options={viewOptions}
          value={activeViewMode}
          onChange={setViewMode}
          ariaLabel="Visualização de convidados"
          className="ev-subtabs"
        />
        <div className="ev-toolbar-actions">
          {data.guests.length > 0 && (
            <button type="button" className="ev-btn ev-btn--ghost" title="Baixar a lista em planilha" onClick={onExportGuestsCsv}>
              <DownloadIcon size={14} />
              <span>CSV</span>
            </button>
          )}
          {!readOnly && (
            <>
              <button type="button" className="ev-btn ev-btn--ghost" onClick={onOpenBulkImport}>
                <UploadIcon size={14} />
                <span>Importar lista</span>
              </button>
              <button type="button" className="ev-btn ev-btn--primary" onClick={onAddGuest}>
                <PlusIcon size={14} />
                <span>Novo convidado</span>
              </button>
            </>
          )}
        </div>
      </div>

      {data.guests.length > 0 && activeViewMode !== 'catering' && (
        <section className="ev-lead" aria-label="Resumo dos convidados">
          <h2 className="ev-lead-title">
            {data.expectedGuests > 0
              ? `${summary.guestsConfirmedPeople} de ${data.expectedGuests} confirmados`
              : plural(summary.guestsConfirmedPeople, 'confirmado', 'confirmados')}
          </h2>
          <p className="ev-lead-sub">
            {[
              `Na lista: ${[
                plural(summary.guestsAdultsPeople, 'adulto', 'adultos'),
                summary.guestsChildrenPeople > 0 && plural(summary.guestsChildrenPeople, 'criança', 'crianças'),
                summary.guestsBabiesPeople > 0 && plural(summary.guestsBabiesPeople, 'bebê', 'bebês'),
              ].filter(Boolean).join(', ')}.`,
              summary.guestsDeclinedPeople > 0 && `${plural(summary.guestsDeclinedPeople, 'recusou', 'recusaram')}.`,
              `Convites enviados: ${summary.invitesSentCount} de ${data.guests.length}.`,
            ].filter(Boolean).join(' ')}
          </p>
          <EventGuestField guests={data.guests} expected={data.expectedGuests} />
        </section>
      )}

      {activeViewMode === 'catering' ? (
        <div className="ev-sections">
          <section className="ev-metric-strip" aria-label="Confirmados para o buffet">
            <EventFigure label="Adultos" value={catering.adultsConfirmed} sub={`de ${catering.adultsTotal} na lista`} />
            <EventFigure label="Crianças" value={catering.childrenConfirmed} sub={`de ${catering.childrenTotal}, contam meia`} />
            <EventFigure label="Bebês de colo" value={catering.babiesConfirmed} sub={`de ${catering.babiesTotal}, não contam`} />
            <EventFigure label="Pratos" value={plates(catering.buffetEquivalentConfirmed)} sub={`${plates(catering.buffetEquivalentTotal)} se todos vierem`} />
          </section>
          <EventSection
            title="Restrições alimentares"
            count={catering.dietaryGroups.length || undefined}
            action={
              <button type="button" className="ev-link-action" onClick={() => void handleCopyCatering()}>
                <CopyIcon size={12} /> Copiar resumo
              </button>
            }
          >
            {catering.dietaryGroups.length === 0 ? (
              <EventEmpty title="Nenhuma restrição cadastrada.">
                Vegano, sem glúten, alergia: coloque na ficha de cada convidado e a conta aparece aqui.
              </EventEmpty>
            ) : (
              <ul className="ev-list">
                {catering.dietaryGroups.map((dg) => (
                  <EventRow
                    key={dg.label}
                    name={dg.label}
                    title={dg.label}
                    meta={<span>{dg.guestNames.join(', ')}</span>}
                    side={<strong>{plural(dg.count, 'pessoa', 'pessoas')}</strong>}
                  />
                ))}
              </ul>
            )}
          </EventSection>
        </div>
      ) : activeViewMode === 'tables' ? (
        <div className="ev-sections">
          {!readOnly && (
            <form
              className="ev-make-tables"
              onSubmit={(e) => {
                e.preventDefault();
                onGenerateTables(
                  Math.max(1, Math.min(80, Math.round(Number(genTableCount) || 10))),
                  Math.max(2, Math.min(40, Math.round(Number(genTableCap) || 8))),
                );
              }}
            >
              <span>Criar</span>
              <input type="number" min="1" max="80" className="ev-input" value={genTableCount} onChange={(e) => setGenTableCount(e.target.value)} aria-label="Quantidade de mesas" />
              <span>mesas de</span>
              <input type="number" min="2" max="40" className="ev-input" value={genTableCap} onChange={(e) => setGenTableCap(e.target.value)} aria-label="Lugares por mesa" />
              <span>lugares</span>
              <button type="submit" className="ev-btn ev-btn--sm">Gerar mesas</button>
              <button type="button" className="ev-link-action" onClick={onAddTable}>
                <PlusIcon size={12} /> Nova mesa
              </button>
            </form>
          )}

          {unseatedGuests.length > 0 && (
            <EventSection title="Sem mesa" count={unseatedGuests.length}>
              <ul className="ev-list ev-list--two">
                {unseatedGuests.map((g) => (
                  <EventRow
                    key={g.id}
                    name={g.name}
                    title={g.name}
                    meta={<span>{peopleText(g)}</span>}
                    side={!readOnly && allTableNames.length > 0 && (
                      <EventSelect
                        label={`Alocar ${g.name} em uma mesa`}
                        value=""
                        onChange={(name: string) => name && onAssignGuestTable(g.id, name)}
                        options={[['', 'Escolher mesa'], ...allTableNames.map((name) => [name, name] as const)]}
                      />
                    )}
                  />
                ))}
              </ul>
            </EventSection>
          )}

          {tables.length === 0 ? (
            <EventEmpty title="Nenhuma mesa ainda.">Gere várias de uma vez ou escreva a mesa na ficha do convidado.</EventEmpty>
          ) : (
            <EventSection title="Mesas" count={tables.length}>
              <div className="ev-table-grid">
                {tables.map((tbl) => {
                  const over = tbl.seats > tbl.capacity;
                  return (
                    <section key={tbl.tableName} className={`ev-table-card${over ? ' is-over' : ''}`}>
                      <div className="ev-table-head">
                        <h3 className="ev-table-title">{tbl.tableName}</h3>
                        {!readOnly && tbl.config && (
                          <span>
                            <button type="button" className="ev-icon-btn ev-icon-btn--bare" aria-label={`Editar ${tbl.tableName}`} onClick={() => onEditTable(tbl.config!)}>
                              <EditIcon size={14} />
                            </button>
                            <button type="button" className="ev-icon-btn ev-icon-btn--bare ev-icon-btn--danger" aria-label={`Excluir ${tbl.tableName}`} onClick={() => onDeleteTable(tbl.config!.id)}>
                              <TrashIcon size={14} />
                            </button>
                          </span>
                        )}
                      </div>
                      <p className="ev-table-facts">
                        <span className={over ? 'ev-txt-danger' : undefined}>{plural(tbl.seats, 'lugar', 'lugares')}</span>
                        <span>{over ? `passou ${tbl.seats - tbl.capacity} da capacidade` : `cabem ${tbl.capacity}`}</span>
                        {tbl.config?.zone && <span>{tbl.config.zone}</span>}
                      </p>
                      <SeatingTableVisual shape={tbl.shape} capacity={tbl.capacity} confirmedSeats={tbl.confirmedSeats} pendingSeats={tbl.pendingSeats} />
                      {tbl.guests.length > 0 && (
                        <ul className="ev-table-guests">
                          {tbl.guests.map((g) => (
                            <li key={g.id}>
                              <span>{g.name}{g.dietary && <em> {g.dietary}</em>}</span>
                              <span className={`ev-rsvp ev-rsvp--${g.rsvp}`}>{peopleOf(g)}<span className="ev-sr"> {GUEST_RSVP_META[g.rsvp].label}</span></span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </section>
                  );
                })}
              </div>
            </EventSection>
          )}
        </div>
      ) : data.guests.length === 0 ? (
        <EventEmpty title="Nenhum convidado ainda.">Cole vários nomes de uma vez em “Importar lista” ou adicione um por um.</EventEmpty>
      ) : (
        <>
          <div className="ev-toolbar-filters">
            <EventSearch value={search} onChange={setSearch} label="Buscar convidado, mesa, presente ou restrição" />
            <EventSelect label="Filtrar por grupo" value={groupFilter} onChange={setGroupFilter} options={[['all', 'Todos os grupos'], ...GUEST_GROUPS.map((g) => [g.id, g.label] as const)]} />
            <EventSelect label="Filtrar por RSVP" value={rsvpFilter} onChange={setRsvpFilter} options={RSVP_OPTIONS} />
            <EventSelect label="Filtrar por prioridade" value={priorityFilter} onChange={setPriorityFilter} options={PRIORITY_OPTIONS} />
          </div>
          {filtered.length === 0 ? (
            <EventEmpty title="Nenhum convidado com esses filtros." />
          ) : (
            <ul className="ev-list ev-guests">
              {filtered.map((g) => {
                const waUrl = askUrl(g);
                const priority = g.priority ?? 'B';
                return (
                  <EventRow
                    key={g.id}
                    name={g.name}
                    title={g.name}
                    meta={
                      <>
                        <span>{getGuestGroupLabel(g.group)}</span>
                        <span>{peopleText(g)}</span>
                        {showTables && g.table?.trim() && <span>{g.table}</span>}
                        {priority !== 'B' && <span>Lista {priority}</span>}
                        {g.dietary && <span className="ev-txt-warn">{g.dietary}</span>}
                        {g.inviteSent ? <span>Convite enviado</span> : g.saveTheDateSent && <span>Save the date enviado</span>}
                        {g.giftReceived && <span>Presente: {g.giftReceived}{g.thankYouSent ? ', agradecido' : ''}</span>}
                      </>
                    }
                    links={waUrl && (
                      <a className="ev-icon-btn ev-icon-btn--bare" href={waUrl} target="_blank" rel="noopener noreferrer" aria-label={`Pedir confirmação a ${g.name} no WhatsApp`} title="Pedir confirmação no WhatsApp">
                        <ExternalLinkIcon size={14} />
                      </a>
                    )}
                    side={
                      <button type="button" className={`ev-rsvp ev-rsvp--${g.rsvp}`} disabled={readOnly} title="Clique para alternar RSVP" onClick={() => onCycleRsvp(g.id)}>
                        {GUEST_RSVP_META[g.rsvp].label}
                      </button>
                    }
                    onOpen={readOnly ? undefined : () => onEditGuest(g)}
                    menu={readOnly ? undefined : guestMenu(g)}
                  />
                );
              })}
            </ul>
          )}
        </>
      )}
    </div>
  );
}

export { PRIORITY_NEXT };
