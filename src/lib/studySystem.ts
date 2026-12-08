import type { Note, WorkspaceFolder } from '../types/note';

export type FlashcardGrade = 'again' | 'hard' | 'good' | 'easy';

export interface SrsScheduleState {
  reps: number;
  intervalDays: number;
  ease: number;
  lapses: number;
  dueAt: number;
  lastReviewedAt?: number;
}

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
export const STUDY_UPDATED_EVENT = 'pore-study-updated';

const DAY_MS = 86_400_000;
const TEN_MIN_MS = 10 * 60_000;

function emitStudyUpdated(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(STUDY_UPDATED_EVENT));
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

/* ─────────────────────────── SM-2 Spaced Repetition Scheduling ─────────────────────────── */

export function computeNextSrsSchedule(
  prev: SrsScheduleState | undefined,
  grade: FlashcardGrade,
  nowMs = Date.now(),
): SrsScheduleState {
  const reps = prev?.reps ?? 0;
  const prevInterval = prev?.intervalDays ?? 0;
  const prevEase = prev?.ease ?? 2.5;
  const prevLapses = prev?.lapses ?? 0;

  if (grade === 'again') {
    const nextEase = Math.max(1.3, Number((prevEase - 0.2).toFixed(2)));
    return {
      reps: 0,
      intervalDays: 0,
      ease: nextEase,
      lapses: prevLapses + 1,
      dueAt: nowMs + TEN_MIN_MS,
      lastReviewedAt: nowMs,
    };
  }

  if (grade === 'hard') {
    const nextInterval =
      reps === 0 ? 1 : Math.max(1, Math.round(Math.max(1, prevInterval) * 1.2));
    const nextEase = Math.max(1.3, Number((prevEase - 0.15).toFixed(2)));
    return {
      reps: reps + 1,
      intervalDays: nextInterval,
      ease: nextEase,
      lapses: prevLapses,
      dueAt: nowMs + nextInterval * DAY_MS,
      lastReviewedAt: nowMs,
    };
  }

  if (grade === 'good') {
    const nextInterval =
      reps === 0
        ? 1
        : reps === 1
          ? 3
          : Math.max(prevInterval + 1, Math.round(prevInterval * prevEase));
    return {
      reps: reps + 1,
      intervalDays: nextInterval,
      ease: prevEase,
      lapses: prevLapses,
      dueAt: nowMs + nextInterval * DAY_MS,
      lastReviewedAt: nowMs,
    };
  }

  // 'easy'
  const nextEase = Math.min(3.2, Number((prevEase + 0.15).toFixed(2)));
  const nextInterval =
    reps === 0
      ? 4
      : reps === 1
        ? 7
        : Math.max(prevInterval + 2, Math.round(prevInterval * nextEase * 1.3));
  return {
    reps: reps + 1,
    intervalDays: nextInterval,
    ease: nextEase,
    lapses: prevLapses,
    dueAt: nowMs + nextInterval * DAY_MS,
    lastReviewedAt: nowMs,
  };
}

function formatIntervalLabel(state: SrsScheduleState, nowMs: number): string {
  if (state.intervalDays <= 0) {
    const mins = Math.max(1, Math.round((state.dueAt - nowMs) / 60_000));
    return `${mins}m`;
  }
  if (state.intervalDays >= 365) {
    return `${(state.intervalDays / 365).toFixed(1)}a`;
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
  return {
    again: formatIntervalLabel(computeNextSrsSchedule(prev, 'again', nowMs), nowMs),
    hard: formatIntervalLabel(computeNextSrsSchedule(prev, 'hard', nowMs), nowMs),
    good: formatIntervalLabel(computeNextSrsSchedule(prev, 'good', nowMs), nowMs),
    easy: formatIntervalLabel(computeNextSrsSchedule(prev, 'easy', nowMs), nowMs),
  };
}

export function isCardDue(srs: SrsScheduleState | undefined, nowMs = Date.now()): boolean {
  if (!srs) return true;
  return srs.dueAt <= nowMs;
}

export function getCardMaturity(srs: SrsScheduleState | undefined): 'new' | 'learning' | 'mature' {
  if (!srs || srs.reps === 0) return 'new';
  if (srs.intervalDays >= 14) return 'mature';
  return 'learning';
}

/* ─────────────────────────── Inline SRS Persistence & Extraction ─────────────────────────── */

export function readInlineSrsStore(): Record<string, SrsScheduleState> {
  try {
    const raw = localStorage.getItem(INLINE_SRS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === 'object'
      ? (parsed as Record<string, SrsScheduleState>)
      : {};
  } catch {
    return {};
  }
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
    const days: string[] = raw ? (JSON.parse(raw) as string[]) : [];
    if (!days.includes(today)) {
      const next = [...days.slice(-120), today];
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
    if (!cleaned || cleaned.startsWith(':::')) continue;

    // 1. Q&A syntax: Front >> Back
    const qaIdx = cleaned.indexOf(' >> ');
    if (qaIdx > 0) {
      const front = cleaned.slice(0, qaIdx).trim();
      const back = cleaned.slice(qaIdx + 4).trim();
      if (front && back) {
        const key = `inline:${note.id}:qa:${hashTextShort(front)}`;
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
        const key = `inline:${note.id}:cloze:${hashTextShort(maskedFront)}`;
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
        const rawSrs = c.srs;
        const srs: SrsScheduleState | undefined =
          rawSrs &&
          typeof rawSrs === 'object' &&
          typeof rawSrs.dueAt === 'number' &&
          typeof rawSrs.reps === 'number'
            ? {
                reps: Math.max(0, rawSrs.reps),
                intervalDays: Math.max(0, Number(rawSrs.intervalDays) || 0),
                ease: Math.max(1.3, Number(rawSrs.ease) || 2.5),
                lapses: Math.max(0, Number(rawSrs.lapses) || 0),
                dueAt: rawSrs.dueAt,
                ...(typeof rawSrs.lastReviewedAt === 'number'
                  ? { lastReviewedAt: rawSrs.lastReviewedAt }
                  : {}),
              }
            : undefined;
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
      if (options?.deckNoteId && n.id !== options.deckNoteId && !folderScope) {
        // When global (no deckNoteId / no folderScope), include all decks
      }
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
    const raw = localStorage.getItem(STUDY_SESSIONS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as StudySessionLog[]) : [];
  } catch {
    return [];
  }
}

export function recordStudySession(entry: Omit<StudySessionLog, 'id' | 'date'>): StudySessionLog {
  const cleanMin = Math.max(1, Math.round(entry.durationMin));
  const full: StudySessionLog = {
    ...entry,
    durationMin: cleanMin,
    id: `ss_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    date: getLocalIsoDate(entry.startedAt || Date.now()),
  };
  const prev = readStudySessions();
  const next = [full, ...prev].slice(0, 500);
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
  const weekCutoffIso = getLocalIsoDate(Date.now() - 6 * DAY_MS);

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
      for (const d of JSON.parse(revRaw) as string[]) {
        if (typeof d === 'string') activeDates.add(d);
      }
    }
  } catch {
    // ignore
  }

  let streakDays = 0;
  let cursorMs = Date.now();
  const cursorToday = getLocalIsoDate(cursorMs);
  if (!activeDates.has(cursorToday)) {
    cursorMs -= DAY_MS;
  }
  while (activeDates.has(getLocalIsoDate(cursorMs))) {
    streakDays += 1;
    cursorMs -= DAY_MS;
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
