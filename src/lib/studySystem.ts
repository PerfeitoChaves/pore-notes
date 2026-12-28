import { randomToken } from './randomId.ts';
import type { Note, WorkspaceFolder } from '../types/note';
import {
  currentRetrievability,
  scheduleAllGrades,
  scheduleCard,
  studyDaysBetween,
  type FsrsCardState,
  type FsrsGrade,
} from './fsrs.ts';

export { dueAtForInterval, startOfStudyDay } from './fsrs.ts';

export type FlashcardGrade = FsrsGrade;

/** Scheduling state of a card (FSRS; cards last graded by SM-2 still carry `ease`). */
export type SrsScheduleState = FsrsCardState;

export interface ManualFlashcard {
  id: string;
  front: string;
  back: string;
  tag?: string;
  createdAt: number;
  srs?: SrsScheduleState;
}

export interface FlashcardsDeckData {
  cards: ManualFlashcard[];
  includeFolderNotes?: boolean;
}

export interface StudyReviewCard {
  key: string;
  source: 'deck' | 'inline-qa' | 'inline-cloze';
  noteId: string;
  noteTitle: string;
  folderId: string | null;
  cardId: string;
  front: string;
  back: string;
  tag?: string;
  srs?: SrsScheduleState;
}

export interface StudySessionLog {
  id: string;
  date: string;
  startedAt: number;
  durationMin: number;
  subject: string;
  folderId?: string | null;
  noteId?: string | null;
  mode: 'pomodoro' | 'stopwatch';
}

const INLINE_SRS_KEY = 'pore.study.inlineSrs.v1';
const STUDY_SESSIONS_KEY = 'pore.study.sessions.v1';
const STUDY_GOAL_KEY = 'pore.study.dailyGoalMin.v1';
const STUDY_REVIEW_DAYS_KEY = 'pore.study.reviewDays.v1';
const STUDY_GOAL_AT_KEY = 'pore.study.dailyGoalAt.v1';
const MAX_STUDY_SESSIONS = 500;
const MAX_REVIEW_DAYS = 400;
export const STUDY_UPDATED_EVENT = 'pore-study-updated';

/** Cards in (re)learning may be shown this early when nothing else is left in the session. */
export const LEARN_AHEAD_MS = 20 * 60_000;

/**
 * `data`: progress changed here (Drive sync should push it). `sync`: progress arrived from
 * Drive. `prefs`: a device-only setting changed.
 */
export type StudyUpdateSource = 'data' | 'sync' | 'prefs';

function emitStudyUpdated(source: StudyUpdateSource = 'data'): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(STUDY_UPDATED_EVENT, { detail: { source } }));
  }
}

export function getLocalIsoDate(ts = Date.now()): string {
  const d = new Date(ts);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function hashTextShort(raw: string): string {
  let h = 2166136261;
  for (let i = 0; i < raw.length; i += 1) {
    h ^= raw.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

/* ─────────────────────────── Spaced Repetition Scheduling (FSRS) ─────────────────────────── */

export function computeNextSrsSchedule(
  prev: SrsScheduleState | undefined,
  grade: FlashcardGrade,
  nowMs = Date.now(),
): SrsScheduleState {
  return scheduleCard(prev, grade, nowMs);
}

function formatIntervalLabel(state: SrsScheduleState, nowMs: number): string {
  if (state.intervalDays <= 0) {
    const mins = Math.max(1, Math.round((state.dueAt - nowMs) / 60_000));
    return mins >= 60 ? `${Math.round(mins / 60)}h` : `${mins}m`;
  }
  if (state.intervalDays >= 365) {
    return `${(state.intervalDays / 365).toFixed(1).replace('.', ',')}a`;
  }
  if (state.intervalDays >= 30) {
    return `${Math.round(state.intervalDays / 30)}mês`;
  }
  return `${state.intervalDays}d`;
}

export function previewGradeIntervals(
  prev: SrsScheduleState | undefined,
  nowMs = Date.now(),
): Record<FlashcardGrade, string> {
  const next = scheduleAllGrades(prev, nowMs);
  return {
    again: formatIntervalLabel(next.again, nowMs),
    hard: formatIntervalLabel(next.hard, nowMs),
    good: formatIntervalLabel(next.good, nowMs),
    easy: formatIntervalLabel(next.easy, nowMs),
  };
}

export function isCardDue(srs: SrsScheduleState | undefined, nowMs = Date.now()): boolean {
  if (!srs) return true;
  return srs.dueAt <= nowMs;
}

/** Card in (re)learning: answered "again" and waiting for its short step. */
function isLearning(srs: SrsScheduleState | undefined): boolean {
  return Boolean(srs && srs.intervalDays <= 0);
}

/**
 * Review order for a session: cards being relearned first, then due reviews (most
 * overdue first), then new cards in their original order. When nothing is due, cards
 * in learning that come due within LEARN_AHEAD_MS are shown early so a session can
 * finish instead of leaving "again" cards behind.
 */
export function buildReviewQueue<T extends { srs?: SrsScheduleState }>(
  cards: T[],
  nowMs = Date.now(),
): T[] {
  const learning: T[] = [];
  const reviews: T[] = [];
  const fresh: T[] = [];
  for (const c of cards) {
    if (!c.srs) fresh.push(c);
    else if (c.srs.dueAt <= nowMs) (isLearning(c.srs) ? learning : reviews).push(c);
  }
  const byDue = (a: T, b: T) => (a.srs?.dueAt ?? 0) - (b.srs?.dueAt ?? 0);
  const queue = [...learning.sort(byDue), ...reviews.sort(byDue), ...fresh];
  if (queue.length > 0) return queue;
  return cards
    .filter((c) => isLearning(c.srs) && (c.srs?.dueAt ?? 0) <= nowMs + LEARN_AHEAD_MS)
    .sort(byDue);
}

export function getCardMaturity(srs: SrsScheduleState | undefined): 'new' | 'learning' | 'mature' {
  if (!srs || srs.reps === 0) return 'new';
  if (srs.intervalDays >= 14) return 'mature';
  return 'learning';
}

/* ─────────────────────────── Inline SRS Persistence & Extraction ─────────────────────────── */

export function readInlineSrsStore(): Record<string, SrsScheduleState> {
  try {
    return normalizeInlineStore(JSON.parse(localStorage.getItem(INLINE_SRS_KEY) ?? 'null'));
  } catch {
    return {};
  }
}

function normalizeInlineStore(raw: unknown): Record<string, SrsScheduleState> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: Record<string, SrsScheduleState> = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    const srs = normalizeSrsState(value);
    if (srs) out[key] = srs;
  }
  return out;
}

export function saveInlineCardGrade(cardKey: string, grade: FlashcardGrade): SrsScheduleState {
  const store = readInlineSrsStore();
  const next = computeNextSrsSchedule(store[cardKey], grade);
  store[cardKey] = next;
  try {
    localStorage.setItem(INLINE_SRS_KEY, JSON.stringify(store));
  } catch {
    // ignore quota issues
  }
  recordStudyReviewActivity();
  emitStudyUpdated();
  return next;
}

export function recordStudyReviewActivity(): void {
  try {
    const today = getLocalIsoDate();
    const raw = localStorage.getItem(STUDY_REVIEW_DAYS_KEY);
    const days = normalizeReviewDays(raw ? (JSON.parse(raw) as unknown) : []);
    if (!days.includes(today)) {
      const next = [...days, today].sort().slice(-MAX_REVIEW_DAYS);
      localStorage.setItem(STUDY_REVIEW_DAYS_KEY, JSON.stringify(next));
      emitStudyUpdated();
    }
  } catch {
    // ignore
  }
}

/**
 * Extracts study flashcards directly from a Markdown note:
 *  1) Q&A lines: `Pergunta >> Resposta` (outside code fences)
 *  2) Cloze deletion lines: any line containing `||resposta oculta||`
 */
export function extractInlineFlashcardsFromNote(
  note: Note,
  inlineStore?: Record<string, SrsScheduleState>,
): StudyReviewCard[] {
  if (!note.content || !note.content.trim()) return [];
  const store = inlineStore ?? readInlineSrsStore();
  const cards: StudyReviewCard[] = [];
  const lines = note.content.replace(/\r\n/g, '\n').split('\n');
  const noteTitle = note.title.trim() || 'Sem título';
  // Two identical questions in one note must not share a schedule (or a React key):
  // the first keeps the original key — so saved progress stays — later ones get #2, #3…
  const usedKeys = new Map<string, number>();
  const uniqueKey = (base: string) => {
    const seen = usedKeys.get(base) ?? 0;
    usedKeys.set(base, seen + 1);
    return seen === 0 ? base : `${base}#${seen + 1}`;
  };

  let inFence = false;
  for (let i = 0; i < lines.length; i += 1) {
    const rawLine = lines[i];
    if (/^\s*```/.test(rawLine)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;

    const cleaned = rawLine
      .replace(/^\s*(?:[-*+]|\d+\.)\s+(?:\[[ xX]\]\s+)?/, '')
      .trim();
    // Skip callouts and Markdown table rows (`| a || b |` is an empty cell, not a cloze).
    if (!cleaned || cleaned.startsWith(':::') || cleaned.startsWith('|')) continue;

    // 1. Q&A syntax: Front >> Back
    const qaIdx = cleaned.indexOf(' >> ');
    if (qaIdx > 0) {
      const front = cleaned.slice(0, qaIdx).trim();
      const back = cleaned.slice(qaIdx + 4).trim();
      if (front && back) {
        const key = uniqueKey(`inline:${note.id}:qa:${hashTextShort(front)}`);
        cards.push({
          key,
          source: 'inline-qa',
          noteId: note.id,
          noteTitle,
          folderId: note.folderId ?? null,
          cardId: key,
          front,
          back,
          srs: store[key],
        });
        continue;
      }
    }

    // 2. Cloze syntax: Sentence with ||hidden term||
    if (/\|\|([^|\n]+)\|\|/.test(cleaned)) {
      const answers: string[] = [];
      const maskedFront = cleaned.replace(/\|\|([^|\n]+)\|\|/g, (_m, ans: string) => {
        answers.push(ans.trim());
        return '**[ … ]**';
      });
      const revealedBack = cleaned.replace(/\|\|([^|\n]+)\|\|/g, (_m, ans: string) => {
        return `**${ans.trim()}**`;
      });
      if (answers.length > 0) {
        const key = uniqueKey(`inline:${note.id}:cloze:${hashTextShort(maskedFront)}`);
        cards.push({
          key,
          source: 'inline-cloze',
          noteId: note.id,
          noteTitle,
          folderId: note.folderId ?? null,
          cardId: key,
          front: maskedFront,
          back: `${answers.join(' · ')}\n\n> ${revealedBack}`,
          srs: store[key],
        });
      }
    }
  }

  return cards;
}

/* ─────────────────────────── Deck JSON Parser & Workspace Collector ─────────────────────────── */

export function createDefaultFlashcardsData(): FlashcardsDeckData {
  const now = Date.now();
  return {
    includeFolderNotes: true,
    cards: [
      {
        id: `fc_${now}_1`,
        front: 'Qual a diferença entre **Revisão Ativa** e releitura passiva?',
        back: 'Na **Revisão Ativa** (*Active Recall*), você força o cérebro a recuperar a resposta da memória antes de olhar o material — fortalecendo a retenção de longo prazo.',
        tag: 'Método',
        createdAt: now - 2000,
      },
      {
        id: `fc_${now}_2`,
        front: 'Qual a complexidade de tempo da **Busca Binária** em um vetor ordenado de tamanho $n$?',
        back: '$$T(n) = O(\\log_2 n)$$\nA cada passo o espaço de busca é dividido pela metade.',
        tag: 'Algoritmos',
        createdAt: now - 1000,
      },
    ],
  };
}

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** Validates a stored schedule (deck JSON, inline store or Drive copy); keeps FSRS and SM-2 fields. */
export function normalizeSrsState(raw: unknown): SrsScheduleState | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>;
  if (!finite(r.dueAt) || !finite(r.reps)) return undefined;
  const out: SrsScheduleState = {
    reps: Math.max(0, Math.round(r.reps)),
    intervalDays: finite(r.intervalDays) ? Math.max(0, Math.round(r.intervalDays)) : 0,
    lapses: finite(r.lapses) ? Math.max(0, Math.round(r.lapses)) : 0,
    dueAt: r.dueAt,
  };
  if (finite(r.lastReviewedAt)) out.lastReviewedAt = r.lastReviewedAt;
  if (finite(r.stability) && r.stability > 0) out.stability = r.stability;
  if (finite(r.difficulty)) out.difficulty = Math.min(10, Math.max(1, r.difficulty));
  if (r.phase === 'learning' || r.phase === 'review' || r.phase === 'relearning') out.phase = r.phase;
  if (finite(r.step)) out.step = Math.max(0, Math.round(r.step));
  if (finite(r.ease)) out.ease = Math.max(1.3, r.ease);
  return out;
}

export function parseFlashcardsData(raw: string): FlashcardsDeckData {
  if (!raw || !raw.trim()) return createDefaultFlashcardsData();
  try {
    const parsed = JSON.parse(raw) as Partial<FlashcardsDeckData>;
    if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.cards)) {
      return createDefaultFlashcardsData();
    }
    const cards: ManualFlashcard[] = parsed.cards
      .filter((c): c is ManualFlashcard => Boolean(c && typeof c === 'object'))
      .map((c, idx) => {
        const srs = normalizeSrsState(c.srs);
        return {
          id: typeof c.id === 'string' && c.id ? c.id : `fc_${Date.now()}_${idx}`,
          front: typeof c.front === 'string' ? c.front : '',
          back: typeof c.back === 'string' ? c.back : '',
          ...(typeof c.tag === 'string' && c.tag.trim() ? { tag: c.tag.trim() } : {}),
          createdAt: typeof c.createdAt === 'number' ? c.createdAt : Date.now(),
          ...(srs ? { srs } : {}),
        };
      });

    return {
      cards,
      includeFolderNotes: parsed.includeFolderNotes !== false,
    };
  } catch {
    return createDefaultFlashcardsData();
  }
}

export function getSubtreeFolderIds(
  rootFolderId: string,
  allFolders: WorkspaceFolder[],
): Set<string> {
  const result = new Set<string>([rootFolderId]);
  let added = true;
  while (added) {
    added = false;
    for (const f of allFolders) {
      if (!f.archived && f.parentId && result.has(f.parentId) && !result.has(f.id)) {
        result.add(f.id);
        added = true;
      }
    }
  }
  return result;
}

export function collectWorkspaceStudyCards(
  notes: Note[],
  unlockedIds: Set<string>,
  options?: { folderScopeIds?: Set<string> | null; deckNoteId?: string },
): StudyReviewCard[] {
  const inlineStore = readInlineSrsStore();
  const out: StudyReviewCard[] = [];
  const folderScope = options?.folderScopeIds ?? null;

  for (const n of notes) {
    if (n.trashedAt || n.archived) continue;
    if (n.lock && !unlockedIds.has(n.id)) continue;

    const inScope =
      (options?.deckNoteId && n.id === options.deckNoteId) ||
      !folderScope ||
      (n.folderId != null && folderScope.has(n.folderId));
    if (!inScope) continue;

    if (n.pageType === 'flashcards') {
      const deck = parseFlashcardsData(n.content);
      const noteTitle = n.title.trim() || 'Deck de Flashcards';
      for (const c of deck.cards) {
        if (!c.front.trim() && !c.back.trim()) continue;
        out.push({
          key: `deck:${n.id}:${c.id}`,
          source: 'deck',
          noteId: n.id,
          noteTitle,
          folderId: n.folderId ?? null,
          cardId: c.id,
          front: c.front,
          back: c.back,
          tag: c.tag,
          srs: c.srs,
        });
      }
    } else if (!n.pageType || n.pageType === 'note') {
      out.push(...extractInlineFlashcardsFromNote(n, inlineStore));
    }
  }

  return out;
}

/* ─────────────────────────── Study Sessions & Net Study Hours ─────────────────────────── */

export function readStudySessions(): StudySessionLog[] {
  try {
    return normalizeSessions(JSON.parse(localStorage.getItem(STUDY_SESSIONS_KEY) ?? 'null'));
  } catch {
    return [];
  }
}

function normalizeSessions(raw: unknown): StudySessionLog[] {
  if (!Array.isArray(raw)) return [];
  const out: StudySessionLog[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const s = item as Record<string, unknown>;
    if (typeof s.id !== 'string' || !s.id || !finite(s.startedAt) || !finite(s.durationMin)) continue;
    out.push({
      id: s.id,
      date: typeof s.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s.date) ? s.date : getLocalIsoDate(s.startedAt),
      startedAt: s.startedAt,
      durationMin: Math.max(1, Math.round(s.durationMin)),
      subject: typeof s.subject === 'string' ? s.subject : '',
      ...(typeof s.folderId === 'string' || s.folderId === null ? { folderId: s.folderId } : {}),
      ...(typeof s.noteId === 'string' || s.noteId === null ? { noteId: s.noteId } : {}),
      mode: s.mode === 'stopwatch' ? 'stopwatch' : 'pomodoro',
    });
  }
  return out;
}

function normalizeReviewDays(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((d): d is string => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d));
}

export function recordStudySession(entry: Omit<StudySessionLog, 'id' | 'date'>): StudySessionLog {
  const cleanMin = Math.max(1, Math.round(entry.durationMin));
  const full: StudySessionLog = {
    ...entry,
    durationMin: cleanMin,
    id: `ss_${Date.now()}_${randomToken(4)}`,
    date: getLocalIsoDate(entry.startedAt || Date.now()),
  };
  const prev = readStudySessions();
  const next = [full, ...prev].slice(0, MAX_STUDY_SESSIONS);
  try {
    localStorage.setItem(STUDY_SESSIONS_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
  emitStudyUpdated();
  return full;
}

export function getDailyStudyGoalMin(): number {
  const n = Number(localStorage.getItem(STUDY_GOAL_KEY));
  return Number.isFinite(n) && n >= 15 && n <= 720 ? n : 90;
}

export function setDailyStudyGoalMin(minutes: number): void {
  const clamped = Math.max(15, Math.min(720, Math.round(minutes)));
  try {
    localStorage.setItem(STUDY_GOAL_KEY, String(clamped));
    localStorage.setItem(STUDY_GOAL_AT_KEY, String(Date.now()));
  } catch {
    // ignore
  }
  emitStudyUpdated();
}

export interface StudyMetricsSummary {
  todayMinutes: number;
  weekMinutes: number;
  dailyGoalMin: number;
  streakDays: number;
  bySubject: { subject: string; minutes: number }[];
  recentSessions: StudySessionLog[];
}

export function getStudyMetricsSummary(): StudyMetricsSummary {
  const sessions = readStudySessions();
  const todayIso = getLocalIsoDate();
  const weekStart = new Date();
  weekStart.setHours(12, 0, 0, 0);
  weekStart.setDate(weekStart.getDate() - 6);
  const weekCutoffIso = getLocalIsoDate(weekStart.getTime());

  let todayMinutes = 0;
  let weekMinutes = 0;
  const subjectMap = new Map<string, number>();
  const activeDates = new Set<string>();

  for (const s of sessions) {
    activeDates.add(s.date);
    if (s.date === todayIso) todayMinutes += s.durationMin;
    if (s.date >= weekCutoffIso) {
      weekMinutes += s.durationMin;
      const subj = (s.subject || 'Estudo Geral').trim();
      subjectMap.set(subj, (subjectMap.get(subj) ?? 0) + s.durationMin);
    }
  }

  try {
    const revRaw = localStorage.getItem(STUDY_REVIEW_DAYS_KEY);
    if (revRaw) {
      for (const d of normalizeReviewDays(JSON.parse(revRaw) as unknown)) activeDates.add(d);
    }
  } catch {
    // ignore
  }

  // Walk back by calendar day (setDate), not by 24h, so DST changes can't skip a date.
  let streakDays = 0;
  const cursor = new Date();
  cursor.setHours(12, 0, 0, 0);
  if (!activeDates.has(getLocalIsoDate(cursor.getTime()))) {
    cursor.setDate(cursor.getDate() - 1);
  }
  while (activeDates.has(getLocalIsoDate(cursor.getTime()))) {
    streakDays += 1;
    cursor.setDate(cursor.getDate() - 1);
  }

  const bySubject = Array.from(subjectMap.entries())
    .map(([subject, minutes]) => ({ subject, minutes }))
    .sort((a, b) => b.minutes - a.minutes)
    .slice(0, 6);

  return {
    todayMinutes,
    weekMinutes,
    dailyGoalMin: getDailyStudyGoalMin(),
    streakDays,
    bySubject,
    recentSessions: sessions.slice(0, 8),
  };
}

export function formatStudyDuration(minutes: number): string {
  if (minutes < 60) return `${minutes}m`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m === 0 ? `${h}h` : `${h}h ${m}m`;
}

/* ─────────────────────────── Sync between devices ─────────────────────────── */

export interface PdfPageProgress {
  page: number;
  total?: number;
  at: number;
}

const PDF_PAGES_KEY = 'pore.study.pdfPages.v1';
const MAX_PDF_PAGES = 120;

export function normalizePdfPages(raw: unknown): Record<string, PdfPageProgress> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const entries: Array<[string, PdfPageProgress]> = [];
  for (const [src, val] of Object.entries(raw as Record<string, unknown>)) {
    if (!src || src.length > 512) continue;
    if (typeof val === 'number' && Number.isFinite(val) && val >= 1) {
      // Legacy localStorage format: Record<string, number>
      entries.push([src, { page: Math.floor(val), at: 0 }]);
      continue;
    }
    if (val && typeof val === 'object' && !Array.isArray(val)) {
      const r = val as Record<string, unknown>;
      if (!finite(r.page) || r.page < 1) continue;
      const total = finite(r.total) && r.total >= 1 ? Math.floor(r.total) : undefined;
      const at = finite(r.at) && r.at >= 0 ? Math.floor(r.at) : 0;
      const page = total ? Math.min(total, Math.floor(r.page)) : Math.floor(r.page);
      entries.push([src, { page, ...(total ? { total } : {}), at }]);
    }
  }
  entries.sort((a, b) => b[1].at - a[1].at || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  return Object.fromEntries(entries.slice(0, MAX_PDF_PAGES));
}

export function readPdfPagesStore(): Record<string, PdfPageProgress> {
  try {
    return normalizePdfPages(JSON.parse(localStorage.getItem(PDF_PAGES_KEY) ?? 'null'));
  } catch {
    return {};
  }
}

export function readSavedPdfPage(src: string): number {
  const entry = readPdfPagesStore()[src];
  return entry && entry.page >= 1 ? entry.page : 1;
}

export function readSavedPdfProgress(src: string): PdfPageProgress | null {
  return readPdfPagesStore()[src] ?? null;
}

export function savePdfPageProgress(
  src: string,
  page: number,
  total?: number,
  nowMs = Date.now(),
): void {
  if (!src || !Number.isFinite(page) || page < 1) return;
  const cleanTotal = total && Number.isFinite(total) && total >= 1 ? Math.floor(total) : undefined;
  const cleanPage = cleanTotal ? Math.min(cleanTotal, Math.floor(page)) : Math.floor(page);
  const store = readPdfPagesStore();
  const prev = store[src];
  if (prev && prev.page === cleanPage && (!cleanTotal || prev.total === cleanTotal)) {
    return;
  }
  store[src] = {
    page: cleanPage,
    ...(cleanTotal ? { total: cleanTotal } : prev?.total ? { total: prev.total } : {}),
    at: Math.max(Math.floor(nowMs), (prev?.at ?? 0) + 1),
  };
  const trimmed = normalizePdfPages(store);
  try {
    localStorage.setItem(PDF_PAGES_KEY, JSON.stringify(trimmed));
  } catch {
    // ignore quota issues
  }
  emitStudyUpdated('data');
}

/**
 * Study progress kept outside notes: schedules of cards written inside notes
 * (`Pergunta >> Resposta`, `||lacuna||`), timed sessions, review days, daily goal,
 * and last-read PDF pages.
 * Deck cards keep their schedule inside the deck note, which syncs as a note.
 */
export interface StudySyncData {
  inline: Record<string, SrsScheduleState>;
  sessions: StudySessionLog[];
  reviewDays: string[];
  goal?: { min: number; at: number };
  pdfPages?: Record<string, PdfPageProgress>;
}

export function normalizeStudySyncData(raw: unknown): StudySyncData | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const g = r.goal as Record<string, unknown> | undefined;
  const pdfPages = normalizePdfPages(r.pdfPages);
  return {
    inline: normalizeInlineStore(r.inline),
    sessions: normalizeSessions(r.sessions),
    reviewDays: normalizeReviewDays(r.reviewDays),
    ...(g && finite(g.min) && finite(g.at)
      ? { goal: { min: Math.max(15, Math.min(720, Math.round(g.min))), at: g.at } }
      : {}),
    ...(Object.keys(pdfPages).length > 0 ? { pdfPages } : {}),
  };
}

export function readStudySyncData(): StudySyncData {
  let reviewDays: string[] = [];
  let goal: StudySyncData['goal'];
  try {
    reviewDays = normalizeReviewDays(JSON.parse(localStorage.getItem(STUDY_REVIEW_DAYS_KEY) ?? '[]'));
    const at = Number(localStorage.getItem(STUDY_GOAL_AT_KEY));
    if (localStorage.getItem(STUDY_GOAL_KEY) !== null) {
      goal = { min: getDailyStudyGoalMin(), at: Number.isFinite(at) ? at : 0 };
    }
  } catch {
    // ignore
  }
  const pdfPages = readPdfPagesStore();
  return {
    inline: readInlineSrsStore(),
    sessions: readStudySessions(),
    reviewDays,
    ...(goal ? { goal } : {}),
    ...(Object.keys(pdfPages).length > 0 ? { pdfPages } : {}),
  };
}

/** Saves merged progress from Drive or a backup. */
export function writeStudySyncData(data: StudySyncData, source: StudyUpdateSource = 'sync'): void {
  try {
    localStorage.setItem(INLINE_SRS_KEY, JSON.stringify(data.inline));
    localStorage.setItem(STUDY_SESSIONS_KEY, JSON.stringify(data.sessions));
    localStorage.setItem(STUDY_REVIEW_DAYS_KEY, JSON.stringify(data.reviewDays));
    if (data.goal) {
      localStorage.setItem(STUDY_GOAL_KEY, String(data.goal.min));
      localStorage.setItem(STUDY_GOAL_AT_KEY, String(data.goal.at));
    }
    if (data.pdfPages) {
      localStorage.setItem(PDF_PAGES_KEY, JSON.stringify(normalizePdfPages(data.pdfPages)));
    }
  } catch {
    // ignore quota issues
  }
  emitStudyUpdated(source);
}

export function isStudySyncDataEmpty(d: StudySyncData): boolean {
  return (
    Object.keys(d.inline).length === 0 &&
    d.sessions.length === 0 &&
    d.reviewDays.length === 0 &&
    !d.goal &&
    (!d.pdfPages || Object.keys(d.pdfPages).length === 0)
  );
}

/** The more recent of two schedules for the same card (ties broken so every device agrees). */
function newerSchedule(a: SrsScheduleState, b: SrsScheduleState): SrsScheduleState {
  const ta = a.lastReviewedAt ?? -1;
  const tb = b.lastReviewedAt ?? -1;
  if (ta !== tb) return ta > tb ? a : b;
  if (a.reps !== b.reps) return a.reps > b.reps ? a : b;
  if (a.dueAt !== b.dueAt) return a.dueAt > b.dueAt ? a : b;
  return JSON.stringify(a) >= JSON.stringify(b) ? a : b;
}

function newerPdfPage(a: PdfPageProgress, b: PdfPageProgress): PdfPageProgress {
  if (a.at !== b.at) return a.at > b.at ? a : b;
  if (a.page !== b.page) return a.page > b.page ? a : b;
  const ta = a.total ?? 0;
  const tb = b.total ?? 0;
  return ta >= tb ? a : b;
}

/**
 * Combines progress from two devices. Order does not matter and merging twice changes
 * nothing, so devices converge without conflicts: each card keeps its latest review,
 * sessions and review days are united, the goal set last wins, and each PDF keeps its latest page.
 */
const UNSAFE_STUDY_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export function mergeStudySyncData(a: StudySyncData, b: StudySyncData): StudySyncData {
  const inline: Record<string, SrsScheduleState> = {};
  for (const [key, srs] of Object.entries(a.inline)) {
    if (!UNSAFE_STUDY_KEYS.has(key)) inline[key] = srs;
  }
  for (const [key, srs] of Object.entries(b.inline)) {
    if (UNSAFE_STUDY_KEYS.has(key)) continue;
    inline[key] = Object.prototype.hasOwnProperty.call(inline, key)
      ? newerSchedule(inline[key], srs)
      : srs;
  }

  const sessionsById = new Map<string, StudySessionLog>();
  for (const s of [...a.sessions, ...b.sessions]) {
    const prev = sessionsById.get(s.id);
    if (!prev || JSON.stringify(s) > JSON.stringify(prev)) sessionsById.set(s.id, s);
  }
  const sessions = [...sessionsById.values()]
    .sort((x, y) => y.startedAt - x.startedAt || (x.id < y.id ? -1 : x.id > y.id ? 1 : 0))
    .slice(0, MAX_STUDY_SESSIONS);

  const reviewDays = [...new Set([...a.reviewDays, ...b.reviewDays])].sort().slice(-MAX_REVIEW_DAYS);

  let goal = a.goal ?? b.goal;
  if (a.goal && b.goal) {
    goal = b.goal.at > a.goal.at || (b.goal.at === a.goal.at && b.goal.min > a.goal.min) ? b.goal : a.goal;
  }

  const mergedPdf: Record<string, PdfPageProgress> = {};
  for (const [src, entry] of Object.entries(a.pdfPages ?? {})) {
    if (!UNSAFE_STUDY_KEYS.has(src)) mergedPdf[src] = entry;
  }
  for (const [src, entry] of Object.entries(b.pdfPages ?? {})) {
    if (UNSAFE_STUDY_KEYS.has(src)) continue;
    mergedPdf[src] = Object.prototype.hasOwnProperty.call(mergedPdf, src)
      ? newerPdfPage(mergedPdf[src], entry)
      : entry;
  }
  const pdfPages = normalizePdfPages(mergedPdf);

  return {
    inline,
    sessions,
    reviewDays,
    ...(goal ? { goal } : {}),
    ...(Object.keys(pdfPages).length > 0 ? { pdfPages } : {}),
  };
}

/* ─────────────────────────── Forecast, retention & reminders ─────────────────────────── */

/**
 * Reviews coming due on each of the next `days` study days; day 0 also holds overdue
 * ones. New cards (never graded) are left out: they are studied when you choose to.
 */
export function forecastReviews(
  cards: { srs?: SrsScheduleState }[],
  nowMs = Date.now(),
  days = 14,
): number[] {
  const counts = new Array<number>(days).fill(0);
  for (const c of cards) {
    if (!c.srs) continue;
    const idx = c.srs.dueAt <= nowMs ? 0 : studyDaysBetween(nowMs, c.srs.dueAt);
    if (idx < days) counts[idx] += 1;
  }
  return counts;
}

/** Average recall probability of cards in review right now (null when none are). */
export function averageRetention(cards: { srs?: SrsScheduleState }[], nowMs = Date.now()): number | null {
  let sum = 0;
  let n = 0;
  for (const c of cards) {
    const r = currentRetrievability(c.srs, nowMs);
    if (r === null) continue;
    sum += r;
    n += 1;
  }
  return n > 0 ? sum / n : null;
}

export interface StudyReminderPrefs {
  enabled: boolean;
  /** Local hour (0–23) of the daily reminder. */
  hour: number;
}

const STUDY_REMINDER_KEY = 'pore.study.reminder.v1';
/** `itemId` of study reminders in native notifications, so a tap opens the review. */
export const STUDY_REMINDER_ITEM_ID = '__pore_study__';

/** Per device: the phone may remind you while the PC stays quiet. */
export function getStudyReminderPrefs(): StudyReminderPrefs {
  try {
    const raw = JSON.parse(localStorage.getItem(STUDY_REMINDER_KEY) ?? 'null') as Partial<StudyReminderPrefs> | null;
    if (raw && typeof raw === 'object') {
      const hour = Number(raw.hour);
      return {
        enabled: raw.enabled !== false,
        hour: Number.isInteger(hour) && hour >= 0 && hour <= 23 ? hour : 9,
      };
    }
  } catch {
    // ignore
  }
  return { enabled: true, hour: 9 };
}

export function setStudyReminderPrefs(prefs: StudyReminderPrefs): void {
  try {
    localStorage.setItem(STUDY_REMINDER_KEY, JSON.stringify(prefs));
  } catch {
    // ignore
  }
  emitStudyUpdated('prefs');
}

export interface PlannedStudyReminder {
  /** Stable per day, so rescheduling replaces instead of duplicating. */
  id: string;
  at: number;
  dateIso: string;
  /** Cards already graded at least once that will be due at `at`. */
  reviews: number;
}

/**
 * Next daily reminders at the chosen hour, only on days with reviews due. Counts assume
 * no reviews in between; the plan is rebuilt whenever progress changes.
 */
export function planStudyReminders(
  cards: { srs?: SrsScheduleState }[],
  prefs: StudyReminderPrefs,
  nowMs = Date.now(),
  maxCount = 3,
): PlannedStudyReminder[] {
  if (!prefs.enabled) return [];
  const dues = cards.flatMap((c) => (c.srs ? [c.srs.dueAt] : [])).sort((x, y) => x - y);
  if (dues.length === 0) return [];
  const out: PlannedStudyReminder[] = [];
  const slot = new Date(nowMs);
  slot.setHours(prefs.hour, 0, 0, 0);
  if (slot.getTime() <= nowMs + 60_000) slot.setDate(slot.getDate() + 1);
  for (let i = 0; i < 30 && out.length < maxCount; i += 1) {
    const at = slot.getTime();
    let reviews = 0;
    while (reviews < dues.length && dues[reviews] <= at) reviews += 1;
    if (reviews > 0) {
      const dateIso = getLocalIsoDate(at);
      out.push({ id: `study:${dateIso}`, at, dateIso, reviews });
    }
    slot.setDate(slot.getDate() + 1);
  }
  return out;
}

export function studyReminderText(reviews: number): { title: string; body: string } {
  return {
    title: 'Hora de revisar',
    body: `${reviews} ${reviews === 1 ? 'cartão espera' : 'cartões esperam'} revisão no pore.`,
  };
}
