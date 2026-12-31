import { useTabGlider } from '../../hooks/useTabGlider';
import { ModalPresence } from '../ModalPresence';
import '../../styles/events.css';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTodayIso } from '../../hooks/useTodayIso';
import {
  GUEST_RSVP_META,
  exportEventBudgetCsv,
  exportEventGuestsCsv,
  exportEventToMarkdown,
  formatCountdownLabel,
  getEffectiveEventStatus,
  isVendorContracted,
  makeEventItemId,
  parseEventsData,
  resolveEventModules,
  serializeEventsData,
  summarizeEvent,
  updateCategoryBudgetsForTotal,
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
  type EventStatus,
  type EventTableConfig,
  type EventVendor,
  type EventVendorPayment,
  type VendorStatus,
} from '../../lib/events';
import {
  exportEventDossierMarkdown,
  recalculateWeddingMilestoneDates,
  rescheduleEventDates,
  type DuplicateEventOptions,
} from '../../lib/eventsAnalytics';
import type { Note } from '../../types/note';
import type { PinModalMode } from '../PinModal';
import { EventHeroBanner, type CustomizeSectionId, type EventSwitcherItem } from './EventHeroBanner';
import { EventInviteCardModal } from './EventInviteCardModal';
import {
  DuplicateEventModal,
  EventCreationStudioModal,
  EventCustomizeModal,
  type CreateEventFormValues,
  type CustomizeEventSavePayload,
} from './EventStudioModal';
import { EventsFinancesTab } from './EventsFinancesTab';
import { EventsGuestsTab, PRIORITY_NEXT } from './EventsGuestsTab';
import { EventsHubGallery } from './EventsHubGallery';
import {
  BulkGuestsModal,
  ContributionModal,
  GuestModal,
  ImportantDateModal,
  MilestoneModal,
  ScheduleBlockModal,
  TableConfigModal,
  VendorModal,
} from './EventsModals';
import { removeEventTable, renameEventTable, setPaymentPaid } from '../../lib/eventFinances';
import { EventsOverviewTab, type EventsTabId } from './EventsOverviewTab';
import { EventsScheduleTab } from './EventsScheduleTab';
import { EventsStudioTab } from './EventsStudioTab';
import { EventsVendorsTab } from './EventsVendorsTab';
import { useNoteJsonState } from './useNoteJsonState';

export interface EventsPageProps {
  note: Note | null;
  allEventNotes?: readonly Note[];
  lockedNoteIds?: ReadonlySet<string>;
  readOnly?: boolean;
  isProtected?: boolean;
  onUpdateTitle: (title: string) => void;
  onUpdateContent: (content: string) => void;
  onUpdateEventContentById?: (noteId: string, content: string) => void;
  onCreateEventPage?: (opts: CreateEventFormValues) => void;
  onDuplicateEventPage?: (sourceNoteId: string, newTitle: string, opts?: DuplicateEventOptions) => void;
  onDeleteEventPage?: (noteId: string) => void;
  onSelectEventBook?: (noteId: string) => void;
  onSyncPaymentsToFinances?: (args: {
    eventTitle: string;
    entries: readonly { vendor: EventVendor; payment: EventVendorPayment }[];
    /** Changes what is already in Finanças and adds nothing. */
    onlyExisting?: boolean;
  }) => Record<string, { financeNoteId: string; financeItemId: string }> | null;
  onLockNow?: () => void;
  onOpenPinModal?: (mode: PinModalMode) => void;
  onNotify?: (msg: string) => void;
}

const ALL_TABS: readonly { id: EventsTabId; label: string }[] = [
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
  lockedNoteIds,
  readOnly = false,
  isProtected = false,
  onUpdateTitle,
  onUpdateContent,
  onUpdateEventContentById,
  onCreateEventPage,
  onDuplicateEventPage,
  onDeleteEventPage,
  onSelectEventBook,
  onSyncPaymentsToFinances,
  onLockNow,
  onOpenPinModal,
  onNotify,
}: EventsPageProps) {
  const [data, commit] = useNoteJsonState(
    note?.id ?? '__events_empty__',
    note?.content ?? '',
    parseEventsData,
    onUpdateContent,
  );
  const todayIso = useTodayIso();
  const [viewMode, setViewMode] = useState<'gallery' | 'event'>(() => (note ? 'event' : 'gallery'));
  const prevNoteIdRef = useRef<string | null>(note?.id ?? null);

  useEffect(() => {
    const nextId = note?.id ?? null;
    if (!nextId) {
      setViewMode('gallery');
    } else if (nextId !== prevNoteIdRef.current) {
      setViewMode('event');
    }
    prevNoteIdRef.current = nextId;
  }, [note?.id]);

  const [activeTab, setActiveTab] = useState<EventsTabId>('overview');
  const [vendorInitialCat, setVendorInitialCat] = useState<EventCategoryId | 'all'>('all');

  // Studio & Action Modals
  const [createModal, setCreateModal] = useState<{ open: boolean; preset: EventPresetKind }>({
    open: false,
    preset: 'wedding',
  });
  const [customizeModal, setCustomizeModal] = useState<{
    open: boolean;
    section: CustomizeSectionId;
  }>({ open: false, section: 'identity' });
  const [inviteOpen, setInviteOpen] = useState(false);
  const [duplicateTarget, setDuplicateTarget] = useState<{
    noteId: string;
    title: string;
    data: typeof data;
  } | null>(null);

  // Item Modals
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

  const modules = useMemo(() => resolveEventModules(data), [data]);
  const visibleTabs = useMemo(
    () => (modules.guests ? ALL_TABS : ALL_TABS.filter((t) => t.id !== 'guests')),
    [modules.guests],
  );
  const effectiveTab: EventsTabId = !modules.guests && activeTab === 'guests' ? 'overview' : activeTab;
  const tabsRef = useRef<HTMLElement | null>(null);
  const tabGlider = useTabGlider(tabsRef, effectiveTab, `${viewMode}:${note?.id ?? ''}:${visibleTabs.length}`);

  const summary = useMemo(() => summarizeEvent(data, todayIso), [data, todayIso]);

  const allTableNames = useMemo(() => {
    const names = new Set<string>((data.tables ?? []).map((t) => t.name));
    for (const g of data.guests) {
      if (g.table?.trim()) names.add(g.table.trim());
    }
    return [...names].sort((a, b) => a.localeCompare(b, 'pt-BR', { numeric: true }));
  }, [data.tables, data.guests]);

  const eventSwitcherItems = useMemo<EventSwitcherItem[]>(() => {
    if (!allEventNotes || allEventNotes.length === 0) return [];
    return allEventNotes.map((en) => {
      const parsed = en.id === note?.id ? data : parseEventsData(en.content);
      const sum = summarizeEvent(parsed, todayIso);
      return {
        id: en.id,
        preset: parsed.preset,
        label: en.title.trim() || 'Evento',
        countdown: formatCountdownLabel(sum.countdownDays),
        status: getEffectiveEventStatus(parsed),
      };
    });
  }, [allEventNotes, data, note?.id, todayIso]);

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

  /** Their entries in Finanças go along, or the same bill would be paid here and overdue there. */
  const syncPosted = (vendor: EventVendor, payments: readonly EventVendorPayment[]) => {
    const entries = payments.filter((p) => p.linkedFinanceItemId).map((payment) => ({ vendor, payment }));
    if (entries.length === 0 || !note) return;
    onSyncPaymentsToFinances?.({ eventTitle: note.title.trim() || 'Evento', entries, onlyExisting: true });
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
    const before = new Map(data.vendors.find((v) => v.id === vendor.id)?.payments.map((p) => [p.id, p]));
    syncPosted(vendor, vendor.payments.filter((p) => before.has(p.id) && before.get(p.id)?.paid !== p.paid));
    const left = [...before.values()].filter(
      (p) => p.linkedFinanceItemId && !vendor.payments.some((next) => next.id === p.id),
    );
    if (left.length > 0) {
      onNotify?.(`${left.length} parcela(s) que saíram daqui continuam em Finanças. Se não valem mais, exclua lá.`);
    }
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
    const vendor = data.vendors.find((v) => v.id === vendorId);
    const payment = vendor?.payments.find((p) => p.id === paymentId);
    if (!vendor || !payment) return;
    const next = setPaymentPaid(vendor, paymentId, payment.paid ? null : todayIso);
    commit((prev) => ({ ...prev, vendors: prev.vendors.map((v) => (v.id === vendorId ? next : v)) }));
    syncPosted(next, next.payments.filter((p) => p.id === paymentId));
  };

  const handleSyncSinglePayment = (vendor: EventVendor, payment: EventVendorPayment) => {
    if (!onSyncPaymentsToFinances || !note) return;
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
    if (!onSyncPaymentsToFinances || !note) return;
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
    commit((prev) => renameEventTable(prev, table));
    setTableModal({ open: false, item: null });
  };

  const handleDeleteTable = (id: string) => {
    commit((prev) => removeEventTable(prev, id));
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
    setCreateModal({ open: false, preset: 'wedding' });
    setViewMode('event');
    setActiveTab('overview');
  };

  const handleQuickStartWedding = () => {
    if (!onCreateEventPage) return;
    onCreateEventPage({
      preset: 'wedding',
      title: 'Nosso Casamento',
      eventDate: '',
      coverStyle: 'champagne',
      fontStyle: 'editorial',
      palette: [
        { id: makeEventItemId('clr'), name: 'Champagne', hex: '#d9c5a3' },
        { id: makeEventItemId('clr'), name: 'Oliva', hex: '#6b7d5c' },
        { id: makeEventItemId('clr'), name: 'Terracota', hex: '#b56e4d' },
        { id: makeEventItemId('clr'), name: 'Marfim', hex: '#f4efe6' },
      ],
      expectedGuests: 120,
      totalBudgetCents: 6_000_000,
      modules: { guests: true, tables: true, ceremony: true, music: true, packing: true },
      includeStarterPlan: true,
    });
    setViewMode('event');
    setActiveTab('overview');
  };

  const handleSaveCustomize = (payload: CustomizeEventSavePayload) => {
    if (!note) return;
    if (payload.title !== note.title) {
      onUpdateTitle(payload.title);
    }
    commit((prev) => {
      let next: typeof prev = { ...prev, ...payload.patch };
      if (payload.recalculateDates && payload.patch.eventDate && payload.patch.eventDate !== prev.eventDate) {
        next = rescheduleEventDates({ ...prev, ...payload.patch, eventDate: prev.eventDate }, payload.patch.eventDate);
      }
      if (
        payload.redistributeBudgets &&
        payload.patch.totalBudgetCents !== undefined &&
        payload.patch.totalBudgetCents > 0
      ) {
        next = {
          ...next,
          categoryBudgets: updateCategoryBudgetsForTotal(prev, payload.patch.totalBudgetCents),
        };
      }
      return next;
    });
    setCustomizeModal({ open: false, section: 'identity' });
    onNotify?.('Personalização salva.');
  };

  const handleInlineDateChange = (
    nextDate: string,
    nextTime: string | undefined,
    recalculate: boolean,
  ) => {
    commit((prev) => {
      const withTime = { ...prev, eventTime: nextTime };
      if (recalculate && nextDate !== prev.eventDate) {
        return rescheduleEventDates(withTime, nextDate);
      }
      return { ...withTime, eventDate: nextDate };
    });
    onNotify?.(recalculate ? 'Data atualizada e prazos recalculados.' : 'Data e horário atualizados.');
  };

  const handleChangeStatus = (status: EventStatus) => {
    commit((prev) => ({ ...prev, status }));
  };

  const handleToggleArchiveFromGallery = (noteId: string, nextStatus: EventStatus) => {
    const target = allEventNotes?.find((n) => n.id === noteId);
    if (!target) return;
    const parsed = parseEventsData(target.content);
    const serialized = serializeEventsData({ ...parsed, status: nextStatus });
    if (onUpdateEventContentById) {
      onUpdateEventContentById(noteId, serialized);
    } else if (note && noteId === note.id) {
      onUpdateContent(serialized);
    }
    onNotify?.(nextStatus === 'arquivado' ? 'Evento arquivado.' : 'Evento restaurado.');
  };

  const handleDeleteEventById = (noteId: string, eventName: string) => {
    if (!onDeleteEventPage) return;
    const confirmed = window.confirm(`Excluir o evento "${eventName}" permanentemente?`);
    if (confirmed) onDeleteEventPage(noteId);
  };

  const eventTitle = note?.title.trim() || 'Evento';
  const slug = safeSlug(note?.title ?? 'evento');

  const tabCount = (id: EventsTabId): number | undefined => {
    if (id === 'schedule') {
      return (
        data.milestones.filter((m) => !m.done).length +
          data.dates.filter((d) => !d.done).length || undefined
      );
    }
    if (id === 'vendors') return summary.vendorsTotal || undefined;
    if (id === 'guests') return summary.guestsTotalPeople || undefined;
    if (id === 'studio') {
      const count = modules.packing ? (data.packingItems ?? []).filter((p) => !p.done).length : 0;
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

  const exportSummary = () =>
    triggerDownload(
      `${slug}.md`,
      exportEventToMarkdown(data, eventTitle),
      'text/markdown;charset=utf-8',
    );

  const exportBudget = () =>
    triggerDownload(`${slug}-orcamento.csv`, exportEventBudgetCsv(data), 'text/csv;charset=utf-8');

  const exportGuests = () =>
    triggerDownload(`${slug}-convidados.csv`, exportEventGuestsCsv(data), 'text/csv;charset=utf-8');

  const openDuplicateForNote = (targetId: string) => {
    const target = allEventNotes?.find((n) => n.id === targetId);
    if (!target) return;
    setDuplicateTarget({
      noteId: target.id,
      title: target.title.trim() || 'Evento',
      data: target.id === note?.id ? data : parseEventsData(target.content),
    });
  };

  /* ────────── Gallery View (0 events or "Todos os eventos") ────────── */

  if (!note || viewMode === 'gallery') {
    return (
      <>
        <div key="ev-hub-gallery" className="pore-view-enter pore-view-fill">
        <EventsHubGallery
          eventNotes={allEventNotes ?? (note ? [note] : [])}
          lockedNoteIds={lockedNoteIds}
          todayIso={todayIso}
          readOnly={readOnly}
          onSelectEvent={(id) => {
            onSelectEventBook?.(id);
            setViewMode('event');
          }}
          onQuickStartWedding={handleQuickStartWedding}
          onOpenCreateStudio={(preset = 'wedding') => setCreateModal({ open: true, preset })}
          onCustomizeEvent={(id) => {
            onSelectEventBook?.(id);
            setViewMode('event');
            setCustomizeModal({ open: true, section: 'identity' });
          }}
          onDuplicateEvent={openDuplicateForNote}
          onToggleArchiveEvent={handleToggleArchiveFromGallery}
          onDeleteEvent={handleDeleteEventById}
        />
        </div>

        <ModalPresence value={createModal.open ? createModal : null}>
          {(cm) => (
            <EventCreationStudioModal
              initialPreset={cm.preset}
              onCreate={handleCreateEvent}
              onNotify={onNotify}
              onClose={() => setCreateModal({ open: false, preset: 'wedding' })}
            />
          )}
        </ModalPresence>
        <ModalPresence value={onDuplicateEventPage ? duplicateTarget : null}>
          {(dup) => (
            <DuplicateEventModal
              sourceTitle={dup.title}
              sourceData={dup.data}
              onDuplicate={(newTitle, opts) => {
                onDuplicateEventPage?.(dup.noteId, newTitle, opts);
                setDuplicateTarget(null);
                setViewMode('event');
              }}
              onClose={() => setDuplicateTarget(null)}
            />
          )}
        </ModalPresence>
      </>
    );
  }

  /* ────────── Active Event View ────────── */

  return (
    <div className="spec-page-scroll">
      <div
        key={note.id}
        className="spec-page-container ev-page pore-view-enter"
        data-cover={data.coverStyle ?? 'champagne'}
        data-font={data.fontStyle ?? 'editorial'}
      >
        <EventHeroBanner
          noteId={note.id}
          title={note.title}
          data={data}
          countdownDays={summary.countdownDays}
          eventSwitcherItems={eventSwitcherItems}
          readOnly={readOnly}
          isProtected={isProtected}
          onUpdateTitle={onUpdateTitle}
          onChangeStatus={handleChangeStatus}
          onChangeDate={handleInlineDateChange}
          onUploadCover={(mediaUri) => commit((prev) => ({ ...prev, coverImage: mediaUri }))}
          onOpenGallery={() => setViewMode('gallery')}
          onSelectEventBook={(id) => {
            onSelectEventBook?.(id);
            setViewMode('event');
          }}
          onOpenCreate={
            onCreateEventPage ? () => setCreateModal({ open: true, preset: 'wedding' }) : undefined
          }
          onOpenCustomize={(section) => setCustomizeModal({ open: true, section })}
          onOpenInviteCard={() => setInviteOpen(true)}
          onOpenDuplicate={
            onDuplicateEventPage
              ? () => setDuplicateTarget({ noteId: note.id, title: eventTitle, data })
              : undefined
          }
          onExportDossier={exportDossier}
          onExportSummary={exportSummary}
          onExportBudgetCsv={exportBudget}
          onExportGuestsCsv={exportGuests}
          onLockNow={onLockNow}
          onOpenPinModal={onOpenPinModal}
          onDeleteEvent={
            onDeleteEventPage ? () => handleDeleteEventById(note.id, eventTitle) : undefined
          }
          onNotify={onNotify}
        />

        {/* Main Navigation Tabs */}
        <nav
          ref={tabsRef}
          className={`ev-tabs${tabGlider.ready ? ' has-glider' : ''}`}
          role="tablist"
          aria-label="Seções do evento"
        >
          {visibleTabs.map((tab) => {
            const count = tabCount(tab.id);
            const active = effectiveTab === tab.id;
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
          <span className="pore-tab-glider" aria-hidden="true" style={tabGlider.style} />
        </nav>

        {/* Active Tab */}
        <div key={effectiveTab} className="pore-view-enter">
        {effectiveTab === 'overview' && (
          <EventsOverviewTab
            data={data}
            todayIso={todayIso}
            readOnly={readOnly}
            onNavigateTab={setActiveTab}
            onQuickAddVendor={() => setVendorModal({ open: true, item: null })}
            onQuickAddDate={() => setDateModal({ open: true, item: null })}
            onQuickAddMilestone={() =>
              setMilestoneModal({ open: true, item: null, defaultPhase: '6-9m' })
            }
            onQuickAddGuest={() => setGuestModal({ open: true, item: null })}
            onToggleDate={handleToggleDate}
            onToggleMilestone={handleToggleMilestone}
            onTogglePaymentPaid={handleTogglePaymentPaid}
            onFilterVendorsCategory={(cat) => {
              setVendorInitialCat(cat);
              setActiveTab('vendors');
            }}
            onQuoteEssentialSlot={(category, itemName) =>
              setVendorModal({
                open: true,
                item: null,
                defaultCategory: category,
                defaultItemName: itemName,
              })
            }
          />
        )}

        {effectiveTab === 'schedule' && (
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
            onAddMilestone={(phase) =>
              setMilestoneModal({ open: true, item: null, defaultPhase: phase })
            }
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

        {effectiveTab === 'vendors' && (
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

        {effectiveTab === 'finances' && (
          <EventsFinancesTab
            data={data}
            todayIso={todayIso}
            readOnly={readOnly}
            onUpdateTotalBudget={(totalBudgetCents) =>
              commit((prev) => ({ ...prev, totalBudgetCents }))
            }
            onRedistributeBudgets={handleRedistributeBudgets}
            onUpdateContingencyPct={(contingencyPct) =>
              commit((prev) => ({ ...prev, contingencyPct }))
            }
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
            onExportBudgetCsv={exportBudget}
          />
        )}

        {effectiveTab === 'guests' && modules.guests && (
          <EventsGuestsTab
            title={eventTitle}
            data={data}
            todayIso={todayIso}
            readOnly={readOnly}
            showTables={modules.tables}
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
            onExportGuestsCsv={exportGuests}
            onNotify={onNotify}
          />
        )}

        {effectiveTab === 'studio' && (
          <EventsStudioTab
            title={eventTitle}
            data={data}
            modules={modules}
            readOnly={readOnly}
            onChangeCoverStyle={handleChangeCoverStyle}
            onAddSwatch={handleAddSwatch}
            onRemoveSwatch={handleRemoveSwatch}
            onOpenSettings={() => setCustomizeModal({ open: true, section: 'schedule_venue' })}
            onOpenInviteCard={() => setInviteOpen(true)}
            onAddMusicCue={handleAddMusicCue}
            onToggleMusicConfirmed={handleToggleMusicConfirmed}
            onDeleteMusicCue={handleDeleteMusicCue}
            onAddPackingItem={handleAddPackingItem}
            onTogglePackingDone={handleTogglePackingDone}
            onDeletePackingItem={handleDeletePackingItem}
            onExportDossier={exportDossier}
            onExportBudgetCsv={exportBudget}
            onExportGuestsCsv={exportGuests}
            onNotify={onNotify}
          />
        )}
        </div>
      </div>

      {/* Studio & Export Modals */}
      <ModalPresence value={createModal.open ? createModal : null}>
        {(cm) => (
          <EventCreationStudioModal
            initialPreset={cm.preset}
            onCreate={handleCreateEvent}
            onNotify={onNotify}
            onClose={() => setCreateModal({ open: false, preset: 'wedding' })}
          />
        )}
      </ModalPresence>
      <ModalPresence value={customizeModal.open ? customizeModal : null}>
        {(cm) => (
          <EventCustomizeModal
            noteId={note.id}
            title={note.title}
            data={data}
            initialSection={cm.section}
            onSave={handleSaveCustomize}
            onOpenInviteCard={() => setInviteOpen(true)}
            onOpenDuplicate={
              onDuplicateEventPage
                ? () => setDuplicateTarget({ noteId: note.id, title: eventTitle, data })
                : undefined
            }
            onDeleteEvent={
              onDeleteEventPage ? () => handleDeleteEventById(note.id, eventTitle) : undefined
            }
            onNotify={onNotify}
            onClose={() => setCustomizeModal({ open: false, section: 'identity' })}
          />
        )}
      </ModalPresence>
      <ModalPresence value={inviteOpen}>
        {() => (
          <EventInviteCardModal
            title={eventTitle}
            data={data}
            todayIso={todayIso}
            onNotify={onNotify}
            onClose={() => setInviteOpen(false)}
          />
        )}
      </ModalPresence>
      <ModalPresence value={onDuplicateEventPage ? duplicateTarget : null}>
        {(dup) => (
          <DuplicateEventModal
            sourceTitle={dup.title}
            sourceData={dup.data}
            onDuplicate={(newTitle, opts) => {
              onDuplicateEventPage?.(dup.noteId, newTitle, opts);
              setDuplicateTarget(null);
              setViewMode('event');
            }}
            onClose={() => setDuplicateTarget(null)}
          />
        )}
      </ModalPresence>

      {/* Item Modals */}
      <ModalPresence value={vendorModal.open ? vendorModal : null}>
        {(vm) => (
          <VendorModal
            noteId={note.id}
            currency={data.currency}
            initial={vm.item}
            defaultCategory={vm.defaultCategory}
            defaultItemName={vm.defaultItemName}
            payers={data.payers}
            expectedGuests={data.expectedGuests || 100}
            onSave={handleSaveVendor}
            onDelete={handleDeleteVendor}
            onNotify={onNotify}
            onClose={() => setVendorModal({ open: false, item: null })}
          />
        )}
      </ModalPresence>
      <ModalPresence value={milestoneModal.open ? milestoneModal : null}>
        {(mm) => (
          <MilestoneModal
            initial={mm.item}
            defaultPhase={mm.defaultPhase}
            onSave={handleSaveMilestone}
            onDelete={handleDeleteMilestone}
            onClose={() => setMilestoneModal({ open: false, item: null })}
          />
        )}
      </ModalPresence>
      <ModalPresence value={dateModal.open ? dateModal : null}>
        {(dm) => (
          <ImportantDateModal
            initial={dm.item}
            vendors={data.vendors}
            onSave={handleSaveDate}
            onDelete={handleDeleteDate}
            onClose={() => setDateModal({ open: false, item: null })}
          />
        )}
      </ModalPresence>
      <ModalPresence value={scheduleModal.open ? scheduleModal : null}>
        {(sm) => (
          <ScheduleBlockModal
            initial={sm.item}
            vendors={data.vendors}
            onSave={handleSaveScheduleBlock}
            onDelete={handleDeleteScheduleBlock}
            onClose={() => setScheduleModal({ open: false, item: null })}
          />
        )}
      </ModalPresence>
      <ModalPresence value={guestModal.open ? guestModal : null}>
        {(gm) => (
          <GuestModal
            initial={gm.item}
            tableNames={allTableNames}
            onSave={handleSaveGuest}
            onDelete={handleDeleteGuest}
            onClose={() => setGuestModal({ open: false, item: null })}
          />
        )}
      </ModalPresence>
      <ModalPresence value={bulkGuestsOpen}>
        {() => (
          <BulkGuestsModal
            onImport={handleBulkImportGuests}
            onClose={() => setBulkGuestsOpen(false)}
          />
        )}
      </ModalPresence>
      <ModalPresence value={tableModal.open ? tableModal : null}>
        {(tm) => (
          <TableConfigModal
            initial={tm.item}
            onSave={handleSaveTable}
            onDelete={handleDeleteTable}
            onClose={() => setTableModal({ open: false, item: null })}
          />
        )}
      </ModalPresence>
      <ModalPresence value={contributionOpen}>
        {() => (
          <ContributionModal
            payers={data.payers}
            onSave={handleSaveContribution}
            onClose={() => setContributionOpen(false)}
          />
        )}
      </ModalPresence>
    </div>
  );
}
