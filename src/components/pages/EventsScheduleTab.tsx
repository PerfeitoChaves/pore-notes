import { useMemo, useState } from 'react';
import {
  EVENT_CATEGORIES,
  EVENT_PHASES,
  buildGoogleMapsUrl,
  buildWhatsAppUrlWithText,
  exportEventScheduleMarkdown,
  getEventCategoryMeta,
  sortScheduleBlocks,
  type EventCategoryId,
  type EventData,
  type EventDateItem,
  type EventMilestone,
  type EventMilestonePhase,
  type EventScheduleBlock,
  type ScheduleTrack,
} from '../../lib/events';
import { SCHEDULE_TRACK_META, computeScheduleMetrics } from '../../lib/eventsAnalytics';
import { plural } from '../../lib/plural';
import { ChevronDownIcon, CopyIcon, ExternalLinkIcon, MapPinIcon, PlusIcon, RefreshCwIcon } from '../Icons';
import { PoreMeter } from '../PoreMeter';
import { SegmentedControl } from '../SegmentedControl';
import { EventCheck, EventEmpty, EventRow, EventSearch, EventSection, EventSelect, EventWhen } from './EventsParts';

type ScheduleSubView = 'dates' | 'milestones' | 'day';
type MilestoneFilter = 'all' | 'pending' | 'overdue' | 'done' | 'high';

const STATUS_OPTIONS = [
  ['all', 'Todas'],
  ['pending', 'Abertas'],
  ['overdue', 'Atrasadas'],
  ['high', 'Prioridade alta'],
  ['done', 'Concluídas'],
] as const;

const TRACKS = ['cerimonia', 'festa', 'noivos', 'bastidores'] as const;

function formatDuration(mins: number): string {
  if (mins < 60) return `${mins} min`;
  const m = mins % 60;
  return `${Math.floor(mins / 60)}h${m > 0 ? String(m).padStart(2, '0') : ''}`;
}

export function EventsScheduleTab({
  title,
  data,
  todayIso,
  readOnly,
  onToggleDate,
  onAddDate,
  onEditDate,
  onDeleteDate,
  onToggleMilestone,
  onQuickAddMilestone,
  onAddMilestone,
  onEditMilestone,
  onDeleteMilestone,
  onRecalculateMilestones,
  onToggleScheduleBlock,
  onAddScheduleBlock,
  onEditScheduleBlock,
  onDeleteScheduleBlock,
  onNotify,
}: {
  title: string;
  data: EventData;
  todayIso: string;
  readOnly: boolean;
  onToggleDate: (id: string) => void;
  onAddDate: () => void;
  onEditDate: (item: EventDateItem) => void;
  onDeleteDate: (id: string) => void;
  onToggleMilestone: (id: string) => void;
  onQuickAddMilestone: (phase: EventMilestonePhase, title: string) => void;
  onAddMilestone: (phase: EventMilestonePhase) => void;
  onEditMilestone: (item: EventMilestone) => void;
  onDeleteMilestone: (id: string) => void;
  onRecalculateMilestones: () => void;
  onToggleScheduleBlock: (id: string) => void;
  onAddScheduleBlock: () => void;
  onEditScheduleBlock: (item: EventScheduleBlock) => void;
  onDeleteScheduleBlock: (id: string) => void;
  onNotify?: (msg: string) => void;
}) {
  const [subView, setSubView] = useState<ScheduleSubView>('milestones');
  const [status, setStatus] = useState<MilestoneFilter>('all');
  const [category, setCategory] = useState<EventCategoryId | 'all'>('all');
  const [phaseFilter, setPhaseFilter] = useState<EventMilestonePhase | 'all'>('all');
  const [search, setSearch] = useState('');
  const [closed, setClosed] = useState<Partial<Record<EventMilestonePhase, boolean>>>({});
  const [track, setTrack] = useState<ScheduleTrack | 'all'>('all');
  const [drafts, setDrafts] = useState<Partial<Record<EventMilestonePhase, string>>>({});

  const vendorMap = useMemo(() => new Map(data.vendors.map((v) => [v.id, v])), [data.vendors]);
  const dates = useMemo(() => [...data.dates].sort((a, b) => a.date.localeCompare(b.date)), [data.dates]);
  const schedule = useMemo(() => sortScheduleBlocks(data.schedule), [data.schedule]);
  const metrics = useMemo(() => computeScheduleMetrics(schedule), [schedule]);
  const visibleSchedule = schedule.filter((s) => track === 'all' || (s.track ?? 'cerimonia') === track);

  const handleCopySchedule = async () => {
    try {
      await navigator.clipboard.writeText(exportEventScheduleMarkdown(data, title));
      onNotify?.('Roteiro copiado em Markdown!');
    } catch {
      onNotify?.('Não foi possível copiar automaticamente.');
    }
  };

  const doneTasks = data.milestones.filter((m) => m.done).length;
  const query = search.trim().toLocaleLowerCase('pt-BR');
  const filtering = status !== 'all' || category !== 'all' || query !== '';
  const phases = EVENT_PHASES.filter((p) => phaseFilter === 'all' || p.id === phaseFilter)
    .map((phase) => {
      const all = data.milestones.filter((m) => m.phase === phase.id);
      const visible = all.filter((m) => {
        if (status === 'pending' && m.done) return false;
        if (status === 'done' && !m.done) return false;
        if (status === 'high' && m.priority !== 'alta') return false;
        if (status === 'overdue' && (m.done || !m.dueDate || m.dueDate >= todayIso)) return false;
        if (category !== 'all' && m.category !== category) return false;
        return !query || `${m.title} ${m.owner ?? ''} ${m.notes ?? ''}`.toLocaleLowerCase('pt-BR').includes(query);
      });
      return { phase, all, visible };
    })
    .filter(({ visible }) => !filtering || visible.length > 0);

  const dateRow = (d: EventDateItem) => {
    const vendor = d.vendorId ? vendorMap.get(d.vendorId) : undefined;
    const mapsUrl = buildGoogleMapsUrl(d.location);
    return (
      <EventRow
        key={d.id}
        item={d.id}
        name={d.title}
        done={d.done}
        check={<EventCheck done={d.done} disabled={readOnly} label={d.done ? `Reabrir ${d.title}` : `Concluir ${d.title}`} onToggle={() => onToggleDate(d.id)} />}
        title={d.title}
        meta={(d.location || vendor) && <>{d.location && <span>{d.location}</span>}{vendor && <span>{vendor.vendorName}, {vendor.itemName}</span>}</>}
        note={d.notes}
        links={mapsUrl && (
          <a className="ev-icon-btn ev-icon-btn--bare" href={mapsUrl} target="_blank" rel="noopener noreferrer" aria-label={`Abrir ${d.location} no mapa`} title="Abrir no mapa">
            <MapPinIcon size={14} />
          </a>
        )}
        side={<EventWhen date={d.date} time={d.time} todayIso={todayIso} done={d.done} />}
        late={!d.done && d.date < todayIso}
        onEdit={readOnly ? undefined : () => onEditDate(d)}
        onDelete={readOnly ? undefined : () => onDeleteDate(d.id)}
      />
    );
  };
  const openDates = dates.filter((d) => !d.done);
  const doneDates = dates.filter((d) => d.done);

  return (
    <div className="ev-stack">
      <div className="ev-toolbar">
        <SegmentedControl
          options={[
            { value: 'dates' as const, label: `Datas importantes (${data.dates.length})` },
            { value: 'milestones' as const, label: `Cronograma (${doneTasks}/${data.milestones.length})` },
            { value: 'day' as const, label: `Roteiro do dia (${data.schedule.length})` },
          ]}
          value={subView}
          onChange={setSubView}
          ariaLabel="Visões de datas e cronograma"
          className="ev-subtabs"
        />

        <div className="ev-toolbar-actions">
          {subView === 'dates' && !readOnly && (
            <button type="button" className="ev-btn ev-btn--primary" onClick={onAddDate}>
              <PlusIcon size={14} />
              <span>Nova data</span>
            </button>
          )}
          {subView === 'milestones' && !readOnly && (
            <>
              {doneTasks < data.milestones.length && (
                <button
                  type="button"
                  className="ev-btn ev-btn--ghost"
                  title="Refaz os prazos das tarefas abertas a partir da data do evento"
                  onClick={onRecalculateMilestones}
                >
                  <RefreshCwIcon size={14} />
                  <span>Recalcular prazos</span>
                </button>
              )}
              <button type="button" className="ev-btn ev-btn--primary" onClick={() => onAddMilestone(phaseFilter === 'all' ? '6-9m' : phaseFilter)}>
                <PlusIcon size={14} />
                <span>Nova tarefa</span>
              </button>
            </>
          )}
          {subView === 'day' && (
            <>
              {schedule.length > 0 && (
                <button type="button" className="ev-btn ev-btn--ghost" onClick={() => void handleCopySchedule()}>
                  <CopyIcon size={14} />
                  <span>Copiar roteiro</span>
                </button>
              )}
              {!readOnly && (
                <button type="button" className="ev-btn ev-btn--primary" onClick={onAddScheduleBlock}>
                  <PlusIcon size={14} />
                  <span>Novo bloco</span>
                </button>
              )}
            </>
          )}
        </div>
      </div>

      {subView === 'dates' && (
        dates.length === 0 ? (
          <EventEmpty title="Nenhuma data importante ainda.">
            Degustação, prova de roupa, cartório, ensaio, reunião com fornecedor: o que tem dia marcado entra aqui.
          </EventEmpty>
        ) : (
          <div className="ev-sections">
            {openDates.length > 0 && (
              <EventSection title="Próximas" count={openDates.length}>
                <ul className="ev-list">{openDates.map(dateRow)}</ul>
              </EventSection>
            )}
            {doneDates.length > 0 && (
              <EventSection title="Concluídas" count={doneDates.length}>
                <ul className="ev-list">{doneDates.map(dateRow)}</ul>
              </EventSection>
            )}
          </div>
        )
      )}

      {subView === 'milestones' && (
        <>
          <div className="ev-toolbar-filters">
            <EventSearch value={search} onChange={setSearch} label="Buscar tarefa ou responsável" />
            <EventSelect
              label="Filtrar tarefas por fase"
              value={phaseFilter}
              onChange={setPhaseFilter}
              options={[['all', 'Todas as fases'], ...EVENT_PHASES.map((p) => [p.id, p.label] as const)]}
            />
            <EventSelect label="Filtrar tarefas por status" value={status} onChange={setStatus} options={STATUS_OPTIONS} />
            <EventSelect
              label="Filtrar tarefas por categoria"
              value={category}
              onChange={setCategory}
              options={[['all', 'Todas as categorias'], ...EVENT_CATEGORIES.map((c) => [c.id, c.shortLabel] as const)]}
            />
          </div>

          {phases.length === 0 && <EventEmpty title="Nenhuma tarefa com esses filtros." />}

          <div className="ev-sections">
            {phases.map(({ phase, all, visible }) => {
              const done = all.filter((m) => m.done).length;
              const isClosed = Boolean(closed[phase.id]);
              const draft = drafts[phase.id] ?? '';
              return (
                <EventSection
                  key={phase.id}
                  title={phase.label}
                  count={all.length > 0 ? `${done} de ${all.length}` : undefined}
                  action={
                    <span className="ev-phase-side">
                      <PoreMeter done={done} total={all.length} label={`${done} de ${all.length} tarefas concluídas`} />
                      <button
                        type="button"
                        className={`ev-icon-btn ev-icon-btn--bare ev-fold${isClosed ? ' is-closed' : ''}`}
                        aria-expanded={!isClosed}
                        aria-label={isClosed ? `Abrir ${phase.label}` : `Recolher ${phase.label}`}
                        onClick={() => setClosed((prev) => ({ ...prev, [phase.id]: !isClosed }))}
                      >
                        <ChevronDownIcon size={14} />
                      </button>
                    </span>
                  }
                >
                  {!isClosed && visible.length > 0 && (
                    <ul className="ev-list">
                      {visible.map((m) => (
                        <EventRow
                          key={m.id}
                          name={m.title}
                          done={m.done}
                          check={<EventCheck done={m.done} disabled={readOnly} label={m.done ? `Reabrir ${m.title}` : `Concluir ${m.title}`} onToggle={() => onToggleMilestone(m.id)} />}
                          title={m.title}
                          meta={(m.category || m.owner || (m.priority === 'alta' && !m.done)) && (
                            <>
                              {m.priority === 'alta' && !m.done && <span className="ev-txt-warn">Prioridade alta</span>}
                              {m.category && <span>{getEventCategoryMeta(m.category).shortLabel}</span>}
                              {m.owner && <span>{m.owner}</span>}
                            </>
                          )}
                          note={m.notes}
                          side={m.dueDate && <EventWhen date={m.dueDate} todayIso={todayIso} done={m.done} />}
                          late={!m.done && Boolean(m.dueDate && m.dueDate < todayIso)}
                          onEdit={readOnly ? undefined : () => onEditMilestone(m)}
                          onDelete={readOnly ? undefined : () => onDeleteMilestone(m.id)}
                        />
                      ))}
                    </ul>
                  )}
                  {!isClosed && !readOnly && !filtering && (
                    <form
                      className="ev-add-line"
                      onSubmit={(e) => {
                        e.preventDefault();
                        const text = draft.trim();
                        if (!text) return;
                        onQuickAddMilestone(phase.id, text);
                        setDrafts((prev) => ({ ...prev, [phase.id]: '' }));
                      }}
                    >
                      <PlusIcon size={14} />
                      <input
                        placeholder="Adicionar tarefa"
                        aria-label={`Adicionar tarefa em ${phase.label}`}
                        value={draft}
                        onChange={(e) => setDrafts((prev) => ({ ...prev, [phase.id]: e.target.value }))}
                      />
                      {draft.trim() && <button type="submit" className="ev-btn ev-btn--sm">Adicionar</button>}
                    </form>
                  )}
                </EventSection>
              );
            })}
          </div>
        </>
      )}

      {subView === 'day' && (
        schedule.length === 0 ? (
          <EventEmpty title="O roteiro do dia está vazio.">
            Monte o minuto a minuto, da montagem à última música, e mande para o cerimonial e os fornecedores.
          </EventEmpty>
        ) : (
          <EventSection
            title="O dia"
            count={formatDuration(metrics.totalMinutes)}
            action={
              <EventSelect
                label="Filtrar trilha do roteiro"
                value={track}
                onChange={setTrack}
                options={[['all', 'Todas as trilhas'], ...TRACKS.map((id) => [id, SCHEDULE_TRACK_META[id].label] as const)]}
              />
            }
          >
            <p className="ev-more-line">
              {metrics.doneCount} de {plural(schedule.length, 'bloco concluído', 'blocos concluídos')}
              {metrics.overlaps.size > 0 && (
                <span className="ev-txt-warn">, {plural(metrics.overlaps.size, 'com horário sobreposto', 'com horários sobrepostos')}</span>
              )}
            </p>
            {visibleSchedule.length === 0 ? (
              <EventEmpty title="Nada nesta trilha." />
            ) : (
              <ul className="ev-list">
                {visibleSchedule.map((block) => {
                  const vendor = block.vendorId ? vendorMap.get(block.vendorId) : undefined;
                  const mins = metrics.durationsById.get(block.id) ?? 0;
                  const vendorWa = vendor
                    ? buildWhatsAppUrlWithText(vendor.phone, `Olá! Sobre o roteiro de "${title}" às ${block.startTime} (${block.title}).`)
                    : undefined;
                  return (
                    <EventRow
                      key={block.id}
                      name={block.title}
                      done={block.done}
                      check={
                        <>
                          <span className="ev-item-time">
                            <strong>{block.startTime}</strong>
                            {block.endTime && <span>até {block.endTime}</span>}
                          </span>
                          <EventCheck
                            done={Boolean(block.done)}
                            disabled={readOnly}
                            label={block.done ? `Desmarcar ${block.title}` : `Concluir ${block.title}`}
                            onToggle={() => onToggleScheduleBlock(block.id)}
                          />
                        </>
                      }
                      title={block.title}
                      meta={
                        <>
                          <span>{SCHEDULE_TRACK_META[block.track ?? 'cerimonia'].label}</span>
                          {block.location && <span>{block.location}</span>}
                          {block.owner && <span>{block.owner}</span>}
                          {vendor && <span>{vendor.vendorName}, {vendor.itemName}</span>}
                          {block.musicCue && <span>Música: {block.musicCue}</span>}
                          {metrics.overlaps.has(block.id) && <span className="ev-txt-warn">Junto com outro bloco</span>}
                        </>
                      }
                      note={block.notes}
                      links={vendorWa && (
                        <a className="ev-icon-btn ev-icon-btn--bare" href={vendorWa} target="_blank" rel="noopener noreferrer" aria-label={`Falar com ${vendor?.vendorName} no WhatsApp`} title="WhatsApp">
                          <ExternalLinkIcon size={14} />
                        </a>
                      )}
                      side={mins > 0 && block.endTime ? <span>{formatDuration(mins)}</span> : undefined}
                      onEdit={readOnly ? undefined : () => onEditScheduleBlock(block)}
                      onDelete={readOnly ? undefined : () => onDeleteScheduleBlock(block.id)}
                    />
                  );
                })}
              </ul>
            )}
          </EventSection>
        )
      )}
    </div>
  );
}
