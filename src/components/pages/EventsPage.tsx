import '../../styles/events.css';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTodayIso } from '../../hooks/useTodayIso';
import {
  GUEST_RSVP_META,
  exportEventBudgetCsv,
  exportEventGuestsCsv,
  exportEventToMarkdown,
  formatCountdownLabel,
  formatEventDatePt,
  isVendorContracted,
  makeEventItemId,
  parseEventsData,
  summarizeEvent,
  weddingCategoryBudgets,
  type EventCategoryId,
  type EventColorSwatch,
  type EventContribution,
  type EventCoverTheme,
  type EventDateItem,
  type EventGuest,
  type EventMilestone,
  type EventMilestonePhase,
  type EventMusicCue,
  type EventPackingItem,
  type EventPresetKind,
  type EventScheduleBlock,
  type EventTableConfig,
  type EventVendor,
  type EventVendorPayment,
  type VendorStatus,
} from '../../lib/events';
import {
  exportEventDossierMarkdown,
  recalculateWeddingMilestoneDates,
} from '../../lib/eventsAnalytics';
import type { Note } from '../../types/note';
import {
  DownloadIcon,
  EditIcon,
  ListChecksIcon,
  LockIcon,
  MoreHorizontalIcon,
  PlusIcon,
  TrashIcon,
  UnlockIcon,
  WalletIcon,
} from '../Icons';
import type { PinModalMode } from '../PinModal';
import { EventPresetBadge, EventPresetIcon } from './EventIcons';
import { EventsFinancesTab } from './EventsFinancesTab';
import { EventsGuestsTab, PRIORITY_NEXT } from './EventsGuestsTab';
import {
  BulkGuestsModal,
  ContributionModal,
  CreateEventModal,
  EventSettingsModal,
  GuestModal,
  ImportantDateModal,
  MilestoneModal,
  ScheduleBlockModal,
  TableConfigModal,
  VendorModal,
  type CreateEventFormValues,
} from './EventsModals';
import { EventsOverviewTab, type EventsTabId } from './EventsOverviewTab';
import { EventsScheduleTab } from './EventsScheduleTab';
import { EventsStudioTab } from './EventsStudioTab';
import { EventsVendorsTab } from './EventsVendorsTab';
import { useNoteJsonState } from './useNoteJsonState';

export interface EventsPageProps {
  note: Note;
  allEventNotes?: readonly Note[];
  readOnly?: boolean;
  isProtected?: boolean;
  onUpdateTitle: (title: string) => void;
  onUpdateContent: (content: string) => void;
  onCreateEventPage?: (opts: {
    preset: EventPresetKind;
    title: string;
    subtitle?: string;
    eventDate?: string;
    expectedGuests?: number;
    totalBudgetCents?: number;
  }) => void;
  onDeleteEventPage?: (noteId: string) => void;
  onSelectEventBook?: (noteId: string) => void;
  onSyncPaymentsToFinances?: (args: {
    eventTitle: string;
    entries: readonly { vendor: EventVendor; payment: EventVendorPayment }[];
  }) => Record<string, { financeNoteId: string; financeItemId: string }> | null;
  onLockNow?: () => void;
  onOpenPinModal?: (mode: PinModalMode) => void;
  onNotify?: (msg: string) => void;
}

const TABS: readonly { id: EventsTabId; label: string }[] = [
  { id: 'overview', label: 'Visão Geral' },
  { id: 'schedule', label: 'Cronograma' },
  { id: 'vendors', label: 'Fornecedores' },
  { id: 'finances', label: 'Orçamento' },
  { id: 'guests', label: 'Convidados' },
  { id: 'studio', label: 'Dossiê' },
];

function triggerDownload(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function safeSlug(raw: string): string {
  return (
    (raw || 'evento')
      .toLocaleLowerCase('pt-BR')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || 'evento'
  );
}

export function EventsPage({
  note,
  allEventNotes,
  readOnly = false,
  isProtected = false,
  onUpdateTitle,
  onUpdateContent,
  onCreateEventPage,
  onDeleteEventPage,
  onSelectEventBook,
  onSyncPaymentsToFinances,
  onLockNow,
  onOpenPinModal,
  onNotify,
}: EventsPageProps) {
  const [data, commit] = useNoteJsonState(
    note.id,
    note.content,
    parseEventsData,
    onUpdateContent,
  );
  const todayIso = useTodayIso();
  const [activeTab, setActiveTab] = useState<EventsTabId>('overview');
  const [vendorInitialCat, setVendorInitialCat] = useState<EventCategoryId | 'all'>('all');
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  // Modals
  const [createOpen, setCreateOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [bulkGuestsOpen, setBulkGuestsOpen] = useState(false);
  const [contributionOpen, setContributionOpen] = useState(false);
  const [vendorModal, setVendorModal] = useState<{
    open: boolean;
    item: EventVendor | null;
    defaultCategory?: EventCategoryId;
    defaultItemName?: string;
  }>({ open: false, item: null });
  const [milestoneModal, setMilestoneModal] = useState<{
    open: boolean;
    item: EventMilestone | null;
    defaultPhase?: EventMilestonePhase;
  }>({ open: false, item: null });
  const [dateModal, setDateModal] = useState<{ open: boolean; item: EventDateItem | null }>({
    open: false,
    item: null,
  });
  const [scheduleModal, setScheduleModal] = useState<{
    open: boolean;
    item: EventScheduleBlock | null;
  }>({ open: false, item: null });
  const [guestModal, setGuestModal] = useState<{ open: boolean; item: EventGuest | null }>({
    open: false,
    item: null,
  });
  const [tableModal, setTableModal] = useState<{ open: boolean; item: EventTableConfig | null }>({
    open: false,
    item: null,
  });

  useEffect(() => {
    if (!menuOpen) return;
    const onOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', onOutside);
    return () => window.removeEventListener('mousedown', onOutside);
  }, [menuOpen]);

  const summary = useMemo(() => summarizeEvent(data, todayIso), [data, todayIso]);

  const allTableNames = useMemo(() => {
    const names = new Set<string>((data.tables ?? []).map((t) => t.name));
    for (const g of data.guests) {
      if (g.table?.trim()) names.add(g.table.trim());
    }
    return [...names].sort((a, b) => a.localeCompare(b, 'pt-BR', { numeric: true }));
  }, [data.tables, data.guests]);

  const eventStats = useMemo(() => {
    if (!allEventNotes || allEventNotes.length === 0) return [];
    return allEventNotes.map((en) => {
      const parsed = en.id === note.id ? data : parseEventsData(en.content);
      const sum = summarizeEvent(parsed, todayIso);
      return {
        note: en,
        preset: parsed.preset,
        label: en.title.trim() || 'Evento',
        countdown: formatCountdownLabel(sum.countdownDays),
      };
    });
  }, [allEventNotes, data, note.id, todayIso]);

  /* ────────── Mutations ────────── */

  const handleToggleDate = (id: string) => {
    commit((prev) => ({
      ...prev,
      dates: prev.dates.map((d) => (d.id === id ? { ...d, done: !d.done } : d)),
    }));
  };

  const handleSaveDate = (item: EventDateItem) => {
    commit((prev) => {
      const exists = prev.dates.some((d) => d.id === item.id);
      return {
        ...prev,
        dates: exists ? prev.dates.map((d) => (d.id === item.id ? item : d)) : [...prev.dates, item],
      };
    });
    setDateModal({ open: false, item: null });
  };

  const handleDeleteDate = (id: string) => {
    commit((prev) => ({ ...prev, dates: prev.dates.filter((d) => d.id !== id) }));
    setDateModal({ open: false, item: null });
  };

  const handleToggleMilestone = (id: string) => {
    commit((prev) => ({
      ...prev,
      milestones: prev.milestones.map((m) => (m.id === id ? { ...m, done: !m.done } : m)),
    }));
  };

  const handleQuickAddMilestone = (phase: EventMilestonePhase, title: string) => {
    commit((prev) => ({
      ...prev,
      milestones: [
        ...prev.milestones,
        { id: makeEventItemId('ms'), phase, title, done: false, priority: 'media' },
      ],
    }));
  };

  const handleSaveMilestone = (item: EventMilestone) => {
    commit((prev) => {
      const exists = prev.milestones.some((m) => m.id === item.id);
      return {
        ...prev,
        milestones: exists
          ? prev.milestones.map((m) => (m.id === item.id ? item : m))
          : [...prev.milestones, item],
      };
    });
    setMilestoneModal({ open: false, item: null });
  };

  const handleDeleteMilestone = (id: string) => {
    commit((prev) => ({ ...prev, milestones: prev.milestones.filter((m) => m.id !== id) }));
    setMilestoneModal({ open: false, item: null });
  };

  const handleRecalculateMilestones = () => {
    commit((prev) => ({
      ...prev,
      milestones: recalculateWeddingMilestoneDates(prev.milestones, prev.eventDate),
    }));
    onNotify?.('Prazos das tarefas pendentes recalculados.');
  };

  const handleToggleScheduleBlock = (id: string) => {
    commit((prev) => ({
      ...prev,
      schedule: prev.schedule.map((s) => (s.id === id ? { ...s, done: !s.done } : s)),
    }));
  };

  const handleSaveScheduleBlock = (item: EventScheduleBlock) => {
    commit((prev) => {
      const exists = prev.schedule.some((s) => s.id === item.id);
      return {
        ...prev,
        schedule: exists
          ? prev.schedule.map((s) => (s.id === item.id ? item : s))
          : [...prev.schedule, item],
      };
    });
    setScheduleModal({ open: false, item: null });
  };

  const handleDeleteScheduleBlock = (id: string) => {
    commit((prev) => ({ ...prev, schedule: prev.schedule.filter((s) => s.id !== id) }));
    setScheduleModal({ open: false, item: null });
  };

  const handleSaveVendor = (vendor: EventVendor) => {
    commit((prev) => {
      const exists = prev.vendors.some((v) => v.id === vendor.id);
      return {
        ...prev,
        vendors: exists
          ? prev.vendors.map((v) => (v.id === vendor.id ? vendor : v))
          : [...prev.vendors, vendor],
      };
    });
    setVendorModal({ open: false, item: null });
  };

  const handleDeleteVendor = (id: string) => {
    commit((prev) => ({ ...prev, vendors: prev.vendors.filter((v) => v.id !== id) }));
    setVendorModal({ open: false, item: null });
  };

  const handleChangeVendorStatus = (vendorId: string, status: VendorStatus) => {
    commit((prev) => ({
      ...prev,
      vendors: prev.vendors.map((v) =>
        v.id === vendorId
          ? {
              ...v,
              status,
              contractedCents:
                (status === 'contratado' || status === 'pago') && v.contractedCents <= 0
                  ? v.quotedCents
                  : v.contractedCents,
              contractDate:
                (status === 'contratado' || status === 'pago') && !v.contractDate
                  ? todayIso
                  : v.contractDate,
            }
          : v,
      ),
    }));
  };

  const handleCloseContract = (vendor: EventVendor) => {
    commit((prev) => ({
      ...prev,
      vendors: prev.vendors.map((v) =>
        v.id === vendor.id
          ? {
              ...v,
              status: 'contratado',
              contractedCents: v.contractedCents > 0 ? v.contractedCents : v.quotedCents,
              contractDate: v.contractDate ?? todayIso,
            }
          : v,
      ),
    }));
    onNotify?.(`Contrato fechado com ${vendor.vendorName}.`);
  };

  const handleDiscardCompetitors = (itemName: string, keepVendorId: string) => {
    const normalized = itemName.trim().toLocaleLowerCase('pt-BR');
    commit((prev) => ({
      ...prev,
      vendors: prev.vendors.map((v) =>
        v.id !== keepVendorId &&
        v.itemName.trim().toLocaleLowerCase('pt-BR') === normalized &&
        !isVendorContracted(v)
          ? { ...v, status: 'descartado' }
          : v,
      ),
    }));
    onNotify?.(`Outras cotações de "${itemName}" marcadas como descartadas.`);
  };

  const handleToggleDeliverable = (vendorId: string, deliverableId: string) => {
    commit((prev) => ({
      ...prev,
      vendors: prev.vendors.map((v) =>
        v.id !== vendorId
          ? v
          : {
              ...v,
              deliverables: (v.deliverables ?? []).map((d) =>
                d.id === deliverableId ? { ...d, done: !d.done } : d,
              ),
            },
      ),
    }));
  };

  const handleTogglePaymentPaid = (vendorId: string, paymentId: string) => {
    commit((prev) => ({
      ...prev,
      vendors: prev.vendors.map((v) => {
        if (v.id !== vendorId) return v;
        const payments = v.payments.map((p) =>
          p.id === paymentId
            ? { ...p, paid: !p.paid, paidDate: !p.paid ? todayIso : undefined }
            : p,
        );
        const allPaid = payments.length > 0 && payments.every((p) => p.paid);
        const nextStatus =
          allPaid && v.status === 'contratado'
            ? 'pago'
            : !allPaid && v.status === 'pago'
              ? 'contratado'
              : v.status;
        return { ...v, status: nextStatus, payments };
      }),
    }));
  };

  const handleSyncSinglePayment = (vendor: EventVendor, payment: EventVendorPayment) => {
    if (!onSyncPaymentsToFinances) return;
    const links = onSyncPaymentsToFinances({
      eventTitle: note.title.trim() || 'Evento',
      entries: [{ vendor, payment }],
    });
    const link = links?.[payment.id];
    if (!link) return;
    commit((prev) => ({
      ...prev,
      vendors: prev.vendors.map((v) =>
        v.id !== vendor.id
          ? v
          : {
              ...v,
              payments: v.payments.map((p) =>
                p.id === payment.id
                  ? {
                      ...p,
                      linkedFinanceNoteId: link.financeNoteId,
                      linkedFinanceItemId: link.financeItemId,
                    }
                  : p,
              ),
            },
      ),
    }));
  };

  const handleSyncAllPendingPayments = () => {
    if (!onSyncPaymentsToFinances) return;
    const entries: { vendor: EventVendor; payment: EventVendorPayment }[] = [];
    for (const v of data.vendors) {
      if (v.status === 'descartado') continue;
      for (const p of v.payments) {
        if (p.paid || p.linkedFinanceItemId) continue;
        entries.push({ vendor: v, payment: p });
      }
    }
    if (entries.length === 0) return;
    const links = onSyncPaymentsToFinances({
      eventTitle: note.title.trim() || 'Evento',
      entries,
    });
    if (!links) return;
    commit((prev) => ({
      ...prev,
      vendors: prev.vendors.map((v) => ({
        ...v,
        payments: v.payments.map((p) => {
          const link = links[p.id];
          return link
            ? {
                ...p,
                linkedFinanceNoteId: link.financeNoteId,
                linkedFinanceItemId: link.financeItemId,
              }
            : p;
        }),
      })),
    }));
  };

  const handleAddPayer = (name: string) => {
    commit((prev) => {
      const existing = prev.payers ?? [];
      if (existing.includes(name)) return prev;
      return { ...prev, payers: [...existing, name] };
    });
  };

  const handleRemovePayer = (name: string) => {
    commit((prev) => ({ ...prev, payers: (prev.payers ?? []).filter((p) => p !== name) }));
  };

  const handleSaveContribution = (contribution: EventContribution) => {
    commit((prev) => ({ ...prev, contributions: [...(prev.contributions ?? []), contribution] }));
    setContributionOpen(false);
    onNotify?.('Aporte adicionado.');
  };

  const handleToggleContributionReceived = (id: string) => {
    commit((prev) => ({
      ...prev,
      contributions: (prev.contributions ?? []).map((c) =>
        c.id === id ? { ...c, received: !c.received } : c,
      ),
    }));
  };

  const handleDeleteContribution = (id: string) => {
    commit((prev) => ({
      ...prev,
      contributions: (prev.contributions ?? []).filter((c) => c.id !== id),
    }));
  };

  const handleRedistributeBudgets = () => {
    commit((prev) => ({
      ...prev,
      categoryBudgets: weddingCategoryBudgets(prev.totalBudgetCents),
    }));
    onNotify?.('Tetos redistribuídos proporcionalmente ao orçamento total.');
  };

  const handleSaveGuest = (guest: EventGuest) => {
    commit((prev) => {
      const exists = prev.guests.some((g) => g.id === guest.id);
      return {
        ...prev,
        guests: exists
          ? prev.guests.map((g) => (g.id === guest.id ? guest : g))
          : [...prev.guests, guest],
      };
    });
    setGuestModal({ open: false, item: null });
  };

  const handleBulkImportGuests = (guests: EventGuest[]) => {
    commit((prev) => ({ ...prev, guests: [...prev.guests, ...guests] }));
    setBulkGuestsOpen(false);
    onNotify?.(`${guests.length} convite(s) importado(s)!`);
  };

  const handleDeleteGuest = (id: string) => {
    commit((prev) => ({ ...prev, guests: prev.guests.filter((g) => g.id !== id) }));
    setGuestModal({ open: false, item: null });
  };

  const handleCycleRsvp = (id: string) => {
    commit((prev) => ({
      ...prev,
      guests: prev.guests.map((g) =>
        g.id === id ? { ...g, rsvp: GUEST_RSVP_META[g.rsvp].next } : g,
      ),
    }));
  };

  const handleCyclePriority = (id: string) => {
    commit((prev) => ({
      ...prev,
      guests: prev.guests.map((g) =>
        g.id === id ? { ...g, priority: PRIORITY_NEXT[g.priority ?? 'B'] } : g,
      ),
    }));
  };

  const handleToggleSaveTheDate = (id: string) => {
    commit((prev) => ({
      ...prev,
      guests: prev.guests.map((g) =>
        g.id === id ? { ...g, saveTheDateSent: !g.saveTheDateSent } : g,
      ),
    }));
  };

  const handleToggleInviteSent = (id: string) => {
    commit((prev) => ({
      ...prev,
      guests: prev.guests.map((g) => (g.id === id ? { ...g, inviteSent: !g.inviteSent } : g)),
    }));
  };

  const handleAssignGuestTable = (guestId: string, tableName: string) => {
    commit((prev) => ({
      ...prev,
      guests: prev.guests.map((g) =>
        g.id === guestId ? { ...g, table: tableName || undefined } : g,
      ),
    }));
  };

  const handleSaveTable = (table: EventTableConfig) => {
    commit((prev) => {
      const list = prev.tables ?? [];
      const exists = list.some((t) => t.id === table.id);
      return {
        ...prev,
        tables: exists ? list.map((t) => (t.id === table.id ? table : t)) : [...list, table],
      };
    });
    setTableModal({ open: false, item: null });
  };

  const handleDeleteTable = (id: string) => {
    commit((prev) => ({
      ...prev,
      tables: (prev.tables ?? []).filter((t) => t.id !== id),
    }));
    setTableModal({ open: false, item: null });
  };

  const handleGenerateTables = (count: number, capacity: number) => {
    commit((prev) => {
      const existing = prev.tables ?? [];
      const existingNames = new Set(existing.map((t) => t.name));
      const added: EventTableConfig[] = [];
      let num = 1;
      while (added.length < count && num <= 200) {
        const name = `Mesa ${num}`;
        if (!existingNames.has(name)) {
          added.push({
            id: makeEventItemId('tbl'),
            name,
            capacity,
            shape: 'round',
          });
        }
        num += 1;
      }
      return { ...prev, tables: [...existing, ...added] };
    });
    onNotify?.(`${count} mesa(s) de ${capacity} lugares gerada(s).`);
  };

  const handleChangeCoverStyle = (coverStyle: EventCoverTheme) => {
    commit((prev) => ({ ...prev, coverStyle }));
  };

  const handleAddSwatch = (swatch: EventColorSwatch) => {
    commit((prev) => ({ ...prev, palette: [...(prev.palette ?? []), swatch] }));
  };

  const handleRemoveSwatch = (id: string) => {
    commit((prev) => ({ ...prev, palette: (prev.palette ?? []).filter((s) => s.id !== id) }));
  };

  const handleAddMusicCue = (cue: EventMusicCue) => {
    commit((prev) => ({ ...prev, musicCues: [...(prev.musicCues ?? []), cue] }));
  };

  const handleToggleMusicConfirmed = (id: string) => {
    commit((prev) => ({
      ...prev,
      musicCues: (prev.musicCues ?? []).map((m) =>
        m.id === id ? { ...m, confirmed: !m.confirmed } : m,
      ),
    }));
  };

  const handleDeleteMusicCue = (id: string) => {
    commit((prev) => ({ ...prev, musicCues: (prev.musicCues ?? []).filter((m) => m.id !== id) }));
  };

  const handleAddPackingItem = (item: EventPackingItem) => {
    commit((prev) => ({ ...prev, packingItems: [...(prev.packingItems ?? []), item] }));
  };

  const handleTogglePackingDone = (id: string) => {
    commit((prev) => ({
      ...prev,
      packingItems: (prev.packingItems ?? []).map((p) =>
        p.id === id ? { ...p, done: !p.done } : p,
      ),
    }));
  };

  const handleDeletePackingItem = (id: string) => {
    commit((prev) => ({
      ...prev,
      packingItems: (prev.packingItems ?? []).filter((p) => p.id !== id),
    }));
  };

  const handleCreateEvent = (values: CreateEventFormValues) => {
    onCreateEventPage?.(values);
    setCreateOpen(false);
  };

  const handleDeleteCurrentEvent = () => {
    setMenuOpen(false);
    if (!onDeleteEventPage) return;
    const confirmed = window.confirm(
      `Excluir o evento "${note.title.trim() || 'Evento'}" permanentemente?`,
    );
    if (confirmed) onDeleteEventPage(note.id);
  };

  const slug = safeSlug(note.title);
  const eventTitle = note.title.trim() || 'Evento';

  const tabCount = (id: EventsTabId): number | undefined => {
    if (id === 'schedule') {
      return data.milestones.filter((m) => !m.done).length + data.dates.filter((d) => !d.done).length || undefined;
    }
    if (id === 'vendors') return summary.vendorsTotal || undefined;
    if (id === 'guests') return summary.guestsTotalPeople || undefined;
    if (id === 'studio') {
      const count = (data.packingItems ?? []).filter((p) => !p.done).length;
      return count > 0 ? count : undefined;
    }
    return undefined;
  };

  const exportDossier = () =>
    triggerDownload(
      `${slug}-dossie.md`,
      exportEventDossierMarkdown(data, eventTitle),
      'text/markdown;charset=utf-8',
    );

  return (
    <div className="spec-page-scroll">
      <div className="spec-page-container ev-page" data-cover={data.coverStyle ?? 'champagne'}>
        {/* Multi-event switcher */}
        {allEventNotes && allEventNotes.length > 1 && (
          <div className="ev-books-bar" role="tablist" aria-label="Eventos">
            {eventStats.map(({ note: en, preset, label, countdown }) => {
              const active = en.id === note.id;
              return (
                <span key={en.id} className={`ev-book-pill-wrap${active ? ' is-active' : ''}`}>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={active}
                    className={`ev-book-pill${active ? ' is-active' : ''}`}
                    onClick={() => onSelectEventBook?.(en.id)}
                  >
                    <EventPresetIcon preset={preset} size={14} />
                    <span>{label}</span>
                    <span className="ev-book-pill-meta">{countdown}</span>
                  </button>
                </span>
              );
            })}
            {!readOnly && onCreateEventPage && (
              <button
                type="button"
                className="ev-book-pill ev-book-pill--add"
                onClick={() => setCreateOpen(true)}
              >
                <PlusIcon size={12} />
                <span>Novo evento</span>
              </button>
            )}
          </div>
        )}

        {/* Header */}
        <header className="ev-header">
          <div className="ev-title-group">
            <div className="ev-title-row">
              <EventPresetBadge preset={data.preset} size="md" />
              <input
                type="text"
                className="ev-title-input"
                value={note.title}
                readOnly={readOnly}
                placeholder="Nome do evento"
                aria-label="Nome do evento"
                onChange={(e) => onUpdateTitle(e.target.value)}
              />
            </div>
            <div className="ev-subtitle">
              {data.subtitle && <span>{data.subtitle} ·</span>}
              <span>
                {formatEventDatePt(data.eventDate)}
                {data.eventTime ? ` às ${data.eventTime}` : ''}
              </span>
              <span>· {formatCountdownLabel(summary.countdownDays)}</span>
              {data.venueName && <span>· {data.venueName}</span>}
            </div>
          </div>

          <div className="ev-header-actions">
            {!readOnly && (
              <button type="button" className="ev-btn" onClick={() => setSettingsOpen(true)}>
                <EditIcon size={14} />
                <span>Detalhes</span>
              </button>
            )}

            <div className="ev-menu-wrap" ref={menuRef}>
              <button
                type="button"
                className="ev-icon-btn"
                aria-label="Mais ações do evento"
                onClick={() => setMenuOpen((prev) => !prev)}
              >
                <MoreHorizontalIcon size={16} />
              </button>
              {menuOpen && (
                <div className="ev-menu" role="menu">
                  {!readOnly && onCreateEventPage && (
                    <button
                      type="button"
                      role="menuitem"
                      className="ev-menu-item"
                      onClick={() => {
                        setMenuOpen(false);
                        setCreateOpen(true);
                      }}
                    >
                      <PlusIcon size={14} />
                      <span>Novo evento</span>
                    </button>
                  )}
                  <button
                    type="button"
                    role="menuitem"
                    className="ev-menu-item"
                    onClick={() => {
                      setMenuOpen(false);
                      exportDossier();
                    }}
                  >
                    <DownloadIcon size={14} />
                    <span>Exportar dossiê completo (Markdown)</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className="ev-menu-item"
                    onClick={() => {
                      setMenuOpen(false);
                      triggerDownload(
                        `${slug}.md`,
                        exportEventToMarkdown(data, eventTitle),
                        'text/markdown;charset=utf-8',
                      );
                    }}
                  >
                    <DownloadIcon size={14} />
                    <span>Exportar resumo (Markdown)</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className="ev-menu-item"
                    onClick={() => {
                      setMenuOpen(false);
                      triggerDownload(
                        `${slug}-orcamento.csv`,
                        exportEventBudgetCsv(data),
                        'text/csv;charset=utf-8',
                      );
                    }}
                  >
                    <WalletIcon size={14} />
                    <span>Exportar orçamento (CSV)</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className="ev-menu-item"
                    onClick={() => {
                      setMenuOpen(false);
                      triggerDownload(
                        `${slug}-convidados.csv`,
                        exportEventGuestsCsv(data),
                        'text/csv;charset=utf-8',
                      );
                    }}
                  >
                    <ListChecksIcon size={14} />
                    <span>Exportar convidados (CSV)</span>
                  </button>
                  {onOpenPinModal && (
                    <>
                      <div className="ev-menu-sep" />
                      {isProtected ? (
                        <>
                          {onLockNow && (
                            <button
                              type="button"
                              role="menuitem"
                              className="ev-menu-item"
                              onClick={() => {
                                setMenuOpen(false);
                                onLockNow();
                              }}
                            >
                              <LockIcon size={14} />
                              <span>Trancar agora</span>
                            </button>
                          )}
                          <button
                            type="button"
                            role="menuitem"
                            className="ev-menu-item"
                            onClick={() => {
                              setMenuOpen(false);
                              onOpenPinModal('remove');
                            }}
                          >
                            <UnlockIcon size={14} />
                            <span>Remover PIN</span>
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          role="menuitem"
                          className="ev-menu-item"
                          onClick={() => {
                            setMenuOpen(false);
                            onOpenPinModal('set');
                          }}
                        >
                          <LockIcon size={14} />
                          <span>Proteger com PIN</span>
                        </button>
                      )}
                    </>
                  )}
                  {!readOnly && onDeleteEventPage && (
                    <>
                      <div className="ev-menu-sep" />
                      <button
                        type="button"
                        role="menuitem"
                        className="ev-menu-item ev-menu-item--danger"
                        onClick={handleDeleteCurrentEvent}
                      >
                        <TrashIcon size={14} />
                        <span>Excluir evento</span>
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Main Navigation Tabs */}
        <nav className="ev-tabs" role="tablist" aria-label="Seções do evento">
          {TABS.map((tab) => {
            const count = tabCount(tab.id);
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                className={`ev-tab${active ? ' is-active' : ''}`}
                onClick={() => setActiveTab(tab.id)}
              >
                <span>{tab.label}</span>
                {count !== undefined && <span className="ev-tab-count">{count}</span>}
              </button>
            );
          })}
        </nav>

        {/* Active Tab */}
        {activeTab === 'overview' && (
          <EventsOverviewTab
            data={data}
            todayIso={todayIso}
            readOnly={readOnly}
            onNavigateTab={setActiveTab}
            onQuickAddVendor={() => setVendorModal({ open: true, item: null })}
            onQuickAddDate={() => setDateModal({ open: true, item: null })}
            onQuickAddMilestone={() => setMilestoneModal({ open: true, item: null, defaultPhase: '6-9m' })}
            onQuickAddGuest={() => setGuestModal({ open: true, item: null })}
            onToggleDate={handleToggleDate}
            onToggleMilestone={handleToggleMilestone}
            onTogglePaymentPaid={handleTogglePaymentPaid}
            onFilterVendorsCategory={(cat) => {
              setVendorInitialCat(cat);
              setActiveTab('vendors');
            }}
            onQuoteEssentialSlot={(category, itemName) =>
              setVendorModal({ open: true, item: null, defaultCategory: category, defaultItemName: itemName })
            }
          />
        )}

        {activeTab === 'schedule' && (
          <EventsScheduleTab
            title={eventTitle}
            data={data}
            todayIso={todayIso}
            readOnly={readOnly}
            onToggleDate={handleToggleDate}
            onAddDate={() => setDateModal({ open: true, item: null })}
            onEditDate={(item) => setDateModal({ open: true, item })}
            onDeleteDate={handleDeleteDate}
            onToggleMilestone={handleToggleMilestone}
            onQuickAddMilestone={handleQuickAddMilestone}
            onAddMilestone={(phase) => setMilestoneModal({ open: true, item: null, defaultPhase: phase })}
            onEditMilestone={(item) => setMilestoneModal({ open: true, item })}
            onDeleteMilestone={handleDeleteMilestone}
            onRecalculateMilestones={handleRecalculateMilestones}
            onToggleScheduleBlock={handleToggleScheduleBlock}
            onAddScheduleBlock={() => setScheduleModal({ open: true, item: null })}
            onEditScheduleBlock={(item) => setScheduleModal({ open: true, item })}
            onDeleteScheduleBlock={handleDeleteScheduleBlock}
            onNotify={onNotify}
          />
        )}

        {activeTab === 'vendors' && (
          <EventsVendorsTab
            data={data}
            todayIso={todayIso}
            readOnly={readOnly}
            initialCategory={vendorInitialCat}
            onClearInitialCategory={() => setVendorInitialCat('all')}
            onAddVendor={(cat, defaultItemName) =>
              setVendorModal({ open: true, item: null, defaultCategory: cat, defaultItemName })
            }
            onEditVendor={(item) => setVendorModal({ open: true, item })}
            onDeleteVendor={handleDeleteVendor}
            onChangeVendorStatus={handleChangeVendorStatus}
            onCloseContract={handleCloseContract}
            onDiscardCompetitors={handleDiscardCompetitors}
            onToggleDeliverable={handleToggleDeliverable}
            onTogglePaymentPaid={handleTogglePaymentPaid}
            onSyncPaymentToFinances={handleSyncSinglePayment}
            onNotify={onNotify}
          />
        )}

        {activeTab === 'finances' && (
          <EventsFinancesTab
            data={data}
            todayIso={todayIso}
            readOnly={readOnly}
            onUpdateTotalBudget={(totalBudgetCents) => commit((prev) => ({ ...prev, totalBudgetCents }))}
            onRedistributeBudgets={handleRedistributeBudgets}
            onUpdateContingencyPct={(contingencyPct) => commit((prev) => ({ ...prev, contingencyPct }))}
            onUpdateCategoryBudget={(category, cents) =>
              commit((prev) => {
                const next = { ...prev.categoryBudgets };
                if (cents > 0) next[category] = cents;
                else delete next[category];
                return { ...prev, categoryBudgets: next };
              })
            }
            onAddPayer={handleAddPayer}
            onRemovePayer={handleRemovePayer}
            onAddContribution={() => setContributionOpen(true)}
            onToggleContributionReceived={handleToggleContributionReceived}
            onDeleteContribution={handleDeleteContribution}
            onTogglePaymentPaid={handleTogglePaymentPaid}
            onSyncPaymentToFinances={handleSyncSinglePayment}
            onSyncAllPendingToFinances={handleSyncAllPendingPayments}
            onExportBudgetCsv={() =>
              triggerDownload(
                `${slug}-orcamento.csv`,
                exportEventBudgetCsv(data),
                'text/csv;charset=utf-8',
              )
            }
          />
        )}

        {activeTab === 'guests' && (
          <EventsGuestsTab
            title={eventTitle}
            data={data}
            todayIso={todayIso}
            readOnly={readOnly}
            onAddGuest={() => setGuestModal({ open: true, item: null })}
            onOpenBulkImport={() => setBulkGuestsOpen(true)}
            onEditGuest={(item) => setGuestModal({ open: true, item })}
            onDeleteGuest={handleDeleteGuest}
            onCycleRsvp={handleCycleRsvp}
            onCyclePriority={handleCyclePriority}
            onToggleSaveTheDate={handleToggleSaveTheDate}
            onToggleInviteSent={handleToggleInviteSent}
            onAssignGuestTable={handleAssignGuestTable}
            onAddTable={() => setTableModal({ open: true, item: null })}
            onGenerateTables={handleGenerateTables}
            onEditTable={(item) => setTableModal({ open: true, item })}
            onDeleteTable={handleDeleteTable}
            onExportGuestsCsv={() =>
              triggerDownload(
                `${slug}-convidados.csv`,
                exportEventGuestsCsv(data),
                'text/csv;charset=utf-8',
              )
            }
            onNotify={onNotify}
          />
        )}

        {activeTab === 'studio' && (
          <EventsStudioTab
            title={eventTitle}
            data={data}
            readOnly={readOnly}
            onChangeCoverStyle={handleChangeCoverStyle}
            onAddSwatch={handleAddSwatch}
            onRemoveSwatch={handleRemoveSwatch}
            onOpenSettings={() => setSettingsOpen(true)}
            onAddMusicCue={handleAddMusicCue}
            onToggleMusicConfirmed={handleToggleMusicConfirmed}
            onDeleteMusicCue={handleDeleteMusicCue}
            onAddPackingItem={handleAddPackingItem}
            onTogglePackingDone={handleTogglePackingDone}
            onDeletePackingItem={handleDeletePackingItem}
            onExportDossier={exportDossier}
            onExportBudgetCsv={() =>
              triggerDownload(
                `${slug}-orcamento.csv`,
                exportEventBudgetCsv(data),
                'text/csv;charset=utf-8',
              )
            }
            onExportGuestsCsv={() =>
              triggerDownload(
                `${slug}-convidados.csv`,
                exportEventGuestsCsv(data),
                'text/csv;charset=utf-8',
              )
            }
            onNotify={onNotify}
          />
        )}
      </div>

      {/* Modals */}
      {createOpen && (
        <CreateEventModal
          onCreate={handleCreateEvent}
          onClose={() => setCreateOpen(false)}
        />
      )}
      {settingsOpen && (
        <EventSettingsModal
          data={data}
          onSave={(patch) => {
            commit((prev) => ({ ...prev, ...patch }));
            setSettingsOpen(false);
          }}
          onClose={() => setSettingsOpen(false)}
        />
      )}
      {vendorModal.open && (
        <VendorModal
          noteId={note.id}
          currency={data.currency}
          initial={vendorModal.item}
          defaultCategory={vendorModal.defaultCategory}
          defaultItemName={vendorModal.defaultItemName}
          payers={data.payers}
          expectedGuests={data.expectedGuests || 100}
          onSave={handleSaveVendor}
          onDelete={handleDeleteVendor}
          onNotify={onNotify}
          onClose={() => setVendorModal({ open: false, item: null })}
        />
      )}
      {milestoneModal.open && (
        <MilestoneModal
          initial={milestoneModal.item}
          defaultPhase={milestoneModal.defaultPhase}
          onSave={handleSaveMilestone}
          onDelete={handleDeleteMilestone}
          onClose={() => setMilestoneModal({ open: false, item: null })}
        />
      )}
      {dateModal.open && (
        <ImportantDateModal
          initial={dateModal.item}
          vendors={data.vendors}
          onSave={handleSaveDate}
          onDelete={handleDeleteDate}
          onClose={() => setDateModal({ open: false, item: null })}
        />
      )}
      {scheduleModal.open && (
        <ScheduleBlockModal
          initial={scheduleModal.item}
          vendors={data.vendors}
          onSave={handleSaveScheduleBlock}
          onDelete={handleDeleteScheduleBlock}
          onClose={() => setScheduleModal({ open: false, item: null })}
        />
      )}
      {guestModal.open && (
        <GuestModal
          initial={guestModal.item}
          tableNames={allTableNames}
          onSave={handleSaveGuest}
          onDelete={handleDeleteGuest}
          onClose={() => setGuestModal({ open: false, item: null })}
        />
      )}
      {bulkGuestsOpen && (
        <BulkGuestsModal
          onImport={handleBulkImportGuests}
          onClose={() => setBulkGuestsOpen(false)}
        />
      )}
      {tableModal.open && (
        <TableConfigModal
          initial={tableModal.item}
          onSave={handleSaveTable}
          onDelete={handleDeleteTable}
          onClose={() => setTableModal({ open: false, item: null })}
        />
      )}
      {contributionOpen && (
        <ContributionModal
          payers={data.payers}
          onSave={handleSaveContribution}
          onClose={() => setContributionOpen(false)}
        />
      )}
    </div>
  );
}
