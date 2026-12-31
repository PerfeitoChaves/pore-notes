import { randomToken } from './randomId.ts';
import { formatMoney, parseFinancesData, withPlainSpaces, type CurrencyCode } from './finances.ts';
import { plural } from './plural.ts';
import type { Note } from '../types/note.ts';

/* ───────────────────────────── Types ───────────────────────────── */

export type EventPresetKind = 'wedding' | 'party' | 'corporate' | 'trip' | 'custom';

export type EventCategoryId =
  | 'local'
  | 'buffet'
  | 'decoracao'
  | 'foto_video'
  | 'musica'
  | 'traje_beleza'
  | 'cerimonial'
  | 'convites'
  | 'documentos'
  | 'hospedagem'
  | 'outros';

export type VendorStatus =
  | 'pesquisando'
  | 'orcado'
  | 'negociando'
  | 'contratado'
  | 'pago'
  | 'descartado';

export type EventMilestonePhase =
  | '12m+'
  | '9-12m'
  | '6-9m'
  | '3-6m'
  | '1-3m'
  | 'semana'
  | 'dia'
  | 'pos';

export type GuestRsvpStatus = 'pendente' | 'confirmado' | 'recusado';

export type GuestGroup =
  | 'noiva'
  | 'noivo'
  | 'familia'
  | 'amigos'
  | 'padrinhos'
  | 'trabalho'
  | 'outros';

export type EventPriority = 'baixa' | 'media' | 'alta';

export type EventCoverTheme =
  | 'champagne'
  | 'botanical'
  | 'terracotta'
  | 'midnight'
  | 'pearl'
  | 'rose'
  | 'lavender';

export type EventStatus = 'planejando' | 'confirmado' | 'reta_final' | 'concluido' | 'arquivado';

export type EventFontStyle = 'editorial' | 'modern' | 'classic';

export interface EventModulesConfig {
  guests: boolean;
  tables: boolean;
  ceremony: boolean;
  music: boolean;
  packing: boolean;
}

export interface EventColorSwatch {
  id: string;
  name: string;
  hex: string;
}

export interface EventContribution {
  id: string;
  label: string;
  contributor: string;
  date: string; // YYYY-MM-DD
  amountCents: number;
  received: boolean;
  notes?: string;
}

export type EventTableShape = 'round' | 'rect' | 'imperial';

export interface EventTableConfig {
  id: string;
  name: string;
  capacity: number;
  shape: EventTableShape;
  zone?: string;
  notes?: string;
}

export type EventMusicSection = 'cerimonia' | 'recepcao' | 'festa' | 'proibidas';

export interface EventMusicCue {
  id: string;
  section: EventMusicSection;
  moment: string;
  song: string;
  artist?: string;
  link?: string;
  confirmed: boolean;
  notes?: string;
}

export type EventPackingCategory = 'documentos' | 'kit_dia' | 'diy_compras' | 'enxoval' | 'logistica';

export interface EventPackingItem {
  id: string;
  category: EventPackingCategory;
  title: string;
  quantity: number;
  owner?: string;
  vendorId?: string;
  estimatedCents?: number;
  done: boolean;
  notes?: string;
}

export interface EventVendorDeliverable {
  id: string;
  text: string;
  done: boolean;
}

export type GuestPriority = 'A' | 'B' | 'C';

export type ScheduleTrack = 'cerimonia' | 'festa' | 'bastidores' | 'noivos';

export interface EventAttachment {
  mediaId: string;
  name: string;
}

export interface EventVendorPayment {
  id: string;
  label: string;
  dueDate: string; // YYYY-MM-DD
  amountCents: number;
  paid: boolean;
  paidDate?: string; // YYYY-MM-DD
  method?: string;
  paidBy?: string;
  notes?: string;
  linkedFinanceNoteId?: string;
  linkedFinanceItemId?: string;
}

export interface EventVendor {
  id: string;
  itemName: string;
  category: EventCategoryId;
  vendorName: string;
  status: VendorStatus;
  quotedCents: number;
  contractedCents: number;
  pricingModel?: 'fixed' | 'per_guest';
  unitPriceCents?: number;
  contractSigned?: boolean;
  pixKey?: string;
  deliverables?: EventVendorDeliverable[];
  rating?: number; // 1..5
  contactName?: string;
  phone?: string;
  email?: string;
  instagram?: string;
  website?: string;
  address?: string;
  contractDate?: string; // YYYY-MM-DD
  pros?: string;
  cons?: string;
  notes?: string;
  attachments?: EventAttachment[];
  payments: EventVendorPayment[];
}

export interface EventMilestone {
  id: string;
  phase: EventMilestonePhase;
  title: string;
  dueDate?: string; // YYYY-MM-DD
  done: boolean;
  category?: EventCategoryId;
  priority: EventPriority;
  owner?: string;
  notes?: string;
}

export interface EventDateItem {
  id: string;
  title: string;
  date: string; // YYYY-MM-DD
  time?: string; // HH:mm
  location?: string;
  vendorId?: string;
  done: boolean;
  notes?: string;
}

export interface EventScheduleBlock {
  id: string;
  startTime: string; // HH:mm
  endTime?: string; // HH:mm
  title: string;
  track?: ScheduleTrack;
  musicCue?: string;
  location?: string;
  owner?: string;
  vendorId?: string;
  done: boolean;
  notes?: string;
}

export interface EventGuest {
  id: string;
  name: string;
  group: GuestGroup;
  rsvp: GuestRsvpStatus;
  priority?: GuestPriority;
  adults: number;
  children: number;
  babies?: number;
  table?: string;
  phone?: string;
  dietary?: string;
  saveTheDateSent?: boolean;
  inviteSent: boolean;
  giftReceived?: string;
  thankYouSent?: boolean;
  notes?: string;
}

export interface EventData {
  version: 1;
  preset: EventPresetKind;
  status?: EventStatus;
  coverStyle?: EventCoverTheme;
  coverImage?: string; // media:<id>
  coverFocusY?: number; // 0..100
  monogram?: string;
  fontStyle?: EventFontStyle;
  accentColor?: string; // #rrggbb
  modules?: Partial<EventModulesConfig>;
  subtitle?: string;
  eventDate: string; // YYYY-MM-DD
  eventTime?: string; // HH:mm
  ceremonyVenueName?: string;
  ceremonyVenueAddress?: string;
  ceremonyTime?: string;
  venueName?: string;
  venueAddress?: string;
  dressCode?: string;
  eventStyle?: string;
  palette?: EventColorSwatch[];
  currency: CurrencyCode;
  expectedGuests: number;
  totalBudgetCents: number;
  contingencyPct?: number;
  payers?: string[];
  contributions?: EventContribution[];
  tables?: EventTableConfig[];
  musicCues?: EventMusicCue[];
  packingItems?: EventPackingItem[];
  categoryBudgets: Partial<Record<EventCategoryId, number>>;
  notes?: string;
  vendors: EventVendor[];
  milestones: EventMilestone[];
  dates: EventDateItem[];
  schedule: EventScheduleBlock[];
  guests: EventGuest[];
}

export interface EventSummary {
  countdownDays: number | null;
  totalBudgetCents: number;
  contractedCents: number;
  quotedOnlyCents: number;
  paidCents: number;
  pendingCents: number;
  overdueCents: number;
  overdueCount: number;
  remainingBudgetCents: number;
  costPerGuestCents: number;
  vendorsTotal: number;
  vendorsContracted: number;
  vendorsQuoting: number;
  milestonesTotal: number;
  milestonesDone: number;
  datesUpcomingCount: number;
  guestsTotalPeople: number;
  guestsConfirmedPeople: number;
  guestsPendingPeople: number;
  guestsDeclinedPeople: number;
  guestsAdultsPeople: number;
  guestsChildrenPeople: number;
  guestsBabiesPeople: number;
  invitesSentCount: number;
  dietaryCount: number;
  contributionsReceivedCents: number;
  contributionsPlannedCents: number;
  contingencyCents: number;
  contractsSignedCount: number;
  contractsUnsignedCount: number;
}

export interface EventCategorySummary {
  category: EventCategoryId;
  label: string;
  shortLabel: string;
  color: string;
  plannedCents: number;
  contractedCents: number;
  paidCents: number;
  pendingCents: number;
  quotingCount: number;
  vendorCount: number;
  contractedCount: number;
}

export interface EventCashflowPaymentRow {
  vendorId: string;
  vendorName: string;
  itemName: string;
  category: EventCategoryId;
  payment: EventVendorPayment;
  status: 'paid' | 'overdue' | 'pending';
}

export interface EventMonthlyCashflow {
  monthKey: string; // YYYY-MM
  label: string;
  totalCents: number;
  paidCents: number;
  pendingCents: number;
  overdueCents: number;
  rows: EventCashflowPaymentRow[];
}

export interface UpcomingEventRow {
  key: string;
  noteId: string;
  eventTitle: string;
  kind: 'date' | 'milestone' | 'payment';
  title: string;
  subtitle?: string;
  date: string;
  overdue: boolean;
  amountCents?: number;
  currency: CurrencyCode;
}

export interface UpcomingEventsOverview {
  eventCount: number;
  primaryEvent: {
    noteId: string;
    title: string;
    eventDate: string;
    countdownDays: number | null;
    venueName?: string;
  } | null;
  entries: UpcomingEventRow[];
}

/* ─────────────────────────── Metadata ──────────────────────────── */

export interface EventCategoryMeta {
  id: EventCategoryId;
  label: string;
  shortLabel: string;
  color: string;
}

export const EVENT_CATEGORIES: readonly EventCategoryMeta[] = [
  { id: 'local', label: 'Local & Espaço', shortLabel: 'Local', color: '#8b5e3c' },
  { id: 'buffet', label: 'Buffet & Bebidas', shortLabel: 'Buffet', color: '#c26d3a' },
  { id: 'decoracao', label: 'Decoração & Flores', shortLabel: 'Decoração', color: '#6b8e6b' },
  { id: 'foto_video', label: 'Foto & Vídeo', shortLabel: 'Foto/Vídeo', color: '#4d6f9e' },
  { id: 'musica', label: 'Música & DJ / Banda', shortLabel: 'Música', color: '#7a5fa1' },
  { id: 'traje_beleza', label: 'Trajes & Beleza', shortLabel: 'Traje/Beleza', color: '#b56576' },
  { id: 'cerimonial', label: 'Cerimonial & Assessoria', shortLabel: 'Cerimonial', color: '#4f7d7a' },
  { id: 'convites', label: 'Convites & Papelaria', shortLabel: 'Convites', color: '#a07c4f' },
  { id: 'documentos', label: 'Cartório & Documentos', shortLabel: 'Documentos', color: '#5c6b73' },
  { id: 'hospedagem', label: 'Hospedagem & Transporte', shortLabel: 'Logística', color: '#4c7b96' },
  { id: 'outros', label: 'Outros & Lembranças', shortLabel: 'Outros', color: '#767676' },
];

export const VENDOR_STATUS_LIST: readonly {
  id: VendorStatus;
  label: string;
  shortLabel: string;
}[] = [
  { id: 'pesquisando', label: 'Pesquisando', shortLabel: 'Pesquisa' },
  { id: 'orcado', label: 'Orçado', shortLabel: 'Orçado' },
  { id: 'negociando', label: 'Negociando', shortLabel: 'Negociando' },
  { id: 'contratado', label: 'Contratado', shortLabel: 'Contratado' },
  { id: 'pago', label: 'Quitado', shortLabel: 'Pago' },
  { id: 'descartado', label: 'Descartado', shortLabel: 'Descartado' },
];

export const VENDOR_STATUS_META: Record<VendorStatus, { label: string; shortLabel: string }> =
  Object.fromEntries(VENDOR_STATUS_LIST.map((s) => [s.id, { label: s.label, shortLabel: s.shortLabel }])) as Record<
    VendorStatus,
    { label: string; shortLabel: string }
  >;

export const EVENT_PHASES: readonly {
  id: EventMilestonePhase;
  label: string;
  shortLabel: string;
}[] = [
  { id: '12m+', label: '12+ meses antes', shortLabel: '12m+' },
  { id: '9-12m', label: '9 a 12 meses antes', shortLabel: '9–12m' },
  { id: '6-9m', label: '6 a 9 meses antes', shortLabel: '6–9m' },
  { id: '3-6m', label: '3 a 6 meses antes', shortLabel: '3–6m' },
  { id: '1-3m', label: '1 a 3 meses antes', shortLabel: '1–3m' },
  { id: 'semana', label: 'Semana do evento', shortLabel: 'Semana' },
  { id: 'dia', label: 'Dia do evento', shortLabel: 'No dia' },
  { id: 'pos', label: 'Pós-evento', shortLabel: 'Pós' },
];

export const GUEST_GROUPS: readonly { id: GuestGroup; label: string }[] = [
  { id: 'noiva', label: 'Noiva' },
  { id: 'noivo', label: 'Noivo' },
  { id: 'padrinhos', label: 'Padrinhos' },
  { id: 'familia', label: 'Família' },
  { id: 'amigos', label: 'Amigos' },
  { id: 'trabalho', label: 'Trabalho' },
  { id: 'outros', label: 'Outros' },
];

export const GUEST_RSVP_META: Record<GuestRsvpStatus, { label: string; next: GuestRsvpStatus }> = {
  pendente: { label: 'Pendente', next: 'confirmado' },
  confirmado: { label: 'Confirmado', next: 'recusado' },
  recusado: { label: 'Recusado', next: 'pendente' },
};

export const EVENT_STATUS_LIST: readonly {
  id: EventStatus;
  label: string;
  shortLabel: string;
  tone: 'info' | 'ok' | 'warn' | 'muted';
  next: EventStatus;
}[] = [
  { id: 'planejando', label: 'Planejando', shortLabel: 'Planejando', tone: 'info', next: 'confirmado' },
  { id: 'confirmado', label: 'Confirmado', shortLabel: 'Confirmado', tone: 'ok', next: 'reta_final' },
  { id: 'reta_final', label: 'Reta final', shortLabel: 'Reta final', tone: 'warn', next: 'concluido' },
  { id: 'concluido', label: 'Concluído', shortLabel: 'Concluído', tone: 'ok', next: 'arquivado' },
  { id: 'arquivado', label: 'Arquivado', shortLabel: 'Arquivado', tone: 'muted', next: 'planejando' },
];

export const EVENT_STATUS_META: Record<
  EventStatus,
  { label: string; shortLabel: string; tone: 'info' | 'ok' | 'warn' | 'muted'; next: EventStatus }
> = Object.fromEntries(
  EVENT_STATUS_LIST.map((s) => [s.id, { label: s.label, shortLabel: s.shortLabel, tone: s.tone, next: s.next }]),
) as Record<
  EventStatus,
  { label: string; shortLabel: string; tone: 'info' | 'ok' | 'warn' | 'muted'; next: EventStatus }
>;

export function getEffectiveEventStatus(data: Pick<EventData, 'status'>): EventStatus {
  return data.status && VALID_EVENT_STATUSES.has(data.status) ? data.status : 'planejando';
}

export const EVENT_FONT_STYLES: readonly {
  id: EventFontStyle;
  label: string;
  description: string;
  cssFamily: string;
}[] = [
  {
    id: 'editorial',
    label: 'Serifada',
    description: 'Serifa refinada (Newsreader) estilo convite clássico',
    cssFamily: 'var(--font-serif)',
  },
  {
    id: 'modern',
    label: 'Moderna',
    description: 'Sans-serif limpa e contemporânea (Figtree)',
    cssFamily: 'var(--font-sans)',
  },
  {
    id: 'classic',
    label: 'Clássica',
    description: 'Serifa literária quente e atemporal (Lora)',
    cssFamily: 'var(--font-lora)',
  },
];

export function getDefaultModulesForPreset(preset: EventPresetKind): EventModulesConfig {
  if (preset === 'wedding') {
    return { guests: true, tables: true, ceremony: true, music: true, packing: true };
  }
  if (preset === 'party') {
    return { guests: true, tables: true, ceremony: false, music: true, packing: true };
  }
  if (preset === 'corporate' || preset === 'trip') {
    return { guests: true, tables: false, ceremony: false, music: false, packing: true };
  }
  return { guests: true, tables: true, ceremony: false, music: true, packing: true };
}

export function resolveEventModules(
  data: Pick<EventData, 'preset' | 'modules'>,
): EventModulesConfig {
  const defaults = getDefaultModulesForPreset(data.preset);
  if (!data.modules) return defaults;
  return {
    guests: typeof data.modules.guests === 'boolean' ? data.modules.guests : defaults.guests,
    tables: typeof data.modules.tables === 'boolean' ? data.modules.tables : defaults.tables,
    ceremony: typeof data.modules.ceremony === 'boolean' ? data.modules.ceremony : defaults.ceremony,
    music: typeof data.modules.music === 'boolean' ? data.modules.music : defaults.music,
    packing: typeof data.modules.packing === 'boolean' ? data.modules.packing : defaults.packing,
  };
}

const MONOGRAM_STOPWORDS = new Set([
  'de', 'da', 'do', 'das', 'dos', 'e', 'o', 'a', 'os', 'as', 'nosso', 'nossa',
  'evento', 'festa', 'viagem', 'planejamento', 'casamento', 'completo', 'retiro',
  'corporativo', 'em', 'para', 'com',
]);

export function suggestEventMonogram(title: string, subtitle?: string): string {
  const checkCouple = (raw: string | undefined): string | null => {
    if (!raw) return null;
    const cleaned = raw.trim();
    if (!cleaned) return null;
    const sepMatch = cleaned.split(/\s*(?:&|\+|\be\b)\s*/i).map((s) => s.trim()).filter(Boolean);
    if (sepMatch.length === 2 && (cleaned.includes('&') || cleaned.includes('+') || /\s+e\s+/i.test(cleaned))) {
      const a = sepMatch[0].match(/[\p{L}\p{N}]/u)?.[0];
      const b = sepMatch[1].match(/[\p{L}\p{N}]/u)?.[0];
      if (a && b) return `${a.toUpperCase()} & ${b.toUpperCase()}`;
    }
    return null;
  };
  const couple = checkCouple(subtitle) ?? checkCouple(title);
  if (couple) return couple;
  const words = (title || subtitle || 'E')
    .trim()
    .split(/\s+/)
    .map((w) => w.replace(/[^\p{L}\p{N}]/gu, ''))
    .filter(Boolean);
  const significant = words.filter((w) => !MONOGRAM_STOPWORDS.has(w.toLocaleLowerCase('pt-BR')));
  const chosen = significant.length > 0 ? significant : words;
  if (chosen.length >= 2) {
    return chosen.slice(0, 3).map((w) => w[0].toUpperCase()).join('');
  }
  if (chosen.length === 1) {
    return chosen[0].slice(0, 2).toUpperCase();
  }
  return 'EV';
}

/**
 * A new event from what the creation form says. What the form does not mention comes from the starter
 * plan; what was left empty in it stays empty, a budget included.
 */
export function createEventFromForm(
  form: Partial<EventData> & { includeStarterPlan?: boolean },
  todayIso: string,
): EventData {
  const { includeStarterPlan = true, preset = 'wedding', eventDate, totalBudgetCents, ...typed } = form;
  const base = createDefaultEventsData(includeStarterPlan ? preset : 'custom', eventDate, todayIso);
  const data: EventData = { ...base, ...typed, preset };
  if (!includeStarterPlan) data.categoryBudgets = {};
  if (totalBudgetCents !== undefined) {
    data.totalBudgetCents = totalBudgetCents;
    data.categoryBudgets = updateCategoryBudgetsForTotal(data, totalBudgetCents);
  }
  return data;
}

export function updateCategoryBudgetsForTotal(
  prev: Pick<EventData, 'categoryBudgets'>,
  nextTotalCents: number,
): Partial<Record<EventCategoryId, number>> {
  const target = Math.max(0, Math.round(nextTotalCents));
  if (target <= 0) return {};
  const entries = Object.entries(prev.categoryBudgets).filter(
    ([, val]) => typeof val === 'number' && val > 0,
  ) as [EventCategoryId, number][];
  if (entries.length === 0) {
    return weddingCategoryBudgets(target);
  }
  const prevSum = entries.reduce((sum, [, val]) => sum + val, 0);
  if (prevSum <= 0) return weddingCategoryBudgets(target);

  const scaled: Partial<Record<EventCategoryId, number>> = {};
  let assigned = 0;
  let largestKey = entries[0][0];
  let largestVal = entries[0][1];
  for (const [id, val] of entries) {
    if (val > largestVal) {
      largestVal = val;
      largestKey = id;
    }
    const nextVal = Math.round((val / prevSum) * target);
    scaled[id] = nextVal;
    assigned += nextVal;
  }
  const diff = target - assigned;
  if (diff !== 0) {
    scaled[largestKey] = Math.max(0, (scaled[largestKey] ?? 0) + diff);
  }
  return scaled;
}

export const EVENT_PRESETS: readonly {
  id: EventPresetKind;
  label: string;
  defaultTitle: string;
  description: string;
}[] = [
  {
    id: 'wedding',
    label: 'Casamento completo',
    defaultTitle: 'Nosso Casamento',
    description: 'Checklist por fase, datas do civil e degustação, roteiro do dia e divisão de orçamento.',
  },
  {
    id: 'party',
    label: 'Festa / Aniversário',
    defaultTitle: 'Festa',
    description: 'Espaço, buffet, decoração, lista de convidados e cronograma enxuto.',
  },
  {
    id: 'corporate',
    label: 'Corporativo',
    defaultTitle: 'Evento Corporativo',
    description: 'Prazos de produção, palestrantes, fornecedores e roteiro de palco.',
  },
  {
    id: 'trip',
    label: 'Viagem / Retiro',
    defaultTitle: 'Viagem',
    description: 'Hospedagem, transporte, reservas, participantes e roteiro diário.',
  },
  {
    id: 'custom',
    label: 'Em branco',
    defaultTitle: 'Novo Evento',
    description: 'Comece do zero e personalize todas as datas, tarefas e fornecedores.',
  },
];

const VALID_PRESETS = new Set<EventPresetKind>(['wedding', 'party', 'corporate', 'trip', 'custom']);
const VALID_CATEGORIES = new Set<EventCategoryId>(EVENT_CATEGORIES.map((c) => c.id));
const VALID_VENDOR_STATUSES = new Set<VendorStatus>(VENDOR_STATUS_LIST.map((s) => s.id));
const VALID_PHASES = new Set<EventMilestonePhase>(EVENT_PHASES.map((p) => p.id));
const VALID_GUEST_GROUPS = new Set<GuestGroup>(GUEST_GROUPS.map((g) => g.id));
const VALID_RSVP = new Set<GuestRsvpStatus>(['pendente', 'confirmado', 'recusado']);
const VALID_PRIORITIES = new Set<EventPriority>(['baixa', 'media', 'alta']);
const VALID_CURRENCIES = new Set<CurrencyCode>(['BRL', 'USD', 'EUR']);
const VALID_COVER_THEMES = new Set<EventCoverTheme>([
  'champagne',
  'botanical',
  'terracotta',
  'midnight',
  'pearl',
  'rose',
  'lavender',
]);
const VALID_EVENT_STATUSES = new Set<EventStatus>([
  'planejando',
  'confirmado',
  'reta_final',
  'concluido',
  'arquivado',
]);
const VALID_FONT_STYLES = new Set<EventFontStyle>(['editorial', 'modern', 'classic']);
const COVER_MEDIA_URI_RE = /^media:[a-zA-Z0-9_-]+$/;
const VALID_TABLE_SHAPES = new Set<EventTableShape>(['round', 'rect', 'imperial']);
const VALID_MUSIC_SECTIONS = new Set<EventMusicSection>(['cerimonia', 'recepcao', 'festa', 'proibidas']);
const VALID_PACKING_CATS = new Set<EventPackingCategory>(['documentos', 'kit_dia', 'diy_compras', 'enxoval', 'logistica']);
const VALID_GUEST_PRIORITIES = new Set<GuestPriority>(['A', 'B', 'C']);
const VALID_SCHEDULE_TRACKS = new Set<ScheduleTrack>(['cerimonia', 'festa', 'bastidores', 'noivos']);
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^\d{2}:\d{2}$/;
const MEDIA_ID_RE = /^[a-zA-Z0-9_-]+$/;
const IG_HANDLE_RE = /^[a-zA-Z0-9._]{1,30}$/;
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const MAX_CENTS = 10_000_000_000;

const MONTHS_PT_FULL = [
  'Janeiro',
  'Fevereiro',
  'Março',
  'Abril',
  'Maio',
  'Junho',
  'Julho',
  'Agosto',
  'Setembro',
  'Outubro',
  'Novembro',
  'Dezembro',
] as const;

export function getEventCategoryMeta(id: EventCategoryId): EventCategoryMeta {
  return EVENT_CATEGORIES.find((c) => c.id === id) ?? EVENT_CATEGORIES[EVENT_CATEGORIES.length - 1];
}

export function getEventPhaseMeta(id: EventMilestonePhase) {
  return EVENT_PHASES.find((p) => p.id === id) ?? EVENT_PHASES[EVENT_PHASES.length - 1];
}

export function getGuestGroupLabel(id: GuestGroup): string {
  return GUEST_GROUPS.find((g) => g.id === id)?.label ?? 'Outros';
}

/* ────────────────────── Security & ID Helpers ──────────────────── */

export function makeEventItemId(prefix = 'ev'): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID().slice(0, 8)}`;
  }
  return `${prefix}_${Date.now().toString(36)}_${randomToken(4)}`;
}

export function sanitizeEventUrl(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(withScheme);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return undefined;
    return parsed.href;
  } catch {
    return undefined;
  }
}

export function normalizeInstagramUrl(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return undefined;
      const host = parsed.hostname.toLowerCase();
      if (host !== 'instagram.com' && host !== 'www.instagram.com') return undefined;
      const handle = parsed.pathname.split('/').filter(Boolean)[0]?.replace(/^@/, '');
      if (!handle || !IG_HANDLE_RE.test(handle)) return undefined;
      return `https://instagram.com/${handle}`;
    } catch {
      return undefined;
    }
  }
  const clean = trimmed.replace(/^@/, '').replace(/\/+$/, '');
  if (!IG_HANDLE_RE.test(clean)) return undefined;
  return `https://instagram.com/${clean}`;
}

export function buildWhatsAppUrl(phone: string | undefined): string | undefined {
  if (!phone) return undefined;
  const digits = phone.replace(/\D/g, '');
  if (digits.length < 8 || digits.length > 15) return undefined;
  const normalized = digits.length === 10 || digits.length === 11 ? `55${digits}` : digits;
  return `https://wa.me/${normalized}`;
}

export function buildWhatsAppUrlWithText(phone: string | undefined, text: string | undefined): string | undefined {
  const base = buildWhatsAppUrl(phone);
  if (!base) return undefined;
  const clean = text?.trim();
  if (!clean) return base;
  return `${base}?text=${encodeURIComponent(clean)}`;
}

export function buildGoogleMapsUrl(query: string | undefined): string | undefined {
  if (!query) return undefined;
  const clean = query.trim();
  if (!clean) return undefined;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(clean)}`;
}

function csvCell(value: string | number | boolean | undefined): string {
  const str = String(value ?? '');
  const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  if (/[",\n\r;]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

/* ───────────────────────── Date Helpers ────────────────────────── */

export function getLocalTodayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function parseIsoUtcMs(iso: string): number | null {
  if (!ISO_DATE_RE.test(iso)) return null;
  const [y, m, d] = iso.split('-').map(Number);
  if (!y || !m || !d || m < 1 || m > 12 || d < 1 || d > 31) return null;
  const ms = Date.UTC(y, m - 1, d);
  const check = new Date(ms);
  if (
    check.getUTCFullYear() !== y ||
    check.getUTCMonth() !== m - 1 ||
    check.getUTCDate() !== d
  ) {
    return null;
  }
  return ms;
}

/** Calendar day difference (`toIso - fromIso`), independent of DST. */
export function diffDaysIso(fromIso: string, toIso: string): number {
  const a = parseIsoUtcMs(fromIso);
  const b = parseIsoUtcMs(toIso);
  if (a === null || b === null) return 0;
  return Math.round((b - a) / 86_400_000);
}

export function addDaysIso(iso: string, deltaDays: number): string {
  const base = parseIsoUtcMs(iso);
  if (base === null) return iso;
  const next = new Date(base + deltaDays * 86_400_000);
  const y = next.getUTCFullYear();
  const m = String(next.getUTCMonth() + 1).padStart(2, '0');
  const d = String(next.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addMonthsIso(iso: string, deltaMonths: number): string {
  if (!ISO_DATE_RE.test(iso)) return iso;
  const [y, m, d] = iso.split('-').map(Number);
  const totalMonths = y * 12 + (m - 1) + deltaMonths;
  const ny = Math.floor(totalMonths / 12);
  const nm0 = ((totalMonths % 12) + 12) % 12;
  const lastDay = new Date(Date.UTC(ny, nm0 + 1, 0)).getUTCDate();
  const nd = Math.min(d, lastDay);
  return `${ny}-${String(nm0 + 1).padStart(2, '0')}-${String(nd).padStart(2, '0')}`;
}

export function formatEventDatePt(iso: string): string {
  const ms = parseIsoUtcMs(iso);
  if (ms === null) return iso;
  const dt = new Date(ms);
  return dt.toLocaleDateString('pt-BR', {
    day: '2-digit',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

export function formatEventShortDatePt(iso: string): string {
  const ms = parseIsoUtcMs(iso);
  if (ms === null) return iso;
  const dt = new Date(ms);
  return dt.toLocaleDateString('pt-BR', {
    day: '2-digit',
    month: 'short',
    timeZone: 'UTC',
  }).replace(/\.$/, '');
}

export function formatCountdownLabel(days: number | null): string {
  if (days === null) return 'Data a definir';
  if (days === 0) return 'É hoje!';
  if (days === 1) return 'Falta 1 dia';
  if (days > 1) return `Faltam ${days} dias`;
  if (days === -1) return 'Realizado ontem';
  return `Realizado há ${Math.abs(days)} dias`;
}

export function formatMonthKeyLabel(monthKey: string): string {
  const m = /^(\d{4})-(\d{2})$/.exec(monthKey);
  if (!m) return monthKey;
  const year = Number(m[1]);
  const idx = Number(m[2]) - 1;
  if (idx < 0 || idx > 11) return monthKey;
  return `${MONTHS_PT_FULL[idx]} de ${year}`;
}

/* ────────────────────── Parser & Serializer ────────────────────── */

function clampCents(v: unknown, fallback = 0): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) return fallback;
  return Math.max(0, Math.min(MAX_CENTS, Math.round(v)));
}

function cleanStr(v: unknown, maxLen: number): string | undefined {
  if (typeof v !== 'string') return undefined;
  const trimmed = v.trim();
  if (!trimmed) return undefined;
  return trimmed.slice(0, maxLen);
}

function cleanIsoDate(v: unknown): string | undefined {
  if (typeof v !== 'string') return undefined;
  const trimmed = v.trim();
  return parseIsoUtcMs(trimmed) !== null ? trimmed : undefined;
}

function cleanTime(v: unknown): string | undefined {
  if (typeof v !== 'string') return undefined;
  const trimmed = v.trim();
  return TIME_RE.test(trimmed) ? trimmed : undefined;
}

export function parseEventsData(raw: string): EventData {
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') return createDefaultEventsData('custom');

    const preset: EventPresetKind =
      typeof parsed.preset === 'string' && VALID_PRESETS.has(parsed.preset as EventPresetKind)
        ? (parsed.preset as EventPresetKind)
        : 'wedding';
    const currency: CurrencyCode =
      typeof parsed.currency === 'string' && VALID_CURRENCIES.has(parsed.currency as CurrencyCode)
        ? (parsed.currency as CurrencyCode)
        : 'BRL';
    const eventDate = cleanIsoDate(parsed.eventDate) ?? addMonthsIso(getLocalTodayIso(), 12);
    const expectedGuests =
      typeof parsed.expectedGuests === 'number' && Number.isFinite(parsed.expectedGuests)
        ? Math.max(0, Math.min(50_000, Math.round(parsed.expectedGuests)))
        : 0;
    const totalBudgetCents = clampCents(parsed.totalBudgetCents, 0);

    const categoryBudgets: Partial<Record<EventCategoryId, number>> = {};
    if (parsed.categoryBudgets && typeof parsed.categoryBudgets === 'object') {
      for (const [k, val] of Object.entries(parsed.categoryBudgets as Record<string, unknown>)) {
        if (VALID_CATEGORIES.has(k as EventCategoryId)) {
          const cents = clampCents(val, 0);
          if (cents > 0) categoryBudgets[k as EventCategoryId] = cents;
        }
      }
    }

    const vendors: EventVendor[] = [];
    if (Array.isArray(parsed.vendors)) {
      for (const entry of parsed.vendors) {
        if (!entry || typeof entry !== 'object') continue;
        const v = entry as Record<string, unknown>;
        const itemName = cleanStr(v.itemName, 140) ?? '';
        const vendorName = cleanStr(v.vendorName, 160) ?? '';
        if (!itemName && !vendorName) continue;
        const category: EventCategoryId =
          typeof v.category === 'string' && VALID_CATEGORIES.has(v.category as EventCategoryId)
            ? (v.category as EventCategoryId)
            : 'outros';
        const status: VendorStatus =
          typeof v.status === 'string' && VALID_VENDOR_STATUSES.has(v.status as VendorStatus)
            ? (v.status as VendorStatus)
            : 'pesquisando';
        const payments: EventVendorPayment[] = [];
        if (Array.isArray(v.payments)) {
          for (const pRaw of v.payments) {
            if (!pRaw || typeof pRaw !== 'object') continue;
            const p = pRaw as Record<string, unknown>;
            const label = cleanStr(p.label, 120) ?? 'Parcela';
            const dueDate = cleanIsoDate(p.dueDate) ?? getLocalTodayIso();
            payments.push({
              id: cleanStr(p.id, 64) ?? makeEventItemId('pay'),
              label,
              dueDate,
              amountCents: clampCents(p.amountCents, 0),
              paid: Boolean(p.paid),
              paidDate: cleanIsoDate(p.paidDate),
              method: cleanStr(p.method, 60),
              paidBy: cleanStr(p.paidBy, 80),
              notes: cleanStr(p.notes, 400),
              linkedFinanceNoteId: cleanStr(p.linkedFinanceNoteId, 80),
              linkedFinanceItemId: cleanStr(p.linkedFinanceItemId, 80),
            });
          }
        }
        const deliverables: EventVendorDeliverable[] = [];
        if (Array.isArray(v.deliverables)) {
          for (const dRaw of v.deliverables) {
            if (!dRaw || typeof dRaw !== 'object') continue;
            const d = dRaw as Record<string, unknown>;
            const text = cleanStr(d.text, 200);
            if (text) {
              deliverables.push({
                id: cleanStr(d.id, 64) ?? makeEventItemId('dlv'),
                text,
                done: Boolean(d.done),
              });
            }
          }
        }
        const attachments: EventAttachment[] = [];
        if (Array.isArray(v.attachments)) {
          for (const aRaw of v.attachments) {
            if (!aRaw || typeof aRaw !== 'object') continue;
            const a = aRaw as Record<string, unknown>;
            const mediaId = cleanStr(a.mediaId, 120);
            const name = cleanStr(a.name, 180);
            if (mediaId && MEDIA_ID_RE.test(mediaId) && name) {
              attachments.push({ mediaId, name });
            }
          }
        }
        const ratingRaw =
          typeof v.rating === 'number' && Number.isFinite(v.rating)
            ? Math.max(1, Math.min(5, Math.round(v.rating)))
            : undefined;
        const pricingModel: 'fixed' | 'per_guest' | undefined =
          v.pricingModel === 'per_guest' ? 'per_guest' : v.pricingModel === 'fixed' ? 'fixed' : undefined;
        const unitPriceCents = clampCents(v.unitPriceCents, 0);
        vendors.push({
          id: cleanStr(v.id, 64) ?? makeEventItemId('vnd'),
          itemName: itemName || vendorName,
          category,
          vendorName: vendorName || itemName,
          status,
          quotedCents: clampCents(v.quotedCents, 0),
          contractedCents: clampCents(v.contractedCents, 0),
          pricingModel,
          unitPriceCents: unitPriceCents > 0 ? unitPriceCents : undefined,
          contractSigned: typeof v.contractSigned === 'boolean' ? v.contractSigned : undefined,
          pixKey: cleanStr(v.pixKey, 160),
          deliverables: deliverables.length > 0 ? deliverables : undefined,
          rating: ratingRaw,
          contactName: cleanStr(v.contactName, 120),
          phone: cleanStr(v.phone, 40),
          email: cleanStr(v.email, 160),
          instagram: cleanStr(v.instagram, 200),
          website: sanitizeEventUrl(typeof v.website === 'string' ? v.website : undefined),
          address: cleanStr(v.address, 240),
          contractDate: cleanIsoDate(v.contractDate),
          pros: cleanStr(v.pros, 600),
          cons: cleanStr(v.cons, 600),
          notes: cleanStr(v.notes, 2000),
          attachments: attachments.length > 0 ? attachments : undefined,
          payments,
        });
      }
    }

    const milestones: EventMilestone[] = [];
    if (Array.isArray(parsed.milestones)) {
      for (const mRaw of parsed.milestones) {
        if (!mRaw || typeof mRaw !== 'object') continue;
        const m = mRaw as Record<string, unknown>;
        const title = cleanStr(m.title, 200);
        if (!title) continue;
        milestones.push({
          id: cleanStr(m.id, 64) ?? makeEventItemId('ms'),
          phase:
            typeof m.phase === 'string' && VALID_PHASES.has(m.phase as EventMilestonePhase)
              ? (m.phase as EventMilestonePhase)
              : '3-6m',
          title,
          dueDate: cleanIsoDate(m.dueDate),
          done: Boolean(m.done),
          category:
            typeof m.category === 'string' && VALID_CATEGORIES.has(m.category as EventCategoryId)
              ? (m.category as EventCategoryId)
              : undefined,
          priority:
            typeof m.priority === 'string' && VALID_PRIORITIES.has(m.priority as EventPriority)
              ? (m.priority as EventPriority)
              : 'media',
          owner: cleanStr(m.owner, 80),
          notes: cleanStr(m.notes, 800),
        });
      }
    }

    const dates: EventDateItem[] = [];
    if (Array.isArray(parsed.dates)) {
      for (const dRaw of parsed.dates) {
        if (!dRaw || typeof dRaw !== 'object') continue;
        const d = dRaw as Record<string, unknown>;
        const title = cleanStr(d.title, 180);
        const date = cleanIsoDate(d.date);
        if (!title || !date) continue;
        dates.push({
          id: cleanStr(d.id, 64) ?? makeEventItemId('dt'),
          title,
          date,
          time: cleanTime(d.time),
          location: cleanStr(d.location, 200),
          vendorId: cleanStr(d.vendorId, 64),
          done: Boolean(d.done),
          notes: cleanStr(d.notes, 800),
        });
      }
    }

    const schedule: EventScheduleBlock[] = [];
    if (Array.isArray(parsed.schedule)) {
      for (const sRaw of parsed.schedule) {
        if (!sRaw || typeof sRaw !== 'object') continue;
        const s = sRaw as Record<string, unknown>;
        const title = cleanStr(s.title, 180);
        const startTime = cleanTime(s.startTime);
        if (!title || !startTime) continue;
        const track: ScheduleTrack | undefined =
          typeof s.track === 'string' && VALID_SCHEDULE_TRACKS.has(s.track as ScheduleTrack)
            ? (s.track as ScheduleTrack)
            : undefined;
        schedule.push({
          id: cleanStr(s.id, 64) ?? makeEventItemId('sch'),
          startTime,
          endTime: cleanTime(s.endTime),
          title,
          track,
          musicCue: cleanStr(s.musicCue, 200),
          location: cleanStr(s.location, 180),
          owner: cleanStr(s.owner, 100),
          vendorId: cleanStr(s.vendorId, 64),
          done: Boolean(s.done),
          notes: cleanStr(s.notes, 800),
        });
      }
    }

    const guests: EventGuest[] = [];
    if (Array.isArray(parsed.guests)) {
      for (const gRaw of parsed.guests) {
        if (!gRaw || typeof gRaw !== 'object') continue;
        const g = gRaw as Record<string, unknown>;
        const name = cleanStr(g.name, 160);
        if (!name) continue;
        const adults =
          typeof g.adults === 'number' && Number.isFinite(g.adults)
            ? Math.max(0, Math.min(50, Math.round(g.adults)))
            : 1;
        const children =
          typeof g.children === 'number' && Number.isFinite(g.children)
            ? Math.max(0, Math.min(50, Math.round(g.children)))
            : 0;
        const babiesRaw =
          typeof g.babies === 'number' && Number.isFinite(g.babies)
            ? Math.max(0, Math.min(20, Math.round(g.babies)))
            : 0;
        const priority: GuestPriority | undefined =
          typeof g.priority === 'string' && VALID_GUEST_PRIORITIES.has(g.priority as GuestPriority)
            ? (g.priority as GuestPriority)
            : undefined;
        guests.push({
          id: cleanStr(g.id, 64) ?? makeEventItemId('gst'),
          name,
          group:
            typeof g.group === 'string' && VALID_GUEST_GROUPS.has(g.group as GuestGroup)
              ? (g.group as GuestGroup)
              : 'amigos',
          rsvp:
            typeof g.rsvp === 'string' && VALID_RSVP.has(g.rsvp as GuestRsvpStatus)
              ? (g.rsvp as GuestRsvpStatus)
              : 'pendente',
          priority,
          adults,
          children,
          babies: babiesRaw > 0 ? babiesRaw : undefined,
          table: cleanStr(g.table, 60),
          phone: cleanStr(g.phone, 40),
          dietary: cleanStr(g.dietary, 240),
          saveTheDateSent: typeof g.saveTheDateSent === 'boolean' ? g.saveTheDateSent : undefined,
          inviteSent: Boolean(g.inviteSent),
          giftReceived: cleanStr(g.giftReceived, 240),
          thankYouSent: typeof g.thankYouSent === 'boolean' ? g.thankYouSent : undefined,
          notes: cleanStr(g.notes, 600),
        });
      }
    }

    const palette: EventColorSwatch[] = [];
    if (Array.isArray(parsed.palette)) {
      for (const swRaw of parsed.palette) {
        if (!swRaw || typeof swRaw !== 'object') continue;
        const sw = swRaw as Record<string, unknown>;
        const name = cleanStr(sw.name, 60);
        const hex = typeof sw.hex === 'string' ? sw.hex.trim() : '';
        if (name && HEX_COLOR_RE.test(hex)) {
          palette.push({ id: cleanStr(sw.id, 64) ?? makeEventItemId('clr'), name, hex: hex.toLowerCase() });
        }
      }
    }

    const payers: string[] = [];
    if (Array.isArray(parsed.payers)) {
      for (const p of parsed.payers) {
        const cleaned = cleanStr(p, 80);
        if (cleaned && !payers.includes(cleaned)) payers.push(cleaned);
      }
    }

    const contributions: EventContribution[] = [];
    if (Array.isArray(parsed.contributions)) {
      for (const cRaw of parsed.contributions) {
        if (!cRaw || typeof cRaw !== 'object') continue;
        const c = cRaw as Record<string, unknown>;
        const label = cleanStr(c.label, 140);
        if (!label) continue;
        contributions.push({
          id: cleanStr(c.id, 64) ?? makeEventItemId('ctr'),
          label,
          contributor: cleanStr(c.contributor, 100) ?? 'Não informado',
          date: cleanIsoDate(c.date) ?? getLocalTodayIso(),
          amountCents: clampCents(c.amountCents, 0),
          received: Boolean(c.received),
          notes: cleanStr(c.notes, 400),
        });
      }
    }

    const tables: EventTableConfig[] = [];
    if (Array.isArray(parsed.tables)) {
      for (const tRaw of parsed.tables) {
        if (!tRaw || typeof tRaw !== 'object') continue;
        const t = tRaw as Record<string, unknown>;
        const name = cleanStr(t.name, 60);
        if (!name) continue;
        const capacity =
          typeof t.capacity === 'number' && Number.isFinite(t.capacity)
            ? Math.max(1, Math.min(100, Math.round(t.capacity)))
            : 8;
        const shape: EventTableShape =
          typeof t.shape === 'string' && VALID_TABLE_SHAPES.has(t.shape as EventTableShape)
            ? (t.shape as EventTableShape)
            : 'round';
        tables.push({
          id: cleanStr(t.id, 64) ?? makeEventItemId('tbl'),
          name,
          capacity,
          shape,
          zone: cleanStr(t.zone, 80),
          notes: cleanStr(t.notes, 300),
        });
      }
    }

    const musicCues: EventMusicCue[] = [];
    if (Array.isArray(parsed.musicCues)) {
      for (const mRaw of parsed.musicCues) {
        if (!mRaw || typeof mRaw !== 'object') continue;
        const m = mRaw as Record<string, unknown>;
        const moment = cleanStr(m.moment, 120);
        if (!moment) continue;
        const section: EventMusicSection =
          typeof m.section === 'string' && VALID_MUSIC_SECTIONS.has(m.section as EventMusicSection)
            ? (m.section as EventMusicSection)
            : 'cerimonia';
        musicCues.push({
          id: cleanStr(m.id, 64) ?? makeEventItemId('mus'),
          section,
          moment,
          song: cleanStr(m.song, 160) ?? '',
          artist: cleanStr(m.artist, 120),
          link: sanitizeEventUrl(typeof m.link === 'string' ? m.link : undefined),
          confirmed: Boolean(m.confirmed),
          notes: cleanStr(m.notes, 400),
        });
      }
    }

    const packingItems: EventPackingItem[] = [];
    if (Array.isArray(parsed.packingItems)) {
      for (const pRaw of parsed.packingItems) {
        if (!pRaw || typeof pRaw !== 'object') continue;
        const pk = pRaw as Record<string, unknown>;
        const title = cleanStr(pk.title, 180);
        if (!title) continue;
        const category: EventPackingCategory =
          typeof pk.category === 'string' && VALID_PACKING_CATS.has(pk.category as EventPackingCategory)
            ? (pk.category as EventPackingCategory)
            : 'kit_dia';
        const quantity =
          typeof pk.quantity === 'number' && Number.isFinite(pk.quantity)
            ? Math.max(1, Math.min(9999, Math.round(pk.quantity)))
            : 1;
        const estimatedCents = clampCents(pk.estimatedCents, 0);
        packingItems.push({
          id: cleanStr(pk.id, 64) ?? makeEventItemId('pak'),
          category,
          title,
          quantity,
          owner: cleanStr(pk.owner, 80),
          vendorId: cleanStr(pk.vendorId, 64),
          estimatedCents: estimatedCents > 0 ? estimatedCents : undefined,
          done: Boolean(pk.done),
          notes: cleanStr(pk.notes, 400),
        });
      }
    }

    const coverStyle: EventCoverTheme | undefined =
      typeof parsed.coverStyle === 'string' && VALID_COVER_THEMES.has(parsed.coverStyle as EventCoverTheme)
        ? (parsed.coverStyle as EventCoverTheme)
        : undefined;
    const status: EventStatus | undefined =
      typeof parsed.status === 'string' && VALID_EVENT_STATUSES.has(parsed.status as EventStatus)
        ? (parsed.status as EventStatus)
        : undefined;
    const fontStyle: EventFontStyle | undefined =
      typeof parsed.fontStyle === 'string' && VALID_FONT_STYLES.has(parsed.fontStyle as EventFontStyle)
        ? (parsed.fontStyle as EventFontStyle)
        : undefined;
    const coverImage =
      typeof parsed.coverImage === 'string' && COVER_MEDIA_URI_RE.test(parsed.coverImage.trim())
        ? parsed.coverImage.trim()
        : undefined;
    const coverFocusY =
      typeof parsed.coverFocusY === 'number' && Number.isFinite(parsed.coverFocusY)
        ? Math.max(0, Math.min(100, Math.round(parsed.coverFocusY)))
        : undefined;
    const accentColor =
      typeof parsed.accentColor === 'string' && HEX_COLOR_RE.test(parsed.accentColor.trim())
        ? parsed.accentColor.trim().toLowerCase()
        : undefined;
    const monogram = cleanStr(parsed.monogram, 16);
    let modules: Partial<EventModulesConfig> | undefined;
    if (parsed.modules && typeof parsed.modules === 'object') {
      const mRaw = parsed.modules as Record<string, unknown>;
      const cleaned: Partial<EventModulesConfig> = {};
      for (const key of ['guests', 'tables', 'ceremony', 'music', 'packing'] as const) {
        if (typeof mRaw[key] === 'boolean') cleaned[key] = mRaw[key];
      }
      if (Object.keys(cleaned).length > 0) modules = cleaned;
    }
    const contingencyPct =
      typeof parsed.contingencyPct === 'number' && Number.isFinite(parsed.contingencyPct)
        ? Math.max(0, Math.min(50, Math.round(parsed.contingencyPct)))
        : undefined;

    return {
      version: 1,
      preset,
      status,
      coverStyle,
      coverImage,
      coverFocusY,
      monogram,
      fontStyle,
      accentColor,
      modules,
      subtitle: cleanStr(parsed.subtitle, 160),
      eventDate,
      eventTime: cleanTime(parsed.eventTime),
      ceremonyVenueName: cleanStr(parsed.ceremonyVenueName, 160),
      ceremonyVenueAddress: cleanStr(parsed.ceremonyVenueAddress, 240),
      ceremonyTime: cleanTime(parsed.ceremonyTime),
      venueName: cleanStr(parsed.venueName, 160),
      venueAddress: cleanStr(parsed.venueAddress, 240),
      dressCode: cleanStr(parsed.dressCode, 100),
      eventStyle: cleanStr(parsed.eventStyle, 100),
      palette: palette.length > 0 ? palette : undefined,
      currency,
      expectedGuests,
      totalBudgetCents,
      contingencyPct,
      payers: payers.length > 0 ? payers : undefined,
      contributions: contributions.length > 0 ? contributions : undefined,
      tables: tables.length > 0 ? tables : undefined,
      musicCues: musicCues.length > 0 ? musicCues : undefined,
      packingItems: packingItems.length > 0 ? packingItems : undefined,
      categoryBudgets,
      notes: cleanStr(parsed.notes, 4000),
      vendors,
      milestones,
      dates,
      schedule,
      guests,
    };
  } catch {
    return createDefaultEventsData('custom');
  }
}

export function serializeEventsData(data: EventData): string {
  return JSON.stringify(data);
}

/* ──────────────────────────── Presets ──────────────────────────── */

export function weddingCategoryBudgets(totalCents: number): Partial<Record<EventCategoryId, number>> {
  const shares: [EventCategoryId, number][] = [
    ['local', 0.18],
    ['buffet', 0.35],
    ['decoracao', 0.14],
    ['foto_video', 0.1],
    ['musica', 0.06],
    ['traje_beleza', 0.06],
    ['cerimonial', 0.05],
    ['convites', 0.03],
    ['documentos', 0.02],
    ['outros', 0.01],
  ];
  const budgets: Partial<Record<EventCategoryId, number>> = {};
  for (const [id, pct] of shares) {
    budgets[id] = Math.round(totalCents * pct);
  }
  return budgets;
}

export function createDefaultEventsData(
  preset: EventPresetKind = 'wedding',
  eventDate?: string,
  todayIso: string = getLocalTodayIso(),
): EventData {
  const safeToday = parseIsoUtcMs(todayIso) !== null ? todayIso : getLocalTodayIso();
  const defaultDate =
    eventDate && parseIsoUtcMs(eventDate) !== null
      ? eventDate
      : preset === 'wedding'
        ? addMonthsIso(safeToday, 12)
        : preset === 'corporate'
          ? addMonthsIso(safeToday, 3)
          : addMonthsIso(safeToday, 2);

  if (preset === 'wedding') {
    const totalBudgetCents = 6_000_000; // R$ 60.000,00
    const ms = (
      phase: EventMilestonePhase,
      title: string,
      priority: EventPriority,
      category: EventCategoryId,
      offsetMonths?: number,
      offsetDays?: number,
    ): EventMilestone => ({
      id: makeEventItemId('ms'),
      phase,
      title,
      priority,
      category,
      dueDate:
        offsetDays !== undefined
          ? addDaysIso(defaultDate, offsetDays)
          : offsetMonths !== undefined
            ? addMonthsIso(defaultDate, offsetMonths)
            : undefined,
      done: false,
    });
    const sch = (
      startTime: string,
      endTime: string,
      title: string,
      owner: string,
      track: ScheduleTrack,
      location?: string,
    ): EventScheduleBlock => ({
      id: makeEventItemId('sch'),
      startTime,
      endTime,
      title,
      owner,
      track,
      location,
      done: false,
    });

    return {
      version: 1,
      preset: 'wedding',
      status: 'planejando',
      coverStyle: 'champagne',
      fontStyle: 'editorial',
      modules: getDefaultModulesForPreset('wedding'),
      subtitle: 'Planejamento do casamento',
      eventDate: defaultDate,
      eventTime: '16:30',
      dressCode: 'Passeio Completo',
      eventStyle: 'Clássico contemporâneo',
      palette: [
        { id: makeEventItemId('clr'), name: 'Champagne', hex: '#d9c5a3' },
        { id: makeEventItemId('clr'), name: 'Oliva', hex: '#6b7d5c' },
        { id: makeEventItemId('clr'), name: 'Terracota', hex: '#b56e4d' },
        { id: makeEventItemId('clr'), name: 'Marfim', hex: '#f4efe6' },
      ],
      currency: 'BRL',
      expectedGuests: 120,
      totalBudgetCents,
      contingencyPct: 10,
      payers: ['Noiva', 'Noivo', 'Fundo do casal'],
      categoryBudgets: weddingCategoryBudgets(totalBudgetCents),
      vendors: [],
      guests: [],
      milestones: [
        ms('12m+', 'Definir orçamento total e divisão entre o casal', 'alta', 'outros', -12),
        ms('12m+', 'Escolher data, horário e estilo da celebração', 'alta', 'cerimonial', -12),
        ms('12m+', 'Montar pré-lista de convidados e prioridades (A/B/C)', 'alta', 'convites', -11),
        ms('12m+', 'Pesquisar bairros, espaços e disponibilidade de hospedagem', 'media', 'local', -11),
        ms('9-12m', 'Visitar e fechar local da cerimônia e recepção', 'alta', 'local', -10),
        ms('9-12m', 'Contratar assessoria / cerimonialista', 'alta', 'cerimonial', -10),
        ms('9-12m', 'Comparar propostas e fechar buffet e open bar', 'alta', 'buffet', -9),
        ms('9-12m', 'Definir celebrante ou agenda da igreja / cartório', 'alta', 'documentos', -9),
        ms('6-9m', 'Fechar fotografia, filmagem e ensaio pré-wedding', 'alta', 'foto_video', -8),
        ms('6-9m', 'Aprovar projeto de decoração, iluminação e flores', 'media', 'decoracao', -7),
        ms('6-9m', 'Contratar música da cerimônia, DJ ou banda', 'media', 'musica', -6),
        ms('6-9m', 'Reservar dia da noiva/noivo e maquiagem', 'media', 'traje_beleza', -6),
        ms('3-6m', 'Escolher trajes dos noivos e definir paleta dos padrinhos', 'alta', 'traje_beleza', -5),
        ms('3-6m', 'Definir bolo, mesa de doces e bem-casados', 'media', 'buffet', -5),
        ms('3-6m', 'Enviar save the date e iniciar convites formais', 'alta', 'convites', -4),
        ms('3-6m', 'Criar site do casamento e lista de presentes', 'baixa', 'convites', -4),
        ms('3-6m', 'Planejar lua de mel, passagens e passaportes', 'media', 'hospedagem', -3),
        ms('1-3m', 'Dar entrada nos documentos do casamento civil', 'alta', 'documentos', -2),
        ms('1-3m', 'Realizar degustação final e aprovar menu com restrições', 'alta', 'buffet', -2),
        ms('1-3m', 'Fechar papelaria do dia (menus, placas e reservado)', 'baixa', 'convites', -1),
        ms('1-3m', 'Confirmar alianças, gravatas e acessórios', 'media', 'traje_beleza', -1),
        ms('semana', 'Confirmar lista final (RSVP) e fechar mapa de mesas', 'alta', 'convites', undefined, -7),
        ms('semana', 'Enviar roteiro minuto a minuto para todos os fornecedores', 'alta', 'cerimonial', undefined, -5),
        ms('semana', 'Separar pagamentos finais, envelopes e kit de emergência', 'alta', 'outros', undefined, -3),
        ms('semana', 'Retirar trajes e conferir provas finais', 'alta', 'traje_beleza', undefined, -2),
        ms('dia', 'Conferir alianças, documentos e bateria dos celulares', 'alta', 'documentos', undefined, 0),
        ms('pos', 'Devolver trajes alugados e conferir notas fiscais', 'media', 'traje_beleza', undefined, 5),
        ms('pos', 'Enviar agradecimentos e organizar álbum de fotos', 'baixa', 'foto_video', 1),
      ],
      dates: [
        {
          id: makeEventItemId('dt'),
          title: 'Degustação do buffet',
          date: addMonthsIso(defaultDate, -3),
          time: '19:00',
          done: false,
          notes: 'Definir cardápio, bolo e doces.',
        },
        {
          id: makeEventItemId('dt'),
          title: 'Habilitação no cartório civil',
          date: addMonthsIso(defaultDate, -2),
          time: '10:00',
          done: false,
          notes: 'Levar certidões atualizadas e documentos com foto.',
        },
        {
          id: makeEventItemId('dt'),
          title: 'Reunião final com cerimonial',
          date: addDaysIso(defaultDate, -14),
          time: '18:30',
          done: false,
          notes: 'Revisar roteiro do dia, músicas e contratos.',
        },
      ],
      schedule: [
        sch('13:00', '15:30', 'Montagem de decoração, som e luz', 'Cerimonial', 'bastidores', 'Espaço principal'),
        sch('14:00', '16:00', 'Making of dos noivos e fotos', 'Foto/Vídeo', 'noivos', 'Suíte / Hotel'),
        sch('16:00', '16:30', 'Chegada dos convidados e padrinhos', 'Recepção', 'cerimonia', 'Foyer / Jardim'),
        sch('16:30', '17:30', 'Cerimônia', 'Celebrante', 'cerimonia', 'Altar'),
        sch('17:30', '18:15', 'Fotos protocolares e brinde', 'Foto/Vídeo', 'noivos', 'Lounge'),
        sch('18:15', '20:00', 'Coquetel e jantar', 'Buffet', 'festa', 'Salão'),
        sch('20:00', '20:30', 'Primeira dança e abertura da pista', 'DJ / Banda', 'festa', 'Pista de dança'),
        sch('20:30', '23:30', 'Festa e pista de dança', 'DJ / Banda', 'festa', 'Pista de dança'),
        sch('23:30', '00:00', 'Despedida dos noivos e encerramento', 'Cerimonial', 'bastidores', 'Entrada principal'),
      ],
      musicCues: [
        { id: makeEventItemId('mus'), section: 'cerimonia', moment: 'Entrada do noivo e pais', song: '', confirmed: false },
        { id: makeEventItemId('mus'), section: 'cerimonia', moment: 'Entrada dos padrinhos', song: '', confirmed: false },
        { id: makeEventItemId('mus'), section: 'cerimonia', moment: 'Entrada da noiva', song: '', confirmed: false },
        { id: makeEventItemId('mus'), section: 'cerimonia', moment: 'Alianças e bênção', song: '', confirmed: false },
        { id: makeEventItemId('mus'), section: 'cerimonia', moment: 'Saída dos noivos', song: '', confirmed: false },
        { id: makeEventItemId('mus'), section: 'recepcao', moment: 'Entrada no salão / brinde', song: '', confirmed: false },
        { id: makeEventItemId('mus'), section: 'festa', moment: 'Primeira dança', song: '', confirmed: false },
        { id: makeEventItemId('mus'), section: 'proibidas', moment: 'Evitar tocar na pista', song: '', confirmed: false },
      ],
      packingItems: [
        { id: makeEventItemId('pak'), category: 'documentos', title: 'RG / CNH e certidões originais', quantity: 2, owner: 'Noivos', done: false },
        { id: makeEventItemId('pak'), category: 'documentos', title: 'Contratos impressos dos fornecedores principais', quantity: 1, owner: 'Cerimonial', done: false },
        { id: makeEventItemId('pak'), category: 'kit_dia', title: 'Alianças + porta-alianças', quantity: 1, owner: 'Cerimonial', done: false },
        { id: makeEventItemId('pak'), category: 'kit_dia', title: 'Votos impressos (2 cópias)', quantity: 2, owner: 'Noivos', done: false },
        { id: makeEventItemId('pak'), category: 'kit_dia', title: 'Kit costura, alfinetes e tira-manchas', quantity: 1, owner: 'Cerimonial', done: false },
        { id: makeEventItemId('pak'), category: 'kit_dia', title: 'Remédios básicos, band-aid e analgésico', quantity: 1, owner: 'Cerimonial', done: false },
        { id: makeEventItemId('pak'), category: 'kit_dia', title: 'Carregadores portáteis e cabos USB', quantity: 2, owner: 'Noivos', done: false },
        { id: makeEventItemId('pak'), category: 'diy_compras', title: 'Topo de bolo e espátula', quantity: 1, owner: 'Noivos', done: false },
        { id: makeEventItemId('pak'), category: 'diy_compras', title: 'Lembrancinhas / bem-casados conferidos', quantity: 120, owner: 'Cerimonial', done: false },
        { id: makeEventItemId('pak'), category: 'logistica', title: 'Envelopes / comprovantes de pagamentos do dia', quantity: 1, owner: 'Noivos', done: false },
      ],
    };
  }

  if (preset === 'party') {
    return {
      version: 1,
      preset: 'party',
      status: 'planejando',
      coverStyle: 'rose',
      fontStyle: 'modern',
      modules: getDefaultModulesForPreset('party'),
      subtitle: 'Celebração',
      eventDate: defaultDate,
      eventTime: '19:00',
      currency: 'BRL',
      expectedGuests: 50,
      totalBudgetCents: 1_500_000,
      categoryBudgets: {
        local: 300_000,
        buffet: 700_000,
        decoracao: 250_000,
        musica: 150_000,
        outros: 100_000,
      },
      vendors: [],
      guests: [],
      dates: [],
      milestones: [
        { id: makeEventItemId('ms'), phase: '1-3m', title: 'Definir tema, data e local', priority: 'alta', category: 'local', done: false },
        { id: makeEventItemId('ms'), phase: '1-3m', title: 'Fechar buffet, bebidas e bolo', priority: 'alta', category: 'buffet', done: false },
        { id: makeEventItemId('ms'), phase: '1-3m', title: 'Enviar convites', priority: 'media', category: 'convites', done: false },
        { id: makeEventItemId('ms'), phase: 'semana', title: 'Confirmar presença dos convidados', priority: 'alta', category: 'outros', done: false },
      ],
      schedule: [
        { id: makeEventItemId('sch'), startTime: '17:00', endTime: '18:30', title: 'Montagem e som', done: false },
        { id: makeEventItemId('sch'), startTime: '19:00', endTime: '23:00', title: 'Recepção e festa', done: false },
      ],
    };
  }

  if (preset === 'corporate') {
    return {
      version: 1,
      preset: 'corporate',
      status: 'planejando',
      coverStyle: 'midnight',
      fontStyle: 'modern',
      modules: getDefaultModulesForPreset('corporate'),
      subtitle: 'Evento corporativo',
      eventDate: defaultDate,
      eventTime: '09:00',
      currency: 'BRL',
      expectedGuests: 80,
      totalBudgetCents: 3_000_000,
      categoryBudgets: {
        local: 1_000_000,
        buffet: 900_000,
        foto_video: 400_000,
        cerimonial: 400_000,
        convites: 300_000,
      },
      vendors: [],
      guests: [],
      dates: [],
      milestones: [
        { id: makeEventItemId('ms'), phase: '3-6m', title: 'Reservar espaço e equipamentos A/V', priority: 'alta', category: 'local', done: false },
        { id: makeEventItemId('ms'), phase: '1-3m', title: 'Confirmar palestrantes e programação', priority: 'alta', category: 'cerimonial', done: false },
        { id: makeEventItemId('ms'), phase: 'semana', title: 'Testar credenciamento e apresentações', priority: 'alta', category: 'outros', done: false },
      ],
      schedule: [
        { id: makeEventItemId('sch'), startTime: '08:30', endTime: '09:00', title: 'Credenciamento e café', done: false },
        { id: makeEventItemId('sch'), startTime: '09:00', endTime: '12:00', title: 'Programação principal', done: false },
      ],
    };
  }

  if (preset === 'trip') {
    return {
      version: 1,
      preset: 'trip',
      status: 'planejando',
      coverStyle: 'botanical',
      fontStyle: 'modern',
      modules: getDefaultModulesForPreset('trip'),
      subtitle: 'Roteiro e reservas',
      eventDate: defaultDate,
      eventTime: '08:00',
      currency: 'BRL',
      expectedGuests: 2,
      totalBudgetCents: 1_200_000,
      categoryBudgets: {
        hospedagem: 700_000,
        buffet: 300_000,
        outros: 200_000,
      },
      vendors: [],
      guests: [],
      dates: [],
      milestones: [
        { id: makeEventItemId('ms'), phase: '3-6m', title: 'Reservar passagens e hospedagem', priority: 'alta', category: 'hospedagem', done: false },
        { id: makeEventItemId('ms'), phase: '1-3m', title: 'Conferir documentos e seguro viagem', priority: 'alta', category: 'documentos', done: false },
        { id: makeEventItemId('ms'), phase: 'semana', title: 'Fazer check-in e revisar malas', priority: 'media', category: 'outros', done: false },
      ],
      schedule: [],
    };
  }

  return {
    version: 1,
    preset: 'custom',
    status: 'planejando',
    coverStyle: 'pearl',
    fontStyle: 'modern',
    modules: getDefaultModulesForPreset('custom'),
    eventDate: defaultDate,
    currency: 'BRL',
    expectedGuests: 0,
    totalBudgetCents: 0,
    categoryBudgets: {},
    vendors: [],
    guests: [],
    milestones: [],
    dates: [],
    schedule: [],
  };
}

/* ───────────────────── Payment Plan Generator ──────────────────── */

export interface InstallmentPlanInput {
  totalCents: number;
  downPaymentCents?: number;
  downPaymentDate?: string;
  installmentsCount: number;
  firstInstallmentDate: string;
  method?: string;
}

/**
 * Splits `totalCents` into an optional down payment plus `installmentsCount` monthly
 * installments, placing any rounding remainder on the final installment so the sum
 * matches `totalCents` to the exact cent.
 */
export function generateInstallmentPlan(input: InstallmentPlanInput): EventVendorPayment[] {
  const total = Math.max(0, Math.round(input.totalCents));
  if (total === 0) return [];
  const method = input.method?.trim() || undefined;
  const down = Math.max(0, Math.min(total, Math.round(input.downPaymentCents ?? 0)));
  const count = Math.max(0, Math.min(120, Math.round(input.installmentsCount)));
  const plan: EventVendorPayment[] = [];

  if (down > 0) {
    plan.push({
      id: makeEventItemId('pay'),
      label: 'Entrada / Sinal',
      dueDate: cleanIsoDate(input.downPaymentDate) ?? input.firstInstallmentDate,
      amountCents: down,
      paid: false,
      method,
    });
  }

  const remaining = total - down;
  if (remaining > 0) {
    const n = count > 0 ? count : 1;
    const base = Math.floor(remaining / n);
    const remainder = remaining - base * n;
    for (let i = 0; i < n; i += 1) {
      const amountCents = i === n - 1 ? base + remainder : base;
      plan.push({
        id: makeEventItemId('pay'),
        label: n === 1 && down === 0 ? 'Pagamento único' : `Parcela ${i + 1}/${n}`,
        dueDate: addMonthsIso(input.firstInstallmentDate, i),
        amountCents,
        paid: false,
        method,
      });
    }
  }

  return plan;
}

/* ────────────────────── Summary & Analytics ────────────────────── */

export function isVendorContracted(vendor: EventVendor): boolean {
  return vendor.status === 'contratado' || vendor.status === 'pago';
}

export function computeVendorEffectiveForGuests(vendor: EventVendor, headcount: number): number {
  if (vendor.status === 'descartado') return 0;
  if (vendor.pricingModel === 'per_guest' && vendor.unitPriceCents && vendor.unitPriceCents > 0) {
    return Math.round(vendor.unitPriceCents * Math.max(0, headcount));
  }
  if (isVendorContracted(vendor)) {
    return vendor.contractedCents > 0 ? vendor.contractedCents : vendor.quotedCents;
  }
  return vendor.quotedCents;
}

export function getVendorEffectiveCents(vendor: EventVendor): number {
  if (vendor.status === 'descartado') return 0;
  if (isVendorContracted(vendor)) {
    return vendor.contractedCents > 0 ? vendor.contractedCents : vendor.quotedCents;
  }
  return vendor.quotedCents;
}

export function summarizeEvent(data: EventData, todayIso: string = getLocalTodayIso()): EventSummary {
  const countdownDays =
    parseIsoUtcMs(data.eventDate) !== null ? diffDaysIso(todayIso, data.eventDate) : null;

  let contractedCents = 0;
  let quotedOnlyCents = 0;
  let paidCents = 0;
  let pendingCents = 0;
  let overdueCents = 0;
  let overdueCount = 0;
  let vendorsContracted = 0;
  let vendorsQuoting = 0;
  let contractsSignedCount = 0;
  let contractsUnsignedCount = 0;

  for (const v of data.vendors) {
    if (v.status === 'descartado') continue;
    if (isVendorContracted(v)) {
      vendorsContracted += 1;
      if (v.contractSigned) contractsSignedCount += 1;
      else contractsUnsignedCount += 1;
      const effective = getVendorEffectiveCents(v);
      contractedCents += effective;
      const paymentSum = v.payments.reduce((acc, p) => acc + p.amountCents, 0);
      if (v.payments.length > 0) {
        for (const p of v.payments) {
          if (p.paid) {
            paidCents += p.amountCents;
          } else {
            pendingCents += p.amountCents;
            if (p.dueDate < todayIso) {
              overdueCents += p.amountCents;
              overdueCount += 1;
            }
          }
        }
        // Account for contracted remainder not yet scheduled as installments.
        if (effective > paymentSum) {
          pendingCents += effective - paymentSum;
        }
      } else if (v.status === 'pago') {
        paidCents += effective;
      } else {
        pendingCents += effective;
      }
    } else {
      vendorsQuoting += 1;
      quotedOnlyCents += v.quotedCents;
    }
  }

  let guestsTotalPeople = 0;
  let guestsConfirmedPeople = 0;
  let guestsPendingPeople = 0;
  let guestsDeclinedPeople = 0;
  let guestsAdultsPeople = 0;
  let guestsChildrenPeople = 0;
  let guestsBabiesPeople = 0;
  let invitesSentCount = 0;
  let dietaryCount = 0;

  for (const g of data.guests) {
    const babies = g.babies ?? 0;
    const headcount = g.adults + g.children + babies;
    guestsTotalPeople += headcount;
    guestsAdultsPeople += g.adults;
    guestsChildrenPeople += g.children;
    guestsBabiesPeople += babies;
    if (g.rsvp === 'confirmado') guestsConfirmedPeople += headcount;
    else if (g.rsvp === 'recusado') guestsDeclinedPeople += headcount;
    else guestsPendingPeople += headcount;
    if (g.inviteSent) invitesSentCount += 1;
    if (g.dietary) dietaryCount += 1;
  }

  let contributionsReceivedCents = 0;
  let contributionsPlannedCents = 0;
  for (const c of data.contributions ?? []) {
    contributionsPlannedCents += c.amountCents;
    if (c.received) contributionsReceivedCents += c.amountCents;
  }

  const headcountBasis = guestsConfirmedPeople > 0 ? guestsConfirmedPeople : data.expectedGuests;
  const costBasis = contractedCents > 0 ? contractedCents : data.totalBudgetCents;
  const costPerGuestCents = headcountBasis > 0 ? Math.round(costBasis / headcountBasis) : 0;
  const contingencyPct = data.contingencyPct ?? 0;
  const contingencyCents = Math.round(((contractedCents > 0 ? contractedCents : data.totalBudgetCents) * contingencyPct) / 100);

  const milestonesTotal = data.milestones.length;
  const milestonesDone = data.milestones.filter((m) => m.done).length;
  const datesUpcomingCount = data.dates.filter((d) => !d.done && d.date >= todayIso).length;

  return {
    countdownDays,
    totalBudgetCents: data.totalBudgetCents,
    contractedCents,
    quotedOnlyCents,
    paidCents,
    pendingCents,
    overdueCents,
    overdueCount,
    remainingBudgetCents: data.totalBudgetCents - contractedCents,
    costPerGuestCents,
    vendorsTotal: data.vendors.filter((v) => v.status !== 'descartado').length,
    vendorsContracted,
    vendorsQuoting,
    milestonesTotal,
    milestonesDone,
    datesUpcomingCount,
    guestsTotalPeople,
    guestsConfirmedPeople,
    guestsPendingPeople,
    guestsDeclinedPeople,
    guestsAdultsPeople,
    guestsChildrenPeople,
    guestsBabiesPeople,
    invitesSentCount,
    dietaryCount,
    contributionsReceivedCents,
    contributionsPlannedCents,
    contingencyCents,
    contractsSignedCount,
    contractsUnsignedCount,
  };
}

export function getEventCategorySummary(data: EventData): EventCategorySummary[] {
  const byCat = new Map<EventCategoryId, EventCategorySummary>();
  for (const meta of EVENT_CATEGORIES) {
    byCat.set(meta.id, {
      category: meta.id,
      label: meta.label,
      shortLabel: meta.shortLabel,
      color: meta.color,
      plannedCents: data.categoryBudgets[meta.id] ?? 0,
      contractedCents: 0,
      paidCents: 0,
      pendingCents: 0,
      quotingCount: 0,
      vendorCount: 0,
      contractedCount: 0,
    });
  }

  for (const v of data.vendors) {
    if (v.status === 'descartado') continue;
    const row = byCat.get(v.category);
    if (!row) continue;
    row.vendorCount += 1;
    if (isVendorContracted(v)) {
      row.contractedCount += 1;
      const effective = getVendorEffectiveCents(v);
      row.contractedCents += effective;
      if (v.payments.length > 0) {
        const paymentSum = v.payments.reduce((acc, p) => acc + p.amountCents, 0);
        for (const p of v.payments) {
          if (p.paid) row.paidCents += p.amountCents;
          else row.pendingCents += p.amountCents;
        }
        if (effective > paymentSum) row.pendingCents += effective - paymentSum;
      } else if (v.status === 'pago') {
        row.paidCents += effective;
      } else {
        row.pendingCents += effective;
      }
    } else {
      row.quotingCount += 1;
    }
  }

  return [...byCat.values()].filter((r) => r.plannedCents > 0 || r.vendorCount > 0);
}

export function getEventMonthlyCashflow(
  data: EventData,
  todayIso: string = getLocalTodayIso(),
): EventMonthlyCashflow[] {
  const buckets = new Map<string, EventMonthlyCashflow>();

  for (const v of data.vendors) {
    if (v.status === 'descartado') continue;
    for (const p of v.payments) {
      const monthKey = p.dueDate.slice(0, 7);
      let bucket = buckets.get(monthKey);
      if (!bucket) {
        bucket = {
          monthKey,
          label: formatMonthKeyLabel(monthKey),
          totalCents: 0,
          paidCents: 0,
          pendingCents: 0,
          overdueCents: 0,
          rows: [],
        };
        buckets.set(monthKey, bucket);
      }
      const status: EventCashflowPaymentRow['status'] = p.paid
        ? 'paid'
        : p.dueDate < todayIso
          ? 'overdue'
          : 'pending';
      bucket.totalCents += p.amountCents;
      if (status === 'paid') bucket.paidCents += p.amountCents;
      else {
        bucket.pendingCents += p.amountCents;
        if (status === 'overdue') bucket.overdueCents += p.amountCents;
      }
      bucket.rows.push({
        vendorId: v.id,
        vendorName: v.vendorName,
        itemName: v.itemName,
        category: v.category,
        payment: p,
        status,
      });
    }
  }

  const list = [...buckets.values()].sort((a, b) => a.monthKey.localeCompare(b.monthKey));
  for (const b of list) {
    b.rows.sort((a, bRow) => a.payment.dueDate.localeCompare(bRow.payment.dueDate));
  }
  return list;
}

/* ─────────────── Cross-App MyDay / Badge Aggregators ────────────── */

export function collectUpcomingEvents(
  notes: readonly Note[],
  unlockedIds: ReadonlySet<string>,
  todayIso: string,
  horizonDays = 14,
): UpcomingEventsOverview {
  const limitIso = addDaysIso(todayIso, horizonDays);
  const eventNotes = notes.filter(
    (n) =>
      !n.trashedAt &&
      !n.archived &&
      n.pageType === 'events' &&
      (!n.lock || unlockedIds.has(n.id)),
  );

  if (eventNotes.length === 0) {
    return { eventCount: 0, primaryEvent: null, entries: [] };
  }

  // A payment posted to Finanças is asked for there. With that page locked, or the entry deleted, it is asked for here.
  const inFinances = new Map<string, Set<string>>();
  const isInFinances = (p: EventVendorPayment): boolean => {
    const { linkedFinanceNoteId: noteId, linkedFinanceItemId: itemId } = p;
    if (!noteId || !itemId) return false;
    let ids = inFinances.get(noteId);
    if (!ids) {
      const page = notes.find((n) => n.id === noteId && !n.trashedAt && !n.archived && (!n.lock || unlockedIds.has(n.id)));
      ids = new Set(page ? parseFinancesData(page.content).items.filter((item) => item.active).map((item) => item.id) : []);
      inFinances.set(noteId, ids);
    }
    return ids.has(itemId);
  };

  let primaryEvent: UpcomingEventsOverview['primaryEvent'] = null;
  let primarySort = Number.POSITIVE_INFINITY;
  const entries: UpcomingEventRow[] = [];
  let eventCount = 0;

  for (const n of eventNotes) {
    const data = parseEventsData(n.content);
    const status = getEffectiveEventStatus(data);
    if (status === 'arquivado') continue;
    eventCount += 1;
    // Nothing is left to prepare for an event that is over, but a bill is still a bill.
    const isOver = status === 'concluido';
    const title = n.title.trim() || 'Eventos';
    const countdownDays =
      parseIsoUtcMs(data.eventDate) !== null ? diffDaysIso(todayIso, data.eventDate) : null;
    const score =
      countdownDays === null
        ? 100_000
        : countdownDays >= 0 && !isOver
          ? countdownDays
          : 50_000 + Math.abs(countdownDays);
    if (score < primarySort) {
      primarySort = score;
      primaryEvent = {
        noteId: n.id,
        title,
        eventDate: data.eventDate,
        countdownDays,
        venueName: data.venueName,
      };
    }

    for (const d of data.dates) {
      if (isOver || d.done || d.date > limitIso) continue;
      entries.push({
        key: `${n.id}:dt:${d.id}`,
        noteId: n.id,
        eventTitle: title,
        kind: 'date',
        title: d.title,
        subtitle: d.time ? `${d.time}${d.location ? ` · ${d.location}` : ''}` : d.location,
        date: d.date,
        overdue: d.date < todayIso,
        currency: data.currency,
      });
    }

    for (const m of data.milestones) {
      if (isOver || m.done || !m.dueDate || m.dueDate > limitIso) continue;
      entries.push({
        key: `${n.id}:ms:${m.id}`,
        noteId: n.id,
        eventTitle: title,
        kind: 'milestone',
        title: m.title,
        subtitle: getEventPhaseMeta(m.phase).shortLabel,
        date: m.dueDate,
        overdue: m.dueDate < todayIso,
        currency: data.currency,
      });
    }

    for (const v of data.vendors) {
      if (v.status === 'descartado') continue;
      for (const p of v.payments) {
        if (p.paid || p.dueDate > limitIso || isInFinances(p)) continue;
        entries.push({
          key: `${n.id}:pay:${p.id}`,
          noteId: n.id,
          eventTitle: title,
          kind: 'payment',
          title: `${v.vendorName} · ${p.label}`,
          subtitle: v.itemName,
          date: p.dueDate,
          overdue: p.dueDate < todayIso,
          amountCents: p.amountCents,
          currency: data.currency,
        });
      }
    }
  }

  entries.sort((a, b) => a.date.localeCompare(b.date) || Number(b.overdue) - Number(a.overdue));
  return {
    eventCount,
    primaryEvent,
    entries,
  };
}

export function countUrgentEventItems(
  notes: readonly Note[],
  unlockedIds: ReadonlySet<string>,
  todayIso: string,
): number {
  return collectUpcomingEvents(notes, unlockedIds, todayIso, 7).entries.length;
}

/* ──────────────── Search, Excerpt & Exporters ──────────────────── */

export function getEventsExcerpt(raw: string, todayIso: string = getLocalTodayIso()): string {
  const data = parseEventsData(raw);
  const summary = summarizeEvent(data, todayIso);
  const parts = [formatCountdownLabel(summary.countdownDays)];
  if (summary.vendorsContracted > 0) {
    parts.push(plural(summary.vendorsContracted, 'fornecedor fechado', 'fornecedores fechados'));
  }
  if (summary.totalBudgetCents > 0) {
    parts.push(`${formatMoney(summary.contractedCents, data.currency)} / ${formatMoney(summary.totalBudgetCents, data.currency)}`);
  }
  return parts.join(' · ');
}

export function getEventsSearchText(raw: string): string {
  const data = parseEventsData(raw);
  return [
    data.subtitle ?? '',
    data.ceremonyVenueName ?? '',
    data.ceremonyVenueAddress ?? '',
    data.venueName ?? '',
    data.venueAddress ?? '',
    data.dressCode ?? '',
    data.eventStyle ?? '',
    data.eventDate,
    data.notes ?? '',
    ...data.vendors.map(
      (v) => `${v.itemName} ${v.vendorName} ${v.contactName ?? ''} ${v.notes ?? ''} ${v.pros ?? ''} ${v.cons ?? ''}`,
    ),
    ...data.milestones.map((m) => `${m.title} ${m.owner ?? ''} ${m.notes ?? ''}`),
    ...data.dates.map((d) => `${d.title} ${d.date} ${d.location ?? ''} ${d.notes ?? ''}`),
    ...data.schedule.map((s) => `${s.startTime} ${s.title} ${s.owner ?? ''} ${s.location ?? ''} ${s.musicCue ?? ''}`),
    ...data.guests.map((g) => `${g.name} ${g.table ?? ''} ${g.dietary ?? ''} ${g.giftReceived ?? ''}`),
    ...(data.musicCues ?? []).map((m) => `${m.moment} ${m.song} ${m.artist ?? ''}`),
    ...(data.packingItems ?? []).map((p) => `${p.title} ${p.owner ?? ''}`),
    ...(data.contributions ?? []).map((c) => `${c.label} ${c.contributor}`),
    ...(data.tables ?? []).map((t) => `${t.name} ${t.zone ?? ''}`),
  ]
    .filter(Boolean)
    .join('\n');
}

/**
 * Minutes from the start of the event's day. When there is something at night, the small hours are
 * the end of that night: 00:30 comes after 22:00.
 */
export function getScheduleStartMinutes(blocks: readonly EventScheduleBlock[]): (block: EventScheduleBlock) => number {
  const hasNight = blocks.some((b) => b.startTime >= '18:00');
  return ({ startTime }) => {
    const [h, m] = startTime.split(':').map(Number);
    const minutes = (h || 0) * 60 + (m || 0);
    return hasNight && startTime < '05:00' ? minutes + 1440 : minutes;
  };
}

export function sortScheduleBlocks(blocks: readonly EventScheduleBlock[]): EventScheduleBlock[] {
  const startOf = getScheduleStartMinutes(blocks);
  return [...blocks].sort((a, b) => startOf(a) - startOf(b));
}

export function exportEventScheduleMarkdown(data: EventData, title: string): string {
  const lines = [
    `# Roteiro — ${title || 'Evento'}`,
    '',
    `**Data:** ${formatEventDatePt(data.eventDate)}${data.eventTime ? ` às ${data.eventTime}` : ''}`,
  ];
  if (data.venueName) {
    lines.push(`**Local:** ${data.venueName}${data.venueAddress ? ` — ${data.venueAddress}` : ''}`);
  }
  lines.push('');
  const sorted = sortScheduleBlocks(data.schedule);
  if (sorted.length === 0) {
    lines.push('_Roteiro do dia ainda vazio._');
  } else {
    for (const s of sorted) {
      const time = s.endTime ? `${s.startTime}–${s.endTime}` : s.startTime;
      const meta = [s.location, s.owner].filter(Boolean).join(' · ');
      lines.push(`- [${s.done ? 'x' : ' '}] **${time}** — ${s.title}${meta ? ` (${meta})` : ''}`);
      if (s.notes) lines.push(`  ${s.notes}`);
    }
  }
  return lines.join('\n');
}

export function exportEventToMarkdown(data: EventData, title: string): string {
  const summary = summarizeEvent(data);
  const lines: string[] = [
    `# ${title || 'Evento'}`,
    ...(data.subtitle ? [`_${data.subtitle}_`, ''] : ['']),
    `- **Data:** ${formatEventDatePt(data.eventDate)}${data.eventTime ? ` às ${data.eventTime}` : ''}`,
    ...(data.venueName ? [`- **Local:** ${data.venueName}${data.venueAddress ? ` — ${data.venueAddress}` : ''}`] : []),
    `- **Orçamento total:** ${formatMoney(summary.totalBudgetCents, data.currency)}`,
    `- **Contratado:** ${formatMoney(summary.contractedCents, data.currency)}`,
    `- **Pago:** ${formatMoney(summary.paidCents, data.currency)}`,
    `- **Convidados confirmados:** ${summary.guestsConfirmedPeople} / ${data.expectedGuests || summary.guestsTotalPeople}`,
    '',
  ];

  if (data.dates.length > 0) {
    lines.push('## Datas Importantes', '');
    for (const d of [...data.dates].sort((a, b) => a.date.localeCompare(b.date))) {
      lines.push(`- [${d.done ? 'x' : ' '}] **${d.date}${d.time ? ` ${d.time}` : ''}** — ${d.title}${d.location ? ` (${d.location})` : ''}`);
    }
    lines.push('');
  }

  if (data.vendors.length > 0) {
    lines.push('## Fornecedores & Cotações', '');
    for (const v of data.vendors) {
      const value = formatMoney(getVendorEffectiveCents(v), data.currency);
      lines.push(`- **${v.itemName}** · ${v.vendorName} (${VENDOR_STATUS_META[v.status].label}) — ${value}`);
    }
    lines.push('');
  }

  if (data.milestones.length > 0) {
    lines.push('## Cronograma', '');
    for (const m of data.milestones) {
      lines.push(`- [${m.done ? 'x' : ' '}] (${getEventPhaseMeta(m.phase).shortLabel}) ${m.title}${m.dueDate ? ` — até ${m.dueDate}` : ''}`);
    }
    lines.push('');
  }

  if (data.schedule.length > 0) {
    lines.push(exportEventScheduleMarkdown(data, title), '');
  }

  if (data.notes) {
    lines.push('## Observações', '', data.notes, '');
  }

  return withPlainSpaces(lines.join('\n').trim());
}

export function exportEventBudgetCsv(data: EventData): string {
  const header = [
    'Categoria',
    'Item',
    'Fornecedor',
    'Status',
    'Parcela',
    'Vencimento',
    'Valor',
    'Moeda',
    'Pago',
    'Forma',
    'Sincronizado Finanças',
  ];
  const rows: string[][] = [];
  for (const v of data.vendors) {
    const cat = getEventCategoryMeta(v.category).label;
    const statusLabel = VENDOR_STATUS_META[v.status].label;
    if (v.payments.length === 0) {
      rows.push([
        cat,
        v.itemName,
        v.vendorName,
        statusLabel,
        'Valor total',
        v.contractDate ?? '',
        (getVendorEffectiveCents(v) / 100).toFixed(2),
        data.currency,
        v.status === 'pago' ? 'Sim' : 'Não',
        '',
        'Não',
      ]);
    } else {
      for (const p of v.payments) {
        rows.push([
          cat,
          v.itemName,
          v.vendorName,
          statusLabel,
          p.label,
          p.dueDate,
          (p.amountCents / 100).toFixed(2),
          data.currency,
          p.paid ? 'Sim' : 'Não',
          p.method ?? '',
          p.linkedFinanceItemId ? 'Sim' : 'Não',
        ]);
      }
    }
  }
  return `\uFEFF${[header, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n')}`;
}

export function exportEventGuestsCsv(data: EventData): string {
  const header = [
    'Nome',
    'Grupo',
    'Prioridade',
    'RSVP',
    'Adultos',
    'Crianças',
    'Bebês',
    'Total',
    'Mesa',
    'Save-the-date',
    'Convite enviado',
    'Restrição alimentar',
    'Telefone',
    'Presente',
    'Agradecimento',
    'Observações',
  ];
  const rows = data.guests.map((g) => {
    const babies = g.babies ?? 0;
    return [
      g.name,
      getGuestGroupLabel(g.group),
      g.priority ?? '',
      GUEST_RSVP_META[g.rsvp].label,
      g.adults,
      g.children,
      babies,
      g.adults + g.children + babies,
      g.table ?? '',
      g.saveTheDateSent ? 'Sim' : 'Não',
      g.inviteSent ? 'Sim' : 'Não',
      g.dietary ?? '',
      g.phone ?? '',
      g.giftReceived ?? '',
      g.thankYouSent ? 'Sim' : 'Não',
      g.notes ?? '',
    ];
  });
  return `\uFEFF${[header, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n')}`;
}
