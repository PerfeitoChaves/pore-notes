import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { scheduleCard } from '../src/lib/fsrs.ts';
import {
  forecastReviews,
  isStudySyncDataEmpty,
  mergeStudySyncData,
  normalizeSrsState,
  normalizeStudySyncData,
  parseFlashcardsData,
  planStudyReminders,
  type StudySessionLog,
  type StudySyncData,
} from '../src/lib/studySystem.ts';

const DAY = 86_400_000;
const T0 = new Date(2026, 0, 12, 10, 0, 0).getTime();

function session(id: string, startedAt: number): StudySessionLog {
  return { id, date: '2026-01-12', startedAt, durationMin: 25, subject: 'Cálculo', mode: 'pomodoro' };
}

const phone: StudySyncData = {
  inline: {
    'inline:n1:qa:a': scheduleCard(undefined, 'good', T0),
    'inline:n1:qa:b': scheduleCard(undefined, 'easy', T0 + 5_000),
  },
  sessions: [session('s1', T0), session('s2', T0 + 1000)],
  reviewDays: ['2026-01-10', '2026-01-12'],
  goal: { min: 60, at: T0 },
};

const pc: StudySyncData = {
  inline: {
    // Reviewed later on the PC: must win over the phone's copy.
    'inline:n1:qa:a': scheduleCard(scheduleCard(undefined, 'good', T0), 'good', T0 + 600_000),
    'inline:n2:cloze:c': scheduleCard(undefined, 'hard', T0),
  },
  sessions: [session('s2', T0 + 1000), session('s3', T0 + 2000)],
  reviewDays: ['2026-01-11', '2026-01-12'],
  goal: { min: 120, at: T0 + 10 },
};

describe('merging study progress from two devices', () => {
  it('keeps the latest review of each card and everything else from both', () => {
    const m = mergeStudySyncData(phone, pc);
    assert.deepEqual(Object.keys(m.inline).sort(), ['inline:n1:qa:a', 'inline:n1:qa:b', 'inline:n2:cloze:c']);
    assert.equal(m.inline['inline:n1:qa:a'], pc.inline['inline:n1:qa:a']);
    assert.deepEqual(m.sessions.map((s) => s.id), ['s3', 's2', 's1']);
    assert.deepEqual(m.reviewDays, ['2026-01-10', '2026-01-11', '2026-01-12']);
    assert.deepEqual(m.goal, { min: 120, at: T0 + 10 });
  });

  it('gives the same result in any order, and merging again changes nothing', () => {
    const ab = mergeStudySyncData(phone, pc);
    const ba = mergeStudySyncData(pc, phone);
    assert.deepEqual(ab, ba);
    assert.deepEqual(mergeStudySyncData(ab, pc), ab);
    assert.deepEqual(mergeStudySyncData(ab, ab), ab);
  });

  it('caps the session history', () => {
    const many = (prefix: string): StudySyncData => ({
      inline: {},
      sessions: Array.from({ length: 400 }, (_, i) => session(`${prefix}${i}`, T0 + i)),
      reviewDays: [],
    });
    const m = mergeStudySyncData(many('a'), many('b'));
    assert.equal(m.sessions.length, 500);
    assert.ok(m.sessions[0].startedAt >= m.sessions[499].startedAt);
  });

  it('rejects junk from Drive or a backup', () => {
    assert.equal(normalizeStudySyncData(null), null);
    const d = normalizeStudySyncData({
      inline: { ok: { reps: 1, dueAt: T0, intervalDays: 2 }, bad: { reps: 'x' }, worse: 3 },
      sessions: [session('ok', T0), { id: 5 }, null],
      reviewDays: ['2026-01-12', 'ontem', 7],
      goal: { min: 99999, at: 1 },
    })!;
    assert.deepEqual(Object.keys(d.inline), ['ok']);
    assert.deepEqual(d.sessions.map((s) => s.id), ['ok']);
    assert.deepEqual(d.reviewDays, ['2026-01-12']);
    assert.deepEqual(d.goal, { min: 720, at: 1 });
    assert.ok(isStudySyncDataEmpty({ inline: {}, sessions: [], reviewDays: [] }));
    assert.ok(!isStudySyncDataEmpty(d));
  });

  it('merges synced PDF reading pages commutatively and migrates legacy numbers', () => {
    const legacy = normalizeStudySyncData({
      inline: {},
      sessions: [],
      reviewDays: [],
      pdfPages: { 'media:book-a': 14, 'media:bad': 0 },
    })!;
    assert.deepEqual(legacy.pdfPages, { 'media:book-a': { page: 14, at: 0 } });
    assert.ok(!isStudySyncDataEmpty(legacy));

    const devA: StudySyncData = {
      inline: {},
      sessions: [],
      reviewDays: [],
      pdfPages: {
        'media:book-a': { page: 14, total: 100, at: 1000 },
        'media:book-b': { page: 5, total: 40, at: 2000 },
      },
    };
    const devB: StudySyncData = {
      inline: {},
      sessions: [],
      reviewDays: [],
      pdfPages: {
        'media:book-a': { page: 28, total: 100, at: 3000 },
        'media:book-c': { page: 9, at: 2500 },
      },
    };
    const ab = mergeStudySyncData(devA, devB);
    const ba = mergeStudySyncData(devB, devA);
    assert.deepEqual(ab, ba);
    assert.deepEqual(ab.pdfPages?.['media:book-a'], { page: 28, total: 100, at: 3000 });
    assert.deepEqual(ab.pdfPages?.['media:book-b'], { page: 5, total: 40, at: 2000 });
    assert.deepEqual(ab.pdfPages?.['media:book-c'], { page: 9, at: 2500 });
  });
});

describe('deck cards', () => {
  it('keep their FSRS state when the deck is parsed', () => {
    const srs = scheduleCard(scheduleCard(undefined, 'good', T0), 'good', T0 + 600_000);
    const deck = parseFlashcardsData(
      JSON.stringify({ cards: [{ id: 'c1', front: 'F', back: 'B', createdAt: T0, srs }] }),
    );
    assert.deepEqual(deck.cards[0].srs, srs);
  });

  it('keep old SM-2 fields so FSRS can take over', () => {
    const s = normalizeSrsState({ reps: 3, intervalDays: 7, ease: 2.2, lapses: 1, dueAt: T0 })!;
    assert.equal(s.ease, 2.2);
    assert.equal(s.stability, undefined);
  });
});

describe('review forecast', () => {
  it('puts overdue reviews on today and leaves new cards out', () => {
    const cards = [
      {},
      { srs: { reps: 2, lapses: 0, intervalDays: 3, dueAt: T0 - 5 * DAY } },
      { srs: { reps: 2, lapses: 0, intervalDays: 3, dueAt: T0 + 3_600_000 } },
      { srs: { reps: 2, lapses: 0, intervalDays: 3, dueAt: new Date(2026, 0, 13, 4).getTime() } },
      { srs: { reps: 2, lapses: 0, intervalDays: 3, dueAt: new Date(2026, 0, 19, 4).getTime() } },
      { srs: { reps: 2, lapses: 0, intervalDays: 30, dueAt: T0 + 40 * DAY } },
    ];
    assert.deepEqual(forecastReviews(cards, T0, 8), [2, 1, 0, 0, 0, 0, 0, 1]);
  });
});

describe('study reminders', () => {
  const card = (dueAt: number) => ({ srs: { reps: 1, lapses: 0, intervalDays: 1, dueAt } });

  it('are off when disabled or when nothing was studied yet', () => {
    assert.deepEqual(planStudyReminders([card(T0)], { enabled: false, hour: 9 }, T0), []);
    assert.deepEqual(planStudyReminders([{}, {}], { enabled: true, hour: 9 }, T0), []);
  });

  it('fire at the chosen hour on days with reviews, counting what piles up', () => {
    const tomorrow4am = new Date(2026, 0, 13, 4).getTime();
    const in3days = new Date(2026, 0, 15, 4).getTime();
    const plan = planStudyReminders(
      [card(tomorrow4am), card(tomorrow4am), card(in3days), {}],
      { enabled: true, hour: 9 },
      T0, // 10:00: today's 09:00 has passed
    );
    assert.deepEqual(
      plan.map((p) => [p.dateIso, p.reviews, new Date(p.at).getHours()]),
      [
        ['2026-01-13', 2, 9],
        ['2026-01-14', 2, 9],
        ['2026-01-15', 3, 9],
      ],
    );
    assert.equal(plan[0].id, 'study:2026-01-13');
  });

  it('skip days with nothing due', () => {
    const plan = planStudyReminders([card(new Date(2026, 0, 20, 4).getTime())], { enabled: true, hour: 20 }, T0, 1);
    assert.equal(plan.length, 1);
    assert.equal(plan[0].dateIso, '2026-01-20');
  });
});
