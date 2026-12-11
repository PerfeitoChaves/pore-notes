/**
 * FSRS-6 (Free Spaced Repetition Scheduler, the algorithm Anki ships since 23.10).
 *
 * It keeps two numbers per card: stability (days until recall probability drops to 90%)
 * and difficulty (1–10). Each answer updates both, and the next review is set for the
 * day recall probability reaches DESIRED_RETENTION. Compared with SM-2 it schedules
 * fewer reviews for the same retention and does not get stuck in "ease hell".
 *
 * Pure functions with no imports: the same answer schedules a card identically on
 * every device, and the module can be tested with plain Node.
 */

export type FsrsGrade = 'again' | 'hard' | 'good' | 'easy';
export type FsrsPhase = 'learning' | 'review' | 'relearning';

export interface FsrsCardState {
  /** Reviews graded on this card. */
  reps: number;
  /** Times a review-phase card was forgotten. */
  lapses: number;
  /** Days until the next review; 0 while in (re)learning steps. */
  intervalDays: number;
  dueAt: number;
  lastReviewedAt?: number;
  stability?: number;
  difficulty?: number;
  phase?: FsrsPhase;
  /** Index of the current (re)learning step. */
  step?: number;
  /** SM-2 ease factor from cards graded before FSRS; only read to seed difficulty. */
  ease?: number;
}

/** FSRS-6 default parameters (fsrs-rs / ts-fsrs 5), trained on ~10k Anki collections. */
export const FSRS_DEFAULT_WEIGHTS: readonly number[] = [
  0.212, 1.2931, 2.3065, 8.2956, 6.4133, 0.8334, 3.0194, 0.001, 1.8722, 0.1666, 0.796, 1.4835,
  0.0614, 0.2629, 1.6483, 0.6014, 1.8729, 0.5425, 0.0912, 0.0658, 0.1542,
];

export const DESIRED_RETENTION = 0.9;
export const MAX_INTERVAL_DAYS = 36_500;
const MINUTE_MS = 60_000;
const DAY_MS = 86_400_000;
/** Same defaults as Anki: new cards go 1 min → 10 min → graduate; lapses relearn at 10 min. */
export const LEARNING_STEPS_MS = [1 * MINUTE_MS, 10 * MINUTE_MS];
export const RELEARNING_STEPS_MS = [10 * MINUTE_MS];
/** Like Anki: the study day turns at 04:00, so late-night reviews still count as "today". */
export const STUDY_DAY_ROLLOVER_HOUR = 4;

const w = FSRS_DEFAULT_WEIGHTS;
const DECAY = -w[20];
const FACTOR = Math.pow(0.9, 1 / DECAY) - 1;
const S_MIN = 0.001;

const GRADE_VALUE: Record<FsrsGrade, number> = { again: 1, hard: 2, good: 3, easy: 4 };
export const FSRS_GRADES: readonly FsrsGrade[] = ['again', 'hard', 'good', 'easy'];

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));

/* ───────────────────────────── study-day calendar ───────────────────────────── */

/** Start (04:00 local) of the study day that contains `ms`. */
export function startOfStudyDay(ms: number): number {
  const d = new Date(ms);
  if (d.getHours() < STUDY_DAY_ROLLOVER_HOUR) d.setDate(d.getDate() - 1);
  d.setHours(STUDY_DAY_ROLLOVER_HOUR, 0, 0, 0);
  return d.getTime();
}

/**
 * A card with an interval of N days becomes due at the start of the study day N days
 * later — not N×24h after the click — so a card reviewed at 21:00 is ready the next
 * morning. setDate() keeps 04:00 across daylight-saving changes.
 */
export function dueAtForInterval(nowMs: number, intervalDays: number): number {
  const d = new Date(startOfStudyDay(nowMs));
  d.setDate(d.getDate() + intervalDays);
  return d.getTime();
}

/** Whole study days between two instants (0 = same study day). */
export function studyDaysBetween(fromMs: number, toMs: number): number {
  return Math.max(0, Math.round((startOfStudyDay(toMs) - startOfStudyDay(fromMs)) / DAY_MS));
}

/* ───────────────────────────── FSRS-6 formulas ───────────────────────────── */

/** Probability of recalling a card `elapsedDays` after its last review. */
export function retrievability(elapsedDays: number, stability: number): number {
  if (!(stability > 0)) return 0;
  return Math.pow(1 + (FACTOR * Math.max(0, elapsedDays)) / stability, DECAY);
}

/** Days until recall probability falls to `retention`. */
export function intervalForStability(stability: number, retention = DESIRED_RETENTION): number {
  return (stability / FACTOR) * (Math.pow(retention, 1 / DECAY) - 1);
}

function initStability(g: number): number {
  return Math.max(w[g - 1], 0.1);
}

function initDifficultyRaw(g: number): number {
  return w[4] - Math.exp(w[5] * (g - 1)) + 1;
}

function initDifficulty(g: number): number {
  return clamp(initDifficultyRaw(g), 1, 10);
}

function nextDifficulty(d: number, g: number): number {
  const delta = -w[6] * (g - 3);
  const damped = d + (delta * (10 - d)) / 9;
  return clamp(w[7] * initDifficultyRaw(4) + (1 - w[7]) * damped, 1, 10);
}

function stabilityAfterRecall(d: number, s: number, r: number, g: number): number {
  const hardPenalty = g === 2 ? w[15] : 1;
  const easyBonus = g === 4 ? w[16] : 1;
  return (
    s *
    (1 +
      Math.exp(w[8]) *
        (11 - d) *
        Math.pow(s, -w[9]) *
        (Math.exp((1 - r) * w[10]) - 1) *
        hardPenalty *
        easyBonus)
  );
}

function stabilityAfterForgetting(d: number, s: number, r: number): number {
  const next =
    w[11] * Math.pow(d, -w[12]) * (Math.pow(s + 1, w[13]) - 1) * Math.exp((1 - r) * w[14]);
  return Math.min(next, s / Math.exp(w[17] * w[18]));
}

/** Reviews on the same study day: FSRS-6 short-term stability update. */
function stabilityShortTerm(s: number, g: number): number {
  let inc = Math.exp(w[17] * (g - 3 + w[18])) * Math.pow(s, -w[19]);
  if (g >= 3) inc = Math.max(inc, 1);
  return s * inc;
}

/* ───────────────────────────── scheduler ───────────────────────────── */

interface MemoryState {
  stability: number;
  difficulty: number;
  phase: FsrsPhase;
  step: number;
}

/** Memory state of a card, seeding FSRS from SM-2 fields for cards graded before FSRS. */
function memoryOf(prev: FsrsCardState): MemoryState {
  if (typeof prev.stability === 'number' && typeof prev.difficulty === 'number') {
    return {
      stability: clamp(prev.stability, S_MIN, MAX_INTERVAL_DAYS),
      difficulty: clamp(prev.difficulty, 1, 10),
      phase: prev.phase ?? (prev.intervalDays > 0 ? 'review' : 'learning'),
      step: Math.max(0, Math.floor(prev.step ?? 0)),
    };
  }
  // SM-2 ease 2.5 (default) ≈ medium difficulty; 1.3 (floor) ≈ hardest; 3.2 ≈ easy.
  const ease = typeof prev.ease === 'number' ? prev.ease : 2.5;
  const difficulty = clamp(5 + (2.5 - ease) * (5 / 1.2), 1, 10);
  if (prev.intervalDays > 0) {
    // SM-2 picked intervals for roughly 90% recall, which is what FSRS stability measures.
    return { stability: prev.intervalDays, difficulty, phase: 'review', step: 0 };
  }
  return {
    stability: initStability(1),
    difficulty,
    phase: prev.lapses > 0 ? 'relearning' : 'learning',
    step: 0,
  };
}

/** Deterministic per-card randomness, so a preview label matches what the click schedules. */
function seededUnit(seed: string): number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i += 1) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  h += 0x6d2b79f5;
  let t = h;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

/**
 * Anki's interval fuzz: cards learned together spread over nearby days instead of
 * always coming back as one block.
 */
function fuzzInterval(days: number, seed: string): number {
  if (days < 2.5) return days;
  const delta =
    1 +
    0.15 * (Math.min(days, 7) - 2.5) +
    0.1 * Math.max(0, Math.min(days, 20) - 7) +
    0.05 * Math.max(0, days - 20);
  const lo = Math.max(2, Math.round(days - delta));
  const hi = Math.round(days + delta);
  return lo + Math.floor(seededUnit(seed) * (hi - lo + 1));
}

function reviewIntervalDays(stability: number, seed: string): number {
  const raw = Math.round(intervalForStability(stability));
  return clamp(fuzzInterval(clamp(raw, 1, MAX_INTERVAL_DAYS), seed), 1, MAX_INTERVAL_DAYS);
}

/** Delay for "Difícil" while in steps: between the first two steps, else 1.5× the step. */
function hardStepDelay(steps: number[], step: number): number {
  if (step === 0 && steps.length > 1) return Math.round((steps[0] + steps[1]) / 2);
  return Math.round(steps[Math.min(step, steps.length - 1)] * 1.5);
}

/**
 * Next state for every grade, computed together so "Difícil" ≤ "Bom" < "Fácil" always
 * holds once a card graduates.
 */
export function scheduleAllGrades(
  prev: FsrsCardState | undefined,
  nowMs: number,
): Record<FsrsGrade, FsrsCardState> {
  const reps = (prev?.reps ?? 0) + 1;
  const lapses = prev?.lapses ?? 0;
  const seedBase = `${prev?.lastReviewedAt ?? 0}:${prev?.reps ?? 0}:${prev?.dueAt ?? 0}`;

  // 1) New memory state for each grade.
  const memory = {} as Record<FsrsGrade, { stability: number; difficulty: number }>;
  let phase: FsrsPhase;
  let step: number;
  if (!prev) {
    phase = 'learning';
    step = 0;
    for (const grade of FSRS_GRADES) {
      const g = GRADE_VALUE[grade];
      memory[grade] = { stability: initStability(g), difficulty: initDifficulty(g) };
    }
  } else {
    const m = memoryOf(prev);
    phase = m.phase;
    step = m.step;
    const last = prev.lastReviewedAt ?? nowMs;
    const elapsed = studyDaysBetween(last, nowMs);
    const r = retrievability(elapsed, m.stability);
    for (const grade of FSRS_GRADES) {
      const g = GRADE_VALUE[grade];
      const stability =
        elapsed === 0
          ? stabilityShortTerm(m.stability, g)
          : g === 1
            ? stabilityAfterForgetting(m.difficulty, m.stability, r)
            : stabilityAfterRecall(m.difficulty, m.stability, r, g);
      memory[grade] = {
        stability: clamp(stability, S_MIN, MAX_INTERVAL_DAYS),
        difficulty: nextDifficulty(m.difficulty, g),
      };
    }
  }

  const base = (grade: FsrsGrade) => ({
    reps,
    lapses,
    lastReviewedAt: nowMs,
    stability: Number(memory[grade].stability.toFixed(4)),
    difficulty: Number(memory[grade].difficulty.toFixed(4)),
  });
  const inSteps = (grade: FsrsGrade, p: FsrsPhase, s: number, delayMs: number, extraLapse = 0) => ({
    ...base(grade),
    lapses: lapses + extraLapse,
    phase: p,
    step: s,
    intervalDays: 0,
    dueAt: nowMs + delayMs,
  });
  const graduate = (grade: FsrsGrade, days: number, extraLapse = 0) => ({
    ...base(grade),
    lapses: lapses + extraLapse,
    phase: 'review' as const,
    step: 0,
    intervalDays: days,
    dueAt: dueAtForInterval(nowMs, days),
  });
  const ivl = (grade: FsrsGrade) => reviewIntervalDays(memory[grade].stability, `${seedBase}:${grade}`);

  // 2) Where each grade sends the card.
  if (phase === 'review') {
    let hard = ivl('hard');
    let good = ivl('good');
    let easy = ivl('easy');
    hard = Math.min(hard, good);
    good = Math.min(Math.max(good, hard + 1), MAX_INTERVAL_DAYS);
    easy = Math.min(Math.max(easy, good + 1), MAX_INTERVAL_DAYS);
    return {
      again: inSteps('again', 'relearning', 0, RELEARNING_STEPS_MS[0], 1),
      hard: graduate('hard', hard),
      good: graduate('good', good),
      easy: graduate('easy', easy),
    };
  }

  const steps = phase === 'relearning' ? RELEARNING_STEPS_MS : LEARNING_STEPS_MS;
  const current = Math.min(step, steps.length - 1);
  const goodGraduates = current + 1 >= steps.length;
  const goodDays = goodGraduates ? ivl('good') : 0;
  return {
    again: inSteps('again', phase, 0, steps[0]),
    hard: inSteps('hard', phase, current, hardStepDelay(steps, current)),
    good: goodGraduates
      ? graduate('good', goodDays)
      : inSteps('good', phase, current + 1, steps[current + 1]),
    easy: graduate('easy', Math.min(Math.max(ivl('easy'), goodDays + 1), MAX_INTERVAL_DAYS)),
  };
}

export function scheduleCard(
  prev: FsrsCardState | undefined,
  grade: FsrsGrade,
  nowMs: number,
): FsrsCardState {
  return scheduleAllGrades(prev, nowMs)[grade];
}

/** Current recall probability of a card in review (null for new or (re)learning cards). */
export function currentRetrievability(state: FsrsCardState | undefined, nowMs: number): number | null {
  if (!state || state.intervalDays <= 0 || state.lastReviewedAt === undefined) return null;
  const { stability } = memoryOf(state);
  return retrievability((nowMs - state.lastReviewedAt) / DAY_MS, stability);
}
