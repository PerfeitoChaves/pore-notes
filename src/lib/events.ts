import { randomToken } from './randomId.ts';
import { formatMoney, type CurrencyCode } from './finances.ts';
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
  adults: number;
  children: number;
  table?: string;
  phone?: string;
  dietary?: string;
  inviteSent: boolean;
  notes?: string;
}

export interface EventData {
  version: 1;
  preset: EventPresetKind;
  subtitle?: string;
  eventDate: string; // YYYY-MM-DD
  eventTime?: string; // HH:mm
  venueName?: string;
  venueAddress?: string;
  currency: CurrencyCode;
  expectedGuests: number;
  totalBudgetCents: number;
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
  invitesSentCount: number;
  dietaryCount: number;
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
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^\d{2}:\d{2}$/;
const MEDIA_ID_RE = /^[a-zA-Z0-9_-]+$/;
const IG_HANDLE_RE = /^[a-zA-Z0-9._]{1,30}$/;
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
              notes: cleanStr(p.notes, 400),
              linkedFinanceNoteId: cleanStr(p.linkedFinanceNoteId, 80),
              linkedFinanceItemId: cleanStr(p.linkedFinanceItemId, 80),
            });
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
        vendors.push({
          id: cleanStr(v.id, 64) ?? makeEventItemId('vnd'),
          itemName: itemName || vendorName,
          category,
          vendorName: vendorName || itemName,
          status,
          quotedCents: clampCents(v.quotedCents, 0),
          contractedCents: clampCents(v.contractedCents, 0),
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
        schedule.push({
          id: cleanStr(s.id, 64) ?? makeEventItemId('sch'),
          startTime,
          endTime: cleanTime(s.endTime),
          title,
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
          adults,
          children,
          table: cleanStr(g.table, 60),
          phone: cleanStr(g.phone, 40),
          dietary: cleanStr(g.dietary, 240),
          inviteSent: Boolean(g.inviteSent),
          notes: cleanStr(g.notes, 600),
        });
      }
    }

    return {
      version: 1,
      preset,
      subtitle: cleanStr(parsed.subtitle, 160),
      eventDate,
      eventTime: cleanTime(parsed.eventTime),
      venueName: cleanStr(parsed.venueName, 160),
      venueAddress: cleanStr(parsed.venueAddress, 240),
      currency,
      expectedGuests,
      totalBudgetCents,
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

function weddingCategoryBudgets(totalCents: number): Partial<Record<EventCategoryId, number>> {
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
    ): EventMilestone => ({
      id: makeEventItemId('ms'),
      phase,
      title,
      priority,
      category,
      dueDate: offsetMonths !== undefined ? addMonthsIso(defaultDate, offsetMonths) : undefined,
      done: false,
    });
    const sch = (startTime: string, endTime: string, title: string, owner?: string): EventScheduleBlock => ({
      id: makeEventItemId('sch'),
      startTime,
      endTime,
      title,
      owner,
      done: false,
    });

    return {
      version: 1,
      preset: 'wedding',
      subtitle: 'Planejamento do casamento',
      eventDate: defaultDate,
      eventTime: '16:30',
      currency: 'BRL',
      expectedGuests: 120,
      totalBudgetCents,
      categoryBudgets: weddingCategoryBudgets(totalBudgetCents),
      vendors: [],
      guests: [],
      milestones: [
        ms('12m+', 'Definir orçamento total e prioridade do casal', 'alta', 'outros', -12),
        ms('12m+', 'Escolher data e estilo do casamento', 'alta', 'cerimonial', -12),
        ms('12m+', 'Montar pré-lista de convidados', 'alta', 'convites', -11),
        ms('9-12m', 'Visitar e fechar local da cerimônia e recepção', 'alta', 'local', -10),
        ms('9-12m', 'Contratar assessoria / cerimonialista', 'alta', 'cerimonial', -10),
        ms('9-12m', 'Comparar e fechar buffet e bebidas', 'alta', 'buffet', -9),
        ms('6-9m', 'Fechar fotografia e filmagem', 'alta', 'foto_video', -8),
        ms('6-9m', 'Definir projeto de decoração e flores', 'media', 'decoracao', -7),
        ms('6-9m', 'Contratar música da cerimônia, DJ ou banda', 'media', 'musica', -6),
        ms('3-6m', 'Escolher trajes dos noivos e madrinhas/padrinhos', 'alta', 'traje_beleza', -5),
        ms('3-6m', 'Enviar save the date e convites', 'alta', 'convites', -4),
        ms('1-3m', 'Dar entrada nos documentos do casamento civil', 'alta', 'documentos', -2),
        ms('semana', 'Confirmar lista final (RSVP) e mapa de mesas', 'alta', 'convites', 0),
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
        sch('13:00', '15:30', 'Montagem de decoração, som e luz', 'Cerimonial'),
        sch('14:00', '16:00', 'Making of dos noivos e fotos', 'Foto/Vídeo'),
        sch('16:00', '16:30', 'Chegada dos convidados e padrinhos', 'Recepção'),
        sch('16:30', '17:30', 'Cerimônia', 'Celebrante'),
        sch('17:30', '18:15', 'Fotos protocolares e brinde', 'Foto/Vídeo'),
        sch('18:15', '20:00', 'Coquetel e jantar', 'Buffet'),
        sch('20:00', '20:30', 'Primeira dança e abertura da pista', 'DJ / Banda'),
        sch('20:30', '23:30', 'Festa e pista de dança', 'DJ / Banda'),
        sch('23:30', '00:00', 'Despedida dos noivos e encerramento', 'Cerimonial'),
      ],
    };
  }

  if (preset === 'party') {
    return {
      version: 1,
      preset: 'party',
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

  for (const v of data.vendors) {
    if (v.status === 'descartado') continue;
    if (isVendorContracted(v)) {
      vendorsContracted += 1;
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
  let invitesSentCount = 0;
  let dietaryCount = 0;

  for (const g of data.guests) {
    const headcount = g.adults + g.children;
    guestsTotalPeople += headcount;
    if (g.rsvp === 'confirmado') guestsConfirmedPeople += headcount;
    else if (g.rsvp === 'recusado') guestsDeclinedPeople += headcount;
    else guestsPendingPeople += headcount;
    if (g.inviteSent) invitesSentCount += 1;
    if (g.dietary) dietaryCount += 1;
  }

  const headcountBasis = guestsConfirmedPeople > 0 ? guestsConfirmedPeople : data.expectedGuests;
  const costBasis = contractedCents > 0 ? contractedCents : data.totalBudgetCents;
  const costPerGuestCents = headcountBasis > 0 ? Math.round(costBasis / headcountBasis) : 0;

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
    invitesSentCount,
    dietaryCount,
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

  let primaryEvent: UpcomingEventsOverview['primaryEvent'] = null;
  let primarySort = Number.POSITIVE_INFINITY;
  const entries: UpcomingEventRow[] = [];

  for (const n of eventNotes) {
    const data = parseEventsData(n.content);
    const title = n.title.trim() || 'Eventos';
    const countdownDays =
      parseIsoUtcMs(data.eventDate) !== null ? diffDaysIso(todayIso, data.eventDate) : null;
    const score =
      countdownDays === null
        ? 100_000
        : countdownDays >= 0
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
      if (d.done || d.date > limitIso) continue;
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
      if (m.done || !m.dueDate || m.dueDate > limitIso) continue;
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
        if (p.paid || p.dueDate > limitIso) continue;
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
    eventCount: eventNotes.length,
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
    parts.push(`${summary.vendorsContracted} fornecedor(es) fechado(s)`);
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
    data.venueName ?? '',
    data.venueAddress ?? '',
    data.eventDate,
    data.notes ?? '',
    ...data.vendors.map(
      (v) => `${v.itemName} ${v.vendorName} ${v.contactName ?? ''} ${v.notes ?? ''} ${v.pros ?? ''} ${v.cons ?? ''}`,
    ),
    ...data.milestones.map((m) => `${m.title} ${m.owner ?? ''} ${m.notes ?? ''}`),
    ...data.dates.map((d) => `${d.title} ${d.date} ${d.location ?? ''} ${d.notes ?? ''}`),
    ...data.schedule.map((s) => `${s.startTime} ${s.title} ${s.owner ?? ''} ${s.location ?? ''}`),
    ...data.guests.map((g) => `${g.name} ${g.table ?? ''} ${g.dietary ?? ''}`),
  ]
    .filter(Boolean)
    .join('\n');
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
  const sorted = [...data.schedule].sort((a, b) => a.startTime.localeCompare(b.startTime));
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

  return lines.join('\n').trim();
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
    'RSVP',
    'Adultos',
    'Crianças',
    'Total',
    'Mesa',
    'Convite enviado',
    'Restrição alimentar',
    'Telefone',
    'Observações',
  ];
  const rows = data.guests.map((g) => [
    g.name,
    getGuestGroupLabel(g.group),
    GUEST_RSVP_META[g.rsvp].label,
    g.adults,
    g.children,
    g.adults + g.children,
    g.table ?? '',
    g.inviteSent ? 'Sim' : 'Não',
    g.dietary ?? '',
    g.phone ?? '',
    g.notes ?? '',
  ]);
  return `\uFEFF${[header, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n')}`;
}
