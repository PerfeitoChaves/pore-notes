import assert from 'node:assert/strict';
import { test } from 'node:test';
import { budgetBars, guestField, moneyLine } from '../src/lib/eventCharts.ts';

const TODAY = '2026-12-22';
const guest = (id: string, rsvp: 'confirmado' | 'pendente' | 'recusado', adults = 1, children = 0, babies = 0) => ({ id, rsvp, adults, children, babies });
const states = (field: ReturnType<typeof guestField>) => field.dots.map((d) => d.state[0]).join('');

type Pay = { id: string; due: string; cents: number; paid?: boolean | string };
const pays = (...list: Pay[]) => list.map((p) => ({
  vendorName: 'Buffet', payment: { id: p.id, label: p.id, dueDate: p.due, amountCents: p.cents, paid: Boolean(p.paid), paidDate: typeof p.paid === 'string' ? p.paid : undefined },
}));
const totals = (line: ReturnType<typeof moneyLine>) => line!.points.map((p) => p.totalCents);
const at = (line: ReturnType<typeof moneyLine>, id: string) => line!.points.findIndex((p) => p.payments.some((x) => x.id === id));

test('the money line starts at nothing, never goes down and ends on the day of the event', () => {
  const line = moneyLine(pays({ id: 'a', due: '2026-12-01', cents: 100, paid: true }, { id: 'b', due: '2027-03-10', cents: 50 }), TODAY, '2027-06-19')!;
  assert.equal(line.points[0].totalCents, 0);
  assert.equal(line.points.at(-1)!.to, '2027-06-19');
  assert.equal(line.event, line.points.length - 1);
  assert.equal(line.points[line.today].to, TODAY);
  assert.equal(line.points[line.today].totalCents, 100);
  assert.equal(line.endCents, 150);
  assert.ok(totals(line).every((v, i, all) => i === 0 || v >= all[i - 1]));
  assert.ok(line.points.length <= 60);
  assert.equal(line.points[0].at, 0);
  assert.equal(line.points.at(-1)!.at, 1);
});

test('up to today it is what was really paid; what is late is still to be paid', () => {
  const line = moneyLine(pays(
    { id: 'late', due: '2026-12-10', cents: 30 },
    { id: 'early', due: '2027-02-01', cents: 7, paid: '2026-12-15' },
    { id: 'ahead', due: '2027-02-01', cents: 5, paid: true },
  ), TODAY, '2027-03-01')!;
  assert.equal(line.points[line.today].totalCents, 12);
  assert.deepEqual([line.paidCents, line.lateCents, line.endCents], [12, 30, 42]);
  assert.equal(at(line, 'late'), line.today + 1);
  assert.ok(at(line, 'early') < line.today);
  assert.equal(at(line, 'ahead'), line.today);
});

test('the points follow each other without a gap, whatever the distance', () => {
  for (const event of ['2026-12-30', '2027-06-19', '2029-06-19']) {
    const { points } = moneyLine(pays({ id: 'a', due: '2026-11-03', cents: 1, paid: true }, { id: 'b', due: '2026-12-29', cents: 1 }), TODAY, event)!;
    for (let i = 1; i < points.length; i++) {
      const next = new Date(`${points[i - 1].to}T12:00:00Z`);
      next.setUTCDate(next.getUTCDate() + 1);
      assert.equal(points[i].from, next.toISOString().slice(0, 10));
      assert.ok(points[i].to >= points[i].from && points[i].at > points[i - 1].at);
    }
  }
});

test('an event that went by, one without a date, and a bill for after the day', () => {
  const past = moneyLine(pays({ id: 'a', due: '2026-05-01', cents: 9, paid: true }), TODAY, '2026-06-01')!;
  assert.deepEqual([past.today, past.points.at(-1)!.to, past.points.at(-1)!.totalCents], [-1, '2026-06-01', 9]);
  // What was never paid of it is still ahead of today.
  const owed = moneyLine(pays({ id: 'a', due: '2026-05-01', cents: 9 }), TODAY, '2026-06-01')!;
  assert.equal(owed.points[owed.today].totalCents, 0);
  assert.equal(owed.points.at(-1)!.totalCents, 9);
  assert.equal(moneyLine(pays({ id: 'a', due: '2027-01-20', cents: 9 }), TODAY, '')!.event, -1);
  const after = moneyLine(pays({ id: 'a', due: '2027-07-20', cents: 9 }), TODAY, '2027-06-19')!;
  assert.equal(after.points.at(-1)!.to, '2027-07-20');
  assert.ok(after.points[after.event].from <= '2027-06-19' && after.points[after.event].to >= '2027-06-19');
  assert.equal(moneyLine([], TODAY, '2027-06-19'), null);
});

test('the months are marked where they begin, and January says its year', () => {
  const line = moneyLine(pays({ id: 'a', due: '2026-12-01', cents: 1, paid: true }), TODAY, '2027-06-19')!;
  assert.deepEqual(line.months.map((m) => m.label), ['dez', '2027', 'fev', 'mar', 'abr', 'mai', 'jun', '19 jun']);
  assert.equal(line.months.at(-1)!.strong, true);
  assert.ok(line.months.every((m, i, all) => m.at >= 0 && m.at <= 1 && (i === 0 || m.at > all[i - 1].at)));
});

test('each person is a dot: who comes, who has not said, and the places left', () => {
  const field = guestField([guest('c', 'recusado', 2), guest('b', 'pendente'), guest('a', 'confirmado', 2, 1)], 6);
  assert.equal(states(field), 'yyywff');
  assert.deepEqual(field.dots.map((d) => d.guestId), ['a', 'a', 'a', 'b', undefined, undefined]);
  assert.deepEqual([field.yes, field.wait, field.no, field.free, field.over], [3, 1, 2, 2, 0]);
  assert.equal(field.each, 1);
});

test('who is past the number expected is told apart', () => {
  const field = guestField([guest('a', 'confirmado', 3), guest('b', 'pendente', 2)], 4);
  assert.equal(states(field), 'yyyww');
  assert.deepEqual(field.dots.map((d) => d.over), [false, false, false, false, true]);
  assert.deepEqual([field.free, field.over], [0, 1]);
  // With no number expected there is nothing to be past of.
  assert.equal(guestField([guest('a', 'confirmado', 3)], 0).over, 0);
});

test('a very big party has a dot for some people, and nobody who said something disappears', () => {
  const field = guestField([guest('a', 'confirmado', 1), guest('b', 'pendente', 1)], 1500);
  assert.ok(field.dots.length <= 400);
  assert.equal(field.each, 4);
  assert.equal(field.dots.filter((d) => d.state === 'yes').length, 1);
  assert.equal(field.dots.filter((d) => d.state === 'wait').length, 1);
  assert.ok(field.dots.every((d) => d.guestId === undefined));
  // Rounding makes one dot more than the places: nobody is past the number for that.
  assert.ok(guestField([guest('a', 'confirmado', 1201), guest('b', 'pendente', 299)], 1500).dots.every((d) => !d.over));
});

test('the categories share one scale of money, the biggest first', () => {
  const bars = budgetBars([
    { category: 'musica', plannedCents: 3600, contractedCents: 1500 },
    { category: 'buffet', plannedCents: 21000, contractedCents: 0 },
    { category: 'local', plannedCents: 10500, contractedCents: 14000 },
  ]);
  assert.deepEqual(bars.map((b) => b.row.category), ['buffet', 'local', 'musica']);
  assert.equal(bars[0].planPct, 100);
  const local = bars[1];
  assert.equal(Math.round(local.planPct), 50);
  assert.equal(Math.round(local.spentPct), 50);
  assert.equal(Math.round(local.overPct), 17);
  // Without a ceiling, all that was contracted is just that, and not past anything.
  const [free] = budgetBars([{ category: 'outros', plannedCents: 0, contractedCents: 10 }]);
  assert.deepEqual([free.planPct, free.spentPct, free.overPct], [0, 100, 0]);
  assert.deepEqual(budgetBars([{ category: 'outros', plannedCents: 0, contractedCents: 0 }]).map((b) => b.spentPct), [0]);
});
