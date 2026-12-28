import { randomToken } from './randomId.ts';
import type { Note, PageType, PostitColor } from '../types/note';
import {
  addDays as calAddDays,
  collectCalendarPageItems,
  createDefaultCalendarData,
  exportCalendarToMarkdown,
  getCalendarExcerpt,
  getCalendarSearchText,
  serializeCalendarData,
} from './calendar';
import { getPlainExcerpt } from './plainExcerpt';
import {
  createDefaultBookData,
  exportBookToMarkdown,
  getBookExcerpt,
  getBookSearchText,
  parseBookData,
} from './bookData';
import {
  collectWorkspaceStudyCards,
  createDefaultFlashcardsData,
  isCardDue,
  parseFlashcardsData,
} from './studySystem';
import {
  countTodayUnpaidFinances,
  createDefaultFinancesData,
  exportFinancesToMarkdown,
  getFinancesExcerpt,
  getFinancesSearchText,
  serializeFinancesData,
} from './finances';
import {
  createDefaultEventsData,
  exportEventToMarkdown,
  getEventsExcerpt,
  getEventsSearchText,
  parseEventsData,
  serializeEventsData,
} from './events';
import { SYSTEM_MEDIA_LIBRARY_NOTE_ID } from './mediaLibrary';

export { SYSTEM_MEDIA_LIBRARY_NOTE_ID };

export interface PageTypeMeta {
  type: PageType;
  label: string;
  shortLabel: string;
  description: string;
  defaultTitle: string;
}

export const PAGE_TYPE_LIST: PageTypeMeta[] = [
  {
    type: 'note',
    label: 'Nota',
    shortLabel: 'Nota',
    description: 'Documento livre com blocos, tabelas e mídia',
    defaultTitle: '',
  },
  {
    type: 'database',
    label: 'Base de Dados',
    shortLabel: 'Base',
    description: 'Tabela tipada com filtros, somatórios, exportação CSV e visão em quadro',
    defaultTitle: 'Base de Dados',
  },
  {
    type: 'flashcards',
    label: 'Flashcards & Revisão',
    shortLabel: 'Flashcards',
    description: 'Repetição espaçada (SRS) com código, LaTeX e extração automática das notas',
    defaultTitle: 'Deck de Estudos',
  },
  {
    type: 'book',
    label: 'Livro (EPUB / PDF)',
    shortLabel: 'Livro',
    description: 'Leitor de EPUB e PDF com progresso, marcadores, fichamento, fontes e temas',
    defaultTitle: 'Livro',
  },
  {
    type: 'calendar',
    label: 'Calendário',
    shortLabel: 'Calendário',
    description: 'Dia, semana, mês e ano com eventos, tarefas e rotinas de todas as agendas',
    defaultTitle: 'Calendário',
  },
  {
    type: 'agenda',
    label: 'Agenda',
    shortLabel: 'Agenda',
    description: 'Calendário mensal e compromissos por horário',
    defaultTitle: 'Agenda',
  },
  {
    type: 'kanban',
    label: 'Quadro Kanban',
    shortLabel: 'Kanban',
    description: 'Colunas arrastáveis para fluxo de tarefas',
    defaultTitle: 'Quadro Kanban',
  },
  {
    type: 'matrix',
    label: 'Matriz de Foco',
    shortLabel: 'Matriz',
    description: 'Matriz de Eisenhower (2×2) + Pomodoro',
    defaultTitle: 'Matriz de Foco',
  },
  {
    type: 'checklist',
    label: 'Checklist',
    shortLabel: 'Checklist',
    description: 'Lista com seções, progresso e sub-itens',
    defaultTitle: 'Checklist',
  },
  {
    type: 'routine',
    label: 'Treinos & Rotina',
    shortLabel: 'Rotina',
    description: 'Treinos na academia e rotinas de estudo, trabalho e lazer',
    defaultTitle: 'Treinos & Rotina',
  },
  {
    type: 'stream',
    label: 'Feed (Discord)',
    shortLabel: 'Feed',
    description: 'Scroll infinito cronológico com canais e reações',
    defaultTitle: 'Feed de Notas',
  },
  {
    type: 'canvas',
    label: 'Quadro Infinito (Miro)',
    shortLabel: 'Canvas',
    description: 'Canvas 2D infinito com post-its, conectores e caneta',
    defaultTitle: 'Quadro Infinito',
  },
];

export const SYSTEM_PAGE_TYPE_META: PageTypeMeta[] = [
  {
    type: 'finances',
    label: 'Finanças',
    shortLabel: 'Finanças',
    description: 'Controle financeiro: assinaturas em espiral, receitas, contas, cartões, orçamento e metas',
    defaultTitle: 'Finanças',
  },
  {
    type: 'events',
    label: 'Eventos',
    shortLabel: 'Eventos',
    description: 'Planejamento de eventos e casamento: datas, cronograma, fornecedores, orçamento e convidados',
    defaultTitle: 'Nosso Casamento',
  },
  {
    type: 'library',
    label: 'Biblioteca de mídia',
    shortLabel: 'Mídia',
    description: 'Manifesto interno de imagens e arquivos do sistema',
    defaultTitle: 'Biblioteca de mídia',
  },
];

const ALL_PAGE_TYPE_META: PageTypeMeta[] = [
  ...PAGE_TYPE_LIST,
  ...SYSTEM_PAGE_TYPE_META,
];

export const VALID_PAGE_TYPES = new Set<PageType>(
  ALL_PAGE_TYPE_META.map((entry) => entry.type),
);

const PAGE_META_MAP = new Map<PageType, PageTypeMeta>(
  ALL_PAGE_TYPE_META.map((entry) => [entry.type, entry]),
);

export function getPageTypeMeta(pageType: PageType): PageTypeMeta {
  return PAGE_META_MAP.get(pageType) ?? PAGE_TYPE_LIST[0];
}

export function getNotePageType(
  note: Pick<Note, 'pageType'> | null | undefined,
): PageType {
  if (note?.pageType && VALID_PAGE_TYPES.has(note.pageType)) {
    return note.pageType;
  }
  return 'note';
}

export function isMediaLibraryNote(
  note: Pick<Note, 'id' | 'pageType'> | null | undefined,
): boolean {
  if (!note) return false;
  return getNotePageType(note) === 'library' || note.id === SYSTEM_MEDIA_LIBRARY_NOTE_ID;
}

export function isSystemNote(
  note: Pick<Note, 'id' | 'pageType'> | null | undefined,
): boolean {
  if (!note) return false;
  const pageType = getNotePageType(note);
  return pageType === 'finances' || pageType === 'events' || isMediaLibraryNote(note);
}

export function makePageItemId(prefix = 'id'): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID().slice(0, 8)}`;
  }
  return `${prefix}_${Date.now().toString(36)}_${randomToken(4)}`;
}

export function getTodayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/* ─────────────────────────── Agenda ─────────────────────────── */

export type AgendaTag = 'Foco' | 'Reunião' | 'Pessoal' | 'Entrega';

export interface AgendaEvent {
  id: string;
  date: string; // YYYY-MM-DD
  startTime: string; // HH:mm
  endTime?: string; // HH:mm
  title: string;
  notes?: string;
  tag: AgendaTag;
  done: boolean;
}

export interface AgendaData {
  events: AgendaEvent[];
}

const VALID_AGENDA_TAGS = new Set<AgendaTag>(['Foco', 'Reunião', 'Pessoal', 'Entrega']);

export function parseAgendaData(raw: string): AgendaData {
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (parsed && Array.isArray(parsed.events)) {
      const events: AgendaEvent[] = [];
      for (const item of parsed.events) {
        if (!item || typeof item !== 'object') continue;
        const e = item as Record<string, unknown>;
        if (typeof e.title !== 'string' || typeof e.date !== 'string') continue;
        events.push({
          id: typeof e.id === 'string' ? e.id : makePageItemId('evt'),
          date: /^\d{4}-\d{2}-\d{2}$/.test(e.date) ? e.date : getTodayIso(),
          startTime:
            typeof e.startTime === 'string' && /^\d{2}:\d{2}$/.test(e.startTime)
              ? e.startTime
              : '09:00',
          endTime:
            typeof e.endTime === 'string' && /^\d{2}:\d{2}$/.test(e.endTime)
              ? e.endTime
              : undefined,
          title: e.title,
          notes: typeof e.notes === 'string' ? e.notes : undefined,
          tag:
            typeof e.tag === 'string' && VALID_AGENDA_TAGS.has(e.tag as AgendaTag)
              ? (e.tag as AgendaTag)
              : 'Foco',
          done: Boolean(e.done),
        });
      }
      return { events };
    }
  } catch {
    // Fallback to empty agenda
  }
  return { events: [] };
}

/* ─────────────────────────── Kanban ─────────────────────────── */

export type KanbanPriority = 'low' | 'medium' | 'high';

export interface KanbanCard {
  id: string;
  title: string;
  description?: string;
  priority: KanbanPriority;
  tag?: string;
  dueDate?: string;
}

export interface KanbanColumn {
  id: string;
  title: string;
  cards: KanbanCard[];
}

export interface KanbanData {
  columns: KanbanColumn[];
}

const VALID_PRIORITIES = new Set<KanbanPriority>(['low', 'medium', 'high']);

function createDefaultKanbanData(): KanbanData {
  return {
    columns: [
      { id: 'col_todo', title: 'A fazer', cards: [] },
      { id: 'col_doing', title: 'Em andamento', cards: [] },
      { id: 'col_done', title: 'Concluído', cards: [] },
    ],
  };
}

export function parseKanbanData(raw: string): KanbanData {
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (parsed && Array.isArray(parsed.columns) && parsed.columns.length > 0) {
      const columns: KanbanColumn[] = [];
      for (const col of parsed.columns) {
        if (!col || typeof col !== 'object') continue;
        const c = col as Record<string, unknown>;
        const cards: KanbanCard[] = [];
        if (Array.isArray(c.cards)) {
          for (const card of c.cards) {
            if (!card || typeof card !== 'object') continue;
            const k = card as Record<string, unknown>;
            if (typeof k.title !== 'string') continue;
            cards.push({
              id: typeof k.id === 'string' ? k.id : makePageItemId('card'),
              title: k.title,
              description: typeof k.description === 'string' ? k.description : undefined,
              priority:
                typeof k.priority === 'string' &&
                VALID_PRIORITIES.has(k.priority as KanbanPriority)
                  ? (k.priority as KanbanPriority)
                  : 'medium',
              tag: typeof k.tag === 'string' ? k.tag : undefined,
              dueDate: typeof k.dueDate === 'string' ? k.dueDate : undefined,
            });
          }
        }
        columns.push({
          id: typeof c.id === 'string' ? c.id : makePageItemId('col'),
          title: typeof c.title === 'string' ? c.title : 'Coluna',
          cards,
        });
      }
      if (columns.length > 0) return { columns };
    }
  } catch {
    // Fallback to default columns
  }
  return createDefaultKanbanData();
}

/* ─────────────────────────── Matrix (Eisenhower) ─────────────────────────── */

export type MatrixQuadrant = 'do' | 'schedule' | 'delegate' | 'eliminate';

export interface MatrixItem {
  id: string;
  quadrant: MatrixQuadrant;
  text: string;
  done: boolean;
}

export interface MatrixData {
  items: MatrixItem[];
}

const VALID_QUADRANTS = new Set<MatrixQuadrant>(['do', 'schedule', 'delegate', 'eliminate']);

export function parseMatrixData(raw: string): MatrixData {
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (parsed && Array.isArray(parsed.items)) {
      const items: MatrixItem[] = [];
      for (const entry of parsed.items) {
        if (!entry || typeof entry !== 'object') continue;
        const m = entry as Record<string, unknown>;
        if (typeof m.text !== 'string') continue;
        items.push({
          id: typeof m.id === 'string' ? m.id : makePageItemId('mx'),
          quadrant:
            typeof m.quadrant === 'string' && VALID_QUADRANTS.has(m.quadrant as MatrixQuadrant)
              ? (m.quadrant as MatrixQuadrant)
              : 'do',
          text: m.text,
          done: Boolean(m.done),
        });
      }
      return { items };
    }
  } catch {
    // Fallback
  }
  return { items: [] };
}

/* ─────────────────────────── Checklist ─────────────────────────── */

export interface ChecklistItem {
  id: string;
  text: string;
  done: boolean;
  indent: 0 | 1;
  priority?: boolean;
}

export interface ChecklistSection {
  id: string;
  title: string;
  collapsed?: boolean;
  items: ChecklistItem[];
}

export interface ChecklistData {
  sections: ChecklistSection[];
}

function createDefaultChecklistData(): ChecklistData {
  return {
    sections: [{ id: 'sec_general', title: 'Geral', items: [] }],
  };
}

export function parseChecklistData(raw: string): ChecklistData {
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (parsed && Array.isArray(parsed.sections) && parsed.sections.length > 0) {
      const sections: ChecklistSection[] = [];
      for (const sec of parsed.sections) {
        if (!sec || typeof sec !== 'object') continue;
        const s = sec as Record<string, unknown>;
        const items: ChecklistItem[] = [];
        if (Array.isArray(s.items)) {
          for (const it of s.items) {
            if (!it || typeof it !== 'object') continue;
            const item = it as Record<string, unknown>;
            if (typeof item.text !== 'string') continue;
            items.push({
              id: typeof item.id === 'string' ? item.id : makePageItemId('chk'),
              text: item.text,
              done: Boolean(item.done),
              indent: item.indent === 1 ? 1 : 0,
              priority: Boolean(item.priority),
            });
          }
        }
        sections.push({
          id: typeof s.id === 'string' ? s.id : makePageItemId('sec'),
          title: typeof s.title === 'string' ? s.title : 'Seção',
          collapsed: Boolean(s.collapsed),
          items,
        });
      }
      if (sections.length > 0) return { sections };
    }
  } catch {
    // Fallback
  }
  return createDefaultChecklistData();
}

/* ─────────────────────────── Stream (Discord-style Feed) ─────────────────────────── */

export interface StreamFolder {
  id: string;
  name: string;
  parentFolderId?: string | null;
  collapsed?: boolean;
}

export interface StreamCategory {
  id: string;
  name: string;
  folderId?: string | null;
  collapsed?: boolean;
}

export interface StreamChannel {
  id: string;
  name: string;
  folderId?: string | null;
  categoryId?: string | null;
}

export interface StreamReaction {
  emoji: string;
  count: number;
}

export interface StreamMessage {
  id: string;
  channelId: string;
  text: string;
  createdAt: number;
  editedAt?: number;
  pinned?: boolean;
  replyToId?: string;
  mediaUrl?: string;
  reactions?: StreamReaction[];
}

export interface StreamData {
  folders: StreamFolder[];
  categories: StreamCategory[];
  channels: StreamChannel[];
  activeChannelId: string;
  messages: StreamMessage[];
}

function createDefaultStreamData(): StreamData {
  return {
    folders: [],
    categories: [{ id: 'cat_geral', name: 'Geral', folderId: null }],
    channels: [
      { id: 'geral', name: 'geral', folderId: null, categoryId: 'cat_geral' },
      { id: 'ideias', name: 'ideias', folderId: null, categoryId: 'cat_geral' },
      { id: 'links', name: 'links', folderId: null, categoryId: 'cat_geral' },
    ],
    activeChannelId: 'geral',
    messages: [],
  };
}

export function getStreamFolderDescendantIds(
  folders: StreamFolder[],
  rootFolderId: string,
): Set<string> {
  const result = new Set<string>([rootFolderId]);
  const queue = [rootFolderId];
  while (queue.length > 0) {
    const cur = queue.shift()!;
    for (const f of folders) {
      if (f.parentFolderId === cur && !result.has(f.id)) {
        result.add(f.id);
        queue.push(f.id);
      }
    }
  }
  return result;
}

export function getChannelIdsInCategory(
  data: Pick<StreamData, 'channels'>,
  categoryId: string,
): Set<string> {
  const ids = new Set<string>();
  for (const ch of data.channels) {
    if (ch.categoryId === categoryId) {
      ids.add(ch.id);
    }
  }
  return ids;
}

export function getChannelIdsInFolder(
  data: Pick<StreamData, 'folders' | 'categories' | 'channels'>,
  folderId: string,
): Set<string> {
  const folderIds = getStreamFolderDescendantIds(data.folders, folderId);
  const catIds = new Set<string>();
  for (const cat of data.categories) {
    if (cat.folderId && folderIds.has(cat.folderId)) {
      catIds.add(cat.id);
    }
  }
  const channelIds = new Set<string>();
  for (const ch of data.channels) {
    if (ch.categoryId && catIds.has(ch.categoryId)) {
      channelIds.add(ch.id);
    } else if (!ch.categoryId && ch.folderId && folderIds.has(ch.folderId)) {
      channelIds.add(ch.id);
    }
  }
  return channelIds;
}

export function parseStreamData(raw: string): StreamData {
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;

    const rawFolders: StreamFolder[] = [];
    if (Array.isArray(parsed.folders)) {
      for (const fl of parsed.folders) {
        if (!fl || typeof fl !== 'object') continue;
        const f = fl as Record<string, unknown>;
        if (typeof f.id === 'string' && typeof f.name === 'string') {
          rawFolders.push({
            id: f.id,
            name: f.name,
            parentFolderId: typeof f.parentFolderId === 'string' ? f.parentFolderId : null,
            collapsed: Boolean(f.collapsed),
          });
        }
      }
    }
    const folderIdSet = new Set(rawFolders.map((f) => f.id));
    const folders: StreamFolder[] = rawFolders.map((f) => {
      let parentId = f.parentFolderId && folderIdSet.has(f.parentFolderId) ? f.parentFolderId : null;
      if (parentId === f.id) parentId = null;
      // Guard against cycles
      const visited = new Set<string>([f.id]);
      let cursor = parentId;
      while (cursor) {
        if (visited.has(cursor)) {
          parentId = null;
          break;
        }
        visited.add(cursor);
        const p = rawFolders.find((x) => x.id === cursor);
        cursor = p?.parentFolderId ?? null;
      }
      return { ...f, parentFolderId: parentId };
    });

    const categories: StreamCategory[] = [];
    if (Array.isArray(parsed.categories)) {
      for (const ct of parsed.categories) {
        if (!ct || typeof ct !== 'object') continue;
        const c = ct as Record<string, unknown>;
        if (typeof c.id === 'string' && typeof c.name === 'string') {
          categories.push({
            id: c.id,
            name: c.name,
            folderId:
              typeof c.folderId === 'string' && folderIdSet.has(c.folderId)
                ? c.folderId
                : null,
            collapsed: Boolean(c.collapsed),
          });
        }
      }
    }
    const categoryIdSet = new Set(categories.map((c) => c.id));

    const channels: StreamChannel[] = [];
    if (Array.isArray(parsed.channels)) {
      for (const ch of parsed.channels) {
        if (!ch || typeof ch !== 'object') continue;
        const c = ch as Record<string, unknown>;
        if (typeof c.id === 'string' && typeof c.name === 'string') {
          const validCatId =
            typeof c.categoryId === 'string' && categoryIdSet.has(c.categoryId)
              ? c.categoryId
              : null;
          const validFolderId = validCatId
            ? null
            : typeof c.folderId === 'string' && folderIdSet.has(c.folderId)
              ? c.folderId
              : null;
          channels.push({
            id: c.id,
            name: c.name,
            categoryId: validCatId,
            folderId: validFolderId,
          });
        }
      }
    }
    const safeChannels =
      channels.length > 0 ? channels : createDefaultStreamData().channels;
    const activeChannelId =
      typeof parsed.activeChannelId === 'string' &&
      safeChannels.some((c) => c.id === parsed.activeChannelId)
        ? parsed.activeChannelId
        : safeChannels[0].id;

    const messages: StreamMessage[] = [];
    if (Array.isArray(parsed.messages)) {
      for (const msg of parsed.messages) {
        if (!msg || typeof msg !== 'object') continue;
        const m = msg as Record<string, unknown>;
        if (typeof m.text !== 'string') continue;
        const reactions: StreamReaction[] = [];
        if (Array.isArray(m.reactions)) {
          for (const r of m.reactions) {
            if (!r || typeof r !== 'object') continue;
            const rx = r as Record<string, unknown>;
            if (typeof rx.emoji === 'string' && typeof rx.count === 'number' && rx.count > 0) {
              reactions.push({ emoji: rx.emoji, count: rx.count });
            }
          }
        }
        messages.push({
          id: typeof m.id === 'string' ? m.id : makePageItemId('msg'),
          channelId:
            typeof m.channelId === 'string' ? m.channelId : safeChannels[0].id,
          text: m.text,
          createdAt: typeof m.createdAt === 'number' ? m.createdAt : Date.now(),
          editedAt: typeof m.editedAt === 'number' ? m.editedAt : undefined,
          pinned: Boolean(m.pinned),
          replyToId: typeof m.replyToId === 'string' ? m.replyToId : undefined,
          mediaUrl: typeof m.mediaUrl === 'string' ? m.mediaUrl : undefined,
          reactions: reactions.length > 0 ? reactions : undefined,
        });
      }
    }

    return {
      folders,
      categories,
      channels: safeChannels,
      activeChannelId,
      messages,
    };
  } catch {
    // Fallback
  }
  return createDefaultStreamData();
}

/* ─────────────────────────── Canvas (Miro-style Infinite Board) ─────────────────────────── */

export type CanvasItemKind = 'sticky' | 'card' | 'checklist' | 'frame' | 'image';

export interface CanvasChecklistRow {
  id: string;
  text: string;
  done: boolean;
}

export interface CanvasItem {
  id: string;
  kind: CanvasItemKind;
  x: number;
  y: number;
  width: number;
  height: number;
  title: string;
  body: string;
  imageUrl?: string;
  color?: PostitColor;
  items?: CanvasChecklistRow[];
}

export interface CanvasEdge {
  id: string;
  from: string;
  to: string;
}

export interface CanvasStroke {
  id: string;
  points: [number, number][];
}

export interface CanvasViewport {
  x: number;
  y: number;
  zoom: number;
}

export interface CanvasData {
  viewport: CanvasViewport;
  items: CanvasItem[];
  edges: CanvasEdge[];
  strokes: CanvasStroke[];
}

const VALID_CANVAS_KINDS = new Set<CanvasItemKind>([
  'sticky',
  'card',
  'checklist',
  'frame',
  'image',
]);
const VALID_POSTIT_COLORS = new Set<PostitColor>([
  'amarelo',
  'cinza',
  'preto',
  'verde',
  'rosa',
  'azul',
]);

function createDefaultCanvasData(): CanvasData {
  return {
    viewport: { x: 80, y: 60, zoom: 1 },
    items: [
      {
        id: 'cv_welcome',
        kind: 'sticky',
        x: 120,
        y: 90,
        width: 240,
        height: 156,
        title: '',
        body: 'Dê duplo clique no quadro para criar um post-it ou use a barra abaixo.',
        color: 'amarelo',
      },
    ],
    edges: [],
    strokes: [],
  };
}

export function parseCanvasData(raw: string): CanvasData {
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') return createDefaultCanvasData();

    const vpRaw = parsed.viewport as Record<string, unknown> | undefined;
    const viewport: CanvasViewport = {
      x: typeof vpRaw?.x === 'number' && Number.isFinite(vpRaw.x) ? vpRaw.x : 80,
      y: typeof vpRaw?.y === 'number' && Number.isFinite(vpRaw.y) ? vpRaw.y : 60,
      zoom:
        typeof vpRaw?.zoom === 'number' && Number.isFinite(vpRaw.zoom)
          ? Math.min(2.5, Math.max(0.25, vpRaw.zoom))
          : 1,
    };

    const items: CanvasItem[] = [];
    if (Array.isArray(parsed.items)) {
      for (const rawItem of parsed.items) {
        if (!rawItem || typeof rawItem !== 'object') continue;
        const it = rawItem as Record<string, unknown>;
        const kind: CanvasItemKind =
          typeof it.kind === 'string' && VALID_CANVAS_KINDS.has(it.kind as CanvasItemKind)
            ? (it.kind as CanvasItemKind)
            : 'card';
        const rows: CanvasChecklistRow[] | undefined = Array.isArray(it.items)
          ? it.items
              .filter((r): r is Record<string, unknown> => Boolean(r && typeof r === 'object'))
              .map((r) => ({
                id: typeof r.id === 'string' ? r.id : makePageItemId('row'),
                text: typeof r.text === 'string' ? r.text : '',
                done: Boolean(r.done),
              }))
          : undefined;

        items.push({
          id: typeof it.id === 'string' ? it.id : makePageItemId('node'),
          kind,
          x: typeof it.x === 'number' ? it.x : 0,
          y: typeof it.y === 'number' ? it.y : 0,
          width: typeof it.width === 'number' ? Math.max(150, it.width) : 240,
          height: typeof it.height === 'number' ? Math.max(110, it.height) : 160,
          title: typeof it.title === 'string' ? it.title : '',
          body: typeof it.body === 'string' ? it.body : '',
          imageUrl: typeof it.imageUrl === 'string' ? it.imageUrl : undefined,
          color:
            typeof it.color === 'string' &&
            VALID_POSTIT_COLORS.has(it.color as PostitColor)
              ? (it.color as PostitColor)
              : undefined,
          items: rows,
        });
      }
    }

    const itemIds = new Set(items.map((i) => i.id));
    const edges: CanvasEdge[] = [];
    if (Array.isArray(parsed.edges)) {
      for (const rawEdge of parsed.edges) {
        if (!rawEdge || typeof rawEdge !== 'object') continue;
        const e = rawEdge as Record<string, unknown>;
        if (
          typeof e.from === 'string' &&
          typeof e.to === 'string' &&
          e.from !== e.to &&
          itemIds.has(e.from) &&
          itemIds.has(e.to)
        ) {
          edges.push({
            id: typeof e.id === 'string' ? e.id : makePageItemId('edge'),
            from: e.from,
            to: e.to,
          });
        }
      }
    }

    const strokes: CanvasStroke[] = [];
    if (Array.isArray(parsed.strokes)) {
      for (const rawStroke of parsed.strokes) {
        if (!rawStroke || typeof rawStroke !== 'object') continue;
        const st = rawStroke as Record<string, unknown>;
        if (!Array.isArray(st.points)) continue;
        const pts: [number, number][] = [];
        for (const pt of st.points) {
          if (
            Array.isArray(pt) &&
            pt.length >= 2 &&
            typeof pt[0] === 'number' &&
            typeof pt[1] === 'number'
          ) {
            pts.push([pt[0], pt[1]]);
          }
        }
        if (pts.length >= 2) {
          strokes.push({
            id: typeof st.id === 'string' ? st.id : makePageItemId('stk'),
            points: pts,
          });
        }
      }
    }

    return { viewport, items, edges, strokes };
  } catch {
    // Fallback
  }
  return createDefaultCanvasData();
}

/* ─────────────────────────── Routine & Workout ─────────────────────────── */

export type RoutinePillar = 'academia' | 'estudo' | 'trabalho' | 'lazer';

export type WeekdayIndex = 0 | 1 | 2 | 3 | 4 | 5 | 6;

export const ROUTINE_PILLARS: { id: RoutinePillar; label: string }[] = [
  { id: 'academia', label: 'Academia' },
  { id: 'estudo', label: 'Estudo' },
  { id: 'trabalho', label: 'Trabalho' },
  { id: 'lazer', label: 'Lazer' },
];

export interface RoutineHabit {
  id: string;
  title: string;
  pillar: RoutinePillar;
  time?: string;
  durationMin?: number;
  days: WeekdayIndex[];
}

export interface WorkoutSetLog {
  id: string;
  weight: string;
  reps: string;
  done: boolean;
}

export interface WorkoutExercise {
  id: string;
  name: string;
  muscle?: string;
  notes?: string;
  sets: WorkoutSetLog[];
}

export interface WorkoutSplit {
  id: string;
  name: string;
  days: WeekdayIndex[];
  exercises: WorkoutExercise[];
}

export interface WorkoutExerciseRecord {
  exerciseName: string;
  maxWeightKg: number;
  bestReps: number;
  bestSetVolume: number;
}

export interface WorkoutSessionLog {
  id: string;
  date: string; // YYYY-MM-DD
  splitId: string;
  splitName: string;
  totalSets: number;
  completedSets: number;
  totalVolumeKg: number;
  durationMin?: number;
  notes?: string;
  mode?: 'checkin' | 'detailed';
  exerciseRecords?: WorkoutExerciseRecord[];
}

export interface RoutineData {
  habits: RoutineHabit[];
  habitLogs: Record<string, string[]>;
  splits: WorkoutSplit[];
  activeSplitId: string;
  workoutLogs: WorkoutSessionLog[];
  gymViewMode?: 'simple' | 'detailed';
  weeklyWorkoutGoal?: number;
  restSoundEnabled?: boolean;
}

const VALID_ROUTINE_PILLARS = new Set<RoutinePillar>([
  'academia',
  'estudo',
  'trabalho',
  'lazer',
]);

function normalizeDays(raw: unknown, fallback: WeekdayIndex[]): WeekdayIndex[] {
  if (!Array.isArray(raw)) return fallback;
  const seen = new Set<WeekdayIndex>();
  for (const item of raw) {
    if (typeof item === 'number' && Number.isInteger(item) && item >= 0 && item <= 6) {
      seen.add(item as WeekdayIndex);
    }
  }
  return Array.from(seen).sort((a, b) => a - b);
}

function makeSetLogs(
  prefix: string,
  count: number,
  weight: string,
  reps: string,
): WorkoutSetLog[] {
  return Array.from({ length: count }, (_, idx) => ({
    id: `${prefix}_s${idx + 1}`,
    weight,
    reps,
    done: false,
  }));
}

export function createDefaultRoutineData(): RoutineData {
  return {
    habits: [
      {
        id: 'hab-academia',
        title: 'Treino de força na academia',
        pillar: 'academia',
        time: '07:00',
        durationMin: 60,
        days: [1, 2, 3, 4, 5],
      },
      {
        id: 'hab-trabalho',
        title: 'Bloco de trabalho focado (manhã)',
        pillar: 'trabalho',
        time: '09:00',
        durationMin: 120,
        days: [1, 2, 3, 4, 5],
      },
      {
        id: 'hab-estudo',
        title: 'Estudo ativo / prática',
        pillar: 'estudo',
        time: '19:00',
        durationMin: 50,
        days: [1, 2, 3, 4, 5, 6],
      },
      {
        id: 'hab-lazer',
        title: 'Leitura leve ou caminhada sem telas',
        pillar: 'lazer',
        time: '21:00',
        durationMin: 30,
        days: [0, 1, 2, 3, 4, 5, 6],
      },
    ],
    habitLogs: {},
    splits: [
      {
        id: 'split-a',
        name: 'Treino A — Peito & Tríceps',
        days: [1, 4],
        exercises: [
          {
            id: 'ex-a1',
            name: 'Supino reto barra',
            muscle: 'Peito',
            notes: 'Cadência controlada na descida',
            sets: makeSetLogs('a1', 3, '60', '10'),
          },
          {
            id: 'ex-a2',
            name: 'Supino inclinado halteres',
            muscle: 'Peito',
            sets: makeSetLogs('a2', 3, '24', '10'),
          },
          {
            id: 'ex-a3',
            name: 'Tríceps corda polia',
            muscle: 'Tríceps',
            sets: makeSetLogs('a3', 3, '25', '12'),
          },
        ],
      },
      {
        id: 'split-b',
        name: 'Treino B — Costas & Bíceps',
        days: [2, 5],
        exercises: [
          {
            id: 'ex-b1',
            name: 'Puxada frontal',
            muscle: 'Costas',
            sets: makeSetLogs('b1', 3, '55', '10'),
          },
          {
            id: 'ex-b2',
            name: 'Remada curvada',
            muscle: 'Costas',
            sets: makeSetLogs('b2', 3, '50', '10'),
          },
          {
            id: 'ex-b3',
            name: 'Rosca direta barra',
            muscle: 'Bíceps',
            sets: makeSetLogs('b3', 3, '26', '10'),
          },
        ],
      },
      {
        id: 'split-c',
        name: 'Treino C — Pernas & Ombros',
        days: [3, 6],
        exercises: [
          {
            id: 'ex-c1',
            name: 'Agachamento livre',
            muscle: 'Pernas',
            sets: makeSetLogs('c1', 3, '80', '8'),
          },
          {
            id: 'ex-c2',
            name: 'Leg press 45°',
            muscle: 'Pernas',
            sets: makeSetLogs('c2', 3, '160', '12'),
          },
          {
            id: 'ex-c3',
            name: 'Desenvolvimento halteres',
            muscle: 'Ombros',
            sets: makeSetLogs('c3', 3, '18', '10'),
          },
        ],
      },
    ],
    activeSplitId: 'split-a',
    workoutLogs: [],
    gymViewMode: 'simple',
    weeklyWorkoutGoal: 4,
    restSoundEnabled: true,
  };
}

export function computeWorkoutVolume(exercises: WorkoutExercise[]): number {
  let total = 0;
  for (const ex of exercises) {
    for (const set of ex.sets) {
      if (!set.done) continue;
      const w = Number.parseFloat(String(set.weight).replace(',', '.').trim());
      const repMatch = String(set.reps).match(/\d+(?:[.,]\d+)?/);
      const r = repMatch ? Number.parseFloat(repMatch[0].replace(',', '.')) : Number.NaN;
      if (Number.isFinite(w) && w > 0 && Number.isFinite(r) && r > 0) {
        total += w * r;
      }
    }
  }
  return Math.round(total);
}

export function parseRoutineData(raw: string): RoutineData {
  if (!raw || !raw.trim()) {
    return createDefaultRoutineData();
  }
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.habits) || !Array.isArray(parsed.splits)) {
      return createDefaultRoutineData();
    }

    const habits: RoutineHabit[] = [];
    for (const rawHab of parsed.habits) {
      if (!rawHab || typeof rawHab !== 'object') continue;
      const h = rawHab as Record<string, unknown>;
      if (typeof h.title !== 'string') continue;
      const pillar: RoutinePillar =
        typeof h.pillar === 'string' && VALID_ROUTINE_PILLARS.has(h.pillar as RoutinePillar)
          ? (h.pillar as RoutinePillar)
          : 'academia';
      habits.push({
        id: typeof h.id === 'string' ? h.id : makePageItemId('hab'),
        title: h.title,
        pillar,
        time:
          typeof h.time === 'string' && /^\d{2}:\d{2}$/.test(h.time)
            ? h.time
            : undefined,
        durationMin:
          typeof h.durationMin === 'number' && Number.isFinite(h.durationMin) && h.durationMin > 0
            ? Math.round(h.durationMin)
            : undefined,
        days: normalizeDays(h.days, [0, 1, 2, 3, 4, 5, 6]),
      });
    }

    const habitLogs: Record<string, string[]> = {};
    if (parsed.habitLogs && typeof parsed.habitLogs === 'object' && !Array.isArray(parsed.habitLogs)) {
      for (const [dateKey, list] of Object.entries(parsed.habitLogs as Record<string, unknown>)) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey) || !Array.isArray(list)) continue;
        const cleanIds = Array.from(
          new Set(list.filter((id): id is string => typeof id === 'string')),
        );
        if (cleanIds.length > 0) {
          habitLogs[dateKey] = cleanIds;
        }
      }
    }

    const splits: WorkoutSplit[] = [];
    for (const rawSplit of parsed.splits) {
      if (!rawSplit || typeof rawSplit !== 'object') continue;
      const sp = rawSplit as Record<string, unknown>;
      if (typeof sp.name !== 'string') continue;

      const exercises: WorkoutExercise[] = [];
      if (Array.isArray(sp.exercises)) {
        for (const rawEx of sp.exercises) {
          if (!rawEx || typeof rawEx !== 'object') continue;
          const ex = rawEx as Record<string, unknown>;
          if (typeof ex.name !== 'string') continue;
          const sets: WorkoutSetLog[] = [];
          if (Array.isArray(ex.sets)) {
            for (const rawSet of ex.sets) {
              if (!rawSet || typeof rawSet !== 'object') continue;
              const s = rawSet as Record<string, unknown>;
              sets.push({
                id: typeof s.id === 'string' ? s.id : makePageItemId('set'),
                weight: typeof s.weight === 'string' ? s.weight : String(s.weight ?? ''),
                reps: typeof s.reps === 'string' ? s.reps : String(s.reps ?? ''),
                done: Boolean(s.done),
              });
            }
          }
          exercises.push({
            id: typeof ex.id === 'string' ? ex.id : makePageItemId('ex'),
            name: ex.name,
            muscle: typeof ex.muscle === 'string' && ex.muscle.trim() ? ex.muscle : undefined,
            notes: typeof ex.notes === 'string' && ex.notes.trim() ? ex.notes : undefined,
            sets,
          });
        }
      }

      splits.push({
        id: typeof sp.id === 'string' ? sp.id : makePageItemId('split'),
        name: sp.name,
        days: normalizeDays(sp.days, []),
        exercises,
      });
    }

    const workoutLogs: WorkoutSessionLog[] = [];
    if (Array.isArray(parsed.workoutLogs)) {
      for (const rawLog of parsed.workoutLogs) {
        if (!rawLog || typeof rawLog !== 'object') continue;
        const l = rawLog as Record<string, unknown>;
        if (typeof l.date !== 'string' || typeof l.splitName !== 'string') continue;
        const exerciseRecords: WorkoutExerciseRecord[] = [];
        if (Array.isArray(l.exerciseRecords)) {
          for (const rawRec of l.exerciseRecords) {
            if (!rawRec || typeof rawRec !== 'object') continue;
            const r = rawRec as Record<string, unknown>;
            if (typeof r.exerciseName !== 'string' || !r.exerciseName.trim()) continue;
            exerciseRecords.push({
              exerciseName: r.exerciseName.trim(),
              maxWeightKg:
                typeof r.maxWeightKg === 'number' && Number.isFinite(r.maxWeightKg)
                  ? r.maxWeightKg
                  : 0,
              bestReps:
                typeof r.bestReps === 'number' && Number.isFinite(r.bestReps)
                  ? r.bestReps
                  : 0,
              bestSetVolume:
                typeof r.bestSetVolume === 'number' && Number.isFinite(r.bestSetVolume)
                  ? r.bestSetVolume
                  : 0,
            });
          }
        }
        workoutLogs.push({
          id: typeof l.id === 'string' ? l.id : makePageItemId('wlog'),
          date: /^\d{4}-\d{2}-\d{2}$/.test(l.date) ? l.date : getTodayIso(),
          splitId: typeof l.splitId === 'string' ? l.splitId : '',
          splitName: l.splitName,
          totalSets: typeof l.totalSets === 'number' && Number.isFinite(l.totalSets) ? l.totalSets : 0,
          completedSets:
            typeof l.completedSets === 'number' && Number.isFinite(l.completedSets)
              ? l.completedSets
              : 0,
          totalVolumeKg:
            typeof l.totalVolumeKg === 'number' && Number.isFinite(l.totalVolumeKg)
              ? l.totalVolumeKg
              : 0,
          durationMin:
            typeof l.durationMin === 'number' && Number.isFinite(l.durationMin)
              ? l.durationMin
              : undefined,
          notes: typeof l.notes === 'string' ? l.notes : undefined,
          mode:
            l.mode === 'checkin' || l.mode === 'detailed'
              ? l.mode
              : undefined,
          exerciseRecords: exerciseRecords.length > 0 ? exerciseRecords : undefined,
        });
      }
    }

    const activeSplitId =
      typeof parsed.activeSplitId === 'string' && splits.some((s) => s.id === parsed.activeSplitId)
        ? parsed.activeSplitId
        : splits[0]?.id ?? '';

    const gymViewMode: 'simple' | 'detailed' =
      parsed.gymViewMode === 'detailed' ? 'detailed' : 'simple';

    const weeklyWorkoutGoal =
      typeof parsed.weeklyWorkoutGoal === 'number' && Number.isFinite(parsed.weeklyWorkoutGoal)
        ? Math.max(1, Math.min(7, Math.round(parsed.weeklyWorkoutGoal)))
        : 4;

    const restSoundEnabled =
      typeof parsed.restSoundEnabled === 'boolean' ? parsed.restSoundEnabled : true;

    return {
      habits,
      habitLogs,
      splits,
      activeSplitId,
      workoutLogs,
      gymViewMode,
      weeklyWorkoutGoal,
      restSoundEnabled,
    };
  } catch {
    // Fallback to starter data
  }
  return createDefaultRoutineData();
}

/* ─────────────────────────── Database (Table + Board) ─────────────────────────── */

export type DatabaseColumnType =
  | 'title'
  | 'text'
  | 'number'
  | 'status'
  | 'select'
  | 'date'
  | 'checkbox'
  | 'url';

export type DatabaseOptionColor =
  | 'blue'
  | 'emerald'
  | 'amber'
  | 'rose'
  | 'violet'
  | 'slate';

export type DatabaseSummaryKind =
  | 'none'
  | 'count'
  | 'filled'
  | 'checked'
  | 'sum'
  | 'avg';

export interface DatabaseOption {
  id: string;
  label: string;
  color: DatabaseOptionColor;
}

export interface DatabaseColumn {
  id: string;
  name: string;
  type: DatabaseColumnType;
  width?: number;
  options?: DatabaseOption[];
  summary?: DatabaseSummaryKind;
}

export type DatabaseCellValue = string | number | boolean | null;

export interface DatabaseRow {
  id: string;
  cells: Record<string, DatabaseCellValue>;
  linkedNoteId?: string;
  createdAt: number;
}

export type DatabaseViewMode = 'table' | 'board';

export interface DatabaseData {
  columns: DatabaseColumn[];
  rows: DatabaseRow[];
  activeView?: DatabaseViewMode;
  groupByColId?: string;
  sortColId?: string | null;
  sortDir?: 'asc' | 'desc';
}

const VALID_DB_COL_TYPES = new Set<DatabaseColumnType>([
  'title',
  'text',
  'number',
  'status',
  'select',
  'date',
  'checkbox',
  'url',
]);

const VALID_DB_OPT_COLORS = new Set<DatabaseOptionColor>([
  'blue',
  'emerald',
  'amber',
  'rose',
  'violet',
  'slate',
]);

const VALID_DB_SUMMARIES = new Set<DatabaseSummaryKind>([
  'none',
  'count',
  'filled',
  'checked',
  'sum',
  'avg',
]);

export function createDefaultDatabaseOptions(type: 'status' | 'select'): DatabaseOption[] {
  if (type === 'status') {
    return [
      { id: 'st_idea', label: 'Ideia', color: 'slate' },
      { id: 'st_doing', label: 'Em andamento', color: 'blue' },
      { id: 'st_review', label: 'Revisão', color: 'amber' },
      { id: 'st_done', label: 'Concluído', color: 'emerald' },
    ];
  }
  return [
    { id: 'tg_prod', label: 'Produto', color: 'violet' },
    { id: 'tg_design', label: 'Design', color: 'rose' },
    { id: 'tg_study', label: 'Estudo', color: 'blue' },
    { id: 'tg_ops', label: 'Operação', color: 'emerald' },
  ];
}

export function createDefaultDatabaseData(): DatabaseData {
  const today = getTodayIso();
  const statusOpts = createDefaultDatabaseOptions('status');
  const tagOpts = createDefaultDatabaseOptions('select');
  const now = Date.now();

  return {
    activeView: 'table',
    groupByColId: 'col_status',
    sortColId: null,
    sortDir: 'asc',
    columns: [
      { id: 'col_title', name: 'Item', type: 'title', summary: 'count' },
      { id: 'col_status', name: 'Status', type: 'status', options: statusOpts, summary: 'filled' },
      { id: 'col_tag', name: 'Área', type: 'select', options: tagOpts, summary: 'none' },
      { id: 'col_date', name: 'Prazo', type: 'date', summary: 'none' },
      { id: 'col_hours', name: 'Horas', type: 'number', summary: 'sum' },
      { id: 'col_done', name: 'Pronto', type: 'checkbox', summary: 'checked' },
    ],
    rows: [
      {
        id: makePageItemId('row'),
        createdAt: now - 3000,
        cells: {
          col_title: 'Estruturar arquitetura do módulo',
          col_status: 'st_doing',
          col_tag: 'tg_prod',
          col_date: today,
          col_hours: 4,
          col_done: false,
        },
      },
      {
        id: makePageItemId('row'),
        createdAt: now - 2000,
        cells: {
          col_title: 'Refinar sistema visual minimalista',
          col_status: 'st_done',
          col_tag: 'tg_design',
          col_date: today,
          col_hours: 3,
          col_done: true,
        },
      },
      {
        id: makePageItemId('row'),
        createdAt: now - 1000,
        cells: {
          col_title: 'Documentar notas de lançamento',
          col_status: 'st_idea',
          col_tag: 'tg_ops',
          col_date: '',
          col_hours: 2,
          col_done: false,
        },
      },
    ],
  };
}

const DB_OPTION_COLOR_CYCLE: DatabaseOptionColor[] = ['blue', 'emerald', 'amber', 'rose', 'violet', 'slate'];

/** Human-readable text of a cell under its column (option id → label, true → "Sim"). */
export function databaseCellText(value: DatabaseCellValue, col: DatabaseColumn): string {
  if (value == null) return '';
  if (col.type === 'checkbox') return value === true ? 'Sim' : '';
  if (col.type === 'status' || col.type === 'select') {
    return col.options?.find((o) => o.id === value)?.label ?? '';
  }
  return String(value);
}

function parseLooseNumber(text: string): number | null {
  let t = text.trim().replace(/\s+/g, '');
  if (!t) return null;
  // pt-BR "1.234,5" → 1234.5 ; plain "1234.5" stays
  if (/^-?[\d.]*,\d+$/.test(t)) t = t.replace(/\./g, '').replace(',', '.');
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

function parseLooseDate(text: string): string | null {
  const t = text.trim();
  const iso = t.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const br = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  const parts = iso ? [iso[1], iso[2], iso[3]] : br ? [br[3], br[2], br[1]] : null;
  if (!parts) return null;
  const [y, m, d] = parts.map(Number);
  // A date input shows nothing for 31/02: treat it as text that is not a date.
  if (m < 1 || m > 12 || d < 1 || d > new Date(y, m, 0).getDate()) return null;
  return `${parts[0]}-${parts[1].padStart(2, '0')}-${parts[2].padStart(2, '0')}`;
}

/**
 * Returns the column and rows after changing a column's type, converting each
 * cell so it keeps its meaning (option labels, numbers parsed from text, etc.).
 * `lost` counts non-empty cells that could not be converted and were cleared.
 */
export function convertDatabaseColumnType(
  data: DatabaseData,
  colId: string,
  nextType: DatabaseColumnType,
): { column: DatabaseColumn; rows: DatabaseRow[]; lost: number } | null {
  const col = data.columns.find((c) => c.id === colId);
  if (!col || col.type === nextType) return null;
  const isOptionType = (t: DatabaseColumnType) => t === 'status' || t === 'select';

  let options = col.options;
  if (isOptionType(nextType) && !isOptionType(col.type)) {
    // Build options from the existing values instead of unrelated defaults.
    const labels: string[] = [];
    for (const row of data.rows) {
      const text = databaseCellText(row.cells[colId] ?? null, col).trim();
      if (text && !labels.some((l) => l.toLowerCase() === text.toLowerCase())) labels.push(text);
    }
    // Reuse options the column still carries (same id/color) when labels match.
    const previous = col.options ?? [];
    options =
      labels.length > 0
        ? labels.slice(0, 40).map(
            (label, i) =>
              previous.find((o) => o.label.toLowerCase() === label.toLowerCase()) ?? {
                id: makePageItemId('opt'),
                label,
                color: DB_OPTION_COLOR_CYCLE[i % DB_OPTION_COLOR_CYCLE.length],
              },
          )
        : createDefaultDatabaseOptions(nextType as 'status' | 'select');
  }
  const column: DatabaseColumn = { ...col, type: nextType, ...(options ? { options } : {}) };

  let lost = 0;
  const rows = data.rows.map((row) => {
    const value = row.cells[colId] ?? null;
    let next: DatabaseCellValue;
    if (isOptionType(col.type) && isOptionType(nextType)) {
      next = value; // same option ids carry over (status ↔ select)
    } else {
      const text = databaseCellText(value, col);
      switch (nextType) {
        case 'checkbox':
          next =
            col.type === 'number'
              ? typeof value === 'number' && value !== 0
              : text.trim() !== '' && !/^(n[aã]o|no|false|0|-)$/i.test(text.trim());
          break;
        case 'number':
          next = col.type === 'checkbox' ? (value === true ? 1 : 0) : parseLooseNumber(text);
          if (next === null && text.trim() !== '') lost += 1;
          break;
        case 'date':
          next = parseLooseDate(text) ?? '';
          if (next === '' && text.trim() !== '') lost += 1;
          break;
        case 'status':
        case 'select': {
          const match = options?.find((o) => o.label.toLowerCase() === text.trim().toLowerCase());
          next = match ? match.id : '';
          if (!match && text.trim() !== '') lost += 1;
          break;
        }
        default:
          next = text;
      }
    }
    return { ...row, cells: { ...row.cells, [colId]: next } };
  });
  return { column, rows, lost };
}

export function parseDatabaseData(raw: string): DatabaseData {
  if (!raw || !raw.trim()) return createDefaultDatabaseData();
  try {
    const parsed = JSON.parse(raw) as Partial<DatabaseData>;
    if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.columns)) {
      return createDefaultDatabaseData();
    }

    const columns: DatabaseColumn[] = parsed.columns
      .filter((c): c is DatabaseColumn => Boolean(c && typeof c === 'object'))
      .map((c, idx) => {
        const type: DatabaseColumnType =
          idx === 0
            ? 'title'
            : VALID_DB_COL_TYPES.has(c.type) && c.type !== 'title'
              ? c.type
              : 'text';
        const options =
          (type === 'status' || type === 'select') && Array.isArray(c.options)
            ? c.options
                .filter((o): o is DatabaseOption => Boolean(o && typeof o === 'object'))
                .map((o, oi) => ({
                  id: typeof o.id === 'string' && o.id ? o.id : `opt_${oi}`,
                  label: typeof o.label === 'string' && o.label.trim() ? o.label.trim() : `Opção ${oi + 1}`,
                  color: VALID_DB_OPT_COLORS.has(o.color) ? o.color : 'slate',
                }))
            : type === 'status' || type === 'select'
              ? createDefaultDatabaseOptions(type)
              : undefined;
        const summary = c.summary && VALID_DB_SUMMARIES.has(c.summary) ? c.summary : 'none';
        return {
          id: typeof c.id === 'string' && c.id ? c.id : makePageItemId('col'),
          name: typeof c.name === 'string' && c.name.trim() ? c.name : idx === 0 ? 'Item' : `Coluna ${idx + 1}`,
          type,
          ...(typeof c.width === 'number' && c.width >= 80 ? { width: c.width } : {}),
          ...(options ? { options } : {}),
          summary,
        };
      });

    if (columns.length === 0) return createDefaultDatabaseData();

    const rows: DatabaseRow[] = Array.isArray(parsed.rows)
      ? parsed.rows
          .filter((r): r is DatabaseRow => Boolean(r && typeof r === 'object'))
          .map((r) => {
            const rawCells =
              r.cells && typeof r.cells === 'object'
                ? (r.cells as Record<string, unknown>)
                : {};
            const cells: Record<string, DatabaseCellValue> = {};
            for (const col of columns) {
              const v = rawCells[col.id];
              if (col.type === 'checkbox') {
                cells[col.id] = Boolean(v);
              } else if (col.type === 'number') {
                cells[col.id] =
                  typeof v === 'number' && Number.isFinite(v)
                    ? v
                    : typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v))
                      ? Number(v)
                      : null;
              } else {
                cells[col.id] = typeof v === 'string' ? v : v != null ? String(v) : '';
              }
            }
            return {
              id: typeof r.id === 'string' && r.id ? r.id : makePageItemId('row'),
              cells,
              ...(typeof r.linkedNoteId === 'string' && r.linkedNoteId
                ? { linkedNoteId: r.linkedNoteId }
                : {}),
              createdAt: typeof r.createdAt === 'number' ? r.createdAt : Date.now(),
            };
          })
      : [];

    return {
      columns,
      rows,
      activeView: parsed.activeView === 'board' ? 'board' : 'table',
      groupByColId: typeof parsed.groupByColId === 'string' ? parsed.groupByColId : undefined,
      sortColId: typeof parsed.sortColId === 'string' ? parsed.sortColId : null,
      sortDir: parsed.sortDir === 'desc' ? 'desc' : 'asc',
    };
  } catch {
    return createDefaultDatabaseData();
  }
}

export function formatDatabaseCellDisplay(col: DatabaseColumn, val: DatabaseCellValue): string {
  if (val === null || val === undefined) return '';
  if (col.type === 'checkbox') return val ? 'Sim' : 'Não';
  if ((col.type === 'status' || col.type === 'select') && typeof val === 'string') {
    const opt = col.options?.find((o) => o.id === val);
    return opt ? opt.label : val;
  }
  return String(val);
}

export function exportDatabaseToCsv(data: DatabaseData): string {
  const esc = (raw: string) => {
    if (/[",\r\n]/.test(raw)) {
      return `"${raw.replace(/"/g, '""')}"`;
    }
    return raw;
  };
  const header = data.columns.map((c) => esc(c.name)).join(',');
  const lines = data.rows.map((row) =>
    data.columns.map((c) => esc(formatDatabaseCellDisplay(c, row.cells[c.id] ?? ''))).join(','),
  );
  return [header, ...lines].join('\r\n');
}

/** Text of a CSV file: UTF-8, or the Windows encoding Excel still saves in. */
export function decodeCsvBytes(bytes: ArrayBuffer | Uint8Array): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('windows-1252').decode(bytes);
  }
}

/** The column separator, read from the header line: Excel in Portuguese writes ";". */
function detectCsvDelimiter(csvText: string): string {
  const counts: Record<string, number> = { ',': 0, ';': 0, '\t': 0 };
  let inQuotes = false;
  for (const ch of csvText) {
    if (ch === '"') inQuotes = !inQuotes;
    else if (!inQuotes && (ch === '\n' || ch === '\r')) {
      if (Object.values(counts).some(Boolean)) break;
    } else if (!inQuotes && ch in counts) counts[ch] += 1;
  }
  return Object.entries(counts).reduce((a, b) => (b[1] > a[1] ? b : a))[0];
}

function parseCsvRows(csvText: string, delimiter = ','): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < csvText.length; i += 1) {
    const ch = csvText[i];
    if (inQuotes) {
      if (ch === '"' && csvText[i + 1] === '"') {
        cur += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cur += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(cur);
      cur = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && csvText[i + 1] === '\n') i += 1;
      row.push(cur);
      if (row.some((cell) => cell.trim() !== '')) rows.push(row);
      row = [];
      cur = '';
    } else {
      cur += ch;
    }
  }
  row.push(cur);
  if (row.some((cell) => cell.trim() !== '')) rows.push(row);
  return rows;
}

/** The table in a CSV file, or null when the file has nothing in it. */
export function importCsvIntoDatabase(csvText: string): DatabaseData | null {
  const text = csvText.replace(/^\uFEFF/, '');
  const matrix = parseCsvRows(text, detectCsvDelimiter(text));
  if (matrix.length === 0) return null;
  const headerRow = matrix[0];
  const bodyRows = matrix.slice(1);
  const columns: DatabaseColumn[] = headerRow.map((rawName, idx) => {
    const name = rawName.trim() || (idx === 0 ? 'Item' : `Coluna ${idx + 1}`);
    if (idx === 0) return { id: makePageItemId('col'), name, type: 'title', summary: 'count' };
    const sample = bodyRows.map((r) => (r[idx] ?? '').trim()).filter(Boolean);
    const allNumbers =
      sample.length > 0 &&
      sample.every((v) => /^-?(?:\d+(?:[.,]\d+)?|\d{1,3}(?:\.\d{3})+,\d+)$/.test(v)) &&
      // "01310" is a postal code and 16 digits a card or barcode: as numbers they would lose digits.
      !sample.some((v) => /^-?0\d/.test(v) || v.replace(/\D/g, '').length > 15);
    const allDates = sample.length > 0 && sample.every((v) => parseLooseDate(v) !== null);
    const allBool =
      sample.length > 0 &&
      sample.every((v) => /^(true|false|sim|não|nao|1|0|x)$/i.test(v));
    const type: DatabaseColumnType = allDates
      ? 'date'
      : allNumbers
        ? 'number'
        : allBool
          ? 'checkbox'
          : 'text';
    return {
      id: makePageItemId('col'),
      name,
      type,
      summary: type === 'number' ? 'sum' : type === 'checkbox' ? 'checked' : 'none',
    };
  });

  const now = Date.now();
  const rows: DatabaseRow[] = bodyRows.map((rawCells, rIdx) => {
    const cells: Record<string, DatabaseCellValue> = {};
    columns.forEach((col, cIdx) => {
      const val = (rawCells[cIdx] ?? '').trim();
      if (col.type === 'number') {
        cells[col.id] = parseLooseNumber(val);
      } else if (col.type === 'date') {
        cells[col.id] = parseLooseDate(val) ?? '';
      } else if (col.type === 'checkbox') {
        cells[col.id] = /^(true|sim|1|x)$/i.test(val);
      } else {
        cells[col.id] = val;
      }
    });
    return {
      id: makePageItemId('row'),
      cells,
      createdAt: now + rIdx,
    };
  });

  return {
    columns,
    rows,
    activeView: 'table',
    sortColId: null,
    sortDir: 'asc',
  };
}

/* ─────────────────────────── Factories & Excerpts ─────────────────────────── */

export function createDefaultPageContent(pageType: PageType): string {
  switch (pageType) {
    case 'database':
      return JSON.stringify(createDefaultDatabaseData());
    case 'flashcards':
      return JSON.stringify(createDefaultFlashcardsData());
    case 'agenda':
      return JSON.stringify({ events: [] } satisfies AgendaData);
    case 'kanban':
      return JSON.stringify(createDefaultKanbanData());
    case 'matrix':
      return JSON.stringify({ items: [] } satisfies MatrixData);
    case 'checklist':
      return JSON.stringify(createDefaultChecklistData());
    case 'routine':
      return JSON.stringify(createDefaultRoutineData());
    case 'book':
      return JSON.stringify(createDefaultBookData());
    case 'calendar':
      return serializeCalendarData(createDefaultCalendarData());
    case 'finances':
      return serializeFinancesData(createDefaultFinancesData());
    case 'events':
      return serializeEventsData(createDefaultEventsData('wedding'));
    case 'library':
      return JSON.stringify({ version: 1, refs: [] });
    case 'stream':
      return JSON.stringify(createDefaultStreamData());
    case 'canvas':
      return JSON.stringify(createDefaultCanvasData());
    case 'note':
    default:
      return '';
  }
}

export function getNoteExcerpt(note: Note, maxLen = 88): string {
  const pageType = getNotePageType(note);
  if (pageType === 'note') {
    return getPlainExcerpt(note.content, maxLen);
  }

  if (pageType === 'flashcards') {
    const deck = parseFlashcardsData(note.content);
    if (deck.cards.length === 0) return 'Deck vazio · sincroniza cartões da pasta';
    const due = deck.cards.filter((c) => isCardDue(c.srs)).length;
    const totalLabel = `${deck.cards.length} ${deck.cards.length === 1 ? 'cartão' : 'cartões'}`;
    return due > 0 ? `${due} para revisar · ${totalLabel}` : `${totalLabel} · em dia`;
  }

  if (pageType === 'database') {
    const data = parseDatabaseData(note.content);
    const rowLabel = `${data.rows.length} ${data.rows.length === 1 ? 'registro' : 'registros'}`;
    const colLabel = `${data.columns.length} ${data.columns.length === 1 ? 'coluna' : 'colunas'}`;
    return `${rowLabel} · ${colLabel}`;
  }

  if (pageType === 'book') {
    return getBookExcerpt(parseBookData(note.content));
  }

  if (pageType === 'calendar') {
    return getCalendarExcerpt(note.content);
  }

  if (pageType === 'finances') {
    return getFinancesExcerpt(note.content);
  }

  if (pageType === 'events') {
    return getEventsExcerpt(note.content);
  }

  if (pageType === 'library') {
    return '';
  }

  if (pageType === 'agenda') {
    const data = parseAgendaData(note.content);
    if (data.events.length === 0) return 'Agenda vazia';
    const today = getTodayIso();
    const todayCount = data.events.filter((e) => e.date === today && !e.done).length;
    const totalLabel = `${data.events.length} ${data.events.length === 1 ? 'evento' : 'eventos'}`;
    return todayCount > 0 ? `${totalLabel} · ${todayCount} hoje` : totalLabel;
  }

  if (pageType === 'kanban') {
    const data = parseKanbanData(note.content);
    const totalCards = data.columns.reduce((sum, col) => sum + col.cards.length, 0);
    return `${data.columns.length} ${data.columns.length === 1 ? 'coluna' : 'colunas'} · ${totalCards} ${
      totalCards === 1 ? 'cartão' : 'cartões'
    }`;
  }

  if (pageType === 'matrix') {
    const data = parseMatrixData(note.content);
    if (data.items.length === 0) return 'Matriz vazia';
    const urgent = data.items.filter((i) => i.quadrant === 'do' && !i.done).length;
    return urgent > 0
      ? `${urgent} fazer agora · ${data.items.length} ${data.items.length === 1 ? 'tarefa' : 'tarefas'}`
      : `${data.items.length} ${data.items.length === 1 ? 'tarefa' : 'tarefas'}`;
  }

  if (pageType === 'checklist') {
    const data = parseChecklistData(note.content);
    const all = data.sections.flatMap((s) => s.items);
    if (all.length === 0) return 'Checklist vazia';
    const done = all.filter((i) => i.done).length;
    const pct = Math.round((done / all.length) * 100);
    return `${done}/${all.length} concluídas (${pct}%)`;
  }

  if (pageType === 'routine') {
    const data = parseRoutineData(note.content);
    if (data.habits.length === 0 && data.splits.length === 0) {
      return 'Rotina vazia';
    }
    const today = getTodayIso();
    const todayDow = new Date().getDay() as WeekdayIndex;
    const todayHabits = data.habits.filter(
      (h) => h.days.length === 0 || h.days.includes(todayDow),
    );
    const doneSet = new Set(data.habitLogs[today] ?? []);
    const doneToday = todayHabits.filter((h) => doneSet.has(h.id)).length;
    const splitsLabel = `${data.splits.length} ${data.splits.length === 1 ? 'ficha' : 'fichas'}`;
    if (todayHabits.length === 0) return splitsLabel;
    return `${doneToday}/${todayHabits.length} hoje · ${splitsLabel}`;
  }

  if (pageType === 'stream') {
    const data = parseStreamData(note.content);
    if (data.messages.length === 0) return 'Feed vazio';
    const last = data.messages[data.messages.length - 1];
    const ch = data.channels.find((c) => c.id === last.channelId);
    const snippet = last.text.replace(/\s+/g, ' ').trim();
    const prefix = ch ? `#${ch.name}: ` : '';
    const full = `${prefix}${snippet || '[imagem]'}`;
    return full.length <= maxLen ? full : `${full.slice(0, maxLen).trimEnd()}…`;
  }

  if (pageType === 'canvas') {
    const data = parseCanvasData(note.content);
    const itemsLabel = `${data.items.length} ${data.items.length === 1 ? 'item' : 'itens'}`;
    if (data.edges.length > 0) {
      return `${itemsLabel} · ${data.edges.length} ${
        data.edges.length === 1 ? 'conexão' : 'conexões'
      }`;
    }
    return `${itemsLabel} no quadro`;
  }

  return '';
}

/**
 * Removes inline style markup ({cor:azul}…{/cor}, **, ==[verde], ++…) so search
 * matches what the reader sees: searching "azul" no longer hits every blue word,
 * a phrase spanning a colored word still matches, and snippets show no codes.
 */
export function stripInlineFormatting(text: string): string {
  return text
    .replace(/\{(?:cor|color|size|font):[^}\n]*\}|\{\/(?:cor|color|size|font)\}/gi, '')
    .replace(/\{\/?(?:sup|sub|kbd|caps)\}/gi, '')
    .replace(/(==|\+\+)\[[a-z]+\]/gi, '$1')
    // Only paired markers on one line, so 'C++' or 'a || b' stay searchable.
    .replace(/(\*\*|__|~~|==|\+\+|!!|\|\|)(?=\S)([^\n]*?\S)\1/g, '$2');
}

export function getNoteSearchableText(note: Note): string {
  const pageType = getNotePageType(note);
  if (pageType === 'note') return stripInlineFormatting(note.content);
  if (pageType === 'flashcards') {
    const deck = parseFlashcardsData(note.content);
    return deck.cards
      .map((c) => `${c.front} ${c.back} ${c.tag ?? ''}`)
      .join('\n');
  }

  if (pageType === 'database') {
    const data = parseDatabaseData(note.content);
    const colNames = data.columns.map((c) => c.name).join(' ');
    const cellLines = data.rows
      .map((r) =>
        data.columns.map((c) => formatDatabaseCellDisplay(c, r.cells[c.id] ?? '')).join(' '),
      )
      .join('\n');
    return `${colNames}\n${cellLines}`;
  }
  if (pageType === 'book') return getBookSearchText(parseBookData(note.content));
  if (pageType === 'calendar') return getCalendarSearchText(note.content);
  if (pageType === 'finances') return getFinancesSearchText(note.content);
  if (pageType === 'events') return getEventsSearchText(note.content);
  if (pageType === 'library') return '';

  if (pageType === 'agenda') {
    const data = parseAgendaData(note.content);
    return data.events
      .map((e) => `${e.date} ${e.startTime} ${e.title} ${e.notes ?? ''} ${e.tag}`)
      .join('\n');
  }

  if (pageType === 'kanban') {
    const data = parseKanbanData(note.content);
    return data.columns
      .map(
        (c) =>
          `${c.title}\n` +
          c.cards
            .map((k) => `${k.title} ${k.description ?? ''} ${k.tag ?? ''}`)
            .join('\n'),
      )
      .join('\n');
  }

  if (pageType === 'matrix') {
    return parseMatrixData(note.content)
      .items.map((i) => i.text)
      .join('\n');
  }

  if (pageType === 'checklist') {
    const data = parseChecklistData(note.content);
    return data.sections
      .map((s) => `${s.title}\n${s.items.map((i) => i.text).join('\n')}`)
      .join('\n');
  }

  if (pageType === 'routine') {
    const data = parseRoutineData(note.content);
    return [
      data.habits.map((h) => `${h.pillar} ${h.title} ${h.time ?? ''}`).join('\n'),
      data.splits
        .map(
          (sp) =>
            `${sp.name}\n${sp.exercises
              .map((ex) => `${ex.name} ${ex.muscle ?? ''} ${ex.notes ?? ''}`)
              .join('\n')}`,
        )
        .join('\n'),
      data.workoutLogs.map((l) => `${l.date} ${l.splitName}`).join('\n'),
    ].join('\n');
  }

  if (pageType === 'stream') {
    const data = parseStreamData(note.content);
    return [
      data.folders.map((f) => f.name).join(' '),
      data.categories.map((c) => c.name).join(' '),
      data.channels.map((c) => `#${c.name}`).join(' '),
      data.messages.map((m) => m.text).join('\n'),
    ].join('\n');
  }

  if (pageType === 'canvas') {
    const data = parseCanvasData(note.content);
    return data.items
      .map(
        (i) =>
          `${i.title} ${i.body} ${i.items?.map((r) => r.text).join(' ') ?? ''}`,
      )
      .join('\n');
  }

  return '';
}

export function exportPageToMarkdown(note: Note): string {
  const pageType = getNotePageType(note);
  if (pageType === 'note') {
    return note.content;
  }

  if (pageType === 'flashcards') {
    const deck = parseFlashcardsData(note.content);
    if (deck.cards.length === 0) return '_Deck sem cartões manuais._';
    return deck.cards
      .map(
        (c, idx) =>
          `### Cartão ${idx + 1}${c.tag ? ` (${c.tag})` : ''}\n\n**Frente:** ${c.front}\n\n**Verso:** ${c.back}`,
      )
      .join('\n\n');
  }

  if (pageType === 'database') {
    const data = parseDatabaseData(note.content);
    if (data.columns.length === 0) return '_Base vazia._';
    const escMd = (s: string) => s.replace(/[\\|]/g, '\\$&').replace(/\r?\n/g, ' ');
    const head = `| ${data.columns.map((c) => escMd(c.name)).join(' | ')} |`;
    const sep = `| ${data.columns.map((c) => (c.type === 'number' ? '---:' : '---')).join(' | ')} |`;
    const body = data.rows.map(
      (r) =>
        `| ${data.columns
          .map((c) => escMd(formatDatabaseCellDisplay(c, r.cells[c.id] ?? '')))
          .join(' | ')} |`,
    );
    return [head, sep, ...body].join('\n');
  }

  if (pageType === 'book') {
    return exportBookToMarkdown(parseBookData(note.content));
  }

  if (pageType === 'calendar') {
    return exportCalendarToMarkdown(note.content);
  }

  if (pageType === 'finances') {
    return exportFinancesToMarkdown(note.content);
  }

  if (pageType === 'events') {
    return exportEventToMarkdown(parseEventsData(note.content), note.title);
  }

  if (pageType === 'library') {
    return '';
  }

  if (pageType === 'agenda') {
    const data = parseAgendaData(note.content);
    if (data.events.length === 0) return '_Agenda vazia._';
    return [...data.events]
      .sort((a, b) => `${a.date} ${a.startTime}`.localeCompare(`${b.date} ${b.startTime}`))
      .map(
        (e) =>
          `- [${e.done ? 'x' : ' '}] **${e.date} ${e.startTime}${
            e.endTime ? `–${e.endTime}` : ''
          }** (${e.tag}) — ${e.title}${e.notes ? `\n  ${e.notes}` : ''}`,
      )
      .join('\n');
  }

  if (pageType === 'kanban') {
    const data = parseKanbanData(note.content);
    return data.columns
      .map(
        (col) =>
          `## ${col.title}\n\n${
            col.cards.length === 0
              ? '_Sem cartões._'
              : col.cards
                  .map(
                    (c) =>
                      `- **${c.title}** [${c.priority}]${
                        c.tag ? ` #${c.tag}` : ''
                      }${c.dueDate ? ` (${c.dueDate})` : ''}${
                        c.description ? `\n  ${c.description}` : ''
                      }`,
                  )
                  .join('\n')
          }`,
      )
      .join('\n\n');
  }

  if (pageType === 'matrix') {
    const data = parseMatrixData(note.content);
    const quads: { id: MatrixQuadrant; label: string }[] = [
      { id: 'do', label: 'Fazer agora (Urgente + Importante)' },
      { id: 'schedule', label: 'Agendar (Importante)' },
      { id: 'delegate', label: 'Delegar (Urgente)' },
      { id: 'eliminate', label: 'Eliminar / Depois' },
    ];
    return quads
      .map((q) => {
        const list = data.items.filter((i) => i.quadrant === q.id);
        return `## ${q.label}\n\n${
          list.length === 0
            ? '_Vazio._'
            : list.map((i) => `- [${i.done ? 'x' : ' '}] ${i.text}`).join('\n')
        }`;
      })
      .join('\n\n');
  }

  if (pageType === 'checklist') {
    const data = parseChecklistData(note.content);
    return data.sections
      .map(
        (s) =>
          `## ${s.title}\n\n${
            s.items.length === 0
              ? '_Sem itens._'
              : s.items
                  .map(
                    (it) =>
                      `${it.indent === 1 ? '  ' : ''}- [${it.done ? 'x' : ' '}] ${it.text}`,
                  )
                  .join('\n')
          }`,
      )
      .join('\n\n');
  }

  if (pageType === 'routine') {
    const data = parseRoutineData(note.content);
    const pillarBlocks = ROUTINE_PILLARS.map((pillar) => {
      const list = data.habits.filter((h) => h.pillar === pillar.id);
      if (list.length === 0) return '';
      return `## Rotina — ${pillar.label}\n\n${list
        .map(
          (h) =>
            `- ${h.title}${h.time ? ` (${h.time})` : ''}${
              h.durationMin ? ` · ${h.durationMin} min` : ''
            }`,
        )
        .join('\n')}`;
    }).filter(Boolean);

    const splitBlocks = data.splits.map(
      (sp) =>
        `## ${sp.name}\n\n${
          sp.exercises.length === 0
            ? '_Sem exercícios._'
            : sp.exercises
                .map(
                  (ex) =>
                    `- **${ex.name}**${ex.muscle ? ` (${ex.muscle})` : ''}: ${ex.sets
                      .map((s) => `${s.weight || '0'}kg×${s.reps || '0'}`)
                      .join(', ')}${ex.notes ? ` — _${ex.notes}_` : ''}`,
                )
                .join('\n')
        }`,
    );

    const logBlock =
      data.workoutLogs.length > 0
        ? `## Treinos registrados\n\n${data.workoutLogs
            .slice(0, 15)
            .map((l) => {
              if (l.mode === 'checkin') {
                return `- **${l.date}** — ${l.splitName} (Check-in${l.notes ? ` · ${l.notes}` : ''})`;
              }
              const dur = l.durationMin ? ` · ${l.durationMin} min` : '';
              return `- **${l.date}** — ${l.splitName} (${l.completedSets}/${l.totalSets} séries · ${l.totalVolumeKg} kg${dur})`;
            })
            .join('\n')}`
        : '';

    return [...pillarBlocks, ...splitBlocks, logBlock].filter(Boolean).join('\n\n');
  }

  if (pageType === 'stream') {
    const data = parseStreamData(note.content);
    const folderMap = new Map(data.folders.map((f) => [f.id, f]));
    const catMap = new Map(data.categories.map((c) => [c.id, c]));
    return data.channels
      .map((ch) => {
        const msgs = data.messages.filter((m) => m.channelId === ch.id);
        const cat = ch.categoryId ? catMap.get(ch.categoryId) : undefined;
        const folderId = cat ? cat.folderId : ch.folderId;
        const folder = folderId ? folderMap.get(folderId) : undefined;
        const pathParts = [folder?.name, cat?.name].filter(Boolean);
        const heading =
          pathParts.length > 0 ? `## ${pathParts.join(' / ')} / #${ch.name}` : `## #${ch.name}`;
        return `${heading}\n\n${
          msgs.length === 0
            ? '_Sem mensagens._'
            : msgs
                .map((m) => {
                  const dt = new Date(m.createdAt).toLocaleString('pt-BR');
                  return `- **${dt}**: ${m.text}`;
                })
                .join('\n')
        }`;
      })
      .join('\n\n');
  }

  if (pageType === 'canvas') {
    const data = parseCanvasData(note.content);
    if (data.items.length === 0) return '_Quadro vazio._';
    return data.items
      .map((it) => {
        const header = `### ${it.title.trim() || it.kind.toUpperCase()}`;
        if (it.kind === 'checklist' && it.items) {
          return `${header}\n${it.items
            .map((r) => `- [${r.done ? 'x' : ' '}] ${r.text}`)
            .join('\n')}`;
        }
        if (it.kind === 'image' && it.imageUrl) {
          return `${header}\n![${it.title.trim() || 'Imagem'}](${it.imageUrl})`;
        }
        return `${header}\n${it.body}`;
      })
      .join('\n\n');
  }

  return note.content;
}

/**
 * Counts today's remaining unchecked Agenda, Routine, Matrix ('do'), and priority Checklist items.
 */
export function countMyDayPendingItems(notes: Note[], unlockedIds: Set<string>): number {
  const todayIso = getTodayIso();
  const parts = todayIso.split('-').map((n) => Number.parseInt(n, 10));
  const todayDow = new Date(parts[0] || 2026, (parts[1] || 1) - 1, parts[2] || 1).getDay() as WeekdayIndex;
  let pending = 0;

  for (const n of notes) {
    if (n.archived || n.trashedAt) continue;
    if (n.lock && !unlockedIds.has(n.id)) continue;
    const pType = getNotePageType(n);

    if (pType === 'agenda') {
      const ag = parseAgendaData(n.content);
      pending += ag.events.filter((e) => e.date === todayIso && !e.done).length;
    } else if (pType === 'routine') {
      const rt = parseRoutineData(n.content);
      const doneSet = new Set(rt.habitLogs[todayIso] ?? []);
      for (const h of rt.habits) {
        if ((h.days.length === 0 || h.days.includes(todayDow)) && !doneSet.has(h.id)) {
          pending += 1;
        }
      }
    } else if (pType === 'matrix') {
      const mx = parseMatrixData(n.content);
      pending += mx.items.filter((it) => it.quadrant === 'do' && !it.done).length;
    } else if (pType === 'checklist') {
      const chk = parseChecklistData(n.content);
      for (const sec of chk.sections) {
        pending += sec.items.filter((it) => it.priority && !it.done).length;
      }
    }
  }

  // Calendar pages: tasks due today or overdue (last 30 days) that are still open.
  pending += collectCalendarPageItems(notes, unlockedIds, calAddDays(todayIso, -30), todayIso).filter(
    (it) => it.kind === 'task' && !it.done,
  ).length;

  // Due study flashcards across readable decks and inline study notes
  pending += collectWorkspaceStudyCards(notes, unlockedIds).filter((c) => isCardDue(c.srs)).length;

  // Unpaid bills/subscriptions due today or overdue in the current month
  pending += countTodayUnpaidFinances(notes, unlockedIds, todayIso);

  return pending;
}
