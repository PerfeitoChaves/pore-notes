import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildRunUp, calendarSpan, describeRunUp, type RunUpMark } from '../src/lib/eventRunUp.ts';

const TODAY = '2026-12-22';
const mark = (key: string, date: string, done = false): RunUpMark => ({ key, date, done, title: key });
const dotsOf = (run: ReturnType<typeof buildRunUp>) => run!.groups.flatMap((g) => g.dots);

test('a far event is drawn in months of four dots, up to the day itself', () => {
  const run = buildRunUp('2027-06-19', TODAY, []);
  assert.equal(run!.unit, 'week');
  assert.ok(run!.groups.every((g) => g.dots.length === 4));
  const dots = dotsOf(run);
  assert.equal(dots.filter((d) => d.now).length, 1);
  assert.deepEqual(dots.filter((d) => d.now).map((d) => [d.from, d.to]), [['2026-12-16', '2026-12-23']]);
  assert.deepEqual(dots.filter((d) => d.day).map((d) => [d.from, d.to]), [['2027-06-16', '2027-06-23']]);
  assert.equal(run!.groups.at(-1)!.key, '2027-06');
});

test('the dots follow each other without a gap, in a short month and in a leap one too', () => {
  for (const event of ['2027-03-31', '2028-02-29', '2027-06-19']) {
    const today = event === '2028-02-29' ? '2027-08-01' : TODAY;
    const dots = dotsOf(buildRunUp(event, today, []));
    for (let i = 1; i < dots.length; i++) {
      const next = new Date(`${dots[i - 1].to}T12:00:00Z`);
      next.setUTCDate(next.getUTCDate() + 1);
      assert.equal(dots[i].from, next.toISOString().slice(0, 10));
    }
  }
});

test('it starts at the first thing planned, but never draws less than a year or more than two', () => {
  const months = (first: string | null, event = '2027-06-19', today = TODAY) =>
    buildRunUp(event, today, first ? [mark('a', first)] : [])?.groups.map((g) => g.key);
  assert.equal(months(null)!.length, 12);
  assert.equal(months('2026-06-19')![0], '2026-06');
  assert.equal(months('2020-01-01')!.length, 24);
  assert.equal(months(null, '2028-11-10')!.length, 24);
  assert.equal(months(null, '2030-06-01'), undefined, 'today would be left out of the drawing');
});

test('a close event is drawn day by day, and ends on the day', () => {
  const run = buildRunUp('2027-01-10', TODAY, [mark('a', '2026-12-30')]);
  assert.equal(run!.unit, 'day');
  const dots = dotsOf(run);
  assert.equal(dots.length, 72);
  assert.deepEqual([dots.at(-1)!.from, dots.at(-1)!.to, dots.at(-1)!.day], ['2027-01-10', '2027-01-10', true]);
  assert.equal(dots.find((d) => d.now)!.from, TODAY);
  assert.deepEqual(dots.filter((d) => d.marks.length).map((d) => d.from), ['2026-12-30']);
});

test('on the day the dot of today is the dot of the event; after it there is nothing to count', () => {
  const dots = dotsOf(buildRunUp(TODAY, TODAY, []));
  assert.deepEqual(dots.filter((d) => d.now || d.day).map((d) => [d.now, d.day]), [[true, true]]);
  assert.equal(buildRunUp('2026-12-21', TODAY, []), null);
  assert.equal(buildRunUp('', TODAY, []), null);
  assert.equal(buildRunUp('2027-13-40', TODAY, []), null);
});

test('each thing stands in the dot of its date, and says if it is late', () => {
  const run = buildRunUp('2027-06-19', TODAY, [
    mark('late', '2026-12-10'), mark('done', '2026-12-10', true), mark('open', '2027-02-03'), mark('after', '2027-07-30'),
  ]);
  const dots = dotsOf(run);
  const of = (key: string) => dots.find((d) => d.marks.some((m) => m.key === key));
  assert.equal(of('late'), of('done'));
  assert.equal(of('late')!.state, 'late');
  assert.equal(of('open')!.state, 'open');
  assert.equal(of('after'), undefined);
  assert.equal(dots.find((d) => d.marks.length === 0)!.state, 'free');
  const onlyDone = dotsOf(buildRunUp('2027-06-19', TODAY, [mark('done', '2026-12-10', true)]));
  assert.equal(onlyDone.find((d) => d.marks.length)!.state, 'done');
  // Late today is only what was for a day before today, even in the dot of this week.
  const week = dotsOf(buildRunUp('2027-06-19', TODAY, [mark('soon', '2026-12-23')]));
  assert.equal(week.find((d) => d.marks.length)!.state, 'open');
});

test('the labels name the month, the turn of the year and the day', () => {
  const labels = buildRunUp('2027-06-19', TODAY, [mark('a', '2026-06-19')])!.groups.map((g) => g.label);
  assert.deepEqual(labels, ['jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez', '2027', 'fev', 'mar', 'abr', 'mai', '19 jun']);
});

test('the time left is counted in the months of the calendar', () => {
  assert.equal(calendarSpan(TODAY, '2027-06-19'), '5 meses e 28 dias');
  assert.equal(calendarSpan(TODAY, '2027-01-22'), '1 mês');
  assert.equal(calendarSpan(TODAY, '2027-01-23'), '1 mês e 1 dia');
  assert.equal(calendarSpan(TODAY, '2028-02-22'), '1 ano e 2 meses');
  assert.equal(calendarSpan('2027-01-31', '2027-03-01'), '1 mês e 1 dia');
  assert.equal(calendarSpan(TODAY, '2027-01-10'), '');
  assert.equal(calendarSpan(TODAY, '2026-12-01'), '');
});

test('it is told in words to those who do not see the dots', () => {
  const run = buildRunUp('2027-06-19', TODAY, [mark('a', '2026-12-10'), mark('b', '2027-02-03'), mark('c', '2027-02-04')]);
  assert.equal(describeRunUp(run!), 'Cada ponto é uma semana até o dia. 1 prazo atrasado e 2 pela frente.');
  assert.equal(describeRunUp(buildRunUp('2027-01-10', TODAY, [])!), 'Cada ponto é um dia até o evento. Nenhum prazo aberto.');
});
