import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  FSRS_GRADES,
  LEARNING_STEPS_MS,
  MAX_INTERVAL_DAYS,
  RELEARNING_STEPS_MS,
  currentRetrievability,
  dueAtForInterval,
  intervalForStability,
  retrievability,
  scheduleAllGrades,
  scheduleCard,
  startOfStudyDay,
  type FsrsCardState,
} from '../src/lib/fsrs.ts';

const MIN = 60_000;
const DAY = 86_400_000;
// 10:00 local time, so study-day boundaries (04:00) are easy to reason about.
const T0 = new Date(2026, 0, 12, 10, 0, 0).getTime();

/** Reviews a card on the exact day it comes due, `n` times with the same grade. */
function reviewOnTime(card: FsrsCardState, grade: 'hard' | 'good' | 'easy', n: number) {
  const intervals: number[] = [];
  let c = card;
  for (let i = 0; i < n; i += 1) {
    c = scheduleCard(c, grade, c.dueAt + 6 * 3_600_000);
    intervals.push(c.intervalDays);
  }
  return { card: c, intervals };
}

function graduated(nowMs = T0): FsrsCardState {
  const step1 = scheduleCard(undefined, 'good', nowMs);
  return scheduleCard(step1, 'good', step1.dueAt);
}

describe('FSRS-6 formulas', () => {
  it('recall probability is 90% after `stability` days', () => {
    for (const s of [0.5, 3, 42, 1000]) {
      assert.ok(Math.abs(retrievability(s, s) - 0.9) < 1e-9);
      assert.ok(Math.abs(intervalForStability(s) - s) < 1e-9);
    }
  });

  it('recall probability falls over time', () => {
    assert.equal(retrievability(0, 10), 1);
    assert.ok(retrievability(5, 10) > retrievability(10, 10));
    assert.ok(retrievability(100, 10) < 0.7);
    assert.equal(retrievability(3, 0), 0);
  });
});

describe('new cards', () => {
  it('follow the learning steps 1 min → 10 min → graduate', () => {
    const next = scheduleAllGrades(undefined, T0);
    assert.equal(next.again.phase, 'learning');
    assert.equal(next.again.dueAt - T0, LEARNING_STEPS_MS[0]);
    assert.equal(next.hard.dueAt - T0, (LEARNING_STEPS_MS[0] + LEARNING_STEPS_MS[1]) / 2);
    assert.equal(next.good.phase, 'learning');
    assert.equal(next.good.step, 1);
    assert.equal(next.good.dueAt - T0, LEARNING_STEPS_MS[1]);
    assert.equal(next.easy.phase, 'review');
    assert.ok(next.easy.intervalDays >= 5, `easy on a new card: ${next.easy.intervalDays}d`);
    for (const g of FSRS_GRADES) {
      assert.equal(next[g].reps, 1);
      assert.equal(next[g].lapses, 0);
      assert.equal(next[g].lastReviewedAt, T0);
    }
  });

  it('graduate on the last step to a day-aligned review', () => {
    const card = graduated();
    assert.equal(card.phase, 'review');
    assert.ok(card.intervalDays >= 1);
    assert.equal(card.dueAt, dueAtForInterval(card.lastReviewedAt!, card.intervalDays));
    assert.equal(new Date(card.dueAt).getHours(), 4);
  });

  it('"again" during learning goes back to the first step', () => {
    const step1 = scheduleCard(undefined, 'good', T0);
    const back = scheduleCard(step1, 'again', T0 + 10 * MIN);
    assert.equal(back.step, 0);
    assert.equal(back.phase, 'learning');
    assert.equal(back.lapses, 0, 'lapses only count forgotten reviews');
  });
});

describe('reviews', () => {
  it('keep "Difícil" ≤ "Bom" < "Fácil"', () => {
    let card = graduated();
    for (let i = 0; i < 8; i += 1) {
      for (const lateDays of [0, 3, 30]) {
        const at = card.dueAt + lateDays * DAY + 5 * 3_600_000;
        const next = scheduleAllGrades(card, at);
        assert.ok(next.hard.intervalDays <= next.good.intervalDays, `hard ${next.hard.intervalDays} good ${next.good.intervalDays}`);
        assert.ok(next.good.intervalDays < next.easy.intervalDays, `good ${next.good.intervalDays} easy ${next.easy.intervalDays}`);
      }
      card = scheduleCard(card, 'good', card.dueAt + 3_600_000 * 5);
    }
  });

  it('grow intervals when you keep remembering, up to the maximum', () => {
    const { intervals } = reviewOnTime(graduated(), 'good', 12);
    // Below ~20 years; near the 100-year cap the fuzz may shave a few days.
    for (let i = 1; i < intervals.length && intervals[i - 1] < 7300; i += 1) {
      assert.ok(intervals[i] > intervals[i - 1], `intervals should grow: ${intervals.join(', ')}`);
    }
    assert.ok(intervals[0] >= 3 && intervals[0] <= 30, `first review after graduating: ${intervals[0]}d`);
    for (const grade of ['hard', 'good', 'easy'] as const) {
      const { intervals: all } = reviewOnTime(graduated(), grade, 30);
      assert.ok(Math.max(...all) <= MAX_INTERVAL_DAYS, `${grade}: ${Math.max(...all)}`);
    }
  });

  it('send forgotten cards to relearning and shrink stability', () => {
    const { card } = reviewOnTime(graduated(), 'good', 4);
    const at = card.dueAt + 3_600_000;
    const lapse = scheduleCard(card, 'again', at);
    assert.equal(lapse.phase, 'relearning');
    assert.equal(lapse.lapses, card.lapses + 1);
    assert.equal(lapse.intervalDays, 0);
    assert.equal(lapse.dueAt - at, RELEARNING_STEPS_MS[0]);
    assert.ok(lapse.stability! < card.stability!);

    const back = scheduleCard(lapse, 'good', lapse.dueAt);
    assert.equal(back.phase, 'review');
    assert.ok(back.intervalDays < card.intervalDays, 'relearned interval is shorter than before the lapse');
    assert.equal(back.lapses, lapse.lapses);
  });

  it('reward recalling a card that was overdue', () => {
    const { card } = reviewOnTime(graduated(), 'good', 3);
    const onTime = scheduleCard(card, 'good', card.dueAt + 3_600_000);
    const late = scheduleCard(card, 'good', card.dueAt + 20 * DAY);
    assert.ok(late.stability! > onTime.stability!);
  });
});

describe('determinism and fuzz', () => {
  it('preview and the actual click give the same schedule', () => {
    const { card } = reviewOnTime(graduated(), 'good', 3);
    const at = card.dueAt + 2 * 3_600_000;
    const preview = scheduleAllGrades(card, at);
    for (const g of FSRS_GRADES) assert.deepEqual(scheduleCard(card, g, at), preview[g]);
  });

  it('spreads cards learned together over nearby days', () => {
    const seen = new Set<number>();
    for (let i = 0; i < 40; i += 1) {
      const { card } = reviewOnTime(graduated(T0 + i * MIN), 'good', 3);
      seen.add(card.intervalDays);
    }
    assert.ok(seen.size > 1, 'fuzz should vary intervals');
  });
});

describe('cards graded by the old SM-2 scheduler', () => {
  it('continue from their SM-2 interval', () => {
    const lastReviewedAt = T0 - 10 * DAY;
    const sm2: FsrsCardState = {
      reps: 4,
      intervalDays: 10,
      ease: 2.5,
      lapses: 0,
      lastReviewedAt,
      dueAt: dueAtForInterval(lastReviewedAt, 10),
    };
    const next = scheduleCard(sm2, 'good', T0);
    assert.equal(next.phase, 'review');
    assert.ok(next.intervalDays > 10, `got ${next.intervalDays}`);
    assert.ok(typeof next.stability === 'number' && typeof next.difficulty === 'number');
  });

  it('treat a pending "again" as relearning', () => {
    const sm2: FsrsCardState = { reps: 0, intervalDays: 0, ease: 2.1, lapses: 2, dueAt: T0, lastReviewedAt: T0 - 10 * MIN };
    const next = scheduleAllGrades(sm2, T0);
    assert.equal(next.again.phase, 'relearning');
    assert.equal(next.good.phase, 'review');
  });

  it('rate a low ease as harder than the default', () => {
    const base = { reps: 5, intervalDays: 20, lapses: 0, lastReviewedAt: T0 - 20 * DAY, dueAt: T0 };
    const hard = scheduleCard({ ...base, ease: 1.3 }, 'good', T0);
    const normal = scheduleCard({ ...base, ease: 2.5 }, 'good', T0);
    assert.ok(hard.difficulty! > normal.difficulty!);
  });
});

describe('study day', () => {
  it('turns at 04:00', () => {
    const lateNight = new Date(2026, 0, 13, 2, 30).getTime();
    assert.equal(startOfStudyDay(lateNight), new Date(2026, 0, 12, 4, 0).getTime());
    assert.equal(startOfStudyDay(T0), new Date(2026, 0, 12, 4, 0).getTime());
  });

  it('current recall probability is only reported for cards in review', () => {
    assert.equal(currentRetrievability(undefined, T0), null);
    assert.equal(currentRetrievability(scheduleCard(undefined, 'again', T0), T0), null);
    const card = graduated();
    const r = currentRetrievability(card, card.dueAt);
    assert.ok(r !== null && r > 0.85 && r <= 1);
  });
});
